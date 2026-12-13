"use client";
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import styled from "styled-components";
import { bps, price, usd } from "@/lib/format";
import {
  MAX_OWN_SHARE_OF_CANDLE,
  MIN_REFERENCE_TRADES,
  PEER_OUTLIER_MIN_BPS,
  PEER_OUTLIER_MIN_PEERS,
  RISK_MIN_FILLS,
  RISK_MIN_MEASURED_USD,
  VENUE_MAX_REQUESTS,
  VENUE_MIN_GAP_BPS,
  VOLATILE_SPREAD,
  WINDOW_SECONDS,
} from "@/lib/engine/reference";
import type { MeasuredFill, Report, UnmeasuredFill, UnreliableFill } from "@/lib/engine/types";
import { costliestMeasured } from "./inspect";
import { REASON, Swatch, UNRELIABLE_LABEL, observedGap, pct, referenceDetail, sideLabel } from "./shared";
import {
  SET_ASIDE_OUTLINE_OPACITY,
  SET_ASIDE_STROKE_OPACITY,
  TIER_COLOR,
  TIER_LABEL,
} from "./theme";

/* ---------- topics and entry points ---------- */

export type MethodTopic = "benchmark" | "cost" | "excluded" | "venue" | "chart";

const TOPICS: { key: MethodTopic; label: string; question: string }[] = [
  { key: "benchmark", label: "Benchmark selection", question: "How is the benchmark chosen?" },
  { key: "cost", label: "Cost & rankings", question: "What does a fill cost?" },
  { key: "excluded", label: "Excluded fills", question: "Which fills are left out of the total?" },
  { key: "venue", label: "Venue cost", question: "Was another pool better?" },
  { key: "chart", label: "Chart guide", question: "How do I read the chart?" },
];

const OPEN_EVENT = "methodology:open";

/**
 * Opens the Methodology <details> on a topic (Benchmark selection unless told otherwise) before the browser jumps to
 * #methodology, then moves focus to that topic's heading so keyboard users land on what they asked for.
 */
export function openMethodology(topic: MethodTopic = "benchmark") {
  const el = document.getElementById("methodology");
  if (el instanceof HTMLDetailsElement) el.open = true;
  window.dispatchEvent(new CustomEvent<MethodTopic>(OPEN_EVENT, { detail: topic }));
}

const PEER_WINDOW = `±${WINDOW_SECONDS}s`;

/**
 * How every number on the page is produced, in five topics: a topic list beside one panel on wide screens, the same
 * topics as single-open accordions on narrow ones. One active-topic state drives both, and each topic's content is
 * rendered once. Report-specific notes sit beneath, shared by every topic. Mirrors README "Methodology".
 */
export function Methodology({ report }: { report: Report }) {
  const [topic, setTopic] = useState<MethodTopic>("benchmark");
  // Narrow screens only: the reader closed the open accordion. Wide screens always show the active topic.
  const [collapsed, setCollapsed] = useState(false);
  const uid = useId().replace(/:/g, "");
  const root = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ el: Element; top: number } | null>(null);

  const id = (kind: "rail" | "acc" | "panel" | "q", k: MethodTopic) => `m-${kind}-${k}-${uid}`;

  // Entry from a "Methodology" link elsewhere on the page: commit the topic now, so the browser's jump to #methodology
  // lands on the finished layout, then hand focus to the topic heading without a second scroll.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const k = (e as CustomEvent<MethodTopic>).detail;
      flushSync(() => {
        setTopic(k);
        setCollapsed(false);
      });
      requestAnimationFrame(() => {
        const h = document.getElementById(id("q", k));
        if (!h) return;
        h.focus({ preventScroll: true });
        const r = h.getBoundingClientRect();
        if (r.top < 0 || r.bottom > window.innerHeight) h.scrollIntoView({ block: "start" });
      });
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, [uid]);

  // Keep the control the reader used where it was on screen when the panels above it change height.
  useLayoutEffect(() => {
    const a = anchor.current;
    anchor.current = null;
    if (!a || !a.el.isConnected) return;
    const dy = a.el.getBoundingClientRect().top - a.top;
    if (Math.abs(dy) >= 1) window.scrollBy({ top: dy, behavior: "instant" });
  }, [topic, collapsed]);

  const choose = (k: MethodTopic, from: Element, accordion: boolean) => {
    anchor.current = { el: from, top: from.getBoundingClientRect().top };
    if (accordion && k === topic) {
      setCollapsed((c) => !c);
      return;
    }
    setTopic(k);
    setCollapsed(false);
  };

  // Up/Down (and Home/End) move through the topic list and show each topic, like a vertical tab list.
  const onRailKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const next =
      e.key === "ArrowDown" ? (i + 1) % TOPICS.length
      : e.key === "ArrowUp" ? (i - 1 + TOPICS.length) % TOPICS.length
      : e.key === "Home" ? 0
      : e.key === "End" ? TOPICS.length - 1
      : -1;
    if (next < 0) return;
    e.preventDefault();
    const k = TOPICS[next]!.key;
    setTopic(k);
    setCollapsed(false);
    root.current?.querySelector<HTMLButtonElement>(`#${id("rail", k)}`)?.focus();
  };

  const content: Record<MethodTopic, ReactNode> = {
    benchmark: <BenchmarkTopic />,
    cost: <CostTopic report={report} />,
    excluded: <ExcludedTopic report={report} />,
    venue: <VenueTopic />,
    chart: <ChartTopic uid={uid} />,
  };

  return (
    <Panel id="methodology">
      <summary>
        <span className="titles">
          <h2 id="method-title">Methodology</h2>
          <span className="hint">How we price a fill and decide whether it counts.</span>
        </span>
        <span className="toggle" aria-hidden />
      </summary>

      <Body ref={root}>
        <div className={collapsed ? "topics collapsed" : "topics"}>
          <ul className="rail" aria-label="Methodology topics">
            {TOPICS.map((t, i) => (
              <li key={t.key}>
                <button
                  type="button"
                  id={id("rail", t.key)}
                  aria-current={topic === t.key ? "true" : undefined}
                  aria-controls={id("panel", t.key)}
                  onClick={(e) => choose(t.key, e.currentTarget, false)}
                  onKeyDown={(e) => onRailKey(e, i)}
                >
                  {t.label}
                </button>
              </li>
            ))}
          </ul>

          <div className="panels">
            {TOPICS.map((t) => {
              const on = topic === t.key;
              return (
                <Fragment key={t.key}>
                  <button
                    type="button"
                    className="acc"
                    id={id("acc", t.key)}
                    aria-expanded={on && !collapsed}
                    aria-controls={id("panel", t.key)}
                    onClick={(e) => choose(t.key, e.currentTarget, true)}
                  >
                    <span>{t.label}</span>
                    <Chevron />
                  </button>
                  <section
                    id={id("panel", t.key)}
                    className={on ? "panel on" : "panel"}
                    aria-labelledby={id("q", t.key)}
                  >
                    <h3 id={id("q", t.key)} tabIndex={-1}>
                      {t.question}
                    </h3>
                    {content[t.key]}
                  </section>
                </Fragment>
              );
            })}
          </div>
        </div>

        {report.notes.length > 0 && (
          <aside className="report" aria-labelledby={`m-report-${uid}`}>
            <h3 id={`m-report-${uid}`}>This report</h3>
            <ul>
              {report.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </aside>
        )}
      </Body>
    </Panel>
  );
}

