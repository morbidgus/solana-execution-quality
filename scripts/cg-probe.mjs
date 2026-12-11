// Phase 0 probe: GET a Coingecko Pro path, save the (redacted) body, print status + a preview.
// Usage: node scripts/cg-probe.mjs <path-with-query> <outfile>
// The key is read from .env.local and is never printed or written.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const env = readFileSync(new URL("../.env.local", import.meta.url), "utf8");
const KEY = (env.match(/^CG_KEY=(.*)$/m)?.[1] ?? "").trim().replace(/^["']|["']$/g, "");
if (!KEY) { console.error("CG_KEY missing in .env.local"); process.exit(2); }

const [, , path, out] = process.argv;
const url = "https://pro-api.coingecko.com/api/v3" + path;
await new Promise((r) => setTimeout(r, 400)); // self rate-limit: <=150 req/min even back-to-back
const res = await fetch(url, { headers: { "x-cg-pro-api-key": KEY, accept: "application/json" } });
let body = await res.text();
body = body.split(KEY).join("REDACTED");
if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, body); }
console.log(`HTTP ${res.status} ${path}  (${body.length} bytes)`);
console.log(body.slice(0, Number(process.env.PREVIEW ?? 1500)));
