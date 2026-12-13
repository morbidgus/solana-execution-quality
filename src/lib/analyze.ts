import { SOLANA_ADDRESS } from "./address";
import type { CgOhlcv, CgPage, CgPoolsMulti, CgTrade, CgWalletTrade } from "./cg/types";
import { byDex, byToken, overTime, risk, totals } from "./engine/aggregate";
import { coveredHalfWidth, minuteOf, SAME_POOL_EXTRA_REQUESTS, VENUE_MAX_REQUESTS, WINDOW_SECONDS } from "./engine/reference";
import { toCandle, toFill, toMarketTrade, toTokenTrade } from "./engine/normalize";
import { measure } from "./engine/slippage";
import { mergeIntervals, venueEligible, venueOf, venueReport, venueWindow } from "./engine/venue";
import type { Candle, Fill, FillResult, Interval, MarketTrade, PoolInfo, Report, TokenMarket, TokenTrade, VenueReport } from "./engine/types";

/** GET a Coingecko API path (starting with /onchain/...) and return parsed JSON. Throws on HTTP errors. */
export type Fetcher = (path: string) => Promise<unknown>;

export interface AnalyzeOptions {
  /** "now" in unix seconds. Passed in so recorded fixtures replay the same request paths. */
  now: number;
  /** Max pages of wallet trades (100 legs each). */
  maxWalletPages?: number;
  /** Analyze at most this many of the most recent fills. */
  maxFills?: number;
  /** Max pages (100 trades each) per reference window. Busy same-pool windows can get more, from the budget below. */
  maxWindowPages?: number;
  /** Max in-flight requests. The fetcher does the per-minute throttling. */
  concurrency?: number;
  /** Max requests for one report on the cross-pool tier and on extra pages for busy same-pool windows, together. */
  maxCrossPoolRequests?: number;
  /** Max extra requests spent on venue cost for one report. */
  maxVenueRequests?: number;
}

const NET = "/onchain/networks/solana";
const MAX_MERGED_SPAN = 300; // seconds; keep one window small enough to page through
const POOLS_PER_MULTI = 30;
const OHLCV_LIMIT = 1000;

