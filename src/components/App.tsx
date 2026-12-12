"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import styled, { keyframes } from "styled-components";
import { short } from "@/lib/format";
import { costliestMeasured } from "./inspect";
import type { MeasuredFill, Report, UnmeasuredFill, UnreliableFill } from "@/lib/engine/types";
import { DEFAULT_DEMO, DEMO_WALLETS } from "@/lib/demo";
import type { ReportPayload } from "@/lib/tokens";
import { Plates } from "./Art";
import { FillPlot } from "./FillPlot";
import { Methodology } from "./Methodology";
import { ResultHero, Statement } from "./Receipt";
import { Attribution, Section, TokenImages, stamp } from "./shared";
import { BucketTable, SetAsideFills, UnmeasuredFills, WorstFills } from "./Tables";
import { GlobalStyle } from "./theme";

type State =
  | { kind: "idle" }
  | { kind: "loading"; wallet: string }
  | { kind: "error"; message: string }
  | { kind: "done"; report: ReportPayload };

/** How many of the costliest fills get the outlier treatment (ring, numbered marks). */
const HOT = 5;
const NO_IMAGES: Record<string, string> = {};
/** "Explore demo" opens this recorded wallet: the launch-stage example shows every state the report has. */
const EXPLORE = DEMO_WALLETS.find((d) => d.short === "Launch-stage") ?? DEFAULT_DEMO;

