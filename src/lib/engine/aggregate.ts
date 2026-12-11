import { RISK_MIN_FILLS, RISK_MIN_MEASURED_USD } from "./reference";
import type { Bucket, FillResult, MeasuredFill, MixKey, Report, RiskItem, TimeBucket, UnreliableTotal } from "./types";

const zero = (): UnreliableTotal => ({ fills: 0, notionalUsd: 0, costUsd: 0 });
const addTo = (t: UnreliableTotal, f: { notionalUsd: number; costUsd: number }) => {
  t.fills += 1;
  t.notionalUsd += f.notionalUsd;
  t.costUsd += f.costUsd;
};

function emptyBucket(key: string, label: string): Bucket {
  return {
    key,
    label,
    fills: 0,
    measured: 0,
    unmeasured: 0,
    unreliable: 0,
    notionalUsd: 0,
    measuredNotionalUsd: 0,
    unreliableNotionalUsd: 0,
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
  } else if (f.status === "unreliable") {
    b.unreliable += 1;
    b.unreliableNotionalUsd += f.notionalUsd;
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
  // Only reliably measured fills count toward cost and averages; unreliable-benchmark fills are totalled apart.
  const measured = fills.filter((f): f is MeasuredFill => f.status === "measured");
  const sum = (xs: { notionalUsd: number }[]) => xs.reduce((s, f) => s + f.notionalUsd, 0);
  const notionalUsd = sum(fills);
  const measuredNotionalUsd = sum(measured);
  const costUsd = measured.reduce((s, f) => s + f.costUsd, 0);
  const unreliable = { ...zero(), byReason: { "fast-market": zero(), "beats-all-peers": zero() } };
  for (const f of fills) {
    if (f.status !== "unreliable") continue;
    addTo(unreliable, f);
    addTo(unreliable.byReason[f.reason], f);
  }
  const worseThanAllPeers = zero();
  for (const f of measured) if (f.worseThanAllPeers) addTo(worseThanAllPeers, f);
  const unmeasured = fills.filter((f) => f.status === "unmeasured");
  return {
    fills: fills.length,
    txs: new Set(fills.map((f) => f.txHash)).size,
    measured: measured.length,
    unmeasured: unmeasured.length,
    notionalUsd,
    measuredNotionalUsd,
    unmeasuredNotionalUsd: sum(unmeasured),
    costUsd,
    grossCostUsd: measured.reduce((s, f) => s + Math.max(0, f.costUsd), 0),
    improvementUsd: measured.reduce((s, f) => s + Math.max(0, -f.costUsd), 0),
    avgBps: measuredNotionalUsd > 0 ? (costUsd / measuredNotionalUsd) * 1e4 : null,
    referenceMix: referenceMix(fills),
    unreliable,
    worseThanAllPeers,
  };
}

export function referenceMix(fills: FillResult[]): Report["totals"]["referenceMix"] {
  const mix: Report["totals"]["referenceMix"] = {
    "same-pool-peers": { fills: 0, notionalUsd: 0 },
    "same-pool-candle": { fills: 0, notionalUsd: 0 },
    "cross-pool-peers": { fills: 0, notionalUsd: 0 },
    unreliable: { fills: 0, notionalUsd: 0 },
    unmeasured: { fills: 0, notionalUsd: 0 },
  };
  for (const f of fills) {
    const key: MixKey = f.status === "measured" ? f.reference.method : f.status;
    mix[key].fills += 1;
    mix[key].notionalUsd += f.notionalUsd;
  }
  return mix;
}

/**
 * The bucket with the highest volume-weighted bps among those with enough measured data to rank
 * (>= RISK_MIN_FILLS measured fills and >= RISK_MIN_MEASURED_USD measured volume; ties: more volume).
 * null when no bucket qualifies.
 */
export function worstBucket(buckets: Bucket[]): RiskItem | null {
  const scored = buckets.filter(
    (b): b is Bucket & { avgBps: number } =>
      b.measured >= RISK_MIN_FILLS && b.measuredNotionalUsd >= RISK_MIN_MEASURED_USD && b.avgBps !== null,
  );
  if (scored.length === 0) return null;
  const w = scored.reduce((a, b) =>
    b.avgBps > a.avgBps || (b.avgBps === a.avgBps && b.measuredNotionalUsd > a.measuredNotionalUsd) ? b : a,
  );
  return {
    key: w.key,
    label: w.label,
    avgBps: w.avgBps,
    measured: w.measured,
    measuredNotionalUsd: w.measuredNotionalUsd,
    costUsd: w.costUsd,
    of: scored.length,
  };
}

export const risk = (dex: Bucket[], token: Bucket[]): Report["risk"] => ({
  worstDex: worstBucket(dex),
  worstToken: worstBucket(token),
});
