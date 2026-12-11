"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import styled, { keyframes } from "styled-components";
import { short } from "@/lib/format";
import type { MeasuredFill, Report, UnmeasuredFill, UnreliableFill } from "@/lib/engine/types";
import { DEFAULT_DEMO, DEMO_WALLETS } from "@/lib/demo";
import type { ReportPayload } from "@/lib/tokens";
import { FillPlot } from "./FillPlot";
import { Methodology } from "./Methodology";
import { Paper, Receipt } from "./Receipt";
import { Backdrop } from "./Backdrop";
import { Attribution, Section, TokenImages } from "./shared";
import { BucketTable, SetAsideFills, UnmeasuredFills, WorstFills } from "./Tables";
import { GlobalStyle } from "./theme";

type State =
  | { kind: "idle" }
  | { kind: "loading"; wallet: string }
  | { kind: "error"; message: string }
  | { kind: "done"; report: ReportPayload };

/** How many of the costliest fills get the outlier treatment (alert colour, numbered marks). */
const HOT = 5;
const NO_IMAGES: Record<string, string> = {};

export function App({ initialWallet, demo }: { initialWallet: string; demo: boolean }) {
  const [wallet, setWallet] = useState(initialWallet);
  const [state, setState] = useState<State>({ kind: "idle" });
  const [active, setActive] = useState(initialWallet);
  const started = useRef(false);

  const run = useCallback(
    async (w: string) => {
      const addr = w.trim();
      if (!addr) return;
      setWallet(addr);
      setActive(addr);
      setState({ kind: "loading", wallet: addr });
      const url = new URL(window.location.href);
      url.searchParams.set("wallet", addr);
      window.history.replaceState(null, "", url);
      try {
        const res = await fetch(`/api/report?wallet=${encodeURIComponent(addr)}${demo ? "&demo=1" : ""}`);
        const body = await res.json();
        if (!res.ok) setState({ kind: "error", message: body.error ?? `Request failed (${res.status})` });
        else setState({ kind: "done", report: body as ReportPayload });
      } catch {
        setState({ kind: "error", message: "Couldn't reach the server. Check your connection and try again." });
      }
    },
    [demo],
  );

  useEffect(() => {
    if (started.current) return;
    const first = initialWallet || (demo ? DEFAULT_DEMO.wallet : "");
    if (first) {
      started.current = true;
      void run(first);
    }
  }, [initialWallet, demo, run]);

  return (
    <>
      <GlobalStyle />
      <Backdrop />
      <Shell>
        <Top>
          <div className="brand">
            <h1>Hidden Slippage</h1>
            <p>
              The cost your DEX receipt never shows. Paste a Solana wallet: we rebuild its swaps from the last 7 days
              and compare each fill with what everyone else in the same pool was paying at that moment.
            </p>
          </div>
          <Form
            onSubmit={(e) => {
              e.preventDefault();
              void run(wallet);
            }}
          >
            <label htmlFor="wallet">Solana wallet address</label>
            <div className="row">
              <input
                id="wallet"
                value={wallet}
                onChange={(e) => setWallet(e.target.value)}
                placeholder="e.g. 76xX3nW3e5KWvZW38f67bh8Jo2ufYGg9xgdHiuMvCz8j"
                spellCheck={false}
                autoComplete="off"
              />
              <Button type="submit" disabled={state.kind === "loading" || !wallet.trim()}>
                {state.kind === "loading" ? "Analyzing…" : "Analyze wallet"}
              </Button>
            </div>
          </Form>
        </Top>

        <Picker aria-label={demo ? "Recorded demo wallets" : "Example wallets"}>
          <div className="head">
            {demo ? (
              <>
                <b>Offline demo.</b>{" "}
                <span>
                  Replayed from CoinGecko responses recorded earlier; no live API calls, only these wallets.{" "}
                  <a href="/">Switch to live mode</a>
                </span>
              </>
            ) : (
              <span>
                No wallet handy? Try one of these, or open the{" "}
                <a href={`/?demo=1&wallet=${DEFAULT_DEMO.wallet}`}>offline demo</a>.
              </span>
            )}
          </div>
          <ul>
            {DEMO_WALLETS.map((d) => (
              <li key={d.wallet}>
                <button
                  type="button"
                  aria-pressed={active === d.wallet}
                  onClick={() => void run(d.wallet)}
                  disabled={state.kind === "loading"}
                >
                  <span className="label">{d.label}</span>
                  <span className="blurb">{d.blurb}</span>
                  <span className="addr num">{short(d.wallet)}</span>
                </button>
              </li>
            ))}
          </ul>
          {DEMO_WALLETS.find((d) => d.wallet === active) && (
            <p className="active-blurb">{DEMO_WALLETS.find((d) => d.wallet === active)!.blurb}</p>
          )}
        </Picker>

        {state.kind === "loading" && <LoadingView wallet={state.wallet} demo={demo} />}
        {state.kind === "error" && (
          <Notice role="alert">
            <b>Couldn&apos;t build the report.</b> {state.message}
          </Notice>
        )}
        {state.kind === "done" && (
          <TokenImages.Provider value={state.report.tokenImages ?? NO_IMAGES}>
            <ReportView report={state.report} />
          </TokenImages.Provider>
        )}

        <Footer>
          <span>
            Market data from{" "}
            <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
              CoinGecko
            </a>{" "}
            onchain DEX API (GeckoTerminal).
          </span>
          <span>Built for the CoinGecko Long Tail hackathon. Not financial advice.</span>
        </Footer>
      </Shell>
    </>
  );
}

