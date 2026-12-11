// Print the distribution of reference spreads (IQR/median) and bps for a recorded run.
//   yarn tsx scripts/spread-hist.ts <recordingDir>
import { analyzeWallet } from "../src/lib/analyze";
import { loadRecording } from "../src/lib/replay";
const { rec, get } = loadRecording(process.argv[2]!);
const r = await analyzeWallet(rec.wallet, get, { now: rec.now });
const edges = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, Infinity];
const rows = edges.map(() => ({ n: 0, absBps: 0, cost: 0 }));
for (const f of r.fills) {
  if (f.status === "unmeasured" || f.reference.spread === undefined) continue;
  const i = edges.findIndex((e) => f.reference.spread! <= e);
  rows[i]!.n++;
  rows[i]!.absBps += Math.abs(f.slippageBps);
  rows[i]!.cost += f.costUsd;
}
edges.forEach((e, i) => console.log(`spread<=${e}`.padEnd(16), "n", rows[i]!.n, "mean|bps|", (rows[i]!.absBps / (rows[i]!.n || 1)).toFixed(0), "cost$", rows[i]!.cost.toFixed(2)));
console.log("unreliable (fast market):", r.totals.unreliable);
