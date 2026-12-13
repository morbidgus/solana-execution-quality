// Add responses the analyzer now asks for (venue cost, extra same-pool pages) to an existing demo recording. Everything
// already recorded is replayed as it is, with the recording's own "now"; only paths that are missing go live.
//   yarn tsx scripts/record-venue.ts fixtures/demo-6kD1 [fixtures/demo-76xX ...]
// Reads CG_KEY from .env.local. The key never reaches stdout or the files (checked below).
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { analyzeWallet } from "../src/lib/analyze";
import { createCgFetcher } from "../src/lib/cg/client";
import { loadRecording } from "../src/lib/replay";

const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
const KEY = (env.match(/^CG_KEY=(.*)$/m)?.[1] ?? "").trim().replace(/^["']|["']$/g, "");
const real = createCgFetcher({ key: KEY, minIntervalMs: 250 });

for (const dir of process.argv.slice(2)) {
  const { rec, get } = loadRecording(dir);
  let calls = 0;
  let live = 0;
  const report = await analyzeWallet(
    rec.wallet,
    async (path) => {
      calls++;
      if (rec.index[path]) return get(path);
      live++;
      const body = await real(path);
      const text = JSON.stringify(body);
      if (KEY && text.includes(KEY)) throw new Error("key found in a response body; refusing to save");
      const file = createHash("sha1").update(path).digest("hex").slice(0, 16) + ".json";
      writeFileSync(join(dir, "responses", file), text);
      rec.index[path] = file;
      return body;
    },
    { now: rec.now },
  );
  const v = report.venue;
  // The analyzer swallows venue errors by design; a recording must not.
  if (v.skipped["fetch-failed"].fills > 0) throw new Error(`${dir}: a venue request failed; index.json not updated`);
  writeFileSync(join(dir, "index.json"), JSON.stringify({ ...rec, calls }, null, 2) + "\n");
  // report.snapshot.json is left alone: it is the report as first captured, not something the tests read.
  console.log(
    `${dir}: ${live} new responses, ${v.requests} venue requests, $${v.costUsd.toFixed(2)} on ` +
      `${v.evaluated} of ${v.fills} fills (${v.better} with a better pool)`,
  );
}
