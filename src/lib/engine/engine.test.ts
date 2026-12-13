import { describe, expect, it } from "vitest";
import { byDex, byToken, overTime, risk, totals } from "./aggregate";
import {
  coveredHalfWidth,
  median,
  MIN_REFERENCE_TRADES,
  ownQuoteVolume,
  PEER_OUTLIER_MIN_BPS,
  PEER_OUTLIER_MIN_PEERS,
  pickReference,
  RISK_MIN_FILLS,
  RISK_MIN_MEASURED_USD,
} from "./reference";
import { measure, slippage } from "./slippage";
import type { Candle, Fill, FillResult, MarketTrade, PoolInfo, TokenMarket, TokenTrade } from "./types";

const POOL: PoolInfo = {
  address: "PooL1111111111111111111111111111111111111111",
  name: "MEME / USDC",
  dexId: "orca",
  dexName: "Orca",
  base: { address: "Meme111111111111111111111111111111111111111", symbol: "MEME", name: "Meme" },
  quote: { address: "Usdc111111111111111111111111111111111111111", symbol: "USDC", name: "USD Coin" },
};
const POOL2: PoolInfo = { ...POOL, address: "PooL2222222222222222222222222222222222222222", dexId: "raydium", dexName: "Raydium" };

const T0 = 1_800_000_000; // a minute boundary (1_800_000_000 % 60 === 0)
const WALLET = "WaLLet11111111111111111111111111111111111111";

function fill(p: Partial<Fill> & { side: Fill["side"]; baseAmount: number; quoteAmount: number }): Fill {
  const quoteUsd = p.quoteUsd ?? 1;
  return {
    id: p.id ?? `f-${Math.random()}`,
    txHash: p.txHash ?? `tx-${Math.random()}`,
    ts: p.ts ?? T0 + 30,
    wallet: WALLET,
    pool: p.pool ?? POOL,
    side: p.side,
    baseAmount: p.baseAmount,
    quoteAmount: p.quoteAmount,
    execPrice: p.quoteAmount / p.baseAmount,
    notionalUsd: p.notionalUsd ?? p.quoteAmount * quoteUsd,
    quoteUsd,
  };
}

const mkt = (price: number, dt = 0, extra: Partial<MarketTrade> = {}): MarketTrade => ({
  ts: T0 + 30 + dt,
  txHash: `m-${price}-${dt}-${Math.random()}`,
  trader: "Other1111111111111111111111111111111111111",
  price,
  anomalous: false,
  ...extra,
});

describe("slippage sign", () => {
  it("buy above the reference is a cost", () => {
    // paid 101 USDC for 100 MEME (1.01) vs reference 1.00 -> 100 bps, $1 cost
    const r = slippage(fill({ side: "buy", baseAmount: 100, quoteAmount: 101 }), 1.0);
    expect(r.slippageBps).toBeCloseTo(100, 9);
    expect(r.costUsd).toBeCloseTo(1, 9);
  });

  it("buy below the reference is price improvement (negative)", () => {
    const r = slippage(fill({ side: "buy", baseAmount: 100, quoteAmount: 99 }), 1.0);
    expect(r.slippageBps).toBeCloseTo(-100, 9);
    expect(r.costUsd).toBeCloseTo(-1, 9);
  });

  it("sell below the reference is a cost", () => {
    // sold 100 MEME for 99 USDC (0.99) vs reference 1.00 -> 100 bps, $1 cost
    const r = slippage(fill({ side: "sell", baseAmount: 100, quoteAmount: 99 }), 1.0);
    expect(r.slippageBps).toBeCloseTo(100, 9);
    expect(r.costUsd).toBeCloseTo(1, 9);
  });

  it("sell above the reference is price improvement (negative)", () => {
    const r = slippage(fill({ side: "sell", baseAmount: 100, quoteAmount: 101 }), 1.0);
    expect(r.slippageBps).toBeCloseTo(-100, 9);
    expect(r.costUsd).toBeCloseTo(-1, 9);
  });

  it("converts quote-token cost to USD with the quote's USD price", () => {
    // SOL-quoted pool, SOL = $150: overpaid 0.01 SOL -> $1.50
    const r = slippage(fill({ side: "buy", baseAmount: 1000, quoteAmount: 1.01, quoteUsd: 150 }), 0.001);
    expect(r.slippageBps).toBeCloseTo(100, 6);
    expect(r.costUsd).toBeCloseTo(1.5, 9);
  });

  it("fill exactly at the reference is zero", () => {
    const r = slippage(fill({ side: "sell", baseAmount: 5, quoteAmount: 10 }), 2);
    expect(r.slippageBps).toBe(0);
    expect(r.costUsd).toBe(0);
  });
});

