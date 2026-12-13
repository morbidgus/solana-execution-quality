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

/**
 * A trade of the fill's base token in ANY pool (from /tokens/{t}/trades/range), reduced to USD prices.
 * Used by the cross-pool tier.
 */
export interface TokenTrade {
  ts: number;
  txHash: string;
  trader: string;
  pool: string;
  /** USD per 1 token, from this trade's own amounts: volume_in_usd / token amount. */
  tokenUsd: number;
  /** volume_in_usd. Only venue cost reads it (has the pool traded the fill's size?). */
  volumeUsd?: number;
  /** USD price the API gave for the OTHER side of this trade, keyed by its mint. Used to price the fill's quote token. */
  otherAddress: string;
  otherUsd: number;
  anomalous: boolean;
}

/** Closed time interval [from, to] in unix seconds for which we hold every token trade. */
export interface Interval {
  from: number;
  to: number;
}

export interface TokenMarket {
  trades: TokenTrade[];
  covered: Interval[];
}

/** Reference tiers, tried in this order. */
export type ReferenceMethod = "same-pool-peers" | "same-pool-candle" | "cross-pool-peers";

export type UnmeasuredReason =
  | "no-market-data" // no usable peers in the pool or across pools, no candle for that minute
  | "candle-is-own-trade" // the minute's candle is (mostly) this wallet's own trades, and other pools gave no price either
  | "no-quote-conversion" // no candle; cross-pool peers exist, but no market USD price for the fill's quote token
  | "bad-fill-data"; // zero / non-finite amounts

export interface Reference {
  method: ReferenceMethod;
  price: number; // quote per base
  sampleSize: number; // trades used (or 1 for a candle)
  /** Half-width of the time window actually used (seconds). 60 unless a busy window was cut short. */
  windowSeconds?: number;
  /** cross-pool only: median token USD price of the peers, and the quote token's USD price used to convert it. */
  tokenUsd?: number;
  quoteUsd?: number;
  quoteSampleSize?: number;
  /** Peer tiers: interquartile range / median of the reference prices. Above VOLATILE_SPREAD = fast market. */
  spread?: number;
  /** Peer tiers: lowest and highest peer price in the window, in quote per base (cross-pool: converted). */
  peerMin?: number;
  peerMax?: number;
}

/** A fill with a reference price, a slippage figure and a USD cost. */
type PricedFill = Fill & {
  reference: Reference;
  /** Positive = cost to the trader. Negative = price improvement. */
  slippageBps: number;
  costUsd: number;
};

/**
 * Priced against a trustworthy reference. The only kind that counts in net cost and averages.
 * worseThanAllPeers: the fill's price was more than PEER_OUTLIER_MIN_BPS worse than every peer price in a window
 * of at least PEER_OUTLIER_MIN_PEERS peers (buy above the max, sell below the min). Still counted: the outlier rule only removes implausible gains, never real costs.
 */
export type MeasuredFill = PricedFill & { status: "measured"; worseThanAllPeers?: true };

/**
 * Why a priced fill's benchmark is unreliable:
 * - fast-market: the reference prices spread more than VOLATILE_SPREAD (IQR / median) inside the window,
 *   so a ±60s median mixes timing with execution;
 * - beats-all-peers: the fill's price was more than PEER_OUTLIER_MIN_BPS better than every peer price in a window
 *   of at least PEER_OUTLIER_MIN_PEERS peers (buy below the min, sell above the max), i.e. the window doesn't describe the market the fill actually traded in.
 */
export type UnreliableReason = "fast-market" | "beats-all-peers";

/** Measured, but the benchmark is unreliable. Shown apart; excluded from net cost, averages and every bucket's cost. */
export type UnreliableFill = PricedFill & { status: "unreliable"; reason: UnreliableReason };

export type UnmeasuredFill = Fill & {
  status: "unmeasured";
  reason: UnmeasuredReason;
};

export type FillResult = MeasuredFill | UnreliableFill | UnmeasuredFill;
export type FillStatus = FillResult["status"];

export interface Bucket {
  key: string;
  label: string;
  fills: number;
  measured: number;
  unmeasured: number;
  /** Fast-market fills: priced, but not counted in costUsd / avgBps. */
  unreliable: number;
  notionalUsd: number; // all fills
  measuredNotionalUsd: number;
  unreliableNotionalUsd: number;
  costUsd: number; // sum over measured fills only (signed)
  /** costUsd / measuredNotionalUsd in bps, i.e. notional-weighted. null when nothing measured. */
  avgBps: number | null;
}

export interface TimeBucket extends Bucket {
  start: number; // unix seconds
  cumulativeCostUsd: number;
}