const Chevron = () => (
  <svg className="chev" width="12" height="12" viewBox="0 0 10 10" aria-hidden>
    <path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);

/** A named disclosure for the technical detail behind a topic. */
function More({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="more">
      <summary>
        <Chevron />
        {title}
      </summary>
      <div className="more-body">{children}</div>
    </details>
  );
}

/* ---------- 1. Benchmark selection ---------- */

function BenchmarkTopic() {
  return (
    <>
      <p className="sub">Each swap leg is compared with the first reference below that it is eligible for.</p>
      <table className="rules prio">
        <thead>
          <tr>
            <th className="p">Priority</th>
            <th className="name">Reference</th>
            <th>Eligibility</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="p num">01</td>
            <th scope="row" className="name">
              Same-pool peers
            </th>
            <td className="rule">
              Median of at least {MIN_REFERENCE_TRADES} other traders&apos; trades in the same pool within {PEER_WINDOW}.
            </td>
          </tr>
          <tr>
            <td className="p num">02</td>
            <th scope="row" className="name">
              Same-pool candle
            </th>
            <td className="rule">
              That minute&apos;s close, if this wallet supplied at most {MAX_OWN_SHARE_OF_CANDLE * 100}% of the
              minute&apos;s volume.
            </td>
          </tr>
          <tr>
            <td className="p num">03</td>
            <th scope="row" className="name">
              Cross-pool peers
            </th>
            <td className="rule">
              At least {MIN_REFERENCE_TRADES} trades of the same token in other pools within {PEER_WINDOW}, and a market
              price for this pool&apos;s quote token.
            </td>
          </tr>
          <tr>
            <td className="p num" aria-label="None">
              —
            </td>
            <th scope="row" className="name">
              Unmeasured
            </th>
            <td className="rule">
              No eligible reference. Shown and counted, but left out of every cost figure. Never counted as zero.
            </td>
          </tr>
        </tbody>
      </table>
      <More title="Price units and peer eligibility">
        <ul>
          <li>
            <b>Your price</b> is quote tokens ÷ base tokens, from the onchain amounts of each swap leg. A multi-hop route
            counts each pool leg on its own.
          </li>
          <li>
            Prices are compared in the pool&apos;s own token units. The API&apos;s per-trade USD prices are worked out
            from each trade itself, so USD is used only to convert.
          </li>
          <li>
            <b>Peers</b> never include your own transaction (all its legs), other trades by your wallet, or trades
            CoinGecko marks as anomalous. Same-pool peers need at least {MIN_REFERENCE_TRADES} trades within ±
            {WINDOW_SECONDS}s of the fill; with fewer, the candle is tried next. If a busy window can&apos;t be fetched in
            full, it shrinks evenly around the fill, so a fill is never priced only on trades that came later.
          </li>
          <li>
            <b>Candle</b>: the close of the fill&apos;s own one-minute candle. If more than{" "}
            {MAX_OWN_SHARE_OF_CANDLE * 100}% of that minute&apos;s volume was this wallet, the close is mostly your own
            price, so the candle is skipped.
          </li>
          <li>
            <b>Cross-pool peers</b>: the median USD price of other traders&apos; trades of the same token in other pools
            within {PEER_WINDOW} (at least {MIN_REFERENCE_TRADES}), converted into this pool&apos;s quote token with
            the market USD price of that quote token in the same trades (at least {MIN_REFERENCE_TRADES} of them), never
            the fill&apos;s own. If a busy window can&apos;t be fetched in full, it shrinks evenly around the fill.
          </li>
        </ul>
      </More>
    </>
  );
}

