// Add the token logo responses (/tokens/multi) to an existing demo recording, so the offline demo shows logos
// without calling the API. The analysis is replayed from the recording; only the token requests go live.
//   yarn tsx scripts/record-token-images.ts fixtures/demo-6kD1 [fixtures/demo-76xX ...]
// Reads CG_KEY from .env.local. The key never reaches stdout or the files (checked below).
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { analyzeWallet } from "../src/lib/analyze";
import { createCgFetcher } from "../src/lib/cg/client";
import { loadRecording } from "../src/lib/replay";
import { tokenImagePaths, tokenOrder } from "../src/lib/tokens";

const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
const KEY = (env.match(/^CG_KEY=(.*)$/m)?.[1] ?? "").trim().replace(/^["']|["']$/g, "");
const real = createCgFetcher({ key: KEY, minIntervalMs: 250 });

for (const dir of process.argv.slice(2)) {
  const { rec, get } = loadRecording(dir);
  const report = await analyzeWallet(rec.wallet, get, { now: rec.now });
  // Drop token responses from an earlier run, then record the current set.
  for (const p of Object.keys(rec.index)) if (p.includes("/tokens/multi/")) delete rec.index[p];
  let withImage = 0;
  for (const path of tokenImagePaths(report)) {
    const body = await real(path);
    const text = JSON.stringify(body);
    if (KEY && text.includes(KEY)) throw new Error("key found in a response body; refusing to save");
    const file = createHash("sha1").update(path).digest("hex").slice(0, 16) + ".json";
    writeFileSync(join(dir, "responses", file), text);
    rec.index[path] = file;
    withImage += ((body as { data?: Array<{ attributes: { image_url?: string | null } }> }).data ?? []).filter((t) =>
      t.attributes.image_url?.startsWith("https://"),
    ).length;
  }
  // `calls` stays the analyzer's request count; token requests are made after the analysis, by the route.
  writeFileSync(join(dir, "index.json"), JSON.stringify(rec, null, 2) + "\n");
  console.log(`${dir}: ${tokenOrder(report).length} tokens, ${withImage} with a logo`);
}
