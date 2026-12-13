"use client";
import type { ReactNode } from "react";
import styled from "styled-components";
import { bps, short, usd } from "@/lib/format";
import type { MeasuredFill, Report, RiskItem } from "@/lib/engine/types";
import { coverage, plural, share } from "./inspect";
import { Attribution, TokenLogo, sideLabel, stamp } from "./shared";
import { openMethodology } from "./Methodology";
import { HATCH, SET_ASIDE_GRAY, setAsideOutline } from "./theme";

/** Net result in words: the headline label and the benchmark comparison. */
export function verdict(report: Report) {
  const t = report.totals;
  const none = t.measured === 0;
  const flat = !none && Math.abs(t.costUsd) < 0.005;
  const improved = !none && !flat && t.costUsd < 0;
  const headline = none ? "Net hidden cost" : improved ? "Net price improvement" : "Net hidden cost";
  const comparison =
    t.avgBps === null
      ? null
      : improved
        ? `${bps(Math.abs(t.avgBps))} better than benchmark`
        : flat
          ? "In line with the benchmark"
          : `${bps(t.avgBps)} worse than benchmark`;
  return { none, flat, improved, headline, comparison };
}

/**
 * The result, on the aubergine band: the net hidden cost in oversized type, and beside it the benchmark comparison,
 * the measured volume it covers, how much of the activity had a benchmark, and the way into one real trade. The
 * itemized statement that reconciles the total sits below the chart (Statement).
 */
export function ResultHero({
  report,
  costliest,
  inspected,
  onInspect,
}: {
  report: Report;
  costliest: MeasuredFill | null;
  /** Id of the fill currently selected on the chart, if any. */
  inspected: string | null;
  onInspect: (id: string) => void;
}) {
  const t = report.totals;
  const u = t.unreliable;
  const cov = coverage(report);
  const v = verdict(report);

  return (
    <Result aria-labelledby="headline-label" aria-describedby="headline-sub">
      <div className="amount">
        <h2 id="headline-label" className="label">
          {v.headline}
        </h2>
        {v.none ? (
          <p className="big none">Not measurable</p>
        ) : (
          <p className="big num">{usd(Math.abs(t.costUsd))}</p>
        )}
        {v.comparison && !v.none && <p className="cmp num">{v.comparison}</p>}
      </div>

      <div className="facts">
        <p id="headline-sub" className="vol">
          {v.none ? (
            `None of the ${plural(t.fills, "swap leg")} had a reliable market benchmark, so there is no cost to report. Every fill is still listed below.`
          ) : (
            <>
              On <b className="num">{usd(t.measuredNotionalUsd)}</b> of measured volume, against what other traders
              paid in the same pool at the same moment.
            </>
          )}
        </p>

        <div className="cov">
          <p className="covline num">
            <b>
              {t.measured} of {plural(t.fills, "fill")} measured
            </b>{" "}
            · <b>{share(cov.measured)}</b> of volume
          </p>
          <div className="bar" aria-hidden>
            {cov.measured > 0 && <span className="m" style={{ flexGrow: cov.measured }} />}
            {cov.setAside > 0 && <span className="s" style={{ flexGrow: cov.setAside }} />}
            {cov.unmeasured > 0 && <span className="u" style={{ flexGrow: cov.unmeasured }} />}
          </div>
          <ul className="keys num">
            <li>
              <i className="m" aria-hidden />
              Measured {usd(t.measuredNotionalUsd)}
            </li>
            {u.fills > 0 && (
              <li>
                <i className="s" aria-hidden />
                Set aside {usd(u.notionalUsd)}
              </li>
            )}
            <li>
              <i className="u" aria-hidden />
              Unmeasured {usd(t.unmeasuredNotionalUsd)}
            </li>
          </ul>
        </div>

        {costliest ? (
          <div className="go">
            <InspectButton
              type="button"
              onClick={() => onInspect(costliest.id)}
              aria-controls="fill-detail"
              aria-expanded={inspected === costliest.id}
              aria-describedby="inspect-sub"
            >
              Inspect <span className="num">{usd(costliest.costUsd)}</span> fill
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
                <path d="M5 13 13 5M6.5 5H13v6.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
              </svg>
            </InspectButton>
            <p id="inspect-sub" className="sub">
              {costliest.costUsd > 0.005 ? "Costliest measured fill" : "Least favourable measured fill"}:{" "}
              {sideLabel(costliest.side, costliest.pool.base.symbol)} on {costliest.pool.dexName},{" "}
              <span className="num">{bps(costliest.slippageBps)}</span> on a{" "}
              <span className="num">{usd(costliest.notionalUsd)}</span> trade
            </p>
          </div>
        ) : (
          <p className="sub">No measured fill to inspect. Set-aside and unmeasured fills are listed below the chart.</p>
        )}
      </div>
    </Result>
  );
}