/* ---------- 2. Cost & rankings ---------- */

function CostTopic({ report }: { report: Report }) {
  const f = costliestMeasured(report);
  return (
    <>
      <p className="sub">How far your price landed from the benchmark, times the size, in USD.</p>
      {f && <CostExample f={f} />}
      <table className="rules sides">
        <thead>
          <tr>
            <th className="name">Side</th>
            <th>Cost (positive)</th>
            <th>Improvement (negative)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row" className="name">
              Buy
            </th>
            <td className="rule">You paid more than the benchmark.</td>
            <td className="rule">You paid less than the benchmark.</td>
          </tr>
          <tr>
            <th scope="row" className="name">
              Sell
            </th>
            <td className="rule">You received less than the benchmark.</td>
            <td className="rule">You received more than the benchmark.</td>
          </tr>
        </tbody>
      </table>
      <p className="note">
        Net cost adds both: improvements on some fills offset costs on others. A negative net means you beat the market.
      </p>
      <More title="Fees, USD conversion and rankings">
        <ul>
          <li>
            <b>Fees</b> charged inside the pool are part of your price, so they count as cost.
          </li>
          <li>
            <b>Basis points</b> are the cost relative to the fill&apos;s value at the benchmark price. <b>USD</b> is the
            cost in the quote token times the quote token&apos;s USD price from the trade&apos;s own volume.
          </li>
          <li>
            <b>Totals and averages</b> count measured fills only. Averages are volume-weighted: cost ÷ measured volume,
            in bps. Set-aside and unmeasured fills are left out of all of them.
          </li>
          <li>
            <b>Worst DEX / token</b>: the DEX and the token with the highest volume-weighted slippage. One is ranked only
            with at least {RISK_MIN_FILLS} measured fills and ${RISK_MIN_MEASURED_USD.toLocaleString("en-US")} of
            measured volume; if none qualifies, the line says there isn&apos;t enough measured volume to rank.
          </li>
        </ul>
      </More>
    </>
  );
}

/** The report's costliest measured fill, as the engine priced it. */
function CostExample({ f }: { f: MeasuredFill }) {
  const base = f.pool.base.symbol;
  const quote = f.pool.quote.symbol;
  const units = `${quote} per ${base}`;
  const better = f.costUsd < -0.005;
  return (
    <figure className="example">
      <figcaption>
        {f.costUsd > 0.005 ? "Costliest measured fill" : "Least favourable measured fill"} in this report
      </figcaption>
      <dl>
        <div>
          <dt>Side</dt>
          <dd>
            {sideLabel(f.side, base)}{" "}
            <span className="u">
              {f.pool.name} · {f.pool.dexName}
            </span>
          </dd>
        </div>
        <div>
          <dt>Fill price</dt>
          <dd>
            <span className="num">{price(f.execPrice)}</span> <span className="u">{units}</span>
          </dd>
        </div>
        <div>
          <dt>Benchmark price</dt>
          <dd>
            <span className="num">{price(f.reference.price)}</span> <span className="u">{units}</span>
            <span className="u block">
              {TIER_LABEL[f.reference.method]}, {referenceDetail(f.reference)}
            </span>
          </dd>
        </div>
        <div className="hl">
          <dt>{better ? "Estimated improvement" : "Estimated cost"}</dt>
          <dd>
            <span className="num big">{usd(better ? Math.abs(f.costUsd) : f.costUsd)}</span>
            <span className="u block">
              <span className="num">{bps(Math.abs(f.slippageBps))}</span>{" "}
              {f.slippageBps < 0 ? "better than" : "worse than"} the benchmark on a{" "}
              <span className="num">{usd(f.notionalUsd)}</span> trade
            </span>
          </dd>
        </div>
      </dl>
    </figure>
  );
}

/* ---------- 3. Excluded fills ---------- */

const NARROW = "(max-width: 719px)";
const subscribeNarrow = (cb: () => void) => {
  const m = window.matchMedia(NARROW);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
/** The accordion layout (≤719px). False on the server; the section starts closed, so the switch is never seen. */
function useNarrow() {
  return useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW).matches, () => false);
}

type Example = MeasuredFill | UnreliableFill | UnmeasuredFill;

/** One worked case: pair and condition, side and venue, then the report's own evidence. */
function Case({ f, label, alert, children }: { f: Example; label: string; alert?: boolean; children: ReactNode }) {
  return (
    <li>
      <p className="case-h">
        <b>{f.pool.name}</b> <span aria-hidden>·</span> <span className={alert ? "case alert" : "case"}>{label}</span>
        <span className="u">
          {f.side === "buy" ? "Buy" : "Sell"} on {f.pool.dexName}
        </span>
      </p>
      <p className="case-t">{children}</p>
    </li>
  );
}

/** The excluded fill's signed gap, from the same value and formatter as the Excluded fills table. */
function Gap({ f }: { f: UnreliableFill }) {
  const gap = observedGap(f);
  return gap === null ? (
    <>no gap could be observed, and the fill was excluded from net cost.</>
  ) : (
    <>
      the observed <span className="num">{gap}</span> gap was excluded from net cost.
    </>
  );
}

