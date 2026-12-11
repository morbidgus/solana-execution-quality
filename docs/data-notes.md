# Coingecko onchain data: what we verified (Phase 0)

Probed on 2026-12-11 (~03:00–03:10 UTC) against `https://pro-api.coingecko.com/api/v3` with the
**Analyst** key (header `x-cg-pro-api-key`). Raw responses are in `fixtures/phase0/` (some arrays trimmed
to the first N items to keep the repo small; the file name says `trimN` when that's the case; `meta` kept intact).
No key material is in any fixture (checked with grep before each commit).

## Endpoints

| Endpoint | Works on Analyst? | Notes |
|---|---|---|
| `GET /onchain/networks/solana/wallets/{w}/trades` | **Yes (200)** | The swap list we need; no need for the transfers fallback. |
| `GET /onchain/networks/solana/wallets/{w}/transfers` | Yes (200) | Not used. Kept as a fixture in case we need to rebuild swaps. |
| `GET /onchain/networks/solana/pools/{pool}/trades` | Yes | Latest 300 trades in one page (`?trade_volume_in_usd_greater_than=` filter works). |
| `GET /onchain/networks/solana/pools/{pool}/trades/range` | **Yes** | Historical trades in a time window. Main reference-price source. |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/minute` | Yes | Fallback reference. |
| `GET /onchain/networks/solana/pools/multi/{a,b,...}?include=base_token,quote_token,dex` | Yes | Pool metadata: base/quote token, symbols, decimals, DEX name. |
| `GET /onchain/networks/solana/pools?sort=h24_volume_usd_desc`, `/trending_pools` | Yes | Only used to find test wallets. |

There are no rate-limit headers in the responses (only `cache-control: max-age=0, private`). We throttle on our side.

## Wallet trades: `/wallets/{w}/trades`

- Response: `{ data: Trade[], meta: { next_cursor?: string } }`. 100 trades per page, **newest first**.
- Paging: pass `?cursor=<meta.next_cursor>`. No `next_cursor` means the last page.
- Window: **by default the last 7 days**. Pass `from` and `to` together (unix seconds) to change it; passing
  only one gives HTTP 400 `"from and to must be provided together. Omit both for the last 7 days."`.
  A 30-day window worked (`fixtures` not saved for it). Larger windows not tested.
- Each `data[i].attributes`:
  - `pool_address`, `pool_dex` (DEX id such as `orca`, `raydium-clmm`, `meteora`, `pumpswap`, `humidifi`, `zerofi`, `byreal`, `pancakeswap-v3-solana`)
  - `block_number` (int), `block_timestamp` (ISO-8601 UTC, **second precision**, e.g. `"2026-12-11T03:04:27Z"`)
  - `tx_hash`, `tx_from_address`
  - `kind`: `"buy"` | `"sell"`, from the pool's point of view: **buy = the pool's base token went to the trader**.
    (Checked: USDC→SOL on the SOL/USDC pool is `buy`.)
  - `from_token_address`, `to_token_address`, `from_token_amount`, `to_token_amount`: **decimal strings already
    scaled by decimals** (human units, not raw).
  - `price_from_in_usd`, `price_to_in_usd`, `price_from_in_currency_token`, `price_to_in_currency_token`, `volume_in_usd`: decimal strings.
  - `is_anomalous` (bool)
- `data[i].id` = `solana_{block}_{txhash}_{instructionIndex}_{unixTs}`, unique per leg.
- **Multi-hop swaps show up as several trades with the same `tx_hash`**, one per pool leg (demo wallet: 29 of
  its tx are multi-leg). We measure each leg against its own pool.

## IMPORTANT: the per-trade USD prices come from the trade itself

For every trade we checked, `from_token_amount * price_from_in_usd == to_token_amount * price_to_in_usd == volume_in_usd`
(equal to 4+ decimals; see `pool-trades-range.sol-usdc-orca.120s.json`). One side (the side whose
`price_*_in_currency_token` is `"1.0"`, e.g. SOL) carries a block-level reference price, and **the other side's
USD price is worked out from that trade's own fill ratio**.

So `price_*_in_usd` **cannot** be used as the "market price" for the same trade: slippage would come out
as zero by construction. Instead the engine:

1. Works in **pool-native units**: price = quote-token amount / base-token amount (base/quote from pool metadata).
2. Gets the reference price in the same units (other trades' ratios, or OHLCV with `currency=token`).
3. Uses `volume_in_usd` only to convert the slippage fraction into dollars.

## Trades in a time window: `/pools/{pool}/trades/range`

- Params: `from`, `to`: unix seconds **or** ISO date / `YYYY-MM-DDTHH:MM`. A full `...:SSZ` string gives HTTP 400.
- `to` must not be in the future (HTTP 400 `"Invalid range: to/from cannot be in the future."`), so we clamp `to` to now.
- Response: same as pool trades (no `pool_address`/`pool_dex` per item), `{data, meta:{next_cursor}}`, **100 per page,
  newest first**, `?cursor=` to continue. A busy pool (SOL/USDC Orca) fills 100 trades in ~2 minutes,
  so a ±60s window can need several pages.
- Windows of 10 min, 3 days ago and 23 h long all worked (the long one simply pages). Max lookback not tested.

## Token trades in a time window: `/tokens/{token}/trades/range` (checked 2026-12-11, second session)

- Works on Analyst (200). Same params and paging as the pool version (`from`, `to`, `cursor`; 100 per page, newest
  first). Each item has `pool_address` and `pool_dex`, like wallet trades, covering **every pool** that traded the token.
- Busy: STONK returned 100 trades for ~23 seconds across 30+ pools, so a ±60s window can need 5+ pages.
- `price_*_in_currency_token` is relative to SOL in every trade we looked at (SOL side = `"1.0"` in SOL pools;
  in USDC pools neither side is 1.0), so the field doesn't reliably say which side's USD price is the anchor. We price
  the fill's quote token with the **median** of its USD price over many trades in the window instead.

## Minute OHLCV: `/pools/{pool}/ohlcv/minute`

- Params used: `aggregate=1`, `before_timestamp=<unix s>`, `limit=<n>` (docs say max 1000), `currency=usd|token`, `token=base|quote`.
- Response: `data.attributes.ohlcv_list: [[t, o, h, l, c, v], ...]`, **newest first**, `t` = **start of the minute
  (unix seconds)**. `meta.base` / `meta.quote` give `{name, symbol, coingecko_coin_id, address}`.
- `currency=token` (default `token=base`) → price of base **in quote units**: the same units as our fill ratio.
  `token=quote` flips it (meta.base/quote also swap). `currency=usd` gives USD and **differs** from the token-unit
  series times the quote price (it uses CG's own quote/USD), so we use `currency=token`.
- **Candle `volume` is in QUOTE-token units when `currency=token`**, not USD. Verified on STONK/SOL (Orca):
  the 03:05 candle's volume was 117.62, and the demo wallet's five sells in that minute were ~$6,777 = ~117.7 SOL
  at ~$57.6. On SOL/USDC the token and USD volumes are nearly equal only because the quote is USDC.
- Minutes with no trades seem to have no candle (not fully confirmed); we treat a missing candle as "no data".

## Pool metadata: `/pools/multi/{addrs}?include=base_token,quote_token,dex`

- `data[i].attributes.address`, `.name` (e.g. `"SOL / USDC"`), `relationships.base_token.data.id` = `solana_{mint}`,
  `relationships.quote_token.data.id`, `relationships.dex.data.id`.
- `included[]`: `{type:"token", id:"solana_{mint}", attributes:{symbol, name, decimals, address, ...}}` and
  `{type:"dex", id, attributes:{name}}`.
- Docs say up to 30 addresses per call (not tested above 2).

## Test wallets (public onchain addresses)

- `76xX3nW3e5KWvZW38f67bh8Jo2ufYGg9xgdHiuMvCz8j`: demo wallet. 83 legs / 32 tx / 13 pools / 7 DEXes / ~$80k in 7 days. One page.
- `6kD1by4DuFkkLvFmBDW4fiDqgD513dZmJsJ3X6zTkTRo`: backup demo. 82 legs / 15 pools / ~$115k.
- `6vsQbHpa7DbzNUFFpvPraX1jqJNvf1rPcu8RPeaCf9JL`: a bot (100+ trades per 40 minutes on SOL/USDC Orca). Good for paging tests.
