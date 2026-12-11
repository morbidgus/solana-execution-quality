import { pickReference, VOLATILE_SPREAD } from "./reference";
import type { Candle, Fill, FillResult, MarketTrade, Reference, TokenMarket } from "./types";

/**
 * Slippage of one fill against a reference price (both quote per base).
 *
 * Buy  (wallet receives base): paying more than the reference is a cost.
 *   cost in quote = baseAmount * (exec - ref)
 * Sell (wallet gives base): receiving less than the reference is a cost.
 *   cost in quote = baseAmount * (ref - exec)
 *
 * bps is that cost relative to the fill's value at the reference price (baseAmount * ref),
 * so bps = (exec/ref - 1) * 1e4 for buys and (1 - exec/ref) * 1e4 for sells.
 * Positive = cost to the trader, negative = price improvement.
 * USD = cost in quote * quoteUsd (quoteUsd comes from the trade's own volume_in_usd).
 */
export function slippage(fill: Fill, ref: number): { slippageBps: number; costUsd: number } {
  const sign = fill.side === "buy" ? 1 : -1;
  const costQuote = sign * fill.baseAmount * (fill.execPrice - ref);
  const refValueQuote = fill.baseAmount * ref;
  // `+ 0` turns -0 into 0, so an exact fill never shows as "-0.0 bps".
  return {
    slippageBps: (costQuote / refValueQuote) * 1e4 + 0,
    costUsd: costQuote * fill.quoteUsd + 0,
  };
}

/** A fill whose reference prices spread more than VOLATILE_SPREAD was made in a fast market. */
export const isFastMarket = (reference: Reference) => (reference.spread ?? 0) > VOLATILE_SPREAD;

/** Price a fill. Fast-market references give an "unreliable" fill, which never counts toward cost. */
export function measureWith(fill: Fill, reference: Reference): FillResult {
  const status = isFastMarket(reference) ? "unreliable" : "measured";
  return { ...fill, status, reference, ...slippage(fill, reference.price) };
}

export function measure(
  fill: Fill,
  trades: MarketTrade[] | undefined,
  candles: Candle[] | undefined,
  walletFills?: Fill[],
  tokenMarket?: TokenMarket,
): FillResult {
  if (!(fill.execPrice > 0) || !Number.isFinite(fill.execPrice)) {
    return { ...fill, status: "unmeasured", reason: "bad-fill-data" };
  }
  const r = pickReference(fill, trades, candles, walletFills, tokenMarket);
  if (!r.ok) return { ...fill, status: "unmeasured", reason: r.reason };
  return measureWith(fill, r.reference);
}
