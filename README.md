# Hidden Slippage

Execution-quality report for Solana traders. Paste a wallet, and every DEX swap it made in the last 7 days is
compared with what everyone else in the same pool paid at that moment. The gap is the hidden cost.
All market data comes from the CoinGecko onchain (GeckoTerminal) API.

Built for the CoinGecko "Long Tail" hackathon, Trading & Financial Markets track.

![Liquid wallet, 1440px: the statement leads with net hidden cost and benchmark coverage, next to the per-fill plot](docs/images/liquid-1440.jpg)

| Launch-stage wallet (most fills set aside) | Phone, 390px |
|---|---|
| ![Launch-stage wallet, 1440px](docs/images/launch-stage-1440.jpg) | ![Liquid wallet, 390px](docs/images/liquid-390.jpg) |

Screens from the offline demo (`/?demo=1`; "Explore demo" on the landing page opens the launch-stage wallet in one
click). The result leads on a deep aubergine band: the net hidden cost, its bps against the benchmark, the measured
volume and benchmark coverage (measured / set aside / unmeasured). "Inspect $X fill" selects the costliest measured
fill on the chart, draws its distance from the benchmark in pink and opens its details beside the chart (pair,
side, venue, fill and benchmark price, peer count, cost, Solscan link); any mark, or a Worst fills row, does the
same, and the chart takes arrow keys. In the plot each fill gets an equal slot in time order, the bright "Benchmark"
line splits worse execution (above) from better (below), set-aside fills can be hidden, and a `//` break on the time
axis marks two consecutive fills more than an hour apart. The itemized statement follows the chart. The landing
loom is a three.js scene (`src/components/loom/`); the report header plays a looping clip of it, exported with
`node scripts/loom/export-loop.mjs public/art/loom-report.mp4` (needs Google Chrome and ffmpeg; see the script's notes).

## How Solana is used

- **Onchain swap data.** Every fill, and the market price it is compared with, comes from swaps that settled on Solana
  DEX pools, read through the CoinGecko onchain API.
- **Read-only wallet connect.** "Connect wallet" uses the Solana wallet adapter and finds installed wallets through
  Wallet Standard (Phantom, Solflare, Backpack and others). It reads the public address and runs the live report for
  it. It never asks for a signature or a transaction, opens no RPC connection and stores nothing: the address only goes
  in the `?wallet=` URL parameter, as a pasted one does. The adapter is a separate chunk, loaded when the visitor
  reaches for the button (`src/components/wallet/`).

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
| 1 | **Same-pool peers** | `/pools/{pool}/trades/range` | Median price of other traders' trades in the same pool within ±60s. Needs **≥ 3** trades. If a busy window can't be fetched in full (pages are newest first), it shrinks **symmetrically** around the fill to the part held in full, so a fill is never priced on one side of the market only because of a page limit. |
| 2 | **Same-pool candle** | `/pools/{pool}/ohlcv/minute?currency=token` | Close of the fill's own minute, **unless > 50 % of that minute's volume is the wallet itself** (candle volume is in quote-token units). |
| 3 | **Cross-pool peers** | `/tokens/{base}/trades/range` | Median USD price of other traders' trades of the same base token in **other** pools within ±60s (**≥ 3**), converted into the fill's quote token by dividing by the quote token's market USD price: the median of its USD price across ≥ 3 trades in the same window. Cut-off windows shrink the same way as in tier 1. |
| 4 | **Unmeasured** | none | Shown and counted, excluded from every cost figure. **Never treated as zero slippage.** |

An unmeasured fill's reason has a fixed order: if its minute's candle was mostly the wallet's own trading, that is the
reason, whatever other pools showed. Otherwise it is the cross-pool tier's reason.

Always excluded from every tier: the fill's own transaction (all legs), every other trade by the same wallet,
and trades CoinGecko marks `is_anomalous`.

**Slippage** (positive = cost): buys `(your/market − 1) × 10⁴` bps, sells `(1 − your/market) × 10⁴` bps.
**Cost (USD)** = base amount × price gap × the quote token's USD price. LP fees are inside your price, so they count.
Totals are given per token, per DEX and per hour/day, with unmeasured fills counted apart. The report also
shows the **reference mix**: the share of volume priced by each tier.

**Fast markets: measured, unreliable benchmark.** For the peer tiers (same-pool and cross-pool) the engine also
computes the reference prices' **spread = interquartile range ÷ median** (linear-interpolated quartiles of the
prices it took the median of). When the spread is **above 5 %** (`VOLATILE_SPREAD`, strictly greater), the
market moved too fast inside the ±60s window for its median to separate execution from timing: typically a
token launch pumping +50–100 % within the minute, where a sniper's buy looks like a huge "price improvement".
Such a fill gets its own status, `unreliable` (reason `fast-market`):

