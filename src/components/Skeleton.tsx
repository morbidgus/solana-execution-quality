"use client";
import { useEffect, useState, type ReactNode } from "react";
import styled, { keyframes } from "styled-components";
import { short } from "@/lib/format";
import { Figure, Legend, Plot, Series } from "./FillPlot";
import { GuideFrame } from "./ReadingGuide";
import { Apart, Foot, Lines, Result, Risk, StatementBox } from "./Receipt";
import { ChartBand, Section } from "./shared";
import { Worst } from "./Tables";

/**
 * The report while it loads. It is built from the report's own styled components, holding sample text drawn as bars
 * (Ghost), so every block wraps and measures as the finished one does at any width. Nothing in it is data: the words
 * that are readable (headings, captions, the status line) are the ones that are already true.
 *
 * Timing is CSS only, so it also holds before hydration: placeholders wait SHOW_DELAY_MS, then fade in. A report that
 * arrives sooner never shows them. `leaving` fades them out from wherever they are while the report fades in on top;
 * the readable headings stay put underneath, so they don't dim halfway through the crossfade.
 */
const SHOW_DELAY_MS = 200;
/** How long the report takes to fade in; the leaving skeleton is removed right after. */
export const REPORT_FADE_MS = 240;

/** What is happening, in words the server's behavior backs up. It reports no progress, so there are no steps here. */
export const loadingMessage = (wallet: string, demo: boolean) =>
  demo
    ? `Replaying the recorded run for ${short(wallet)}…`
    : "Fetching swaps and pricing each fill against other traders… usually 20–30 s";

