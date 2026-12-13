import { describe, expect, it } from "vitest";
import type { Fill, FillResult, PoolInfo, Reference, TokenMarket, TokenTrade } from "./types";
import { mergeIntervals, venueOf, venueReport } from "./venue";

const BASE = { address: "BASE", symbol: "TKN", name: "Token" };
const QUOTE = { address: "So11111111111111111111111111111111111111112", symbol: "SOL", name: "Solana" };
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const POOL: PoolInfo = { address: "own", name: "TKN / SOL", dexId: "orca", dexName: "Orca", base: BASE, quote: QUOTE };
const TS = 10_000;
const NOW = 20_000;

/** A $1,000 fill of 100 TKN at 0.1 SOL, with SOL at $100: its own pool's reference is 0.1 SOL (= $10). */
function fill(over: Partial<Fill> = {}): Fill {
  return {
    id: "f1",
    txHash: "mine",
    ts: TS,
    wallet: "me",
    pool: POOL,
    side: "buy",
    baseAmount: 100,
    quoteAmount: 10,
    execPrice: 0.1,
    notionalUsd: 1000,
    quoteUsd: 100,
    ...over,
  };
}
const ref = (over: Partial<Reference> = {}): Reference => ({ method: "same-pool-peers", price: 0.1, sampleSize: 10, ...over });
const measured = (f: Partial<Fill> = {}, r: Partial<Reference> = {}): FillResult => ({
  ...fill(f),
  status: "measured",
  reference: ref(r),
  slippageBps: 0,
  costUsd: 0,
});

let n = 0;
const trade = (pool: string, tokenUsd: number, over: Partial<TokenTrade> = {}): TokenTrade => ({
  ts: TS,
  txHash: `t${n++}`,
  trader: "other",
  pool,
  tokenUsd,
  volumeUsd: 1000,
  otherAddress: QUOTE.address,
  otherUsd: 100,
  anomalous: false,
  ...over,
});
/** Each price four times, so 3 prices are 12 trades (enough to compare) and 2 are 8 (not enough). */
const trades = (pool: string, usd: number[], over: Partial<TokenTrade> = {}) =>
  [usd, usd, usd, usd].flat().map((u) => trade(pool, u, over));
const market = (...t: TokenTrade[][]): TokenMarket => ({ trades: t.flat(), covered: [{ from: TS - 60, to: TS + 60 }] });

function evaluated(f: FillResult, m: TokenMarket) {
  const r = venueOf(f, m, NOW);
  if (r.status !== "evaluated") throw new Error(`not evaluated: ${r.reason}`);
  return r;
}
const reason = (f: FillResult, m: TokenMarket | undefined, now = NOW) => {
  const r = venueOf(f, m, now);
  return r.status === "not-evaluated" ? r.reason : r.status;
};

describe("best pool", () => {
  const m = market(trades("A", [9.8, 9.9, 10]), trades("B", [10.1, 10.2, 10.3]), trades("C", [10, 10, 10]));

  it("buy: the lowest median wins", () => {
    const r = evaluated(measured({ side: "buy" }), m);
    expect(r.best).toMatchObject({ pool: "A", trades: 12 });
    expect(r.best.price).toBeCloseTo(0.099, 12);
    expect(r.poolsCompared).toBe(3);
    expect(r.better).toBe(true);
    expect(r.gapBps).toBeCloseTo((0.1 / 0.099 - 1) * 1e4, 8);
    expect(r.costUsd).toBeCloseTo(100 * 0.001 * 100, 8); // 100 TKN × 0.001 SOL × $100
  });

  it("sell: the highest median wins", () => {
    const r = evaluated(measured({ side: "sell" }), m);
    expect(r.best.pool).toBe("B");
    expect(r.best.price).toBeCloseTo(0.102, 12);
    expect(r.gapBps).toBeCloseTo((1 - 0.1 / 0.102) * 1e4, 8);
    expect(r.costUsd).toBeCloseTo(100 * 0.002 * 100, 8);
  });

  it("own pool is best: evaluated, cost 0", () => {
    const worse = market(trades("A", [10.1, 10.1, 10.1]), trades("B", [10.2, 10.2, 10.2]));
    expect(evaluated(measured({ side: "buy" }), worse)).toMatchObject({ better: false, gapBps: 0, costUsd: 0 });
    const lower = market(trades("A", [9.9, 9.9, 9.9]));
    expect(evaluated(measured({ side: "sell" }), lower)).toMatchObject({ better: false, gapBps: 0, costUsd: 0 });
  });

  it("compares with the own pool's reference, not with the fill's price", () => {
    const r = evaluated(measured({ execPrice: 0.2 }), m);
    expect(r.ownPrice).toBe(0.1);
    expect(r.costUsd).toBeCloseTo(10, 8);
  });

  it("pools with fewer than 10 trades are ignored", () => {
    const r = evaluated(measured(), market(trades("thin", [9.7, 9.7]), trades("A", [9.9, 9.9, 9.9])));
    expect(r.best.pool).toBe("A");
    expect(r.poolsCompared).toBe(1);
  });

  it("leaves out the wallet's own trades, its transaction, anomalous trades and trades outside ±60s", () => {
    const r = evaluated(
      measured(),
      market(
        trades("W", [9.8, 9.8, 9.8], { trader: "me" }),
        trades("X", [9.8, 9.8, 9.8], { txHash: "mine" }),
        trades("Y", [9.8, 9.8, 9.8], { anomalous: true }),
        trades("Z", [9.8, 9.8, 9.8], { ts: TS + 61 }),
        trades("A", [9.9, 9.9, 9.9], { ts: TS - 60 }),
      ),
    );
    expect(r.best.pool).toBe("A");
    expect(r.poolsCompared).toBe(1);
  });

  it("the own pool's trades never count as another pool", () => {
    expect(reason(measured(), market(trades("own", [9, 9, 9])))).toBe("no-other-pool");
  });

  it("needs 10 trades on both sides: 9 is not evaluated, 10 is", () => {
    const pool = (k: number) => market(Array.from({ length: k }, () => trade("A", 9.9)));
    expect(reason(measured(), pool(9))).toBe("no-other-pool");
    expect(evaluated(measured(), pool(10)).best.trades).toBe(10);
    expect(reason(measured({}, { sampleSize: 9 }), m)).toBe("own-pool-thin");
    expect(reason(measured({}, { method: "same-pool-candle", sampleSize: 1 }), m)).toBe("own-pool-thin");
  });
});

