"use client";
import { forwardRef } from "react";
import styled, { keyframes } from "styled-components";
import { bps, price, usd } from "@/lib/format";
import { PEER_OUTLIER_MIN_BPS } from "@/lib/engine/reference";
import type { FillResult } from "@/lib/engine/types";
import type { Priced } from "./inspect";
import { TIER_COLOR, TIER_LABEL, hatch } from "./theme";
import { REASON, Swatch, TokenPair, exactTime, sideLabel, unreliableWhy } from "./shared";

const reveal = keyframes`
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: none; }
`;

function peerShort(f: Priced): string {
  const r = f.reference;
  if (r.method === "same-pool-candle") return "1-min candle";
  return `${r.sampleSize.toLocaleString("en-US")} peer ${r.sampleSize === 1 ? "trade" : "trades"}${r.method === "cross-pool-peers" ? " in other pools" : ""}`;
}

function peerCount(f: Priced): string {
  const r = f.reference;
  if (r.method === "same-pool-candle") return "None: priced from the 1-minute candle close";
  const where = r.method === "cross-pool-peers" ? "in other pools" : "in this pool";
  return `${r.sampleSize.toLocaleString("en-US")} trades ${where}, ±${r.windowSeconds ?? 60}s`;
}

/**
 * The inspected fill, as labelled fields: what was traded and where, your price next to the benchmark, how the
 * benchmark was formed, and what the gap cost. An unmeasured fill has no benchmark, so it shows why, and only the
 * fields that don't need one. Linked to its mark on the chart (the same selection).
 */
export const FillDetail = forwardRef<
  HTMLElement,
  { fill: FillResult; rank?: number; onClose: () => void; onStep: (dir: 1 | -1) => void }
