"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import styled, { keyframes } from "styled-components";
import { short } from "@/lib/format";
import { costliestMeasured } from "./inspect";
import type { MeasuredFill, Report, UnmeasuredFill, UnreliableFill } from "@/lib/engine/types";
import { SOLANA_ADDRESS } from "@/lib/address";
import { DEFAULT_DEMO, DEMO_WALLETS, findDemo } from "@/lib/demo";
import type { ReportPayload } from "@/lib/tokens";
import { Plates } from "./Art";
import { FillPlot } from "./FillPlot";
import { Loom } from "./loom/Loom";
import { Methodology, openMethodology } from "./Methodology";
import { ResultHero, Statement, verdict } from "./Receipt";
import { Attribution, ChartBand, PrimaryButton, Section, TokenImages, stamp } from "./shared";
import { DetailsSkeleton, HeroSkeleton, REPORT_FADE_MS, Sweep } from "./Skeleton";
import { CostBreakdown, ExcludedFills, WorstFills } from "./Tables";
import { GlobalStyle } from "./theme";
import { BetterVenues } from "./Venues";
import { ConnectButton, ConnectStatus } from "./wallet/WalletConnect";
import { useWalletConnect } from "./wallet/useWalletConnect";
import { useSheet, WALLET_PANEL_ID, WalletPanel } from "./wallet/WalletPanel";

type State =
  | { kind: "idle" }
  | { kind: "loading"; wallet: string }
  | { kind: "error"; message: string }
  | { kind: "done"; report: ReportPayload };

/** How many of the costliest fills get the outlier treatment (ring, numbered marks). */
const HOT = 5;
const BAD_ADDRESS = "That doesn't look like a Solana wallet address. Check it and try again.";
const NO_IMAGES: Record<string, string> = {};
/** "Explore demo" opens this recorded wallet: the launch-stage example shows every state the report has. */
const EXPLORE = DEMO_WALLETS.find((d) => d.short === "Launch-stage") ?? DEFAULT_DEMO;

