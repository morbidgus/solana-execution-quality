// Record every Coingecko response the analyzer makes for one wallet, so tests (and a demo mode)
// can replay the exact run offline.
//   yarn tsx scripts/capture.ts <wallet> <outDir>
// Reads CG_KEY from .env.local. The key never reaches stdout or the files (checked below).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { analyzeWallet } from "../src/lib/analyze";
import { createCgFetcher } from "../src/lib/cg/client";

const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
const KEY = (env.match(/^CG_KEY=(.*)$/m)?.[1] ?? "").trim().replace(/^["']|["']$/g, "");
const [wallet, outDir] = process.argv.slice(2);
if (!wallet || !outDir) throw new Error("usage: capture.ts <wallet> <outDir>");

mkdirSync(join(outDir, "responses"), { recursive: true });
const real = createCgFetcher({ key: KEY, minIntervalMs: 250 });
const index: Record<string, string> = {};
let calls = 0;

const now = Math.floor(Date.now() / 1000) - 5;
const report = await analyzeWallet(
  wallet,
  async (path) => {
    calls++;
    const body = await real(path);
    const file = createHash("sha1").update(path).digest("hex").slice(0, 16) + ".json";
    const text = JSON.stringify(body);
    if (KEY && text.includes(KEY)) throw new Error("key found in a response body; refusing to save");
    writeFileSync(join(outDir, "responses", file), text);
    index[path] = file;
    return body;
  },
  { now },
);

writeFileSync(join(outDir, "index.json"), JSON.stringify({ wallet, now, calls, index }, null, 2) + "\n");
writeFileSync(join(outDir, "report.snapshot.json"), JSON.stringify(report, null, 2) + "\n");
const t = report.totals;
console.log(
  `calls=${calls} fills=${t.fills} measured=${t.measured} unmeasured=${t.unmeasured} ` +
    `notional=$${t.notionalUsd.toFixed(2)} cost=$${t.costUsd.toFixed(2)} avgBps=${t.avgBps?.toFixed(2)}`,
);
