"use client";
import Image from "next/image";
import styled from "styled-components";
import plates from "../../public/art/plates.png";

/**
 * The sculpture: two offset smoked-glass plates with a thin electric-pink light in the gap between them. A static
 * render (scripts/sculpture/index.html) with a transparent background, so the band's aubergine shows through and there is
 * no seam whatever the crop. Decorative only.
 */
export function Plates({ variant }: { variant: "landing" | "report" }) {
  return (
    <Frame className={variant} aria-hidden>
      <Image
        src={plates}
        alt=""
        loading="eager"
        fetchPriority={variant === "landing" ? "high" : "auto"}
        sizes={variant === "landing" ? "(max-width: 899px) 120vw, 60vw" : "(max-width: 899px) 90vw, 40vw"}
        placeholder="empty"
      />
    </Frame>
  );
}

const Frame = styled.div`
  position: absolute;
  z-index: 0;
  pointer-events: none;
  user-select: none;
  img {
    display: block;
    width: 100%;
    height: auto;
  }
  /* The lit gap sits opposite the headline's middle line; the lower plate stays above and right of the form. */
  &.landing {
    right: -15vw;
    top: 50%;
    width: min(66vw, 1180px);
    transform: translate(4vw, -68%);
  }
  &.report {
    right: -11vw;
    top: -2%;
    width: min(38vw, 640px);
  }
  @media (max-width: 899px) {
    /* Pushed off the right edge so the low end of the plates is cropped away above the eyebrow. */
    &.landing {
      top: 12px;
      right: -46vw;
      width: 104vw;
      transform: none;
    }
    &.report {
      top: -10px;
      right: -46vw;
      width: 104vw;
      opacity: 0.55;
    }
  }
`;
