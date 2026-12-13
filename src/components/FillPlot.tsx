"use client";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import styled, { keyframes } from "styled-components";
import { bps, usd } from "@/lib/format";
import type { FillResult, ReferenceMethod, Report, UnmeasuredFill } from "@/lib/engine/types";
import { FillDetail } from "./FillDetail";
import type { Priced } from "./inspect";
import {
  HATCH,
  SET_ASIDE_GRAY,
  SET_ASIDE_OUTLINE_OPACITY,
  SET_ASIDE_STROKE_OPACITY,
  setAsideOutline,
  TIER_COLOR,
  TIER_LABEL,
} from "./theme";
import {
  Attribution,
  REASON,
  Swatch,
  TokenLogo,
  TokenPair,
  dayLabel,
  referenceDetail,
  sideLabel,
  stamp,
  unreliableWhy,
} from "./shared";

interface Mark {
  f: Priced;
  x: number;
  y: number;
  r: number;
  rank?: number;
  outlier: boolean;
}
type Hover = { kind: "mark"; m: Mark } | { kind: "rug"; f: UnmeasuredFill; x: number };

/** Symmetric log: linear-ish near zero, log for the launch-stage tails (thousands of bps). */
const C = 10;
const g = (v: number) => Math.sign(v) * Math.log10(1 + Math.abs(v) / C);
const TICKS = [10, 30, 100, 300, 1000, 3000, 10000];
/** Plot margins. The right one holds the "Benchmark" label on wide screens. */
const margins = (w: number) => ({ top: 28, right: w < 600 ? 10 : 136, bottom: 58, left: w < 600 ? 44 : 54 });
/** Width of a rank label: a 16px token logo, a gap and one digit. */
const LABEL_W = 28;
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

export const INTRO =
  "One mark per swap leg. The bright line is the benchmark: what other traders paid in the same pool at that moment. Marks above it executed worse, marks below it better.";

const hhmm = (ts: number) => new Date(ts * 1000).toISOString().slice(11, 16);