export async function analyzeWallet(wallet: string, get: Fetcher, opts: AnalyzeOptions): Promise<Report> {
  if (!SOLANA_ADDRESS.test(wallet)) throw new InputError("That doesn't look like a Solana wallet address.");
  const o = { maxWalletPages: 3, maxFills: 150, maxWindowPages: 4, concurrency: 4, maxCrossPoolRequests: 60, maxVenueRequests: VENUE_MAX_REQUESTS, ...opts };
  const notes: string[] = [];
  const run = limiter(o.concurrency);

  // 1. Wallet swaps (last 7 days, newest first).
  const raw: CgWalletTrade[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < o.maxWalletPages; page++) {
    const path = `${NET}/wallets/${wallet}/trades` + (cursor ? `?cursor=${encodeURIComponent(cursor)}` : "");
    const res = (await get(path)) as CgPage<CgWalletTrade>;
    raw.push(...res.data);
    cursor = res.meta?.next_cursor;
    if (!cursor) break;
  }
  if (cursor) notes.push(`Wallet has more than ${raw.length} swap legs in the last 7 days; only the most recent ${raw.length} were loaded.`);
  let trades = raw;
  if (trades.length > o.maxFills) {
    notes.push(`Analyzed the ${o.maxFills} most recent of ${trades.length} swap legs.`);
    trades = trades.slice(0, o.maxFills);
  }

  // 2. Pool metadata (base/quote/dex), batched.
  const poolAddrs = [...new Set(trades.map((t) => t.attributes.pool_address))];
  const pools = new Map<string, PoolInfo>();
  await Promise.all(
    chunk(poolAddrs, POOLS_PER_MULTI).map((batch) =>
      run(async () => {
        const res = (await get(`${NET}/pools/multi/${batch.join(",")}?include=base_token,quote_token,dex`)) as CgPoolsMulti;
        for (const p of parsePools(res)) pools.set(p.address, p);
      }),
    ),
  );

  // 3. Fills. Trades whose pool metadata or amounts are unusable are counted, not silently dropped.
  const fills: Fill[] = [];
  let skipped = 0;
  for (const t of trades) {
    const pool = pools.get(t.attributes.pool_address);
    const f = pool ? toFill(t, pool) : null;
    if (f) fills.push(f);
    else skipped++;
  }
  if (skipped) notes.push(`${skipped} swap leg(s) could not be read (missing pool data or zero amounts) and are left out of every total.`);

  // 4. Market trades around each fill, one request series per merged window.
  // Keyed by trade id: windows that were not merged can overlap, and a trade must count once.
  const marketByPool = new Map<string, Map<string, MarketTrade>>();
  const byPool = groupFillsByPool(fills);
  const windows: PoolWindow[] = [];
  for (const [pool, poolFills] of byPool) {
    marketByPool.set(pool, new Map());
    for (const w of mergeWindows(poolFills.map((f) => f.ts), o.now))
      windows.push({ ...w, pool, base: poolFills[0]!.pool.base.address, pages: 0, oldest: Infinity, done: false });
  }
  const fetchPage = async (w: PoolWindow) => {
    const path =
      `${NET}/pools/${w.pool}/trades/range?from=${w.from}&to=${w.to}` + (w.cursor ? `&cursor=${encodeURIComponent(w.cursor)}` : "");
    const res = (await get(path)) as CgPage<CgTrade>;
    const list = marketByPool.get(w.pool)!;
    for (const t of res.data) {
      w.oldest = Math.min(w.oldest, toUnixSafe(t.attributes.block_timestamp));
      const m = toMarketTrade(t.attributes, w.base);
      if (m) list.set(t.id, m);
    }
    w.pages++;
    w.cursor = res.meta?.next_cursor;
    w.done = !w.cursor;
  };
  await Promise.all(
    windows.map((w) =>
      run(async () => {
        while (!w.done && w.pages < o.maxWindowPages) await fetchPage(w);
      }),
    ),
  );

  // Busy windows: pages come newest first, so a cut-off one holds mostly trades made after its fills. Page further back,
  // one page per open window per round (so the same data always gives the same requests), closest to complete first.
  // A pool that fills a page in under a second can't be held in full within any budget, so it gets no more.
  const budget = { left: o.maxCrossPoolRequests, narrowed: 0, exhausted: false };
  let extra = Math.min(SAME_POOL_EXTRA_REQUESTS, budget.left);
  while (extra > 0) {
    const round = windows
      .filter((w) => !w.done && secondsPerPage(w) >= 1)
      .sort((a, b) => pagesLeft(a) - pagesLeft(b))
      .slice(0, extra);
    if (round.length === 0) break;
    extra -= round.length;
    budget.left -= round.length;
    await Promise.all(round.map((w) => run(() => fetchPage(w))));
  }

  // The time each pool's trades are held in full. Fills whose ±60s isn't are priced on a narrower, centred window.
  const coveredByPool = new Map<string, Interval[]>();
  for (const w of windows) {
    // The oldest second of a cut-off window may be only partly fetched, so it is not counted as covered.
    const from = w.done ? w.from : w.oldest + 1;
    // A window that ends now isn't cut off: nobody has traded later yet.
    const to = w.to >= o.now - 1 ? w.to + WINDOW_SECONDS : w.to;
    if (from > to) continue;
    const l = coveredByPool.get(w.pool) ?? [];
    l.push({ from, to });
    coveredByPool.set(w.pool, l);
  }
  const coveredOf = (f: Fill) => coveredByPool.get(f.pool.address) ?? [];
  const cutWindows = windows.filter((w) => !w.done).length;
  const narrowedFills = fills.filter((f) => coveredHalfWidth(f.ts, coveredOf(f)) < WINDOW_SECONDS).length;
  if (cutWindows)
    notes.push(
      `${cutWindows} busy same-pool window(s) had too many trades to fetch in full; ${narrowedFills} fill(s) there used a narrower window centred on the fill, or the next tier.`,
    );

  const market = new Map([...marketByPool].map(([k, v]) => [k, [...v.values()]]));

  // 5. First pass with trades only, to see which fills need the OHLCV fallback.
  const firstPass = fills.map((f) => measure(f, market.get(f.pool.address), undefined, undefined, undefined, coveredOf(f)));
  const needCandles = new Map<string, Fill[]>();
  firstPass.forEach((r, i) => {
    if (r.status === "unmeasured" && r.reason === "no-market-data") {
      const f = fills[i]!;
      const list = needCandles.get(f.pool.address) ?? [];
      list.push(f);
      needCandles.set(f.pool.address, list);
    }
  });

  const candlesByPool = new Map<string, Candle[]>();
  await Promise.all(
    [...needCandles].map(([poolAddr, pf]) =>
      run(async () => {
        candlesByPool.set(poolAddr, await fetchCandles(get, poolAddr, pf, notes));
      }),
    ),
  );

  // 6. Second pass: same-pool trades + candles.
  const secondPass: FillResult[] = fills.map((f, i) =>
    needCandles.has(f.pool.address) && firstPass[i]!.status === "unmeasured"
      ? measure(f, market.get(f.pool.address), candlesByPool.get(f.pool.address), fills, undefined, coveredOf(f))
      : firstPass[i]!,
  );

  // 7. Cross-pool peers (same base token, any other pool) for what is still unmeasured.
  const needToken = new Map<string, Fill[]>();
  secondPass.forEach((r, i) => {
    if (r.status === "unmeasured" && r.reason !== "bad-fill-data") {
      const f = fills[i]!;
      const list = needToken.get(f.pool.base.address) ?? [];
      list.push(f);
      needToken.set(f.pool.base.address, list);
    }
  });
  const tokenMarkets = new Map<string, TokenMarket>();
  await Promise.all(
    [...needToken].map(([token, tf]) =>
      run(async () => {
        tokenMarkets.set(token, await fetchTokenMarket(get, token, tf, o.now, o.maxWindowPages + 1, budget));
      }),
    ),
  );
  if (budget.narrowed)
    notes.push(`${budget.narrowed} cross-pool window(s) had too many trades to fetch in full; those fills used a narrower window centred on the fill.`);
  if (budget.exhausted)
    notes.push(`Stopped fetching cross-pool trades: the limit of ${o.maxCrossPoolRequests} extra requests was used up; some fills may be unmeasured only for that reason.`);

  const results: FillResult[] = fills.map((f, i) => {
    const prev = secondPass[i]!;
    const tm = tokenMarkets.get(f.pool.base.address);
    return prev.status === "unmeasured" && tm
      ? measure(f, market.get(f.pool.address), candlesByPool.get(f.pool.address), fills, tm, coveredOf(f))
      : prev;
  });

  // 8. Venue cost: additive, read-only on everything above.
  const venue = await analyzeVenues(get, run, results, tokenMarkets, pools, o.now, o.maxVenueRequests);

  const ts = results.map((r) => r.ts);
  const dexBuckets = byDex(results);
  const tokenBuckets = byToken(results);
  return {
    wallet,
    generatedAt: o.now,
    window: { from: ts.length ? Math.min(...ts) : o.now, to: ts.length ? Math.max(...ts) : o.now },
    totals: totals(results),
    byToken: tokenBuckets,
    byDex: dexBuckets,
    risk: risk(dexBuckets, tokenBuckets),
    overTime: overTime(results),
    fills: results.sort((a, b) => b.ts - a.ts),
    notes,
    venue,
  };
}

