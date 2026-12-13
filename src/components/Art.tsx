"use client";
import Image from "next/image";
import styled, { keyframes } from "styled-components";
import plates from "../../public/art/plates.png";
import slit from "../../public/art/plates-slit.png";
import { ReportLoom } from "./loom/ReportLoom";

/**
 * The header artwork. Decorative only.
 *
 * - report: a close-up of the landing page's loom, as a looping video over a still. `open` marks a header without a
 *   finished report (loading, error, no swaps); `skeleton` one whose loading skeleton holds the report's layout.
 * - landing: the earlier sculpture, kept to compare with the loom (loom/Loom.tsx) that replaced it.
 */
export function Plates({
  variant,
  open = false,
  skeleton = false,
}: {
  variant: "landing" | "report";
  open?: boolean;
  skeleton?: boolean;
}) {
  return variant === "report" ? <ReportLoom open={open} skeleton={skeleton} /> : <Sculpture />;
}

/**
 * Two offset smoked-glass plates with a thin electric-pink light in the gap between them. A static
 * render (scripts/sculpture/index.html) with a transparent background, so the band's aubergine shows through and there is
 * no seam whatever the crop.
 *
 * The plates hover, and the slit pulses: plates-slit.png is the same render with only the gap's
 * light (same camera, canvas and framing), screened over the base so it adds glow on top of the resting light. The
 * frame keeps the crop and position; the inner wrapper carries both images, so they scale and move as one.
 */
function Sculpture() {
  const sizes = "(max-width: 899px) 120vw, 60vw";
  return (
    <Frame className="landing" aria-hidden>
      <div className="float">
        <Image src={plates} alt="" loading="eager" fetchPriority="high" sizes={sizes} placeholder="empty" />
        <Image className="pulse" src={slit} alt="" sizes={sizes} placeholder="empty" />
      </div>
    </Frame>
  );
}

/** A slow rise and settle; the travel comes from --travel so mobile can move less. */
const hover = keyframes`
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(var(--travel)); }
`;

/**
 * One 6 s cycle: rest, then the gap flares over 300 ms (80% to 85%) and decays over 900 ms (85% to 100%). The rest
 * comes first, so the page opens on the resting artwork.
 */
const pulse = keyframes`
  0%, 80% {
    opacity: 0;
    animation-timing-function: cubic-bezier(0.3, 0, 0.2, 1);
  }
  85% {
    opacity: var(--peak);
    animation-timing-function: cubic-bezier(0.25, 0.6, 0.35, 1);
  }
  100% { opacity: 0; }
`;

const Frame = styled.div`
  position: absolute;
  z-index: 0;
  pointer-events: none;
  user-select: none;
  .float {
    position: relative;
  }
  img {
    display: block;
    width: 100%;
    height: auto;
  }
  .pulse {
    position: absolute;
    inset: 0;
    opacity: 0;
    mix-blend-mode: screen;
  }
  &.landing {
    --travel: -6px;
    --peak: 0.9;
  }
  &.landing .float {
    animation: ${hover} 7s ease-in-out infinite;
  }
  &.landing .pulse {
    animation: ${pulse} 6s linear infinite;
  }
  /* The lit gap sits opposite the headline's middle line; the lower plate stays above and right of the form. */
  &.landing {
    right: -15vw;
    top: 50%;
    width: min(66vw, 1180px);
    transform: translate(4vw, -68%);
  }
  @media (max-width: 899px) {
    /* Pushed off the right edge so the low end of the plates is cropped away above the eyebrow. */
    &.landing {
      top: 12px;
      right: -46vw;
      width: 104vw;
      transform: none;
    }
    &.landing {
      --travel: -3px;
    }
  }
  /* Reduced motion: the original still sculpture, with the pulse layer never shown or fetched. */
  @media (prefers-reduced-motion: reduce) {
    &.landing .float {
      animation: none;
    }
    &.landing .pulse {
      display: none;
    }
  }
`;
