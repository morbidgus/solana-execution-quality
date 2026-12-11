import type { MeasuredFill, Report, UnreliableFill } from "@/lib/engine/types";

/** A fill with a benchmark price: measured (counted) or set aside (priced, not counted). */
export type Priced = MeasuredFill | UnreliableFill;

/** The measured fill with the highest USD cost, or null when nothing was measured. */
export function costliestMeasured(report: Report): MeasuredFill | null {
  let best: MeasuredFill | null = null;
  for (const f of report.fills) if (f.status === "measured" && (!best || f.costUsd > best.costUsd)) best = f;
  return best;
}

/** Share of all swap volume in each benchmark status, 0..1. Measured + set aside + unmeasured = 1. */
export function coverage(report: Report) {
  const t = report.totals;
  const total = t.notionalUsd || 1;
  return {
    measured: t.measuredNotionalUsd / total,
    setAside: t.unreliable.notionalUsd / total,
    unmeasured: t.unmeasuredNotionalUsd / total,
  };
}

/** "12%" with "<1%" for small non-zero shares, so a sliver is never shown as 0. */
export function share(x: number): string {
  if (x <= 0) return "0%";
  if (x < 0.01) return "<1%";
  if (x > 0.99 && x < 1) return ">99%";
  return `${Math.round(x * 100)}%`;
}

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
