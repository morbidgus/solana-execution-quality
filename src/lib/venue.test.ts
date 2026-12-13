// Venue cost end to end: the request budget against a fake API, and the recorded demo wallets (no network).
import { describe, expect, it } from "vitest";
import { analyzeWallet, type Fetcher } from "./analyze";
import { VENUE_MAX_REQUESTS } from "./engine/reference";
import { loadRecording } from "./replay";

const SOL = "So11111111111111111111111111111111111111112";
const WALLET = "6kD1by4DuFkkLvFmBDW4fiDqgD513dZmJsJ3X6zTkTRo";
const NOW = 2_000_000;
const TEN = Array.from({ length: 10 }, (_, i) => i);
const iso = (ts: number) => new Date(ts * 1000).toISOString().replace(".000", "");

/** One swap of `token` against SOL at `usd` per token, with SOL at $100. */
const swap = (id: string, token: string, pool: string, ts: number, usd: number, trader: string) => ({
  id,
  type: "trade",
  attributes: {
    block_timestamp: iso(ts),
    tx_hash: id,
    tx_from_address: trader,
    from_token_address: SOL,
    to_token_address: token,
    from_token_amount: String(usd / 100),
    to_token_amount: "1",
    price_from_in_usd: "100",
    price_to_in_usd: String(usd),
    volume_in_usd: String(usd),
    is_anomalous: false,
    pool_address: pool,
    pool_dex: "orca",
  },
});

/**
 * A wallet with one buy in each of `tokens`, 1,000 s apart. Own pools trade at $10, the pool "cheap-…" at $9.90.
 * `endless` tokens never run out of pages; each page goes `step` seconds further back.
 */
function fakeApi(tokens: string[], opts: { endless?: string[]; step?: number; fail?: boolean } = {}) {
  const venue: string[] = [];
  const tsOf = (t: string) => NOW - 10_000 - tokens.indexOf(t) * 1000;
  const get: Fetcher = async (path) => {
    if (path.includes("/wallets/"))
      return { data: tokens.map((t) => swap(`mine-${t}`, t, `own-${t}`, tsOf(t), 10, WALLET)) };
    if (path.includes("/pools/multi/")) {
      const addrs = path.split("/pools/multi/")[1]!.split("?")[0]!.split(",");
      if (addrs[0]!.startsWith("cheap")) venue.push(path);
      return {
        data: addrs.map((a) => ({
          attributes: { address: a, name: a },
          relationships: {
            base_token: { data: { id: `solana_${a.replace(/^(own|cheap)-/, "")}` } },
            quote_token: { data: { id: `solana_${SOL}` } },
            dex: { data: { id: "orca" } },
          },
        })),
      };
    }
    if (path.includes("/pools/")) {
      const t = path.match(/own-([^/]+)/)![1]!;
      return { data: TEN.map((i) => swap(`p${i}-${t}`, t, `own-${t}`, tsOf(t), 10, "x")) };
    }
    venue.push(path);
    if (opts.fail) throw new Error("boom");
    const t = path.match(/tokens\/([^/]+)/)![1]!;
    const page = Number(path.match(/cursor=(\d+)/)?.[1] ?? 0);
    const endless = opts.endless?.includes(t);
    const ts = endless ? tsOf(t) + 60 - (page + 1) * (opts.step ?? 0) : tsOf(t);
    return {
      data: TEN.map((i) => swap(`t${page}-${i}-${t}`, t, `cheap-${t}`, ts, 9.9, "x")),
      meta: endless ? { next_cursor: String(page + 1) } : {},
    };
  };
  return { get, venue };
}

const names = (n: number) => Array.from({ length: n }, (_, i) => `T${i}`);

describe("request budget", () => {
  it("one request per quiet window, plus one to name the better pools", async () => {
    const { get, venue } = fakeApi(names(3));
    const r = await analyzeWallet(WALLET, get, { now: NOW });
    expect(venue).toHaveLength(4);
    expect(r.venue).toMatchObject({ evaluated: 3, better: 3, requests: 4 });
    expect(r.venue.byToken[0]!.top!.best.dexName).toBe("orca");
    expect(r.venue.costUsd).toBeCloseTo(3 * 0.1, 8);
  });

  it("never goes over the cap; the rest is not evaluated, and counted", async () => {
    const { get, venue } = fakeApi(names(60));
    const r = await analyzeWallet(WALLET, get, { now: NOW });
    expect(venue).toHaveLength(VENUE_MAX_REQUESTS);
    expect(r.venue.requests).toBe(VENUE_MAX_REQUESTS);
    expect(r.venue.evaluated).toBe(VENUE_MAX_REQUESTS - 1);
    expect(r.venue.skipped["request-cap"].fills).toBe(60 - (VENUE_MAX_REQUESTS - 1));
  });

  it("a token that fills a page within a second costs one request, not the budget", async () => {
    const { get, venue } = fakeApi(names(3), { endless: ["T0"], step: 0 });
    const r = await analyzeWallet(WALLET, get, { now: NOW });
    expect(venue.filter((p) => p.includes("/tokens/T0/"))).toHaveLength(1);
    expect(r.venue).toMatchObject({ evaluated: 2, skipped: { "request-cap": { fills: 1 } } });
  });

  it("a busy window gets what is left and stops at the cap", async () => {
    const { get, venue } = fakeApi(names(2), { endless: ["T0"], step: 1 });
    const r = await analyzeWallet(WALLET, get, { now: NOW });
    expect(venue).toHaveLength(VENUE_MAX_REQUESTS);
    expect(r.venue).toMatchObject({ evaluated: 1, skipped: { "request-cap": { fills: 1 } } });
  });

  it("a failed venue request never fails the report, and changes nothing else in it", async () => {
    const ok = await analyzeWallet(WALLET, fakeApi(names(3)).get, { now: NOW });
    const bad = await analyzeWallet(WALLET, fakeApi(names(3), { fail: true }).get, { now: NOW });
    expect(bad.venue).toMatchObject({ evaluated: 0, costUsd: 0, skipped: { "fetch-failed": { fills: 3 } } });
    expect({ ...bad, venue: null }).toEqual({ ...ok, venue: null });
  });
});