function LoadingView({ wallet, demo }: { wallet: string; demo: boolean }) {
  return (
    <Hero aria-live="polite" aria-busy="true">
      <Paper aria-label="Statement loading">
        <Skeleton>
          <p>
            {demo
              ? `Replaying the recorded run for ${short(wallet)}…`
              : `Pulling swaps for ${short(wallet)}, then every other trade in the same pools (and, where needed, other pools) around each fill. Usually 10–40 seconds for an active wallet.`}
          </p>
          {[72, 58, 64, 50, 66].map((w, i) => (
            <span key={i} style={{ width: `${w}%` }} />
          ))}
          <span className="big" />
        </Skeleton>
      </Paper>
      <div />
    </Hero>
  );
}

function ReportView({ report }: { report: Report }) {
  const t = report.totals;
  if (t.fills === 0) {
    return (
      <Notice>
        <b>No swaps found.</b> CoinGecko has no DEX swaps for {short(report.wallet)} in the last 7 days. Check the
        address, or try a wallet that trades more often. <Attribution />
      </Notice>
    );
  }
  const measured = report.fills.filter((f): f is MeasuredFill => f.status === "measured");
  const worst = [...measured].sort((a, b) => b.costUsd - a.costUsd).slice(0, 15);
  const hot = worst.slice(0, HOT).filter((f) => f.costUsd > 0);
  const worstRank = new Map(hot.map((f, i) => [f.id, i + 1]));
  const unmeasured = report.fills.filter((f): f is UnmeasuredFill => f.status === "unmeasured");
  const unreliable = report.fills
    .filter((f): f is UnreliableFill => f.status === "unreliable")
    .sort((a, b) => Math.abs(b.costUsd) - Math.abs(a.costUsd));
  const showSetAside = unreliable.length > 0;

  return (
    <>
      <Hero>
        <Receipt report={report} />
        <PlotPanel aria-labelledby="plot-title">
          <header>
            <h2 id="plot-title">Every fill against the market</h2>
            <p>
              One mark per swap leg. Above the line you paid more than other traders in the same moment; below it you
              paid less.
            </p>
          </header>
          <FillPlot report={report} worstRank={worstRank} />
        </PlotPanel>
      </Hero>

      {worst.length > 0 && (
        <Section aria-labelledby="worst-title">
          <header>
            <h2 id="worst-title">Worst fills</h2>
            <p className="lede">
              The {worst.length} measured fills that cost the most. Prices are quote tokens per base token.
            </p>
          </header>
          <WorstFills fills={worst} outlierRanks={hot.length} />
          <SectionFoot>
            <Attribution />
          </SectionFoot>
        </Section>
      )}

      <Split>
        <Section aria-labelledby="token-title">
          <header>
            <h2 id="token-title">By token</h2>
          </header>
          <BucketTable buckets={report.byToken} showFast={showSetAside} name="Token" plural="tokens" tokens />
          <SectionFoot>
            <Attribution />
          </SectionFoot>
        </Section>
        <Section aria-labelledby="dex-title">
          <header>
            <h2 id="dex-title">By DEX</h2>
          </header>
          <BucketTable buckets={report.byDex} showFast={showSetAside} name="DEX" plural="DEXes" />
          <SectionFoot>
            <Attribution />
          </SectionFoot>
        </Section>
      </Split>

      {(unreliable.length > 0 || unmeasured.length > 0) && (
        <Section aria-labelledby="left-out-title">
          <header>
            <h2 id="left-out-title">Fills left out of the total</h2>
            <p className="lede">Shown in full, never counted as zero. The rules are in the methodology.</p>
          </header>
          {unreliable.length > 0 && (
            <Drawer>
              <summary>
                <span className="title">
                  Set aside: unreliable benchmark <span className="num">({unreliable.length})</span>
                </span>
                <span className="hint">Priced, not counted. The gap mostly measures when you traded, not how well.</span>
              </summary>
              <SetAsideFills fills={unreliable} />
              <SectionFoot>
                <Attribution />
              </SectionFoot>
            </Drawer>
          )}
          {unmeasured.length > 0 && (
            <Drawer>
              <summary>
                <span className="title">
                  Unmeasured <span className="num">({unmeasured.length})</span>
                </span>
                <span className="hint">No honest reference price, so no slippage figure.</span>
              </summary>
              <UnmeasuredFills fills={unmeasured} />
              <SectionFoot>
                <Attribution />
              </SectionFoot>
            </Drawer>
          )}
        </Section>
      )}

      <Section aria-labelledby="method-title">
        <Methodology notes={report.notes} />
      </Section>
    </>
  );
}

