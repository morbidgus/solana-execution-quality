// Raw Coingecko onchain API shapes, as verified in docs/data-notes.md.
// All numeric fields arrive as decimal strings in human units (already scaled by decimals).

export interface CgPage<T> {
  data: T[];
  meta?: { next_cursor?: string };
}

export interface CgTradeAttributes {
  block_number: number;
  block_timestamp: string; // ISO-8601 UTC, second precision
  tx_hash: string;
  tx_from_address: string;
  kind: "buy" | "sell"; // from the pool's view: buy = base token went to the trader
  from_token_address: string;
  to_token_address: string;
  from_token_amount: string;
  to_token_amount: string;
  price_from_in_usd: string;
  price_to_in_usd: string;
  price_from_in_currency_token: string;
  price_to_in_currency_token: string;
  volume_in_usd: string;
  is_anomalous: boolean;
}

/** Wallet trades add the pool. Pool trades (/pools/{p}/trades[/range]) do not have these two fields. */
export interface CgWalletTradeAttributes extends CgTradeAttributes {
  pool_address: string;
  pool_dex: string;
}

export interface CgTrade<A = CgTradeAttributes> {
  id: string;
  type: "trade";
  attributes: A;
}

export type CgWalletTrade = CgTrade<CgWalletTradeAttributes>;

export interface CgPool {
  id: string;
  type: "pool";
  attributes: { address: string; name: string };
  relationships: {
    base_token: { data: { id: string } };
    quote_token: { data: { id: string } };
    dex: { data: { id: string } };
  };
}

export interface CgIncludedToken {
  id: string; // solana_{mint}
  type: "token";
  attributes: { address: string; name: string; symbol: string; decimals: number | null };
}

export interface CgIncludedDex {
  id: string;
  type: "dex";
  attributes: { name: string };
}

export interface CgPoolsMulti {
  data: CgPool[];
  included?: Array<CgIncludedToken | CgIncludedDex>;
}

/** [unixSecondsStartOfMinute, open, high, low, close, volume] */
export type CgCandle = [number, number, number, number, number, number];

export interface CgOhlcv {
  data: { attributes: { ohlcv_list: CgCandle[] } };
  meta?: {
    base?: { address: string; symbol: string };
    quote?: { address: string; symbol: string };
  };
}
