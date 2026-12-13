"use client";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import styled, { keyframes } from "styled-components";
import { bps, usd } from "@/lib/format";
import type { FillResult, Report, UnmeasuredFill } from "@/lib/engine/types";
import { FillDetail } from "./FillDetail";
import { costliestMeasured, plural, type Priced } from "./inspect";
import { around, leastCovered, placeCallout, timeTicks, type Box } from "./plotLayout";
import { ReadingGuide, SOURCES } from "./ReadingGuide";
import {
  HATCH,
  SET_ASIDE_GRAY,
  SET_ASIDE_OUTLINE_OPACITY,
  SET_ASIDE_STROKE_OPACITY,
  setAsideOutline,
  TIER_COLOR,
  TIER_LABEL,
} from "./theme";
import { Attribution, Swatch, dayLabel, exactTime, stamp } from "./shared";

interface Mark {
  f: Priced;
  x: number;
  y: number;
  r: number;
  rank?: number;
  outlier: boolean;
}
/** Symmetric log: linear-ish near zero, log for the launch-stage tails (thousands of bps). */
const C = 10;
const g = (v: number) => Math.sign(v) * Math.log10(1 + Math.abs(v) / C);
const TICKS = [10, 30, 100, 300, 1000, 3000, 10000];
/** Below this plot width there is no right margin: the benchmark's name and the direction cues move into the plot. */
const NARROW = 600;
/** Below this one (phones): no rank numbers and no standing annotation, only the selected fill's amount. */
const PHONE = 480;
export const plotHeight = (narrow: boolean) => (narrow ? 364 : 426);
/** Room under the axis: time labels, the axis title and, when there are any, the row of fills with no benchmark. */
const margins = (narrow: boolean, rug: boolean) => ({
  top: 34,
  right: narrow ? 10 : 136,
  bottom: rug ? 98 : 54,
  left: narrow ? 44 : 54,
});
/** Phones keep a strip above the axis free of marks for the "better" cue. */
const CUE_STRIP = 18;
/** Consecutive fills further apart than this get an axis break mark between their slots. */
export const GAP_BREAK_SECONDS = 3600;

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  // Measured before the first paint, so the chart never shows up a frame late and pushes its legend down.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(Math.round(el.getBoundingClientRect().width));
    const ro = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const hhmm = (ts: number) => new Date(ts * 1000).toISOString().slice(11, 16);

/**
 * One mark per fill: x = time (UTC), y = slippage vs. the market in bps (cost above zero, improvement below),
 * area = trade size, colour = how the market price was found, hatched = set aside (not counted). Fills with no
 * benchmark are ticks in a row of their own. The costliest fills (numbered) and peer outliers are ringed in ivory.
 *
 * Two independent states: the preview (under the mouse or the keyboard cursor, ivory) and the selection (pink, with the
 * details panel), which the header's Inspect button and the Worst fills table share.
 */
