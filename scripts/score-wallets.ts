// Run the live analysis on candidate wallets and print how measurable each is (for picking demo wallets).
//   yarn tsx scripts/score-wallets.ts <wallet> [<wallet> ...]
import { readFileSync } from "node:fs";
import { analyzeWallet } from "../src/lib/analyze";
import { createCgFetcher } from "../src/lib/cg/client";

const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
const KEY = (env.match(/^CG_KEY=(.*)$/m)?.[1] ?? "").trim().replace(/^["']|["']$/g, "");
const get = createCgFetcher({ key: KEY, minIntervalMs: 250 });

for (const w of process.argv.slice(2)) {
  let calls = 0;
  try {
    const r = await analyzeWallet(w, (p) => (calls++, get(p)), { now: Math.floor(Date.now() / 1000) - 5 });
    const t = r.totals;
    const m = t.referenceMix;
    const share = t.notionalUsd ? (t.unmeasuredNotionalUsd / t.notionalUsd) * 100 : 0;
    console.log(
      `${w} calls=${calls} fills=${t.fills} pools=${new Set(r.fills.map((f) => f.pool.address)).size} dex=${r.byDex.length} tokens=${r.byToken.length} ` +
        `vol=$${t.notionalUsd.toFixed(0)} unmeasured=${share.toFixed(1)}% peers=${m["same-pool-peers"].fills} candle=${m["same-pool-candle"].fills} ` +
        `cross=${m["cross-pool-peers"].fills} un=${m.unmeasured.fills} cost=$${t.costUsd.toFixed(2)} bps=${t.avgBps?.toFixed(1)} span=${((r.window.to - r.window.from) / 3600).toFixed(1)}h`,
    );
  } catch (e) {
    console.log(w, "error", e instanceof Error ? e.message : e);
  }
}
