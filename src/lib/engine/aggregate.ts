import { VOLATILE_SPREAD } from "./reference";
import type { Bucket, FillResult, Report, TimeBucket } from "./types";

function emptyBucket(key: string, label: string): Bucket {
  return {
    key,
    label,
    fills: 0,
    measured: 0,
    unmeasured: 0,
    notionalUsd: 0,
    measuredNotionalUsd: 0,
    costUsd: 0,
    avgBps: null,
  };
}

function add(b: Bucket, f: FillResult) {
  b.fills += 1;
  b.notionalUsd += f.notionalUsd;
  if (f.status === "measured") {
    b.measured += 1;
    b.measuredNotionalUsd += f.notionalUsd;
    b.costUsd += f.costUsd;
  } else {
    b.unmeasured += 1;
  }
}

function finish<B extends Bucket>(b: B): B {
  b.avgBps = b.measuredNotionalUsd > 0 ? (b.costUsd / b.measuredNotionalUsd) * 1e4 : null;
  return b;
}

export function groupBy(
  fills: FillResult[],
  keyOf: (f: FillResult) => { key: string; label: string },
): Bucket[] {
  const map = new Map<string, Bucket>();
  for (const f of fills) {
    const { key, label } = keyOf(f);
    let b = map.get(key);
    if (!b) map.set(key, (b = emptyBucket(key, label)));
    add(b, f);
  }
  // Biggest cost first; buckets with nothing measured go last.
  return [...map.values()].map(finish).sort((a, b) => {
    if ((a.measured === 0) !== (b.measured === 0)) return a.measured === 0 ? 1 : -1;
    return b.costUsd - a.costUsd;
  });
}

/** The token the fill traded: the pool's base token (the quote is usually SOL/USDC/USDT). */
export const byToken = (fills: FillResult[]) =>
  groupBy(fills, (f) => ({ key: f.pool.base.address, label: f.pool.base.symbol }));

export const byDex = (fills: FillResult[]) => groupBy(fills, (f) => ({ key: f.pool.dexId, label: f.pool.dexName }));

export function overTime(fills: FillResult[]): Report["overTime"] {
  if (fills.length === 0) return { granularity: "day", buckets: [] };
  const ts = fills.map((f) => f.ts);
  const span = Math.max(...ts) - Math.min(...ts);
  const granularity = span <= 2 * 86400 ? "hour" : "day";
  const size = granularity === "hour" ? 3600 : 86400;

  const map = new Map<number, TimeBucket>();
  for (const f of fills) {
    const start = Math.floor(f.ts / size) * size;
    let b = map.get(start);
    if (!b) {
      const iso = new Date(start * 1000).toISOString();
      const label = granularity === "hour" ? `${iso.slice(5, 10)} ${iso.slice(11, 13)}:00` : iso.slice(0, 10);
      map.set(start, (b = { ...emptyBucket(String(start), label), start, cumulativeCostUsd: 0 }));
    }
    add(b, f);
  }

  // Fill the gaps so the chart's x-axis is real time, not just the buckets that had trades.
  const starts = [...map.keys()];
  const first = Math.min(...starts);
  const last = Math.max(...starts);
  const buckets: TimeBucket[] = [];
  let cum = 0;
  for (let s = first; s <= last; s += size) {
    const iso = new Date(s * 1000).toISOString();
    const label = granularity === "hour" ? `${iso.slice(5, 10)} ${iso.slice(11, 13)}:00` : iso.slice(0, 10);
    const b = finish(map.get(s) ?? { ...emptyBucket(String(s), label), start: s, cumulativeCostUsd: 0 });
    cum += b.costUsd;
    b.cumulativeCostUsd = cum;
    buckets.push(b);
  }
  return { granularity, buckets };
}

export function totals(fills: FillResult[]): Report["totals"] {
  const measured = fills.filter((f) => f.status === "measured");
  const notionalUsd = fills.reduce((s, f) => s + f.notionalUsd, 0);
  const measuredNotionalUsd = measured.reduce((s, f) => s + f.notionalUsd, 0);
  const costUsd = measured.reduce((s, f) => s + f.costUsd, 0);
  return {
    fills: fills.length,
    txs: new Set(fills.map((f) => f.txHash)).size,
    measured: measured.length,
    unmeasured: fills.length - measured.length,
    notionalUsd,
    measuredNotionalUsd,
    unmeasuredNotionalUsd: notionalUsd - measuredNotionalUsd,
    costUsd,
    grossCostUsd: measured.reduce((s, f) => s + Math.max(0, f.costUsd), 0),
    improvementUsd: measured.reduce((s, f) => s + Math.max(0, -f.costUsd), 0),
    avgBps: measuredNotionalUsd > 0 ? (costUsd / measuredNotionalUsd) * 1e4 : null,
    referenceMix: referenceMix(fills),
    volatile: volatileTotals(measured),
  };
}

export const isVolatile = (f: FillResult): boolean =>
  f.status === "measured" && (f.reference.spread ?? 0) > VOLATILE_SPREAD;

function volatileTotals(measured: FillResult[]) {
  const v = { fills: 0, notionalUsd: 0, costUsd: 0 };
  for (const f of measured) {
    if (f.status !== "measured" || !isVolatile(f)) continue;
    v.fills += 1;
    v.notionalUsd += f.notionalUsd;
    v.costUsd += f.costUsd;
  }
  return v;
}

export function referenceMix(fills: FillResult[]): Report["totals"]["referenceMix"] {
  const mix: Report["totals"]["referenceMix"] = {
    "same-pool-peers": { fills: 0, notionalUsd: 0 },
    "same-pool-candle": { fills: 0, notionalUsd: 0 },
    "cross-pool-peers": { fills: 0, notionalUsd: 0 },
    unmeasured: { fills: 0, notionalUsd: 0 },
  };
  for (const f of fills) {
    const m = mix[f.status === "measured" ? f.reference.method : "unmeasured"];
    m.fills += 1;
    m.notionalUsd += f.notionalUsd;
  }
  return mix;
}