export function FillPlot({
  report,
  worstRank,
  selectedId,
  onSelect,
  focusKey,
}: {
  report: Report;
  worstRank: Map<string, number>;
  /** The fill shown in the detail panel (shared with the receipt button and the Worst fills table). */
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Bumped by the caller when the selection came from outside the chart: scroll the details into view and focus them. */
  focusKey: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  /** The fill under the mouse, and the one the arrow keys are on. Ids, so they survive a change of geometry. */
  const [hover, setHover] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  /** Where the arrow keys carry on from: the last fill stepped to or selected. */
  const last = useRef<string | null>(null);
  const [showSetAside, setShowSetAside] = useState(true);
  const detailRef = useRef<HTMLElement>(null);
  const uid = useId().replace(/:/g, "");
  const narrow = width < NARROW;
  const phone = width < PHONE;
  const H = plotHeight(narrow);
  const t = report.totals;
  const M = margins(narrow, t.unmeasured > 0);

  const allPriced = useMemo(() => report.fills.filter((f): f is Priced => f.status !== "unmeasured"), [report]);
  const unmeasured = useMemo(
    () => report.fills.filter((f): f is UnmeasuredFill => f.status === "unmeasured"),
    [report],
  );
  const setAsideCount = allPriced.length - report.totals.measured;
  const priced = useMemo(
    () => allPriced.filter((f) => showSetAside || f.status === "measured"),
    [allPriced, showSetAside],
  );
  /** Every fill in execution order: one slot each on the time axis. */
  const order = useMemo(() => [...report.fills].sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id)), [report]);
  /** The ones on the chart now: what the arrow keys and the detail panel's arrows step through. */
  const sequence = useMemo(() => order.filter((f) => showSetAside || f.status !== "unreliable"), [order, showSetAside]);
  const selected = selectedId ? (report.fills.find((f) => f.id === selectedId) ?? null) : null;
  /** The fill the header's Inspect button opens, when it cost anything. */
  const costliest = useMemo(() => {
    const f = costliestMeasured(report);
    return f && f.costUsd > 0.005 ? f : null;
  }, [report]);

  useEffect(() => {
    if (selectedId) last.current = selectedId;
  }, [selectedId]);

  // A selection made outside the chart (receipt button, table row): bring the details on screen and focus them, so
  // keyboard and screen-reader users land on the trade. preventScroll + an explicit scroll keeps it smooth.
  useEffect(() => {
    if (!focusKey || !detailRef.current) return;
    const el = detailRef.current;
    el.focus({ preventScroll: true });
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    // The details sit beside the plot on wide screens and under it on phones: keep both in view when they fit.
    const plot = ref.current?.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const top = Math.min(plot?.top ?? box.top, box.top);
    const bottom = Math.max(plot?.bottom ?? box.bottom, box.bottom);
    const pad = 12;
    if (bottom - top <= window.innerHeight - 2 * pad) {
      if (top < pad || bottom > window.innerHeight - pad) {
        const dy = top < pad ? top - pad : bottom - (window.innerHeight - pad);
        window.scrollBy({ top: dy, behavior });
      }
    } else window.scrollBy({ top: top - pad, behavior }); // too tall together (phones): plot first, details follow
  }, [focusKey, ref]);

  // Hiding set-aside fills drops a set-aside selection.
  useEffect(() => {
    if (!showSetAside && selected?.status === "unreliable") onSelect(null);
  }, [showSetAside, selected, onSelect]);

  /** The fill `dir` steps from `from` in execution order, wrapping around; from nowhere, the first or the last. */
  function neighbour(from: string | null, dir: 1 | -1): string | null {
    const i = from ? sequence.findIndex((f) => f.id === from) : -1;
    const next = i < 0 ? (dir === 1 ? 0 : sequence.length - 1) : (i + dir + sequence.length) % sequence.length;
    return sequence[next]?.id ?? null;
  }
  /** Move the keyboard cursor. It previews; only Enter or Space selects. */
  function moveTo(id: string | null) {
    last.current = id;
    setCursor(id);
    setHover(null);
  }
  const toggle = (id: string) => onSelect(id === selectedId ? null : id);

  function onFocus(e: FocusEvent<HTMLDivElement>) {
    // Keyboard focus only: a click selects what it hits and needs no cursor.
    if (!e.currentTarget.matches(":focus-visible")) return;
    const back = sequence.some((f) => f.id === last.current) ? last.current : null;
    moveTo(back ?? neighbour(null, 1));
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === "ArrowRight" || k === "ArrowDown") moveTo(neighbour(cursor ?? last.current, 1));
    else if (k === "ArrowLeft" || k === "ArrowUp") moveTo(neighbour(cursor ?? last.current, -1));
    else if (k === "Home") moveTo(neighbour(null, 1));
    else if (k === "End") moveTo(neighbour(null, -1));
    else if ((k === "Enter" || k === " ") && cursor) toggle(cursor);
    else if (k === "Escape" && (hover ?? cursor) && (hover ?? cursor) !== selectedId) {
      setHover(null);
      setCursor(null);
    } else if (k === "Escape" && selected) onSelect(null);
    else return;
    e.preventDefault();
  }

  const geo = useMemo(() => {
    if (!width) return null;
    const iw = width - M.left - M.right;
    const y0px = M.top;
    const y1px = H - M.bottom;
    // Ordinal time axis: one evenly spaced slot per fill, in time order. Wallets trade in bursts, so a linear
    // clock would stack most marks into a few columns; slots keep every fill visible.
    const slot = new Map(order.map((f, i) => [f.id, i]));
    const n = order.length;
    const xi = (i: number) => M.left + ((i + 0.5) / n) * iw;
    const x = (f: FillResult) => xi(slot.get(f.id) ?? 0);

    const vals = priced.map((f) => f.slippageBps);
    const hi = g(Math.max(30, ...vals)) * 1.08;
    const lo = g(Math.min(-30, ...vals)) * 1.08;
    const y = (v: number) => y0px + ((hi - g(v)) / (hi - lo)) * (y1px - (narrow ? CUE_STRIP : 0) - y0px);

    const yTicks: number[] = [0];
    for (const sign of [1, -1]) {
      let last = y(0);
      for (const t of TICKS) {
        const v = sign * t;
        if (g(v) > hi || g(v) < lo) continue;
        if (Math.abs(y(v) - last) < 26) continue;
        yTicks.push(v);
        last = y(v);
      }
    }

    const target = Math.max(3, Math.floor(iw / 96));
    const every = Math.max(1, Math.ceil(n / target));
    const xTicks = timeTicks(
      order.map((f) => f.ts),
      xi,
      every,
      dayLabel,
      hhmm,
    ).map((tk) => ({ ...tk, lx: Math.min(tk.x, width - 22) }));
    // Slots are evenly spaced whatever the clock did, so mark every jump of more than an hour on the axis.
    const breaks: number[] = [];
    for (let i = 1; i < n; i++) {
      if (order[i]!.ts - order[i - 1]!.ts > GAP_BREAK_SECONDS) breaks.push(M.left + (i / n) * iw);
    }
    const t0 = order[0]!.ts;
    const t1 = order[n - 1]!.ts;

    const maxN = Math.max(...priced.map((f) => f.notionalUsd), 1);
    const rMax = narrow ? 11 : 14;
    const marks: Mark[] = priced
      .map((f) => {
        const rank = worstRank.get(f.id);
        const outlier =
          rank !== undefined ||
          (f.status === "measured" && !!f.worseThanAllPeers) ||
          (f.status === "unreliable" && f.reason === "beats-all-peers");
        return {
          f,
          x: x(f),
          y: y(f.slippageBps),
          r: 2.5 + (rMax - 2.5) * Math.sqrt(f.notionalUsd / maxN),
          rank,
          outlier,
        };
      })
      .sort((a, b) => b.r - a.r);
    /** In paint order: set-aside marks first and quiet, measured ones on top, small over large. */
    const painted = [...marks].sort(
      (a, b) => Number(b.f.status === "unreliable") - Number(a.f.status === "unreliable"),
    );
    // Each rank number takes the spot around its ring that covers the least, above it if that is free. The costliest
    // fill has its annotation instead, and phones show neither.
    const labels: { m: Mark; box: Box }[] = [];
    for (const m of phone ? [] : marks) {
      if (m.rank === undefined || m.f.id === costliest?.id) continue;
      const d = m.r + 12;
      const spots = [-90, 90, -45, -135, 45, 135, 180, 0].map((deg) => {
        const a = (deg * Math.PI) / 180;
        return { x: m.x + d * Math.cos(a) - 5, y: m.y + d * Math.sin(a) - 7, w: 10, h: 14 };
      });
      const inside = spots.filter((b) => b.y > y0px - 8 && b.y + b.h < y1px && b.x + b.w < width - M.right);
      labels.push({ m, box: leastCovered(inside, labels.map((l) => l.box), marks.filter((o) => o !== m)) });
    }
    return { x, y, y0px, y1px, yTicks, xTicks, breaks, marks, painted, labels, t0, t1 };
  }, [width, narrow, phone, H, M.top, M.right, M.bottom, M.left, order, priced, worstRank, costliest]);

  const selMark = geo?.marks.find((m) => m.f.id === selected?.id);
  const activeId = hover ?? cursor;
  const active = activeId ? (sequence.find((f) => f.id === activeId) ?? null) : null;
  const activeMark = geo?.marks.find((m) => m.f.id === activeId);
  const rugY = H - 12;

  // Text around the marks, placed in order of importance: the benchmark's name (inside the plot on phones only), the
  // costliest fill's annotation, then the selected fill's amount. Each keeps clear of the ones before it.
  const notes = useMemo(() => {
    if (!geo) return null;
    const bounds: Box = {
      x: M.left,
      y: geo.y0px - 6,
      w: width - M.left - M.right,
      h: geo.y1px - geo.y0px - (narrow ? CUE_STRIP : 0),
    };
    const zero = geo.y(0);
    let base: Box | null = null;
    if (narrow) {
      // "Benchmark" at 13px, wherever along the line it covers the fewest marks; the right end if it's all the same.
      const size = { w: 72, h: 16 };
      const spots: Box[] = [];
      for (let x = width - M.right - size.w; x >= M.left + 2; x -= 6)
        spots.push({ x, y: zero - 19, ...size }, { x, y: zero + 4, ...size });
      base = leastCovered(spots, [], geo.marks);
    }
    /** A fill's text stays on its side of the benchmark, so its leader never crosses the line; unless that side is thin. */
    const side = (m: Mark): Box => {
      const half =
        m.y <= zero
          ? { ...bounds, h: zero - 3 - bounds.y }
          : { ...bounds, y: zero + 3, h: bounds.y + bounds.h - zero - 3 };
      return half.h >= 70 ? half : bounds;
    };
    const ranked = geo.marks.filter((m) => m.rank !== undefined);
    /** Everything a fill's text must not cover: other ranked marks with their numbers, the benchmark, the selection. */
    const taken = (own: Mark): Box[] => [
      ...(base ? [base] : [{ x: M.left, y: zero - 2, w: bounds.w, h: 4 }]),
      ...ranked.filter((m) => m !== own).map((m) => around(m, 4)),
      ...geo.labels.filter((l) => l.m !== own).map((l) => l.box),
      ...(selMark && selMark !== own
        ? [
            around(selMark, 9),
            { x: selMark.x - 3, y: Math.min(zero, selMark.y), w: 6, h: Math.abs(zero - selMark.y) },
          ]
        : []),
    ];
    const top = costliest && geo.marks.find((m) => m.f.id === costliest.id);
    const annotated = top && top !== selMark && !phone ? top : null;
    const cost = annotated && {
      m: annotated,
      text: `${COSTLIEST} · ${usd(annotated.f.costUsd)}`,
      ...placeCallout(
        { x: annotated.x, y: annotated.y, r: annotated.r + 3 },
        { w: 8 + 6.8 * `${COSTLIEST} · ${usd(annotated.f.costUsd)}`.length, h: 20 },
        side(annotated),
        taken(annotated),
        geo.marks.filter((m) => m !== annotated),
        -1,
      ),
    };
    let sel = null;
    if (selMark) {
      const amount = usd(selMark.f.costUsd);
      const named = selMark === top;
      const w = 12.6 * amount.length + 4;
      const place = (size: { w: number; h: number }) =>
        placeCallout(
          { x: selMark.x, y: selMark.y, r: Math.max(selMark.r, 5) + 4 },
          size,
          side(selMark),
          [...taken(selMark), ...(cost ? [cost.box, around(cost.m, 6)] : [])],
          geo.marks.filter((m) => m !== selMark),
          selMark.y > zero ? 1 : -1,
        );
      const line = place({ w: named ? w + 100 : w, h: 26 });
      // Phones may stack the name over the amount, when that hides less of the chart.
      const stack = named && phone ? place({ w: Math.max(w, 88), h: 40 }) : null;
      const stacked = stack !== null && stack.box.cost < line.box.cost;
      sel = { amount, named, stacked, ...(stacked ? stack : line) };
    }
    return { base, cost, sel };
  }, [geo, narrow, phone, width, M.left, M.right, selMark, costliest]);

  /** The fill under a pointer position, with a forgiving radius for fingers. The annotation stands for its fill. */
  function hit(px: number, py: number, touch: boolean): string | null {
    if (!geo) return null;
    if (py > geo.y1px + 50) {
      let best: string | null = null;
      let bd = touch ? 16 : 10;
      for (const f of unmeasured) {
        const d = Math.abs(geo.x(f) - px);
        if (d < bd) {
          bd = d;
          best = f.id;
        }
      }
      return best;
    }
    const a = notes?.cost;
    if (a && px > a.box.x - 4 && px < a.box.x + a.box.w + 4 && py > a.box.y - 3 && py < a.box.y + a.box.h + 3)
      return a.m.f.id;
    // Where marks overlap, a mouse means the one painted on top under it; a finger, the one whose center is nearest.
    const over = !touch && geo.painted.findLast((m) => Math.hypot(m.x - px, m.y - py) <= m.r);
    if (over) return over.f.id;
    let best: Mark | null = null;
    let bd = Infinity;
    for (const m of geo.marks) {
      const d = Math.hypot(m.x - px, m.y - py);
      if (d < Math.max(m.r + (touch ? 10 : 6), touch ? 22 : 14) && d < bd) {
        bd = d;
        best = m;
      }
    }
    return best?.f.id ?? null;
  }

  function onMove(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.pointerType === "touch") return;
    const box = e.currentTarget.getBoundingClientRect();
    setHover(hit(e.clientX - box.left, e.clientY - box.top, false));
  }

  function onClick(e: ReactMouseEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const touch = (e.nativeEvent as PointerEvent).pointerType === "touch";
    const id = hit(e.clientX - box.left, e.clientY - box.top, touch);
    setHover(null);
    setCursor(null);
    if (id) toggle(id);
  }

  const optionId = (id: string) => `${uid}-fill-${order.findIndex((f) => f.id === id)}`;
  // The chart for assistive technology: one option per fill, with what its preview shows. Arrow keys move through them.
  const options = useMemo(
    () =>
      sequence.map((f) => (
        <div
          key={f.id}
          id={`${uid}-fill-${order.indexOf(f)}`}
          role="option"
          aria-selected={f.id === selectedId}
          onClick={() => onSelect(f.id === selectedId ? null : f.id)}
        >
          {spoken(f, worstRank.get(f.id))}
        </div>
      )),
    [sequence, order, uid, selectedId, onSelect, worstRank],
  );
  /** The ways this report's fills were priced: the whole report, whatever the chart shows. */
  const mix = ([...SOURCES, "unreliable", "unmeasured"] as const).filter((k) => t.referenceMix[k].fills > 0);
  const peerOutliers = allPriced.some(
    (f) => (f.status === "measured" && f.worseThanAllPeers) || (f.status === "unreliable" && f.reason === "beats-all-peers"),
  );

  return (
    <Figure>
      <div className="railcol">
        <header className="head">
          <h2 id="plot-title">
            Execution
            <br /> by fill
          </h2>
          <span className={`bar${selected ? " on" : ""}`} aria-hidden />
          {/* The details take the guide's place beside the plot; above it (narrow screens) the guide stays put. */}
          <ReadingGuide priced={allPriced} className={selected ? "guide yields" : "guide"} />
        </header>
        {selected && (
          <FillDetail
            ref={detailRef}
            fill={selected}
            rank={worstRank.get(selected.id)}
            onClose={() => onSelect(null)}
            onStep={(dir) => {
              const id = neighbour(selected.id, dir);
              if (id) onSelect(id);
            }}
          />
        )}
      </div>

      <div className="plotcol">
        <Plot
          className="plot"
          ref={ref}
          tabIndex={0}
          role="listbox"
          aria-labelledby="plot-title"
          aria-description={`Chart of slippage vs. benchmark. ${t.measured} measured, ${t.unreliable.fills} set aside, ${t.unmeasured} unmeasured. Arrow keys step through the fills in execution order, Enter opens one's details, Escape closes them.`}
          aria-activedescendant={cursor && active ? optionId(cursor) : undefined}
          onKeyDown={onKey}
          onFocus={onFocus}
          onBlur={() => setCursor(null)}
        >
          <div className="sr-only" role="presentation">
            {options}
          </div>
          {geo && (
            <svg
              width={width}
              height={H}
              viewBox={`0 0 ${width} ${H}`}
              aria-hidden
              onPointerMove={onMove}
              onPointerLeave={() => setHover(null)}
              onClick={onClick}
            >
              <defs>
                {SOURCES.map((k) => (
                  <pattern
                    key={k}
                    id={`${uid}-h-${k}`}
                    width={4}
                    height={4}
                    patternUnits="userSpaceOnUse"
                    patternTransform="rotate(45)"
                  >
                    <line x1={0} y1={0} x2={0} y2={4} stroke={TIER_COLOR[k]} strokeOpacity={SET_ASIDE_STROKE_OPACITY} strokeWidth={1.2} />
                  </pattern>
                ))}
              </defs>

              {geo.yTicks.map((v) =>
                v === 0 ? null : (
                  <g key={v}>
                    <line x1={M.left} x2={width - M.right} y1={geo.y(v)} y2={geo.y(v)} className="grid" />
                    <text x={M.left - 8} y={geo.y(v)} dy="0.34em" textAnchor="end" className="tick">
                      {`${v > 0 ? "+" : "−"}${Math.abs(v) >= 1000 ? `${Math.abs(v) / 1000}k` : Math.abs(v)}`}
                    </text>
                  </g>
                ),
              )}
              <text x={0} y={10} dy="0.34em" className="title">
                Slippage vs. benchmark (bps)
              </text>

              {/* time axis, cut by a break mark wherever consecutive fills are more than an hour apart */}
              <line x1={M.left} x2={width - M.right} y1={geo.y1px} y2={geo.y1px} className="axis" />
              {geo.breaks.map((bx) => (
                <g key={bx} className="brk" transform={`translate(${bx} ${geo.y1px})`}>
                  <rect x={-2.5} y={-5} width={5} height={10} />
                  <line x1={-4.5} y1={4} x2={-0.5} y2={-4} />
                  <line x1={0.5} y1={4} x2={4.5} y2={-4} />
                </g>
              ))}
              {geo.xTicks.map((tk) => (
                <g key={tk.x}>
                  <line x1={tk.x} x2={tk.x} y1={geo.y1px} y2={geo.y1px + 4} className="axis" />
                  <text x={tk.lx} y={geo.y1px + 20} textAnchor="middle" className="tick">
                    {tk.label}
                  </text>
                </g>
              ))}

              <text
                x={(M.left + width - M.right) / 2}
                y={geo.y1px + 42}
                dy="0.34em"
                textAnchor="middle"
                className="title"
              >
                Fills in execution order · UTC
              </text>

              {/* fills with no benchmark: in their time slot, but in a row off the bps scale */}
              {unmeasured.length > 0 && (
                <g>
                  <text x={M.left} y={rugY - 18} dy="0.34em" className="tick">
                    No benchmark · {plural(unmeasured.length, "fill")}
                  </text>
                  <line x1={M.left} x2={width - M.right} y1={rugY} y2={rugY} className="grid" />
                  {unmeasured.map((f) => (
                    <line
                      key={f.id}
                      x1={geo.x(f)}
                      x2={geo.x(f)}
                      y1={rugY - 8}
                      y2={rugY + 8}
                      className={`rug${f.id === selectedId ? " sel" : ""}${f.id === activeId ? " on" : ""}`}
                    />
                  ))}
                </g>
              )}

              {geo.painted.map((m) => (
                <Dot key={m.f.id} m={m} uid={uid} />
              ))}

              {/* the benchmark: drawn over the marks so it reads as one unbroken line */}
              <line x1={M.left} x2={width - M.right} y1={geo.y(0)} y2={geo.y(0)} className="baseline" />
              {notes?.base ? (
                <text x={notes.base.x + 2} y={notes.base.y + 8} dy="0.34em" className="base-label inside">
                  Benchmark
                </text>
              ) : (
                <text x={width - M.right + 12} y={geo.y(0)} dy="0.34em" className="base-label">
                  Benchmark
                </text>
              )}
              <text x={M.left - 8} y={geo.y(0)} dy="0.34em" textAnchor="end" className="tick">
                0
              </text>
              {/* which side is which, in words that hold for buys and sells alike */}
              {narrow ? (
                <>
                  <text x={width - M.right} y={10} dy="0.34em" textAnchor="end" className="region">
                    ↑ Worse
                  </text>
                  <text x={width - M.right} y={geo.y1px - 9} dy="0.34em" textAnchor="end" className="region">
                    ↓ Better
                  </text>
                </>
              ) : (
                <>
                  <text x={width - M.right + 12} y={geo.y(0) - 26} dy="0.34em" className="region">
                    ↑ Worse execution
                  </text>
                  <text x={width - M.right + 12} y={geo.y(0) + 26} dy="0.34em" className="region">
                    ↓ Better execution
                  </text>
                </>
              )}

              {geo.labels
                .filter((l) => l.m !== selMark)
                .map((l) => (
                  <text key={l.m.f.id} x={l.box.x + 5} y={l.box.y + 7} dy="0.34em" textAnchor="middle" className="rank">
                    {l.m.rank}
                  </text>
                ))}

              {notes?.cost && (
                <g className="note">
                  <path d={notes.cost.leader} />
                  <text
                    x={notes.cost.side === "right" ? notes.cost.box.x : notes.cost.box.x + notes.cost.box.w}
                    y={notes.cost.box.y + notes.cost.box.h / 2}
                    dy="0.34em"
                    textAnchor={notes.cost.side === "right" ? "start" : "end"}
                  >
                    {notes.cost.text}
                  </text>
                </g>
              )}

              {selMark && notes?.sel && (
                // Keyed by fill: the distance line draws once per selection, not on every re-render.
                <g key={selMark.f.id} className="sel">
                  <line
                    x1={selMark.x}
                    x2={selMark.x}
                    y1={geo.y(0)}
                    y2={selMark.y}
                    className="gap"
                    pathLength={1}
                  />
                  <circle cx={selMark.x} cy={geo.y(0)} r={3} className="foot" />
                  <circle cx={selMark.x} cy={selMark.y} r={Math.max(selMark.r, 5) + 4} className="halo" />
                  <circle cx={selMark.x} cy={selMark.y} r={Math.max(selMark.r, 5)} className="core" />
                  <path d={notes.sel.leader} className="leader" />
                  <Amount {...notes.sel} />
                </g>
              )}

              {/* the previewed mark, lifted over its neighbours and outlined; drawn last so a cluster can't hide it */}
              {activeMark && (
                <g className="active">
                  {activeMark !== selMark && <Dot m={activeMark} uid={uid} lifted />}
                  <circle
                    cx={activeMark.x}
                    cy={activeMark.y}
                    r={activeMark === selMark ? Math.max(activeMark.r, 5) + 7 : activeMark.r + 1.5}
                  />
                </g>
              )}
            </svg>
          )}
          {geo && active && active.id !== selectedId && (
            <Tip
              fill={active}
              x={geo.x(active)}
              top={activeMark ? activeMark.y - activeMark.r : rugY - 8}
              bottom={activeMark ? activeMark.y + activeMark.r : rugY + 8}
              width={width}
            />
          )}
        </Plot>
        {!selected && sequence.length > 0 && (
          <p className="plot-hint">
            <span className="mouse">
              Hover to preview a fill, click to open its details. Arrow keys and Enter work too.
            </span>
            <span className="touch">Tap a fill to open its details.</span>
          </p>
        )}

        <Legend className="legend">
          <Series aria-label="Which fills the chart shows">
            <div className="card measured">
              <i className="k-measured" aria-hidden />
              <span className="key">Measured</span>
              <span className="n num">{t.measured.toLocaleString("en-US")}</span>
              <span className="d">counted in the total</span>
            </div>
            {setAsideCount > 0 && (
              <div className={`card aside${showSetAside ? "" : " off"}`}>
                <i className="k-set" aria-hidden />
                <span className="key" id={`${uid}-aside`}>
                  Set aside
                </span>
                <span className="n num">{setAsideCount.toLocaleString("en-US")}</span>
                <span className="d">Excluded from net cost</span>
                <button type="button" aria-describedby={`${uid}-aside`} onClick={() => setShowSetAside((v) => !v)}>
                  {/* Both labels hold the button's width; only the one that applies is visible, or read out. */}
                  {["Hide", "Show"].map((verb) => (
                    <span key={verb} className={(verb === "Hide") === showSetAside ? "num" : "num unused"}>
                      {verb} {plural(setAsideCount, "fill")}
                    </span>
                  ))}
                </button>
              </div>
            )}
            <div className="card">
              <i className="k-rug" aria-hidden />
              <span className="key">Unmeasured</span>
              <span className="n num">{t.unmeasured.toLocaleString("en-US")}</span>
              <span className="d">no benchmark, not counted</span>
            </div>
          </Series>
          <div className="mixhead">How each fill was priced, share of volume</div>
          <div className="bar" role="img" aria-label="Reference mix by volume">
            {mix.map((k) => (
              <span
                key={k}
                style={{
                  flexGrow: t.referenceMix[k].notionalUsd,
                  background: k === "unreliable" ? HATCH : TIER_COLOR[k],
                }}
              />
            ))}
          </div>
          <ul className="keys">
            {mix.map((k) => (
              <li key={k}>
                <Swatch $bg={k === "unreliable" ? HATCH : TIER_COLOR[k]} />
                <span>
                  {TIER_LABEL[k]} ·{" "}
                  <b className="num">
                    {t.notionalUsd > 0 ? ((t.referenceMix[k].notionalUsd / t.notionalUsd) * 100).toFixed(0) : 0}%
                  </b>{" "}
                  · <span className="num">{plural(t.referenceMix[k].fills, "fill")}</span>
                </span>
              </li>
            ))}
          </ul>
          <ul className="keys marks">
            {worstRank.size > 0 && (
              <li>
                <i className="k-ring" aria-hidden />
                <span>
                  {phone
                    ? `Ringed: one of the ${worstRank.size} costliest fills${peerOutliers ? ", or a price beyond every peer" : ""}`
                    : "Numbered ring: a costliest fill, ranked as in the table"}
                </span>
              </li>
            )}
            {peerOutliers && (!phone || worstRank.size === 0) && (
              <li>
                <i className="k-ring" aria-hidden />
                <span>Ring without a number: a price beyond every peer</span>
              </li>
            )}
            {geo && geo.breaks.length > 0 && (
              <li>
                <i className="k-brk" aria-hidden />
                <span>More than 1 h between fills</span>
              </li>
            )}
          </ul>
          <div className="caption">
            <span>
              {geo ? `${stamp(geo.t0)} to ${stamp(geo.t1)} UTC · ` : ""}fills evenly spaced · symmetric log scale: ±30,
              ±300 and ±3k are equal steps
            </span>
            <Attribution />
          </div>
        </Legend>
      </div>
    </Figure>
  );
}