describe("reference price", () => {
  it("median handles odd and even lengths", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(() => median([])).toThrow();
  });

  it("uses the median of other trades within ±60s", () => {
    const f = fill({ side: "buy", baseAmount: 100, quoteAmount: 102 });
    const trades = [mkt(1.0, -50), mkt(1.0, 10), mkt(1.02, 20), mkt(5.0, 61), mkt(0.1, -61)];
    const r = pickReference(f, trades, undefined);
    expect(r).toEqual({
      ok: true,
      reference: {
        method: "same-pool-peers",
        price: 1.0,
        sampleSize: 3,
        windowSeconds: 60,
        spread: expect.closeTo(0.01, 9),
        peerMin: 1.0,
        peerMax: 1.02,
      },
    });
  });

  it("leaves out the fill's own tx, the same wallet's other trades and anomalous trades", () => {
    const f = fill({ side: "buy", baseAmount: 100, quoteAmount: 102, txHash: "own-tx" });
    const trades = [
      mkt(1.0, -5),
      mkt(1.0, 5),
      mkt(1.0, 6),
      mkt(9.0, 0, { txHash: "own-tx" }), // own tx (e.g. the other leg / the fill itself)
      mkt(9.0, 1, { trader: WALLET }), // same wallet, different tx
      mkt(9.0, 2, { anomalous: true }),
    ];
    const r = pickReference(f, trades, undefined);
    expect(r.ok && r.reference.price).toBe(1.0);
    expect(r.ok && r.reference.sampleSize).toBe(3);
  });

  it(`falls back to the minute candle's close with fewer than ${MIN_REFERENCE_TRADES} other trades`, () => {
    const f = fill({ side: "buy", baseAmount: 100, quoteAmount: 102, ts: T0 + 30 });
    const candles: Candle[] = [
      { t: T0 - 60, close: 0.5, volume: 10_000 },
      { t: T0, close: 1.0, volume: 10_000 }, // fill's minute
    ];
    const r = pickReference(f, [mkt(0.9, 0), mkt(0.9, 1)], candles);
    expect(r).toEqual({ ok: true, reference: { method: "same-pool-candle", price: 1.0, sampleSize: 1 } });
  });

  it("does not use a candle from another minute", () => {
    const f = fill({ side: "buy", baseAmount: 100, quoteAmount: 102, ts: T0 + 30 });
    const r = pickReference(f, [], [{ t: T0 - 60, close: 1.0, volume: 10_000 }]);
    expect(r).toEqual({ ok: false, reason: "no-market-data" });
  });

  it("ignores a candle that is mostly the wallet's own trades (quote-unit volume)", () => {
    const a = fill({ side: "sell", baseAmount: 100, quoteAmount: 40, ts: T0 + 5 });
    const b = fill({ side: "sell", baseAmount: 100, quoteAmount: 40, ts: T0 + 50 });
    const other = fill({ side: "sell", baseAmount: 100, quoteAmount: 999, ts: T0 + 20, pool: POOL2 });
    // candle volume 100 quote; own volume in this pool+minute = 80 -> 80%
    const candles = [{ t: T0, close: 0.4, volume: 100 }];
    expect(ownQuoteVolume(a, [a, b, other])).toBe(80);
    expect(pickReference(a, [], candles, [a, b, other])).toEqual({ ok: false, reason: "candle-is-own-trade" });
    // with only this fill (40%) the candle is usable
    expect(pickReference(a, [], candles, [a]).ok).toBe(true);
  });
});

describe("same-pool window cut off by the page limit", () => {
  const f = fill({ side: "buy", baseAmount: 100, quoteAmount: 101 });
  // Prices rise after the fill: a window holding only the later trades would read 1.5.
  const trades = [mkt(1, -5), mkt(1, 0), mkt(1, 5), mkt(1.5, 20), mkt(1.5, 30), mkt(1.5, 40), mkt(1.5, 50)];
  const cut = (before: number) => [{ from: f.ts - before, to: f.ts + 60 }];

  it("shrinks to the same width on both sides of the fill", () => {
    const r = pickReference(f, trades, undefined, [f], undefined, cut(10));
    expect(r.ok && r.reference).toMatchObject({ method: "same-pool-peers", price: 1, sampleSize: 3, windowSeconds: 10 });
  });

  it("with fewer than 3 peers left it falls to the candle, then to unmeasured", () => {
    const candles = [{ t: T0, close: 1.2, volume: 1e6 }];
    for (const before of [4, 0, -1]) {
      const r = pickReference(f, trades, candles, [f], undefined, cut(before));
      expect(r.ok && r.reference).toMatchObject({ method: "same-pool-candle", price: 1.2 });
      expect(pickReference(f, trades, undefined, [f], undefined, cut(before))).toEqual({ ok: false, reason: "no-market-data" });
    }
  });

  it("uses the whole ±60s when all of it is held", () => {
    const r = pickReference(f, trades, undefined, [f], undefined, cut(60));
    expect(r.ok && r.reference).toMatchObject({ sampleSize: 7, windowSeconds: 60 });
  });
});

