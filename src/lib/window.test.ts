// Busy same-pool windows end to end, against a fake API: extra pages, their budget, and what is left when it runs out.
import { describe, expect, it } from "vitest";
import { analyzeWallet, type Fetcher } from "./analyze";
import { SAME_POOL_EXTRA_REQUESTS } from "./engine/reference";

const SOL = "So11111111111111111111111111111111111111112";
const WALLET = "6kD1by4DuFkkLvFmBDW4fiDqgD513dZmJsJ3X6zTkTRo";
const NOW = 2_000_000;
const BASE_PAGES = 4;

const swap = (id: string, token: string, ts: number, sol: number, trader: string) => ({
  id,
  type: "trade",
  attributes: {
    block_timestamp: new Date(ts * 1000).toISOString().replace(".000", ""),
    tx_hash: id,
    tx_from_address: trader,
    from_token_address: SOL,
    to_token_address: token,
    from_token_amount: String(sol),
    to_token_amount: "1",
    price_from_in_usd: "100",
    price_to_in_usd: String(sol * 100),
    volume_in_usd: String(sol * 100),
    is_anomalous: false,
    pool_address: `pool-${token}`,
    pool_dex: "orca",
  },
});

/**
 * One buy at 1 SOL in each token's pool, 1,000 s apart. Others trade at 1 SOL up to the fill and at 2 SOL after it.
 * Pages hold one trade for each of `step` consecutive seconds, newest first (step 0: ten trades in one second).
 */
function fakeApi(tokens: string[], step: number, age = 10_000) {
  const extra: string[] = [];
  const tsOf = (t: string) => NOW - age - tokens.indexOf(t) * 1000;
  const get: Fetcher = async (path) => {
    if (path.includes("/wallets/")) return { data: tokens.map((t) => swap(`mine-${t}`, t, tsOf(t), 1, WALLET)) };
    if (path.includes("/pools/multi/"))
      return {
        data: path.split("/pools/multi/")[1]!.split("?")[0]!.split(",").map((a) => ({
          attributes: { address: a, name: a },
          relationships: {
            base_token: { data: { id: `solana_${a.replace("pool-", "")}` } },
            quote_token: { data: { id: `solana_${SOL}` } },
            dex: { data: { id: "orca" } },
          },
        })),
      };
    if (path.includes("/ohlcv/")) return { data: { attributes: { ohlcv_list: [] } }, meta: {} };
    if (path.includes("/tokens/")) return { data: [], meta: {} };
    const t = path.match(/pool-([^/]+)/)![1]!;
    const from = Number(path.match(/from=(\d+)/)![1]);
    const to = Number(path.match(/to=(\d+)/)![1]);
    const page = Number(path.match(/cursor=(\d+)/)?.[1] ?? 0);
    if (page >= BASE_PAGES) extra.push(path);
    const seconds = step === 0 ? Array<number>(10).fill(to) : Array.from({ length: step }, (_, i) => to - page * step - i);
    return {
      data: seconds
        .filter((s) => s >= from)
        .map((s, i) => swap(`${t}-${page}-${i}`, t, s, s > tsOf(t) ? 2 : 1, "x")),
      meta: step === 0 || to - (page + 1) * step >= from ? { next_cursor: String(page + 1) } : {},
    };
  };
  return { get, extra };
}

const names = (n: number) => Array.from({ length: n }, (_, i) => `T${i}`);

describe("busy same-pool windows", () => {
  it("pages past the first four until the window covers both sides of the fill", async () => {
    const { get, extra } = fakeApi(["T0"], 10); // 121 s at 10 s a page: 13 pages
    const r = await analyzeWallet(WALLET, get, { now: NOW });
    expect(extra).toHaveLength(13 - BASE_PAGES);
    expect(r.fills[0]).toMatchObject({ reference: { method: "same-pool-peers", sampleSize: 121, windowSeconds: 60 } });
    expect(r.notes).toEqual([]);
  });

  it("stops at the budget, narrows evenly around the fill and says so", async () => {
    const { get, extra } = fakeApi(["T0"], 10);
    // 4 + 3 pages hold the newest 70 s: 60 after the fill, 8 before it in full.
    const r = await analyzeWallet(WALLET, get, { now: NOW, maxCrossPoolRequests: 3 });
    expect(extra).toHaveLength(3);
    const f = r.fills[0]!;
    if (f.status === "unmeasured") throw new Error("unmeasured");
    expect(f.reference).toMatchObject({ method: "same-pool-peers", sampleSize: 17, windowSeconds: 8 });
    expect(f.reference.price).toBe(1); // 9 of the 17 are at or before the fill
    expect(r.notes).toEqual([expect.stringMatching(/^1 busy same-pool window\(s\).*1 fill\(s\).*narrower window centred on the fill/)]);
  });

  it("never prices a fill on later trades only", async () => {
    const { get } = fakeApi(["T0"], 10);
    const r = await analyzeWallet(WALLET, get, { now: NOW, maxCrossPoolRequests: 0 }); // newest 40 s: all after the fill
    expect(r.fills[0]).toMatchObject({ status: "unmeasured", reason: "no-market-data" });
  });

  it("all windows together stay within the extra-page cap, leaving the rest to the cross-pool tier", async () => {
    const { get, extra } = fakeApi(names(10), 10);
    await analyzeWallet(WALLET, get, { now: NOW });
    expect(extra).toHaveLength(SAME_POOL_EXTRA_REQUESTS);
  });

  it("spends nothing extra on a pool that fills a page within a second", async () => {
    const { get, extra } = fakeApi(["T0"], 0);
    await analyzeWallet(WALLET, get, { now: NOW });
    expect(extra).toHaveLength(0);
  });

  it("a fill made seconds ago isn't narrowed: there are no later trades to miss", async () => {
    const { get } = fakeApi(["T0"], 50, 5);
    const r = await analyzeWallet(WALLET, get, { now: NOW });
    expect(r.fills[0]).toMatchObject({ reference: { method: "same-pool-peers", windowSeconds: 60 } });
    expect(r.notes).toEqual([]);
  });
});
