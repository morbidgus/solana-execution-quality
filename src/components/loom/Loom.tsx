"use client";
import { getImageProps } from "next/image";
import { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import desktopPoster from "../../../public/art/loom-desktop.webp";
import mobilePoster from "../../../public/art/loom-mobile.webp";

const MOBILE = "(max-width: 899px)";
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

const desktop = getImageProps({ src: desktopPoster, alt: "", sizes: "78vw" }).props;
const mobile = getImageProps({ src: mobilePoster, alt: "", sizes: "(max-width: 560px) 100vw, 560px" }).props;

/**
 * The landing artwork: loose threads pulled through a lattice to one point, then out as a braid. A still poster ships
 * with the page; once the page is idle the three.js scene (scene.ts, its own chunk) loads and takes over from the same
 * frame. The poster stays for reduced motion, where the scene is never requested, and wherever the scene can't run.
 * Both are transparent, so the band's aubergine shows through and there is no panel edge. Decorative only: it never
 * takes the pointer, focus or scroll.
 *
 * The earlier sculpture is still in Art.tsx: render <Plates variant="landing" /> in App.tsx instead to compare.
 */
export function Loom() {
  const stage = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const small = window.matchMedia(MOBILE);
    const reduced = window.matchMedia(REDUCED_MOTION);
    let stop: (() => void) | undefined;

    /** Loads and runs the scene for the current layout; the returned function cancels it at any stage. */
    const start = () => {
      let cancelled = false;
      let dispose: (() => void) | undefined;
      const cancelIdle = whenIdle(async () => {
        try {
          const { mountLoom } = await import("./scene");
          if (cancelled || !stage.current) return;
          dispose = mountLoom(stage.current, small.matches ? "mobile" : "desktop", () => {
            dispose = undefined;
            setLive(false);
          });
          setLive(true);
        } catch {
          // No WebGL2, no GPU, or the chunk didn't load: the poster is already showing.
        }
      });
      return () => {
        cancelled = true;
        cancelIdle();
        dispose?.();
      };
    };

    const sync = () => {
      stop?.();
      setLive(false);
      stop = reduced.matches ? undefined : start();
    };
    sync();
    small.addEventListener("change", sync);
    reduced.addEventListener("change", sync);
    return () => {
      small.removeEventListener("change", sync);
      reduced.removeEventListener("change", sync);
      stop?.();
    };
  }, []);

  return (
    <Frame className={live ? "live" : undefined} aria-hidden>
      <picture>
        <source media={MOBILE} srcSet={mobile.srcSet} sizes={mobile.sizes} />
        <img {...desktop} alt="" loading="eager" fetchPriority="high" />
      </picture>
      <div ref={stage} className="stage" />
    </Frame>
  );
}

/** Runs `task` once the browser is idle (Safari: after a short delay). Returns a cancel function. */
function whenIdle(task: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(task, { timeout: 2000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(task, 300);
  return () => window.clearTimeout(id);
}

/**
 * The frame's shape matches the posters, and the convergence point sits at a fixed share of it (`core` in scene.ts):
 * 65% across and 50% down on desktop, 66% and 52% on mobile.
 */
const Frame = styled.div`
  position: absolute;
  z-index: 0;
  right: 0;
  pointer-events: none;
  user-select: none;
  /* The hero centers its copy, which puts the middle of the "DEX receipt" line 87px above the center at any width. */
  top: calc(50% - 87px);
  width: 78vw;
  aspect-ratio: 3 / 2;
  transform: translateY(-50%);
  img,
  .stage,
  canvas {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
  }
  img,
  .stage {
    transition: opacity 700ms linear;
  }
  .stage,
  &.live img {
    opacity: 0;
  }
  &.live .stage {
    opacity: 1;
  }
  @media (max-width: 899px) {
    top: 0;
    width: min(100vw, 560px);
    aspect-ratio: 39 / 29;
    transform: none;
  }
`;
