// Tests against real Coingecko responses saved in fixtures/ (no network).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyzeWallet, mergeWindows, parsePools, subtractIntervals } from "./analyze";
import type { CgPage, CgPoolsMulti, CgTrade, CgWalletTrade } from "./cg/types";
import { ttlSeconds } from "./cg/client";
import { toFill, toMarketTrade, toUnix } from "./engine/normalize";
import { PEER_OUTLIER_MIN_BPS, PEER_OUTLIER_MIN_PEERS, pickReference, VOLATILE_SPREAD } from "./engine/reference";
import { measure } from "./engine/slippage";
import type { Fill, PoolInfo } from "./engine/types";
import { loadRecording } from "./replay";

const json = <T>(p: string): T => JSON.parse(readFileSync(new URL(`../../fixtures/${p}`, import.meta.url), "utf8")) as T;

const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const pools = parsePools(json<CgPoolsMulti>("phase0/pools-multi.include-tokens-dex.json"));
const solUsdc = pools.find((p) => p.name === "SOL / USDC")!;

describe("pool metadata", () => {
  it("reads base, quote and dex from pools/multi", () => {
    expect(solUsdc).toMatchObject({
      dexId: "orca",
      dexName: "Orca",
      base: { address: SOL, symbol: "SOL" },
      quote: { address: USDC, symbol: "USDC" },
    });
  });
});

describe("real SOL/USDC fills (hand-computed in Python, see MORNING.md)", () => {
  const range = json<CgPage<CgTrade>>("phase0/pool-trades-range.sol-usdc-orca.120s.json");
  const market = range.data.map((t) => toMarketTrade(t.attributes, SOL)!);

  /** Treat one of the pool's trades as "the wallet's fill". */
  function asFill(id: string): Fill {
    const t = range.data.find((x) => x.id === id)!;
    const wt: CgWalletTrade = {
      ...t,
      attributes: { ...t.attributes, pool_address: solUsdc.address, pool_dex: "orca" },
    };
    return toFill(wt, solUsdc as PoolInfo)!;
  }

  it("Coingecko's kind matches our base-token side for every trade", () => {
    for (const t of range.data) {
      const side = t.attributes.to_token_address === SOL ? "buy" : "sell";
      expect(t.attributes.kind).toBe(side);
    }
  });

  it("the USD prices are worked out from each trade itself (why we can't use them as the market price)", () => {
    for (const { attributes: a } of range.data) {
      const fromUsd = Number(a.from_token_amount) * Number(a.price_from_in_usd);
      const toUsd = Number(a.to_token_amount) * Number(a.price_to_in_usd);
      expect(Math.abs(fromUsd - toUsd) / Number(a.volume_in_usd)).toBeLessThan(1e-6);
    }
  });

  it("buy: execution price, reference and price improvement", () => {
    const f = asFill(
      "solana_480033416_5PzTUPNCzNbyfWFf7nTRc4W5xf1SzssTYWq2sRgfp88qLLCDLraYbrjjmKqC8kU8bBGTYhWG3T6V8BLug4ACXEuh_40_1796955932",
    );
    expect(f.side).toBe("buy");
    expect(f.execPrice).toBeCloseTo(58.157546443678676, 9);
    const r = measure(f, market, undefined);
    if (r.status !== "measured") throw new Error("expected measured");
    expect(r.reference.method).toBe("same-pool-peers");
    expect(r.reference.sampleSize).toBe(97);
    expect(r.reference.price).toBeCloseTo(58.18005398845851, 9);
    expect(r.slippageBps).toBeCloseTo(-3.8686015630545088, 6);
    expect(r.costUsd).toBeCloseTo(-1.356362422975611, 6);
  });

  it("sell: execution price, reference and cost", () => {
    const f = asFill(
      "solana_480033561_5ccaStn8HscRFXYknf5GKxCn5gKLp5HmHGFMp9cpmYuQtFEunqPKAoy5w2TToDecgsw9Z8K3Q8G6m9Jh6uJNjcY_94_1796955928",
    );
    expect(f.side).toBe("sell");
    const r = measure(f, market, undefined);
    if (r.status !== "measured") throw new Error("expected measured");
    expect(r.reference.sampleSize).toBe(83);
    expect(r.reference.price).toBeCloseTo(58.18368557159279, 9);
    expect(r.slippageBps).toBeCloseTo(11.80318339908251, 6);
    expect(r.costUsd).toBeCloseTo(0.481319765040394, 6);
  });

  it("a fill an hour away from any market data is unmeasured", () => {
    const f = { ...asFill(range.data[0]!.id), ts: toUnix(range.data[0]!.attributes.block_timestamp) + 3600 };
    expect(pickReference(f, market, []).ok).toBe(false);
  });
});