export function App({ initialWallet, demo: demoParam }: { initialWallet: string; demo: boolean }) {
  const [wallet, setWallet] = useState(initialWallet);
  const [state, setState] = useState<State>({ kind: "idle" });
  const [active, setActive] = useState(initialWallet);
  /** Offline (recorded) mode. Starts from ?demo=1; "Explore demo" switches it on without a page load. */
  const [demo, setDemo] = useState(demoParam);
  /** Once a report has been asked for, the landing hero gives way to the report's compact header. */
  const [compact, setCompact] = useState(false);
  const [entryOpen, setEntryOpen] = useState(false);
  const [recordedAt, setRecordedAt] = useState<number | null>(null);
  const started = useRef(false);

  const run = useCallback(
    async (w: string, offline = demo) => {
      const addr = w.trim();
      if (!addr) return;
      setWallet(addr);
      setActive(addr);
      setDemo(offline);
      setCompact(true);
      setEntryOpen(false);
      setState({ kind: "loading", wallet: addr });
      const url = new URL(window.location.href);
      url.searchParams.set("wallet", addr);
      if (offline) url.searchParams.set("demo", "1");
      else url.searchParams.delete("demo");
      window.history.replaceState(null, "", url);
      try {
        const res = await fetch(`/api/report?wallet=${encodeURIComponent(addr)}${offline ? "&demo=1" : ""}`);
        const body = await res.json();
        if (!res.ok) setState({ kind: "error", message: body.error ?? `Request failed (${res.status})` });
        else {
          const report = body as ReportPayload;
          setState({ kind: "done", report });
          setRecordedAt(report.source?.kind === "recording" ? report.source.recordedAt : null);
        }
      } catch {
        setState({ kind: "error", message: "Couldn't reach the server. Check your connection and try again." });
      }
    },
    [demo],
  );

  useEffect(() => {
    if (started.current) return;
    const first = initialWallet || (demoParam ? DEFAULT_DEMO.wallet : "");
    if (first) {
      started.current = true;
      void run(first, demoParam);
    }
  }, [initialWallet, demoParam, run]);

  const busy = state.kind === "loading";
  const activeDemo = DEMO_WALLETS.find((d) => d.wallet === active);
  const exploreDemo = () => void run(EXPLORE.wallet, true);

  const walletForm = (id: string, label: string) => (
    <Form
      onSubmit={(e) => {
        e.preventDefault();
        void run(wallet);
      }}
    >
      <label htmlFor={id}>{label}</label>
      <div className="row">
        <input
          id={id}
          value={wallet}
          onChange={(e) => setWallet(e.target.value)}
          placeholder="Solana wallet address"
          spellCheck={false}
          autoComplete="off"
        />
        <button type="submit" disabled={busy || !wallet.trim()}>
          {busy ? "Analyzing…" : "Analyze wallet"}
        </button>
      </div>
    </Form>
  );

  const header = (
    <Bar className="wrap" aria-label="Report controls">
      <div className="row1">
        {compact ? (
          <h1 className="brand">
            <a href={demo ? "/?demo=1" : "/"}>
              <Mark />
              Hidden Slippage
            </a>
          </h1>
        ) : (
          <p className="brand">
            <Mark />
            Hidden Slippage
          </p>
        )}
        {compact && (
          <span
            className={`status${demo ? "" : " live"}`}
            title={demo ? "Replayed from recorded CoinGecko responses; no live API calls" : "Live CoinGecko API"}
          >
            <i aria-hidden />
            {demo ? (
              <>
                Recorded<span className="wide num">{recordedAt ? ` · ${stamp(recordedAt)} UTC` : ""}</span>
              </>
            ) : (
              "Live"
            )}
          </span>
        )}
      </div>
      {compact && (
        <div className="row2">
          <div className="switch" role="group" aria-label={demo ? "Recorded example wallets" : "Example wallets"}>
            {DEMO_WALLETS.map((d, i) => (
              <span key={d.wallet} className="opt">
                {i > 0 && (
                  <span className="slash" aria-hidden>
                    /
                  </span>
                )}
                <button
                  type="button"
                  aria-pressed={active === d.wallet}
                  onClick={() => void run(d.wallet)}
                  disabled={busy}
                  title={d.blurb}
                >
                  {d.short}
                </button>
              </span>
            ))}
          </div>
          <button
            type="button"
            className="other"
            aria-expanded={entryOpen}
            aria-controls="wallet-entry"
            onClick={() => setEntryOpen((o) => !o)}
          >
            {activeDemo ? (
              <>
                Other<span className="wide"> wallet</span>
              </>
            ) : (
              <span className="mono">{short(active)}</span>
            )}
            <span aria-hidden>{entryOpen ? " ▴" : " ▾"}</span>
          </button>
        </div>
      )}
      {compact && entryOpen && (
        <div id="wallet-entry" className="entry">
          {walletForm("wallet", "Solana wallet address")}
          <p className="mode">
            {demo ? (
              <>
                Offline demo: only the recorded wallets work here.{" "}
                <a
                  href="/"
                  onClick={(e) => {
                    e.preventDefault();
                    setDemo(false);
                    window.history.replaceState(null, "", "/");
                  }}
                >
                  Switch to live mode
                </a>
              </>
            ) : (
              "Any Solana wallet, analyzed live from CoinGecko onchain data."
            )}
          </p>
        </div>
      )}
    </Bar>
  );

  const selectedLine = compact && (
    <p className="wrap selected">
      <b>{activeDemo ? activeDemo.label : "Your wallet"}</b> <span className="mono">{short(active)}</span>
      {activeDemo && <span className="blurb"> · {activeDemo.blurb}</span>}
    </p>
  );

  let body: ReactNode;
  if (!compact) {
    body = (
      <Band className="landing">
        <Plates variant="landing" />
        {header}
        <Landing className="wrap">
          <p className="eyebrow">Execution-quality report for Solana wallets</p>
          <h1>The cost your DEX receipt never shows.</h1>
          <p className="lede">
            See how your Solana swaps compared with the market over the last seven days. We use CoinGecko onchain data to
            benchmark each fill.
          </p>
          <div className="actions">
            <div className="demo">
              <DemoButton type="button" onClick={exploreDemo} disabled={busy}>
                Explore demo
                <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
                  <path d="M5 13 13 5M6.5 5H13v6.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
                </svg>
              </DemoButton>
              <span className="hint">Recorded launch-stage wallet, opens instantly</span>
            </div>
            <div className="or" aria-hidden>
              or
            </div>
            {walletForm("wallet-landing", "Analyze your own wallet")}
          </div>
          {state.kind === "error" && (
            <Notice role="alert" className="on-hero">
              <b>Couldn&apos;t build the report.</b> {state.message}
            </Notice>
          )}
        </Landing>
      </Band>
    );
  } else if (state.kind === "done") {
    body = (
      <TokenImages.Provider value={state.report.tokenImages ?? NO_IMAGES}>
        <ReportView key={state.report.wallet} report={state.report} header={header} selectedLine={selectedLine} />
      </TokenImages.Provider>
    );
  } else {
    body = (
      <>
        <Band className="report">
          <Plates variant="report" />
          {header}
          {selectedLine}
          <div className="wrap hero">
            {state.kind === "loading" ? (
              <LoadingView wallet={state.wallet} demo={demo} />
            ) : (
              state.kind === "error" && (
                <Notice role="alert" className="on-hero">
                  <b>Couldn&apos;t build the report.</b> {state.kind === "error" ? state.message : ""}
                </Notice>
              )
            )}
          </div>
        </Band>
      </>
    );
  }

  return (
    <>
      <GlobalStyle />
      <main>{body}</main>
      <Footer className="wrap">
        <span>
          Market data from{" "}
          <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
            CoinGecko
          </a>{" "}
          onchain DEX API (GeckoTerminal).
        </span>
        <span>Built for the CoinGecko Long Tail hackathon. Not financial advice.</span>
      </Footer>
    </>
  );
}