export function App({ initialWallet, demo: demoParam }: { initialWallet: string; demo: boolean }) {
  /** A link to a report starts in its loading state, so the server sends the skeleton instead of the landing page. */
  const first = initialWallet.trim() || (demoParam ? DEFAULT_DEMO.wallet : "");
  const [wallet, setWallet] = useState(initialWallet);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [state, setState] = useState<State>(first ? { kind: "loading", wallet: first } : { kind: "idle" });
  const [active, setActive] = useState(first);
  /** Offline (recorded) mode. Starts from ?demo=1; "Explore demo" switches it on without a page load. */
  const [demo, setDemo] = useState(demoParam);
  /** Once a report has been asked for, the landing hero gives way to the report's compact header. */
  const [compact, setCompact] = useState(first !== "");
  const [entryOpen, setEntryOpen] = useState(false);
  /** The wallet panel's own field: it never starts from, or changes, the wallet of the report on screen. */
  const [draft, setDraft] = useState("");
  const [draftError, setDraftError] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const sheet = useSheet() && entryOpen;
  const [recordedAt, setRecordedAt] = useState<number | null>(null);
  const started = useRef(false);
  /** The request whose answer may be shown: starting another aborts it, so a slow answer never replaces a newer wallet. */
  const request = useRef<AbortController | null>(null);

  /** Resolves to how it ended: "done", the error shown, or null when a newer request replaced it. */
  const run = useCallback(
    async (w: string, offline = demo): Promise<"done" | { error: string } | null> => {
      const addr = w.trim();
      if (!addr) return null;
      request.current?.abort();
      const { signal } = (request.current = new AbortController());
      setWallet(addr);
      setActive(addr);
      setDemo(offline);
      setCompact(true);
      setState({ kind: "loading", wallet: addr });
      const url = new URL(window.location.href);
      url.searchParams.set("wallet", addr);
      if (offline) url.searchParams.set("demo", "1");
      else url.searchParams.delete("demo");
      window.history.replaceState(null, "", url);
      const fail = (error: string) => {
        setState({ kind: "error", message: error });
        return { error };
      };
      try {
        const res = await fetch(`/api/report?wallet=${encodeURIComponent(addr)}${offline ? "&demo=1" : ""}`, {
          signal,
        });
        const body = await res.json();
        if (signal.aborted) return null;
        if (!res.ok) return fail(body.error ?? `Request failed (${res.status})`);
        const report = body as ReportPayload;
        setState({ kind: "done", report });
        setRecordedAt(report.source?.kind === "recording" ? report.source.recordedAt : null);
        return "done";
      } catch {
        if (signal.aborted) return null;
        return fail("Couldn't reach the server. Check your connection and try again.");
      }
    },
    [demo],
  );

  useEffect(() => {
    if (started.current) return;
    if (first) {
      started.current = true;
      void run(first, demoParam);
    }
  }, [first, demoParam, run]);

  const busy = state.kind === "loading";
  /** The address in the wallet panel is the one being analyzed. */
  const pending = busy && draft.trim() === active;

  /** The next opening starts empty, unless the panel's own request is still running: it may come back with an error. */
  const closeEntry = (restoreFocus: boolean, reset = !pending) => {
    // Flushed first: the trigger can't take focus while the page behind the sheet is inert.
    flushSync(() => {
      setEntryOpen(false);
      if (reset) {
        setDraft("");
        setDraftError(null);
      }
    });
    connection.dismissNote();
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
  };
  /** Close after an answer, which can come while the visitor is elsewhere: take focus back only if closing loses it. */
  const finishEntry = () => {
    const at = document.activeElement;
    closeEntry(at === document.body || !!document.getElementById(WALLET_PANEL_ID)?.contains(at), true);
  };
  const analyzeExample = (address: string) => {
    closeEntry(false, true);
    void run(address);
  };
  /** Recorded wallets replay in demo mode; any other address switches to live mode. */
  const submitDraft = async () => {
    if (busy) return;
    connection.dismissNote();
    const address = draft.trim();
    if (!SOLANA_ADDRESS.test(address)) {
      setDraftError(address ? BAD_ADDRESS : "Paste a Solana wallet address first.");
      document.querySelector<HTMLInputElement>(`#${WALLET_PANEL_ID} input`)?.focus();
      return;
    }
    setDraftError(null);
    const result = await run(address, demo && findDemo(address) !== undefined);
    if (result === "done") finishEntry();
    else if (result) setDraftError(result.error);
  };

  /** A connected wallet always gets a live report, also from demo mode: only the example wallets are recorded. */
  const analyzeLive = (address: string) => {
    setWalletError(null);
    finishEntry();
    void run(address, false);
  };
  const connection = useWalletConnect(analyzeLive);

  const activeDemo = DEMO_WALLETS.find((d) => d.wallet === active);
  const exploreDemo = () => void run(EXPLORE.wallet, true);

  /** The landing form checks the address shape before leaving the hero, so a typo is fixed in place. */
  const walletForm = (id: string, label: string) => {
    const invalid = walletError !== null;
    return (
      <Form
        onSubmit={(e) => {
          e.preventDefault();
          if (!SOLANA_ADDRESS.test(wallet.trim())) {
            connection.dismissNote();
            setWalletError(BAD_ADDRESS);
            document.getElementById(id)?.focus();
            return;
          }
          void run(wallet);
        }}
      >
        <label htmlFor={id}>{label}</label>
        <div className="row">
          <input
            id={id}
            value={wallet}
            onChange={(e) => {
              setWallet(e.target.value);
              if (walletError) setWalletError(null);
              connection.dismissNote();
            }}
            placeholder="Solana wallet address"
            spellCheck={false}
            autoComplete="off"
            aria-invalid={invalid || undefined}
            aria-describedby={`${id}-error`}
          />
          <button type="submit" disabled={busy || !wallet.trim()}>
            {busy ? "Analyzing…" : "Analyze wallet"}
          </button>
          <ConnectButton wallet={connection} disabled={busy} onStart={() => setWalletError(null)} />
        </div>
        <div className="foot">
          <p id={`${id}-error`} className="error" aria-live="polite">
            {walletError}
          </p>
          {!invalid && (
            <ConnectStatus wallet={connection} active={active} disabled={busy} onAnalyze={analyzeLive} />
          )}
        </div>
      </Form>
    );
  };

  const header = (
    <Bar className="wrap" aria-label="Report controls">
      <div className="row1">
        {compact ? (
          <h1 className="brand">
            <a href="/">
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
                  onClick={() => analyzeExample(d.wallet)}
                  // A live report costs 60–150 CoinGecko requests even if abandoned; recorded ones switch freely.
                  disabled={busy && !demo}
                  title={d.blurb}
                >
                  {d.short}
                </button>
              </span>
            ))}
          </div>
          <button
            ref={trigger}
            type="button"
            className="other"
            aria-label={activeDemo ? "Other wallet" : `Other wallet, showing ${short(active)}`}
            aria-haspopup="dialog"
            aria-expanded={entryOpen}
            aria-controls={entryOpen ? WALLET_PANEL_ID : undefined}
            onClick={() => (entryOpen ? closeEntry(true) : setEntryOpen(true))}
            onKeyDown={(e) => {
              // The open panel is at the end of the document; Tab reaches it from here.
              if (e.key !== "Tab" || e.shiftKey || !entryOpen) return;
              e.preventDefault();
              document.querySelector<HTMLElement>(`#${WALLET_PANEL_ID} button`)?.focus();
            }}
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
        <Loom />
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
              <PrimaryButton type="button" onClick={exploreDemo} disabled={busy}>
                Explore demo
                <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
                  <path d="M5 13 13 5M6.5 5H13v6.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
                </svg>
              </PrimaryButton>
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
  } else {
    body = (
      <TokenImages.Provider value={(state.kind === "done" && state.report.tokenImages) || NO_IMAGES}>
        <ReportPage state={state} demo={demo} header={header} selectedLine={selectedLine} onExample={exploreDemo} />
      </TokenImages.Provider>
    );
  }

  return (
    <>
      <GlobalStyle />
      <main inert={sheet}>{body}</main>
      {entryOpen && (
        <WalletPanel
          trigger={trigger}
          sheet={sheet}
          demo={demo}
          draft={draft}
          error={draftError}
          busy={busy}
          pending={pending}
          active={active}
          connection={connection}
          onDraft={(value) => {
            setDraft(value);
            setDraftError(null);
            connection.dismissNote();
          }}
          onSubmit={() => void submitDraft()}
          onConnectStart={() => setDraftError(null)}
          onAnalyze={analyzeLive}
          onClose={closeEntry}
        />
      )}
      <Footer className="wrap" inert={sheet}>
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

/**
 * Everything after the landing. One band holds the header for loading, error and finished reports, so the artwork in it
 * stays mounted (and its video keeps playing) when the visitor switches wallets.
 */
function ReportPage({
  state,
  demo,
  header,
  selectedLine,
  onExample,
}: {
  state: State;
  demo: boolean;
  header: ReactNode;
  selectedLine: ReactNode;
  /** Opens the recorded launch-stage report. */
  onExample: () => void;
}) {
  const report = state.kind === "done" ? state.report : null;
  const filled = report !== null && report.totals.fills > 0 ? report : null;
  /** Belongs to one report: the next one starts with nothing selected. */
  const [selection, setSelection] = useState<{ report: Report; id: string | null; focusKey: number } | null>(null);
  const current = selection !== null && selection.report === filled ? selection : null;
  const selectedId = current?.id ?? null;
  const costliest = useMemo(() => filled && costliestMeasured(filled), [filled]);
  const select = useCallback(
    (id: string | null) => {
      if (filled)
        setSelection((s) => ({ report: filled, id, focusKey: s !== null && s.report === filled ? s.focusKey : 0 }));
    },
    [filled],
  );
  /** Select from outside the chart (result band, table): the chart then brings the trade's details on screen. */
  const inspect = useCallback(
    (id: string) => {
      if (filled)
        setSelection((s) => ({
          report: filled,
          id,
          focusKey: (s !== null && s.report === filled ? s.focusKey : 0) + 1,
        }));
    },
    [filled],
  );

  const loading = state.kind === "loading";
  /** The skeleton stays under a report that replaces it, while that fades in. */
  const [last, setLast] = useState(state);
  const [leaving, setLeaving] = useState(false);
  if (last !== state) {
    setLast(state);
    setLeaving(last.kind === "loading" && filled !== null);
  }
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setLeaving(false), REPORT_FADE_MS + 60);
    return () => clearTimeout(timer);
  }, [leaving]);
  const skeleton = loading || leaving;

  return (
    <ReportStage>
      <Band className="report">
        <Plates variant="report" open={!filled} skeleton={loading} />
        {header}
        {selectedLine}
        <div className="wrap hero">
          <div className="swap">
            {skeleton && (
              <HeroSkeleton
                key="skeleton"
                wallet={loading ? state.wallet : (filled?.wallet ?? "")}
                demo={demo}
                label={filled ? verdict(filled).headline : "Net hidden cost"}
                leaving={leaving}
              />
            )}
            {filled && (
              <FadeIn key={filled.wallet}>
                <ResultHero report={filled} costliest={costliest} inspected={selectedId} onInspect={inspect} />
              </FadeIn>
            )}
          </div>
          {state.kind === "error" && (
            <Notice role="alert" className="on-hero">
              <b>Couldn&apos;t build the report.</b> {state.message}
            </Notice>
          )}
          {report && !filled && (
            <Notice className="on-hero">
              <b>No swaps found.</b> CoinGecko has no DEX swaps for {short(report.wallet)} in the last 7 days. Check the
              address, or try a wallet that trades more often. <Attribution tone="hero" />
              <a
                className="example"
                href={`/?demo=1&wallet=${EXPLORE.wallet}`}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                  e.preventDefault();
                  onExample();
                }}
              >
                See a recorded example <span aria-hidden>→</span>
              </a>
            </Notice>
          )}
        </div>
      </Band>
      <div className="swap">
        {skeleton && <DetailsSkeleton key="skeleton" leaving={leaving} />}
        {filled && (
          <FadeIn key={filled.wallet}>
            <ReportDetails
              report={filled}
              selectedId={selectedId}
              focusKey={current?.focusKey ?? 0}
              onSelect={select}
              onInspect={inspect}
            />
          </FadeIn>
        )}
      </div>
      {skeleton && <Sweep leaving={leaving} />}
    </ReportStage>
  );
}

