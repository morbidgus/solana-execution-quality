export type Side = "buy" | "sell";

export interface PoolInfo {
  address: string;
  name: string; // e.g. "SOL / USDC"
  dexId: string;
  dexName: string;
  base: TokenInfo;
  quote: TokenInfo;
}

export interface TokenInfo {
  address: string;
  symbol: string;
  name: string;
}

/**
 * One swap leg the wallet did against one pool.
 * Prices are in pool-native units: quote tokens per 1 base token.
 */
export interface Fill {
  id: string;
  txHash: string;
  ts: number; // unix seconds
  wallet: string;
  pool: PoolInfo;
  side: Side; // buy = wallet received base
  baseAmount: number;
  quoteAmount: number;
  execPrice: number; // quoteAmount / baseAmount
  notionalUsd: number; // volume_in_usd of the trade
  quoteUsd: number; // USD per 1 quote token, implied by notionalUsd / quoteAmount
}

/** A trade by someone else in the same pool, reduced to what the reference needs. */
export interface MarketTrade {
  ts: number;
  txHash: string;
  trader: string;
  price: number; // quote per base, same units as Fill.execPrice
  anomalous: boolean;
}

/** One minute candle priced in quote per base (OHLCV with currency=token). */
export interface Candle {
  t: number; // start of minute, unix seconds
  close: number;
  volume: number; // QUOTE-token units (currency=token series), not USD
}

export type ReferenceMethod = "trades-median" | "ohlcv-close";

export type UnmeasuredReason =
  | "no-market-data" // no trades in window, no candle for that minute
  | "candle-is-own-trade" // the minute's candle is (mostly) this wallet's own trades
  | "bad-fill-data"; // zero / non-finite amounts

export interface Reference {
  method: ReferenceMethod;
  price: number;
  sampleSize: number; // trades used (or 1 for a candle)
}

export type MeasuredFill = Fill & {
  status: "measured";
  reference: Reference;
  /** Positive = cost to the trader. Negative = price improvement. */
  slippageBps: number;
  costUsd: number;
};

export type UnmeasuredFill = Fill & {
  status: "unmeasured";
  reason: UnmeasuredReason;
};

export type FillResult = MeasuredFill | UnmeasuredFill;

export interface Bucket {
  key: string;
  label: string;
  fills: number;
  measured: number;
  unmeasured: number;
  notionalUsd: number; // all fills
  measuredNotionalUsd: number;
  costUsd: number; // sum over measured fills (signed)
  /** costUsd / measuredNotionalUsd in bps, i.e. notional-weighted. null when nothing measured. */
  avgBps: number | null;
}

export interface TimeBucket extends Bucket {
  start: number; // unix seconds
  cumulativeCostUsd: number;
}

export interface Report {
  wallet: string;
  generatedAt: number;
  window: { from: number; to: number };
  totals: {
    fills: number;
    txs: number;
    measured: number;
    unmeasured: number;
    notionalUsd: number;
    measuredNotionalUsd: number;
    unmeasuredNotionalUsd: number;
    costUsd: number; // net (signed)
    grossCostUsd: number; // only the losing fills
    improvementUsd: number; // only the improving fills (as positive number)
    avgBps: number | null;
  };
  byToken: Bucket[];
  byDex: Bucket[];
  overTime: { granularity: "hour" | "day"; buckets: TimeBucket[] };
  fills: FillResult[];
  notes: string[];
}
