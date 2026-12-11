// Token logos: presentation data, replayed from the demo recordings (no network).
import { describe, expect, it } from "vitest";
import { analyzeWallet } from "./analyze";
import { loadRecording } from "./replay";
import { fetchTokenImages, logoUrl, MAX_TOKEN_REQUESTS, TOKENS_PER_MULTI, tokenImagePaths, tokenOrder } from "./tokens";
import type { Report } from "./engine/types";

describe("logoUrl", () => {
  it("treats null and CoinGecko's relative placeholder as no logo", () => {
    expect(logoUrl(null)).toBeNull();
    expect(logoUrl(undefined)).toBeNull();
    expect(logoUrl("missing_large.png")).toBeNull();
    expect(logoUrl("http://example.com/a.png")).toBeNull();
  });
  it("asks coin-images for the 50px variant and leaves other hosts alone", () => {
    expect(logoUrl("https://coin-images.coingecko.com/coins/images/21629/large/solana.jpg?1696520989")).toBe(
      "https://coin-images.coingecko.com/coins/images/21629/small/solana.jpg?1696520989",
    );
    expect(logoUrl("https://assets.geckoterminal.com/d59pq81blfnby3fgiw4lu94pkmc")).toBe(
      "https://assets.geckoterminal.com/d59pq81blfnby3fgiw4lu94pkmc",
    );
  });
});

describe("request planning", () => {
  it("batches 50 addresses per request, at most 3 requests, biggest volume first", () => {
    const fills = Array.from({ length: 200 }, (_, i) => ({
      notionalUsd: i,
      pool: { base: { address: `t${String(i).padStart(3, "0")}` }, quote: { address: "USDC" } },
    }));
    const report = { fills } as unknown as Report;
    const order = tokenOrder(report);
    expect(order[0]).toBe("USDC");
    expect(order[1]).toBe("t199");
    const paths = tokenImagePaths(report);
    expect(paths).toHaveLength(MAX_TOKEN_REQUESTS);
    for (const p of paths) expect(p.split("/").at(-1)!.split(",")).toHaveLength(TOKENS_PER_MULTI);
  });
  it("a failing or hanging batch costs only its logos", async () => {
    const report = { fills: [{ notionalUsd: 1, pool: { base: { address: "A" }, quote: { address: "B" } } }] } as unknown as Report;
    expect(await fetchTokenImages(report, async () => Promise.reject(new Error("429")))).toEqual({});
    expect(await fetchTokenImages(report, () => new Promise(() => {}), 20)).toEqual({});
  });
});

describe.each([
  ["demo-6kD1", 6, 6],
  ["demo-76xX", 5, 5],
  ["demo-Ctd7", 17, 15],
])("recorded token logos %s", (dir, tokens, withLogo) => {
  it("replays from the recording: every token asked for, logos for those that have one", async () => {
    const { rec, get, requested } = loadRecording(new URL(`../../fixtures/${dir}`, import.meta.url).pathname);
    const report = await analyzeWallet(rec.wallet, get, { now: rec.now });
    const before = requested.length;
    const images = await fetchTokenImages(report, get);
    expect(requested.length - before).toBe(1);
    expect(tokenOrder(report)).toHaveLength(tokens);
    expect(Object.keys(images)).toHaveLength(withLogo);
    for (const url of Object.values(images)) expect(url).toMatch(/^https:\/\/(coin-images\.coingecko\.com|assets\.geckoterminal\.com)\//);
  });
});