- It is still priced (reference, bps, USD gap), listed in its own table and shown in a callout with count,
  volume and dollar gap, and it has its **own segment in the reference-mix bar**.
- It is **excluded from** net cost, paid-above-market, price improvement, the average bps, every per-token /
  per-DEX / per-hour cost and the worst-DEX/token line. Bucket tables show its count in a "Not counted" column.

On the liquid and illiquid demo wallets every fill's spread is ≤ 2 %, so nothing changes there. On the
launch-stage demo (`Ctd7…`) 110 of 150 fills are above 5 %. They hold −$1,489 and are set aside: counting everything
would show −$1,456, where the headline is **+$33**. Candle references have no spread and are never flagged.

**Outliers: one-directional.** On the peer tiers the reference also keeps the lowest and highest peer
price in the window (cross-pool: converted into the fill's quote). A fill whose price is **better than every
peer** by more than 100 bps (a buy below the lowest, a sell above the highest) gets status `unreliable` with
reason `beats-all-peers`: the same exclusions and display as a fast-market fill. A fill **worse than every
peer** by more than 100 bps stays `measured` and counted in full, tagged "worse than all peers"
(`worseThanAllPeers`) for visibility. Both tags need at least 10 peer trades in the window
(`PEER_OUTLIER_MIN_PEERS`, `PEER_OUTLIER_MIN_BPS` in `src/lib/engine/reference.ts`). The thresholds are
symmetric, and small samples aren't judged.
The asymmetry is deliberate: the rule can only remove implausible gains, never hide real costs (a sandwiched
fill is exactly the cost this tool exists to show). Candle references have no peer range and are never flagged. No demo
fill crosses either threshold. The launch-stage demo's $1,912 PumpSwap sniper buy of bun used to, but only because its
window had been cut to the 96 trades made 42–60 s later. Against its full ±60s (316 peers) it is −978 bps (−$207) with a
reference spread of 8.6 %, so it is set aside as a fast market instead.

**Risk line.** Under the headline: the DEX and the token with the highest volume-weighted bps
(cost ÷ measured volume), measured fills only, with their volume and fill count. A DEX or token is only
ranked with at least 5 measured fills and $1,000 of measured volume (`RISK_MIN_FILLS`,
`RISK_MIN_MEASURED_USD`); if none qualifies the line reads "not enough measured volume to rank".

**Venue cost in hindsight** (`src/lib/engine/venue.ts`): for the same token in the same minute, how much better
another pool's price was than the pool the wallet used. It has its own line under the total ("not in total") and its
own section, "Better venues".

- **Definition.** The fill's own-pool reference (tier 1 above) against the best other pool's reference for the
  same base token within ±60s (or the own pool's narrower window, if it was cut off): the lowest for buys, the highest for sells. Each other pool's reference is the median of
  other traders' trades, converted into the fill's quote token with that token's median USD price in the
  window, as in tier 3. If the own pool is best, venue cost is 0.
- **Which pools count.** A better venue must be one you could actually have used:
  1. It trades the token against **SOL, USDC or USDT** (`VENUE_QUOTE_TOKENS`). Other pairs depend on the USD price of a
     token that may hardly trade, and when that price is wrong the pool only looks better.
  2. Other traders moved **at least the fill's size** through it within the ±60s. Three one-dollar trades don't show that
     a $2,000 order would have got that price.
  3. Both it and the own pool have **at least 10 trades** by other traders within the ±60s (`PEER_OUTLIER_MIN_PEERS`, the
     outlier rules' minimum). No pools are compared, and no fill is called an outlier, on fewer than 10 trades. Execution
     cost itself can still be estimated from as few as 3 trades, or from a candle (tiers 1–3).
- **Small gaps are noise.** Picking the best of several pools always finds one slightly better by chance. Venue cost
  counts only when the best eligible pool beats the own pool by **more than 25 bps** (`VENUE_MIN_GAP_BPS`); up to that it
  is 0. Above it the whole gap counts. The report says on how many evaluated fills another pool was materially better.
- **SOL fills aren't evaluated.** SOL trades 100+ times a second, so loading ±60s of every SOL pool would take hundreds of
  requests.
- **Not evaluated** (counted and shown, never zero): unmeasured and set-aside fills, fills priced by tier 3, fewer
  than 10 trades in the own pool (candle-priced fills included), no other
  pool that meets the rules above, no price for the quote token, and fast markets (other pools' prices spread > 5 %, the same rule
  as above).
- **Cap.** At most 40 extra requests per report (`VENUE_MAX_REQUESTS`). Overlapping ±60s windows of a token are merged
  and already loaded trades are reused. Fills whose full ±60s doesn't fit are not evaluated.
- **Why it is separate.** Execution cost compares your price with your pool's market, while venue cost compares two
  pools' markets and is only knowable in hindsight, so adding them would mix how a trade was filled with where it was sent.
- **Not a quote.** A pool that traded the fill's size over two minutes could still have moved its price on one order that
  big.

Limits: at most the 150 most recent legs, 4 pages per same-pool window, 60 requests for the cross-pool tier and extra
same-pool pages together (at most 40 of them for the latter, `SAME_POOL_EXTRA_REQUESTS`), and 40 for venue cost per report. Notes in the report say when any limit was hit.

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
`yarn tsx scripts/record-venue.ts fixtures/<dir>` fetches whatever an existing recording lacks (venue cost, extra pages).

### Verify execution cost independently

```bash
yarn install                                  # once: the engine is run to get the output being checked
python3 scripts/verify_execution.py           # all three demo wallets, offline, no API key
python3 scripts/verify_execution.py demo-6kD1 # one wallet
python3 scripts/verify_execution.py --csv out.csv   # also write both sides of every fill
```

Needs Python 3.9+ (standard library only). The script recomputes every fill's reference tier, reference price, bps, USD
cost and status from the raw recorded responses (`fixtures/demo-*/responses/`) and compares them with the engine's
output. The recomputation is a separate Python implementation of the rules above and uses no code from `src/`. It
exits 0 when everything matches, 1 on any mismatch and 2 if it couldn't run.

Current result: 317 fills, 0 mismatches. No fill's same-pool window is cut off. The script lists any that are, and also
names two fills in thin pools where nobody else traded on one side of the fill, though nothing is missing.

### Offline demo

`/?demo=1` replays recorded runs from `fixtures/demo-*` (three wallets: `demo-6kD1` liquid, the default,
`demo-76xX` illiquid, and `demo-Ctd7` a launch-stage memecoin sniper whose fills are mostly fast-market). It makes no API calls and needs no key. The recordings are bundled into the
`/api/report` function via `outputFileTracingIncludes`.

The API key (`CG_KEY`) is read only in the server route (`process.env.CG_KEY`). It has no `NEXT_PUBLIC_` prefix, and
the build output has been checked to contain no key.

## Deploy (Vercel)

Project environment variables:

- `CG_KEY`: CoinGecko Pro API key (Analyst plan or higher)
- `ENABLE_EXPERIMENTAL_COREPACK=1`: otherwise Vercel installs with Yarn 1

The API route sets `maxDuration = 60`. A live report usually takes 10–45 s (60–190 CoinGecko requests); the
offline demo replays from disk in well under a second.