function ExcludedTopic({ report }: { report: Report }) {
  // The Excluded fills list's order: set-aside fills by size of gap, then unmeasured fills.
  const unreliable = report.fills
    .filter((f): f is UnreliableFill => f.status === "unreliable")
    .sort((a, b) => Math.abs(b.costUsd) - Math.abs(a.costUsd));
  const fast = unreliable.find((f) => f.reason === "fast-market");
  const beats = unreliable.find((f) => f.reason === "beats-all-peers");
  const worse = report.fills
    .filter((f): f is MeasuredFill => f.status === "measured" && !!f.worseThanAllPeers)
    .sort((a, b) => b.costUsd - a.costUsd)[0];
  const unmeasured = report.fills.find((f): f is UnmeasuredFill => f.status === "unmeasured");
  const narrow = useNarrow();

  // One example per condition the report contains, from its own figures. Rendered once: on narrow screens straight
  // after the intro (the wallet's own case first), on wide screens after the rules.
  const cases = (fast || beats || worse || unmeasured) && (
    <div className="example">
      <p className="figcap">In this report</p>
      <ul className="cases">
        {fast && (
          <Case f={fast} label={UNRELIABLE_LABEL["fast-market"]}>
            Peer prices had a <span className="num">{pct(fast.reference.spread ?? 0)}</span> spread across{" "}
            <span className="num">{fast.reference.sampleSize.toLocaleString("en-US")}</span> trades within ±
            {fast.reference.windowSeconds ?? WINDOW_SECONDS}s. That exceeded the {pct(VOLATILE_SPREAD)} cutoff, so{" "}
            <Gap f={fast} />
          </Case>
        )}
        {beats && (
          <Case f={beats} label={UNRELIABLE_LABEL["beats-all-peers"]}>
            {beats.side === "buy" ? "Bought" : "Sold"} at <span className="num">{price(beats.execPrice)}</span>, more
            than {PEER_OUTLIER_MIN_BPS} bps {beats.side === "buy" ? "below the lowest" : "above the highest"} of{" "}
            <span className="num">{beats.reference.sampleSize.toLocaleString("en-US")}</span> peer prices (
            <span className="num">
              {price((beats.side === "buy" ? beats.reference.peerMin : beats.reference.peerMax) ?? NaN)}
            </span>
            ). Set aside, so <Gap f={beats} />
          </Case>
        )}
        {worse && (
          <Case f={worse} label="Worse than every peer" alert>
            <span className="num">{bps(worse.slippageBps)}</span> against{" "}
            <span className="num">{worse.reference.sampleSize.toLocaleString("en-US")}</span> peers, more than{" "}
            {PEER_OUTLIER_MIN_BPS} bps worse than every one. Still counted: its{" "}
            <span className="num">{usd(worse.costUsd)}</span> cost is in net cost.
          </Case>
        )}
        {unmeasured && (
          <Case f={unmeasured} label="Unmeasured">
            {REASON[unmeasured.reason]}. With no benchmark there is no observed gap (not $0.00), and the fill is left
            out of every cost figure.
          </Case>
        )}
      </ul>
    </div>
  );

  return (
    <>
      <p className="sub">Only measured fills count. Everything else is listed apart, never counted as zero.</p>
      {narrow && cases}
      <table className="rules cond">
        <thead>
          <tr>
            <th className="name">Condition</th>
            <th>What happens</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row" className="name">
              Fast market
            </th>
            <td className="rule">
              Peer prices in the window spread more than {pct(VOLATILE_SPREAD)}. <b>Set aside</b>: priced and listed,
              not counted.
            </td>
          </tr>
          <tr>
            <th scope="row" className="name">
              Beat every peer
            </th>
            <td className="rule">
              More than {PEER_OUTLIER_MIN_BPS} bps better than every peer, with at least {PEER_OUTLIER_MIN_PEERS} peers.{" "}
              <b>Set aside</b>, like a fast market.
            </td>
          </tr>
          <tr>
            <th scope="row" className="name">
              Worse than every peer
            </th>
            <td className="rule">
              More than {PEER_OUTLIER_MIN_BPS} bps worse than every peer, with at least {PEER_OUTLIER_MIN_PEERS} peers.{" "}
              <b>Still counted</b>, and tagged.
            </td>
          </tr>
          <tr>
            <th scope="row" className="name">
              No eligible benchmark
            </th>
            <td className="rule">
              <b>Unmeasured</b>: shown and counted as a fill, left out of every cost figure.
            </td>
          </tr>
        </tbody>
      </table>

      {!narrow && cases}

      <More title="Spread, outlier and unmeasured rules">
        <ul>
          <li>
            <b>Spread</b> is the interquartile range of the peer prices in the window (75th minus 25th percentile)
            divided by their median. Above {pct(VOLATILE_SPREAD)}, the market moved too fast for a {PEER_WINDOW} median
            to separate execution from timing (e.g. a token launch running up 50% within the minute). On calm pools the
            spread is well under 1%; on the liquid and illiquid demo wallets every fill is under 2%.
          </li>
          <li>
            <b>Set-aside fills</b> are still priced and shown in their own list, with count, volume and dollar gap, and
            as their own segment of the reference mix. They are left out of net cost, paid and improvement totals,
            every average and the worst DEX/token line.
          </li>
          <li>
            <b>The outlier rule is one-directional.</b> A buy below the lowest peer or a sell above the highest, by more
            than {PEER_OUTLIER_MIN_BPS} bps, is set aside. A fill worse than every peer by the same margin (e.g. a
            sandwiched trade) stays measured and counted. Both checks apply to the peer tiers only and need at least{" "}
            {PEER_OUTLIER_MIN_PEERS} peer trades; smaller samples aren&apos;t judged. The thresholds are symmetric, so
            the rule can only remove implausible gains, never hide real costs.
          </li>
          <li>
            <b>Unmeasured</b> fills have one of these reasons:
            <ul>
              {Object.values(REASON).map((r) => (
                <li key={r}>{r}.</li>
              ))}
            </ul>
          </li>
        </ul>
      </More>
    </>
  );
}

