"use client";
import { Fragment, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import styled, { css, keyframes } from "styled-components";
import { bps, price, usd } from "@/lib/format";
import type { Bucket, MeasuredFill, Reference, UnmeasuredFill, UnreliableFill } from "@/lib/engine/types";
import { PEER_OUTLIER_MIN_BPS } from "@/lib/engine/reference";
import { TIER_COLOR, TIER_LABEL } from "./theme";
import { openMethodology } from "./Methodology";
import {
  Attribution,
  Chip,
  REASON,
  REASON_SHORT,
  Swatch,
  TokenLogo,
  TokenPair,
  UNRELIABLE_LABEL,
  observedGap,
  stamp,
  unreliableEvidence,
} from "./shared";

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

type ExcludedFill = UnreliableFill | UnmeasuredFill;
type ExclusionKey = UnreliableFill["reason"] | "unmeasured";

const exclusionKey = (f: ExcludedFill): ExclusionKey => (f.status === "unmeasured" ? "unmeasured" : f.reason);
const exclusionLabel = (k: ExclusionKey) => (k === "unmeasured" ? "Unmeasured" : UNRELIABLE_LABEL[k]);
const evidence = (f: ExcludedFill) => (f.status === "unmeasured" ? REASON_SHORT[f.reason] : unreliableEvidence(f));
/** Filter order: every unreliable reason the engine knows, then unmeasured. Only reasons present in the report show. */
const EXCLUSION_KEYS: ExclusionKey[] = [...(Object.keys(UNRELIABLE_LABEL) as UnreliableFill["reason"][]), "unmeasured"];
/** Rows shown before "Show all": the first screenful, in the section's existing order. */
const EXCLUDED_PREVIEW = 10;

/** What the benchmark price is, named for what it actually was. */
function referenceName(r: Reference): string {
  if (r.method === "same-pool-peers") return "Peer median";
  if (r.method === "cross-pool-peers") return "Cross-pool peer median";
  return "Candle close";
}

/** Price in pool-native units: quote tokens per base token. Full precision for tiny prices (price() keeps 6 figures). */
const Px = ({ x, base, quote }: { x: number; base: string; quote: string }) => (
  <>
    <span className="num">{price(x)}</span>{" "}
    <span className="u">
      {quote} per {base}
    </span>
  </>
);

/**
 * Every fill left out of net cost: set aside for an unreliable benchmark, or unmeasured for lack of one. Text filters
 * narrow the rows by exclusion reason; the header's count and volume always describe the whole set. Each row is a
 * disclosure, one open at a time, that shows its benchmark in a strip beneath without moving the page.
 */
export function ExcludedFills({ fills }: { fills: ExcludedFill[] }) {
  const [filter, setFilter] = useState<ExclusionKey | "all">("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const body = useRef<HTMLTableSectionElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  // The row (or "Show" button) the reader acted on and where it was on screen, restored after the commit.
  const anchor = useRef<{ el: () => Element | null | undefined; top: number } | null>(null);

  const counts = new Map<ExclusionKey, number>();
  for (const f of fills) counts.set(exclusionKey(f), (counts.get(exclusionKey(f)) ?? 0) + 1);
  const filters = EXCLUSION_KEYS.filter((k) => counts.has(k));
  const volume = fills.reduce((s, f) => s + f.notionalUsd, 0);
  const matching = filter === "all" ? fills : fills.filter((f) => exclusionKey(f) === filter);
  const visible = showAll ? matching : matching.slice(0, EXCLUDED_PREVIEW);

  const rowOf = (id: string) =>
    Array.from(body.current?.querySelectorAll<HTMLTableRowElement>("tr[data-fill]") ?? []).find(
      (r) => r.dataset.fill === id,
    );
  const hold = (el: () => Element | null | undefined) => {
    const now = el();
    anchor.current = now ? { el, top: now.getBoundingClientRect().top } : null;
  };

  const toggle = (id: string) => {
    hold(() => rowOf(id));
    setOpenId((cur) => (cur === id ? null : id));
  };

  useLayoutEffect(() => {
    const a = anchor.current;
    anchor.current = null;
    const el = a?.el();
    if (!a || !el) return;
    const dy = el.getBoundingClientRect().top - a.top;
    if (Math.abs(dy) >= 1) window.scrollBy({ top: dy, behavior: "instant" });
  }, [openId, showAll]);

  const n = fills.length;
  return (
    <Excluded>
      <div className="head">
        <div className="titles">
          <h2 id="excluded-title">Excluded fills</h2>
          <p className="meta num">
            {n.toLocaleString("en-US")} {n === 1 ? "fill" : "fills"} · {usd(volume)} trade volume
          </p>
        </div>
        <a className="method" href="#methodology" onClick={() => openMethodology("excluded")}>
          Methodology <span aria-hidden>↓</span>
        </a>
        <p className="lede">
          These fills are excluded from net cost because the benchmark was unreliable or unavailable.
        </p>
      </div>

      <div className="filters" role="group" aria-label="Filter excluded fills by reason">
        {(["all", ...filters] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={filter === k}
            aria-controls="excluded-table"
            onClick={() => setFilter(k)}
          >
            {k === "all" ? "All" : exclusionLabel(k)} <span className="num">{k === "all" ? n : counts.get(k)}</span>
          </button>
        ))}
      </div>
      <p className="sr-only" aria-live="polite">
        {filter === "all"
          ? `Showing all ${n} excluded fills.`
          : `Showing ${matching.length} of ${n} excluded fills: ${exclusionLabel(filter)}.`}
      </p>

      <table id="excluded-table">
        <thead>
          <tr>
            <th className="trade">Trade</th>
            <th className="reason">
              <span className="sm-hide">Exclusion reason</span>
              <span className="sm-only">Reason</span>
            </th>
            <th className="time sm-hide">Time (UTC)</th>
            <th className="n size sm-hide">Trade size</th>
            <th className="n gap">Observed gap</th>
          </tr>
        </thead>
        <tbody ref={body}>
          {visible.map((f) => {
            const on = openId === f.id;
            const detailId = `excluded-detail-${f.id}`;
            const base = f.pool.base.symbol;
            const quote = f.pool.quote.symbol;
            const side = f.side === "buy" ? "Buy" : "Sell";
            const reason = exclusionLabel(exclusionKey(f));
            const priced = f.status === "unreliable" ? f : null;
            const gap = observedGap(f);
            return (
              <Fragment key={f.id}>
                <tr
                  data-fill={f.id}
                  className={on ? "row on" : "row"}
                  onClick={(e) => {
                    if (!(e.target as Element).closest("button, a")) toggle(f.id);
                  }}
                >
                  <td className="trade">
                    <button
                      type="button"
                      className="disclose"
                      aria-expanded={on}
                      aria-controls={on ? detailId : undefined}
                      aria-label={`${side} ${f.pool.name} on ${f.pool.dexName}, excluded: ${reason}. ${gap !== null ? `Observed gap ${gap}` : "No observed gap"}. Details`}
                      onClick={() => toggle(f.id)}
                    >
                      <svg className="chev" width="12" height="12" viewBox="0 0 10 10" aria-hidden>
                        <path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" strokeWidth="1.5" />
                      </svg>
                      <span className="what">
                        <span className="name" title={f.pool.name}>
                          {f.pool.name}
                        </span>
                        <span className="sub">
                          {side} · {f.pool.dexName}
                        </span>
                      </span>
                    </button>
                  </td>
                  <td className="reason">
                    <span className="rsn">{reason}</span>
                    <span className="sub sm-hide">{evidence(f)}</span>
                  </td>
                  <td className="time num sm-hide">{clock(f.ts)}</td>
                  <td className="n num sm-hide">{usd(f.notionalUsd)}</td>
                  <td className="n num gap">
                    {gap ?? "–"}
                    {gap === null && <span className="sr-only">no benchmark</span>}
                  </td>
                </tr>
                {on && (
                  <tr className="detail" id={detailId}>
                    <td colSpan={5}>
                      <div className="dwrap">
                        <dl>
                          <div className="sm-only">
                            <dt>Time (UTC)</dt>
                            <dd className="num">{clock(f.ts)}</dd>
                          </div>
                          <div className="sm-only">
                            <dt>Trade size</dt>
                            <dd className="num">{usd(f.notionalUsd)}</dd>
                          </div>
                          {priced && (
                            <div className="sm-only">
                              <dt>Gap</dt>
                              <dd className="num">{bps(priced.slippageBps)}</dd>
                            </div>
                          )}
                          <div className="wide sm-only">
                            <dt>Evidence</dt>
                            <dd>{evidence(f)}</dd>
                          </div>
                          <div className="wide">
                            <dt>Fill price</dt>
                            <dd>
                              <Px x={f.execPrice} base={base} quote={quote} />
                            </dd>
                          </div>
                          {priced ? (
                            <>
                              <div className="wide">
                                <dt>{referenceName(priced.reference)}</dt>
                                <dd>
                                  <Px x={priced.reference.price} base={base} quote={quote} />
                                </dd>
                              </div>
                              {priced.reason === "beats-all-peers" && (
                                <div className="wide">
                                  <dt>{priced.side === "buy" ? "Lowest peer" : "Highest peer"}</dt>
                                  <dd>
                                    <Px
                                      x={(priced.side === "buy" ? priced.reference.peerMin : priced.reference.peerMax) ?? NaN}
                                      base={base}
                                      quote={quote}
                                    />
                                  </dd>
                                </div>
                              )}
                              <div className="lg-only">
                                <dt>Gap</dt>
                                <dd className="num">{bps(priced.slippageBps)}</dd>
                              </div>
                              <div className="wide">
                                <dd>{benchmarkSample(priced.reference, quote)}</dd>
                              </div>
                            </>
                          ) : (
                            <div className="wide">
                              <dt>Benchmark</dt>
                              <dd>None. {f.status === "unmeasured" && REASON[f.reason]}.</dd>
                            </div>
                          )}
                        </dl>
                        <p className="acts">
                          <a href={`https://solscan.io/tx/${f.txHash}`} target="_blank" rel="noreferrer">
                            Solscan <span aria-hidden>↗</span>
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

      {matching.length > EXCLUDED_PREVIEW && (
        <button
          ref={more}
          type="button"
          className="more"
          aria-expanded={showAll}
          aria-controls="excluded-table"
          onClick={() => {
            hold(() => more.current);
            setShowAll((s) => !s);
          }}
        >
          {showAll ? `Show first ${EXCLUDED_PREVIEW}` : `Show all ${matching.length.toLocaleString("en-US")}`}
        </button>
      )}
    </Excluded>
  );
}

/** A bucket whose every priced fill was set aside: nothing in it counts toward the total. */
const setAsideOnly = (b: Bucket) => b.measured === 0 && b.unreliable > 0;

type Grouping = "token" | "dex";

const GROUPINGS: { key: Grouping; title: string; column: string; noun: [string, string] }[] = [
  { key: "token", title: "By token", column: "Token", noun: ["token", "tokens"] },
  { key: "dex", title: "By DEX", column: "Venue", noun: ["DEX", "DEXes"] },
];

/** Phones get the switcher and one table at a time; must match the breakpoint in Breakdown below. */
const NARROW = "(max-width: 719px)";
const subscribeNarrow = (cb: () => void) => {
  const m = window.matchMedia(NARROW);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
const useNarrow = () =>
  useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(NARROW).matches,
    () => false,
  );

const Chevron = () => (
  <svg className="chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden>
    <path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" strokeWidth="1.6" />
  </svg>
);

/**
 * The same measured net cost, grouped two ways: by the token traded and by the venue. Both tables describe the same
 * fills, so there is no grand total to add up. Side by side on wide screens; on phones a tab switcher shows one table
 * at a time. Cost bars share one dollar scale across both tables, so equal costs draw equal bars.
 */
export function CostBreakdown({ byToken, byDex }: { byToken: Bucket[]; byDex: Bucket[] }) {
  const [view, setView] = useState<Grouping>("token");
  const narrow = useNarrow();
  const tabs = useRef<Partial<Record<Grouping, HTMLButtonElement | null>>>({});
  const buckets: Record<Grouping, Bucket[]> = { token: byToken, dex: byDex };
  // Largest absolute net cost among groups with an estimate: a price improvement draws by its size too.
  const scale = Math.max(
    0,
    ...[...byToken, ...byDex].filter((b) => b.measured > 0).map((b) => Math.abs(b.costUsd)),
  );

  const onKey = (e: React.KeyboardEvent, i: number) => {
    const n = GROUPINGS.length;
    const j =
      e.key === "ArrowRight" ? (i + 1) % n
      : e.key === "ArrowLeft" ? (i - 1 + n) % n
      : e.key === "Home" ? 0
      : e.key === "End" ? n - 1
      : null;
    if (j === null) return;
    e.preventDefault();
    const next = GROUPINGS[j]!.key;
    setView(next);
    tabs.current[next]?.focus();
  };

  return (
    <Breakdown>
      <div className="switch" role="tablist" aria-label="Group net cost">
        {GROUPINGS.map((g, i) => (
          <button
            key={g.key}
            ref={(el) => {
              tabs.current[g.key] = el;
            }}
            type="button"
            role="tab"
            id={`cb-tab-${g.key}`}
            aria-selected={view === g.key}
            aria-controls={`cb-panel-${g.key}`}
            tabIndex={view === g.key ? 0 : -1}
            onClick={() => setView(g.key)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {g.title}
          </button>
        ))}
      </div>
      <div className="grid">
        {GROUPINGS.map((g) => (
          <div
            key={g.key}
            id={`cb-panel-${g.key}`}
            className={view === g.key ? "panel active" : "panel"}
            role={narrow ? "tabpanel" : undefined}
            aria-labelledby={narrow ? `cb-tab-${g.key}` : `cb-title-${g.key}`}
          >
            <h3 id={`cb-title-${g.key}`}>{g.title}</h3>
            <GroupTable grouping={g} buckets={buckets[g.key]} scale={scale} />
          </div>
        ))}
      </div>
      <div className="foot">
        <Attribution />
      </div>
    </Breakdown>
  );
}

function GroupTable({
  grouping,
  buckets,
  scale,
}: {
  grouping: (typeof GROUPINGS)[number];
  buckets: Bucket[];
  /** The shared dollar scale: this absolute cost draws a full bar. 0 when no group has a nonzero estimate. */
  scale: number;
}) {
  const [open, setOpen] = useState(false);
  // Buckets with counted fills first (in the engine's order), then the rest; fully set-aside ones fold away.
  const counted = buckets.filter((b) => b.measured > 0);
  const other = buckets.filter((b) => b.measured === 0 && !setAsideOnly(b));
  const folded = buckets.filter(setAsideOnly);
  const rows = [...counted, ...other, ...(open ? folded : [])];
  const noun = grouping.noun[folded.length === 1 ? 0 : 1];
  const tokens = grouping.key === "token";
  const bodyId = `cb-rows-${grouping.key}`;

  return (
    <>
      <table>
        <thead>
          <tr>
            <th scope="col" className="c-name">
              {grouping.column}
            </th>
            <th scope="col" className="n c-fills">
              Measured fills
            </th>
            <th scope="col" className="n c-avg">
              Avg slippage
            </th>
            <th scope="col" className="n c-cost">
              Net cost
            </th>
          </tr>
        </thead>
        <tbody id={bodyId}>
          {rows.map((b) => {
            const has = b.measured > 0;
            const left = [
              b.unreliable > 0 && `${b.unreliable} set aside`,
              b.unmeasured > 0 && `${b.unmeasured} unmeasured`,
            ].filter(Boolean);
            const share = has && scale > 0 ? Math.abs(b.costUsd) / scale : 0;
            return (
              <tr key={b.key} className={has ? undefined : "dim"}>
                <th scope="row" className="name">
                  {tokens && <TokenLogo token={{ address: b.key, symbol: b.label }} />}
                  <span className="what">
                    <span className="nm">{b.label}</span>
                    <span className="sub">
                      <span className="num">{usd(b.notionalUsd)}</span> total volume
                    </span>
                  </span>
                </th>
                <td className="n">
                  <span className="num cov">
                    {b.measured} of {b.fills}
                  </span>
                  {left.length > 0 && <span className="sub">{left.join(", ")}</span>}
                </td>
                <td className="n num c-avg">{bps(b.avgBps)}</td>
                <td className="n cost">
                  {has ? (
                    <span className={`amt num${b.costUsd < -0.005 ? " imp" : ""}`}>{usd(b.costUsd)}</span>
                  ) : (
                    <span className="amt none" title="No estimate: no fill in this group was counted">
                      –<span className="sr-only">no estimate</span>
                    </span>
                  )}
                  {has && (
                    <span className="bar" aria-hidden>
                      <i
                        className={b.costUsd < 0 ? "imp" : undefined}
                        style={{ width: share > 0 ? `max(2px, ${(share * 100).toFixed(3)}%)` : 0 }}
                      />
                    </span>
                  )}
                  {b.avgBps !== null && (
                    <span className="sub sm-avg">
                      Avg slippage <span className="num v">{bps(b.avgBps)}</span>
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {folded.length > 0 && (
        <button
          type="button"
          className="fold"
          aria-expanded={open}
          aria-controls={bodyId}
          title="Every fill in these groups was set aside (unreliable benchmark): none counted"
          onClick={() => setOpen((o) => !o)}
        >
          <Chevron />
          {open ? `Hide ${folded.length} set-aside ${noun}` : `${folded.length} set-aside ${noun}`}
        </button>
      )}
    </>
  );
}


/**
 * Worst fills and Excluded fills keep their compact layout until their full columns fit the content column (0.92 of
 * the viewport: --gutter is 4vw on each side here). Full columns don't wrap, so their width is set by the data: on the
 * launch-stage demo, with every row shown, Worst fills needs 766px and Excluded fills 765px. Full columns start at
 * 840px (772px of content). The rest of the page still switches at 720px.
 */
const LEDGER_COMPACT = "(max-width: 839px)";

/**
 * Worst fills: a ranked ledger on the plum ground. Rows are split by quiet plum rules; only the selected fill gets the
 * pink (left edge and cost bar). The ivory focus ring stays separate from that. In the compact layout the row keeps
 * rank, trade and cost; time, size and slippage move into the opened row as stacked label/value pairs.
 */
const ledger = css`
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
`;

/** The compact ledger: each table applies it under LEDGER_COMPACT, after its own overrides. */
const ledgerCompact = css`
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
`;

export const Worst = styled.div`
  ${ledger}
  @media ${LEDGER_COMPACT} {
    ${ledgerCompact}
  }
`;

/**
 * Cost breakdown: two equal ledgers on the plum ground, columns fixed so headers, numbers and bars line up across the
 * pair. Net cost is the heaviest figure; its lavender bar is decorative (the figure carries the value). Under 720px
 * one table shows at a time and average slippage moves under net cost, labelled.
 */
const Breakdown = styled.div`
  --bar: #b9a6ff;
  margin-top: 18px;
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: clamp(32px, 3.5vw, 56px);
  }
  h3 {
    margin: 0 0 14px;
    font-family: var(--font-display);
    font-size: 28px;
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.1;
  }
  table {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
    font-size: 15px;
  }
  th,
  td {
    padding: 0 12px;
    text-align: left;
    font-weight: 400;
    border-bottom: 1px solid var(--line);
  }
  thead th {
    padding-top: 12px;
    padding-bottom: 10px;
    font-size: 13.5px;
    font-weight: 500;
    color: var(--ink-2);
    white-space: nowrap;
    vertical-align: bottom;
    border-top: 1px solid var(--line-strong);
    border-bottom-color: var(--line-strong);
  }
  tbody th,
  tbody td {
    height: 76px;
    vertical-align: middle;
    line-height: 1.35;
  }
  th:first-child,
  td:first-child {
    padding-left: 6px;
  }
  th:last-child,
  td:last-child {
    padding-right: 6px;
  }
  .c-name {
    width: 34%;
  }
  .c-fills {
    width: 20%;
  }
  .c-avg {
    width: 18%;
  }
  .c-cost {
    width: 28%;
  }
  .n {
    text-align: right;
  }
  .num {
    font-variant-numeric: tabular-nums;
  }
  .sub {
    display: block;
    margin-top: 2px;
    font-size: 13.5px;
    color: var(--muted);
  }

  /* Group name, with its logo and total volume */
  .name {
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .name .tlogo {
    float: left;
    margin: 2px 10px 0 0;
  }
  .what {
    display: block;
    overflow: hidden;
  }
  .nm {
    display: block;
    font-size: 16px;
    font-weight: 600;
  }
  .cov {
    color: var(--ink);
  }
  td.c-avg {
    color: var(--ink-2);
  }

  /* Net cost: the heaviest figure, with its bar on the shared scale */
  .amt {
    display: block;
    font-family: var(--font-display);
    font-size: 19px;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--ink);
  }
  .amt.imp {
    color: var(--ink-2);
  }
  .amt.none {
    color: var(--muted);
    font-weight: 500;
  }
  .bar {
    display: block;
    height: 5px;
    margin-top: 7px;
    border-radius: 3px;
    background: var(--line);
    overflow: hidden;
  }
  .bar i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--bar);
  }
  /* A price improvement draws by its size, in the quieter tone of its figure. */
  .bar i.imp {
    background: color-mix(in srgb, var(--bar) 38%, var(--line));
  }
  .sm-avg {
    display: none;
  }

  tr.dim .nm,
  tr.dim .cov {
    color: var(--ink-2);
  }

  /* The set-aside disclosure */
  .fold {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    margin-top: 6px;
    padding: 0 6px;
    background: none;
    border: 0;
    border-radius: 0;
    font: inherit;
    font-size: 15px;
    color: var(--ink);
    cursor: pointer;
    text-align: left;
  }
  .fold .chev {
    flex: none;
    color: var(--accent);
    transition: transform 180ms var(--ease);
  }
  .fold[aria-expanded="true"] .chev {
    transform: rotate(90deg);
  }
  @media (hover: hover) and (pointer: fine) {
    .fold:hover {
      text-decoration: underline;
      text-underline-offset: 3px;
    }
  }
  .fold:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }

  .foot {
    display: flex;
    justify-content: flex-end;
    padding-top: 10px;
  }

  /* The switcher only exists on phones. */
  .switch {
    display: none;
  }

  @media (max-width: 1023px) {
    .grid {
      grid-template-columns: minmax(0, 1fr);
      row-gap: 36px;
    }
  }

  @media (max-width: 719px) {
    margin-top: 10px;
    .switch {
      display: grid;
      grid-template-columns: 1fr 1fr;
      margin-bottom: 16px;
      border: 1px solid var(--line-strong);
    }
    .switch button {
      min-height: 44px;
      padding: 0 12px;
      background: none;
      border: 0;
      border-radius: 0;
      color: var(--muted);
      font: inherit;
      font-size: 15px;
      font-weight: 600;
      cursor: pointer;
      transition:
        background-color 150ms var(--ease),
        color 150ms var(--ease);
    }
    .switch button[aria-selected="true"] {
      background: color-mix(in srgb, var(--ink) 11%, var(--bg));
      color: var(--ink);
      box-shadow: inset 0 -2px 0 var(--ink);
    }
    .switch button:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: -4px;
    }
    .panel:not(.active) {
      display: none;
    }
    /* The tab names the table. */
    h3 {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    th,
    td {
      padding: 0 6px;
    }
    th:first-child,
    td:first-child {
      padding-left: 2px;
    }
    th:last-child,
    td:last-child {
      padding-right: 2px;
    }
    .c-avg {
      display: none;
    }
    .c-name {
      width: 41%;
    }
    .c-fills {
      width: 28%;
    }
    .c-cost {
      width: 31%;
    }
    thead th {
      font-size: 13px;
    }
    tbody th,
    tbody td {
      height: auto;
      padding-top: 12px;
      padding-bottom: 12px;
      vertical-align: top;
    }
    .nm {
      font-size: 15px;
    }
    /* The logo sits beside the name; the volume line takes the cell's full width underneath. */
    .name .tlogo {
      margin-right: 7px;
    }
    .what {
      overflow: visible;
    }
    .name .sub {
      clear: left;
      white-space: nowrap;
    }
    .sub {
      font-size: 12.5px;
    }
    .amt {
      font-size: 17px;
    }
    .sm-avg {
      display: block;
      margin-top: 6px;
    }
    .sm-avg .v {
      display: block;
      color: var(--ink-2);
      white-space: nowrap;
    }
  }
`;

/**
 * Excluded fills: the Worst fills ledger and disclosure, re-columned. Pink only marks the active filter, the open row
 * and links; the observed gap stays neutral, since an unreliable comparison establishes neither a cost nor a gain.
 * In the compact layout the row keeps trade, reason and gap; time, size and the evidence move into the opened row.
 */
const Excluded = styled.div`
  ${ledger}
  margin-top: 0;
  .head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: baseline;
    gap: 6px 24px;
  }
  .titles {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 16px;
    min-width: 0;
  }
  .meta {
    margin: 0;
    padding-left: 16px;
    border-left: 1px solid var(--line-strong);
    font-size: 16px;
    color: var(--ink-2);
  }
  .method {
    color: var(--accent);
    font-weight: 500;
    font-size: 15px;
    text-decoration-color: color-mix(in srgb, var(--accent) 40%, transparent);
    white-space: nowrap;
  }
  .head .lede {
    grid-column: 1 / -1;
    margin: 0;
    color: var(--ink-2);
    font-size: 15px;
    max-width: 75ch;
  }

  /* Filters: plain text, the active one in pink over a thin pink rule. */
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 0 8px;
    margin-top: 14px;
    border-bottom: 1px solid var(--line-strong);
  }
  .filters button {
    position: relative;
    min-height: 44px;
    padding: 8px 14px;
    background: none;
    border: 0;
    border-radius: 0;
    color: var(--ink-2);
    font: inherit;
    font-size: 15px;
    font-weight: 500;
    cursor: pointer;
    transition: color 150ms var(--ease);
  }
  .filters button:first-child {
    padding-left: 2px;
  }
  .filters button .num {
    margin-left: 4px;
  }
  @media (hover: hover) and (pointer: fine) {
    .filters button:hover {
      color: var(--ink);
    }
  }
  .filters button[aria-pressed="true"] {
    color: var(--accent);
  }
  .filters button[aria-pressed="true"]::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: -1px;
    height: 2px;
    background: var(--accent);
  }
  .filters button:focus-visible {
    outline-offset: -2px;
  }

  th.trade {
    width: 30%;
  }
  th.reason {
    width: 26%;
  }
  th.time {
    width: 18%;
  }
  th.size {
    width: 12%;
  }
  th.gap {
    width: 14%;
  }
  .rsn {
    display: block;
    font-weight: 500;
  }
  td.gap {
    color: var(--ink);
  }

  /* The chevron leads the trade and turns down when the row is open. */
  .chev {
    margin-left: 0;
    opacity: 1;
    color: var(--muted);
  }
  tr.row.on .chev {
    transform: rotate(90deg);
    color: var(--accent);
  }
  tr.detail td {
    padding-left: 42px;
    box-shadow: inset 4px 0 0 var(--accent);
  }

  .more {
    min-height: 44px;
    margin-top: 6px;
    padding: 0 2px;
    background: none;
    border: 0;
    color: var(--ink-2);
    font: inherit;
    font-size: 15px;
    font-weight: 500;
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, currentColor 35%, transparent);
    text-underline-offset: 3px;
    cursor: pointer;
  }
  @media (hover: hover) and (pointer: fine) {
    .more:hover {
      color: var(--ink);
      text-decoration-color: currentColor;
    }
  }

  @media (max-width: 719px) {
    .meta {
      flex-basis: 100%;
      padding-left: 0;
      border-left: 0;
      font-size: 15px;
    }
    .filters {
      gap: 0;
    }
    .filters button {
      padding: 8px 10px;
    }
  }

  @media ${LEDGER_COMPACT} {
    ${ledgerCompact}
    th.reason {
      width: 30%;
    }
    td.reason {
      white-space: normal;
    }
    th.gap {
      width: 84px;
      white-space: normal;
    }
    tr.detail td {
      padding-left: 14px;
    }
  }
`;
