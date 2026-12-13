/** Geometry helpers for the fill chart: where time labels and callouts go. Pure, so they can be tested without a DOM. */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Circle {
  x: number;
  y: number;
  r: number;
}

/** Room one time label ("Dec 09", "23:53") needs, center to center. */
const TICK_GAP = 48;

/**
 * Labels for an axis with one slot per fill. Every new UTC day is labelled at its first fill; in between, about every
 * `every` slots, the minute. A minute equal to the label before it says nothing new, so it is left out. Where days
 * come too thick to label each, the next free tick names the day instead.
 */
export function timeTicks(
  ts: number[],
  x: (i: number) => number,
  every: number,
  day: (ts: number) => string,
  minute: (ts: number) => string,
): { x: number; label: string }[] {
  const days = ts.map(day);
  const starts: number[] = [];
  for (let i = 0; i < ts.length; i++) {
    if (i > 0 && days[i] === days[i - 1]) continue;
    const prev = starts.at(-1);
    if (prev === undefined || x(i) - x(prev) >= TICK_GAP) starts.push(i);
  }
  const picked = new Set(starts);
  for (let i = 0; i < ts.length; i += every) {
    if (starts.every((s) => Math.abs(x(s) - x(i)) >= TICK_GAP)) picked.add(i);
  }
  const out: { x: number; label: string }[] = [];
  let shownDay = "";
  for (const i of [...picked].sort((a, b) => a - b)) {
    const label = days[i] !== shownDay ? days[i]! : minute(ts[i]!);
    shownDay = days[i]!;
    if (label !== out.at(-1)?.label) out.push({ x: x(i), label });
  }
  return out;
}

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

export const around = (c: Circle, pad = 0): Box => ({
  x: c.x - c.r - pad,
  y: c.y - c.r - pad,
  w: 2 * (c.r + pad),
  h: 2 * (c.r + pad),
});

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));

/** The candidate that covers the least: `avoid` boxes count for far more than ordinary marks, earlier candidates win ties. */
export function leastCovered(candidates: Box[], avoid: Box[], marks: Circle[]): Box & { cost: number } {
  let best = candidates[0]!;
  let least = Infinity;
  candidates.forEach((c, i) => {
    const cost =
      avoid.reduce((s, b) => s + overlap(c, b), 0) * 1000 + marks.reduce((s, m) => s + overlap(c, around(m)), 0) + i;
    if (cost < least) {
      least = cost;
      best = c;
    }
  });
  return { ...best, cost: least };
}

/**
 * A callout of `size` beside `mark`, always inside `bounds`, clear of `avoid` and over as few other marks as possible.
 * `away` is the side to try first: -1 above the mark, 1 below it. The leader is an elbow from the mark to the text.
 */
export function placeCallout(
  mark: Circle,
  size: { w: number; h: number },
  bounds: Box,
  avoid: Box[],
  marks: Circle[],
  away: 1 | -1,
): { box: Box & { cost: number }; side: "left" | "right"; leader: string } {
  const gap = 18;
  const candidates: Box[] = [];
  // Moved sideways to fit, so no longer beside the mark: only for a plot with room on neither side.
  const squeezed: Box[] = [];
  for (const step of [14, 26, 40, 56, 74]) {
    for (const dir of [away, -away]) {
      for (const right of [true, false]) {
        const x = right ? mark.x + mark.r + gap : mark.x - mark.r - gap - size.w;
        const y = mark.y + dir * (mark.r * 0.7 + step) - size.h / 2;
        const fits = x >= bounds.x && x + size.w <= bounds.x + bounds.w;
        (fits ? candidates : squeezed).push({
          x: clamp(x, bounds.x, bounds.x + bounds.w - size.w),
          y: clamp(y, bounds.y, bounds.y + bounds.h - size.h),
          ...size,
        });
      }
    }
  }
  const box = leastCovered(candidates.length ? candidates : squeezed, [...avoid, around(mark, 2)], marks);
  const side = box.x + box.w / 2 >= mark.x ? "right" : "left";
  const s = side === "right" ? 1 : -1;
  const ey = box.y + box.h / 2;
  const hx = side === "right" ? box.x - 5 : box.x + box.w + 5;
  const ex = hx - s * 8;
  const a = Math.atan2(ey - mark.y, ex - mark.x);
  return { box, side, leader: `M${mark.x + mark.r * Math.cos(a)} ${mark.y + mark.r * Math.sin(a)}L${ex} ${ey}H${hx}` };
}