/** A time window of one pool's trades, paged newest first. */
interface PoolWindow {
  pool: string;
  base: string;
  from: number;
  to: number;
  cursor?: string;
  pages: number;
  oldest: number;
  done: boolean;
}

/** Seconds of market each page of this window has gone through so far. */
const secondsPerPage = (w: PagedWindow) => (w.to - w.oldest) / w.pages;
/** Pages still needed at that rate. */
const pagesLeft = (w: PagedWindow) => Math.max(1, Math.ceil((w.oldest - w.from) / secondsPerPage(w)));
type PagedWindow = Pick<PoolWindow, "from" | "to" | "oldest" | "pages">;

/** One token's uninterrupted stretch of time to page through, newest trades first. */
interface VenueWindow {
  token: string;
  seg: Interval;
  notionalUsd: number; // of the eligible fills it serves
  cursor?: string;
  pages: number;
  oldest: number;
  done: boolean;
  trades: Map<string, TokenTrade>;
}

/**
 * Venue cost for every eligible fill. Trades the cross-pool tier already loaded are reused; the rest of each token's
 * merged ±60s windows is paged in, at most `maxRequests` requests in all (one is kept for naming the better pools).
 * Every window gets its first page, then the ones closest to complete go first. When none is expected to fit, the
 * closest one gets what is left: trading comes in bursts, so the estimate can be far off, and a part-loaded window
 * still covers its newest fills. Tokens that fill a page in under a second (SOL) are dropped after the first page:
 * ±60s of them can't fit in any budget. Requests are handed out in rounds, so the same data always gives the same
 * requests (the recordings rely on it). A CoinGecko error ends this step only: it never fails the report.
 */
