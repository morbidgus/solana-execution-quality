"use client";
import { useState } from "react";
import styled from "styled-components";
import { bps, price, time, usd } from "@/lib/format";
import type { Bucket, MeasuredFill, PoolInfo, UnmeasuredFill, UnreliableFill } from "@/lib/engine/types";
import { PEER_OUTLIER_MIN_BPS } from "@/lib/engine/reference";
import { hatch, TIER_COLOR, TIER_LABEL } from "./theme";
import { Chip, REASON, Swatch, TokenLogo, TokenPair, referenceDetail, sideLabel, unreliableWhy } from "./shared";

const TxLink = ({ hash, ts }: { hash: string; ts: number }) => {
  // "MM-DD HH:MM:SS": the date and the clock may wrap onto two lines when the column is squeezed.
  const [d, c] = time(ts).split(" ");
  return (
    <a href={`https://solscan.io/tx/${hash}`} target="_blank" rel="noreferrer" className="num tx">
      <span>{d}</span> <span>{c}</span>
    </a>
  );
};

/** Base and quote logos, then the pool name; the DEX goes underneath unless it has its own column. */
const PoolName = ({ pool, dex = true }: { pool: PoolInfo; dex?: boolean }) => (
  <span className="tok">
    <TokenPair base={pool.base} quote={pool.quote} />
    <span>
      <span className="name" title={pool.name}>
        {pool.name}
      </span>
      {dex && <span className="sub">{pool.dexName}</span>}
    </span>
  </span>
);

/** Pool name with its DEX underneath: one column instead of two. On phones it takes two of the card's three columns. */
const PoolCell = ({ pool }: { pool: PoolInfo }) => (
  <td data-label="Pool · DEX" className="txt span2">
    <PoolName pool={pool} />
  </td>
);

/** Your price over the benchmark, right-aligned so the digits line up. */
const PriceCell = ({ mine, market, label }: { mine: number; market: number; label: string }) => (
  <td className="n num" data-label={label}>
    {price(mine)}
    <span className="sub">{price(market)}</span>
  </td>
);

/** Tier on the first line, the sample ("17 trades ±60s") on the second. */
const RefLabel = ({ r, hatched }: { r: MeasuredFill["reference"]; hatched?: boolean }) => (
  <span className="ref">
    <Swatch $bg={hatched ? hatch(TIER_COLOR[r.method]) : TIER_COLOR[r.method]} />
    <span>
      <span className={hatched ? "muted" : undefined}>{TIER_LABEL[r.method]}</span>
      <span className="sub">{referenceDetail(r)}</span>
    </span>
  </span>
);

/** The rank number as a button: selects the fill on the chart and opens its details. */
const InspectCell = ({
  n,
  on,
  onClick,
  label,
  wide,
}: {
  n: number;
  on: boolean;
  onClick: () => void;
  label: string;
  wide?: boolean;
}) => (
  <button type="button" className="inspect num" aria-pressed={on} aria-label={label} onClick={onClick}>
    {n}
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
      <circle cx="6" cy="6" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M6 0v2.5M6 9.5V12M0 6h2.5M9.5 6H12" stroke="currentColor" strokeWidth="1.4" />
    </svg>
    {wide && <span className="lbl">{on ? "On chart" : "Show on chart"}</span>}
  </button>
);

const signed = (x: number) => (x > 0.005 ? "pos" : x < -0.005 ? "neg" : "");