/** The brand mark: two offset plates, the gap between them. */
function Mark() {
  return (
    <svg className="mark" width="40" height="18" viewBox="0 0 40 18" aria-hidden>
      <path d="M14 0h26l-5 7H9z" fill="currentColor" />
      <path d="M5 11h22l-5 7H0z" fill="currentColor" />
    </svg>
  );
}

function LoadingView({ wallet, demo }: { wallet: string; demo: boolean }) {
  return (
    <Skeleton aria-live="polite" aria-busy="true">
      <p className="label">Net hidden cost</p>
      <span className="big" />
      <p className="msg">
        {demo
          ? `Replaying the recorded run for ${short(wallet)}…`
          : `Pulling swaps for ${short(wallet)}, then every other trade in the same pools (and, where needed, other pools) around each fill. Usually 10–40 seconds for an active wallet.`}
      </p>
    </Skeleton>
  );
}

function ReportView({
  report,
  header,
  selectedLine,
}: {
  report: Report;
  header: ReactNode;
  selectedLine: ReactNode;
}) {
  const t = report.totals;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState(0);
  const costliest = useMemo(() => costliestMeasured(report), [report]);
  /** Select from outside the chart (result band, table): the chart then brings the trade's details on screen. */
  const inspect = useCallback((id: string) => {
    setSelectedId(id);
    setFocusKey((k) => k + 1);
  }, []);
  if (t.fills === 0) {
    return (
      <Band className="report">
        <Plates variant="report" />
        {header}
        {selectedLine}
        <div className="wrap hero">
          <Notice className="on-hero">
            <b>No swaps found.</b> CoinGecko has no DEX swaps for {short(report.wallet)} in the last 7 days. Check the
            address, or try a wallet that trades more often. <Attribution tone="hero" />
          </Notice>
        </div>
      </Band>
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
      <Band className="report">
        <Plates variant="report" />
        {header}
        {selectedLine}
        <div className="wrap hero">
          <ResultHero report={report} costliest={costliest} inspected={selectedId} onInspect={inspect} />
        </div>
      </Band>

      <ChartBand>
        <div className="wrap">
          <FillPlot
            report={report}
            worstRank={worstRank}
            selectedId={selectedId}
            onSelect={setSelectedId}
            focusKey={focusKey}
          />
        </div>
      </ChartBand>

      <div className="wrap">
        <Statement report={report} />

        {worst.length > 0 && (
          <Section aria-labelledby="worst-title">
            <header>
              <h2 id="worst-title">Worst fills</h2>
              <p className="lede">
                The {worst.length} measured fills that cost the most. Prices are quote tokens per base token.
              </p>
            </header>
            <WorstFills fills={worst} outlierRanks={hot.length} selectedId={selectedId} onInspect={inspect} />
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
                  <span className="hint">
                    Priced, not counted. The gap mostly measures when you traded, not how well.
                  </span>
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

        <Section aria-labelledby="method-title" id="methodology-section">
          <Methodology notes={report.notes} />
        </Section>
      </div>
    </>
  );
}

/* ---------- styles ---------- */

/** Full-bleed aubergine: the landing hero, or the report's result band. */
const Band = styled.div`
  position: relative;
  overflow: clip;
  background: var(--hero);
  color: var(--ink);
  > .wrap {
    position: relative;
    z-index: 1;
  }
  &.landing {
    min-height: min(100svh, 940px);
    display: flex;
    flex-direction: column;
  }
  &.landing > .wrap {
    width: 100%;
  }
  &.report .hero {
    padding-top: clamp(18px, 2.4vw, 30px);
    padding-bottom: clamp(32px, 3.4vw, 48px);
  }
  .selected {
    margin: 10px auto 0;
    font-size: 13px;
    color: var(--on-hero-2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .selected b {
    color: var(--ink);
    font-weight: 600;
  }
  @media (max-width: 719px) {
    .selected .blurb {
      display: none;
    }
  }
  a:focus-visible,
  button:focus-visible,
  input:focus-visible {
    outline-color: var(--ink);
  }
`;

/** Brand, data status, example switcher and other-wallet entry, on the aubergine. */
const Bar = styled.header`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 24px;
  padding-top: 20px;
  .row1 {
    display: flex;
    align-items: center;
    gap: 8px 18px;
    min-width: 0;
  }
  .brand {
    margin: 0;
    display: inline-flex;
    align-items: center;
    gap: 12px;
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 800;
    letter-spacing: -0.035em;
    line-height: 1;
    white-space: nowrap;
  }
  .brand a {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    text-decoration: none;
  }
  .mark {
    flex: none;
  }
  .status {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
    font-weight: 500;
    white-space: nowrap;
  }
  .status i {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--ink);
  }
  .status.live i {
    box-shadow: 0 0 0 3px rgb(var(--ink-rgb) / 0.3);
  }
  .row2 {
    display: flex;
    align-items: center;
    gap: 8px 20px;
  }
  .switch {
    display: flex;
    align-items: center;
  }
  .opt {
    display: inline-flex;
    align-items: center;
  }
  .slash {
    padding: 0 8px;
    color: var(--on-hero-2);
    font-size: 18px;
  }
  .switch button,
  .other {
    min-height: 40px;
    padding: 0 12px;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: var(--ink);
    font: 600 16px var(--font-sans);
    letter-spacing: -0.01em;
    cursor: pointer;
    white-space: nowrap;
    transition:
      background-color 150ms var(--ease),
      color 150ms var(--ease);
  }
  .switch button[aria-pressed="true"] {
    background: var(--accent);
    color: var(--accent-ink);
  }
  @media (hover: hover) and (pointer: fine) {
    .switch button:hover:not([aria-pressed="true"]):not(:disabled),
    .other:hover {
      background: rgb(var(--ink-rgb) / 0.12);
    }
  }
  .switch button:disabled {
    cursor: progress;
  }
  .other {
    min-height: 44px;
    border-left: 1px solid var(--hero-line);
    padding-left: 20px;
    color: var(--on-hero-2);
    font-weight: 500;
  }
  .entry {
    flex-basis: 100%;
    max-width: 680px;
    padding: 8px 0 4px;
    margin-left: auto;
  }
  .mode {
    margin: 8px 0 0;
    font-size: 13px;
    color: var(--on-hero-2);
  }
  @media (max-width: 819px) {
    .row1 {
      flex-basis: 100%;
      justify-content: space-between;
    }
    .row2 {
      flex-basis: 100%;
      justify-content: space-between;
      gap: 8px;
    }
    .brand {
      font-size: 21px;
    }
    .switch button {
      padding: 0 8px;
      font-size: 15px;
    }
    .slash {
      padding: 0 2px;
    }
    .other {
      padding: 0 0 0 12px;
      font-size: 14px;
    }
    .wide {
      display: none;
    }
  }
  @media (max-width: 380px) {
    .switch button {
      padding: 0 6px;
      font-size: 14px;
    }
  }
`;

const rise = keyframes`
  from { opacity: 0; transform: translateY(18px); }
  to { opacity: 1; transform: none; }
`;

const Landing = styled.section`
  flex: 1;
  width: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding-top: clamp(40px, 6vh, 72px);
  padding-bottom: clamp(48px, 8vh, 96px);
  > * {
    animation: ${rise} 800ms var(--ease-enter) both;
  }
  > :nth-child(2) {
    animation-delay: 60ms;
  }
  > :nth-child(3) {
    animation-delay: 140ms;
  }
  > :nth-child(4) {
    animation-delay: 200ms;
  }
  .eyebrow {
    margin: 0 0 18px;
    font-size: 16px;
    font-weight: 500;
    color: var(--on-hero-2);
  }
  h1 {
    margin: 0;
    max-width: 7.3em;
    font-family: var(--font-display);
    font-size: clamp(54px, 7.4vw, 128px);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 0.9;
    text-wrap: balance;
  }
  .lede {
    margin: 28px 0 0;
    max-width: 50ch;
    font-size: 18px;
    line-height: 1.5;
    color: var(--on-hero-2);
  }
  .actions {
    margin-top: 36px;
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 16px 22px;
  }
  .demo {
    display: grid;
    gap: 8px;
  }
  .hint {
    font-size: 13px;
    color: var(--on-hero-2);
  }
  .or {
    align-self: center;
    margin-bottom: 18px;
    font-size: 14px;
    color: var(--on-hero-2);
  }
  form {
    flex: 0 1 420px;
    min-width: 0;
    padding-bottom: 25px;
  }
  @media (max-width: 899px) {
    justify-content: flex-end;
    padding-top: clamp(220px, 58vw, 380px);
    .lede {
      font-size: 16px;
      margin-top: 20px;
    }
    .actions {
      flex-direction: column;
      align-items: stretch;
      margin-top: 28px;
    }
    .or {
      display: none;
    }
    form {
      flex: none;
      padding-bottom: 0;
    }
  }
`;

const DemoButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 60px;
  padding: 0 26px 0 28px;
  border: 0;
  border-radius: 0;
  background: var(--accent);
  color: var(--accent-ink);
  font-family: var(--font-display);
  font-size: 22px;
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
    &:hover:not(:disabled) {
      box-shadow: 6px 6px 0 var(--accent-ink);
      transform: translate(-2px, -2px);
    }
    &:hover:not(:disabled) svg {
      transform: translate(2px, -2px);
    }
  }
  &:active:not(:disabled) {
    transform: translate(1px, 1px);
    box-shadow: none;
    transition-duration: 80ms;
  }
  &:disabled {
    cursor: progress;
    opacity: 0.7;
  }
`;

/** Wallet entry on the aubergine: translucent field, ivory submit. */
const Form = styled.form`
  label {
    display: block;
    font-size: 13px;
    font-weight: 500;
    color: var(--on-hero-2);
    margin-bottom: 8px;
  }
  .row {
    display: flex;
  }
  input {
    flex: 1;
    min-width: 0;
    height: 52px;
    background: rgb(var(--ink-rgb) / 0.1);
    border: 1px solid rgb(var(--ink-rgb) / 0.4);
    border-right: 0;
    border-radius: 0;
    color: var(--ink);
    font: 15px var(--font-mono);
    padding: 0 14px;
    transition:
      border-color 140ms var(--ease),
      background-color 140ms var(--ease);
  }
  input::placeholder {
    color: rgb(var(--ink-rgb) / 0.6);
    font-family: var(--font-sans);
  }
  input:focus-visible {
    outline: none;
    border-color: var(--ink);
    background: rgb(var(--ink-rgb) / 0.16);
  }
  button {
    height: 52px;
    padding: 0 20px;
    border: 1px solid var(--ink);
    border-radius: 0;
    background: var(--ink);
    color: var(--hero);
    font: 700 15px var(--font-sans);
    cursor: pointer;
    white-space: nowrap;
    transition: background-color 150ms var(--ease);
  }
  @media (hover: hover) and (pointer: fine) {
    button:hover:not(:disabled) {
      background: var(--on-hero-2);
    }
  }
  button:disabled {
    opacity: 0.55;
    cursor: default;
  }
  @media (max-width: 359px) {
    .row {
      flex-direction: column;
      gap: 8px;
    }
    input {
      border-right: 1px solid rgb(var(--ink-rgb) / 0.4);
    }
  }
`;

/** The chart on its own near-black canvas, full bleed. */
const ChartBand = styled.section`
  background: var(--night);
  padding: clamp(28px, 3vw, 40px) 0 clamp(36px, 4vw, 56px);
`;

const Split = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: clamp(24px, 3.5vw, 56px);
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
  background: var(--surface);
  color: var(--ink-2);
  max-width: 720px;
  b {
    color: var(--ink);
  }
  &.on-hero {
    border-color: rgb(var(--ink-rgb) / 0.4);
    background: rgb(0 0 0 / 0.18);
    color: var(--on-hero-2);
  }
  &.on-hero b {
    color: var(--ink);
  }
  &[role="alert"] {
    border-left: 3px solid var(--accent);
  }
`;

const shimmer = keyframes`
  from { opacity: .35; }
  to { opacity: .8; }
`;

const Skeleton = styled.div`
  display: grid;
  gap: 14px;
  justify-items: start;
  .label {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(26px, 1.6vw + 16px, 42px);
    font-weight: 800;
    letter-spacing: -0.035em;
    line-height: 1;
  }
  .big {
    display: block;
    width: min(560px, 80vw);
    height: clamp(72px, 10vw, 160px);
    background: rgb(var(--ink-rgb) / 0.18);
    animation: ${shimmer} 900ms ease-in-out infinite alternate;
  }
  .msg {
    margin: 0;
    max-width: 60ch;
    font-size: 15px;
    color: var(--on-hero-2);
  }
`;

const Footer = styled.footer`
  margin-top: 72px;
  padding-top: 18px;
  padding-bottom: 40px;
  border-top: 1px solid var(--line);
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 6px 24px;
  font-size: 13px;
  color: var(--muted);
`;