>(function FillDetail({ fill: f, rank, onClose, onStep }, ref) {
  const quote = f.pool.quote.symbol;
  const base = f.pool.base.symbol;
  const set = f.status === "unreliable";
  const priced = f.status === "unmeasured" ? null : f;
  const better = priced !== null && priced.costUsd < -0.005;
  return (
    <Panel ref={ref} id="fill-detail" aria-labelledby="fill-detail-title" tabIndex={-1} $set={f.status !== "measured"}>
      <header>
        <div className="top">
          <p className="label">Selected fill</p>
          <div className="tools">
            <button type="button" onClick={() => onStep(-1)} aria-label="Previous fill">
              ←
            </button>
            <button type="button" onClick={() => onStep(1)} aria-label="Next fill">
              →
            </button>
            <button type="button" onClick={onClose} aria-label="Close fill details" className="close">
              ×
            </button>
          </div>
        </div>
        <div className="trade">
          <TokenPair base={f.pool.base} quote={f.pool.quote} size={22} />
          <div className="title">
            <h3 id="fill-detail-title">
              {sideLabel(f.side, base)} <span className="muted">/ {quote}</span>
            </h3>
            <p className="pool">
              {f.pool.dexName}
              {priced && ` · ${peerShort(priced)}`}
            </p>
          </div>
        </div>
        <p className="status">
          {f.status !== "measured" ? (
            <span className="chip set">{set ? "Set aside" : "Unmeasured"}, not counted</span>
          ) : (
            <span className="chip">Measured, counted in the total</span>
          )}
          {rank !== undefined && <span className="chip hot">#{rank} costliest measured fill</span>}
          {f.status === "measured" && f.worseThanAllPeers && (
            <span className="chip peer" title={`More than ${PEER_OUTLIER_MIN_BPS} bps worse than every peer trade`}>
              Worse than every peer
            </span>
          )}
        </p>
      </header>

      <div className="bodyx">
        {priced ? (
          <div className="cost">
            <div className="k">
              {set ? "Gap to the median (not counted)" : better ? "Estimated improvement" : "Estimated cost"}
            </div>
            <div className="big num">{usd(better ? Math.abs(priced.costUsd) : priced.costUsd)}</div>
            <div className="line">
              <span className="num">{bps(Math.abs(priced.slippageBps))}</span>{" "}
              {priced.slippageBps < 0 ? "better than" : "worse than"} the benchmark on a{" "}
              <span className="num">{usd(f.notionalUsd)}</span> trade
            </div>
          </div>
        ) : (
          <div className="cost">
            <div className="big none">No benchmark</div>
            <div className="line">
              {f.status === "unmeasured" && REASON[f.reason]}, so this <span className="num">{usd(f.notionalUsd)}</span>{" "}
              trade has no slippage or cost.
            </div>
          </div>
        )}
        <dl>
          <div>
            <dt>Fill price</dt>
            <dd className="num">
              {price(f.execPrice)}{" "}
              <span className="u">
                {quote} per {base}
              </span>
            </dd>
          </div>
          {priced && (
            <div>
              <dt>Benchmark price</dt>
              <dd className="num">
                {price(priced.reference.price)}{" "}
                <span className="u">
                  {quote} per {base}
                </span>
              </dd>
            </div>
          )}
          <div>
            <dt>Pool</dt>
            <dd>
              {f.pool.name} <span className="u">{f.pool.dexName}</span>
            </dd>
          </div>
          <div>
            <dt>Time</dt>
            <dd className="num">{exactTime(f.ts)}</dd>
          </div>
          {priced && (
            <>
              <div>
                <dt>Benchmark</dt>
                <dd className="ref">
                  <Swatch
                    $bg={set ? hatch(TIER_COLOR[priced.reference.method]) : TIER_COLOR[priced.reference.method]}
                  />
                  {TIER_LABEL[priced.reference.method]}
                </dd>
              </div>
              <div>
                <dt>Peer trades</dt>
                <dd>{peerCount(priced)}</dd>
              </div>
            </>
          )}
        </dl>
      </div>
      {f.status === "unreliable" && <p className="why">{unreliableWhy(f)}. The gap mostly measures when you traded, not how well.</p>}
      <footer>
        <a href={`https://solscan.io/tx/${f.txHash}`} target="_blank" rel="noreferrer">
          View transaction on Solscan <span aria-hidden>↗</span>
        </a>
        {priced && <span className="muted">Cost = size × price gap, in USD at the quote token&apos;s price</span>}
      </footer>
    </Panel>
  );
});

const Panel = styled.section<{ $set: boolean }>`
  border-top: 1px solid var(--line-strong);
  padding-top: 16px;
  --logo-ground: var(--night);
  --pair-ring: var(--night);
  scroll-margin: 16px;
  animation: ${reveal} 360ms var(--ease-enter) both;
  &:focus {
    outline: none;
  }
  &:focus-visible {
    outline: 2px solid var(--ink);
    outline-offset: 6px;
  }
  .top,
  .trade {
    display: flex;
    gap: 10px;
  }
  .top {
    align-items: center;
    justify-content: space-between;
  }
  .label {
    margin: 0;
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-2);
  }
  .trade {
    align-items: flex-start;
    margin-top: 12px;
  }
  .trade > .tpair {
    margin-top: 1px;
  }
  .title {
    min-width: 0;
  }
  h3 {
    margin: 0;
    font-size: 19px;
    font-weight: 600;
    letter-spacing: -0.015em;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }
  .muted {
    color: var(--muted);
    font-weight: 400;
  }
  .pool {
    margin: 2px 0 0;
    font-size: 14px;
    color: var(--muted);
    font-weight: 400;
  }
  .status {
    margin: 10px 0 0;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chip {
    white-space: nowrap;
    font-size: 12px;
    line-height: 1.6;
    padding: 0 8px;
    border: 1px solid var(--line-strong);
    color: var(--ink-2);
  }
  .chip.set {
    border-style: dashed;
  }
  .chip.hot {
    border-color: var(--ink);
    color: var(--ink);
  }
  .chip.peer {
    border-color: var(--alert);
    color: var(--alert);
  }
  .tools {
    display: flex;
    gap: 4px;
  }
  .tools button {
    width: 36px;
    height: 36px;
    display: grid;
    place-items: center;
    background: transparent;
    border: 1px solid var(--line-strong);
    border-radius: 0;
    color: var(--ink-2);
    font: 16px var(--font-sans);
    cursor: pointer;
    transition:
      border-color 150ms var(--ease),
      color 150ms var(--ease);
  }
  .tools button:hover {
    border-color: var(--ink-2);
    color: var(--ink);
  }
  .tools .close {
    font-size: 20px;
  }
  .cost {
    margin-top: 16px;
  }
  .cost .k,
  dt {
    font-size: 12.5px;
    color: var(--muted);
  }
  .cost .big {
    font-family: var(--font-display);
    font-size: 48px;
    font-weight: 800;
    letter-spacing: -0.045em;
    line-height: 1;
    margin: 4px 0 6px;
    color: ${(p) => (p.$set ? "var(--ink-2)" : "var(--accent)")};
  }
  .cost .none {
    font-size: 30px;
    letter-spacing: -0.035em;
  }
  .cost .line {
    font-size: 14px;
    color: var(--ink-2);
  }
  dl {
    margin: 16px 0 0;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px 18px;
  }
  dd {
    margin: 2px 0 0;
    font-size: 14px;
    overflow-wrap: anywhere;
  }
  .u {
    display: block;
    color: var(--muted);
    font-size: 12px;
  }
  .ref {
    display: flex;
    align-items: center;
    gap: 7px;
  }
  .why {
    margin: 14px 0 0;
    font-size: 13px;
    color: var(--ink-2);
  }
  footer {
    display: grid;
    gap: 4px;
    margin-top: 16px;
    padding-top: 12px;
    border-top: 1px solid var(--line);
    font-size: 13px;
  }
  footer a {
    font-weight: 500;
    min-height: 24px;
  }
  @media (max-width: 959px) {
    .tools button {
      width: 44px;
      height: 44px;
    }
    margin-top: 20px;
    padding: 16px;
    border: 1px solid var(--line-strong);
    border-left: 3px solid ${(p) => (p.$set ? "var(--muted)" : "var(--accent)")};
    dl {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
`;