const COSTLIEST = "Costliest fill";

function Dot({ m, uid, lifted }: { m: Mark; uid: string; lifted?: boolean }) {
  const tier = m.f.reference.method;
  const set = m.f.status === "unreliable";
  return (
    <g>
      {lifted && <circle cx={m.x} cy={m.y} r={m.r} fill="var(--night)" />}
      <circle
        cx={m.x}
        cy={m.y}
        r={m.r}
        fill={set ? `url(#${uid}-h-${tier})` : TIER_COLOR[tier]}
        stroke={set ? TIER_COLOR[tier] : "none"}
        strokeOpacity={set ? SET_ASIDE_OUTLINE_OPACITY : 1}
        strokeDasharray={set ? "2 2" : undefined}
      />
      {m.outlier && !lifted && <circle cx={m.x} cy={m.y} r={m.r + 3} className="ring" />}
    </g>
  );
}

/** The selected fill's cost. On the costliest fill it also says so, in place of that fill's annotation. */
function Amount({
  amount,
  named,
  box,
  side,
  stacked,
}: {
  amount: string;
  named: boolean;
  box: Box;
  side: "left" | "right";
  stacked: boolean;
}) {
  const x = side === "right" ? box.x : box.x + box.w;
  const mid = box.y + box.h / 2;
  const anchor = side === "right" ? "start" : "end";
  if (named && stacked)
    return (
      <>
        <text x={x} y={mid - 13} dy="0.34em" textAnchor={anchor} className="amount">
          <tspan className="name">{COSTLIEST}</tspan>
        </text>
        <text x={x} y={mid + 7} dy="0.34em" textAnchor={anchor} className="amount">
          {amount}
        </text>
      </>
    );
  return (
    <text x={x} y={mid} dy="0.34em" textAnchor={anchor} className="amount">
      {named && <tspan className="name">{`${COSTLIEST} ·`}</tspan>}
      <tspan dx={named ? 6 : 0}>{amount}</tspan>
    </text>
  );
}