async function analyzeVenues(
  get: Fetcher,
  run: ReturnType<typeof limiter>,
  results: FillResult[],
  loaded: Map<string, TokenMarket>,
  pools: Map<string, PoolInfo>,
  now: number,
  maxRequests: number,
): Promise<VenueReport> {
  const byToken = new Map<string, FillResult[]>();
  for (const f of results) {
    if (!venueEligible(f)) continue;
    const l = byToken.get(f.pool.base.address);
    if (l) l.push(f);
    else byToken.set(f.pool.base.address, [f]);
  }

  const markets = new Map<string, TokenMarket>();
  const windows: VenueWindow[] = [];
  for (const [token, tf] of byToken) {
    const covered = mergeIntervals(loaded.get(token)?.covered ?? []);
    // Only trades inside the covered time: a cut-off window also holds part of its oldest second, fetched again below.
    const trades = (loaded.get(token)?.trades ?? []).filter((t) => covered.some((c) => c.from <= t.ts && t.ts <= c.to));
    markets.set(token, { trades, covered });
    for (const need of mergeIntervals(tf.map((f) => venueWindow(f.ts, now))))
      for (const seg of subtractIntervals(need, covered)) {
        const notionalUsd = tf
          .filter((f) => f.ts + WINDOW_SECONDS >= seg.from && f.ts - WINDOW_SECONDS <= seg.to)
          .reduce((s, f) => s + f.notionalUsd, 0);
        windows.push({ token, seg, notionalUsd, pages: 0, oldest: Infinity, done: false, trades: new Map() });
      }
  }

  let requests = 0;
  let failed = false;
  const fetchPage = async (w: VenueWindow) => {
    const { from, to } = w.seg;
    // The API needs from < to.
    const path =
      `${NET}/tokens/${w.token}/trades/range?from=${Math.min(from, to - 1)}&to=${to}` +
      (w.cursor ? `&cursor=${encodeURIComponent(w.cursor)}` : "");
    const res = (await get(path)) as CgPage<CgWalletTrade>;
    for (const t of res.data) {
      const ts = toUnixSafe(t.attributes.block_timestamp);
      w.oldest = Math.min(w.oldest, ts);
      const tt = toTokenTrade(t.attributes, w.token);
      if (tt && ts >= from && ts <= to) w.trades.set(t.id, tt);
    }
    w.pages++;
    w.cursor = res.meta?.next_cursor;
    w.done = !w.cursor || !Number.isFinite(w.oldest);
  };

  const pageBudget = maxRequests - 1; // the last one names the better pools
  let round = windows.sort((a, b) => b.notionalUsd - a.notionalUsd).slice(0, Math.max(0, pageBudget));
  while (round.length > 0 && !failed) {
    requests += round.length;
    const settled = await Promise.allSettled(round.map((w) => run(() => fetchPage(w))));
    failed = settled.some((s) => s.status === "rejected");
    round = [];
    let left = pageBudget - requests;
    if (left <= 0) break;
    const open = windows
      .filter((w) => w.pages > 0 && !w.done && secondsPerPage({ ...w, ...w.seg }) >= 1)
      .map((w) => ({ w, need: pagesLeft({ ...w, ...w.seg }) }))
      .sort((a, b) => a.need - b.need);
    for (const { w, need } of open) {
      if (need > left) break;
      left -= need;
      round.push(w);
    }
    if (round.length === 0 && open.length > 0) round.push(open[0]!.w);
  }

  for (const w of windows) {
    if (w.pages === 0) continue;
    const m = markets.get(w.token)!;
    // Newest first: what an unfinished window does hold in full is everything after its oldest second.
    const from = w.done ? w.seg.from : w.oldest + 1;
    if (from > w.seg.to) continue;
    m.covered.push({ from, to: w.seg.to });
    m.trades.push(...[...w.trades.values()].filter((t) => t.ts >= from));
  }

  const venues = results.map((f) => venueOf(f, markets.get(f.pool.base.address), now, failed ? "fetch-failed" : "request-cap"));

  // Names for the better pools the wallet never used itself.
  const unnamed = new Map<string, number>();
  for (const v of venues)
    if (v.status === "evaluated" && v.better && !pools.has(v.best.pool))
      unnamed.set(v.best.pool, (unnamed.get(v.best.pool) ?? 0) + v.costUsd);
  const names = new Map(pools);
  if (unnamed.size > 0 && !failed && requests < maxRequests) {
    requests++;
    const batch = [...unnamed].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, POOLS_PER_MULTI);
    try {
      const path = `${NET}/pools/multi/${batch.map(([a]) => a).join(",")}?include=base_token,quote_token,dex`;
      for (const p of parsePools((await get(path)) as CgPoolsMulti)) names.set(p.address, p);
    } catch {
      // The pools are still shown, by address.
    }
  }
  return venueReport(results, venues, names, requests, maxRequests);
}

