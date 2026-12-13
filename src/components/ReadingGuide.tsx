"use client";
import type { ReactNode } from "react";
import styled from "styled-components";
import type { ReferenceMethod } from "@/lib/engine/types";
import type { Priced } from "./inspect";
import { TIER_COLOR, TIER_LABEL, hatch, setAsideOutline } from "./theme";

export const SOURCES: ReferenceMethod[] = ["same-pool-peers", "same-pool-candle", "cross-pool-peers"];

/** How to read the chart: what a circle is, what its size says, and what its colour and texture say in this report. */
export function ReadingGuide({ priced, className }: { priced: Priced[]; className?: string }) {
  const present = SOURCES.filter((k) => priced.some((f) => f.reference.method === k));
  // Hatched in a colour the reader will find hatched on the chart.
  const setAside = SOURCES.find((k) => priced.some((f) => f.status === "unreliable" && f.reference.method === k));
  return (
    <GuideFrame className={className}>
      {present.length > 0 && (
        <>
          <p className="k">Color shows the benchmark source</p>
          <ul>
            {present.map((k) => (
              <li key={k}>
                <i style={{ background: TIER_COLOR[k] }} aria-hidden />
                {TIER_LABEL[k]}
              </li>
            ))}
            {setAside && (
              <li>
                <i
                  style={{
                    background: hatch(TIER_COLOR[setAside]),
                    border: `1px dashed ${setAsideOutline(TIER_COLOR[setAside])}`,
                  }}
                  aria-hidden
                />
                Hatched: set aside, not counted
              </li>
            )}
          </ul>
        </>
      )}
    </GuideFrame>
  );
}

/** The part that is the same for every report; the loading skeleton uses it with placeholder sources. */
export function GuideFrame({ className, children }: { className?: string; children?: ReactNode }) {
  return (
    <Guide className={className}>
      <p className="intro">
        Each circle is a fill. Above the line means worse execution. Below it means better.
      </p>
      <p className="size">
        <i className="small" aria-hidden />
        <i className="large" aria-hidden />
        Larger circle = larger trade.
      </p>
      {children}
    </Guide>
  );
}

const Guide = styled.div`
  font-size: 14px;
  line-height: 1.45;
  color: var(--ink-2);
  .intro {
    margin: 0;
    font-size: 15px;
    line-height: 1.5;
  }
  i {
    flex: none;
    width: 14px;
    height: 14px;
    border-radius: 50%;
  }
  .size {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 18px 0 0;
  }
  .size i {
    border: 1.5px solid var(--ink-2);
  }
  .size .small {
    width: 10px;
    height: 10px;
  }
  .size .large {
    width: 24px;
    height: 24px;
    margin-right: 4px;
  }
  .k {
    margin: 18px 0 8px;
    font-size: 13px;
    color: var(--muted);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 7px;
  }
  li {
    display: flex;
    align-items: center;
    gap: 9px;
  }
  @media (max-width: 959px) {
    .size {
      margin-top: 10px;
    }
    .k {
      margin: 10px 0 5px;
    }
    ul {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 16px;
    }
    li {
      gap: 7px;
    }
  }
`;
