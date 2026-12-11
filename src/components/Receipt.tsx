"use client";
import type { ReactNode } from "react";
import styled, { keyframes } from "styled-components";
import { bps, short, usd } from "@/lib/format";
import type { Report, RiskItem } from "@/lib/engine/types";
import { Attribution, TokenLogo, stamp } from "./shared";

/**
 * The hero: the report as an itemized statement, ending in the hidden-cost total.
 * Every line is a figure the engine produced; the total is the one dominant number on the page.
 */
export function Receipt({ report }: { report: Report }) {
  const t = report.totals;
  const u = t.unreliable;
  const net = t.costUsd;
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  return (
    <Paper aria-labelledby="statement-title">
      <Head>
        <div className="row">
          <h2 id="statement-title">Execution statement</h2>
          <span className="num">7 days</span>
        </div>
        <div className="row meta">
          <span>
            Wallet{" "}
            <a href={`https://solscan.io/account/${report.wallet}`} target="_blank" rel="noreferrer" className="num">
              {short(report.wallet)}
            </a>
          </span>
          <span className="num">
            {stamp(report.window.from)} – {stamp(report.window.to)} UTC
          </span>
        </div>
      </Head>

      <Lines>
        <Line label="Swap legs" qty={`${t.fills} in ${plural(t.txs, "tx", "txs")}`} amount={usd(t.notionalUsd)} />
        <Line label="Measured" qty={plural(t.measured, "fill")} amount={usd(t.measuredNotionalUsd)} />
        {u.fills > 0 && (
          <Line
            label="Set aside"
            qty={plural(u.fills, "fill")}
            amount={usd(u.notionalUsd)}
            note="Unreliable benchmark: priced, not counted"
            dim
          />
        )}
        <Line
          label="Unmeasured"
          qty={plural(t.unmeasured, "fill")}
          amount={usd(t.unmeasuredNotionalUsd)}
          note={t.unmeasured > 0 ? "No fair reference: left out, not counted as zero" : undefined}
          dim
        />
        <Rule />
        <Line label="Paid above market" amount={usd(t.grossCostUsd)} />
        <Line label="Price improvement" amount={t.improvementUsd > 0.005 ? `−${usd(t.improvementUsd)}` : usd(0)} />
      </Lines>

      <Total className="total">
        <div className="label">
          <span>Hidden cost</span>
          <span className="num">{t.avgBps !== null ? bps(t.avgBps) : "–"}</span>
        </div>
        <div className="big num" aria-describedby="total-sub">
          {usd(net)}
        </div>
        <p id="total-sub" className="sub">
          {t.measured === 0
            ? "Nothing could be measured against the market."
            : net < 0
              ? `Net price improvement across ${usd(t.measuredNotionalUsd)} of measured volume.`
              : `Net, across ${usd(t.measuredNotionalUsd)} of measured volume.`}
        </p>
      </Total>

      {(u.fills > 0 || t.worseThanAllPeers.fills > 0) && (
        <Notes>
          {u.fills > 0 && (
            <li>
              <b className="num">{usd(u.costUsd)}</b> gap on {plural(u.fills, "set-aside fill")} is not in this total
              {u.byReason["fast-market"].fills > 0 && u.byReason["beats-all-peers"].fills > 0
                ? ` (${u.byReason["fast-market"].fills} fast market, ${u.byReason["beats-all-peers"].fills} beat every peer).`
                : u.byReason["beats-all-peers"].fills > 0
                  ? " (beat every peer)."
                  : " (fast market)."}
            </li>
          )}
          {t.worseThanAllPeers.fills > 0 && (
            <li className="alert">
              <b className="num">{plural(t.worseThanAllPeers.fills, "fill")}</b> worse than every peer, counted in full (
              <span className="num">{usd(t.worseThanAllPeers.costUsd)}</span>).
            </li>
          )}
        </Notes>
      )}

      <RiskLine risk={report.risk} measured={t.measured} />

      <Foot>
        <Attribution tone="paper" />
        <span>
          {report.source?.kind === "recording"
            ? `Replayed from a recording, ${stamp(report.source.recordedAt)} UTC`
            : `Generated ${stamp(report.generatedAt)} UTC`}
        </span>
      </Foot>
    </Paper>
  );
}

function Line({
  label,
  qty,
  amount,
  note,
  dim,
}: {
  label: string;
  qty?: string;
  amount: string;
  note?: string;
  dim?: boolean;
}) {
  return (
    <div className={`line${dim ? " dim" : ""}`}>
      <dt>
        {label}
        {qty && <span className="qty num">{qty}</span>}
      </dt>
      <dd className="num">{amount}</dd>
      {note && <dd className="note">{note}</dd>}
    </div>
  );
}