describe("no data never means zero slippage", () => {
  it("a fill with no trades and no candle is unmeasured and carries no cost", () => {
    const r = measure(fill({ side: "buy", baseAmount: 100, quoteAmount: 150 }), [], []);
    expect(r.status).toBe("unmeasured");
    expect(r.status === "unmeasured" && r.reason).toBe("no-market-data");
    expect("costUsd" in r).toBe(false);
    expect("slippageBps" in r).toBe(false);
  });

  it("undefined market data is also unmeasured", () => {
    expect(measure(fill({ side: "sell", baseAmount: 1, quoteAmount: 1 }), undefined, undefined).status).toBe("unmeasured");
  });

  it("a fill with a zero amount is unmeasured as bad data", () => {
    const f = { ...fill({ side: "buy", baseAmount: 1, quoteAmount: 1 }), execPrice: 0 };
    const r = measure(f, [mkt(1), mkt(1), mkt(1)], undefined);
    expect(r.status === "unmeasured" && r.reason).toBe("bad-fill-data");
  });
});

describe("aggregates", () => {
  // Median 1.00; the 0.995 buy sits inside the peer range, so it counts as ordinary price improvement.
  const trades = [mkt(0.99, -1), mkt(1.0, 0), mkt(1.01, 1)];
  const results: FillResult[] = [
    measure(fill({ side: "buy", baseAmount: 100, quoteAmount: 101, ts: T0 + 30 }), trades, undefined), // +$1, 100bps
    measure(fill({ side: "sell", baseAmount: 100, quoteAmount: 98, ts: T0 + 30 }), trades, undefined), // +$2, 200bps
    measure(fill({ side: "buy", baseAmount: 100, quoteAmount: 99.5, ts: T0 + 30 }), trades, undefined), // -$0.5 improvement
    measure(fill({ side: "buy", baseAmount: 100, quoteAmount: 300, ts: T0 + 3 * 3600, pool: POOL2 }), [], []), // unmeasured
  ];

  it("totals count unmeasured fills separately and leave them out of cost", () => {
    const t = totals(results);
    expect(t.fills).toBe(4);
    expect(t.measured).toBe(3);
    expect(t.unmeasured).toBe(1);
    expect(t.costUsd).toBeCloseTo(2.5, 9);
    expect(t.grossCostUsd).toBeCloseTo(3, 9);
    expect(t.improvementUsd).toBeCloseTo(0.5, 9);
    expect(t.notionalUsd).toBeCloseTo(101 + 98 + 99.5 + 300, 9);
    expect(t.unmeasuredNotionalUsd).toBeCloseTo(300, 9);
    expect(t.avgBps).toBeCloseTo((2.5 / 298.5) * 1e4, 6);
  });

  it("per DEX and per token buckets add up to the totals", () => {
    const d = byDex(results);
    expect(d.map((b) => b.key)).toEqual(["orca", "raydium"]); // measured first, by cost
    expect(d[1]!.avgBps).toBeNull();
    expect(d[1]!.unmeasured).toBe(1);
    const sum = (bs: { costUsd: number }[]) => bs.reduce((s, b) => s + b.costUsd, 0);
    expect(sum(d)).toBeCloseTo(totals(results).costUsd, 9);
    expect(sum(byToken(results))).toBeCloseTo(totals(results).costUsd, 9);
  });

  it("over time: hourly buckets with gaps filled and a running total", () => {
    const o = overTime(results);
    expect(o.granularity).toBe("hour");
    expect(o.buckets).toHaveLength(4); // T0 hour .. T0+3h, the two empty hours included
    expect(o.buckets[1]!.fills).toBe(0);
    expect(o.buckets.at(-1)!.cumulativeCostUsd).toBeCloseTo(2.5, 9);
    expect(o.buckets.at(-1)!.unmeasured).toBe(1);
  });
});