/* ---------- styles ---------- */

const Shell = styled.main`
  max-width: var(--wrap);
  margin: 0 auto;
  padding: clamp(20px, 3vw, 36px) var(--gutter) 48px;
`;

const Top = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
  gap: 16px 48px;
  align-items: end;
  padding-bottom: 20px;
  .brand h1 {
    margin: 0 0 6px;
    font-size: clamp(22px, 1.2vw + 16px, 28px);
    font-weight: 600;
    letter-spacing: -0.03em;
    line-height: 1.1;
  }
  .brand p {
    margin: 0;
    color: var(--ink-2);
    font-size: 15px;
    max-width: 58ch;
  }
  @media (max-width: 599px) {
    padding-bottom: 14px;
    .brand p {
      font-size: 14px;
    }
  }
  @media (max-width: 899px) {
    grid-template-columns: 1fr;
  }
`;

const Form = styled.form`
  label {
    display: block;
    font-size: 13px;
    color: var(--muted);
    margin-bottom: 6px;
  }
  .row {
    display: flex;
    gap: 8px;
  }
  input {
    flex: 1;
    min-width: 0;
    height: 44px;
    background: var(--surface);
    border: 1px solid var(--line-strong);
    border-radius: var(--r-sm);
    color: var(--ink);
    font: 14px var(--font-mono);
    padding: 0 12px;
    transition: border-color 140ms var(--ease), box-shadow 140ms var(--ease);
  }
  input::placeholder {
    color: #6d6a63;
  }
  input:focus-visible {
    outline: none;
    border-color: var(--focus);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--focus) 25%, transparent);
  }
  @media (max-width: 359px) {
    .row {
      flex-direction: column;
    }
  }
`;

const Button = styled.button`
  height: 44px;
  padding: 0 22px;
  border: 0;
  border-radius: var(--r-sm);
  background: var(--ink);
  color: var(--bg);
  font: 600 15px var(--font-sans);
  cursor: pointer;
  white-space: nowrap;
  transition: transform 150ms var(--ease), background-color 150ms var(--ease);
  @media (hover: hover) and (pointer: fine) {
    &:hover:not(:disabled) {
      background: #fff;
      transform: translateY(-1px);
    }
  }
  &:active:not(:disabled) {
    transform: translateY(1px) scale(0.985);
    transition-duration: 90ms;
  }
  &:disabled {
    opacity: 0.45;
    cursor: default;
  }