describe("a pool the fill could have used", () => {
  it("only pools quoted in SOL, USDC or USDT count", () => {
    const usdt = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
    const exotic = trades("exotic", [9.6, 9.6, 9.6], { otherAddress: "VCF", otherUsd: 0.00005 });
    const r = evaluated(measured(), market(exotic, trades("A", [9.8, 9.8, 9.8], { otherAddress: usdt, otherUsd: 1 }), trades("B", [9.9, 9.9, 9.9])));
    expect(r.best.pool).toBe("A");
    expect(r.poolsCompared).toBe(2);
    expect(reason(measured(), market(exotic))).toBe("no-other-pool");
  });

  it("the pool must have traded at least the fill's size in the window", () => {
    const pool = (each: number) => market(trades("A", [9.8, 9.8, 9.8, 9.8], { volumeUsd: each }));
    expect(reason(measured(), pool(62.49))).toBe("no-other-pool");
    expect(evaluated(measured(), pool(62.5)).best).toMatchObject({ pool: "A", volumeUsd: 1000 });
    // Excluded trades don't add to a pool's size.
    const mine = trades("A", [9.8], { trader: "me", volumeUsd: 5000 });
    expect(reason(measured(), market(trades("A", [9.8, 9.8, 9.8], { volumeUsd: 80 }), mine))).toBe("no-other-pool");
  });

  it("a small, better-priced pool gives way to the best one that is big enough", () => {
    const r = evaluated(measured({ side: "sell" }), market(trades("dust", [10.3, 10.3, 10.3], { volumeUsd: 1 }), trades("A", [10.1, 10.1, 10.1])));
    expect(r.best.pool).toBe("A");
    expect(r.poolsCompared).toBe(1);
  });
});

describe("materiality", () => {
  /** Own reference so that a buy's best pool (0.1 SOL) is `gap` bps better. */
  const at = (gap: number) => evaluated(measured({}, { price: 0.1 * (1 + gap / 1e4) }), market(trades("A", [10, 10, 10])));

  it("a gap of 25 bps or less is within noise: evaluated, cost 0, real gap kept apart", () => {
    const r = at(24.9);
    expect(r).toMatchObject({ better: false, gapBps: 0, costUsd: 0 });
    expect(r.rawGapBps).toBeCloseTo(24.9, 6);
  });

  it("above 25 bps the whole gap counts, not just the part above", () => {
    const r = at(25.1);
    expect(r.better).toBe(true);
    expect(r.gapBps).toBeCloseTo(25.1, 6);
    expect(r.costUsd).toBeCloseTo(2.51, 6);
  });

  it("applies to sells too", () => {
    const sell = (usd: number) => evaluated(measured({ side: "sell" }), market(trades("A", [usd, usd, usd])));
    expect(sell(10.02).better).toBe(false);
    expect(sell(10.03).better).toBe(true);
  });
});

describe("quote conversion", () => {
  it("converts with the median USD price of the fill's quote token, whatever the other pool is quoted in", () => {
    const usdc = { otherAddress: USDC, otherUsd: 1 };
    const r = evaluated(
      measured(),
      market(
        trades("usdcPool", [9.69, 9.69, 9.69], usdc),
        // SOL seen at $90, $95 and $300: the median is 95, and the USDC side's $1 is not mixed in.
        [90, 95, 300].flatMap((otherUsd) => trades("A", [10], { otherUsd })),
      ),
    );
    expect(r.quoteUsd).toBe(95);
    expect(r.best.pool).toBe("usdcPool");
    expect(r.best.price).toBeCloseTo(9.69 / 95, 12);
  });
});

