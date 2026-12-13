import type { Candle, Fill, Interval, MarketTrade, Reference, TokenMarket, TokenTrade, UnmeasuredReason } from "./types";

export const WINDOW_SECONDS = 60;
/**
 * Same-pool windows with more trades than the first pages hold are paged further, with at most this many requests in
 * all. They come out of the cross-pool tier's budget (so a report's total doesn't grow), which keeps the rest.
 */
export const SAME_POOL_EXTRA_REQUESTS = 40;
/** Fewer other trades than this in the window and we fall back to the candle. */
export const MIN_REFERENCE_TRADES = 3;
/**
 * If the wallet's own fills make up more than this share of the minute candle's volume, the candle's
 * close is mostly the wallet's own price, and comparing against it would show ~0 slippage by construction.
 * Candle volume with currency=token is in QUOTE-token units (verified, see docs/data-notes.md),
 * so it is compared with the fills' quoteAmount.
 */
export const MAX_OWN_SHARE_OF_CANDLE = 0.5;

/**
 * Fills whose reference trades are spread wider than this (interquartile range / median) were made in a
 * market moving too fast for a ±60s benchmark to separate execution cost from timing (e.g. a token launch
 * pumping within the minute). They get status "unreliable": priced and shown apart, but left out of net cost
 * and every average.
 */
export const VOLATILE_SPREAD = 0.05;

/**
 * Outlier rule thresholds (symmetric: the same for "beats every peer" and "worse than every peer").
 * A fill is only judged against the peer range when the window holds at least PEER_OUTLIER_MIN_PEERS
 * peer trades, and it must sit more than PEER_OUTLIER_MIN_BPS beyond the best (or worst) peer price.
 * Below either threshold the fill stays plainly measured: small samples aren't judged.
 * Venue cost uses the same minimum for both pools it compares.
 */
export const PEER_OUTLIER_MIN_PEERS = 10;
export const PEER_OUTLIER_MIN_BPS = 100;

/**
 * Risk line (worst DEX / token): a bucket is only ranked with at least RISK_MIN_FILLS measured fills and
 * at least RISK_MIN_MEASURED_USD of measured volume, so a 2-fill bucket can't lead the report.
 */
export const RISK_MIN_FILLS = 5;
export const RISK_MIN_MEASURED_USD = 1000;

/**
 * Venue cost (engine/venue.ts): at most this many extra CoinGecko requests per report, pool names included. Fills
 * whose ±60s can't be fetched in full within it are "not evaluated".
 */
export const VENUE_MAX_REQUESTS = 40;
/**
 * Venue cost: another pool must beat the fill's own pool by more than this to count. Picking the best of several pools
 * always finds one slightly better by chance, so smaller gaps are noise and cost 0.
 */
export const VENUE_MIN_GAP_BPS = 25;
/** Venue cost: only pools that trade the token against one of these count. Their USD prices are reliable. */
export const VENUE_QUOTE_TOKENS: ReadonlySet<string> = new Set([
  "So11111111111111111111111111111111111111112", // SOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
]);

/** Interquartile range divided by the median (linear-interpolated quartiles). 0 for fewer than 2 values. */
export function relativeSpread(xs: number[]): number {
  if (xs.length < 2) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => {
    const i = (s.length - 1) * p;
    const lo = Math.floor(i);
    const hi = Math.ceil(i);
    return s[lo]! + (s[hi]! - s[lo]!) * (i - lo);
  };
  const m = q(0.5);
  return m > 0 ? (q(0.75) - q(0.25)) / m : 0;
}

