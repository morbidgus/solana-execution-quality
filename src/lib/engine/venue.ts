// Venue cost in hindsight: for the same token in the same minute, how much better another pool's price was than the
// pool the wallet used. It compares one pool's reference with another's, never the wallet's own price, so it is kept
// apart from execution cost (fill vs. its own pool's reference) and never enters any total.
import {
  MIN_REFERENCE_TRADES,
  median,
  otherPoolPeers,
  PEER_OUTLIER_MIN_PEERS,
  quoteUsdPrices,
  relativeSpread,
  tokenTradesNear,
  VENUE_MAX_REQUESTS,
  VENUE_MIN_GAP_BPS,
  VENUE_QUOTE_TOKENS,
  VOLATILE_SPREAD,
  WINDOW_SECONDS,
} from "./reference";
import { slippage } from "./slippage";
import type {
  FillResult,
  Interval,
  MeasuredFill,
  TokenMarket,
  TokenTrade,
  VenuePool,
  VenueReport,
  VenueResult,
  VenueSkipReason,
  VenueTokenRow,
} from "./types";

/** Why this fill can't be compared whatever the market data says, or null when it can. */
export function venueExclusion(f: FillResult): VenueSkipReason | null {
  if (f.status === "unmeasured") return "unmeasured";
  if (f.status === "unreliable") return "set-aside";
  if (f.reference.method === "cross-pool-peers") return "cross-pool-reference";
  if (f.reference.method !== "same-pool-peers" || f.reference.sampleSize < PEER_OUTLIER_MIN_PEERS) return "own-pool-thin";
  return null;
}

export const venueEligible = (f: FillResult): f is MeasuredFill => venueExclusion(f) === null;

/** The fill's ±60s, never past `now` (the API refuses the future, and nobody has traded there yet). */
export const venueWindow = (ts: number, now: number): Interval => ({
  from: ts - WINDOW_SECONDS,
  to: Math.min(ts + WINDOW_SECONDS, now - 1),
});

/** Overlapping or touching intervals joined, oldest first. */
export function mergeIntervals(xs: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const iv of [...xs].sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && iv.from <= last.to + 1) last.to = Math.max(last.to, iv.to);
    else out.push({ ...iv });
  }
  return out;
}

interface PoolStats {
  pool: string;
  tokenUsd: number; // median
  trades: number;
  volumeUsd: number;
}

/**
 * The other pools the fill could really have used, from other traders' trades in its window. Each needs
 * PEER_OUTLIER_MIN_PEERS trades, a SOL / USDC / USDT pair (other quote tokens' USD prices can be far off), and at least the
 * fill's size traded (a pool of dust trades says nothing about a real order).
 */
export function eligiblePools(fill: { notionalUsd: number }, peers: TokenTrade[]): PoolStats[] {
  const byPool = new Map<string, TokenTrade[]>();
  for (const t of peers) {
    if (!VENUE_QUOTE_TOKENS.has(t.otherAddress)) continue;
    const l = byPool.get(t.pool);
    if (l) l.push(t);
    else byPool.set(t.pool, [t]);
  }
  return [...byPool]
    .filter(([, ts]) => ts.length >= PEER_OUTLIER_MIN_PEERS)
    .map(([pool, ts]) => ({
      pool,
      tokenUsd: median(ts.map((t) => t.tokenUsd)),
      trades: ts.length,
      volumeUsd: ts.reduce((s, t) => s + (t.volumeUsd ?? 0), 0),
    }))
    .filter((p) => p.volumeUsd >= fill.notionalUsd);
}

/**
 * One fill against every other pool it could have used within ±60s. The best one counts only when it beats the own
 * pool by more than VENUE_MIN_GAP_BPS.
 * `uncovered` is the reason given when the market data doesn't hold the fill's whole window.
 */
export function venueOf(
  f: FillResult,
  market: TokenMarket | undefined,
  now: number,
  uncovered: VenueSkipReason = "request-cap",
): VenueResult {
  const skip = (reason: VenueSkipReason): VenueResult => ({ fillId: f.id, status: "not-evaluated", reason });
  if (!venueEligible(f)) return skip(venueExclusion(f)!);

  const need = venueWindow(f.ts, now);
  const covered = mergeIntervals(market?.covered ?? []).some((iv) => iv.from <= need.from && iv.to >= need.to);
  if (!market || !covered) return skip(uncovered);

  // The same seconds as the own pool's reference, which is narrower than ±60s when that pool was too busy to fetch in full.
  const near = tokenTradesNear(f, market.trades, f.reference.windowSeconds ?? WINDOW_SECONDS);
  const peers = otherPoolPeers(f, near);
  const pools = eligiblePools(f, peers);
  if (pools.length === 0) return skip("no-other-pool");

  const quoteObs = quoteUsdPrices(f, near);
  if (quoteObs.length < MIN_REFERENCE_TRADES) return skip("no-quote-conversion");
  if (relativeSpread(peers.map((t) => t.tokenUsd)) > VOLATILE_SPREAD) return skip("fast-market");

  const quoteUsd = median(quoteObs);
  const sign = f.side === "buy" ? 1 : -1; // buys want the lowest price, sells the highest
  const best = pools
    .map((p) => ({ pool: p.pool, price: p.tokenUsd / quoteUsd, trades: p.trades, volumeUsd: p.volumeUsd }))
    // Ties: the pool with more trades, then the address, so the result doesn't depend on fetch order.
    .reduce((a, b) =>
      (sign * (a.price - b.price) || b.trades - a.trades || (b.pool < a.pool ? 1 : -1)) > 0 ? b : a,
    );

  const ownPrice = f.reference.price;
  // Same formula as execution cost, with the own pool's reference in the place of the fill's price.
  const raw = slippage({ ...f, execPrice: ownPrice }, best.price);
  const better = raw.slippageBps > VENUE_MIN_GAP_BPS;
  const gap = better ? raw : { slippageBps: 0, costUsd: 0 };
  return {
    fillId: f.id,
    status: "evaluated",
    ownPrice,
    best,
    poolsCompared: pools.length,
    quoteUsd,
    rawGapBps: raw.slippageBps,
    better,
    gapBps: gap.slippageBps,
    costUsd: gap.costUsd,
  };
}

