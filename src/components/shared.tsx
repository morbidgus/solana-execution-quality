"use client";
import styled from "styled-components";
import { price } from "@/lib/format";
import type { Reference, UnmeasuredReason, UnreliableFill } from "@/lib/engine/types";

export const REASON: Record<UnmeasuredReason, string> = {
  "no-market-data": "No other trades in the pool within ±60s and no candle for that minute",
  "candle-is-own-trade": "The only market data that minute is this wallet's own trading",
  "no-quote-conversion": "Other pools traded the token, but nobody priced this pool's quote token to convert with",
  "bad-fill-data": "Swap amounts were zero or unreadable",
};

export function referenceDetail(r: Reference): string {
  if (r.method === "same-pool-candle") return "1-min close";
  return `${r.sampleSize} trades ±${r.windowSeconds ?? 60}s`;
}

const pct = (x: number) => `${(x * 100).toFixed(0)}%`;

export function unreliableWhy(f: UnreliableFill): string {
  if (f.reason === "fast-market") return `Fast market: peer prices spread ${pct(f.reference.spread ?? 0)}`;
  const { peerMin, peerMax } = f.reference;
  const edge = f.side === "buy" ? `below the lowest peer (${price(peerMin ?? 0)})` : `above the highest peer (${price(peerMax ?? 0)})`;
  return `Beat every peer: your price is ${edge}`;
}

export const sideLabel = (side: "buy" | "sell", symbol: string) => `${side === "buy" ? "Buy" : "Sell"} ${symbol}`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 05 14:32" in UTC. */
export function stamp(ts: number): string {
  const d = new Date(ts * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${MONTHS[d.getUTCMonth()]} ${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
export function dayLabel(ts: number): string {
  const d = new Date(ts * 1000);
  return `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** CoinGecko attribution: every surface that shows its data carries one. */
export function Attribution({ tone = "dark" }: { tone?: "dark" | "paper" }) {
  return (
    <Attr $tone={tone}>
      Data:{" "}
      <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
        CoinGecko
      </a>
    </Attr>
  );
}

const Attr = styled.p<{ $tone: "dark" | "paper" }>`
  margin: 0;
  font-size: 13px;
  color: ${(p) => (p.$tone === "paper" ? "var(--paper-muted)" : "var(--muted)")};
`;

/** A section of the report on the dark ground: heading row with optional aside, then content. */
export const Section = styled.section`
  padding-top: clamp(40px, 6vw, 72px);
  > header {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 4px 24px;
    padding-bottom: 14px;
    margin-bottom: 4px;
    border-bottom: 1px solid var(--line-strong);
  }
  h2 {
    margin: 0;
    font-size: clamp(20px, 1.6vw + 12px, 26px);
    font-weight: 600;
    letter-spacing: -0.02em;
    line-height: 1.2;
  }
  .lede {
    margin: 0;
    color: var(--ink-2);
    font-size: 15px;
    max-width: 62ch;
  }
`;

export const Chip = styled.span<{ $alert?: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  font-size: 13px;
  line-height: 1.4;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid ${(p) => (p.$alert ? "color-mix(in srgb, var(--alert) 70%, transparent)" : "var(--line-strong)")};
  color: ${(p) => (p.$alert ? "var(--alert)" : "var(--ink-2)")};
`;

export const Swatch = styled.i<{ $bg: string; $round?: boolean }>`
  display: inline-block;
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: ${(p) => (p.$round ? "50%" : "2px")};
  background: ${(p) => p.$bg};
`;
