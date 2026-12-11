# Hidden Slippage

Execution-quality report for Solana traders. Paste a wallet, and every DEX swap it made in the last 7 days is
compared with what everyone else in the same pool paid at that moment. The gap is the hidden cost.
All market data comes from the CoinGecko onchain (GeckoTerminal) API.

Built for the CoinGecko "Long Tail" hackathon, Trading & Financial Markets track.

## How it works

1. `GET /onchain/networks/solana/wallets/{w}/trades`: the wallet's swap legs (multi-hop routes = one leg per pool).
2. `GET /onchain/networks/solana/pools/multi/...`: base/quote token and DEX for each pool.
3. For each fill, `GET /pools/{pool}/trades/range` gets the trades within ±60s. **Reference = median price of other
   traders' trades** (needs at least 3; the wallet's own trades are excluded).
4. Fallback: `GET /pools/{pool}/ohlcv/minute?currency=token`, the close of that minute, unless that minute's volume
   was mostly the wallet itself. Otherwise the fill is **unmeasured**: shown and counted, never treated as zero.
5. Slippage per fill in bps and USD (positive = cost), totalled per token, per DEX and per hour/day.

Prices are compared in pool-native units (quote per base). The API's per-trade USD prices are worked out from the
trade itself, so they can't serve as a market reference. See `docs/data-notes.md`.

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

## Deploy (Vercel)

Project environment variables:

- `CG_KEY`: CoinGecko Pro API key (Analyst plan or higher)
- `ENABLE_EXPERIMENTAL_COREPACK=1`: otherwise Vercel installs with Yarn 1

The API route sets `maxDuration = 300` (needs Fluid compute, the default for new projects).