describe("cross-pool peers (tier 3)", () => {
  // Fill: buy 1000 MEME for 1.1 SOL in POOL (MEME/SOL). SOL = $100 -> paid $0.11 per MEME.
  const SOLM = "So11111111111111111111111111111111111111112";
  const USDCM = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const memeSol: PoolInfo = { ...POOL, name: "MEME / SOL", quote: { address: SOLM, symbol: "SOL", name: "Wrapped SOL" } };
  const f = fill({ side: "buy", baseAmount: 1000, quoteAmount: 1.1, quoteUsd: 100, pool: memeSol, txHash: "own" });

  const tt = (p: Partial<TokenTrade>): TokenTrade => ({
    ts: f.ts,
    txHash: `x-${Math.random()}`,
    trader: "Other1111111111111111111111111111111111111",
    pool: "OtherPooL111111111111111111111111111111111",
    tokenUsd: 0.1,
    otherAddress: SOLM,
    otherUsd: 100,
    anomalous: false,
    ...p,
  });
  const covered = [{ from: f.ts - 60, to: f.ts + 60 }];

  it("prices the fill against other pools, converted into the fill's quote with the market quote price", () => {
    const market: TokenMarket = {
      covered,
      trades: [
        tt({ tokenUsd: 0.1 }), // MEME/SOL elsewhere, SOL priced at $100
        tt({ tokenUsd: 0.1, ts: f.ts - 30 }),
        tt({ tokenUsd: 0.1, otherAddress: USDCM, otherUsd: 1 }), // MEME/USDC: counts for MEME, not for SOL
        tt({ tokenUsd: 0.1, ts: f.ts + 20 }),
      ],
    };
    const r = measure(f, [], [], [f], market);
    if (r.status !== "measured") throw new Error(`expected measured, got ${r.status === "unmeasured" ? r.reason : r.status}`);
    expect(r.reference.method).toBe("cross-pool-peers");
    expect(r.reference.sampleSize).toBe(4);
    expect(r.reference.quoteSampleSize).toBe(3);
    expect(r.reference.price).toBeCloseTo(0.001, 12); // $0.10 / $100 = 0.001 SOL per MEME
    expect(r.slippageBps).toBeCloseTo(1000, 6); // paid 0.0011 vs 0.001
    expect(r.costUsd).toBeCloseTo(10, 6); // 0.1 SOL over * $100
  });

  it("comes after the same-pool tiers", () => {
    const market: TokenMarket = { covered, trades: [tt({}), tt({}), tt({})] };
    const samePool = [mkt(0.0011, 1), mkt(0.0011, 2), mkt(0.0011, 3)];
    const r = measure(f, samePool, [], [f], market);
    expect(r.status === "measured" && r.reference.method).toBe("same-pool-peers");
  });

  it("leaves out the wallet's own trades, its own tx, the fill's own pool and anomalous trades", () => {
    const market: TokenMarket = {
      covered,
      trades: [
        tt({}),
        tt({}),
        tt({ trader: WALLET, tokenUsd: 9 }),
        tt({ txHash: "own", tokenUsd: 9 }),
        tt({ pool: memeSol.address, tokenUsd: 9 }),
        tt({ anomalous: true, tokenUsd: 9 }),
      ],
    };
    const r = measure(f, [], [], [f], market);
    // only 2 usable peers -> not enough
    expect(r.status === "unmeasured" && r.reason).toBe("no-market-data");
  });

  it("no cross-pool data stays unmeasured (never zero)", () => {
    const r = measure(f, [], [], [f], { covered, trades: [] });
    expect(r.status).toBe("unmeasured");
    expect("costUsd" in r).toBe(false);
  });

  it("keeps the own-candle reason when cross-pool has nothing either", () => {
    const candles = [{ t: Math.floor(f.ts / 60) * 60, close: 0.0011, volume: 1.2 }]; // fill is 1.1 of 1.2
    const r = measure(f, [], candles, [f], { covered, trades: [] });
    expect(r.status === "unmeasured" && r.reason).toBe("candle-is-own-trade");
  });

  it("the own-candle reason doesn't depend on what the cross-pool tier had loaded", () => {
    const candles = [{ t: Math.floor(f.ts / 60) * 60, close: 0.0011, volume: 1.2 }];
    const unpriced = [1, 2, 3].map(() => tt({ otherAddress: USDCM, otherUsd: 1 })); // peers, but nobody priced SOL
    const markets: (TokenMarket | undefined)[] = [undefined, { covered: [], trades: [] }, { covered, trades: [] }, { covered, trades: unpriced }];
    for (const m of markets) {
      const r = measure(f, [], candles, [f], m);
      expect(r.status === "unmeasured" && r.reason).toBe("candle-is-own-trade");
    }
  });

  it("without a market price for the quote token it is unmeasured (no-quote-conversion)", () => {
    const market: TokenMarket = {
      covered,
      trades: [1, 2, 3].map(() => tt({ otherAddress: USDCM, otherUsd: 1 })), // nobody priced SOL
    };
    const r = measure(f, [], [], [f], market);
    expect(r.status === "unmeasured" && r.reason).toBe("no-quote-conversion");
  });

  it("narrows the window symmetrically when the fetched data doesn't cover ±60s", () => {
    expect(coveredHalfWidth(1000, [{ from: 940, to: 1060 }])).toBe(60);
    expect(coveredHalfWidth(1000, [{ from: 990, to: 1060 }])).toBe(10);
    expect(coveredHalfWidth(1000, [{ from: 900, to: 979 }, { from: 980, to: 1030 }])).toBe(30); // touching merge
    expect(coveredHalfWidth(1000, [{ from: 1001, to: 1060 }])).toBe(-1);

    // A trade 20s away is outside a 10s window and is not used.
    const market: TokenMarket = {
      covered: [{ from: f.ts - 10, to: f.ts + 60 }],
      trades: [tt({}), tt({}), tt({ ts: f.ts + 5 }), tt({ ts: f.ts + 20, tokenUsd: 5 })],
    };
    const r = measure(f, [], [], [f], market);
    if (r.status !== "measured") throw new Error("expected measured");
    expect(r.reference.windowSeconds).toBe(10);
    expect(r.reference.sampleSize).toBe(3);
    expect(r.reference.tokenUsd).toBeCloseTo(0.1, 12);
  });
});

