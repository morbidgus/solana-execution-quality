"use client";
import { useEffect } from "react";
import styled, { keyframes } from "styled-components";

/**
 * Page background, behind all content (z-index -1, pointer-events none, aria-hidden):
 * - Ambience: two large radial glows and a faint tick tape, only in the header band. They animate `transform`
 *   alone (compositor-only, no repaint), and a static fade to --bg ends them before the report starts, so
 *   nothing moves behind the plot or the tables.
 * - Grain: one static SVG noise tile, fixed to the viewport, ~3.5% alpha baked into the tile.
 * Motion stops under prefers-reduced-motion and pauses while the tab is hidden; the grain stays.
 */
export function Backdrop() {
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => root.toggleAttribute("data-tab-hidden", document.hidden);
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);

  return (
    <>
      <Ambience aria-hidden>
        <Glow className="a" />
        <Glow className="b" />
        <Tape />
      </Ambience>
      <Grain aria-hidden />
    </>
  );
}

// 160px tile: fractal noise, light specks at ~3.5% alpha over a black wash sized so the tile's average
// brightness equals --bg (measured): grain without lifting the background, so text contrast stays the same.
// Rasterised once by the browser, then tiled.
const NOISE = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.7 0'/></filter><rect width='100%' height='100%' fill='#000' opacity='0.32'/><rect width='100%' height='100%' filter='url(#n)' opacity='0.05'/></svg>`,
)}")`;

// A tape of price-tick bars (no numbers: decoration must not look like data). Two identical 480px halves.
const TICKS = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='480' height='14'><g fill='#918d85'>${Array.from(
    { length: 40 },
    (_, i) => {
      const h = 3 + ((i * 7 + (i % 3) * 5 + (i % 5) * 3) % 11);
      return `<rect x='${i * 12 + 2}' y='${14 - h}' width='2' height='${h}'/>`;
    },
  ).join("")}</g></svg>`,
)}")`;

const driftA = keyframes`
  from { transform: translate3d(-6%, -4%, 0) scale(1); }
  to   { transform: translate3d(8%, 6%, 0) scale(1.12); }
`;
const driftB = keyframes`
  from { transform: translate3d(5%, 3%, 0) scale(1.08); }
  to   { transform: translate3d(-7%, -5%, 0) scale(0.96); }
`;
const tape = keyframes`
  from { transform: translate3d(0, 0, 0); }
  to   { transform: translate3d(-480px, 0, 0); }
`;

const Ambience = styled.div`
  position: absolute;
  z-index: -1;
  top: 0;
  left: 0;
  right: 0;
  height: 400px;
  /* clip, not hidden: a hidden box is a scroll container, and layers moving past its edge make Chrome
     recompute its overflow on the main thread every frame (measured: 12-37 style passes a second). */
  overflow: clip;
  pointer-events: none;
  /* Static fade: the glows are gone before the report (statement + plot start at ~370px on desktop). */
  &::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(to bottom, transparent 0 35%, var(--bg) 84%);
  }
  @media (max-width: 959px) {
    height: 440px;
  }
  html[data-tab-hidden] & * {
    animation-play-state: paused;
  }
  @media (prefers-reduced-motion: reduce) {
    * {
      animation: none !important;
      will-change: auto !important;
    }
  }
`;

const Glow = styled.div`
  position: absolute;
  border-radius: 50%;
  will-change: transform;
  &.a {
    top: -260px;
    left: 4%;
    width: 900px;
    height: 620px;
    /* Soft-edged by construction: the gradient reaches 0 inside the box, so no blur filter is needed. */
    background: radial-gradient(closest-side, rgb(134 163 198 / 0.16), rgb(134 163 198 / 0.06) 55%, transparent);
    animation: ${driftA} 52s ease-in-out infinite alternate;
  }
  &.b {
    top: -200px;
    right: -6%;
    width: 760px;
    height: 540px;
    background: radial-gradient(closest-side, rgb(207 167 114 / 0.11), rgb(207 167 114 / 0.04) 55%, transparent);
    animation: ${driftB} 44s ease-in-out infinite alternate;
  }
  @media (max-width: 599px) {
    &.a {
      left: -40%;
      width: 520px;
      height: 420px;
    }
    &.b {
      right: -50%;
      width: 460px;
      height: 380px;
    }
  }
`;

const Tape = styled.div`
  position: absolute;
  top: 6px;
  left: 0;
  width: calc(100% + 480px);
  height: 14px;
  background: ${TICKS} repeat-x;
  opacity: 0.16;
  will-change: transform;
  animation: ${tape} 60s linear infinite;
  @media (max-width: 599px) {
    top: 3px;
  }
`;

const Grain = styled.div`
  position: fixed;
  z-index: -1;
  inset: 0;
  pointer-events: none;
  background: ${NOISE} repeat;
  background-size: 160px 160px;
`;
