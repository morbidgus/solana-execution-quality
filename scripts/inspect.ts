import { analyzeWallet } from "../src/lib/analyze";
import { loadRecording } from "../src/lib/replay";
const { rec, get } = loadRecording(process.argv[2]!);
const r = await analyzeWallet(rec.wallet, get, { now: rec.now });
const c: Record<string, number> = {};
for (const f of r.fills) { const k = f.status === "unmeasured" ? f.reason : f.status === "unreliable" ? `unreliable:${f.reason}:${f.reference.method}` : f.reference.method; c[k] = (c[k] ?? 0) + 1; }
console.log(c, "notes:", r.notes);
const m = r.fills.filter((f) => f.status === "measured").sort((a, b) => b.costUsd - a.costUsd);
for (const f of [...m.slice(0, 8), ...m.slice(-4)])
  console.log(new Date(f.ts * 1e3).toISOString().slice(5, 19), f.pool.name.padEnd(16), f.pool.dexId.padEnd(14), f.side.padEnd(4), "$" + f.notionalUsd.toFixed(0).padStart(5), "exec", f.execPrice.toPrecision(6), "ref", f.reference.price.toPrecision(6), "n", String(f.reference.sampleSize).padStart(3), "bps", f.slippageBps.toFixed(1).padStart(7), "$", f.costUsd.toFixed(2));