describe("fast markets: measured, unreliable benchmark", () => {
  const calm = [mkt(1.0, -1), mkt(1.0, 0), mkt(1.01, 1)];
  const wild = [mkt(0.5, -1), mkt(0.8, 0), mkt(1.0, 1), mkt(1.5, 2), mkt(2.0, 3)]; // IQR 0.8..1.5 over median 1.0
  const a = measure(fill({ side: "buy", baseAmount: 100, quoteAmount: 101 }), calm, undefined);
  const b = measure(fill({ side: "buy", baseAmount: 100, quoteAmount: 50, pool: POOL2 }), wild, undefined);

  it("a reference spread above 5% (IQR / median) makes the fill unreliable, still priced", () => {
    expect(a.status).toBe("measured");
    if (b.status !== "unreliable") throw new Error(`expected unreliable, got ${b.status}`);
    expect(b.reference.spread).toBeCloseTo(0.7, 9);
    expect(b.slippageBps).toBeCloseTo(-5000, 9); // paid 0.5 vs median 1.0
    expect(b.costUsd).toBeCloseTo(-50, 9);
  });

  it("exactly 5% is still reliable (the rule is strictly above)", () => {
    // sorted 0.95, 0.975, 1.0, 1.025, 1.05 -> IQR 0.975..1.025 = 0.05 over median 1.0
    const edge = [mkt(0.95, -2), mkt(0.975, -1), mkt(1.0, 0), mkt(1.025, 1), mkt(1.05, 2)];
    const r = measure(fill({ side: "buy", baseAmount: 100, quoteAmount: 100 }), edge, undefined);
    expect(r.status).toBe("measured");
  });

  it("is left out of net cost, gross, improvement and averages, and totalled apart", () => {
    const t = totals([a, b]);
    const aCost = a.status === "measured" ? a.costUsd : NaN;
    expect(t.measured).toBe(1);
    expect(t.unmeasured).toBe(0);
    expect(t.unreliable).toMatchObject({ fills: 1, notionalUsd: 50, costUsd: expect.closeTo(-50, 9) });
    expect(t.unreliable.byReason["fast-market"]).toMatchObject({ fills: 1, notionalUsd: 50 });
    expect(t.unreliable.byReason["beats-all-peers"].fills).toBe(0);
    expect(t.costUsd).toBeCloseTo(aCost, 9);
    expect(t.improvementUsd).toBe(0);
    expect(t.measuredNotionalUsd).toBeCloseTo(101, 9);
    expect(t.unmeasuredNotionalUsd).toBe(0);
    expect(t.avgBps).toBeCloseTo((aCost / 101) * 1e4, 9);
  });

  it("gets its own reference-mix segment, not its tier's", () => {
    const mix = totals([a, b]).referenceMix;
    expect(mix["same-pool-peers"]).toEqual({ fills: 1, notionalUsd: 101 });
    expect(mix.unreliable).toEqual({ fills: 1, notionalUsd: 50 });
    expect(mix.unmeasured.fills).toBe(0);
  });

  it("is counted but costs nothing in every bucket and over time", () => {
    const dex = byDex([a, b]);
    const ray = dex.find((d) => d.key === "raydium")!;
    expect(ray).toMatchObject({ fills: 1, measured: 0, unreliable: 1, unreliableNotionalUsd: 50, costUsd: 0, avgBps: null });
    expect(dex.at(-1)!.key).toBe("raydium"); // nothing measured -> sorted last
    const ot = overTime([a, b]);
    expect(ot.buckets.at(-1)!.cumulativeCostUsd).toBeCloseTo(a.status === "measured" ? a.costUsd : NaN, 9);
    expect(ot.buckets.reduce((s, x) => s + x.unreliable, 0)).toBe(1);
  });
});

