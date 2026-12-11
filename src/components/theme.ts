"use client";
import { createGlobalStyle } from "styled-components";
import type { MixKey } from "@/lib/engine/types";

/**
 * Design tokens. The interface is near-neutral (warm black, one ink); colour carries state only:
 * - three low-chroma tier hues for "how this fill was priced" (plot marks, reference mix, table tags),
 * - one strong alert hue for outliers (the costliest fills, worse-than-all-peers, beats-all-peers).
 * The headline number is plain ink: it is dominant by size, not by colour.
 */
export const TIER_COLOR: Record<Exclude<MixKey, "unreliable">, string> = {
  "same-pool-peers": "#86a3c6",
  "same-pool-candle": "#cfa772",
  "cross-pool-peers": "#7dbaa0",
  unmeasured: "#6f6c66",
};

export const TIER_LABEL: Record<MixKey, string> = {
  "same-pool-peers": "Same-pool peers",
  "same-pool-candle": "Same-pool candle",
  "cross-pool-peers": "Cross-pool peers",
  unreliable: "Set aside (unreliable benchmark)",
  unmeasured: "Unmeasured",
};

/** CSS hatch used wherever a fill is "measured, not counted". */
export const HATCH = "repeating-linear-gradient(135deg, #b7b3a8 0 2px, transparent 2px 5px)";

export const GlobalStyle = createGlobalStyle`
  :root {
    --bg: #0d0d0c;
    --surface: #151513;
    --raised: #1c1b19;
    --line: #2b2a27;
    --line-strong: #3d3b37;
    --ink: #edebe5;
    --ink-2: #c3c0b8;
    --muted: #918d85;
    --paper: #f1ede3;
    --paper-ink: #1a1917;
    --paper-muted: #645f56;
    --paper-line: #c9c2b2;
    --alert: #ff5c3b;
    --alert-ink: #b8361a;
    --focus: #9ec3ff;
    --font-sans: var(--font-geist), ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    --font-mono: var(--font-geist-mono), ui-monospace, "SF Mono", Menlo, monospace;
    --ease: cubic-bezier(.2,.8,.2,1);
    --ease-enter: cubic-bezier(.22,1,.36,1);
    --r-sm: 6px;
    --r-md: 10px;
    --wrap: 1240px;
    --gutter: clamp(16px, 4vw, 40px);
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
  .num { font-family: var(--font-mono); font-variant-numeric: tabular-nums; letter-spacing: -0.01em; }
  .muted { color: var(--muted); }
  .sr-only {
    position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
    overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
  }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation: none !important; transition-duration: 0ms !important; }
  }
`;