export class InputError extends Error {}

/** Candles (quote per base) covering the given fills' minutes. Empty if Coingecko's base differs from the pool's. */
async function fetchCandles(get: Fetcher, poolAddr: string, fills: Fill[], notes: string[]): Promise<Candle[]> {
  const minutes = [...new Set(fills.map((f) => minuteOf(f.ts)))].sort((a, b) => b - a);
  const out: Candle[] = [];
  let i = 0;
  while (i < minutes.length) {
    // One request covers up to OHLCV_LIMIT minutes back from the newest one still needed.
    const newest = minutes[i]!;
    const limit = Math.min(OHLCV_LIMIT, Math.max(1, (newest - minutes[minutes.length - 1]!) / 60 + 1));
    const path = `${NET}/pools/${poolAddr}/ohlcv/minute?aggregate=1&before_timestamp=${newest + 60}&limit=${limit}&currency=token&token=base`;
    const res = (await get(path)) as CgOhlcv;
    const base = res.meta?.base?.address;
    if (base && base !== fills[0]!.pool.base.address) {
      notes.push(`OHLCV for pool ${poolAddr} came back with a different base token; its candles were not used.`);
      return [];
    }
    out.push(...res.data.attributes.ohlcv_list.map(toCandle));
    const oldestCovered = newest - (limit - 1) * 60;
    while (i < minutes.length && minutes[i]! >= oldestCovered) i++;
  }
  return out;
}

/**
 * Every trade of `token` (any pool) around the given fills, from /tokens/{t}/trades/range.
 * Pages come newest first; when a busy window can't be fetched in full, only the part we hold
 * completely is marked covered, and the reference narrows its window to match.
 */
async function fetchTokenMarket(
  get: Fetcher,
  token: string,
  fills: Fill[],
  now: number,
  maxPages: number,
  budget: { left: number; narrowed: number; exhausted: boolean },
): Promise<TokenMarket> {
  const covered: Interval[] = [];
  const trades = new Map<string, TokenTrade>();
  for (const f of [...fills].sort((a, b) => b.ts - a.ts)) {
    const need = { from: f.ts - WINDOW_SECONDS, to: Math.min(f.ts + WINDOW_SECONDS, now - 1) };
    for (const seg of subtractIntervals(need, covered)) {
      let cursor: string | undefined;
      let oldest = Infinity;
      let complete = false;
      for (let page = 0; page < maxPages; page++) {
        if (budget.left <= 0) {
          budget.exhausted = true;
          break;
        }
        budget.left--;
        // The API needs from < to; a 1-second leftover segment is widened by one second backwards.
        const from = Math.min(seg.from, seg.to - 1);
        const path =
          `${NET}/tokens/${token}/trades/range?from=${from}&to=${seg.to}` +
          (cursor ? `&cursor=${encodeURIComponent(cursor)}` : "");
        const res = (await get(path)) as CgPage<CgWalletTrade>;
        for (const t of res.data) {
          const tt = toTokenTrade(t.attributes, token);
          if (tt) trades.set(t.id, tt);
          oldest = Math.min(oldest, toUnixSafe(t.attributes.block_timestamp));
        }
        cursor = res.meta?.next_cursor;
        if (!cursor) {
          complete = true;
          break;
        }
      }
      if (complete) covered.push(seg);
      else if (Number.isFinite(oldest) && oldest + 1 <= seg.to) {
        // The oldest second may be only partly fetched, so it is not counted as covered.
        covered.push({ from: oldest + 1, to: seg.to });
        budget.narrowed++;
      }
    }
  }
  return { trades: [...trades.values()], covered };
}