describe("one-directional outlier rule: beats every peer -> unreliable, worse than every peer -> still counted", () => {
  // Calm window of 10 peers (spread < 1%), 0.99 .. 1.01, median 1.00.
  const peers = [0.99, 0.995, 0.998, 1.0, 1.0, 1.0, 1.0, 1.002, 1.005, 1.01].map((p, i) => mkt(p, i - 5));
  const buy = (quoteAmount: number, pool = POOL) => measure(fill({ side: "buy", baseAmount: 100, quoteAmount, pool }), peers, undefined);
  const sell = (quoteAmount: number, pool = POOL) => measure(fill({ side: "sell", baseAmount: 100, quoteAmount, pool }), peers, undefined);

  it("a buy far below the lowest peer price is unreliable (beats-all-peers), still priced", () => {
    const r = buy(95); // 0.95 is 404 bps below 0.99
    if (r.status !== "unreliable") throw new Error(`expected unreliable, got ${r.status}`);
    expect(r.reason).toBe("beats-all-peers");
    expect(r.reference.spread).toBeLessThan(0.05); // not a fast market
    expect(r.slippageBps).toBeCloseTo(-500, 9);
    expect(r.costUsd).toBeCloseTo(-5, 9);
  });

  it("a sell far above the highest peer price is unreliable (beats-all-peers)", () => {
    const r = sell(105); // 1.05 > 1.01
    expect(r.status === "unreliable" && r.reason).toBe("beats-all-peers");
  });

  it("a fill inside the range, or just past it, is measured and untagged", () => {
    for (const r of [buy(99), sell(101), buy(99.5), sell(100.5), buy(98.5), sell(101.5), buy(101.5), sell(98.5)]) {
      expect(r.status).toBe("measured");
      expect(r.status === "measured" && r.worseThanAllPeers).toBeFalsy();
    }
  });

  it("a buy far above the highest peer price stays measured and counted, tagged worse-than-all-peers", () => {
    const r = buy(105);
    if (r.status !== "measured") throw new Error(`expected measured, got ${r.status}`);
    expect(r.worseThanAllPeers).toBe(true);
    expect(r.slippageBps).toBeCloseTo(500, 9);
  });

  it("a sandwiched sell (filled far below every peer) stays measured and counts in full", () => {
    // Attacker front-runs to 0.90, victim sells 100 at 0.90 while everyone else in the window trades ~1.00.
    const victim = sell(90);
    if (victim.status !== "measured") throw new Error(`expected measured, got ${victim.status}`);
    expect(victim.worseThanAllPeers).toBe(true);
    expect(victim.costUsd).toBeCloseTo(10, 9);
    const ordinary = buy(100.5);
    const t = totals([victim, ordinary]);
    expect(t.measured).toBe(2);
    expect(t.costUsd).toBeCloseTo(10 + 0.5, 9);
    expect(t.grossCostUsd).toBeCloseTo(10.5, 9);
    expect(t.worseThanAllPeers).toEqual({ fills: 1, notionalUsd: 90, costUsd: expect.closeTo(10, 9) });
    expect(t.unreliable.fills).toBe(0);
    expect(byDex([victim, ordinary])[0]!.costUsd).toBeCloseTo(10.5, 9);
  });

  it("beats-all-peers fills get the same exclusions as fast-market fills", () => {
    const lucky = buy(95, POOL2);
    const ordinary = buy(100.5);
    const t = totals([lucky, ordinary]);
    expect(t.measured).toBe(1);
    expect(t.costUsd).toBeCloseTo(0.5, 9);
    expect(t.improvementUsd).toBe(0);
    expect(t.avgBps).toBeCloseTo((0.5 / 100.5) * 1e4, 9);
    expect(t.unreliable.byReason["beats-all-peers"]).toEqual({ fills: 1, notionalUsd: 95, costUsd: expect.closeTo(-5, 9) });
    expect(t.referenceMix.unreliable).toEqual({ fills: 1, notionalUsd: 95 });
    const ray = byDex([lucky, ordinary]).find((d) => d.key === "raydium")!;
    expect(ray).toMatchObject({ measured: 0, unreliable: 1, costUsd: 0, avgBps: null });
    expect(overTime([lucky, ordinary]).buckets.at(-1)!.cumulativeCostUsd).toBeCloseTo(0.5, 9);
  });

  it("works on the cross-pool tier, with the peer range converted into the fill's quote", () => {
    const SOLM = "So11111111111111111111111111111111111111112";
    const memeSol: PoolInfo = { ...POOL, name: "MEME / SOL", quote: { address: SOLM, symbol: "SOL", name: "Wrapped SOL" } };
    const tt = (tokenUsd: number): TokenTrade => ({
      ts: T0 + 30, txHash: `x-${Math.random()}`, trader: "Other1111111111111111111111111111111111111",
      pool: "OtherPooL111111111111111111111111111111111", tokenUsd, otherAddress: SOLM, otherUsd: 100, anomalous: false,
    });
    const trades = [tt(0.099), ...Array.from({ length: 8 }, () => tt(0.1)), tt(0.101)];
    const market: TokenMarket = { covered: [{ from: T0 - 30, to: T0 + 90 }], trades };
    // Peers 0.00099 .. 0.00101 SOL per MEME. Buy at 0.00095 beats them all; buy at 0.00105 is worse than all.
    const lo = measure(fill({ side: "buy", baseAmount: 1000, quoteAmount: 0.95, quoteUsd: 100, pool: memeSol }), [], [], undefined, market);
    const hi = measure(fill({ side: "buy", baseAmount: 1000, quoteAmount: 1.05, quoteUsd: 100, pool: memeSol }), [], [], undefined, market);
    expect(lo.status === "unreliable" && lo.reason).toBe("beats-all-peers");
    expect(hi.status === "measured" && hi.reference.method === "cross-pool-peers" && hi.worseThanAllPeers).toBe(true);
    expect(hi.status === "measured" && hi.reference.peerMax).toBeCloseTo(0.00101, 12);
  });

  it("candle references have no peer range and are never flagged", () => {
    const r = measure(fill({ side: "buy", baseAmount: 100, quoteAmount: 50 }), [], [{ t: T0, close: 1.0, volume: 10_000 }]);
    expect(r.status).toBe("measured");
    expect(r.status === "measured" && r.worseThanAllPeers).toBeFalsy();
  });
});