describe("request planning", () => {
  it("merges overlapping ±60s windows and never asks for the future", () => {
    expect(mergeWindows([1000, 1050, 2000], 10_000)).toEqual([
      { from: 940, to: 1110 },
      { from: 1940, to: 2060 },
    ]);
    expect(mergeWindows([9990], 10_000)).toEqual([{ from: 9930, to: 9999 }]);
  });

  it("caches old history for long and fresh data briefly", () => {
    const now = 2_000_000_000;
    expect(ttlSeconds(`/x/trades/range?from=1&to=${now - 3600}`, now)).toBe(7 * 86400);
    expect(ttlSeconds(`/x/trades/range?from=1&to=${now - 10}`, now)).toBe(60);
    expect(ttlSeconds(`/onchain/networks/solana/wallets/abc/trades`, now)).toBe(120);
  });
});

const RECORDINGS = ["demo-6kD1", "demo-76xX", "demo-Ctd7"];

it("every demo wallet has a recording, and every recording is a demo wallet", async () => {
  const { DEMO_WALLETS } = await import("./demo");
  expect(DEMO_WALLETS.map((d) => d.dir).sort()).toEqual([...RECORDINGS].sort());
  for (const d of DEMO_WALLETS) {
    const { rec } = loadRecording(new URL(`../../fixtures/${d.dir}`, import.meta.url).pathname);
    expect(rec.wallet).toBe(d.wallet);
  }
});

