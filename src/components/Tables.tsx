"use client";
import { Fragment, useLayoutEffect, useRef, useState } from "react";
import styled, { keyframes } from "styled-components";
import { bps, price, time, usd } from "@/lib/format";
import type { Bucket, MeasuredFill, PoolInfo, Reference, UnmeasuredFill, UnreliableFill } from "@/lib/engine/types";
import { PEER_OUTLIER_MIN_BPS } from "@/lib/engine/reference";
import { hatch, TIER_COLOR, TIER_LABEL } from "./theme";
import { Chip, REASON, Swatch, TokenLogo, TokenPair, referenceDetail, sideLabel, stamp, unreliableWhy } from "./shared";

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

const signed = (x: number) => (x > 0.005 ? "pos" : x < -0.005 ? "neg" : "");

const reveal = keyframes`
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: none; }
`;

/** "Dec 10 23:48:45", UTC. */
const clock = (ts: number) => `${stamp(ts)}:${String(new Date(ts * 1000).getUTCSeconds()).padStart(2, "0")}`;

/** How many trades formed the benchmark, and over what window. */
function benchmarkSample(r: Reference, quote: string): string {
  if (r.method === "same-pool-candle") return "1-minute candle close";
  const n = `${r.sampleSize.toLocaleString("en-US")} peer ${r.sampleSize === 1 ? "trade" : "trades"}`;
  const where = r.method === "cross-pool-peers" ? " in other pools" : "";
  const conv =
    r.method === "cross-pool-peers" && r.quoteSampleSize
      ? `; ${quote} priced from ${r.quoteSampleSize.toLocaleString("en-US")} trades`
      : "";
  return `${n}${where} within ±${r.windowSeconds ?? 60}s${conv}`;
}

const Crosshair = () => (
  <svg width="14" height="14" viewBox="0 0 12 12" aria-hidden>
    <circle cx="6" cy="6" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
    <path d="M6 0v2.5M6 9.5V12M0 6h2.5M9.5 6H12" stroke="currentColor" strokeWidth="1.3" />
  </svg>
);

/**
 * The costliest measured fills, ranked. Each row is a disclosure: opening it selects the fill (the chart's selection
 * too) and shows its benchmark in a row directly beneath, without moving the page. The crosshair is the explicit jump
 * to the chart.
 */