describe(`outlier thresholds: >=${PEER_OUTLIER_MIN_PEERS} peers and >${PEER_OUTLIER_MIN_BPS} bps past the edge, both directions`, () => {
  // Peers from 100 to 125 (median 110, spread 0). 1% of each edge is exact in binary: 99 / 126.25 sit exactly 100 bps out.
  const window = (n: number) => [100, ...Array.from({ length: n - 2 }, () => 110), 125].map((p, i) => mkt(p, i - 5));
  const at = (side: Fill["side"], px: number, n = PEER_OUTLIER_MIN_PEERS) =>
    measure(fill({ side, baseAmount: 1, quoteAmount: px }), window(n), undefined);
  const tag = (r: FillResult) =>
    r.status === "unreliable" ? r.reason : r.status === "measured" && r.worseThanAllPeers ? "worse" : r.status;

  it("the thresholds are 10 peers and 100 bps", () => {
    expect([PEER_OUTLIER_MIN_PEERS, PEER_OUTLIER_MIN_BPS]).toEqual([10, 100]);
  });

  it("beats-all: exactly 100 bps past the best peer stays measured, just over is unreliable", () => {
    expect(tag(at("buy", 99))).toBe("measured"); // 100 bps below the lowest (100)
    expect(tag(at("buy", 98.99))).toBe("beats-all-peers"); // 101 bps
    expect(tag(at("sell", 126.25))).toBe("measured"); // 100 bps above the highest (125)
    expect(tag(at("sell", 126.5))).toBe("beats-all-peers"); // 120 bps
  });

  it("worse-than-all: exactly 100 bps past the worst peer is untagged, just over is tagged (and still counted)", () => {
    expect(tag(at("buy", 126.25))).toBe("measured");
    expect(tag(at("buy", 126.5))).toBe("worse");
    expect(tag(at("sell", 99))).toBe("measured");
    expect(tag(at("sell", 98.99))).toBe("worse");
    const r = at("sell", 98.99);
    expect(r.status === "measured" && r.costUsd).toBeGreaterThan(0);
  });

  it("with 9 peers nothing is judged, however far out; with exactly 10 it is", () => {
    const n = PEER_OUTLIER_MIN_PEERS;
    for (const [side, px, expected] of [
      ["buy", 50, "beats-all-peers"],
      ["sell", 250, "beats-all-peers"],
      ["buy", 250, "worse"],
      ["sell", 50, "worse"],
    ] as const) {
      const few = at(side, px, n - 1);
      expect(few.status === "measured" && few.reference.sampleSize).toBe(n - 1);
      expect(tag(few)).toBe("measured");
      expect(tag(at(side, px, n))).toBe(expected);
    }
  });
});