const toUnixSafe = (iso: string) => Math.floor(Date.parse(iso) / 1000);

/** Parts of `need` not inside any of `have` (integer seconds, closed intervals). */
export function subtractIntervals(need: Interval, have: Interval[]): Interval[] {
  let parts: Interval[] = [need];
  for (const h of have) {
    const next: Interval[] = [];
    for (const p of parts) {
      if (h.to < p.from || h.from > p.to) {
        next.push(p);
        continue;
      }
      if (h.from > p.from) next.push({ from: p.from, to: h.from - 1 });
      if (h.to < p.to) next.push({ from: h.to + 1, to: p.to });
    }
    parts = next;
  }
  return parts.filter((p) => p.from <= p.to);
}

export function parsePools(res: CgPoolsMulti): PoolInfo[] {
  const tokens = new Map<string, { address: string; symbol: string; name: string }>();
  const dexes = new Map<string, string>();
  for (const inc of res.included ?? []) {
    if (inc.type === "token") tokens.set(inc.id, { address: inc.attributes.address, symbol: inc.attributes.symbol, name: inc.attributes.name });
    else if (inc.type === "dex") dexes.set(inc.id, inc.attributes.name);
  }
  const tokenOf = (id: string) => {
    const t = tokens.get(id);
    if (t) return t;
    const address = id.replace(/^solana_/, "");
    return { address, symbol: address.slice(0, 4) + "…", name: address };
  };
  return res.data.map((p) => {
    const dexId = p.relationships.dex.data.id;
    return {
      address: p.attributes.address,
      name: p.attributes.name,
      dexId,
      dexName: dexes.get(dexId) ?? dexId,
      base: tokenOf(p.relationships.base_token.data.id),
      quote: tokenOf(p.relationships.quote_token.data.id),
    };
  });
}

function groupFillsByPool(fills: Fill[]): Map<string, Fill[]> {
  const m = new Map<string, Fill[]>();
  for (const f of fills) {
    const l = m.get(f.pool.address) ?? [];
    l.push(f);
    m.set(f.pool.address, l);
  }
  return m;
}

/** ±WINDOW_SECONDS around each timestamp, merged when they overlap (up to MAX_MERGED_SPAN). `to` never in the future. */
export function mergeWindows(tss: number[], now: number): Array<{ from: number; to: number }> {
  const sorted = [...tss].sort((a, b) => a - b);
  const out: Array<{ from: number; to: number }> = [];
  for (const t of sorted) {
    const from = t - WINDOW_SECONDS;
    const to = t + WINDOW_SECONDS;
    const last = out[out.length - 1];
    if (last && from <= last.to && to - last.from <= MAX_MERGED_SPAN) last.to = Math.max(last.to, to);
    else out.push({ from, to });
  }
  const cap = now - 1;
  return out.map((w) => ({ from: Math.min(w.from, cap - 1), to: Math.min(w.to, cap) }));
}

function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/** Run at most n async jobs at a time. */
export function limiter(n: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  const next = () => {
    if (active >= n) return;
    const job = queue.shift();
    if (job) {
      active++;
      job();
    }
  };
  return <T>(fn: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      queue.push(() => {
        fn()
          .then(resolve, reject)
          .finally(() => {
            active--;
            next();
          });
      });
      next();
    });
}