/** What the preview says about a fill: its slippage and dollar figure, or that it has neither. */
function figures(f: FillResult): { slippage: string; label: string; amount: string } | null {
  if (f.status === "unmeasured") return null;
  return {
    slippage: bps(f.slippageBps, { sign: true }),
    label: f.status === "unreliable" ? "Observed gap" : "Cost",
    amount: usd(f.costUsd),
  };
}

function spoken(f: FillResult, rank: number | undefined): string {
  const n = figures(f);
  return [
    f.pool.name,
    ...(n ? [n.slippage, `${n.label} ${n.amount}`] : ["No benchmark"]),
    ...(f.status === "unreliable" ? ["set aside, not counted"] : []),
    ...(rank !== undefined ? [`number ${rank} costliest fill`] : []),
    exactTime(f.ts),
  ].join(", ");
}

/** The preview beside the active mark: above it, or below when there is no room. Decorative; the options say the same. */
function Tip({ fill, x, top, bottom, width }: { fill: FillResult; x: number; top: number; bottom: number; width: number }) {
  const n = figures(fill);
  const below = top < 100;
  const tx = x < 120 ? "-20px" : x > width - 120 ? "calc(-100% + 20px)" : "-50%";
  return (
    <TipBox
      className="tip"
      aria-hidden
      style={{ left: x, top: below ? bottom + 10 : top - 10, transform: `translate(${tx}, ${below ? "0" : "-100%"})` }}
    >
      <div className="pair">{fill.pool.name}</div>
      {n ? (
        <div className="fig num">
          <b>{n.slippage}</b>
          <span>
            {n.label} <b>{n.amount}</b>
          </span>
        </div>
      ) : (
        <div className="none">No benchmark</div>
      )}
      <div className="when num">{exactTime(fill.ts)}</div>
    </TipBox>
  );
}