export function median(xs: number[]): number {
  if (xs.length === 0) throw new Error("median of empty list");
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/**
 * Other people's trades in the same pool within ±d seconds of the fill (±WINDOW_SECONDS unless the window was cut off).
 * Leaves out: the fill's own transaction (all legs), any trade by the same wallet
 * (split orders would pull the reference toward the wallet's own prices), and trades
 * Coingecko flags as anomalous.
 */
export function referenceTrades(fill: Fill, trades: MarketTrade[], d = WINDOW_SECONDS): MarketTrade[] {
  return trades.filter(
    (t) =>
      Math.abs(t.ts - fill.ts) <= d &&
      t.txHash !== fill.txHash &&
      t.trader !== fill.wallet &&
      !t.anomalous &&
      Number.isFinite(t.price) &&
      t.price > 0,
  );
}

export function minuteOf(ts: number): number {
  return Math.floor(ts / 60) * 60;
}

export type ReferenceResult =
  | { ok: true; reference: Reference }
  | { ok: false; reason: UnmeasuredReason };

/**
 * Reference price for a fill, in quote per base. Tiers, in order:
 * 1. same-pool peers: median of other traders' trades in the pool within ±60s (needs MIN_REFERENCE_TRADES). When the
 *    pool was too busy to fetch all of it, the window shrinks to the same width on both sides of the fill;
 * 2. same-pool candle: close of the fill's own minute, unless that minute is mostly the wallet's own volume;
 * 3. cross-pool peers: median USD price of other traders' trades of the same base token in OTHER pools
 *    within ±60s (needs MIN_REFERENCE_TRADES), converted into the fill's quote with the quote token's
 *    market USD price observed in those same trades;
 * 4. else unmeasured. Missing data is never treated as zero slippage.
 *
 * The unmeasured reason has a fixed order: an own-trade candle decides it, whatever the cross-pool tier found. It then
 * can't depend on how much of the token's other trades happened to be loaded.
 */
export function pickReference(
  fill: Fill,
  trades: MarketTrade[] | undefined,
  candles: Candle[] | undefined,
  /** All of this wallet's fills (any pool); the ones in this pool and minute count as "own volume". */
  walletFills: Fill[] = [fill],
  tokenMarket?: TokenMarket,
  /** Time for which `trades` holds every trade of the pool. Left out: it holds the whole window. */
  covered?: Interval[],
): ReferenceResult {
  const d = covered ? coveredHalfWidth(fill.ts, covered) : WINDOW_SECONDS;
  const others = referenceTrades(fill, trades ?? [], d);
  if (others.length >= MIN_REFERENCE_TRADES) {
    return {
      ok: true,
      reference: {
        method: "same-pool-peers",
        price: median(others.map((t) => t.price)),
        sampleSize: others.length,
        windowSeconds: d,
        spread: relativeSpread(others.map((t) => t.price)),
        peerMin: Math.min(...others.map((t) => t.price)),
        peerMax: Math.max(...others.map((t) => t.price)),
      },
    };
  }

  let failure: UnmeasuredReason = "no-market-data";
  const minute = minuteOf(fill.ts);
  const candle = (candles ?? []).find((c) => c.t === minute);
  if (candle && Number.isFinite(candle.close) && candle.close > 0) {
    const own = ownQuoteVolume(fill, walletFills);
    if (candle.volume > 0 && own / candle.volume <= MAX_OWN_SHARE_OF_CANDLE) {
      return { ok: true, reference: { method: "same-pool-candle", price: candle.close, sampleSize: 1 } };
    }
    failure = "candle-is-own-trade";
  }

  if (tokenMarket) {
    const cross = crossPoolReference(fill, tokenMarket);
    if (cross.ok) return cross;
    if (failure === "no-market-data") failure = cross.reason;
  }
  return { ok: false, reason: failure };
}

/**
 * Largest half-width d <= WINDOW_SECONDS such that [ts - d, ts + d] is inside the covered intervals.
 * Busy tokens can have hundreds of trades a minute; when we could not fetch the whole ±60s, the window
 * shrinks symmetrically so the sample is not lopsided toward one side of the fill. -1 if ts itself isn't covered.
 */
export function coveredHalfWidth(ts: number, covered: Interval[]): number {
  const sorted = [...covered].sort((a, b) => a.from - b.from);
  // merge touching/overlapping intervals
  const merged: Interval[] = [];
  for (const iv of sorted) {
    const last = merged[merged.length - 1];
    if (last && iv.from <= last.to + 1) last.to = Math.max(last.to, iv.to);
    else merged.push({ ...iv });
  }
  const hit = merged.find((iv) => iv.from <= ts && ts <= iv.to);
  if (!hit) return -1;
  return Math.min(WINDOW_SECONDS, ts - hit.from, hit.to - ts);
}

/** Other traders' trades of the fill's base token (any pool) within ±d seconds: the same exclusions as referenceTrades. */
export function tokenTradesNear(fill: Fill, trades: TokenTrade[], d: number): TokenTrade[] {
  return trades.filter(
    (t) =>
      Math.abs(t.ts - fill.ts) <= d &&
      t.txHash !== fill.txHash &&
      t.trader !== fill.wallet &&
      !t.anomalous,
  );
}

/** Of those, the ones in pools other than the fill's, with a usable USD price. */
export const otherPoolPeers = (fill: Fill, near: TokenTrade[]) =>
  near.filter((t) => t.pool !== fill.pool.address && Number.isFinite(t.tokenUsd) && t.tokenUsd > 0);

/**
 * The fill's quote token priced by the market (other trades in the window that have it on the other side),
 * never by the fill itself, whose USD figures are worked out from its own (possibly bad) price.
 */
export const quoteUsdPrices = (fill: Fill, near: TokenTrade[]) =>
  near
    .filter((t) => t.otherAddress === fill.pool.quote.address && Number.isFinite(t.otherUsd) && t.otherUsd > 0)
    .map((t) => t.otherUsd);

/** Tier 3: other traders' trades of the same base token, in other pools. */
export function crossPoolReference(fill: Fill, market: TokenMarket): ReferenceResult {
  const d = coveredHalfWidth(fill.ts, market.covered);
  if (d < 0) return { ok: false, reason: "no-market-data" };
  const near = tokenTradesNear(fill, market.trades, d);
  const peers = otherPoolPeers(fill, near);
  if (peers.length < MIN_REFERENCE_TRADES) return { ok: false, reason: "no-market-data" };

  const quoteObs = quoteUsdPrices(fill, near);
  if (quoteObs.length < MIN_REFERENCE_TRADES) return { ok: false, reason: "no-quote-conversion" };

  const tokenUsd = median(peers.map((t) => t.tokenUsd));
  const quoteUsd = median(quoteObs);
  return {
    ok: true,
    reference: {
      method: "cross-pool-peers",
      price: tokenUsd / quoteUsd,
      sampleSize: peers.length,
      windowSeconds: d,
      tokenUsd,
      quoteUsd,
      quoteSampleSize: quoteObs.length,
      spread: relativeSpread(peers.map((t) => t.tokenUsd)),
      peerMin: Math.min(...peers.map((t) => t.tokenUsd)) / quoteUsd,
      peerMax: Math.max(...peers.map((t) => t.tokenUsd)) / quoteUsd,
    },
  };
}

/** Quote-token volume the wallet itself traded in the fill's pool and minute (the fill included, counted once per leg id). */
export function ownQuoteVolume(fill: Fill, walletFills: Fill[]): number {
  const minute = minuteOf(fill.ts);
  const seen = new Set<string>();
  let sum = 0;
  for (const f of [fill, ...walletFills]) {
    if (seen.has(f.id) || f.pool.address !== fill.pool.address || minuteOf(f.ts) !== minute) continue;
    seen.add(f.id);
    sum += f.quoteAmount;
  }
  return sum;
}