/** The chart and the sections under it. */
function ReportDetails({
  report,
  selectedId,
  focusKey,
  onSelect,
  onInspect,
}: {
  report: Report;
  selectedId: string | null;
  focusKey: number;
  onSelect: (id: string | null) => void;
  onInspect: (id: string) => void;
}) {
  const measured = report.fills.filter((f): f is MeasuredFill => f.status === "measured");
  const worst = [...measured].sort((a, b) => b.costUsd - a.costUsd).slice(0, 15);
  const hot = worst.slice(0, HOT).filter((f) => f.costUsd > 0);
  const worstRank = new Map(hot.map((f, i) => [f.id, i + 1]));
  const unmeasured = report.fills.filter((f): f is UnmeasuredFill => f.status === "unmeasured");
  const unreliable = report.fills
    .filter((f): f is UnreliableFill => f.status === "unreliable")
    .sort((a, b) => Math.abs(b.costUsd) - Math.abs(a.costUsd));

  return (
    <>
      <ChartBand>
        <div className="wrap">
          <FillPlot
            report={report}
            worstRank={worstRank}
            selectedId={selectedId}
            onSelect={onSelect}
            focusKey={focusKey}
          />
        </div>
      </ChartBand>

      <div className="wrap">
        <Statement report={report} />

        {worst.length > 0 && (
          <Section aria-labelledby="worst-title">
            <header className="stack">
              <h2 id="worst-title">Worst fills</h2>
              <p className="lede">Measured fills ranked by estimated cost.</p>
            </header>
            <WorstFills fills={worst} selectedId={selectedId} onSelect={onSelect} onInspect={onInspect} />
            <SectionFoot>
              <Attribution />
            </SectionFoot>
          </Section>
        )}

        <Section aria-labelledby="breakdown-title">
          <header className="stack">
            <h2 id="breakdown-title">Cost breakdown</h2>
            <p className="lede">The same measured net cost, grouped by token or trading venue.</p>
          </header>
          <CostBreakdown byToken={report.byToken} byDex={report.byDex} />
        </Section>

        <Section aria-labelledby="venues-title">
          <header className="stack">
            <h2 id="venues-title">Better venues</h2>
            <p className="lede">
              How much better the best other pool was in the same minute, among pools that traded at least your size. In
              hindsight, and not part of net cost.{" "}
              <a href="#methodology" onClick={() => openMethodology("venue")}>
                How it works
              </a>
            </p>
          </header>
          <BetterVenues venue={report.venue} />
        </Section>

        {(unreliable.length > 0 || unmeasured.length > 0) && (
          <Section aria-labelledby="excluded-title">
            <ExcludedFills fills={[...unreliable, ...unmeasured]} />
            <SectionFoot>
              <Attribution />
            </SectionFoot>
          </Section>
        )}

        <Section aria-labelledby="method-title" id="methodology-section">
          <Methodology report={report} />
        </Section>
      </div>
    </>
  );
}