const draw = keyframes`
  from { stroke-dashoffset: 1; }
  to { stroke-dashoffset: 0; }
`;
const appear = keyframes`
  from { opacity: 0; }
  to { opacity: 1; }
`;

/**
 * Title rail on the left (with the selected trade's details under it), plot and legend on the right. On narrower
 * screens the two columns dissolve into one sequence: title, plot, details, legend.
 */
export const Figure = styled.div`
  display: grid;
  grid-template-columns: minmax(260px, 330px) minmax(0, 1fr);
  column-gap: clamp(28px, 3.4vw, 56px);
  align-items: start;
  .railcol,
  .plotcol {
    min-width: 0;
  }
  .head h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(34px, 2.4vw + 16px, 52px);
    font-weight: 800;
    letter-spacing: -0.045em;
    line-height: 0.92;
  }
  .head .bar {
    display: block;
    width: 56px;
    height: 6px;
    margin: 18px 0 18px;
    background: var(--ink);
    transition: background-color 200ms var(--ease);
  }
  .head .bar.on {
    background: var(--accent);
  }
  /* Beside the plot the rail has room for one: the guide, or the selected trade. */
  @media (min-width: 960px) {
    .guide.yields {
      display: none;
    }
  }
  .plot-hint {
    margin: 6px 0 0;
    font-size: 13px;
    color: var(--muted);
  }
  .plot-hint .touch {
    display: none;
  }
  @media (hover: none), (max-width: 599px) {
    .plot-hint .mouse {
      display: none;
    }
    .plot-hint .touch {
      display: inline;
    }
  }
  @media (max-width: 959px) {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    .railcol,
    .plotcol {
      display: contents;
    }
    .head {
      order: 1;
      margin-bottom: 12px;
    }
    .head h2 br {
      display: none;
    }
    .head .bar {
      margin: 12px 0;
      height: 5px;
    }
    .plot {
      order: 2;
    }
    .plot-hint {
      order: 3;
    }
    #fill-detail {
      order: 4;
    }
    .legend {
      order: 5;
    }
  }
`;