/** Whole seconds since it was mounted. Give it a key per request. */
function Elapsed() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => setSeconds(Math.round((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  // Not announced: a screen reader would read it out every second.
  return (
    <span className="num elapsed" aria-hidden>
      {` · ${seconds} s elapsed`}
    </span>
  );
}

export function HeroSkeleton({
  wallet,
  demo,
  label,
  leaving,
}: {
  wallet: string;
  demo: boolean;
  label: string;
  leaving: boolean;
}) {
  return (
    <Layer className={leaving ? "leaving" : undefined} aria-hidden={leaving || undefined}>
      <Result as="div">
        <div className="amount">
          <h2 className="label">{label}</h2>
          <p className="big" aria-hidden>
            <Block className="figure" />
          </p>
          <p className="cmp" aria-hidden>
            <Ghost>8.8 bps worse than benchmark</Ghost>
          </p>
        </div>
        <div className="facts">
          <p className="vol" aria-hidden>
            <Ghost>
              On $109,276 of measured volume, against what other traders paid in the same pool at the same moment.
            </Ghost>
          </p>
          <div className="cov" aria-hidden>
            <p className="covline">
              <Ghost>76 of 82 fills measured · 95% of volume</Ghost>
            </p>
            <Block className="measure" />
            <ul className="keys">
              <li>
                <Ghost>__Measured $109,276</Ghost>
              </li>
              <li>
                <Ghost>__Unmeasured $5,942</Ghost>
              </li>
            </ul>
          </div>
          <div className="go">
            <Block className="button" />
            {/* The finished report's caption goes here. Where the hero is one column the status line borrows its room. */}
            <div className="slot">
              <p className="sub" aria-hidden>
                <Ghost>Costliest measured fill: Sell STONK on Orca, 44.7 bps on a $2,645 trade</Ghost>
              </p>
              <p className="status">
                <span role="status">{loadingMessage(wallet, demo)}</span>
                {!demo && <Elapsed key={wallet} />}
              </p>
            </div>
          </div>
        </div>
      </Result>
    </Layer>
  );
}

/** Ghost fills: x and y in percent of the plot area, diameter in px. */
const DOTS = [
  [6, 43, 12],
  [17, 30, 20],
  [29, 58, 10],
  [41, 38, 14],
  [52, 22, 24],
  [63, 46, 10],
  [74, 64, 16],
  [86, 33, 18],
  [95, 52, 10],
] as const;
const PRICED = [
  "Same-pool peers · 78% · 65 fills",
  "Cross-pool peers · 17% · 11 fills",
  "Unmeasured · 5% · 6 fills",
];
const MARKS = ["Numbered ring: a costliest fill, ranked as in the table", "More than 1 h between fills"];
const LINES: [label: string, amount: string, note?: string][] = [
  ["Swap legs 82 in 29 txs", "$115,219"],
  ["Less unmeasured 6 fills", "$5,942", "No fair reference: left out, not counted as zero"],
  ["Measured volume 76 fills", "$109,276"],
  ["Paid above market", "$140"],
  ["Price improvement", "−$44.20"],
];
const ROWS = [0, 1, 2, 3, 4, 5];

const ghosts = (items: ReactNode[]) =>
  items.map((text, i) => (
    <li key={i}>
      <Ghost>__{text}</Ghost>
    </li>
  ));

/** Everything under the hero: the chart, the statement and the first rows of Worst fills, in the report's order. */
export function DetailsSkeleton({ leaving }: { leaving: boolean }) {
  return (
    <Layer className={leaving ? "leaving" : undefined} aria-hidden={leaving || undefined}>
      <ChartBand>
        <div className="wrap">
          <Figure>
            <div className="railcol">
              <header className="head">
                <h2>
                  Execution
                  <br /> by fill
                </h2>
                <span className="bar" aria-hidden />
                <GuideFrame className="guide">
                  <p className="k">Color shows the benchmark source</p>
                  <ul aria-hidden>{ghosts(["Same-pool peers", "Cross-pool peers"])}</ul>
                </GuideFrame>
              </header>
            </div>
            <div className="plotcol" aria-hidden>
              <Plot className="plot">
                <PlotArea>
                  <div className="size">
                    <div className="area">
                      {[0, 25, 75].map((y) => (
                        <i key={y} className="line" style={{ top: `${y}%` }} />
                      ))}
                      <i className="line zero" />
                      <i className="line axis" />
                      {DOTS.map(([x, y, d]) => (
                        <i key={x} className="dot" style={{ left: `${x}%`, top: `${y}%`, width: d, height: d }} />
                      ))}
                    </div>
                  </div>
                </PlotArea>
              </Plot>
              <p className="plot-hint">
                <Ghost>
                  <span className="mouse">
                    Hover to preview a fill, click to open its details. Arrow keys and Enter work too.
                  </span>
                  <span className="touch">Tap a fill to open its details.</span>
                </Ghost>
              </p>
              <Legend className="legend">
                <Series>
                  {["counted in the total", "no benchmark, not counted"].map((text) => (
                    <div key={text} className="card">
                      <i />
                      <span className="key">
                        <Ghost>Measured</Ghost>
                      </span>
                      <span className="n">
                        <Ghost>76</Ghost>
                      </span>
                      <span className="d">
                        <Ghost>{text}</Ghost>
                      </span>
                    </div>
                  ))}
                </Series>
                <div className="mixhead">
                  <Ghost>How each fill was priced, share of volume</Ghost>
                </div>
                <Block className="mix" />
                <ul className="keys">{ghosts(PRICED)}</ul>
                <ul className="keys marks">{ghosts(MARKS)}</ul>
                <div className="caption">
                  <span>
                    <Ghost>
                      Dec 05 14:32 to Dec 10 23:48 UTC · fills evenly spaced · symmetric log scale: ±30, ±300 and ±3k
                      are equal steps
                    </Ghost>
                  </span>
                  <Ghost>Data: CoinGecko</Ghost>
                </div>
              </Legend>
            </div>
          </Figure>
        </div>
      </ChartBand>

      <div className="wrap">
        <StatementBox as="div">
          <header>
            <h2>How the total adds up</h2>
            <p className="meta" aria-hidden>
              <Ghost>Wallet 6kD1…TkTR</Ghost>
              <Ghost>Dec 05 14:32 – Dec 10 23:48 UTC</Ghost>
            </p>
          </header>
          <div className="cols" aria-hidden>
            <div>
              <Lines as="div">
                {LINES.map(([label, amount, note]) => (
                  <div key={label} className="line">
                    <span>
                      <Ghost>{label}</Ghost>
                    </span>
                    <Ghost>{amount}</Ghost>
                    {note && (
                      <span className="note">
                        <Ghost>{note}</Ghost>
                      </span>
                    )}
                  </div>
                ))}
                <div className="line sum">
                  <span>
                    <Ghost>Net hidden cost 8.8 bps</Ghost>
                  </span>
                  <Ghost>$96.15</Ghost>
                </div>
              </Lines>
              <Apart>
                <Ghost>Venue cost (not in total): $12.40 · 60 of 82 fills evaluated</Ghost>
              </Apart>
            </div>
            <div className="side">
              <Risk as="div">
                {["DEX", "token"].map((kind) => (
                  <div key={kind}>
                    <Ghost>Worst {kind}</Ghost>
                    <br />
                    <Ghost>Meteora 21.4 bps</Ghost>
                    <br />
                    <span className="detail">
                      <Ghost>$12,345 · 12 fills · of 4 ranked</Ghost>
                    </span>
                  </div>
                ))}
              </Risk>
              <Foot as="div">
                <Ghost>Data: CoinGecko</Ghost>
                <Ghost>Recorded Dec 10 23:48 UTC</Ghost>
                <Ghost>Methodology</Ghost>
              </Foot>
            </div>
          </div>
        </StatementBox>

        <Section as="div">
          <header className="stack">
            <h2>Worst fills</h2>
            <p className="lede">Measured fills ranked by estimated cost.</p>
          </header>
          <Worst aria-hidden>
            <table>
              <thead>
                <tr>
                  <th className="rank">Rank</th>
                  <th className="trade">Trade</th>
                  <th className="time sm-hide">Time (UTC)</th>
                  <th className="n sm-hide">Size</th>
                  <th className="n sm-hide">Slippage</th>
                  <th className="n cost">Estimated cost ↓</th>
                </tr>
              </thead>
              <tbody>
                {ROWS.map((i) => (
                  <tr key={i}>
                    <td className="rank">
                      <Ghost>#{i + 1}</Ghost>
                    </td>
                    <td className="trade">
                      <div className="disclose">
                        <Block className="logo" />
                        <span className="what">
                          <span className="name">
                            <Ghost>{i % 2 ? "BONK / SOL" : "STONK / USDC"}</Ghost>
                          </span>
                          <span className="sub">
                            <Ghost>{i % 3 ? "Sell · Orca" : "Buy · Meteora"}</Ghost>
                          </span>
                        </span>
                      </div>
                    </td>
                    <Cell>Dec 10 23:48:45</Cell>
                    <Cell n>$2,645</Cell>
                    <Cell n>44.7 bps</Cell>
                    <td className="n cost">
                      <span className="amt">
                        <Ghost>$11.89</Ghost>
                      </span>
                      <span className="bar" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Worst>
        </Section>
      </div>
    </Layer>
  );
}

const Cell = ({ n, children }: { n?: boolean; children: ReactNode }) => (
  <td className={n ? "n num sm-hide" : "time num sm-hide"}>
    <Ghost>{children}</Ghost>
  </td>
);

/** One band of light crossing the whole skeleton. Its parent is the positioned box around the report (ReportStage). */
export const Sweep = ({ leaving }: { leaving: boolean }) => (
  <SweepBox className={leaving ? "leaving" : undefined} aria-hidden>
    <i />
  </SweepBox>
);

/* ---------- styles ---------- */

/** The delayed entrance and the exit, for everything that isn't a readable heading. */
const PLACEHOLDER = ".ghost, .status";
const LEAVE = `opacity 180ms linear`;

/** Text drawn as a bar. The characters only set its width and where it wraps. */
const Ghost = styled.span.attrs({ className: "ghost" })`
  color: transparent;
  background: linear-gradient(var(--ghost), var(--ghost)) 0 55% / 100% 0.72em no-repeat;
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
`;

/** A placeholder for something that isn't text. */
const Block = styled.span.attrs({ className: "ghost", "aria-hidden": true })`
  display: block;
  background: var(--ghost);
`;

const Layer = styled.div`
  --ghost: rgb(var(--ink-rgb) / 0.12);
  position: relative;
  pointer-events: none;
  user-select: none;
  ${PLACEHOLDER} {
    opacity: 1;
    transition: opacity 160ms linear ${SHOW_DELAY_MS}ms;
    @starting-style {
      opacity: 0;
    }
  }
  /* Out of the flow, so the report beneath it decides the page's height from its first frame. */
  &.leaving {
    position: absolute;
    inset: 0 0 auto;
  }
  &.leaving :is(${PLACEHOLDER}) {
    opacity: 0;
    transition: ${LEAVE};
  }
  .figure {
    width: 3.1em;
    max-width: 100%;
    /* One line of .big (line-height 0.86), with the bar as tall as its digits. */
    height: 0.86em;
    margin-left: 0.04em;
    padding: 0.065em 0;
    background-clip: content-box;
  }
  .measure {
    height: 8px;
  }
  .button {
    width: 262px;
    height: 56px;
    background: color-mix(in srgb, var(--accent) 30%, transparent);
  }
  .slot {
    position: relative;
  }
  .slot .sub {
    visibility: hidden;
  }
  .status {
    position: absolute;
    top: 0;
    left: 0;
    margin: 0;
    font-size: 13px;
    line-height: 1.45;
    color: var(--on-hero-2);
  }
  .elapsed {
    white-space: nowrap;
  }
  /* Two columns: the status line sits under the hero, in the band's bottom padding. */
  @media (min-width: 1100px) {
    .slot {
      position: static;
    }
    .slot .sub {
      visibility: visible;
    }
    .status {
      top: calc(100% + 12px);
      font-size: 14px;
      white-space: nowrap;
    }
  }
  @media (max-width: 599px) {
    .button {
      width: auto;
    }
  }
  .mix {
    height: 6px;
  }
  /* The total's bright rule waits for a total. */
  .line.sum {
    border-top-color: var(--line-strong);
  }
  .logo {
    flex: none;
    width: 41px;
    height: 24px;
    border-radius: 12px;
  }
`;

/** The chart's frame: same height and margins as FillPlot's svg, which also switches at a 600px plot. */
const PlotArea = styled.div.attrs({ className: "ghost" })`
  container-type: inline-size;
  .size {
    position: relative;
    height: 426px;
  }
  .area {
    position: absolute;
    inset: 34px 136px 98px 54px;
  }
  @container (max-width: 599px) {
    .size {
      height: 364px;
    }
    .area {
      inset: 34px 10px 98px 44px;
    }
  }
  .line {
    position: absolute;
    left: 0;
    right: 0;
    height: 1px;
    background: var(--line-strong);
    opacity: 0.6;
  }
  .axis {
    top: 100%;
    opacity: 1;
  }
  .zero {
    top: 50%;
    height: 2px;
    margin-top: -1px;
    background: rgb(var(--ink-rgb) / 0.32);
    opacity: 1;
  }
  .dot {
    position: absolute;
    border-radius: 50%;
    background: rgb(var(--ink-rgb) / 0.14);
    translate: -50% -50%;
  }
`;

const cross = keyframes`
  from { transform: translateX(-44vw) skewX(-18deg); }
  to { transform: translateX(calc(100vw + 1000px)) skewX(-18deg); }
`;

/**
 * The gradient is painted once; only the band's transform animates. The travel past the right edge is what the skew
 * needs to clear the bottom of the skeleton, and doubles as the rest between passes.
 */
const SweepBox = styled.div`
  position: absolute;
  /* On past the skeleton's end, over the footer, so the light has no visible lower edge. */
  inset: 0 0 -148px;
  z-index: 2;
  overflow: hidden;
  pointer-events: none;
  opacity: 1;
  transition: opacity 160ms linear ${SHOW_DELAY_MS}ms;
  @starting-style {
    opacity: 0;
  }
  &.leaving {
    opacity: 0;
    transition: ${LEAVE};
  }
  i {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 40vw;
    min-width: 220px;
    transform-origin: 0 0;
    background: linear-gradient(90deg, transparent, rgb(var(--ink-rgb) / 0.07) 50%, transparent);
    animation: ${cross} 2.8s ${SHOW_DELAY_MS}ms linear infinite backwards;
  }
  @media (prefers-reduced-motion: reduce) {
    display: none;
  }
`;
