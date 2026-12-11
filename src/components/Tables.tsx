"use client";
import styled from "styled-components";
import { bps, price, time, usd } from "@/lib/format";
import type { Bucket, MeasuredFill, UnmeasuredFill, UnreliableFill } from "@/lib/engine/types";
import { PEER_OUTLIER_MIN_BPS } from "@/lib/engine/reference";
import { HATCH, TIER_COLOR, TIER_LABEL } from "./theme";
import { Chip, REASON, Swatch, referenceDetail, sideLabel, unreliableWhy } from "./shared";

const TxLink = ({ hash, ts }: { hash: string; ts: number }) => (
  <a href={`https://solscan.io/tx/${hash}`} target="_blank" rel="noreferrer" className="num">
    {time(ts)}
  </a>
);

const signed = (x: number) => (x > 0.005 ? "pos" : x < -0.005 ? "neg" : "");

export function WorstFills({ fills, outlierRanks }: { fills: MeasuredFill[]; outlierRanks: number }) {
  return (
    <Table>
      <table>
        <thead>
          <tr>
            <th className="n">#</th>
            <th>Time (UTC)</th>
            <th>Pool</th>
            <th>DEX</th>
            <th>Side</th>
            <th className="n">Size</th>
            <th className="n">Your price</th>
            <th className="n">Market</th>
            <th className="n">Slippage</th>
            <th className="n">Cost</th>
            <th>Reference</th>
          </tr>
        </thead>
        <tbody>
          {fills.map((f, i) => (
            <tr key={f.id}>
              <td className={`n rank${i < outlierRanks ? " hot" : ""}`} data-label="#">
                {i + 1}
              </td>
              <td data-label="Time (UTC)" className="lead">
                <span className={`mrank num${i < outlierRanks ? " hot" : ""}`}>#{i + 1} </span>
                <TxLink hash={f.txHash} ts={f.ts} />
              </td>
              <td data-label="Pool">{f.pool.name}</td>
              <td data-label="DEX">{f.pool.dexName}</td>
              <td data-label="Side">{sideLabel(f.side, f.pool.base.symbol)}</td>
              <td className="n num" data-label="Size">{usd(f.notionalUsd)}</td>
              <td className="n num" data-label="Your price">{price(f.execPrice)}</td>
              <td className="n num" data-label="Market">{price(f.reference.price)}</td>
              <td className={`n num ${signed(f.slippageBps)}`} data-label="Slippage">{bps(f.slippageBps)}</td>
              <td className={`n num ${signed(f.costUsd)}`} data-label="Cost">{usd(f.costUsd)}</td>
              <td data-label="Reference" className="wide">
                <span className="ref">
                  <Swatch $bg={TIER_COLOR[f.reference.method]} />
                  {TIER_LABEL[f.reference.method]} <span className="muted">{referenceDetail(f.reference)}</span>
                </span>
                {f.worseThanAllPeers && (
                  <Chip
                    $alert
                    title={`Your price was more than ${PEER_OUTLIER_MIN_BPS} bps worse than every one of the ${f.reference.sampleSize} other trades in the window. Still counted in full.`}
                  >
                    worse than all peers
                  </Chip>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Table>
  );
}

export function BucketTable({ buckets, showFast, name }: { buckets: Bucket[]; showFast: boolean; name: string }) {
  return (
    <Table>
      <table>
        <thead>
          <tr>
            <th>{name}</th>
            <th className="n">Fills</th>
            <th className="n">Unmeasured</th>
            {showFast && (
              <th className="n" title="Set-aside fills (fast market or beat every peer): measured, not counted">
                Set aside
              </th>
            )}
            <th className="n">Volume</th>
            <th className="n">Avg</th>
            <th className="n">Cost</th>
          </tr>
        </thead>
        <tbody>
          {buckets.map((b) => (
            <tr key={b.key}>
              <td className="lead wide" data-label={name}>{b.label}</td>
              <td className="n num" data-label="Fills">{b.fills}</td>
              <td className="n num" data-label="Unmeasured">{b.unmeasured || "–"}</td>
              {showFast && <td className="n num" data-label="Set aside">{b.unreliable || "–"}</td>}
              <td className="n num" data-label="Volume">{usd(b.notionalUsd)}</td>
              <td className={`n num ${b.avgBps !== null ? signed(b.avgBps) : ""}`} data-label="Avg">{bps(b.avgBps)}</td>
              <td className={`n num ${b.measured === 0 ? "muted" : signed(b.costUsd)}`} data-label="Cost">
                {b.measured > 0 ? usd(b.costUsd) : b.unreliable > 0 ? "set aside only" : "not measurable"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Table>
  );
}

export function SetAsideFills({ fills }: { fills: UnreliableFill[] }) {
  return (
    <Table>
      <table>
        <thead>
          <tr>
            <th>Time (UTC)</th>
            <th>Pool</th>
            <th>DEX</th>
            <th>Side</th>
            <th className="n">Size</th>
            <th className="n">Your price</th>
            <th className="n">Median</th>
            <th className="n">Gap (not counted)</th>
            <th>Why</th>
            <th>Reference</th>
          </tr>
        </thead>
        <tbody>
          {fills.map((f) => (
            <tr key={f.id} className={f.reason === "beats-all-peers" ? "outlier" : undefined}>
              <td data-label="Time (UTC)" className="lead">
                <TxLink hash={f.txHash} ts={f.ts} />
              </td>
              <td data-label="Pool">{f.pool.name}</td>
              <td data-label="DEX">{f.pool.dexName}</td>
              <td data-label="Side">{sideLabel(f.side, f.pool.base.symbol)}</td>
              <td className="n num" data-label="Size">{usd(f.notionalUsd)}</td>
              <td className="n num" data-label="Your price">{price(f.execPrice)}</td>
              <td className="n num" data-label="Median">{price(f.reference.price)}</td>
              <td className="n num muted span2" data-label="Gap (not counted)">
                {bps(f.slippageBps)} · {usd(f.costUsd)}
              </td>
              <td data-label="Why" className={`wide${f.reason === "beats-all-peers" ? " hot" : ""}`}>{unreliableWhy(f)}</td>
              <td data-label="Reference" className="wide">
                <span className="ref">
                  <Swatch $bg={HATCH} />
                  <span className="muted">
                    {TIER_LABEL[f.reference.method]}, {referenceDetail(f.reference)}
                  </span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Table>
  );
}

export function UnmeasuredFills({ fills }: { fills: UnmeasuredFill[] }) {
  return (
    <Table>
      <table>
        <thead>
          <tr>
            <th>Time (UTC)</th>
            <th>Pool</th>
            <th>DEX</th>
            <th className="n">Size</th>
            <th>Why</th>
          </tr>
        </thead>
        <tbody>
          {fills.map((f) => (
            <tr key={f.id}>
              <td data-label="Time (UTC)" className="lead">
                <TxLink hash={f.txHash} ts={f.ts} />
              </td>
              <td data-label="Pool">{f.pool.name}</td>
              <td data-label="DEX">{f.pool.dexName}</td>
              <td className="n num" data-label="Size">{usd(f.notionalUsd)}</td>
              <td data-label="Why" className="wide">
                <span className="ref">
                  <Swatch $bg={TIER_COLOR.unmeasured} />
                  <span className="muted">{REASON[f.reason]}</span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Table>
  );
}

/**
 * Dense ledger tables on wide screens; under 720px each row becomes a two-column card of label/value pairs,
 * so nothing is dropped and nothing scrolls sideways.
 */
const Table = styled.div`
  overflow-x: auto;
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 14px;
  }
  th {
    text-align: left;
    font-weight: 500;
    font-size: 13px;
    color: var(--muted);
    padding: 12px 10px 8px;
    white-space: nowrap;
    border-bottom: 1px solid var(--line);
  }
  td {
    padding: 9px 10px;
    border-bottom: 1px solid var(--line);
    white-space: nowrap;
    vertical-align: baseline;
  }
  th:first-child,
  td:first-child {
    padding-left: 0;
  }
  th:last-child,
  td:last-child {
    padding-right: 0;
  }
  tbody tr {
    transition: background-color 150ms var(--ease);
  }
  @media (hover: hover) and (pointer: fine) {
    tbody tr:hover {
      background: color-mix(in srgb, var(--ink) 3.5%, transparent);
    }
  }
  .n {
    text-align: right;
  }
  .num {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 13.5px;
  }
  .neg {
    color: var(--ink-2);
  }
  .muted {
    color: var(--muted);
  }
  .rank {
    color: var(--muted);
    font-family: var(--font-mono);
    width: 2ch;
  }
  .hot {
    color: var(--alert);
    font-weight: 600;
  }
  .mrank {
    display: none;
  }
  .ref {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    margin-right: 8px;
  }

  @media (max-width: 719px) {
    overflow: visible;
    thead {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
    table,
    tbody {
      display: block;
    }
    tr {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 6px 12px;
      padding: 12px 0;
      border-bottom: 1px solid var(--line);
    }
    tbody tr:hover {
      background: none;
    }
    td {
      display: block;
      border: 0;
      padding: 0;
      white-space: normal;
      text-align: left;
      min-width: 0;
    }
    td::before {
      content: attr(data-label);
      display: block;
      font-family: var(--font-sans);
      font-size: 13px;
      color: var(--muted);
      font-weight: 400;
    }
    td.n {
      text-align: left;
    }
    td.num {
      font-size: 13px;
      overflow-wrap: anywhere;
    }
    td.lead {
      grid-column: 1 / -1;
      font-size: 15px;
      font-weight: 500;
    }
    td.lead::before {
      display: none;
    }
    td.rank {
      display: none;
    }
    .mrank {
      display: inline;
      margin-right: 6px;
    }
    td.wide {
      grid-column: 1 / -1;
    }
    td.span2 {
      grid-column: span 2;
    }
    .ref {
      display: flex;
      margin-right: 0;
      margin-bottom: 6px;
    }
  }
`;