describe.each(RECORDINGS)("recorded run %s, replayed", (dir) => {
  it("replays with every request recorded and internally consistent numbers", async () => {
    const { rec, get, requested } = loadRecording(new URL(`../../fixtures/${dir}`, import.meta.url).pathname);
    const r = await analyzeWallet(rec.wallet, get, { now: rec.now });
    expect(requested.length).toBe(rec.calls);

    const t = r.totals;
    expect(t.fills).toBeGreaterThan(50);
    expect(t.measured + t.unreliable.fills + t.unmeasured).toBe(t.fills);
    expect(t.measuredNotionalUsd + t.unreliable.notionalUsd + t.unmeasuredNotionalUsd).toBeCloseTo(t.notionalUsd, 6);
    expect(r.fills).toHaveLength(t.fills);
    expect(t.measured).toBeGreaterThan(0);

    const sum = (xs: { costUsd: number }[]) => xs.reduce((s, x) => s + x.costUsd, 0);
    expect(sum(r.byToken)).toBeCloseTo(t.costUsd, 6);
    expect(sum(r.byDex)).toBeCloseTo(t.costUsd, 6);
    expect(r.overTime.buckets.at(-1)!.cumulativeCostUsd).toBeCloseTo(t.costUsd, 6);
    expect(r.byDex.reduce((s, b) => s + b.unmeasured, 0)).toBe(t.unmeasured);
    expect(r.byDex.reduce((s, b) => s + b.unreliable, 0)).toBe(t.unreliable.fills);
    // Net cost is the measured fills only: fast-market fills never leak in.
    const measuredCost = r.fills.reduce((s, f) => s + (f.status === "measured" ? f.costUsd : 0), 0);
    expect(t.costUsd).toBeCloseTo(measuredCost, 6);

    const mix = t.referenceMix;
    expect(Object.values(mix).reduce((s, m) => s + m.fills, 0)).toBe(t.fills);
    expect(mix.unmeasured.fills).toBe(t.unmeasured);
    expect(mix.unmeasured.notionalUsd).toBeCloseTo(t.unmeasuredNotionalUsd, 6);
    expect(mix.unreliable.fills).toBe(t.unreliable.fills);
    expect(mix.unreliable.notionalUsd).toBeCloseTo(t.unreliable.notionalUsd, 6);

    for (const f of r.fills) {
      if (f.status !== "unmeasured") {
        expect(Number.isFinite(f.slippageBps)).toBe(true);
        expect(f.reference.price).toBeGreaterThan(0);
        if (f.reference.method !== "same-pool-candle") expect(f.reference.sampleSize).toBeGreaterThanOrEqual(3);
        // The recordings hold every same-pool window in full.
        if (f.reference.method === "same-pool-peers") expect(f.reference.windowSeconds).toBe(60);
        const fast = (f.reference.spread ?? 0) > VOLATILE_SPREAD;
        expect(fast).toBe(f.status === "unreliable" && f.reason === "fast-market");
        // Outlier tags, both directions: set exactly when the window has >= PEER_OUTLIER_MIN_PEERS peers and the
        // price is more than PEER_OUTLIER_MIN_BPS past the best (beats-all) or worst (worse-than-all) peer.
        const { peerMin, peerMax, sampleSize } = f.reference;
        if (peerMin !== undefined && peerMax !== undefined && !fast) {
          const below = (edge: number) => ((edge - f.execPrice) * 1e4) / edge;
          const above = (edge: number) => ((f.execPrice - edge) * 1e4) / edge;
          const judged = sampleSize >= PEER_OUTLIER_MIN_PEERS;
          const beats = judged && (f.side === "buy" ? below(peerMin) : above(peerMax)) > PEER_OUTLIER_MIN_BPS;
          const worse = judged && (f.side === "buy" ? above(peerMax) : below(peerMin)) > PEER_OUTLIER_MIN_BPS;
          expect(f.status === "unreliable" && f.reason === "beats-all-peers").toBe(beats);
          expect(f.status === "measured" && f.worseThanAllPeers === true).toBe(worse);
        }
        if (f.status === "unreliable" && f.reason === "beats-all-peers") expect(f.slippageBps).toBeLessThan(0);
        if (f.status === "measured" && f.worseThanAllPeers) expect(f.slippageBps).toBeGreaterThan(0);
      } else {
        expect("costUsd" in f).toBe(false);
      }
    }

    // Headline numbers, so a change in the math shows up in review.
    expect({
      fills: t.fills,
      measured: t.measured,
      unmeasured: t.unmeasured,
      unmeasuredSharePct: Number(((t.unmeasuredNotionalUsd / t.notionalUsd) * 100).toFixed(1)),
      unreliable: Object.fromEntries(
        Object.entries(t.unreliable.byReason).map(([k, u]) => [
          k,
          { fills: u.fills, notionalUsd: Number(u.notionalUsd.toFixed(2)), costUsd: Number(u.costUsd.toFixed(2)) },
        ]),
      ),
      worseThanAllPeers: {
        fills: t.worseThanAllPeers.fills,
        notionalUsd: Number(t.worseThanAllPeers.notionalUsd.toFixed(2)),
        costUsd: Number(t.worseThanAllPeers.costUsd.toFixed(2)),
      },
      mix: Object.fromEntries(Object.entries(mix).map(([k, m]) => [k, m.fills])),
      costUsd: Number(t.costUsd.toFixed(2)),
      avgBps: t.avgBps === null ? null : Number(t.avgBps.toFixed(2)),
      risk: Object.fromEntries(
        Object.entries(r.risk).map(([k, v]) => [k, v && `${v.label} ${v.avgBps.toFixed(1)} bps (${v.measured} fills, worst of ${v.of})`]),
      ),
    }).toMatchSnapshot();
  });
});

