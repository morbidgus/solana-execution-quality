"use client";
import { createGlobalStyle } from "styled-components";
import type { MixKey } from "@/lib/engine/types";

/**
 * Design tokens. Two grounds: ultramarine for the result (the one place the page shouts), near-black for the chart,
 * tables and methodology. Colour carries state only:
 * - three cool tier hues for "how this fill was priced" (plot marks, reference mix, table tags),
 * - acid yellow, reserved for the selected fill and its distance from the benchmark (and the one primary action),
 * - one pink alert for peer outliers ("worse than every peer").
 */
export const TIER_COLOR: Record<Exclude<MixKey, "unreliable">, string> = {
  "same-pool-peers": "#a4b4fe",
  "same-pool-candle": "#e6e4ff",
  "cross-pool-peers": "#62d2ff",
  unmeasured: "#5b5d93",
};

export const TIER_LABEL: Record<MixKey, string> = {
  "same-pool-peers": "Same-pool peers",
  "same-pool-candle": "Same-pool candle",
  "cross-pool-peers": "Cross-pool peers",
  unreliable: "Set aside (unreliable benchmark)",
  unmeasured: "Unmeasured",
};

/**
 * Set-aside fills: diagonal strokes over a transparent ground. A single fill is hatched in its benchmark source's
 * colour (chart marks, the detail panel, table rows); totals that pool set-aside fills across sources (the legend's
 * "Set aside" card, the mix bar) use a neutral cool gray. All share the stroke opacity and spacing below.
 */
export const SET_ASIDE_STROKE_OPACITY = 0.72;
export const SET_ASIDE_OUTLINE_OPACITY = 0.5;
export const SET_ASIDE_GRAY = "#a7abbd";
const alpha = (color: string, opacity: number) => `color-mix(in srgb, ${color} ${opacity * 100}%, transparent)`;
export const hatch = (color: string) =>
  `repeating-linear-gradient(135deg, ${alpha(color, SET_ASIDE_STROKE_OPACITY)} 0 1.5px, transparent 1.5px 4.5px)`;
export const setAsideOutline = (color: string) => alpha(color, SET_ASIDE_OUTLINE_OPACITY);
/** The pooled (all-sources) set-aside hatch. */
export const HATCH = hatch(SET_ASIDE_GRAY);

export const GlobalStyle = createGlobalStyle`
  :root {
    --ultra: #2214d8;
    --ultra-hi: #3a2cf0;
    --ultra-line: rgb(255 255 255 / 0.22);
    --on-ultra-2: #d6d4ff;
    --bg: #07061f;
    --night: #05042a;
    --surface: #0d0c33;
    --raised: #15144a;
    --line: #1d1c4c;
    --line-strong: #2d2c66;
    --ink: #f6f6ff;
    --ink-2: #c6c7ee;
    --muted: #8b8dc2;
    --acid: #effc06;
    --acid-ink: #0b0a24;
    --alert: #ff6d93;
    --focus: #effc06;
    --font-sans: var(--font-geist), ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    --font-display: var(--font-inter-tight), var(--font-sans);
    --font-mono: var(--font-geist-mono), ui-monospace, "SF Mono", Menlo, monospace;
    --ease: cubic-bezier(.2,.8,.2,1);
    --ease-enter: cubic-bezier(.22,1,.36,1);
    --r-sm: 4px;
    --r-md: 8px;
    --wrap: 1360px;
    --gutter: clamp(18px, 4vw, 56px);
    color-scheme: dark;
  }
  *, *::before, *::after { box-sizing: border-box; }
  html { -webkit-text-size-adjust: 100%; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--ink);
    font-family: var(--font-sans);
    font-size: 16px;
    line-height: 1.55;
    -webkit-font-smoothing: antialiased;
  }
  a {
    color: inherit;
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, currentColor 35%, transparent);
    text-underline-offset: 3px;
    text-decoration-thickness: 1px;
    transition: text-decoration-color 150ms var(--ease);
  }
  a:hover { text-decoration-color: currentColor; }
  :focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 2px; }
  .wrap { max-width: var(--wrap); margin: 0 auto; padding-left: var(--gutter); padding-right: var(--gutter); }
  .num { font-variant-numeric: tabular-nums; letter-spacing: -0.005em; }
  .mono { font-family: var(--font-mono); font-size: 0.94em; }
  .muted { color: var(--muted); }
  .sr-only {
    position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
    overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
  }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation: none !important; transition-duration: 0ms !important; }
  }
`;