export const Plot = styled.div`
  position: relative;
  min-height: 300px;
  &:focus {
    outline: none;
  }
  &:focus-visible {
    outline: 2px solid var(--ink);
    outline-offset: 4px;
  }
  svg {
    display: block;
    overflow: visible;
    touch-action: pan-y;
    font-family: var(--font-sans);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
  }
  .baseline {
    stroke: var(--ink);
    stroke-width: 1.75;
    pointer-events: none;
  }
  .base-label {
    font-size: 15px;
    font-weight: 600;
    fill: var(--ink);
    paint-order: stroke;
    stroke: var(--night);
    stroke-width: 5px;
    pointer-events: none;
  }
  .base-label.inside {
    font-size: 13px;
  }
  .grid {
    stroke: var(--line-strong);
    stroke-width: 1;
  }
  .axis {
    stroke: color-mix(in srgb, var(--muted) 45%, var(--line-strong));
    stroke-width: 1;
  }
  .brk rect {
    fill: var(--night);
  }
  .brk line {
    stroke: var(--ink-2);
    stroke-width: 1.5;
  }
  .tick {
    font-size: 12.5px;
    fill: var(--muted);
  }
  .title {
    font-size: 12.5px;
    font-weight: 500;
    fill: var(--ink-2);
  }
  .region {
    font-size: 13px;
    font-weight: 500;
    fill: var(--ink-2);
    paint-order: stroke;
    stroke: var(--night);
    stroke-width: 5px;
    pointer-events: none;
  }
  .rug {
    stroke: ${TIER_COLOR.unmeasured};
    stroke-width: 2;
  }
  .rug.sel {
    stroke: var(--accent);
    stroke-width: 4;
  }
  .rug.on {
    stroke: var(--ink);
    stroke-width: 4;
  }
  .ring {
    fill: none;
    stroke: var(--ink);
    stroke-opacity: 0.85;
    stroke-width: 1.25;
  }
  .rank {
    font-size: 12.5px;
    font-weight: 600;
    fill: var(--ink-2);
    paint-order: stroke;
    stroke: var(--night);
    stroke-width: 4px;
    pointer-events: none;
  }
  .note text {
    font-size: 13px;
    font-weight: 600;
    fill: var(--ink);
    paint-order: stroke;
    stroke: var(--night);
    stroke-width: 5px;
  }
  .note path {
    fill: none;
    stroke: var(--ink);
    stroke-width: 1.25;
  }
  .active {
    pointer-events: none;
  }
  .active > circle {
    fill: none;
    stroke: var(--ink);
    stroke-width: 2.5;
  }
  /* Pink is the selection's alone: the fill, its distance from the benchmark, and the amount. */
  .sel {
    pointer-events: none;
  }
  .sel .gap {
    stroke: var(--accent);
    stroke-width: 2.5;
    stroke-dasharray: 1;
    animation: ${draw} 520ms var(--ease-enter) both;
  }
  .sel .foot {
    fill: var(--accent);
  }
  .sel .halo {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
    stroke-opacity: 0.6;
  }
  .sel .core {
    fill: var(--accent);
    stroke: var(--night);
    stroke-width: 1.5;
  }
  .sel .leader {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2;
  }
  .sel .halo,
  .sel .leader,
  .sel .amount {
    animation: ${appear} 260ms 380ms var(--ease) both;
  }
  .sel .amount {
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 800;
    letter-spacing: -0.02em;
    fill: var(--accent);
    paint-order: stroke;
    stroke: var(--night);
    stroke-width: 5px;
  }
  .sel .name {
    font-family: var(--font-sans);
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0;
  }
`;