/**
 * One mark per fill: x = time (UTC), y = slippage vs. the market in bps (cost above zero, improvement below),
 * area = trade size, colour = how the market price was found, hatched = set aside (not counted).
 * The costliest fills and peer outliers are the only marks in the alert colour.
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
  const [hover, setHover] = useState<Hover | null>(null);
  const [showSetAside, setShowSetAside] = useState(true);
  const detailRef = useRef<HTMLElement>(null);
  const uid = useId().replace(/:/g, "");
  const H = width < 600 ? 300 : 380;
  const M = margins(width);

  const allPriced = useMemo(() => report.fills.filter((f): f is Priced => f.status !== "unmeasured"), [report]);
  const setAsideCount = allPriced.length - report.totals.measured;
  const priced = useMemo(
    () => allPriced.filter((f) => showSetAside || f.status === "measured"),
    [allPriced, showSetAside],
  );
  /** Visible priced fills in time order: what the arrow keys and the detail panel's arrows step through. */
  const sequence = useMemo(() => [...priced].sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id)), [priced]);
  const selected = selectedId ? (allPriced.find((f) => f.id === selectedId) ?? null) : null;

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

  function step(dir: 1 | -1) {
    if (!sequence.length) return;
    const i = selected ? sequence.findIndex((f) => f.id === selected.id) : -1;
    const next = i < 0 ? (dir === 1 ? 0 : sequence.length - 1) : (i + dir + sequence.length) % sequence.length;
    onSelect(sequence[next]!.id);
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return;
    const k = e.key;
    if (k === "ArrowRight" || k === "ArrowDown") step(1);
    else if (k === "ArrowLeft" || k === "ArrowUp") step(-1);
    else if (k === "Home" && sequence.length) onSelect(sequence[0]!.id);
    else if (k === "End" && sequence.length) onSelect(sequence[sequence.length - 1]!.id);
    else if (k === "Escape" && selected) onSelect(null);
    else if ((k === "Enter" || k === " ") && !selected) step(1);
    else return;
    e.preventDefault();
  }
  const unmeasured = useMemo(
    () => report.fills.filter((f): f is UnmeasuredFill => f.status === "unmeasured"),
    [report],
  );

  const geo = useMemo(() => {
    if (!width) return null;
    const iw = width - M.left - M.right;
    const y0px = M.top;
    const y1px = H - M.bottom;
    // Ordinal time axis: one evenly spaced slot per fill, in time order. Wallets trade in bursts, so a linear
    // clock would stack most marks into a few columns; slots keep every fill visible.
    const order = [...report.fills].sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));
    const slot = new Map(order.map((f, i) => [f.id, i]));
    const n = order.length;
    const xi = (i: number) => M.left + ((i + 0.5) / n) * iw;
    const x = (f: FillResult) => xi(slot.get(f.id) ?? 0);

    const vals = priced.map((f) => f.slippageBps);
    const hi = g(Math.max(30, ...vals)) * 1.08;
    const lo = g(Math.min(-30, ...vals)) * 1.08;
    const y = (v: number) => y0px + ((hi - g(v)) / (hi - lo)) * (y1px - y0px);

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
    const xTicks: { x: number; label: string }[] = [];
    let lastDay = "";
    for (let i = 0; i < n; i += every) {
      const ts = order[i]!.ts;
      const day = dayLabel(ts);
      xTicks.push({ x: xi(i), label: day !== lastDay ? day : hhmm(ts) });
      lastDay = day;
    }
    // Slots are evenly spaced whatever the clock did, so mark every jump of more than an hour on the axis.
    const breaks: number[] = [];
    for (let i = 1; i < n; i++) {
      if (order[i]!.ts - order[i - 1]!.ts > GAP_BREAK_SECONDS) breaks.push(M.left + (i / n) * iw);
    }
    const t0 = order[0]!.ts;
    const t1 = order[n - 1]!.ts;

    const maxN = Math.max(...priced.map((f) => f.notionalUsd), 1);
    const rMax = width < 600 ? 11 : 14;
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
    // Rank labels (token logo + number, ~LABEL_W wide) sit above their mark; neighbours that would print on top
    // of each other step upward.
    const labels = marks
      .filter((m) => m.rank !== undefined)
      .sort((a, b) => a.x - b.x)
      .map((m) => ({ m, lx: m.x, ly: m.y - m.r - 13 }));
    for (let i = 1; i < labels.length; i++) {
      const b = labels[i]!;
      for (let j = 0; j < i; j++) {
        const a = labels[j]!;
        if (Math.abs(a.lx - b.lx) < LABEL_W + 2 && Math.abs(a.ly - b.ly) < 19) b.ly = a.ly - 19;
      }
    }
    for (const l of labels) if (l.ly < y0px + 9) l.ly = l.m.y + l.m.r + 14;
    return { x, y, y0px, y1px, yTicks, xTicks, breaks, marks, labels, t0, t1 };
  }, [width, H, report, priced, worstRank]);

  /** The mark (or unmeasured tick) under a pointer position, with a forgiving hit radius for fingers. */
  function hit(px: number, py: number, touch: boolean): Hover | null {
    if (!geo) return null;
    if (py > geo.y1px + 30) {
      let best: UnmeasuredFill | null = null;
      let bd = touch ? 16 : 10;
      for (const f of unmeasured) {
        const d = Math.abs(geo.x(f) - px);
        if (d < bd) {
          bd = d;
          best = f;
        }
      }
      return best ? { kind: "rug", f: best, x: geo.x(best) } : null;
    }
    let best: Mark | null = null;
    let bd = Infinity;
    for (const m of geo.marks) {
      const d = Math.hypot(m.x - px, m.y - py);
      if (d < Math.max(m.r + (touch ? 10 : 6), touch ? 22 : 14) && d < bd) {
        bd = d;
        best = m;
      }
    }
    return best ? { kind: "mark", m: best } : null;
  }

  function onMove(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.pointerType !== "mouse") return;
    const box = e.currentTarget.getBoundingClientRect();
    setHover(hit(e.clientX - box.left, e.clientY - box.top, false));
  }

  function onClick(e: ReactMouseEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const touch = (e.nativeEvent as PointerEvent).pointerType === "touch";
    const h = hit(e.clientX - box.left, e.clientY - box.top, touch);
    if (h?.kind === "mark") {
      onSelect(h.m.f.id === selectedId ? null : h.m.f.id);
      setHover(null);
    } else if (h?.kind === "rug") setHover(h);
    else setHover(null);
  }

  const tiers: ReferenceMethod[] = ["same-pool-peers", "same-pool-candle", "cross-pool-peers"];
  const t = report.totals;
  const selMark = geo && selected ? geo.marks.find((m) => m.f.id === selected.id) : undefined;
  const narrow = width < 600;

  // The selected fill's cost, printed in pink at the end of a short elbow leader that points away from the baseline.
  let callout: { path: string; x: number; y: number; anchor: "start" | "end" } | null = null;
  if (geo && selMark) {
    const away = selMark.y >= geo.y(0) ? 1 : -1;
    const flip = selMark.x > width - M.right - 110;
    const r = Math.max(selMark.r, 5) + 4;
    const ex = selMark.x + (flip ? -1 : 1) * (r * 0.7 + 12);
    const ey = Math.min(Math.max(selMark.y + away * (r * 0.7 + 12), geo.y0px + 10), geo.y1px - 8);
    const hx = ex + (flip ? -16 : 16);
    callout = {
      path: `M${selMark.x + (flip ? -1 : 1) * r * 0.7} ${selMark.y + away * r * 0.7}L${ex} ${ey}H${hx}`,
      x: hx + (flip ? -6 : 6),
      y: ey,
      anchor: flip ? "end" : "start",
    };
  }

  return (
    <Figure>
      <div className="railcol">
        <header className="head">
          <h2 id="plot-title">
            Execution
            <br /> by fill
          </h2>
          <span className={`bar${selected ? " on" : ""}`} aria-hidden />
          {!selected && (
            <p className="intro">
              {INTRO}
            </p>
          )}
        </header>
        {selected && (
          <FillDetail
            ref={detailRef}
            fill={selected}
            rank={worstRank.get(selected.id)}
            onClose={() => onSelect(null)}
            onStep={step}
          />
        )}
      </div>

      <div className="plotcol">
        <Plot
          className="plot"
          ref={ref}
          tabIndex={0}
          role="group"
          aria-roledescription="chart"
          aria-labelledby="plot-title"
          aria-description={`${t.measured} measured, ${t.unreliable.fills} set aside, ${t.unmeasured} unmeasured. Arrow keys step through the fills in time order and show each one's details; Escape closes them.`}
          onKeyDown={onKey}
        >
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
                {tiers.map((k) => (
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
              <text x={M.left - 8} y={geo.y0px - 20} dy="0.34em" textAnchor="end" className="unit">
                {narrow ? "" : "bps"}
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
                  <text x={tk.x} y={geo.y1px + 20} textAnchor="middle" className="tick">
                    {tk.label}
                  </text>
                </g>
              ))}

              {/* unmeasured rug: fills with no market price, shown in time but not on the bps axis */}
              <line x1={M.left} x2={width - M.right} y1={H - 12} y2={H - 12} className="grid" />
              {unmeasured.map((f) => (
                <line
                  key={f.id}
                  x1={geo.x(f)}
                  x2={geo.x(f)}
                  y1={H - 20}
                  y2={H - 4}
                  className={`rug${hover?.kind === "rug" && hover.f.id === f.id ? " on" : ""}`}
                />
              ))}
              <text x={M.left - 8} y={H - 12} dy="0.34em" textAnchor="end" className="tick">
                n/a
              </text>

              {/* set-aside marks first and quiet, measured marks on top and solid */}
              {[...geo.marks]
                .sort((a, b) => Number(b.f.status === "unreliable") - Number(a.f.status === "unreliable"))
                .map((m) => {
                  const tier = m.f.reference.method;
                  const set = m.f.status === "unreliable";
                  const on = hover?.kind === "mark" && hover.m.f.id === m.f.id;
                  return (
                    <g key={m.f.id} className={set ? "set" : "meas"}>
                      <circle
                        cx={m.x}
                        cy={m.y}
                        r={m.r}
                        fill={set ? `url(#${uid}-h-${tier})` : TIER_COLOR[tier]}
                        stroke={on ? "var(--ink)" : set ? TIER_COLOR[tier] : "none"}
                        strokeOpacity={set && !on ? SET_ASIDE_OUTLINE_OPACITY : 1}
                        strokeWidth={on ? 2 : 1}
                        strokeDasharray={set && !on ? "2 2" : undefined}
                      />
                      {m.outlier && <circle cx={m.x} cy={m.y} r={m.r + 3} className="ring" />}
                    </g>
                  );
                })}

              {/* the benchmark: drawn over the marks so it reads as one unbroken line */}
              <line x1={M.left} x2={width - M.right} y1={geo.y(0)} y2={geo.y(0)} className="baseline" />
              {narrow ? (
                <text x={width - M.right} y={geo.y(0) - 8} textAnchor="end" className="base-label">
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
                  <text x={M.left + 6} y={geo.y0px + 4} dy="0.34em" className="region">
                    ↑ Worse execution
                  </text>
                  <text x={M.left + 6} y={geo.y1px - 10} className="region">
                    ↓ Better execution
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

              {/* Rank labels on wide charts only: on phones they crowd the plot, so only the selected fill is annotated
                  (its rings still mark the outliers). */}
              {!narrow &&
                geo.labels
                .filter((l) => l.m.f.id !== selMark?.f.id)
                .map((l) => (
                <g key={l.m.f.id} className="label">
                  <foreignObject x={l.lx - LABEL_W / 2 - 2} y={l.ly - 10} width={20} height={20}>
                    <TokenLogo token={l.m.f.pool.base} size={16} />
                  </foreignObject>
                  <text x={l.lx + LABEL_W / 2 - 4} y={l.ly} dy="0.34em" textAnchor="middle" className="rank">
                    {l.m.rank}
                  </text>
                </g>
              ))}

              {selMark && callout && (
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
                  <path d={callout.path} className="leader" />
                  <text x={callout.x} y={callout.y} dy="0.34em" textAnchor={callout.anchor} className="amount">
                    {usd(selMark.f.costUsd)}
                  </text>
                </g>
              )}
            </svg>
          )}
          {geo && hover && !(hover.kind === "mark" && hover.m.f.id === selectedId) && (
            <Tip hover={hover} width={width} H={H} />
          )}
        </Plot>
        {!selected && sequence.length > 0 && (
          <p className="plot-hint">
            Select a mark, or focus the chart and use the arrow keys, to see that trade&apos;s details beside it.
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
              <button
                type="button"
                className="card toggle"
                aria-pressed={showSetAside}
                onClick={() => setShowSetAside((v) => !v)}
              >
                <i className="k-set" aria-hidden />
                <span className="key">Set aside</span>
                <span className="n num">{setAsideCount.toLocaleString("en-US")}</span>
                <span className="d">
                  not counted · <span className="state">{showSetAside ? "shown, select to hide" : "hidden, select to show"}</span>
                </span>
              </button>
            )}
            <div className="card">
              <i className="k-rug" aria-hidden />
              <span className="key">Unmeasured</span>
              <span className="n num">{t.unmeasured.toLocaleString("en-US")}</span>
              <span className="d">no benchmark · n/a row</span>
            </div>
          </Series>
          <div className="mixhead">How each fill was priced, share of volume</div>
          <div className="bar" role="img" aria-label="Reference mix by volume">
            {(["same-pool-peers", "same-pool-candle", "cross-pool-peers", "unreliable", "unmeasured"] as const).map(
              (k) =>
                t.referenceMix[k].notionalUsd > 0 ? (
                  <span
                    key={k}
                    style={{
                      flexGrow: t.referenceMix[k].notionalUsd,
                      background: k === "unreliable" ? HATCH : TIER_COLOR[k],
                    }}
                  />
                ) : null,
            )}
          </div>
          <ul className="keys">
            {(["same-pool-peers", "same-pool-candle", "cross-pool-peers", "unreliable", "unmeasured"] as const).map(
              (k) =>
                k === "unreliable" && t.referenceMix[k].fills === 0 ? null : (
                  <li key={k}>
                    <Swatch $bg={k === "unreliable" ? HATCH : TIER_COLOR[k]} />
                    <span>{TIER_LABEL[k]}</span>
                    <b className="num">
                      {t.notionalUsd > 0 ? ((t.referenceMix[k].notionalUsd / t.notionalUsd) * 100).toFixed(0) : 0}%
                    </b>
                    <span className="muted num">
                      {t.referenceMix[k].fills} {t.referenceMix[k].fills === 1 ? "fill" : "fills"}
                    </span>
                  </li>
                ),
            )}
          </ul>
          <ul className="keys marks">
            <li>
              <i className="k-ring" aria-hidden />
              <span>Outlier: a costliest fill{narrow ? "" : " (numbered as in the table)"} or a peer outlier</span>
            </li>
            <li>
              <i className="k-size" aria-hidden />
              <span>Mark area is trade size</span>
            </li>
            <li>
              <i className="k-sel" aria-hidden />
              <span>Selected fill and its distance from the benchmark</span>
            </li>
          </ul>
          <div className="caption">
            <span>
              Slippage vs. the benchmark in bps (symmetric log scale: ±30, ±300, ±3k are equal steps) · fills evenly
              spaced in time order, UTC
              {geo ? `, ${stamp(geo.t0)} to ${stamp(geo.t1)}` : ""} · <i className="k-brk" aria-hidden /> a gap of
              more than 1 h between fills
            </span>
            <Attribution />
          </div>
        </Legend>
      </div>
    </Figure>
  );
}