const replay = async (dir: string, maxVenueRequests?: number) => {
  const { rec, get } = loadRecording(new URL(`../../fixtures/${dir}`, import.meta.url).pathname);
  const opts = maxVenueRequests === undefined ? {} : { maxVenueRequests };
  return analyzeWallet(rec.wallet, get, { now: rec.now, ...opts });
};

describe.each(["demo-6kD1", "demo-76xX", "demo-Ctd7"])("recorded run %s", (dir) => {
  it("venue numbers, with every fill evaluated or counted under a reason", async () => {
    const report = await replay(dir);
    const v = report.venue;
    expect(v.fills).toBe(report.totals.fills);
    expect(v.evaluated + Object.values(v.skipped).reduce((s, x) => s + x.fills, 0)).toBe(v.fills);
    expect(v.skipped["fetch-failed"].fills).toBe(0);
    expect(v.requests).toBeLessThanOrEqual(VENUE_MAX_REQUESTS);
    expect(v.results.map((r) => r.fillId).sort()).toEqual(report.fills.map((f) => f.id).sort());
    for (const r of v.results) if (r.status === "evaluated") expect(r.costUsd > 0).toBe(r.better);
    expect({
      costUsd: Number(v.costUsd.toFixed(2)),
      evaluated: v.evaluated,
      better: v.better,
      requests: v.requests,
      skipped: Object.fromEntries(Object.entries(v.skipped).map(([k, x]) => [k, x.fills])),
      byToken: v.byToken.map(
        (t) => `${t.label} $${t.costUsd.toFixed(2)} ${t.avgBps?.toFixed(1)} bps, ${t.better} of ${t.evaluated}`,
      ),
    }).toMatchSnapshot();
  });

  it("is additive: the rest of the report is the same without it", async () => {
    const report = await replay(dir);
    const without = await replay(dir, 0);
    expect(without.venue.requests).toBe(0);
    expect(JSON.stringify({ ...report, venue: null })).toBe(JSON.stringify({ ...without, venue: null }));
  });
});

it("venue cost checked by hand (Python, from the raw recorded responses): FRONTIER/SOL Raydium buy at 2026-12-11T02:51:02Z", async () => {
  const report = await replay("demo-Ctd7");
  const f = report.fills.find((x) => x.txHash.startsWith("2tiFJ7X2") && x.id.includes("_42_"))!;
  const r = report.venue.results.find((x) => x.fillId === f.id)!;
  if (r.status !== "evaluated") throw new Error("not evaluated");
  expect(r.best).toMatchObject({ pool: "2yAWrnLhNdUqm3bz2JRYY3CrY8jMoDdzxWf1EG2ZdcsV", trades: 35 });
  expect(r.best.volumeUsd).toBeCloseTo(2672.836217810144, 6);
  expect(r.poolsCompared).toBe(1);
  expect(r.ownPrice).toBeCloseTo(0.013546375760269083, 14);
  expect(r.quoteUsd).toBeCloseTo(57.929737517700744, 9);
  expect(r.best.price).toBeCloseTo(0.013493719085020764, 14);
  expect(r.gapBps).toBeCloseTo(39.023100241335484, 6);
  expect(r.costUsd).toBeCloseTo(4.062929078965647, 6);
});

it("fills once 'beaten' on weak evidence are not evaluated: dust pools, or 4 trades in the own pool", async () => {
  const report = await replay("demo-76xX");
  const f = report.fills.find((x) => x.txHash.startsWith("2CvkJpRL"))!;
  expect(report.venue.results.find((x) => x.fillId === f.id)).toMatchObject({ reason: "no-other-pool" });
  const liquid = await replay("demo-6kD1");
  const g = liquid.fills.find((x) => x.txHash.startsWith("4ip9yccT") && x.pool.name === "STONK / SOL")!;
  expect(liquid.venue.results.find((x) => x.fillId === g.id)).toMatchObject({ reason: "own-pool-thin" });
});