export type MixKey = ReferenceMethod | "unreliable" | "unmeasured";

export interface RiskItem {
  key: string;
  label: string;
  avgBps: number;
  measured: number;
  measuredNotionalUsd: number;
  costUsd: number;
  /** How many buckets (DEXes or tokens) had enough measured fills and volume to be ranked. */
  of: number;
}

export interface UnreliableTotal {
  fills: number;
  notionalUsd: number;
  costUsd: number;
}

/** Why a fill has no venue comparison. The first four follow from how the fill itself was priced. */
export type VenueSkipReason =
  | "unmeasured"
  | "set-aside" // unreliable benchmark
  | "cross-pool-reference" // the fill's own pool has no reference of its own
  | "own-pool-thin" // fewer than PEER_OUTLIER_MIN_PEERS trades behind the own pool's reference (candles included)
  | "request-cap" // ±60s of the token's trades didn't fit in VENUE_MAX_REQUESTS
  | "fetch-failed" // CoinGecko failed while loading the venue data
  | "no-other-pool" // no other pool the fill could have used: enough trades, a SOL/USDC/USDT pair, enough volume
  | "no-quote-conversion" // too few trades to price the fill's quote token in USD
  | "fast-market"; // other pools' prices spread more than VOLATILE_SPREAD

/** A pool as shown next to a venue result. Name and DEX are missing when its metadata couldn't be loaded. */
export interface VenuePool {
  address: string;
  name?: string;
  dexName?: string;
}

export type VenueResult = { fillId: string } & (
  | { status: "not-evaluated"; reason: VenueSkipReason }
  | {
      status: "evaluated";
      /** The fill's own pool reference (quote per base): the same number execution cost is measured against. */
      ownPrice: number;
      /** Best eligible other pool for the fill's direction: its median price in the fill's quote, and what is behind it. */
      best: { pool: string; price: number; trades: number; volumeUsd: number };
      /** Other pools the fill could have used (see eligiblePools). */
      poolsCompared: number;
      quoteUsd: number;
      /** How much better the best other pool was, whatever the size of the gap. Negative: the own pool was best. */
      rawGapBps: number;
      /** True when rawGapBps is above VENUE_MIN_GAP_BPS. When false, gapBps and costUsd are 0 (within noise). */
      better: boolean;
      gapBps: number;
      costUsd: number;
    }
);

/** One token's evaluated fills. */
export interface VenueTokenRow {
  key: string; // mint
  label: string;
  evaluated: number;
  /** Evaluated fills where another pool was materially better. */
  better: number;
  evaluatedNotionalUsd: number;
  costUsd: number;
  /** costUsd / evaluatedNotionalUsd in bps (fills without a materially better pool count as 0). */
  avgBps: number | null;
  /** The used pool → better pool pair with the most venue cost, and how many such pairs there were. null: no pool materially better. */
  top: { used: VenuePool; best: VenuePool; fills: number; costUsd: number } | null;
  pairs: number;
  /** The pool with the most evaluated volume, for rows without a better pool. */
  mainPool: VenuePool;
}

export interface VenueReport {
  costUsd: number;
  fills: number; // all fills in the report
  evaluated: number;
  better: number;
  evaluatedNotionalUsd: number;
  skipped: Record<VenueSkipReason, { fills: number; notionalUsd: number }>;
  /** Extra CoinGecko requests spent on this comparison, and the cap. */
  requests: number;
  maxRequests: number;
  byToken: VenueTokenRow[];
  results: VenueResult[];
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
    /** How each fill was priced (count and USD notional per tier; fast-market and unmeasured fills apart). */
    referenceMix: Record<MixKey, { fills: number; notionalUsd: number }>;
    /** Unreliable-benchmark fills. NOT included in costUsd, gross, improvement or avgBps. */
    unreliable: UnreliableTotal & { byReason: Record<UnreliableReason, UnreliableTotal> };
    /** Measured fills worse than every peer price in their window. Already included in costUsd. */
    worseThanAllPeers: UnreliableTotal;
  };
  /** Highest volume-weighted bps among DEXes and tokens with measured fills. null when nothing is measured. */
  risk: { worstDex: RiskItem | null; worstToken: RiskItem | null };
  byToken: Bucket[];
  byDex: Bucket[];
  overTime: { granularity: "hour" | "day"; buckets: TimeBucket[] };
  fills: FillResult[];
  notes: string[];
  /** Venue cost in hindsight. Separate from everything above: never part of totals, buckets or averages. */
  venue: VenueReport;
  /** Set when the report was replayed from recorded API responses (offline demo). */
  source?: { kind: "recording"; recordedAt: number };
}