function Tip({ hover, width, H }: { hover: Hover; width: number; H: number }) {
  const x = hover.kind === "mark" ? hover.m.x : hover.x;
  const y = hover.kind === "mark" ? hover.m.y : H - 20;
  const below = hover.kind === "mark" && y < 150;
  const tx = x < 130 ? "0%" : x > width - 130 ? "-100%" : "-50%";
  const style = {
    left: x,
    top: below ? y + 18 : y - 14,
    transform: `translate(${tx}, ${below ? "0" : "-100%"})`,
  };
  if (hover.kind === "rug") {
    const f = hover.f;
    return (
      <TipBox style={style} role="status">
        <div className="t num">{stamp(f.ts)} UTC</div>
        <div className="who">
          <TokenPair base={f.pool.base} quote={f.pool.quote} size={16} />
          <span>
            {f.pool.name} · {f.pool.dexName}
          </span>
        </div>
        <div className="num">{usd(f.notionalUsd)}</div>
        <div className="muted">Unmeasured: {REASON[f.reason]}</div>
      </TipBox>
    );
  }
  const { f, rank } = hover.m;
  return (
    <TipBox style={style} role="status">
      <div className="t num">{stamp(f.ts)} UTC</div>
      <div className="who">
        <TokenPair base={f.pool.base} quote={f.pool.quote} size={16} />
        <span>
          {sideLabel(f.side, f.pool.base.symbol)} · {f.pool.name} · {f.pool.dexName}
        </span>
      </div>
      <div className="fig num">
        <b>{bps(f.slippageBps)}</b> <span>{usd(f.costUsd)}</span> <span className="muted">on {usd(f.notionalUsd)}</span>
      </div>
      <div className="muted">
        {TIER_LABEL[f.reference.method]}, {referenceDetail(f.reference)}
      </div>
      {f.status === "unreliable" && <div className="flag">Set aside, not counted. {unreliableWhy(f)}</div>}
      {f.status === "measured" && f.worseThanAllPeers && (
        <div className="flag">Worse than every peer, counted in full</div>
      )}
      {rank !== undefined && <div className="flag">Costliest fill #{rank}</div>}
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
  .intro {
    margin: 0;
    font-size: 15px;
    line-height: 1.5;
    color: var(--ink-2);
  }
  .plot-hint {
    margin: 6px 0 0;
    font-size: 13px;
    color: var(--muted);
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
  .tick,
  .unit {
    font-size: 12.5px;
    fill: var(--muted);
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
  .rug.on {
    stroke: var(--ink);
  }
  .ring {
    fill: none;
    stroke: var(--ink);
    stroke-opacity: 0.85;
    stroke-width: 1.25;
  }
  .label {
    pointer-events: none;
  }
  .label foreignObject {
    overflow: visible;
  }
  /* 2px inset inside the 20px foreignObject leaves room for the ring that lifts the logo off the marks. */
  .label .tlogo {
    margin: 2px;
    display: flex;
    color: var(--ink-2);
    box-shadow: 0 0 0 1.5px var(--night);
    --logo-ground: var(--night);
  }
  .rank {
    font-size: 13px;
    font-weight: 700;
    fill: var(--ink);
    paint-order: stroke;
    stroke: var(--night);
    stroke-width: 4px;
    pointer-events: none;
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
`;

const TipBox = styled.div`
  position: absolute;
  z-index: 2;
  pointer-events: none;
  width: max-content;
  max-width: min(320px, 86vw);
  background: var(--raised);
  border: 1px solid var(--line-strong);
  padding: 8px 10px;
  font-size: 13px;
  line-height: 1.5;
  box-shadow: 0 10px 30px rgb(0 0 0 / 0.5);
  .t {
    color: var(--muted);
  }
  .fig b {
    font-size: 15px;
  }
  .muted {
    color: var(--muted);
  }
  .flag {
    color: var(--ink);
    font-weight: 500;
  }
  .who {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    --logo-ground: var(--raised);
    --pair-ring: var(--raised);
  }
  .who > .tpair {
    margin-top: 2px;
  }
`;

/** Legend cards (one per status; the set-aside card is the show/hide switch), then the reference mix. */
export const Series = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 8px;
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
  .toggle {
    cursor: pointer;
    min-height: 44px;
    transition:
      border-color 150ms var(--ease),
      background-color 150ms var(--ease);
  }
  .toggle[aria-pressed="true"] {
    border-style: dashed;
  }
  .toggle[aria-pressed="false"] {
    color: var(--muted);
  }
  .toggle[aria-pressed="false"] .n {
    text-decoration: line-through;
    text-decoration-thickness: 1px;
  }
  .toggle .state {
    color: var(--ink-2);
  }
  @media (hover: hover) and (pointer: fine) {
    .toggle:hover {
      background: var(--surface);
      border-color: var(--ink-2);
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
  @media (max-width: 599px) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
    .card {
      padding: 7px 8px;
      grid-template-columns: auto 1fr;
    }
    .key {
      font-size: 13px;
    }
    .n {
      grid-column: 1 / -1;
      font-size: 16px;
    }
    .d {
      display: none;
    }
  }
`;

export const Legend = styled.div`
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
  .k-size {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 1px solid var(--muted);
    background: radial-gradient(circle at 50% 50%, var(--muted) 0 3px, transparent 3.5px);
  }
  .k-sel {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--accent);
  }
`;