describe(`risk summary (ranked with >=${RISK_MIN_FILLS} measured fills and >=$${RISK_MIN_MEASURED_USD})`, () => {
  const flat = [mkt(1, -1), mkt(1, 0), mkt(1, 1)];
  const at = (pool: PoolInfo, quoteAmount: number, base = 100) =>
    measure(fill({ side: "buy", baseAmount: base, quoteAmount, pool }), flat, undefined);
  const times = (k: number, f: () => FillResult) => Array.from({ length: k }, f);
  const MEME2: PoolInfo = { ...POOL2, base: { address: "Meme222222222222222222222222222222222222222", symbol: "MEME2", name: "Meme 2" } };

  it("the thresholds are 5 fills and $1,000", () => {
    expect([RISK_MIN_FILLS, RISK_MIN_MEASURED_USD]).toEqual([5, 1000]);
  });

  it("picks the DEX and the token with the highest volume-weighted bps", () => {
    // Orca (MEME): 5 x 300 bps on $1,030. Raydium (MEME2): 5 x 200 bps on $1,020.
    const fills = [...times(5, () => at(POOL, 1030, 1000)), ...times(5, () => at(MEME2, 1020, 1000))];
    const r = risk(byDex(fills), byToken(fills));
    expect(r.worstDex).toMatchObject({ key: "orca", label: "Orca", measured: 5, of: 2 });
    expect(r.worstDex!.avgBps).toBeCloseTo((150 / 5150) * 1e4, 9);
    expect(r.worstToken).toMatchObject({ label: "MEME", of: 2 });
  });

  it("ranks by bps, not by dollars", () => {
    // Orca: 10 bps on $50,050 ($50). Raydium: 500 bps on $5,250 ($250 -- but compare per dollar).
    const fills = [...times(5, () => at(POOL, 10_010, 10_000)), ...times(5, () => at(MEME2, 1050, 1000))];
    expect(risk(byDex(fills), byToken(fills)).worstDex!.key).toBe("raydium");
  });

  it("fill-count edge: 4 measured fills aren't ranked, 5 are", () => {
    const big = (k: number) => [...times(k, () => at(MEME2, 5000, 1000)), ...times(5, () => at(POOL, 1010, 1000))];
    // Raydium has the worse bps (40x) but only 4 fills -> Orca is the only ranked DEX.
    expect(risk(byDex(big(4)), byToken(big(4))).worstDex).toMatchObject({ key: "orca", of: 1 });
    expect(risk(byDex(big(5)), byToken(big(5))).worstDex).toMatchObject({ key: "raydium", of: 2 });
  });

  it("volume edge: $999.99 of measured volume isn't ranked, exactly $1,000 is", () => {
    // 5 fills of $200 = $1,000 exactly; trim one fill by a cent to drop under.
    const five = (last: number) => [...times(4, () => at(POOL, 200)), at(POOL, last)];
    expect(risk(byDex(five(199.99)), byToken(five(199.99)))).toEqual({ worstDex: null, worstToken: null });
    expect(risk(byDex(five(200)), byToken(five(200))).worstDex).toMatchObject({ key: "orca", measured: 5, of: 1 });
  });

  it("ignores fast-market and unmeasured fills, and is null when no bucket qualifies", () => {
    const wild = [mkt(0.5, -1), mkt(0.8, 0), mkt(1.0, 1), mkt(1.5, 2), mkt(2.0, 3)];
    const fast = times(5, () => measure(fill({ side: "buy", baseAmount: 1000, quoteAmount: 3000, pool: POOL2 }), wild, undefined));
    const none = times(5, () => measure(fill({ side: "buy", baseAmount: 1000, quoteAmount: 3000, pool: POOL2 }), [], undefined));
    expect(fast[0]!.status).toBe("unreliable");
    expect(none[0]!.status).toBe("unmeasured");
    const all = [...fast, ...none];
    expect(risk(byDex(all), byToken(all))).toEqual({ worstDex: null, worstToken: null });
    const ok = times(5, () => at(POOL, 1010, 1000));
    expect(risk(byDex([...ok, ...all]), byToken(ok))).toMatchObject({ worstDex: { key: "orca", of: 1 } });
  });
});