describe("demo wallets", () => {
  it("the default (liquid) demo has under 15% unmeasured volume; the illiquid one leans on the cross-pool tier", async () => {
    const run = async (dir: string) => {
      const { rec, get } = loadRecording(new URL(`../../fixtures/${dir}`, import.meta.url).pathname);
      return (await analyzeWallet(rec.wallet, get, { now: rec.now })).totals;
    };
    const liquid = await run("demo-6kD1");
    expect(liquid.unmeasuredNotionalUsd / liquid.notionalUsd).toBeLessThan(0.15);
    expect(liquid.referenceMix["same-pool-peers"].notionalUsd / liquid.notionalUsd).toBeGreaterThan(0.5);
    const illiquid = await run("demo-76xX");
    expect(illiquid.referenceMix["cross-pool-peers"].fills).toBeGreaterThan(10);
    // Liquid and illiquid demos have no fast-market fills: every reference spread is ≤ 5%.
    expect(liquid.unreliable.byReason["fast-market"].fills).toBe(0);
    expect(illiquid.unreliable.byReason["fast-market"].fills).toBe(0);
  });

  it("the launch-stage demo puts most of its 'price improvement' in the fast-market bucket, out of the headline", async () => {
    const { rec, get } = loadRecording(new URL("../../fixtures/demo-Ctd7", import.meta.url).pathname);
    const r = await analyzeWallet(rec.wallet, get, { now: rec.now });
    const t = r.totals;
    expect(t.unreliable.fills).toBeGreaterThan(0);
    expect(t.unreliable.costUsd).toBeLessThan(-1000); // the launch pump, read as fake "improvement"
    // Counted in the net, they would make the headline −$1,456. It is the measured fills alone.
    const all = r.fills.reduce((s, f) => s + (f.status === "unmeasured" ? 0 : f.costUsd), 0);
    expect(all).toBeCloseTo(-1456.31, 1);
    expect(t.costUsd).toBeCloseTo(all - t.unreliable.costUsd, 6);
  });
});

it("bun/SOL launch buy, checked in Python: its whole ±60s is held, and it is a fast market", async () => {
  // With the newest 400 trades only, its peers were the 96 trades 42-60 s after it and it read as "beats all peers".
  const { rec, get } = loadRecording(new URL("../../fixtures/demo-Ctd7", import.meta.url).pathname);
  const r = await analyzeWallet(rec.wallet, get, { now: rec.now });
  const f = r.fills.find((x) => x.txHash.startsWith("66GtQHrw"))!;
  expect(f).toMatchObject({ status: "unreliable", reason: "fast-market", reference: { sampleSize: 316, windowSeconds: 60 } });
  if (f.status === "unmeasured") throw new Error("unmeasured");
  expect(f.reference.spread).toBeCloseTo(0.08559537143020311, 10);
  expect(f.slippageBps).toBeCloseTo(-977.7348157073592, 6);
  expect(f.costUsd).toBeCloseTo(-207.22287042418955, 6);
});

describe("cross-pool fill checked by hand (Python, from the raw recorded responses)", () => {
  it("STONK/SOL Orca sell at 2026-12-11T03:05:11Z", async () => {
    const { rec, get } = loadRecording(new URL("../../fixtures/demo-76xX", import.meta.url).pathname);
    const r = await analyzeWallet(rec.wallet, get, { now: rec.now });
    const f = r.fills.find((x) => x.txHash.startsWith("3Bg2m6codVft") && x.pool.dexId === "orca");
    if (!f || f.status !== "measured") throw new Error("fill not measured");
    expect(f.side).toBe("sell");
    expect(f.reference.method).toBe("cross-pool-peers");
    expect(f.reference.sampleSize).toBe(567);
    expect(f.reference.quoteSampleSize).toBe(235);
    expect(f.reference.windowSeconds).toBe(60);
    expect(f.reference.tokenUsd).toBeCloseTo(0.056100890378010866, 12);
    expect(f.reference.quoteUsd).toBeCloseTo(57.69409070188332, 9);
    expect(f.reference.price).toBeCloseTo(0.0009723853811631276, 15);
    expect(f.execPrice).toBeCloseTo(0.0009691604203651685, 15);
    expect(f.slippageBps).toBeCloseTo(33.16545950229684, 6);
    expect(f.costUsd).toBeCloseTo(6.623902485560163, 6);
  });
});

describe("interval helpers", () => {
  it("subtracts covered time from a needed window", () => {
    expect(subtractIntervals({ from: 0, to: 100 }, [{ from: 20, to: 30 }, { from: 90, to: 200 }])).toEqual([
      { from: 0, to: 19 },
      { from: 31, to: 89 },
    ]);
    expect(subtractIntervals({ from: 0, to: 10 }, [{ from: 0, to: 10 }])).toEqual([]);
  });
});
