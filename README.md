# Hidden Slippage

Execution-quality report for Solana traders. Paste a wallet, and every DEX swap it made in the last 7 days is
compared with what everyone else in the same pool paid at that moment. The gap is the hidden cost.
All market data comes from the CoinGecko onchain (GeckoTerminal) API.

Built for the CoinGecko "Long Tail" hackathon, Trading & Financial Markets track.

## Methodology

Each swap leg of the wallet (last 7 days, from `GET /onchain/networks/solana/wallets/{w}/trades`) is a **fill**.
A multi-hop route has one fill per pool.

**Your price** = quote tokens ÷ base tokens, from the onchain amounts (base/quote from
`/pools/multi/...?include=base_token,quote_token,dex`). Everything is compared in these pool-native units. The
API's per-trade USD prices are worked out from each trade itself, so they can't serve as a market reference
(see `docs/data-notes.md`).

**Market (reference) price**: the first tier that applies:

| # | Tier | Source | Rule |
|---|---|---|---|
| 1 | **Same-pool peers** | `/pools/{pool}/trades/range` | Median price of other traders' trades in the same pool within ±60s. Needs **≥ 3** trades. |
| 2 | **Same-pool candle** | `/pools/{pool}/ohlcv/minute?currency=token` | Close of the fill's own minute, **unless > 50 % of that minute's volume is the wallet itself** (candle volume is in quote-token units). |
| 3 | **Cross-pool peers** | `/tokens/{base}/trades/range` | Median USD price of other traders' trades of the same base token in **other** pools within ±60s (**≥ 3**), converted into the fill's quote token by dividing by the quote token's market USD price: the median of its USD price across ≥ 3 trades in the same window. If a busy window can't be fetched in full (pages are newest first), the window shrinks **symmetrically** around the fill to the part held in full. |
| 4 | **Unmeasured** | none | Shown and counted, excluded from every cost figure. **Never treated as zero slippage.** |

Always excluded from every tier: the fill's own transaction (all legs), every other trade by the same wallet,
and trades CoinGecko marks `is_anomalous`.

**Slippage** (positive = cost): buys `(your/market − 1) × 10⁴` bps, sells `(1 − your/market) × 10⁴` bps.
**Cost (USD)** = base amount × price gap × the quote token's USD price. LP fees are inside your price, so they count.
Totals are given per token, per DEX and per hour/day, with unmeasured fills counted apart. The report also
shows the **reference mix**: the share of volume priced by each tier.

**Fast markets.** When the reference prices spread more than 5% (interquartile range ÷ median) inside the
window, e.g. a token launch pumping within the minute, a ±60s benchmark can't separate execution from timing.
Those fills are still measured and included in the net total, but flagged and totalled separately in the UI.

Limits: at most the 150 most recent legs, 4 pages per same-pool window, and 60 requests for the cross-pool tier
per report. Notes in the report say when any limit was hit.

## Run locally

```bash
corepack enable          # uses the Yarn 4 pinned in package.json
yarn install
cp .env.example .env.local   # then put your CoinGecko Pro key in CG_KEY
yarn dev                 # http://localhost:3000/?wallet=<address>
yarn test                # engine tests, offline, replay fixtures/
yarn typecheck
```

`yarn capture <wallet> fixtures/<dir>` records a full live run, so it can be replayed in tests.

### Offline demo

`/?demo=1` replays recorded runs from `fixtures/demo-*` (two wallets: `demo-6kD1` liquid, the default, and
`demo-76xX` illiquid). It makes no API calls and needs no key. The recordings are bundled into the
`/api/report` function via `outputFileTracingIncludes`.

The API key (`CG_KEY`) is read only in the server route (`process.env.CG_KEY`). It has no `NEXT_PUBLIC_` prefix, and
the build output has been checked to contain no key.

## Deploy (Vercel)

Project environment variables:

- `CG_KEY`: CoinGecko Pro API key (Analyst plan or higher)
- `ENABLE_EXPERIMENTAL_COREPACK=1`: otherwise Vercel installs with Yarn 1

The API route sets `maxDuration = 300` (needs Fluid compute, the default for new projects).
