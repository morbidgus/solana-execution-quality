"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import still from "../../../public/art/loom-report.webp";

/**
 * The report header's loom: a close-up of its waist and two rings. No three.js or WebGL. Decorative only.
 *
 * A still, with a silent seamless video of the threads flowing over it. The still shows at once and stays underneath, so
 * a slow, blocked or failed video just leaves the still; reduced motion never asks for the video. The video plays while
 * the artwork is on screen in an active tab and otherwise pauses in place. App.tsx keeps this component mounted between
 * wallets, so it plays on through a switch. `open` is a header without a finished report: the video is first requested
 * once a report is up and has left room for it.
 *
 * Both files come from loom/scene.ts with a tighter camera (across 4, core [0.56, 0.5], yaw 15, pitch 6, high quality)
 * and a dimmer core, with the lattice held still. The video is 8 s long and periodic by construction, not by a
 * crossfade: each thread repeats on its own staggered clock and wraps while it is invisible, so no moment in the video
 * is a seam. The still is transparent. The video is opaque on the band's --hero (#330e30) and tagged sRGB: a BT.709
 * transfer tag makes browsers shift that color and shows the frame's edges.
 *
 * Re-export the video with scripts/loom/export-loop.mjs.
 */
export function ReportLoom({ open, skeleton }: { open: boolean; skeleton: boolean }) {
  const image = useRef<HTMLImageElement>(null);
  const [onScreen, setOnScreen] = useState(false);
  const [tabActive, setTabActive] = useState(true);
  const [motion, setMotion] = useState(false);
  const [wanted, setWanted] = useState(false);
  const [failed, setFailed] = useState(false);

  // Measured afresh when a report replaces the loading header (`open` changes): its amount decides whether there is room.
  useEffect(() => {
    if (!image.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        // Hidden or clipped away by the styles below, the image has no visible area: no room counts as off screen.
        const seen = (entries.at(-1)?.intersectionRatio ?? 0) >= 0.01;
        setOnScreen(seen);
        // Once wanted, the video stays through later loading headers and scrolling.
        if (seen && !open) setWanted(true);
      },
      { threshold: 0.01 },
    );
    observer.observe(image.current);
    return () => observer.disconnect();
  }, [open]);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion = () => setMotion(!reduced.matches);
    const onTab = () => setTabActive(!document.hidden);
    onMotion();
    onTab();
    reduced.addEventListener("change", onMotion);
    document.addEventListener("visibilitychange", onTab);
    return () => {
      reduced.removeEventListener("change", onMotion);
      document.removeEventListener("visibilitychange", onTab);
    };
  }, []);

  return (
    <Frame className={open && !skeleton ? "report open" : "report"} aria-hidden>
      <div className="art">
        {/* lazy: never fetched where the styles below hide it. Shown at 340px at most; asking for more gets a variant as
            sharp as the video. */}
        <Image ref={image} src={still} alt="" loading="lazy" sizes="510px" placeholder="empty" />
        {wanted && motion && !failed && <Flow playing={onScreen && tabActive} onFail={() => setFailed(true)} />}
      </div>
    </Frame>
  );
}

/** The looping video. Invisible until its first frame is moving, then it stays, playing or paused. */
function Flow({ playing, onFail }: { playing: boolean; onFail: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    // play() rejects when autoplay is blocked (the still stays) or when a pause interrupts it: nothing to do for either.
    if (playing) video.current?.play().catch(() => {});
    else video.current?.pause();
  }, [playing]);

  return (
    <video
      ref={video}
      className={started ? "started" : undefined}
      src="/art/loom-report.mp4"
      muted
      loop
      playsInline
      preload="auto"
      disablePictureInPicture
      disableRemotePlayback
      tabIndex={-1}
      onPlaying={() => setStarted(true)}
      onError={onFail}
    />
  );
}

/**
 * Hidden unless the browser can measure the room for it. The frame spans from the summary column (anchor --report-facts,
 * set in Receipt.tsx) to the page edge; the artwork has one size and place for every report and shows only if the frame
 * holds it, so a long dollar amount, which pushes the column right, keeps its space. Below 1100px the summary stacks and
 * the artwork never shows. The loading skeleton has the same column, so the artwork keeps its place between
 * wallets. `.open` is the header without a summary (error, no swaps): there is no column to measure, so it shows from
 * 1280px, where the summaries usually leave room.
 *
 * Up to --widest the artwork runs off the page's right edge. Past it the centered report stops growing, so the frame
 * moves in by the extra margin and keeps its distance from the summary. Its right edge is then in view, cutting through
 * the second ring, so it fades out there, over a distance that quickly grows to --fade.
 */
const Frame = styled.div`
  --size: min(23vw, 340px);
  --widest: 1920px;
  --fade: 108px;
  display: none;
  position: absolute;
  z-index: 0;
  right: max(0px, (100% - var(--widest)) / 2);
  bottom: 0;
  height: var(--size);
  pointer-events: none;
  user-select: none;
  /* All or nothing: wider than the artwork plus a 12px gap, the limit is far past --size; narrower, it is negative, so 0.
     A container query reads better, but WebKit can evaluate it before the anchor resolves and never look again. */
  .art {
    position: absolute;
    right: 0;
    bottom: 0;
    width: var(--size);
    height: var(--size);
    max-width: calc((100% - var(--size) - 12px) * 9999);
    overflow: hidden;
  }
  /* On the wrapper, so the still and the video fade alike. Eased: a straight ramp shows where it starts. */
  @media (min-width: 1921px) {
    .art {
      --out: min((100vw - var(--widest)) * 2, var(--fade));
      mask: linear-gradient(
        to left,
        transparent,
        rgb(0 0 0 / 0.16) calc(var(--out) * 0.25),
        rgb(0 0 0 / 0.5) calc(var(--out) * 0.5),
        rgb(0 0 0 / 0.84) calc(var(--out) * 0.75),
        #000 var(--out)
      );
    }
  }
  img,
  video {
    display: block;
    position: absolute;
    right: 0;
    bottom: 0;
    width: var(--size);
    height: var(--size);
  }
  /* The video's outer edges are flat background; this dissolves them in case a decoder is a shade off. */
  video {
    opacity: 0;
    transition: opacity 400ms linear;
    mask: linear-gradient(to right, transparent, #000 6%), linear-gradient(transparent, #000 8%, #000 92%, transparent);
    mask-composite: intersect;
  }
  video.started {
    opacity: 1;
  }
  @supports (anchor-name: --a) and (left: anchor(--a right, 100%)) {
    @media (min-width: 1100px) {
      display: block;
      left: anchor(--report-facts right, 100%);
    }
    @media (min-width: 1280px) {
      &.open {
        left: min(60%, 50% + var(--widest) / 10);
      }
    }
  }
`;