const noSkips = (): VenueReport["skipped"] => ({
  unmeasured: { fills: 0, notionalUsd: 0 },
  "set-aside": { fills: 0, notionalUsd: 0 },
  "cross-pool-reference": { fills: 0, notionalUsd: 0 },
  "own-pool-thin": { fills: 0, notionalUsd: 0 },
  "request-cap": { fills: 0, notionalUsd: 0 },
  "fetch-failed": { fills: 0, notionalUsd: 0 },
  "no-other-pool": { fills: 0, notionalUsd: 0 },
  "no-quote-conversion": { fills: 0, notionalUsd: 0 },
  "fast-market": { fills: 0, notionalUsd: 0 },
});

/** Totals and per-token rows. `results[i]` belongs to `fills[i]`; `poolInfo` names the pools we have metadata for. */
export function venueReport(
  fills: FillResult[],
  results: VenueResult[],
  poolInfo: Map<string, { name: string; dexName: string }>,
  requests: number,
  maxRequests = VENUE_MAX_REQUESTS,
): VenueReport {
  const poolOf = (address: string): VenuePool => {
    const p = poolInfo.get(address);
    return p ? { address, name: p.name, dexName: p.dexName } : { address };
  };

  const skipped = noSkips();
  type Pair = { used: string; best: string; fills: number; costUsd: number };
  const tokens = new Map<string, { row: VenueTokenRow; pairs: Map<string, Pair>; used: Map<string, number> }>();
  fills.forEach((f, i) => {
    const r = results[i]!;
    if (r.status === "not-evaluated") {
      skipped[r.reason].fills += 1;
      skipped[r.reason].notionalUsd += f.notionalUsd;
      return;
    }
    const { address: key, symbol: label } = f.pool.base;
    let t = tokens.get(key);
    if (!t) {
      const row: VenueTokenRow = {
        key,
        label,
        evaluated: 0,
        better: 0,
        evaluatedNotionalUsd: 0,
        costUsd: 0,
        avgBps: null,
        top: null,
        pairs: 0,
        mainPool: { address: f.pool.address },
      };
      tokens.set(key, (t = { row, pairs: new Map(), used: new Map() }));
    }
    t.row.evaluated += 1;
    t.row.evaluatedNotionalUsd += f.notionalUsd;
    t.row.costUsd += r.costUsd;
    t.used.set(f.pool.address, (t.used.get(f.pool.address) ?? 0) + f.notionalUsd);
    if (!r.better) return;
    t.row.better += 1;
    const pairKey = `${f.pool.address} ${r.best.pool}`;
    const pair = t.pairs.get(pairKey) ?? { used: f.pool.address, best: r.best.pool, fills: 0, costUsd: 0 };
    pair.fills += 1;
    pair.costUsd += r.costUsd;
    t.pairs.set(pairKey, pair);
  });

  const byToken = [...tokens.values()]
    .map(({ row, pairs, used }) => {
      const top = [...pairs.values()].sort((a, b) => b.costUsd - a.costUsd)[0];
      return {
        ...row,
        avgBps: row.evaluatedNotionalUsd > 0 ? (row.costUsd / row.evaluatedNotionalUsd) * 1e4 : null,
        top: top ? { used: poolOf(top.used), best: poolOf(top.best), fills: top.fills, costUsd: top.costUsd } : null,
        pairs: pairs.size,
        mainPool: poolOf([...used].sort((a, b) => b[1] - a[1])[0]![0]),
      };
    })
    .sort((a, b) => b.costUsd - a.costUsd || b.evaluatedNotionalUsd - a.evaluatedNotionalUsd);

  const sum = (pick: (t: VenueTokenRow) => number) => byToken.reduce((s, t) => s + pick(t), 0);
  return {
    costUsd: sum((t) => t.costUsd),
    fills: fills.length,
    evaluated: sum((t) => t.evaluated),
    better: sum((t) => t.better),
    evaluatedNotionalUsd: sum((t) => t.evaluatedNotionalUsd),
    skipped,
    requests,
    maxRequests,
    byToken,
    results,
  };
}
