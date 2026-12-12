"use client";
import { createGlobalStyle } from "styled-components";
import type { MixKey } from "@/lib/engine/types";

/**
 * Design tokens: the Black Cherry palette. Two grounds: deep aubergine for the hero and the result (the one place the
 * page shouts), near-black plum for the chart, tables and methodology. Colour carries state only:
 * - three tier hues for "how this fill was priced" (plot marks, reference mix, table tags): lavender, muted amber and
 *   pale cyan,
 * - electric pink, reserved for the selected fill and its distance from the benchmark (and the one primary action),
 * - one coral alert for peer outliers ("worse than every peer"), kept clear of the pink.
 * The benchmark baseline is ivory, like the text, so the pink selection is never confused with it.
 */
export const TIER_COLOR: Record<Exclude<MixKey, "unreliable">, string> = {
  "same-pool-peers": "#b9a6ff",
  "same-pool-candle": "#d8a865",
  "cross-pool-peers": "#9fe6f0",
  unmeasured: "#7d5f76",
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
    --hero: #330e30;
    --hero-line: rgb(var(--ink-rgb) / 0.22);
    --on-hero-2: #d3b8cb;
    --bg: #180b17;
    --night: #180b17;
    --surface: #221220;
    --raised: #2c1829;
    --line: #3a2035;
    --line-strong: #513047;
    --ink-rgb: 255 234 243;
    --ink: #ffeaf3;
    --ink-2: #d3b8cb;
    --muted: #a88aa0;
    --accent: #ff67c8;
    --accent-ink: #230d20;
    --alert: #ff8a6b;
    --focus: #ffeaf3;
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