/* ---------- styles ---------- */

/** Holds the report and the skeleton it replaces, one over the other. */
const ReportStage = styled.div`
  position: relative;
  isolation: isolate;
  .swap {
    position: relative;
  }
`;

const fade = keyframes`
  from { opacity: 0; }
`;

/** The report, fading in over its skeleton. Opacity only: everything is already where it belongs. */
const FadeIn = styled.div`
  position: relative;
  animation: ${fade} ${REPORT_FADE_MS}ms linear;
`;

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
  /* Above the skeleton's sweep of light. */
  &.report > header {
    z-index: 3;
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

/** Brand, data status, example switcher and the wallet panel's trigger, on the aubergine. */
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
  /* Desktop: three rows on one grid. Row 1 labels the wallet field; row 2 holds the three controls at one
     shared height; row 3 holds the demo hint and the wallet validation message, which can wrap freely. */
  .actions {
    --control-h: 52px;
    margin-top: 36px;
    display: grid;
    grid-template-columns: auto auto minmax(0, 590px);
    grid-template-rows: auto var(--control-h) auto;
    column-gap: 22px;
    row-gap: 8px;
    justify-content: start;
    align-items: start;
  }
  .demo {
    grid-column: 1;
    grid-row: 2 / 4;
    display: grid;
    grid-template-rows: subgrid;
    justify-items: start;
  }
  /* The hint wraps to the button's width rather than widening its column, so "or" stays centered between
     the controls. */
  .hint {
    contain: inline-size;
    justify-self: stretch;
    line-height: 1.45;
    font-size: 13px;
    color: var(--on-hero-2);
  }
  .or {
    grid-column: 2;
    grid-row: 2;
    align-self: center;
    font-size: 14px;
    line-height: 1;
    color: var(--on-hero-2);
  }
  form {
    grid-column: 3;
    grid-row: 1 / 4;
    display: grid;
    /* An auto column would grow to the input's intrinsic width and push the row past the margin on phones. */
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: subgrid;
    min-width: 0;
  }
  form label {
    margin-bottom: 0;
  }
  @media (max-width: 899px) {
    justify-content: flex-end;
    padding-top: clamp(220px, 58vw, 380px);
    .lede {
      font-size: 16px;
      margin-top: 20px;
    }
    /* Narrow: the demo and its hint first, then the labeled wallet form, each a full-width block. */
    .actions {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: none;
      row-gap: 28px;
      margin-top: 28px;
    }
    .demo,
    form {
      grid-column: 1;
      grid-row: auto;
      grid-template-rows: none;
      row-gap: 8px;
    }
    .demo {
      justify-items: stretch;
    }
    .hint {
      contain: none;
    }
    .or {
      display: none;
    }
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
    flex-wrap: wrap;
  }
  input {
    flex: 1;
    min-width: 0;
    height: var(--control-h, 52px);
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
  input[aria-invalid="true"] {
    border-color: var(--accent);
  }
  .error {
    margin: 0;
    font-size: 13px;
    line-height: 1.4;
    color: var(--ink);
  }
  .error:not(:empty)::before {
    content: "";
    display: inline-block;
    width: 6px;
    height: 6px;
    margin-right: 8px;
    vertical-align: 2px;
    background: var(--accent);
  }
  button {
    height: var(--control-h, 52px);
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
  /* Secondary: outlined, so the pink demo button and the solid submit keep their rank. */
  .connect,
  .wallets button {
    border-color: rgb(var(--ink-rgb) / 0.4);
    background: transparent;
    color: var(--ink);
  }
  .connect {
    margin-left: 12px;
    min-width: 148px;
  }
  @media (hover: hover) and (pointer: fine) {
    .connect:hover:not(:disabled),
    .wallets button:hover:not(:disabled) {
      background: rgb(var(--ink-rgb) / 0.12);
    }
  }
  .connect-status {
    scroll-margin-bottom: 20px;
    font-size: 13px;
    line-height: 1.4;
    color: var(--on-hero-2);
  }
  .connect-status p {
    margin: 0;
  }
  .wallets {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .wallets button {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 44px;
    padding: 0 14px;
  }
  .link {
    height: auto;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ink);
    font: inherit;
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  @media (hover: hover) and (pointer: fine) {
    .link:hover:not(:disabled) {
      background: none;
    }
  }
  @media (max-width: 719px) {
    .connect {
      width: 100%;
      margin: 10px 0 0;
    }
  }
  @media (max-width: 359px) {
    .row {
      flex-direction: column;
      flex-wrap: nowrap;
      gap: 8px;
    }
    input {
      flex: none;
      border-right: 1px solid rgb(var(--ink-rgb) / 0.4);
    }
    .connect {
      margin: 0;
    }
  }
`;

const SectionFoot = styled.div`
  display: flex;
  justify-content: flex-end;
  padding-top: 10px;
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
  .example {
    display: block;
    width: fit-content;
    margin-top: 10px;
    color: var(--ink);
    font-weight: 600;
  }
  &[role="alert"] {
    border-left: 3px solid var(--accent);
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