const TipBox = styled.div`
  position: absolute;
  z-index: 2;
  pointer-events: none;
  width: max-content;
  max-width: 240px;
  background: var(--raised);
  border: 1px solid var(--line-strong);
  padding: 8px 10px;
  font-size: 13px;
  line-height: 1.5;
  box-shadow: 0 2px 6px rgb(0 0 0 / 0.35);
  .pair {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .fig,
  .when {
    white-space: nowrap;
  }
  .when {
    color: var(--muted);
  }
  .fig {
    display: flex;
    gap: 14px;
    color: var(--ink-2);
  }
  .fig b {
    color: var(--ink);
    font-weight: 600;
  }
  .none {
    color: var(--ink-2);
  }
`;

/** Legend cards (one per status; the set-aside card carries the show/hide button), then the reference mix. */
export const Series = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  /* Three cards: the set-aside one is wider, for its button. Without the room it takes a row of its own. */
  &:has(.aside) {
    grid-template-columns: minmax(0, 1fr) minmax(350px, 1.5fr) minmax(0, 1fr);
  }
  margin-bottom: 16px;
  .card {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 0 9px;
    padding: 9px 12px;
    border: 1px solid var(--line-strong);
    border-radius: 0;
    background: transparent;
    color: var(--ink);
    font: inherit;
    text-align: left;
  }
  .key {
    font-size: 14px;
    font-weight: 500;
  }
  .n {
    font-size: 18px;
    font-weight: 600;
  }
  .d {
    grid-column: 2 / -1;
    font-size: 12px;
    color: var(--muted);
  }
  .aside {
    grid-template-columns: auto 1fr auto auto;
    border-style: dashed;
  }
  .aside .d {
    grid-column: 2 / 4;
  }
  .aside.off .k-set {
    opacity: 0.45;
  }
  .aside button {
    display: grid;
    place-items: center;
    grid-area: 1 / 4 / 3 / 5;
    min-height: 40px;
    margin-left: 7px;
    padding: 0 12px;
    border: 1px solid var(--ink-2);
    border-radius: 0;
    background: transparent;
    color: var(--ink);
    font: 600 13px var(--font-sans);
    white-space: nowrap;
    cursor: pointer;
    transition:
      border-color 150ms var(--ease),
      background-color 150ms var(--ease);
  }
  .aside button span {
    grid-area: 1 / 1;
  }
  .aside .unused {
    visibility: hidden;
  }
  @media (hover: hover) and (pointer: fine) {
    .aside button:hover {
      background: var(--raised);
      border-color: var(--ink);
    }
  }
  i {
    display: inline-block;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    flex: none;
  }
  .k-measured {
    background: ${TIER_COLOR["same-pool-peers"]};
  }
  .k-set {
    background: ${HATCH};
    border: 1px dashed ${setAsideOutline(SET_ASIDE_GRAY)};
  }
  .k-rug {
    width: 2px;
    height: 12px;
    border-radius: 0;
    margin: 0 5px;
    background: ${TIER_COLOR.unmeasured};
  }
  @container (max-width: 759px) {
    &:has(.aside) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .aside {
      order: 1;
      grid-column: 1 / -1;
    }
  }
  @container (max-width: 479px) {
    .card {
      padding: 8px 10px;
    }
    .card:not(.aside) .d {
      display: none;
    }
    .aside button {
      min-height: 44px;
    }
  }