function Rule() {
  return <div className="rule" role="separator" />;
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
            {usd(r.measuredNotionalUsd)} · {r.measured} fills · {r.of > 1 ? `of ${r.of} ranked ${plural}` : `only ${kind} ranked`}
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

const print = keyframes`
  from { clip-path: inset(0 0 100% 0); transform: translateY(-6px); }
  to { clip-path: inset(0 0 -20px 0); transform: none; }
`;

/** Light "paper" statement on the dark page, with a torn bottom edge. */
export const Paper = styled.section`
  --tear: 10px;
  position: relative;
  background: var(--paper);
  color: var(--paper-ink);
  padding: clamp(20px, 3vw, 28px) clamp(18px, 2.6vw, 28px) calc(clamp(20px, 3vw, 28px) + var(--tear));
  border-radius: var(--r-md) var(--r-md) 0 0;
  mask: conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% / calc(var(--tear) * 2) 100%;
  -webkit-mask: conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% / calc(var(--tear) * 2) 100%;
  animation: ${print} 700ms var(--ease-enter) both;
  display: flex;
  flex-direction: column;
  /* On a phone the total prints right under the header (statement style), so the one number is on screen one. */
  @media (max-width: 599px) {
    > dl:first-of-type {
      order: 2;
    }
    > .total {
      order: 1;
      border-top-width: 0;
      padding: 14px 0 12px;
      border-bottom: 3px double var(--paper-ink);
    }
    > ul,
    > dl:last-of-type,
    > footer {
      order: 3;
    }
  }
  a {
    color: var(--paper-ink);
  }
  .num {
    font-family: var(--font-mono);
  }
`;

const Head = styled.header`
  padding-bottom: 14px;
  border-bottom: 1px dashed var(--paper-line);
  .row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 4px 16px;
    flex-wrap: wrap;
  }
  h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    letter-spacing: -0.005em;
  }
  .row > span.num {
    font-size: 13px;
    color: var(--paper-muted);
  }
  .meta {
    margin-top: 4px;
    font-size: 13px;
    color: var(--paper-muted);
  }
`;

const Lines = styled.dl`
  margin: 0;
  padding: 10px 0 12px;
  font-size: 15px;
  .line {
    display: grid;
    grid-template-columns: 1fr auto;
    column-gap: 16px;
    padding: 5px 0;
  }
  dt {
    display: flex;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
  }
  dt::after {
    content: "";
    flex: 1;
    min-width: 12px;
    border-bottom: 1px dotted var(--paper-line);
    transform: translateY(-4px);
  }
  .qty {
    color: var(--paper-muted);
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
    color: var(--paper-muted);
  }
  .dim > dt,
  .dim > dd.num {
    color: var(--paper-muted);
  }
  .rule {
    border-top: 1px dashed var(--paper-line);
    margin: 8px 0 4px;
  }
`;

const Total = styled.div`
  border-top: 3px double var(--paper-ink);
  padding-top: 12px;
  .label {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    font-size: 15px;
    font-weight: 600;
  }
  .label .num {
    font-weight: 500;
  }
  .big {
    font-size: clamp(52px, 7vw, 84px);
    font-weight: 600;
    line-height: 1;
    letter-spacing: -0.05em;
    margin: 10px 0 8px;
    white-space: nowrap;
  }
  .sub {
    margin: 0;
    font-size: 14px;
    color: var(--paper-muted);
  }
`;

const Notes = styled.ul`
  list-style: none;
  margin: 14px 0 0;
  padding: 10px 12px;
  border: 1px solid var(--paper-line);
  border-radius: var(--r-sm);
  font-size: 14px;
  li + li {
    margin-top: 4px;
  }
  .alert {
    color: var(--alert-ink);
  }
`;

const Risk = styled.dl`
  margin: 16px 0 0;
  padding-top: 12px;
  border-top: 1px dashed var(--paper-line);
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px 20px;
  font-size: 15px;
  dt {
    font-size: 13px;
    color: var(--paper-muted);
  }
  dd {
    margin: 0;
  }
  .nowrap {
    white-space: nowrap;
  }
  .tlogo {
    --logo-ground: var(--paper);
    margin: -2px 7px 0 0;
  }
  .detail {
    font-size: 13px;
    color: var(--paper-muted);
  }
  @media (max-width: 380px) {
    grid-template-columns: 1fr;
  }
`;

const Foot = styled.footer`
  margin-top: 16px;
  padding-top: 10px;
  border-top: 1px dashed var(--paper-line);
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 16px;
  font-size: 13px;
  color: var(--paper-muted);
`;