export function WorstFills({
  fills,
  selectedId,
  onSelect,
  onInspect,
}: {
  fills: MeasuredFill[];
  selectedId: string | null;
  /** Select (or clear) the fill in place: the chart follows, the page does not scroll. */
  onSelect: (id: string | null) => void;
  /** Select the fill and bring it on screen in the chart. */
  onInspect: (id: string) => void;
}) {
  const body = useRef<HTMLTableSectionElement>(null);
  // The row the reader acted on, and where it was on screen: after the commit it is put back there, so rows (or the
  // chart's details panel) opening or closing above it don't carry it away.
  const anchor = useRef<{ id: string; top: number } | null>(null);
  const maxCost = Math.max(0, ...fills.map((f) => f.costUsd));

  const rowOf = (id: string) =>
    Array.from(body.current?.querySelectorAll<HTMLTableRowElement>("tr[data-fill]") ?? []).find(
      (r) => r.dataset.fill === id,
    );

  const toggle = (id: string) => {
    const row = rowOf(id);
    anchor.current = row ? { id, top: row.getBoundingClientRect().top } : null;
    onSelect(selectedId === id ? null : id);
  };

  useLayoutEffect(() => {
    const a = anchor.current;
    anchor.current = null;
    if (!a) return;
    const row = rowOf(a.id);
    if (!row) return;
    const dy = row.getBoundingClientRect().top - a.top;
    if (Math.abs(dy) >= 1) window.scrollBy({ top: dy, behavior: "instant" });
  }, [selectedId]);

  return (
    <Worst>
      <table>
        <thead>
          <tr>
            <th className="rank">Rank</th>
            <th className="trade">Trade</th>
            <th className="time sm-hide">Time (UTC)</th>
            <th className="n sm-hide">Size</th>
            <th className="n sm-hide">Slippage</th>
            <th className="n cost" aria-sort="descending">
              Estimated cost <span aria-hidden>↓</span>
            </th>
          </tr>
        </thead>
        <tbody ref={body}>
          {fills.map((f, i) => {
            const rank = i + 1;
            const on = selectedId === f.id;
            const detailId = `worst-detail-${rank}`;
            const base = f.pool.base.symbol;
            const quote = f.pool.quote.symbol;
            const side = f.side === "buy" ? "Buy" : "Sell";
            const share = maxCost > 0 ? Math.max(0, f.costUsd) / maxCost : 0;
            const showOnChart = (
              <button
                type="button"
                className="chart"
                onClick={() => onInspect(f.id)}
                aria-label={`Show fill #${rank} on the chart`}
                title="Show on chart"
              >
                <Crosshair />
                <span className="lbl">Show on chart</span>
              </button>
            );
            return (
              <Fragment key={f.id}>
                <tr
                  data-fill={f.id}
                  className={on ? "row on" : "row"}
                  onClick={(e) => {
                    // The whole row opens the details for a pointer; its buttons and links keep their own actions.
                    if (!(e.target as Element).closest("button, a")) toggle(f.id);
                  }}
                >
                  <td className="rank">
                    <span className="rk num">#{rank}</span>
                    <span className="lg-only">{showOnChart}</span>
                  </td>
                  <td className="trade">
                    <button
                      type="button"
                      className="disclose"
                      aria-expanded={on}
                      aria-controls={on ? detailId : undefined}
                      aria-label={`Fill #${rank}: ${side} ${f.pool.name} on ${f.pool.dexName}, ${usd(f.costUsd)} estimated cost. Benchmark details`}
                      onClick={() => toggle(f.id)}
                    >
                      <TokenPair base={f.pool.base} quote={f.pool.quote} size={24} />
                      <span className="what">
                        <span className="name" title={f.pool.name}>
                          {f.pool.name}
                        </span>
                        <span className="sub">
                          {side} · {f.pool.dexName}
                        </span>
                      </span>
                      <svg className="chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden>
                        <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
                      </svg>
                    </button>
                  </td>
                  <td className="time num sm-hide">{clock(f.ts)}</td>
                  <td className="n num sm-hide">{usd(f.notionalUsd)}</td>
                  <td className={`n num sm-hide ${signed(f.slippageBps)}`}>{bps(f.slippageBps)}</td>
                  <td className="n cost">
                    <span className="amt num">{usd(f.costUsd)}</span>
                    <span className="bar" aria-hidden>
                      <i style={{ width: `${(share * 100).toFixed(2)}%` }} />
                    </span>
                  </td>
                </tr>
                {on && (
                  <tr className="detail" id={detailId}>
                    <td colSpan={6}>
                      <div className="dwrap">
                      <dl>
                        <div className="sm-only">
                          <dt>Time (UTC)</dt>
                          <dd className="num">{clock(f.ts)}</dd>
                        </div>
                        <div className="sm-only">
                          <dt>Size</dt>
                          <dd className="num">{usd(f.notionalUsd)}</dd>
                        </div>
                        <div className="sm-only">
                          <dt>Slippage</dt>
                          <dd className="num">{bps(f.slippageBps)}</dd>
                        </div>
                        <div className="wide">
                          <dt>Fill price</dt>
                          <dd>
                            <span className="num">{price(f.execPrice)}</span>{" "}
                            <span className="u">
                              {quote} per {base}
                            </span>
                          </dd>
                        </div>
                        <div className="wide">
                          <dt>Benchmark price</dt>
                          <dd>
                            <span className="num">{price(f.reference.price)}</span>{" "}
                            <span className="u">
                              {quote} per {base}
                            </span>
                          </dd>
                        </div>
                        <div className="wide src">
                          <dt>Source</dt>
                          <dd>
                            <Swatch $bg={TIER_COLOR[f.reference.method]} /> {TIER_LABEL[f.reference.method]}
                            <span className="sep u" aria-hidden>
                              ·
                            </span>
                            <span className="u">{benchmarkSample(f.reference, quote)}</span>
                            {f.worseThanAllPeers && (
                              <Chip
                                $alert
                                title={`Your price was more than ${PEER_OUTLIER_MIN_BPS} bps worse than every one of the ${f.reference.sampleSize} other trades in the window. Still counted in full.`}
                              >
                                worse than all peers
                              </Chip>
                            )}
                          </dd>
                        </div>
                      </dl>
                      <p className="acts">
                        <span className="sm-only">{showOnChart}</span>
                        <a href={`https://solscan.io/tx/${f.txHash}`} target="_blank" rel="noreferrer">
                          View on Solscan <span aria-hidden>↗</span>
                          <span className="sr-only"> (opens in a new tab)</span>
                        </a>
                      </p>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </Worst>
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
  .hot {
    color: var(--ink);
    font-weight: 700;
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

/**
 * Worst fills: a ranked ledger on the plum ground. Rows are split by quiet plum rules; only the selected fill gets the
 * pink (left edge and cost bar). The ivory focus ring stays separate from that. Under 720px the row keeps rank, trade
 * and cost; time, size and slippage move into the opened row as stacked label/value pairs.
 */
const Worst = styled.div`
  --sel: color-mix(in srgb, var(--accent) 9%, var(--bg));
  --sel-detail: color-mix(in srgb, var(--accent) 5%, var(--bg));
  margin-top: 6px;
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 15px;
  }
  th {
    text-align: left;
    vertical-align: bottom;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink-2);
    padding: 14px 12px 10px;
    white-space: nowrap;
    border-bottom: 1px solid var(--line);
  }
  td {
    padding: 0 12px;
    height: 60px;
    border-bottom: 1px solid var(--line);
    white-space: nowrap;
    vertical-align: middle;
    line-height: 1.35;
  }
  th:first-child,
  td:first-child {
    padding-left: 14px;
  }
  th:last-child,
  td:last-child {
    padding-right: 14px;
  }
  .n {
    text-align: right;
  }
  .num {
    font-variant-numeric: tabular-nums;
  }
  th.rank {
    width: 96px;
  }
  th.time {
    width: 17%;
  }
  th.cost {
    width: 22%;
  }
  .sub {
    display: block;
    font-size: 13px;
    color: var(--muted);
  }
  .neg {
    color: var(--ink-2);
  }

  /* Rows */
  tr.row {
    cursor: pointer;
    transition: background-color 150ms var(--ease);
  }
  @media (hover: hover) and (pointer: fine) {
    tr.row:hover {
      background: color-mix(in srgb, var(--ink) 3.5%, transparent);
      --pair-ring: color-mix(in srgb, var(--ink) 3.5%, var(--bg));
    }
  }
  tr.row.on,
  tr.row.on:hover {
    background: var(--sel);
    --pair-ring: var(--sel);
  }
  tr.row.on td:first-child {
    box-shadow: inset 4px 0 0 var(--accent);
  }
  tr.row.on td {
    border-bottom-color: color-mix(in srgb, var(--line) 60%, var(--sel));
  }

  /* Rank, with the jump to the chart */
  td.rank {
    font-weight: 700;
  }
  .rk {
    display: inline-block;
    min-width: 3.2ch;
  }
  .chart {
    display: inline-grid;
    place-items: center;
    width: 32px;
    height: 32px;
    margin-left: 6px;
    vertical-align: middle;
    padding: 0;
    background: transparent;
    border: 1px solid transparent;
    border-radius: 0;
    color: var(--ink-2);
    font: inherit;
    cursor: pointer;
    transition:
      border-color 150ms var(--ease),
      color 150ms var(--ease);
  }
  .chart .lbl {
    display: none;
  }
  @media (hover: hover) and (pointer: fine) {
    .chart:hover {
      border-color: var(--line-strong);
      color: var(--ink);
    }
  }

  /* Trade: the disclosure */
  .disclose {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 44px;
    padding: 0;
    margin: 0;
    background: none;
    border: 0;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .disclose:focus-visible {
    outline-offset: 4px;
  }
  .what {
    min-width: 0;
  }
  .name {
    display: block;
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .chev {
    flex: none;
    margin-left: auto;
    color: var(--muted);
    opacity: 0;
    transition:
      transform 180ms var(--ease),
      opacity 150ms var(--ease);
  }
  tr.row:hover .chev,
  .disclose:focus-visible .chev,
  tr.row.on .chev {
    opacity: 1;
  }
  tr.row.on .chev {
    transform: rotate(180deg);
    color: var(--ink-2);
  }

  /* Estimated cost: the heaviest figure, with a bar on a common scale (largest shown cost = full width) */
  td.cost {
    padding-top: 6px;
  }
  .amt {
    display: block;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  .bar {
    display: block;
    height: 4px;
    margin-top: 6px;
    border-radius: 2px;
    background: var(--line);
    overflow: hidden;
  }
  .bar i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: color-mix(in srgb, var(--accent) 48%, var(--line-strong));
    transition: background-color 150ms var(--ease);
  }
  tr.row.on .bar i {
    background: var(--accent);
  }

  /* The opened row */
  tr.detail td {
    height: auto;
    padding: 12px 14px 14px 18px;
    background: var(--sel-detail);
    white-space: normal;
    border-bottom: 1px solid var(--line-strong);
    font-size: 14px;
  }
  .dwrap {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px 24px;
    animation: ${reveal} 220ms var(--ease-enter) both;
  }
  dl {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 0;
    margin: 0;
  }
  dl > div {
    display: flex;
    align-items: baseline;
    gap: 10px;
    padding-right: 20px;
    margin-right: 20px;
    border-right: 1px solid var(--line-strong);
  }
  dl > div:last-child {
    border-right: 0;
    margin-right: 0;
    padding-right: 0;
  }
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .u {
    color: var(--muted);
  }
  .src dd {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 6px;
  }
  .sm-only {
    display: none !important;
  }
  .acts {
    display: flex;
    gap: 18px;
    margin: 0;
  }
  .acts a {
    color: var(--accent);
    font-weight: 500;
    text-decoration-color: color-mix(in srgb, var(--accent) 40%, transparent);
  }

  @media (max-width: 719px) {
    th,
    td {
      padding-left: 8px;
      padding-right: 8px;
    }
    .sm-hide {
      display: none;
    }
    .lg-only {
      display: none;
    }
    .sm-only {
      display: block !important;
    }
    /* The trade column takes what is left; a long pair name ends in an ellipsis instead of widening the table. */
    td.trade {
      width: 100%;
      max-width: 0;
    }
    th.rank {
      width: 52px;
    }
    th.cost {
      width: 96px;
      white-space: normal;
    }
    td {
      height: 64px;
    }
    .disclose {
      gap: 8px;
    }
    .disclose .tpair {
      align-self: flex-start;
      margin-top: 2px;
    }
    .chev {
      opacity: 1;
    }
    .amt {
      font-size: 16px;
    }
    tr.detail td {
      padding: 12px 12px 14px 14px;
    }
    .dwrap {
      display: block;
    }
    /* Stacked label over value: long prices wrap inside the column instead of widening the page. */
    dl {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
    }
    dl > div {
      display: block;
      padding: 0;
      margin: 0;
      border: 0;
      min-width: 0;
    }
    dl > div.wide {
      grid-column: 1 / -1;
    }
    dt {
      font-size: 12.5px;
    }
    .u {
      display: block;
      font-size: 12.5px;
    }
    .src dd {
      display: block;
    }
    .sep {
      display: none;
    }
    .acts {
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 20px;
      margin-top: 14px;
    }
    .acts .chart {
      width: auto;
      height: 36px;
      margin: 0;
      padding: 0 12px;
      gap: 8px;
      display: inline-flex;
      align-items: center;
      border-color: var(--line-strong);
      color: var(--ink);
      font-size: 14px;
      font-weight: 500;
    }
    .acts .chart .lbl {
      display: inline;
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