/* ---------- 4. Venue cost ---------- */

function VenueTopic() {
  return (
    <>
      <p className="sub">
        For the same token in the same minute, how much better another pool&apos;s price was than the pool you used.
      </p>
      <table className="rules sides">
        <thead>
          <tr>
            <th className="name">Side</th>
            <th>Best other pool</th>
            <th>Venue cost</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row" className="name">
              Buy
            </th>
            <td className="rule">The lowest median price.</td>
            <td className="rule">How far your pool&apos;s reference was above it.</td>
          </tr>
          <tr>
            <th scope="row" className="name">
              Sell
            </th>
            <td className="rule">The highest median price.</td>
            <td className="rule">How far your pool&apos;s reference was below it.</td>
          </tr>
        </tbody>
      </table>
      <h4>When another pool counts</h4>
      <ul className="plain">
        <li>
          <b>It trades against SOL, USDC or USDT.</b> Other pairs need the USD price of a token that may hardly trade, and
          when that price is wrong the pool looks cheap or dear without being either.
        </li>
        <li>
          <b>It traded at least your size</b> within {PEER_WINDOW}. A better venue must be one you could actually have
          used: three one-dollar trades don&apos;t show that a $2,000 order would have got that price.
        </li>
        <li>
          <b>Both pools had at least {PEER_OUTLIER_MIN_PEERS} trades</b> by other traders within {PEER_WINDOW}. It is the
          same minimum as the outlier rules: no pools are compared, and no fill is called an outlier, on fewer than{" "}
          {PEER_OUTLIER_MIN_PEERS} trades. (Execution cost itself can be estimated from as few as {MIN_REFERENCE_TRADES},
          or from a candle.)
        </li>
        <li>
          <b>It beat your pool by more than {VENUE_MIN_GAP_BPS} bps.</b> Pick the best of several pools and one is always
          slightly better by chance. Smaller gaps are treated as noise and cost $0; above the margin the whole gap counts.
        </li>
      </ul>
      <p className="note">
        <b>SOL fills are not evaluated.</b> SOL trades so often (100+ swaps a second) that loading every pool&apos;s trades
        for {PEER_WINDOW} would take hundreds of requests, and a report spends at most {VENUE_MAX_REQUESTS} on this.
      </p>
      <p className="note">
        It is kept apart from execution cost because it compares two pools&apos; prices, not your price with the market:
        adding them would mix how well a trade was filled with where it was sent, which is only clear in hindsight.
      </p>
      <More title="Pool prices, exclusions and the request cap">
        <ul>
          <li>
            <b>Your pool&apos;s price</b> is the same-pool peer median its execution cost is measured against. <b>Every other pool&apos;s price</b> is the median of other traders&apos; trades within{" "}
            {PEER_WINDOW}, converted into your pool&apos;s quote token with
            that token&apos;s median USD price in the same window. If your pool was the best, venue cost is 0.
          </li>
          <li>
            <b>Not evaluated</b>: unmeasured and set-aside fills, fills priced from other pools already, fills with no
            other pool that meets the rules above, with too few trades in your own pool, or with no price for the quote token, and fast markets, where the other pools&apos; prices
            spread more than {pct(VOLATILE_SPREAD)}. They are counted under the table, never shown as zero.
          </li>
          <li>
            <b>Request cap</b>: at most {VENUE_MAX_REQUESTS} extra CoinGecko requests per report. Fills of any token
            whose full window doesn&apos;t fit are not evaluated.
          </li>
          <li>
            <b>Not a quote</b>: a pool that traded your size over two minutes could still have moved its price on a single
            order that big.
          </li>
        </ul>
      </More>
    </>
  );
}

/* ---------- 5. Chart guide ---------- */

const GW = 56;
const GH = 32;

