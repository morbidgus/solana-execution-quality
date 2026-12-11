import type { Candle, Fill, MarketTrade, Reference, UnmeasuredReason } from "./types";

export const WINDOW_SECONDS = 60;
/** Fewer other trades than this in the window and we fall back to the candle. */
export const MIN_REFERENCE_TRADES = 3;
/**
 * If the wallet's own fills make up more than this share of the minute candle's volume, the candle's
 * close is mostly the wallet's own price, and comparing against it would show ~0 slippage by construction.
 * Candle volume with currency=token is in QUOTE-token units (verified, see docs/data-notes.md),
 * so it is compared with the fills' quoteAmount.
 */
export const MAX_OWN_SHARE_OF_CANDLE = 0.5;

export function median(xs: number[]): number {
  if (xs.length === 0) throw new Error("median of empty list");
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/**
 * Other people's trades in the same pool within ±WINDOW_SECONDS of the fill.
 * Leaves out: the fill's own transaction (all legs), any trade by the same wallet
 * (split orders would pull the reference toward the wallet's own prices), and trades
 * Coingecko flags as anomalous.
 */
export function referenceTrades(fill: Fill, trades: MarketTrade[]): MarketTrade[] {
  return trades.filter(
    (t) =>
      Math.abs(t.ts - fill.ts) <= WINDOW_SECONDS &&
      t.txHash !== fill.txHash &&
      t.trader !== fill.wallet &&
      !t.anomalous &&
      Number.isFinite(t.price) &&
      t.price > 0,
  );
}

export function minuteOf(ts: number): number {
  return Math.floor(ts / 60) * 60;
}

export type ReferenceResult =
  | { ok: true; reference: Reference }
  | { ok: false; reason: UnmeasuredReason };

/**
 * Reference price for a fill, in quote per base:
 * 1. median of other trades in the pool within ±60s (needs MIN_REFERENCE_TRADES);
 * 2. else the close of the fill's own minute candle (unless that candle is mostly the wallet's own trades);
 * 3. else unmeasured. Missing data is never treated as zero slippage.
 */
export function pickReference(
  fill: Fill,
  trades: MarketTrade[] | undefined,
  candles: Candle[] | undefined,
  /** All of this wallet's fills (any pool); the ones in this pool and minute count as "own volume". */
  walletFills: Fill[] = [fill],
): ReferenceResult {
  const others = referenceTrades(fill, trades ?? []);
  if (others.length >= MIN_REFERENCE_TRADES) {
    return {
      ok: true,
      reference: { method: "trades-median", price: median(others.map((t) => t.price)), sampleSize: others.length },
    };
  }

  const minute = minuteOf(fill.ts);
  const candle = (candles ?? []).find((c) => c.t === minute);
  if (candle && Number.isFinite(candle.close) && candle.close > 0) {
    const own = ownQuoteVolume(fill, walletFills);
    if (!(candle.volume > 0) || own / candle.volume > MAX_OWN_SHARE_OF_CANDLE) {
      return { ok: false, reason: "candle-is-own-trade" };
    }
    return { ok: true, reference: { method: "ohlcv-close", price: candle.close, sampleSize: 1 } };
  }

  return { ok: false, reason: "no-market-data" };
}

/** Quote-token volume the wallet itself traded in the fill's pool and minute (the fill included, counted once per leg id). */
export function ownQuoteVolume(fill: Fill, walletFills: Fill[]): number {
  const minute = minuteOf(fill.ts);
  const seen = new Set<string>();
  let sum = 0;
  for (const f of [fill, ...walletFills]) {
    if (seen.has(f.id) || f.pool.address !== fill.pool.address || minuteOf(f.ts) !== minute) continue;
    seen.add(f.id);
    sum += f.quoteAmount;
  }
  return sum;
}