describe("not evaluated", () => {
  const ok = market(trades("A", [9.9, 9.9, 9.9]));

  it("unmeasured, set-aside and cross-pool-referenced fills", () => {
    expect(reason({ ...fill(), status: "unmeasured", reason: "no-market-data" }, ok)).toBe("unmeasured");
    const priced = { ...fill(), reference: ref(), slippageBps: 0, costUsd: 0 };
    expect(reason({ ...priced, status: "unreliable", reason: "fast-market" }, ok)).toBe("set-aside");
    expect(reason({ ...priced, status: "unreliable", reason: "beats-all-peers" }, ok)).toBe("set-aside");
    expect(reason(measured({}, { method: "cross-pool-peers" }), ok)).toBe("cross-pool-reference");
  });

  it("windows that weren't fetched in full", () => {
    expect(reason(measured(), undefined)).toBe("request-cap");
    expect(reason(measured(), { ...ok, covered: [] })).toBe("request-cap");
    expect(reason(measured(), { ...ok, covered: [{ from: TS - 59, to: TS + 60 }] })).toBe("request-cap");
    expect(venueOf(measured(), undefined, NOW, "fetch-failed")).toMatchObject({ reason: "fetch-failed" });
    // Two touching pieces are the whole window; so is a window cut short by "now".
    const pieces = [{ from: TS + 1, to: TS + 60 }, { from: TS - 60, to: TS }];
    expect(reason(measured(), { ...ok, covered: pieces })).toBe("evaluated");
    expect(reason(measured(), { ...ok, covered: [{ from: TS - 60, to: TS + 9 }] }, TS + 10)).toBe("evaluated");
  });

  it("no other pool with at least 10 trades", () => {
    expect(reason(measured(), market(trades("A", [9.9, 9.9]), trades("B", [9.9])))).toBe("no-other-pool");
  });

  it("fewer than 3 prices for the quote token", () => {
    expect(reason(measured(), market(trades("A", [9.9, 9.9, 9.9], { otherAddress: USDC, otherUsd: 1 })))).toBe(
      "no-quote-conversion",
    );
  });

  it("fast market: other pools' prices spread more than 5% (IQR / median)", () => {
    // Quartiles of [a, a, b, b] are a and b, so the spread is (b − a) / midpoint.
    expect(reason(measured(), market(trades("A", [9.7, 9.7, 9.7]), trades("B", [10.3, 10.3, 10.3])))).toBe("fast-market");
    expect(reason(measured(), market(trades("A", [9.8, 9.8, 9.8]), trades("B", [10.2, 10.2, 10.2])))).toBe("evaluated");
  });
});

describe("report", () => {
  it("adds up per token, names pools, and counts every fill once", () => {
    const fills = [
      measured({ id: "a" }),
      measured({ id: "b", side: "sell" }),
      measured({ id: "c", pool: { ...POOL, base: { ...BASE, address: "B2", symbol: "TWO" } } }),
      { ...fill({ id: "d" }), status: "unmeasured", reason: "no-market-data" } as FillResult,
    ];
    const m = market(trades("A", [9.9, 9.9, 9.9]));
    const results = fills.map((f, i) => venueOf(f, i === 2 ? undefined : m, NOW));
    const r = venueReport(fills, results, new Map([["own", POOL]]), 7);
    expect(r).toMatchObject({ fills: 4, evaluated: 2, better: 1, evaluatedNotionalUsd: 2000, requests: 7, maxRequests: 40 });
    expect(r.costUsd).toBeCloseTo(10, 8);
    expect(r.skipped["request-cap"]).toEqual({ fills: 1, notionalUsd: 1000 });
    expect(r.skipped.unmeasured.fills).toBe(1);
    expect(r.evaluated + Object.values(r.skipped).reduce((s, x) => s + x.fills, 0)).toBe(r.fills);
    expect(r.byToken).toHaveLength(1);
    expect(r.byToken[0]).toMatchObject({
      label: "TKN",
      evaluated: 2,
      better: 1,
      pairs: 1,
      top: { used: { name: "TKN / SOL", dexName: "Orca" }, best: { address: "A" }, fills: 1 },
    });
    expect(r.byToken[0]!.avgBps).toBeCloseTo((10 / 2000) * 1e4, 8);
  });
});

it("mergeIntervals joins overlapping and touching intervals", () => {
  expect(mergeIntervals([{ from: 50, to: 60 }, { from: 0, to: 10 }, { from: 11, to: 20 }, { from: 15, to: 30 }])).toEqual([
    { from: 0, to: 30 },
    { from: 50, to: 60 },
  ]);
});