function ChartTopic({ uid }: { uid: string }) {
  const peer = TIER_COLOR["same-pool-peers"];
  const hatchId = `m-hatch-${uid}`;
  const keys: { glyph: ReactNode; name: string; text: ReactNode }[] = [
    {
      name: "Measured",
      glyph: <circle cx={GW / 2} cy={GH / 2} r={8} fill={peer} />,
      text: "One solid mark per swap leg priced against a reliable benchmark. Counted in the total.",
    },
    {
      name: "Set aside",
      glyph: (
        <circle
          cx={GW / 2}
          cy={GH / 2}
          r={8}
          fill={`url(#${hatchId})`}
          stroke={peer}
          strokeOpacity={SET_ASIDE_OUTLINE_OPACITY}
          strokeDasharray="2 2"
        />
      ),
      text: "Hatched, dashed mark: priced against an unreliable benchmark, not counted. The Set aside card hides or shows them.",
    },
    {
      name: "Benchmark",
      glyph: <line x1={4} x2={GW - 4} y1={GH / 2} y2={GH / 2} stroke="var(--ink)" strokeWidth={1.75} />,
      text: "The 0 bps line: what other traders paid at that moment. Above it is worse execution, below it better, for buys and sells alike.",
    },
    {
      name: "Selected",
      glyph: (
        <>
          <line x1={4} x2={GW - 4} y1={GH - 6} y2={GH - 6} stroke="var(--ink)" strokeWidth={1.75} />
          <line x1={GW / 2} x2={GW / 2} y1={GH - 6} y2={10} stroke="var(--accent)" strokeWidth={2.5} />
          <circle cx={GW / 2} cy={GH - 6} r={3} fill="var(--accent)" />
          <circle cx={GW / 2} cy={10} r={9} fill="none" stroke="var(--accent)" strokeWidth={1.5} strokeOpacity={0.6} />
          <circle cx={GW / 2} cy={10} r={5} fill="var(--accent)" stroke="var(--night)" strokeWidth={1.5} />
        </>
      ),
      text: "Pink is the selection alone: the chosen fill and its distance from the benchmark.",
    },
    {
      name: "Unmeasured",
      glyph: (
        <>
          <line x1={4} x2={GW - 4} y1={GH / 2} y2={GH / 2} stroke="var(--line-strong)" />
          <line x1={GW / 2} x2={GW / 2} y1={GH / 2 - 8} y2={GH / 2 + 8} stroke={TIER_COLOR.unmeasured} strokeWidth={2} />
        </>
      ),
      text: "No benchmark, so no bps: a tick in the “No benchmark” row under the time axis.",
    },
    {
      name: "Outlier",
      glyph: (
        <>
          <circle cx={GW / 2} cy={GH / 2} r={7} fill={peer} />
          <circle cx={GW / 2} cy={GH / 2} r={10} fill="none" stroke="var(--ink)" strokeOpacity={0.85} strokeWidth={1.25} />
        </>
      ),
      text: "Ivory ring: the 5 costliest measured fills (on wider screens #1 is named and the rest are numbered as in Worst fills). A ring without a number is a fill worse than every peer, or one that beat every peer.",
    },
    {
      name: "Time break",
      glyph: (
        <>
          <line x1={4} x2={GW - 4} y1={GH / 2} y2={GH / 2} stroke="color-mix(in srgb, var(--muted) 45%, var(--line-strong))" />
          <g transform={`translate(${GW / 2} ${GH / 2})`}>
            <rect x={-2.5} y={-5} width={5} height={10} fill="var(--night)" />
            <line x1={-4.5} y1={4} x2={-0.5} y2={-4} stroke="var(--ink-2)" strokeWidth={1.5} />
            <line x1={0.5} y1={4} x2={4.5} y2={-4} stroke="var(--ink-2)" strokeWidth={1.5} />
          </g>
        </>
      ),
      text: "Two consecutive fills more than an hour apart.",
    },
  ];
  return (
    <>
      <p className="sub">One mark per priced swap leg, in time order, by slippage against its benchmark.</p>
      <svg width={0} height={0} aria-hidden style={{ position: "absolute" }}>
        <defs>
          <pattern id={hatchId} width={4} height={4} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1={0} y1={0} x2={0} y2={4} stroke={peer} strokeOpacity={SET_ASIDE_STROKE_OPACITY} strokeWidth={1.2} />
          </pattern>
        </defs>
      </svg>
      <ul className="key" aria-label="Chart key">
        {keys.map((k) => (
          <li key={k.name}>
            <svg width={GW} height={GH} viewBox={`0 0 ${GW} ${GH}`} aria-hidden className="glyph">
              {k.glyph}
            </svg>
            <span>
              <b>{k.name}</b>
              <span className="d">{k.text}</span>
            </span>
          </li>
        ))}
      </ul>
      <ul className="facts">
        <li>
          <b>Mark size</b>: area is trade size.
        </li>
        <li>
          <b>Colour</b>: the benchmark source.{" "}
          {(["same-pool-peers", "same-pool-candle", "cross-pool-peers"] as const).map((k) => (
            <span className="src" key={k}>
              <Swatch $bg={TIER_COLOR[k]} $round />
              {TIER_LABEL[k]}
            </span>
          ))}
        </li>
        <li>
          <b>Vertical axis</b>: slippage in bps on a symmetric log scale, so a launch-stage fill thousands of bps out
          and a 5 bps fill on a liquid pool fit on one chart.
        </li>
        <li>
          <b>Time axis</b>: fills in time order (UTC), each in an equal slot so bursts of trading stay readable. Equal
          spacing is not equal time.
        </li>
      </ul>
      <More title="Inspecting a fill">
        <ul>
          <li>
            Hover over a mark to preview it; click or tap it to open its details. On a keyboard, focus the chart, step
            through fills in execution order with the arrow keys, and press Enter to open one. Escape closes the details.
          </li>
          <li>
            The selected fill turns pink, with its distance from the benchmark drawn in, and its details open beside the
            chart: fill and benchmark price, peer count, cost and its Solscan link.
          </li>
        </ul>
      </More>
    </>
  );
}

