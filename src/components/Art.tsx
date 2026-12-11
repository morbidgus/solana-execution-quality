"use client";
import Image from "next/image";
import styled from "styled-components";
import plates from "../../public/art/plates.png";

/**
 * The sculpture: two offset smoked-glass plates with a thin acid-yellow light in the gap between them. A static
 * render (scripts/sculpture/index.html) with a transparent background, so the band's blue shows through and there is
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
  &.landing {
    right: -15vw;
    top: 50%;
    width: min(66vw, 1180px);
    transform: translateY(-38%);
  }
  &.report {
    right: -11vw;
    top: -2%;
    width: min(38vw, 640px);
  }
  @media (max-width: 899px) {
    &.landing {
      top: 40px;
      right: -34vw;
      width: 102vw;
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
