import type { CgCandle, CgTradeAttributes, CgWalletTrade, CgWalletTradeAttributes } from "../cg/types";
import type { Candle, Fill, MarketTrade, PoolInfo, Side, TokenTrade } from "./types";

export const toUnix = (iso: string): number => Math.floor(Date.parse(iso) / 1000);

const num = (s: string): number => Number(s);

interface Legs {
  side: Side;
  baseAmount: number;
  quoteAmount: number;
}

/**
 * Work out which side of the trade is base and which is quote, using the pool's base token.
 * Returns null when the trade does not touch the pool's base token (should not happen).
 */
export function legs(a: CgTradeAttributes, baseAddress: string): Legs | null {
  if (a.to_token_address === baseAddress) {
    return { side: "buy", baseAmount: num(a.to_token_amount), quoteAmount: num(a.from_token_amount) };
  }
  if (a.from_token_address === baseAddress) {
    return { side: "sell", baseAmount: num(a.from_token_amount), quoteAmount: num(a.to_token_amount) };
  }
  return null;
}

const usable = (x: number) => Number.isFinite(x) && x > 0;

/** Wallet trade -> Fill. Returns null when the amounts can't give a price. */
export function toFill(t: CgWalletTrade, pool: PoolInfo): Fill | null {
  const a = t.attributes;
  const l = legs(a, pool.base.address);
  if (!l || !usable(l.baseAmount) || !usable(l.quoteAmount)) return null;
  const notionalUsd = num(a.volume_in_usd);
  return {
    id: t.id,
    txHash: a.tx_hash,
    ts: toUnix(a.block_timestamp),
    wallet: a.tx_from_address,
    pool,
    side: l.side,
    baseAmount: l.baseAmount,
    quoteAmount: l.quoteAmount,
    execPrice: l.quoteAmount / l.baseAmount,
    notionalUsd: Number.isFinite(notionalUsd) ? notionalUsd : 0,
    quoteUsd: Number.isFinite(notionalUsd) ? notionalUsd / l.quoteAmount : 0,
  };
}

/** Pool trade -> MarketTrade in quote-per-base units. Null when unusable. */
export function toMarketTrade(a: CgTradeAttributes, baseAddress: string): MarketTrade | null {
  const l = legs(a, baseAddress);
  if (!l || !usable(l.baseAmount) || !usable(l.quoteAmount)) return null;
  return {
    ts: toUnix(a.block_timestamp),
    txHash: a.tx_hash,
    trader: a.tx_from_address,
    price: l.quoteAmount / l.baseAmount,
    anomalous: a.is_anomalous,
  };
}

/**
 * OHLCV row -> Candle. Only valid for a series fetched with currency=token and token=base,
 * whose meta.base matches the pool's base token (checked by the caller).
 */
export function toCandle(row: CgCandle): Candle {
  return { t: row[0], close: row[4], volume: row[5] };
}

/**
 * Token trade (any pool) -> TokenTrade. The token's USD price comes from the trade's own amounts
 * (volume_in_usd / token amount), i.e. what that trader actually got. Null when unusable.
 */
export function toTokenTrade(a: CgWalletTradeAttributes, token: string): TokenTrade | null {
  let amount: number, otherAddress: string, otherUsd: number;
  if (a.from_token_address === token) {
    amount = num(a.from_token_amount);
    otherAddress = a.to_token_address;
    otherUsd = num(a.price_to_in_usd);
  } else if (a.to_token_address === token) {
    amount = num(a.to_token_amount);
    otherAddress = a.from_token_address;
    otherUsd = num(a.price_from_in_usd);
  } else return null;
  const vol = num(a.volume_in_usd);
  if (!usable(amount) || !usable(vol)) return null;
  return {
    ts: toUnix(a.block_timestamp),
    txHash: a.tx_hash,
    trader: a.tx_from_address,
    pool: a.pool_address,
    tokenUsd: vol / amount,
    volumeUsd: vol,
    otherAddress,
    otherUsd,
    anomalous: a.is_anomalous,
  };
}