`;

export const Legend = styled.div`
  container-type: inline-size;
  margin-top: 18px;
  font-size: 13px;
  color: var(--ink-2);
  .caption {
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 4px 16px;
    margin-top: 16px;
    padding-top: 12px;
    border-top: 1px solid var(--line);
    color: var(--muted);
  }
  .k-brk {
    display: inline-block;
    width: 11px;
    height: 10px;
    vertical-align: -1px;
    background:
      linear-gradient(
        117deg,
        transparent 0 34%,
        var(--ink-2) 34% 46%,
        transparent 46% 56%,
        var(--ink-2) 56% 68%,
        transparent 68%
      ),
      linear-gradient(var(--muted), var(--muted)) 0 50% / 100% 1px no-repeat;
  }
  .mixhead {
    margin: 0 0 8px;
    color: var(--muted);
  }
  .bar {
    display: flex;
    gap: 2px;
    height: 6px;
  }
  .bar span {
    flex-basis: 0;
    min-width: 3px;
  }
  .keys {
    list-style: none;
    margin: 10px 0 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 6px 20px;
  }
  .keys li {
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }
  .keys b {
    color: var(--ink);
    font-weight: 500;
  }
  .muted {
    color: var(--muted);
  }
  .marks {
    margin-top: 12px;
    color: var(--muted);
  }
  .k-ring {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    border: 1.5px solid var(--ink);
  }
`;