export function WorstFills({
  fills,
  outlierRanks,
  selectedId,
  onInspect,
}: {
  fills: MeasuredFill[];
  outlierRanks: number;
  selectedId: string | null;
  /** Show this fill on the chart, with its details. */
  onInspect: (id: string) => void;
}) {
  return (
    <Table>
      <table>
        <thead>
          <tr>
            <th className="n">
              #<span className="sub">chart</span>
            </th>
            <th>Time (UTC)</th>
            <th>
              Pool
              <span className="sub">DEX</span>
            </th>
            <th>Side</th>
            <th className="n">Size</th>
            <th className="n">
              Your price
              <span className="sub">Market</span>
            </th>
            <th className="n">Slippage</th>
            <th className="n">Cost</th>
            <th>Reference</th>
          </tr>
        </thead>
        <tbody>
          {fills.map((f, i) => (
            <tr key={f.id} className={selectedId === f.id ? "selected" : undefined}>
              <td className={`n rank${i < outlierRanks ? " hot" : ""}`} data-label="#">
                <InspectCell
                  n={i + 1}
                  on={selectedId === f.id}
                  onClick={() => onInspect(f.id)}
                  label={`Show fill #${i + 1} on the chart, with its details`}
                />
              </td>
              <td data-label="Time (UTC)" className="lead">
                <span className={`mrank num${i < outlierRanks ? " hot" : ""}`}>
                  <InspectCell
                    n={i + 1}
                    on={selectedId === f.id}
                    onClick={() => onInspect(f.id)}
                    label={`Show fill #${i + 1} on the chart, with its details`}
                    wide
                  />
                </span>
                <TxLink hash={f.txHash} ts={f.ts} />
              </td>
              <PoolCell pool={f.pool} />
              <td data-label="Side" className="txt">
                {sideLabel(f.side, f.pool.base.symbol)}
              </td>
              <td className="n num" data-label="Size">
                {usd(f.notionalUsd)}
              </td>
              <PriceCell mine={f.execPrice} market={f.reference.price} label="Your price · market" />
              <td className={`n num ${signed(f.slippageBps)}`} data-label="Slippage">
                {bps(f.slippageBps)}
              </td>
              <td className={`n num ${signed(f.costUsd)}`} data-label="Cost">
                {usd(f.costUsd)}
              </td>
              <td data-label="Reference" className="txt span2">
                <RefLabel r={f.reference} />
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

/** A bucket whose every priced fill was set aside: nothing in it counts toward the total. */
const setAsideOnly = (b: Bucket) => b.measured === 0 && b.unreliable > 0;

export function BucketTable({
  buckets,
  showFast,
  name,
  plural,
  tokens = false,
}: {
  buckets: Bucket[];
  showFast: boolean;
  name: string;
  plural: string;
  /** Buckets are tokens (key = mint address, label = symbol): show their logos. */
  tokens?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // Buckets with counted fills first (in the engine's order), then the rest; fully set-aside ones fold away.
  const counted = buckets.filter((b) => b.measured > 0);
  const other = buckets.filter((b) => b.measured === 0 && !setAsideOnly(b));
  const folded = buckets.filter(setAsideOnly);
  const rows = [...counted, ...other, ...(open ? folded : [])];
  const noun = folded.length === 1 ? name.toLowerCase() : plural;
  return (
    <>
      <Table>
        <table>
          <thead>
            <tr>
              <th>{name}</th>
              <th className="n">Fills</th>
              <th className="n">
                <abbr title="Unmeasured: no honest reference price">Unmeas.</abbr>
              </th>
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
            {rows.map((b) => (
              <tr key={b.key} className={setAsideOnly(b) ? "dim" : undefined}>
                <td className="lead wide txt" data-label={name}>
                  {tokens ? (
                    <span className="tok">
                      <TokenLogo token={{ address: b.key, symbol: b.label }} />
                      <span>{b.label}</span>
                    </span>
                  ) : (
                    b.label
                  )}
                </td>
                <td className="n num" data-label="Fills">
                  {b.fills}
                </td>
                <td className="n num" data-label="Unmeasured">
                  {b.unmeasured || "–"}
                </td>
                {showFast && (
                  <td className="n num" data-label="Set aside">
                    {b.unreliable || "–"}
                  </td>
                )}
                <td className="n num" data-label="Volume">
                  {usd(b.notionalUsd)}
                </td>
                <td className={`n num ${b.avgBps !== null ? signed(b.avgBps) : ""}`} data-label="Avg">
                  {bps(b.avgBps)}
                </td>
                <td className={`n ${b.measured === 0 ? "muted txt" : `num ${signed(b.costUsd)}`}`} data-label="Cost">
                  {b.measured > 0 ? usd(b.costUsd) : b.unreliable > 0 ? "set aside" : "not measurable"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Table>
      {folded.length > 0 && (
        <Fold type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? `Hide set-aside ${noun}` : `+ ${folded.length} set-aside ${noun}`}
          <span className="muted"> · every fill set aside, none counted</span>
        </Fold>
      )}
    </>
  );
}

export function SetAsideFills({ fills }: { fills: UnreliableFill[] }) {
  return (
    <Table>
      <table>
        <thead>
          <tr>
            <th>Time (UTC)</th>
            <th>
              Pool
              <span className="sub">DEX</span>
            </th>
            <th>Side</th>
            <th className="n">Size</th>
            <th className="n">
              Your price
              <span className="sub">Median</span>
            </th>
            <th className="n">
              Gap
              <span className="sub">not counted</span>
            </th>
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
              <PoolCell pool={f.pool} />
              <td data-label="Side" className="txt">
                {sideLabel(f.side, f.pool.base.symbol)}
              </td>
              <td className="n num" data-label="Size">
                {usd(f.notionalUsd)}
              </td>
              <PriceCell mine={f.execPrice} market={f.reference.price} label="Your price · median" />
              <td className="n num muted" data-label="Gap (not counted)">
                {bps(f.slippageBps)}
                <span className="sub">{usd(f.costUsd)}</span>
              </td>
              <td data-label="Why" className={`wide txt why${f.reason === "beats-all-peers" ? " hot" : ""}`}>
                {unreliableWhy(f)}
              </td>
              <td data-label="Reference" className="wide txt">
                <RefLabel r={f.reference} hatched />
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
              <td data-label="Pool" className="txt span2">
                <PoolName pool={f.pool} dex={false} />
              </td>
              <td data-label="DEX" className="txt">
                {f.pool.dexName}
              </td>
              <td className="n num" data-label="Size">
                {usd(f.notionalUsd)}
              </td>
              <td data-label="Why" className="txt span2">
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
    padding: 12px 8px 8px;
    white-space: nowrap;
    border-bottom: 1px solid var(--line);
  }
  th {
    vertical-align: bottom;
  }
  td {
    padding: 9px 8px;
    border-bottom: 1px solid var(--line);
    white-space: nowrap;
    vertical-align: top;
    line-height: 1.4;
  }
  /* Text cells may wrap to two lines when the table is squeezed; numbers never do. */
  td.txt,
  .tx {
    white-space: normal;
    overflow-wrap: break-word;
  }
  .tx span {
    white-space: nowrap;
  }
  td.why {
    min-width: 16ch;
    max-width: 28ch;
  }
  .sub {
    display: block;
    color: var(--muted);
    font-size: 13px;
  }
  th .sub {
    font-size: 12px;
  }
  abbr {
    text-decoration: none;
  }
  tr.dim td {
    color: var(--muted);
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
    font-variant-numeric: tabular-nums;
    font-size: 14px;
  }
  .neg {
    color: var(--ink-2);
  }
  .muted {
    color: var(--muted);
  }
  .rank {
    color: var(--muted);
    width: 2ch;
    padding-top: 5px;
    padding-bottom: 5px;
  }
  .inspect {
    border-radius: 0 !important;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 32px;
    min-width: 44px;
    justify-content: flex-end;
    padding: 0 6px;
    margin: 0 -6px 0 0;
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--r-sm);
    color: inherit;
    font: inherit;
    font-weight: inherit;
    cursor: pointer;
    transition:
      border-color 150ms var(--ease),
      background-color 150ms var(--ease);
  }
  .inspect svg {
    opacity: 0.6;
  }
  @media (hover: hover) and (pointer: fine) {
    .inspect:hover,
    tbody tr:hover .inspect {
      border-color: var(--line-strong);
    }
    .inspect:hover svg {
      opacity: 1;
    }
  }
  .inspect[aria-pressed="true"] {
    border-color: var(--ink-2);
    background: var(--raised);
  }
  .inspect[aria-pressed="true"] svg {
    opacity: 1;
  }
  tr.selected td {
    background: color-mix(in srgb, var(--ink) 6%, transparent);
  }
  tr.selected td:first-child {
    box-shadow: inset 3px 0 0 var(--accent);
  }
  .hot {
    color: var(--ink);
    font-weight: 700;
  }
  .mrank {
    display: none;
  }
  .lbl {
    font-size: 13px;
  }
  .ref {
    display: inline-flex;
    align-items: baseline;
    gap: 7px;
    margin-right: 8px;
  }
  /* Logo(s) beside a name that may wrap: the logos stay on the first line. */
  .tok {
    display: flex;
    align-items: flex-start;
    gap: 7px;
  }
  .tok > .tlogo,
  .tok > .tpair {
    margin-top: 1px;
  }
  tbody tr:hover .tpair {
    --pair-ring: color-mix(in srgb, var(--ink) 3.5%, var(--bg));
  }
  .ref > i {
    align-self: flex-start;
    margin-top: 5px;
  }
  .ref span {
    white-space: nowrap;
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
    .mrank .inspect {
      margin: 0 0 6px;
      min-height: 36px;
      padding: 0 10px;
      border-color: var(--line-strong);
      font-size: 14px;
    }
    .mrank .lbl {
      font-family: var(--font-sans);
      font-weight: 500;
      color: var(--ink-2);
    }
    .mrank + .tx {
      display: block;
    }
    tr.selected td:first-child {
      box-shadow: none;
    }
    tr.selected {
      box-shadow: inset 3px 0 0 var(--accent);
      padding-left: 10px;
    }
    tr.selected td {
      background: none;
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
    /* Card columns are narrow: the pair stays on one line (long symbols end in an ellipsis), and the DEX line
       lines up with the text, not the logos. */
    .tok {
      gap: 6px;
    }
    .tok > span {
      min-width: 0;
    }
    .tok .name {
      display: block;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    /* A long unmeasured reason wraps on phones instead of pushing the page sideways. */
    .ref .muted {
      white-space: normal;
    }
    td.why {
      max-width: none;
    }
    th .sub {
      display: none;
    }
  }
`;

const Fold = styled.button`
  display: block;
  margin-top: 10px;
  padding: 4px 0;
  background: none;
  border: 0;
  font: inherit;
  font-size: 14px;
  color: var(--ink);
  cursor: pointer;
  text-align: left;
  .muted {
    color: var(--muted);
  }
  &:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  &:focus-visible {
    outline: 2px solid var(--ink);
    outline-offset: 2px;
  }
`;
