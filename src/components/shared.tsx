"use client";
import { createContext, useContext, useState } from "react";
import styled from "styled-components";
import { price, usd } from "@/lib/format";
import type { Reference, UnmeasuredFill, UnmeasuredReason, UnreliableFill } from "@/lib/engine/types";

export const REASON: Record<UnmeasuredReason, string> = {
  "no-market-data": "No other trades in the pool within ±60s and no candle for that minute",
  "candle-is-own-trade": "This wallet was most of the pool's trading that minute, and other pools couldn't give a price",
  "no-quote-conversion": "Other pools traded the token, but nobody priced this pool's quote token to convert with",
  "bad-fill-data": "Swap amounts were zero or unreadable",
};

export function referenceDetail(r: Reference): string {
  if (r.method === "same-pool-candle") return "1-min close";
  return `${r.sampleSize} trades ±${r.windowSeconds ?? 60}s`;
}

/** A ratio as a whole percentage: 0.629 → "63%". */
export const pct = (x: number) => `${(x * 100).toFixed(0)}%`;

/**
 * An excluded fill's observed gap to its benchmark, signed and formatted as the Excluded fills table shows it
 * (−$902 is an improvement the benchmark can't vouch for). null when there is no gap to show: an unmeasured fill has
 * no benchmark, which is not the same as a $0.00 gap.
 */
export function observedGap(f: UnreliableFill | UnmeasuredFill): string | null {
  return f.status === "unreliable" && Number.isFinite(f.costUsd) ? usd(f.costUsd) : null;
}

export function unreliableWhy(f: UnreliableFill): string {
  if (f.reason === "fast-market") return `Fast market: peer prices spread ${pct(f.reference.spread ?? 0)}`;
  const { peerMin, peerMax } = f.reference;
  const edge = f.side === "buy" ? `below the lowest peer (${price(peerMin ?? 0)})` : `above the highest peer (${price(peerMax ?? 0)})`;
  return `Beat every peer: your price is ${edge}`;
}

/** Short labels for the Excluded fills filters and rows. Unreliable reasons get their own filter; unmeasured ones share one. */
export const UNRELIABLE_LABEL: Record<UnreliableFill["reason"], string> = {
  "fast-market": "Fast market",
  "beats-all-peers": "Beat every peer",
};

/** One-line evidence under an unmeasured fill's reason; REASON has the full sentence. */
export const REASON_SHORT: Record<UnmeasuredReason, string> = {
  "no-market-data": "No trades or candle near it",
  "candle-is-own-trade": "Mostly your own trades",
  "no-quote-conversion": "Quote token unpriced",
  "bad-fill-data": "Unreadable amounts",
};

/** The evidence for setting a fill aside, short enough for a table cell: the peer spread, or which peer edge it beat. */
export function unreliableEvidence(f: UnreliableFill): string {
  if (f.reason === "fast-market") return `${pct(f.reference.spread ?? 0)} peer price spread`;
  return f.side === "buy" ? "Bought below the lowest peer" : "Sold above the highest peer";
}