/**
 * The itemized statement: every line that adds up to the headline total, then the notes on what was left out and
 * where the wallet pays the most per dollar. Calm, on the dark ground, below the chart.
 */
export function Statement({ report }: { report: Report }) {
  const t = report.totals;
  const u = t.unreliable;
  const v = verdict(report);
  return (
    <StatementBox aria-labelledby="reconcile-title">
      <header>
        <h2 id="reconcile-title">How the total adds up</h2>
        <p className="meta">
          <span>
            Wallet{" "}
            <a href={`https://solscan.io/account/${report.wallet}`} target="_blank" rel="noreferrer" className="mono">
              {short(report.wallet)}
            </a>
          </span>
          <span className="num">
            {stamp(report.window.from)} – {stamp(report.window.to)} UTC
          </span>
        </p>
      </header>
      <div className="cols">
        <div>
          <Lines>
            <Line label="Swap legs" qty={`${t.fills} in ${plural(t.txs, "tx", "txs")}`} amount={usd(t.notionalUsd)} />
            {u.fills > 0 && (
              <Line
                label="Less set aside"
                qty={plural(u.fills, "fill")}
                amount={usd(u.notionalUsd)}
                note="Unreliable benchmark: priced, not counted"
                dim
              />
            )}
            <Line
              label="Less unmeasured"
              qty={plural(t.unmeasured, "fill")}
              amount={usd(t.unmeasuredNotionalUsd)}
              note={t.unmeasured > 0 ? "No fair reference: left out, not counted as zero" : undefined}
              dim
            />
            <div className="rule" role="separator" />
            <Line label="Measured volume" qty={plural(t.measured, "fill")} amount={usd(t.measuredNotionalUsd)} strong />
            <Line label="Paid above market" amount={usd(t.grossCostUsd)} />
            <Line label="Price improvement" amount={t.improvementUsd > 0.005 ? `−${usd(t.improvementUsd)}` : usd(0)} />
            <div className="line sum">
              <dt>
                Net {v.improved ? "(improvement)" : "hidden cost"}
                <span className="qty num">{t.avgBps !== null ? bps(t.avgBps) : "–"}</span>
              </dt>
              <dd className="num">{v.none ? "–" : usd(t.costUsd)}</dd>
            </div>
          </Lines>
          <Apart className="num">
            Venue cost (not in total): <b>{report.venue.evaluated > 0 ? usd(report.venue.costUsd) : "–"}</b> ·{" "}
            {report.venue.evaluated} of {plural(report.venue.fills, "fill")} evaluated
          </Apart>
        </div>

        <div className="side">
          {(u.fills > 0 || t.worseThanAllPeers.fills > 0) && (
            <Notes>
              {u.fills > 0 && (
                <li>
                  <b className="num">{usd(u.costUsd)}</b> gap on {plural(u.fills, "set-aside fill")} is not in this
                  total
                  {u.byReason["fast-market"].fills > 0 && u.byReason["beats-all-peers"].fills > 0
                    ? ` (${u.byReason["fast-market"].fills} fast market, ${u.byReason["beats-all-peers"].fills} beat every peer).`
                    : u.byReason["beats-all-peers"].fills > 0
                      ? " (beat every peer)."
                      : " (fast market)."}
                </li>
              )}
              {t.worseThanAllPeers.fills > 0 && (
                <li className="alert">
                  <b className="num">{plural(t.worseThanAllPeers.fills, "fill")}</b> worse than every peer, counted in
                  full (<span className="num">{usd(t.worseThanAllPeers.costUsd)}</span>).
                </li>
              )}
            </Notes>
          )}
          <RiskLine risk={report.risk} measured={t.measured} />
          <Foot>
            <Attribution />
            <span className="num">
              {report.source?.kind === "recording"
                ? `Recorded ${stamp(report.source.recordedAt)} UTC`
                : `Generated ${stamp(report.generatedAt)} UTC`}
            </span>
            <a href="#methodology" onClick={() => openMethodology()}>
              Methodology
            </a>
          </Foot>
        </div>
      </div>
    </StatementBox>
  );
}

function Line({
  label,
  qty,
  amount,
  note,
  dim,
  strong,
}: {
  label: string;
  qty?: string;
  amount: string;
  note?: string;
  dim?: boolean;
  strong?: boolean;
}) {
  return (
    <div className={`line${dim ? " dim" : ""}${strong ? " strong" : ""}`}>
      <dt>
        {label}
        {qty && <span className="qty num">{qty}</span>}
      </dt>
      <dd className="num">{amount}</dd>
      {note && <dd className="note">{note}</dd>}
    </div>
  );
}

