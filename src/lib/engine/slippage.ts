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

/**
 * Where the fill's price sits against the peer range (peer tiers only; candles have no range).
 * "better": buy below the lowest peer price, sell above the highest. "worse": the opposite. Strict.
 */
export function versusPeers(fill: Fill, reference: Reference): "better" | "worse" | "inside" {
  const { peerMin, peerMax } = reference;
  if (peerMin === undefined || peerMax === undefined) return "inside";
  const [best, worst] = fill.side === "buy" ? [fill.execPrice < peerMin, fill.execPrice > peerMax]
    : [fill.execPrice > peerMax, fill.execPrice < peerMin];
  return best ? "better" : worst ? "worse" : "inside";
}

/**
 * Price a fill. Fast-market references, and fills better than every peer, give an "unreliable" fill,
 * which never counts toward cost. A fill worse than every peer stays measured and counted (tagged):
 * the outlier rule is one-directional so it can only remove implausible gains, never hide real costs.
 */
export function measureWith(fill: Fill, reference: Reference): FillResult {
  const priced = { ...fill, reference, ...slippage(fill, reference.price) };
  if (isFastMarket(reference)) return { ...priced, status: "unreliable", reason: "fast-market" };
  const vs = versusPeers(fill, reference);
  if (vs === "better") return { ...priced, status: "unreliable", reason: "beats-all-peers" };
  if (vs === "worse") return { ...priced, status: "measured", worseThanAllPeers: true };
  return { ...priced, status: "measured" };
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