export const sideLabel = (side: "buy" | "sell", symbol: string) => `${side === "buy" ? "Buy" : "Sell"} ${symbol}`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 05 14:32" in UTC. */
export function stamp(ts: number): string {
  const d = new Date(ts * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${MONTHS[d.getUTCMonth()]} ${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
/** "Dec 05 14:32:07 UTC": one fill's exact time. */
export const exactTime = (ts: number) =>
  `${stamp(ts)}:${String(new Date(ts * 1000).getUTCSeconds()).padStart(2, "0")} UTC`;
export function dayLabel(ts: number): string {
  const d = new Date(ts * 1000);
  return `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** The pink primary action: the landing's demo button and the wallet panel's submit. */
export const PrimaryButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  height: var(--control-h, 52px);
  padding: 0 24px 0 26px;
  border: 0;
  border-radius: 0;
  background: var(--accent);
  color: var(--accent-ink);
  font-family: var(--font-display);
  font-size: 22px;
  font-weight: 800;
  letter-spacing: -0.02em;
  cursor: pointer;
  transition:
    transform 160ms var(--ease),
    box-shadow 160ms var(--ease);
  svg {
    transition: transform 160ms var(--ease);
  }
  @media (hover: hover) and (pointer: fine) {
    &:hover:not(:disabled, [aria-disabled="true"]) {
      box-shadow: 6px 6px 0 var(--accent-ink);
      transform: translate(-2px, -2px);
    }
    &:hover:not(:disabled, [aria-disabled="true"]) svg {
      transform: translate(2px, -2px);
    }
  }
  &:active:not(:disabled, [aria-disabled="true"]) {
    transform: translate(1px, 1px);
    box-shadow: none;
    transition-duration: 80ms;
  }
  &:disabled,
  &[aria-disabled="true"] {
    cursor: progress;
    opacity: 0.7;
  }
`;

/** CoinGecko attribution: every surface that shows its data carries one. */
export function Attribution({ tone = "dark" }: { tone?: "dark" | "hero" }) {
  return (
    <Attr $tone={tone}>
      Data:{" "}
      <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
        CoinGecko
      </a>
    </Attr>
  );
}

const Attr = styled.p<{ $tone: "dark" | "hero" }>`
  margin: 0;
  font-size: 13px;
  color: ${(p) => (p.$tone === "hero" ? "var(--on-hero-2)" : "var(--muted)")};
`;

/** The chart on its own near-black canvas, full bleed. */
export const ChartBand = styled.section`
  background: var(--night);
  padding: clamp(28px, 3vw, 40px) 0 clamp(36px, 4vw, 56px);
`;

/** A section of the report on the dark ground: heading row with optional aside, then content. */
export const Section = styled.section`
  padding-top: clamp(48px, 6vw, 88px);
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
  /* Title with its subtitle directly beneath, both at the left. */
  > header.stack {
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    border-bottom: 0;
    padding-bottom: 8px;
  }
  h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(26px, 1.6vw + 14px, 36px);
    font-weight: 800;
    letter-spacing: -0.035em;
    line-height: 1.05;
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

/** Logo URL per token mint address, from the report payload. Empty = monograms everywhere. */
export const TokenImages = createContext<Record<string, string>>({});

interface TokenRef {
  address: string;
  symbol: string;
}

/**
 * A round token logo of fixed size (no layout shift while it loads). No logo, or one that fails to load, becomes a
 * neutral monogram: the symbol's first letter or digit.
 */
export function TokenLogo({ token, size = 18 }: { token: TokenRef; size?: number }) {
  const src = useContext(TokenImages)[token.address];
  const [failed, setFailed] = useState<string | null>(null);
  const letter = (token.symbol.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase();
  return (
    <Logo $size={size} className="tlogo" aria-hidden>
      {src && failed !== src ? (
        // Plain <img>: tiny third-party icons, no image optimizer or remotePatterns needed.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(src)}
        />
      ) : (
        letter
      )}
    </Logo>
  );
}

/** Base and quote logos, the quote tucked under the base. */
export function TokenPair({ base, quote, size = 18 }: { base: TokenRef; quote: TokenRef; size?: number }) {
  return (
    <Pair $size={size} className="tpair" aria-hidden>
      <TokenLogo token={base} size={size} />
      <TokenLogo token={quote} size={size} />
    </Pair>
  );
}

const Logo = styled.span<{ $size: number }>`
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: ${(p) => p.$size}px;
  height: ${(p) => p.$size}px;
  border-radius: 50%;
  overflow: hidden;
  vertical-align: middle;
  background: color-mix(in srgb, currentColor 16%, var(--logo-ground, var(--bg)));
  color: inherit;
  font-family: var(--font-sans);
  font-size: ${(p) => Math.round(p.$size * 0.56)}px;
  font-weight: 600;
  font-style: normal;
  line-height: 1;
  user-select: none;
  position: relative;
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  /* A faint edge, so a dark logo doesn't vanish into the dark ground. */
  &::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 14%, transparent);
    pointer-events: none;
  }
`;

const Pair = styled.span<{ $size: number }>`
  display: inline-flex;
  flex: none;
  vertical-align: middle;
  > .tlogo + .tlogo {
    margin-left: -${(p) => Math.round(p.$size * 0.3)}px;
  }
  /* The base sits on top, ringed in the ground colour so the two discs read as separate. */
  > .tlogo:first-child {
    position: relative;
    z-index: 1;
    box-shadow: 0 0 0 1.5px var(--pair-ring, var(--bg));
  }
`;
