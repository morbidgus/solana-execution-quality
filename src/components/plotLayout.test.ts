import { describe, expect, it } from "vitest";
import { around, placeCallout, timeTicks, type Box } from "./plotLayout";

const day = (t: number) => `D${Math.floor(t / 1440)}`;
const minute = (t: number) => `${Math.floor((t % 1440) / 60)}:${t % 60}`;
const labels = (ts: number[], every: number, step = 60) =>
  timeTicks(ts, (i) => i * step, every, day, minute).map((t) => t.label);

describe("time labels", () => {
  it("leaves out a minute that repeats the label before it", () => {
    expect(labels([1, 2, 2, 2, 3], 1)).toEqual(["D0", "0:2", "0:3"]);
  });

  it("labels a new day at its first fill, even between regular ticks", () => {
    const ts = [1, 2, 3, 1441, 1442, 1443];
    expect(timeTicks(ts, (i) => i * 60, 2, day, minute)).toContainEqual({ x: 180, label: "D1" });
  });

  it("keeps labels apart when days are crowded", () => {
    const ticks = timeTicks([0, 1440, 2880, 4320, 5760], (i) => i * 20, 1, day, minute);
    for (let i = 1; i < ticks.length; i++) expect(ticks[i]!.x - ticks[i - 1]!.x).toBeGreaterThanOrEqual(48);
  });
});

describe("callout placement", () => {
  const bounds: Box = { x: 50, y: 30, w: 300, h: 200 };
  const hits = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  it.each([
    [52, 32],
    [348, 32],
    [52, 228],
    [348, 228],
    [200, 130],
  ])("stays in the plot and off its mark at %i,%i", (x, y) => {
    const mark = { x, y, r: 15 };
    const { box } = placeCallout(mark, { w: 120, h: 20 }, bounds, [], [], -1);
    expect(box.x).toBeGreaterThanOrEqual(bounds.x);
    expect(box.y).toBeGreaterThanOrEqual(bounds.y);
    expect(box.x + box.w).toBeLessThanOrEqual(bounds.x + bounds.w);
    expect(box.y + box.h).toBeLessThanOrEqual(bounds.y + bounds.h);
    expect(hits(box, around(mark))).toBe(false);
  });

  it("steers around a neighbouring ranked mark", () => {
    const mark = { x: 100, y: 130, r: 10 };
    const free = placeCallout(mark, { w: 100, h: 20 }, bounds, [], [], -1).box;
    const moved = placeCallout(mark, { w: 100, h: 20 }, bounds, [free], [], -1).box;
    expect(hits(free, moved)).toBe(false);
  });
});
