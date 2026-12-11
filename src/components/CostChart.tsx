"use client";
import { useState } from "react";
import styled from "styled-components";
import { bps, usd } from "@/lib/format";
import type { TimeBucket } from "@/lib/engine/types";

const W = 760;
const H = 240;
const M = { top: 16, right: 12, bottom: 28, left: 64 };
const COST = "#eb6263";
const IMPROVE = "#338ced";

/** Bar with its data end rounded (4px) and the baseline end square. */
function barPath(x: number, w: number, y0: number, y1: number): string {
  const h = Math.abs(y1 - y0);
  const r = Math.min(4, w / 2, h);
  if (y1 < y0) {
    // grows up
    return `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + r} V${y0} Z`;
  }
  return `M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 - r} V${y0} Z`;
}

function niceStep(range: number, ticks: number): number {
  const raw = range / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n >= 5 ? 10 : n >= 2 ? 5 : n >= 1 ? 2 : 1) * mag;
}

export function CostChart({ buckets, granularity }: { buckets: TimeBucket[]; granularity: "hour" | "day" }) {
  const [hover, setHover] = useState<number | null>(null);
  if (buckets.length === 0) return null;

  const max = Math.max(0, ...buckets.map((b) => b.costUsd));
  const min = Math.min(0, ...buckets.map((b) => b.costUsd));
  const span = max - min || 1;
  const step = niceStep(span, 4);
  const top = Math.ceil(max / step) * step || step;
  const bottom = Math.floor(min / step) * step;
  const ih = H - M.top - M.bottom;
  const iw = W - M.left - M.right;
  const y = (v: number) => M.top + ((top - v) / (top - bottom)) * ih;
  const slot = iw / buckets.length;
  const bw = Math.max(1, Math.min(28, slot - 2)); // 2px gap between adjacent bars
  const ticks: number[] = [];
  for (let v = bottom; v <= top + step / 2; v += step) ticks.push(Number(v.toPrecision(12)));
  const labelEvery = Math.ceil(buckets.length / 7);
  const h = hover === null ? null : buckets[hover]!;

  return (
    <Wrap>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Slippage cost per ${granularity}, in USD`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#474747" : "#303030"} strokeWidth={1} />
            <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="tick">
              {usd(t)}
            </text>
          </g>
        ))}
        {buckets.map((b, i) => {
          const x = M.left + i * slot + (slot - bw) / 2;
          const active = hover === i;
          return (
            <g key={b.key}>
              {b.costUsd !== 0 && (
                <path
                  d={barPath(x, bw, y(0), y(b.costUsd))}
                  fill={b.costUsd > 0 ? COST : IMPROVE}
                  opacity={hover === null || active ? 1 : 0.45}
                />
              )}
              {b.unmeasured > 0 && b.measured === 0 && (
                // something happened here but none of it could be measured: a hollow marker, not a zero bar
                <circle cx={x + bw / 2} cy={y(0)} r={4} fill="#191919" stroke="#9c9c9c" strokeWidth={1.5} />
              )}
              {i % labelEvery === 0 && (
                <text x={x + bw / 2} y={H - 8} textAnchor="middle" className="tick">
                  {b.label}
                </text>
              )}
              <rect
                x={M.left + i * slot}
                y={M.top}
                width={slot}
                height={ih}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              />
            </g>
          );
        })}
      </svg>
      {h && (
        <Tip style={{ left: `${((M.left + (hover! + 0.5) * slot) / W) * 100}%` }}>
          <strong>{h.label} UTC</strong>
          <div>
            Cost <b>{usd(h.costUsd)}</b> {h.avgBps !== null && <span>({bps(h.avgBps)})</span>}
          </div>
          <div>
            {h.measured} measured · {h.unmeasured} unmeasured
          </div>
          <div>Running total {usd(h.cumulativeCostUsd)}</div>
        </Tip>
      )}
      <Legend>
        <span>
          <i style={{ background: COST }} /> Cost (filled worse than market)
        </span>
        <span>
          <i style={{ background: IMPROVE }} /> Price improvement
        </span>
        <span>
          <i className="hollow" /> Trades, none measurable
        </span>
      </Legend>
    </Wrap>
  );
}

const Wrap = styled.div`
  position: relative;
  svg {
    width: 100%;
    height: auto;
    display: block;
  }
  .tick {
    font-size: 11px;
    fill: #9c9c9c;
    font-variant-numeric: tabular-nums;
  }
`;

const Tip = styled.div`
  position: absolute;
  top: 0;
  transform: translateX(-50%);
  pointer-events: none;
  background: #0b0b0b;
  border: 1px solid #474747;
  border-radius: 6px;
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.5;
  white-space: nowrap;
  color: #efefef;
  font-variant-numeric: tabular-nums;
  span {
    color: #9c9c9c;
  }
`;

const Legend = styled.div`
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
  font-size: 12px;
  color: #9c9c9c;
  margin-top: 6px;
  span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  i {
    width: 10px;
    height: 10px;
    border-radius: 2px;
    display: inline-block;
  }
  i.hollow {
    border-radius: 50%;
    border: 1.5px solid #9c9c9c;
  }
`;
