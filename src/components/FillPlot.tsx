"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import styled from "styled-components";
import { bps, usd } from "@/lib/format";
import type { FillResult, MeasuredFill, ReferenceMethod, Report, UnmeasuredFill, UnreliableFill } from "@/lib/engine/types";
import { HATCH, TIER_COLOR, TIER_LABEL } from "./theme";
import { Attribution, REASON, Swatch, TokenLogo, TokenPair, dayLabel, referenceDetail, sideLabel, stamp, unreliableWhy } from "./shared";

type Priced = MeasuredFill | UnreliableFill;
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
const M = { top: 12, right: 14, bottom: 58, left: 62 };
/** Width of a rank label: a 16px token logo, a gap and one digit. */
const LABEL_W = 28;
/** Consecutive fills further apart than this get an axis break mark between their slots. */
export const GAP_BREAK_SECONDS = 3600;

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const hhmm = (ts: number) => new Date(ts * 1000).toISOString().slice(11, 16);

/**
 * One mark per fill: x = time (UTC), y = slippage vs. the market in bps (cost above zero, improvement below),
 * area = trade size, colour = how the market price was found, hatched = set aside (not counted).
 * The costliest fills and peer outliers are the only marks in the alert colour.
 */
export function FillPlot({ report, worstRank }: { report: Report; worstRank: Map<string, number> }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<Hover | null>(null);
  const uid = useId().replace(/:/g, "");
  const H = width < 600 ? 300 : 360;

  const priced = useMemo(() => report.fills.filter((f): f is Priced => f.status !== "unmeasured"), [report]);
  const unmeasured = useMemo(() => report.fills.filter((f): f is UnmeasuredFill => f.status === "unmeasured"), [report]);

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


  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    if (!geo) return;
    const box = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - box.left;
    const py = e.clientY - box.top;
    if (py > geo.y1px + 30) {
      let best: UnmeasuredFill | null = null;
      let bd = 10;
      for (const f of unmeasured) {
        const d = Math.abs(geo.x(f) - px);
        if (d < bd) {
          bd = d;
          best = f;
        }
      }
      setHover(best ? { kind: "rug", f: best, x: geo.x(best) } : null);
      return;
    }
    let best: Mark | null = null;
    let bd = Infinity;
    for (const m of geo.marks) {
      const d = Math.hypot(m.x - px, m.y - py);
      if (d < Math.max(m.r + 6, 14) && d < bd) {
        bd = d;
        best = m;
      }
    }
    setHover(best ? { kind: "mark", m: best } : null);
  }

  const tiers: ReferenceMethod[] = ["same-pool-peers", "same-pool-candle", "cross-pool-peers"];
  const t = report.totals;

  return (
    <Figure>
      <Plot ref={ref}>
        {geo && (
          <svg
            width={width}
            height={H}
            viewBox={`0 0 ${width} ${H}`}
            role="img"
            aria-label={`Every fill plotted by time and slippage versus the market: ${t.measured} measured, ${t.unreliable.fills} set aside, ${t.unmeasured} unmeasured. The tables below list the same fills.`}
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setHover(null)}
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
                  <rect width={4} height={4} fill={TIER_COLOR[k]} fillOpacity={0.12} />
                  <line x1={0} y1={0} x2={0} y2={4} stroke={TIER_COLOR[k]} strokeWidth={1.6} />
                </pattern>
              ))}
            </defs>

            {/* cost / improvement fields */}
            <rect x={M.left} y={geo.y0px} width={width - M.left - M.right} height={geo.y(0) - geo.y0px} className="field" />
            {geo.yTicks.map((v) => (
              <g key={v}>
                <line
                  x1={M.left}
                  x2={width - M.right}
                  y1={geo.y(v)}
                  y2={geo.y(v)}
                  className={v === 0 ? "zero" : "grid"}
                />
                <text x={M.left - 8} y={geo.y(v)} dy="0.34em" textAnchor="end" className="tick">
                  {v === 0 ? "0" : `${v > 0 ? "+" : "−"}${Math.abs(v) >= 1000 ? `${Math.abs(v) / 1000}k` : Math.abs(v)}`}
                </text>
              </g>
            ))}
            {/* side labels in the gutter, so they never sit on marks */}
            <text
              transform={`translate(13 ${(geo.y0px + geo.y(0)) / 2}) rotate(-90)`}
              textAnchor="middle"
              className="region"
            >
              Paid more →
            </text>
            <text
              transform={`translate(13 ${(geo.y(0) + geo.y1px) / 2}) rotate(-90)`}
              textAnchor="middle"
              className="region"
            >
              ← Paid less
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
                <line x1={tk.x} x2={tk.x} y1={geo.y1px} y2={geo.y1px + 4} className="zero" />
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

            {geo.marks.map((m) => {
              const tier = m.f.reference.method;
              const set = m.f.status === "unreliable";
              const on = hover?.kind === "mark" && hover.m.f.id === m.f.id;
              return (
                <g key={m.f.id}>
                  <circle
                    cx={m.x}
                    cy={m.y}
                    r={m.r}
                    fill={set ? `url(#${uid}-h-${tier})` : TIER_COLOR[tier]}
                    fillOpacity={set ? 1 : 0.42}
                    stroke={on ? "var(--ink)" : TIER_COLOR[tier]}
                    strokeWidth={on ? 2 : 1.25}
                    strokeDasharray={set ? "2 2" : undefined}
                  />
                  {m.outlier && <circle cx={m.x} cy={m.y} r={m.r + 3} className="ring" />}
                </g>
              );
            })}
            {geo.labels.map((l) => (
              <g key={l.m.f.id} className="label">
                <foreignObject x={l.lx - LABEL_W / 2 - 2} y={l.ly - 10} width={20} height={20}>
                  <TokenLogo token={l.m.f.pool.base} size={16} />
                </foreignObject>
                <text x={l.lx + LABEL_W / 2 - 4} y={l.ly} dy="0.34em" textAnchor="middle" className="rank">
                  {l.m.rank}
                </text>
              </g>
            ))}
          </svg>
        )}
        {geo && hover && <Tip hover={hover} width={width} H={H} />}
      </Plot>

      <Legend>
        <div className="caption">
          <span>
            Slippage in bps (log scale) · fills evenly spaced in time order, UTC
            {geo ? `, ${stamp(geo.t0)} to ${stamp(geo.t1)}` : ""} ·{" "}
            <i className="k-brk" aria-hidden /> a gap of more than 1 h between fills
          </span>
          <Attribution />
        </div>
        <div className="mixhead">How each fill was priced, share of volume</div>
        <div className="bar" role="img" aria-label="Reference mix by volume">
          {(["same-pool-peers", "same-pool-candle", "cross-pool-peers", "unreliable", "unmeasured"] as const).map((k) =>
            t.referenceMix[k].notionalUsd > 0 ? (
              <span
                key={k}
                style={{ flexGrow: t.referenceMix[k].notionalUsd, background: k === "unreliable" ? HATCH : TIER_COLOR[k] }}
              />
            ) : null,
          )}
        </div>
        <ul className="keys">
          {(["same-pool-peers", "same-pool-candle", "cross-pool-peers", "unreliable", "unmeasured"] as const).map((k) =>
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
            <span>Outlier: a costliest fill (numbered as in the table) or a peer outlier</span>
          </li>
          <li>
            <i className="k-rug" aria-hidden />
            <span>Unmeasured fill, row “n/a”</span>
          </li>
          <li>
            <i className="k-size" aria-hidden />
            <span>Mark area is trade size</span>
          </li>
        </ul>
      </Legend>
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
      {f.status === "measured" && f.worseThanAllPeers && <div className="flag">Worse than every peer, counted in full</div>}
      {rank !== undefined && <div className="flag">Costliest fill #{rank}</div>}
    </TipBox>
  );
}

const Figure = styled.div`
  min-width: 0;
`;

const Plot = styled.div`
  position: relative;
  min-height: 300px;
  svg {
    display: block;
    touch-action: pan-y;
    font-family: var(--font-mono);
  }
  .field {
    fill: color-mix(in srgb, var(--ink) 2.5%, transparent);
  }
  .grid {
    stroke: var(--line);
    stroke-width: 1;
  }
  .zero,
  .axis {
    stroke: var(--muted);
    stroke-width: 1;
  }
  .brk rect {
    fill: var(--bg);
  }
  .brk line {
    stroke: var(--ink-2);
    stroke-width: 1.5;
  }
  .tick {
    font-size: 13px;
    fill: var(--muted);
  }
  .region {
    font-family: var(--font-sans);
    font-size: 13px;
    fill: var(--muted);
    paint-order: stroke;
    stroke: var(--bg);
    stroke-width: 4px;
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
    stroke: var(--alert);
    stroke-width: 2;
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
    box-shadow: 0 0 0 1.5px var(--bg);
  }
  .rank {
    font-size: 13px;
    font-weight: 600;
    fill: var(--alert);
    paint-order: stroke;
    stroke: var(--bg);
    stroke-width: 4px;
    pointer-events: none;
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
  border-radius: var(--r-sm);
  padding: 8px 10px;
  font-size: 13px;
  line-height: 1.5;
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.4);
  .t {
    color: var(--muted);
  }
  .fig b {
    font-size: 15px;
  }
  .flag {
    color: var(--alert);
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

const Legend = styled.div`
  margin-top: 14px;
  font-size: 13px;
  color: var(--ink-2);
  .caption {
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 4px 16px;
    color: var(--muted);
    padding-bottom: 14px;
    border-bottom: 1px solid var(--line);
  }
  .k-brk {
    display: inline-block;
    width: 11px;
    height: 10px;
    vertical-align: -1px;
    background:
      linear-gradient(117deg, transparent 0 34%, var(--ink-2) 34% 46%, transparent 46% 56%, var(--ink-2) 56% 68%, transparent 68%),
      linear-gradient(var(--muted), var(--muted)) 0 50% / 100% 1px no-repeat;
  }
  .mixhead {
    margin: 14px 0 8px;
    color: var(--muted);
  }
  .bar {
    display: flex;
    gap: 2px;
    height: 8px;
    border-radius: 4px;
    overflow: hidden;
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
  .marks {
    margin-top: 12px;
    color: var(--muted);
  }
  .k-ring {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    border: 2px solid var(--alert);
  }
  .k-rug {
    width: 2px;
    height: 12px;
    background: ${TIER_COLOR.unmeasured};
    margin: 0 5px;
  }
  .k-size {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 1px solid var(--muted);
    background: radial-gradient(circle at 50% 50%, var(--muted) 0 3px, transparent 3.5px);
  }
`;