/* ---------- styles ---------- */

const Panel = styled.details`
  scroll-margin-top: 16px;
  > summary {
    list-style: none;
    cursor: pointer;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 20px;
    border-bottom: 1px solid var(--line-strong);
  }
  > summary::-webkit-details-marker {
    display: none;
  }
  .titles {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .hint {
    color: var(--ink-2);
    font-size: 15px;
  }
  .toggle {
    flex: none;
    margin-top: 6px;
    font-family: var(--font-mono);
    font-size: 20px;
    line-height: 1;
    color: var(--muted);
    transition: color 150ms var(--ease);
  }
  .toggle::before {
    content: "+";
  }
  &[open] .toggle::before {
    content: "−";
  }
  @media (hover: hover) and (pointer: fine) {
    > summary:hover .toggle {
      color: var(--ink);
    }
  }
`;

const Body = styled.div`
  --rail: clamp(200px, 22%, 280px);
  font-size: 15px;
  line-height: 1.55;
  color: var(--ink-2);

  .topics {
    display: grid;
    grid-template-columns: var(--rail) minmax(0, 1fr);
    gap: 0 clamp(24px, 3vw, 48px);
    padding-top: 28px;
  }

  /* Desktop topic list: plain text, the active topic in pink beside a pink bar. */
  .rail {
    list-style: none;
    margin: 0;
    padding: 0;
    align-self: start;
  }
  .rail button {
    position: relative;
    display: block;
    width: 100%;
    min-height: 44px;
    padding: 9px 12px 9px 18px;
    background: none;
    border: 0;
    border-radius: 0;
    text-align: left;
    color: var(--ink-2);
    font: inherit;
    font-size: 16px;
    font-weight: 500;
    cursor: pointer;
    transition: color 150ms var(--ease);
  }
  .rail button[aria-current="true"] {
    color: var(--accent);
  }
  .rail button[aria-current="true"]::before {
    content: "";
    position: absolute;
    left: 0;
    top: 8px;
    bottom: 8px;
    width: 3px;
    background: var(--accent);
  }
  .rail button:focus-visible {
    outline-offset: -2px;
  }
  @media (hover: hover) and (pointer: fine) {
    .rail button:not([aria-current="true"]):hover {
      color: var(--ink);
    }
  }

  .acc {
    display: none;
  }
  .panel {
    display: none;
    min-width: 0;
  }
  .panel.on {
    display: block;
  }
  .panel h3 {
    margin: 0;
    color: var(--ink);
    font-family: var(--font-display);
    font-size: clamp(20px, 0.8vw + 14px, 26px);
    font-weight: 700;
    letter-spacing: -0.02em;
    line-height: 1.15;
    width: fit-content;
    max-width: 100%;
    scroll-margin-top: 16px;
  }
  .panel h3:focus {
    outline: none;
  }
  .panel h3:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 4px;
  }
  .sub {
    margin: 8px 0 0;
    color: var(--ink-2);
  }
  b {
    color: var(--ink);
    font-weight: 600;
  }
  .num {
    font-variant-numeric: tabular-nums;
  }
  .u {
    color: var(--muted);
    font-size: 13.5px;
  }
  .u.block {
    display: block;
  }

  /* Short rule tables: thin dividers, the reference or condition in ivory, the rule beside it. */
  table.rules {
    width: 100%;
    margin-top: 18px;
    border-collapse: collapse;
  }
  .rules th,
  .rules td {
    text-align: left;
    vertical-align: baseline;
    padding: 12px 16px 12px 0;
    border-bottom: 1px solid var(--line);
  }
  .rules thead th {
    padding-top: 0;
    padding-bottom: 10px;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink-2);
    white-space: nowrap;
    border-bottom-color: var(--line-strong);
  }
  .rules tbody th {
    color: var(--ink);
    font-weight: 600;
  }
  .rules td:last-child,
  .rules th:last-child {
    padding-right: 0;
  }
  .rules .p {
    width: 88px;
    color: var(--ink);
    font-weight: 600;
  }
  .prio .name {
    width: 28%;
  }
  .sides .name {
    width: 88px;
  }
  .cond .name {
    width: 30%;
  }
  h4 {
    margin: 26px 0 8px;
    font-size: 16px;
    font-weight: 600;
  }
  .plain {
    margin: 0;
    padding-left: 18px;
    max-width: 75ch;
    font-size: 15px;
    color: var(--ink-2);
  }
  .plain li + li {
    margin-top: 8px;
  }
  .plain b {
    color: var(--ink);
    font-weight: 600;
  }
  .note {
    margin: 12px 0 0;
    max-width: 75ch;
  }

  /* A worked example from the report: a flat raised plate. */
  .example {
    margin: 20px 0 0;
    padding: 16px 18px;
    background: var(--surface);
    border: 1px solid var(--line);
  }
  figcaption,
  .figcap {
    margin: 0 0 10px;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink-2);
  }
  .example dl {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, auto));
    gap: 12px 28px;
    margin: 0;
  }
  .example dt {
    font-size: 13px;
    color: var(--muted);
  }
  .example dd {
    margin: 2px 0 0;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .example .big {
    font-size: 20px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  .cases {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .cases li {
    padding: 12px 0;
    border-top: 1px solid var(--line);
  }
  .cases li:first-child {
    border-top: 0;
    padding-top: 0;
  }
  .cases li:last-child {
    padding-bottom: 0;
  }
  .case-h {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 6px;
    margin: 0;
    color: var(--muted);
  }
  .case-h .u {
    margin-left: 4px;
  }
  .case {
    color: var(--ink);
    font-weight: 600;
  }
  .case.alert {
    color: var(--alert);
  }
  .case-t {
    margin: 4px 0 0;
    max-width: 80ch;
  }
  /* A signed amount never breaks between its sign and its digits. */
  .case-t .num {
    white-space: nowrap;
  }

  /* Technical detail, behind a named disclosure. */
  .more {
    margin-top: 18px;
  }
  .more > summary {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    list-style: none;
    cursor: pointer;
    color: var(--ink);
    font-weight: 600;
    font-size: 16px;
  }
  .more > summary::-webkit-details-marker {
    display: none;
  }
  .more .chev {
    color: var(--muted);
    transition: transform 150ms var(--ease);
  }
  .more[open] .chev {
    transform: rotate(90deg);
    color: var(--accent);
  }
  .more-body {
    padding: 2px 0 4px 22px;
    max-width: 78ch;
  }
  .more-body ul {
    margin: 0;
    padding-left: 18px;
  }
  .more-body li {
    margin-bottom: 8px;
  }
  .more-body li li {
    margin: 4px 0 0;
  }

  /* Chart key: glyphs drawn with the chart's own marks. */
  .key {
    list-style: none;
    margin: 18px 0 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0 32px;
  }
  .key li {
    display: grid;
    grid-template-columns: ${GW}px minmax(0, 1fr);
    gap: 14px;
    align-items: start;
    padding: 10px 0;
    border-bottom: 1px solid var(--line);
  }
  .key .glyph {
    display: block;
    overflow: visible;
  }
  .key .d {
    display: block;
    font-size: 14px;
  }
  .facts {
    margin: 16px 0 0;
    padding-left: 18px;
    max-width: 82ch;
  }
  .facts li {
    margin-bottom: 6px;
  }
  .src {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-right: 14px;
    white-space: nowrap;
  }

  /* Report-specific notes, shared by every topic. */
  .report {
    display: grid;
    grid-template-columns: var(--rail) minmax(0, 1fr);
    gap: 8px clamp(24px, 3vw, 48px);
    margin-top: 32px;
    padding-top: 18px;
    border-top: 1px solid var(--line-strong);
  }
  .report h3 {
    margin: 0;
    color: var(--ink);
    font-size: 16px;
    font-weight: 700;
  }
  .report ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
    gap: 12px 24px;
  }
  .report li {
    color: var(--ink);
    padding-left: 16px;
    border-left: 2px solid var(--line-strong);
  }

  @media (max-width: 1023px) {
    .example dl {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .key {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  /* Narrow: the same topics as single-open accordions. */
  @media (max-width: 719px) {
    .topics {
      display: block;
      padding-top: 0;
    }
    .rail {
      display: none;
    }
    .acc {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      width: 100%;
      min-height: 56px;
      padding: 12px 0;
      background: none;
      border: 0;
      border-bottom: 1px solid var(--line);
      border-radius: 0;
      color: var(--ink);
      font: inherit;
      font-size: 17px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
    }
    .acc[aria-expanded="true"] {
      color: var(--accent);
      border-bottom-color: transparent;
    }
    .acc .chev {
      flex: none;
      color: var(--muted);
      transform: rotate(90deg);
      transition: transform 150ms var(--ease);
    }
    .acc[aria-expanded="true"] .chev {
      transform: rotate(-90deg);
      color: var(--accent);
    }
    .acc:focus-visible {
      outline-offset: -2px;
    }
    .collapsed .panel.on {
      display: none;
    }
    .panel.on {
      padding: 0 0 22px;
      border-bottom: 1px solid var(--line);
    }
    .panel h3 {
      font-size: 19px;
    }

    /* Rule tables stack: priority and name on one line, the rule beneath. */
    .rules thead {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
    .rules tr {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      padding: 12px 0;
      border-bottom: 1px solid var(--line);
    }
    .rules tbody tr:first-child {
      border-top: 1px solid var(--line-strong);
    }
    .rules th,
    .rules td {
      width: auto !important;
      padding: 0;
      border: 0;
    }
    .prio tr {
      grid-template-columns: 36px minmax(0, 1fr);
    }
    .prio .rule {
      grid-column: 2;
    }
    .sides td.rule::before {
      color: var(--muted);
      font-size: 13px;
      margin-right: 6px;
    }
    .sides td.rule:nth-of-type(1)::before {
      content: "Cost:";
    }
    .sides td.rule:nth-of-type(2)::before {
      content: "Improvement:";
    }
    .example {
      padding: 14px;
    }
    .example dl {
      grid-template-columns: minmax(0, 1fr);
      gap: 10px;
    }
    .example + table.rules {
      margin-top: 22px;
    }
    .case-h .u {
      flex-basis: 100%;
      margin-left: 0;
    }
    .more-body {
      padding-left: 0;
    }
    .report {
      grid-template-columns: minmax(0, 1fr);
      margin-top: 24px;
    }

  }
`;