`;

const Picker = styled.nav`
  border-top: 1px solid var(--line);
  padding: 14px 0 0;
  .head {
    font-size: 14px;
    color: var(--ink-2);
    margin-bottom: 10px;
  }
  .head b {
    color: var(--ink);
    font-weight: 600;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  button {
    width: 100%;
    height: 100%;
    min-height: 44px;
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 2px 12px;
    text-align: left;
    padding: 10px 12px;
    background: transparent;
    color: var(--ink);
    border: 1px solid var(--line);
    border-radius: var(--r-sm);
    font: inherit;
    cursor: pointer;
    transition: border-color 150ms var(--ease), background-color 150ms var(--ease), transform 150ms var(--ease);
  }
  @media (hover: hover) and (pointer: fine) {
    button:hover:not(:disabled) {
      border-color: var(--line-strong);
      background: var(--surface);
      transform: translateY(-1px);
    }
  }
  button:active:not(:disabled) {
    transform: translateY(1px) scale(0.985);
  }
  button:disabled {
    cursor: progress;
  }
  button[aria-pressed="true"] {
    border-color: var(--ink-2);
    background: var(--surface);
  }
  .label {
    font-size: 15px;
    font-weight: 600;
  }
  .addr {
    font-size: 13px;
    color: var(--muted);
    align-self: baseline;
  }
  .blurb {
    grid-column: 1 / -1;
    font-size: 13px;
    line-height: 1.45;
    color: var(--muted);
  }
  .active-blurb {
    display: none;
  }
  @media (max-width: 899px) {
    ul {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    li {
      flex: 1 1 auto;
    }
    button {
      display: flex;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 8px 12px;
    }
    .label {
      font-size: 14px;
    }
    .blurb,
    .addr {
      display: none;
    }
    .active-blurb {
      display: block;
      margin: 8px 0 0;
      font-size: 13px;
      color: var(--muted);
    }
  }
`;

const Hero = styled.div`
  display: grid;
  grid-template-columns: minmax(340px, 440px) minmax(0, 1fr);
  gap: clamp(24px, 3.5vw, 48px);
  align-items: start;
  padding-top: clamp(24px, 3vw, 36px);
  @media (max-width: 959px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

const PlotPanel = styled.section`
  min-width: 0;
  > header {
    margin-bottom: 14px;
  }
  h2 {
    margin: 0 0 4px;
    font-size: clamp(20px, 1.6vw + 12px, 26px);
    font-weight: 600;
    letter-spacing: -0.02em;
    line-height: 1.2;
  }
  header p {
    margin: 0;
    color: var(--ink-2);
    font-size: 15px;
    max-width: 62ch;
  }
`;

const Split = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: clamp(24px, 3.5vw, 48px);
  /* Side by side only when each half can hold a 7-column bucket table without scrolling. */
  @media (max-width: 1199px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

const SectionFoot = styled.div`
  display: flex;
  justify-content: flex-end;
  padding-top: 10px;
`;

const Drawer = styled.details`
  border-bottom: 1px solid var(--line);
  summary {
    list-style: none;
    cursor: pointer;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 16px;
    padding: 16px 0;
    min-height: 44px;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  summary::before {
    content: "+";
    font-family: var(--font-mono);
    color: var(--muted);
    width: 1ch;
  }
  &[open] summary::before {
    content: "−";
  }
  .title {
    font-size: 17px;
    font-weight: 600;
  }
  .hint {
    color: var(--muted);
    font-size: 14px;
    flex-basis: 100%;
    padding-left: calc(1ch + 16px);
  }
  @media (min-width: 720px) {
    .hint {
      flex-basis: auto;
      padding-left: 0;
    }
  }
  &[open] {
    padding-bottom: 16px;
  }
`;

const Notice = styled.div`
  margin-top: 28px;
  padding: 16px 18px;
  border: 1px solid var(--line-strong);
  border-radius: var(--r-md);
  background: var(--surface);
  color: var(--ink-2);
  b {
    color: var(--ink);
  }
  &[role="alert"] {
    border-color: color-mix(in srgb, var(--alert) 55%, transparent);
  }
  p {
    margin-top: 8px;
  }
`;

const shimmer = keyframes`
  from { opacity: .45; }
  to { opacity: 1; }
`;

const Skeleton = styled.div`
  display: grid;
  gap: 12px;
  p {
    margin: 0 0 6px;
    font-size: 14px;
    color: var(--paper-muted);
  }
  span {
    height: 12px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--paper-ink) 12%, transparent);
    animation: ${shimmer} 900ms ease-in-out infinite alternate;
  }
  .big {
    margin-top: 18px;
    height: 64px;
    width: 70%;
  }
`;

const Footer = styled.footer`
  margin-top: 64px;
  padding-top: 18px;
  border-top: 1px solid var(--line);
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 6px 24px;
  font-size: 13px;
  color: var(--muted);
`;