/** Where the wallet pays the most per dollar traded. Ranking rule lives in Methodology. */
function RiskLine({ risk, measured }: { risk: Report["risk"]; measured: number }) {
  if (measured === 0) return null;
  const row = (kind: string, plural: string, r: RiskItem | null): ReactNode => (
    <div className="risk">
      <dt>Worst {kind}</dt>
      {r ? (
        <>
          <dd>
            {kind === "token" && <TokenLogo token={{ address: r.key, symbol: r.label }} size={18} />}
            <b>{r.label}</b> <span className="num nowrap">{bps(r.avgBps)}</span>
          </dd>
          <dd className="detail num">
            {usd(r.measuredNotionalUsd)} · {r.measured} fills ·{" "}
            {r.of > 1 ? `of ${r.of} ranked ${plural}` : `only ${kind} ranked`}
          </dd>
        </>
      ) : (
        <dd className="detail">Not enough measured volume to rank</dd>
      )}
    </div>
  );
  return (
    <Risk>
      {row("DEX", "DEXes", risk.worstDex)}
      {row("token", "tokens", risk.worstToken)}
    </Risk>
  );
}

/* ---------- styles ---------- */

/** Amount on the left, everything that qualifies it on the right; one column on phones. */
export const Result = styled.section`
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: minmax(0, auto) minmax(300px, 400px);
  justify-content: start;
  align-items: end;
  column-gap: clamp(32px, 4vw, 64px);
  .label {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(26px, 1.6vw + 16px, 42px);
    font-weight: 800;
    letter-spacing: -0.035em;
    line-height: 1;
  }
  .big {
    margin: 0.04em 0 0 -0.04em;
    font-family: var(--font-display);
    font-size: clamp(84px, 11.5vw, 188px);
    font-weight: 800;
    letter-spacing: -0.065em;
    line-height: 0.86;
    white-space: nowrap;
  }
  .big.none {
    font-size: clamp(48px, 6vw, 96px);
    letter-spacing: -0.045em;
    line-height: 0.95;
    white-space: normal;
  }
  .cmp {
    margin: 0.32em 0 0;
    font-family: var(--font-display);
    font-size: clamp(22px, 1.3vw + 14px, 34px);
    font-weight: 700;
    letter-spacing: -0.03em;
    line-height: 1.05;
  }
  .facts {
    /* The header artwork measures the space to the right of this column (loom/ReportLoom.tsx). */
    anchor-name: --report-facts;
    display: grid;
    gap: 18px;
    padding-bottom: 6px;
  }
  .vol {
    margin: 0;
    font-size: 16px;
    line-height: 1.45;
    color: var(--on-hero-2);
    max-width: 38ch;
  }
  .vol b {
    color: var(--ink);
    font-weight: 600;
  }
  .covline {
    margin: 0 0 8px;
    font-size: 16px;
  }
  .covline b {
    font-weight: 600;
  }
  .bar {
    display: flex;
    gap: 2px;
    height: 8px;
  }
  .bar span {
    flex-basis: 0;
    min-width: 3px;
  }
  .m {
    background: var(--ink);
  }
  .s {
    background: ${HATCH};
    box-shadow: inset 0 0 0 1px ${setAsideOutline(SET_ASIDE_GRAY)};
  }
  .u {
    background: rgb(var(--ink-rgb) / 0.22);
  }
  .keys {
    list-style: none;
    margin: 8px 0 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 2px 16px;
    font-size: 13px;
    color: var(--on-hero-2);
  }
  .keys li {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .keys i {
    width: 9px;
    height: 9px;
  }
  .go {
    display: grid;
    gap: 8px;
    justify-items: start;
  }
  .sub {
    margin: 0;
    font-size: 13px;
    line-height: 1.45;
    color: var(--on-hero-2);
  }
  /* Room for "$96.15" or "$1,234", so the column beside it starts in one place for every amount under $10,000,
     and where the loading skeleton (Skeleton.tsx) already put it. */
  @media (min-width: 1100px) {
    .big {
      min-width: 3.18em;
    }
  }
  /* Two rows of keys fit whether or not there are set-aside fills, so the button below doesn't move on load. */
  @media (max-width: 459px) {
    .keys {
      min-height: calc(3.1em + 2px);
      align-content: flex-start;
    }
  }
  @media (max-width: 1099px) {
    grid-template-columns: minmax(0, 1fr);
    row-gap: 22px;
    .facts {
      max-width: 520px;
    }
  }
  @media (max-width: 599px) {
    .big {
      font-size: clamp(64px, 23vw, 112px);
    }
    .facts {
      gap: 16px;
    }
    .go {
      justify-items: stretch;
    }
  }
`;

const InspectButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 56px;
  padding: 0 22px 0 24px;
  border: 0;
  border-radius: 0;
  background: var(--accent);
  color: var(--accent-ink);
  font-family: var(--font-display);
  font-size: 21px;
  font-weight: 800;
  letter-spacing: -0.02em;
  cursor: pointer;
  transition:
    transform 160ms var(--ease),
    box-shadow 160ms var(--ease);
  svg {
    transition: transform 160ms var(--ease);
  }
  @media (hover: hover) and (pointer: fine) {
    &:hover {
      box-shadow: 6px 6px 0 var(--accent-ink);
      transform: translate(-2px, -2px);
    }
    &:hover svg {
      transform: translate(2px, -2px);
    }
  }
  &:active {
    transform: translate(1px, 1px);
    box-shadow: none;
    transition-duration: 80ms;
  }
  &[aria-expanded="true"] {
    box-shadow: 0 0 0 3px var(--hero), 0 0 0 5px var(--accent);
  }
  &:focus-visible {
    outline: 3px solid var(--ink);
    outline-offset: 3px;
  }
`;

export const StatementBox = styled.section`
  padding-top: clamp(48px, 6vw, 88px);
  > header {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 4px 24px;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--line-strong);
  }
  h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(26px, 1.6vw + 14px, 36px);
    font-weight: 800;
    letter-spacing: -0.035em;
    line-height: 1.05;
  }
  .meta {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 2px 18px;
    font-size: 14px;
    color: var(--muted);
  }
  .meta a {
    color: var(--ink-2);
  }
  .cols {
    display: grid;
    grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
    gap: 28px clamp(32px, 5vw, 80px);
    padding-top: 10px;
  }
  .side {
    display: grid;
    align-content: start;
    gap: 18px;
    padding-top: 12px;
  }
  @media (max-width: 899px) {
    .cols {
      grid-template-columns: minmax(0, 1fr);
    }
  }
`;

export const Lines = styled.dl`
  margin: 0;
  font-size: 15px;
  .line {
    display: grid;
    grid-template-columns: 1fr auto;
    column-gap: 16px;
    padding: 7px 0;
    border-bottom: 1px solid var(--line);
  }
  dt {
    display: flex;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
  }
  .qty {
    color: var(--muted);
    font-size: 13px;
    white-space: nowrap;
  }
  dd {
    margin: 0;
    text-align: right;
    white-space: nowrap;
  }
  .note {
    grid-column: 1 / -1;
    text-align: left;
    white-space: normal;
    font-size: 13px;
    color: var(--muted);
  }
  .dim > dt,
  .dim > dd.num {
    color: var(--ink-2);
  }
  .rule {
    border-top: 1px solid var(--line-strong);
    margin-top: -1px;
  }
  .strong > dt,
  .strong > dd {
    font-weight: 600;
  }
  .sum {
    border-bottom: 0;
    margin-top: 4px;
    padding-top: 12px;
    border-top: 2px solid var(--ink);
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 800;
    letter-spacing: -0.02em;
  }
  .sum .qty {
    font-family: var(--font-sans);
    font-weight: 500;
    letter-spacing: 0;
  }
`;

/** Under the sum, outside the list that adds up to it. */
export const Apart = styled.p`
  margin: 8px 0 0;
  padding-top: 10px;
  border-top: 1px solid var(--line);
  font-size: 14px;
  color: var(--muted);
  b {
    color: var(--ink-2);
    font-weight: 600;
  }
`;

const Notes = styled.ul`
  list-style: none;
  margin: 0;
  padding: 0 0 0 14px;
  border-left: 2px solid var(--line-strong);
  font-size: 14px;
  color: var(--ink-2);
  li + li {
    margin-top: 6px;
  }
  b {
    color: var(--ink);
    font-weight: 600;
  }
  .alert,
  .alert b {
    color: var(--alert);
  }
`;

export const Risk = styled.dl`
  margin: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px 20px;
  font-size: 15px;
  dt {
    font-size: 13px;
    color: var(--muted);
  }
  dd {
    margin: 0;
  }
  b {
    font-weight: 600;
  }
  .nowrap {
    white-space: nowrap;
  }
  .tlogo {
    margin: -2px 7px 0 0;
  }
  .detail {
    font-size: 13px;
    color: var(--muted);
  }
  @media (max-width: 380px) {
    grid-template-columns: 1fr;
  }
`;

export const Foot = styled.footer`
  padding-top: 12px;
  border-top: 1px solid var(--line);
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 16px;
  font-size: 13px;
  color: var(--muted);
`;
