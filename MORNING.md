# Morning report (overnight run, 2026-12-11)

All three phases are done and committed (`git log`: Phase 0 → 1 → 2). 27 tests pass, types check, and `next build` passes.
The app works end to end locally against the live API. **Not deployed**: I didn't push to Vercel or any remote.

Try it: `yarn build && yarn start`, then open `http://localhost:3000/?wallet=76xX3nW3e5KWvZW38f67bh8Jo2ufYGg9xgdHiuMvCz8j`
(or click "Try an active trader"). An active wallet takes about 10–15 s (40–45 API calls).

## What works

- **Phase 0:** every endpoint we need works on the Analyst plan, **including `/wallets/{w}/trades`**, so the
  transfers fallback wasn't needed. Field names, units, timestamps, pagination and error cases are in
  `docs/data-notes.md`. Raw responses are in `fixtures/phase0/`.
- **Phase 1:** a pure TS engine in `src/lib/engine/`, plus an orchestrator (`src/lib/analyze.ts`) that takes an injectable
  fetcher. `scripts/capture.ts` records a full live run (`fixtures/demo-76xX/`, 43 responses) and the tests replay it offline.
- **Phase 2:** a single page (`src/components/App.tsx`) and `/api/report`. It has a summary (net hidden cost, bps,
  measured vs. unmeasured counts and volume, gross cost vs. improvement), a cost-over-time chart, a worst-fills table with Solscan
  links, per-token and per-DEX tables, unmeasured fills with reasons, and a method section. Every data panel is
  attributed to CoinGecko. Caching: an in-memory response memo (history for 7 days, wallet lists for 2 min), Next fetch
  cache hints, and a 2-min per-wallet report cache. Throttle: 200 ms between requests (≤300/min per server instance).

## Verified vs. assumed

**Verified (with data, by hand or in tests):**
- **The per-trade `price_*_in_usd` fields are worked out from the trade itself** (from$ == to$ == volume_in_usd on every
  trade). Using them as "market price" would give ~0 slippage. That's why the engine compares quote-per-base ratios.
- `kind` (buy/sell) matches "the pool's base token went to the trader" on every trade in the SOL/USDC fixture.
- **OHLCV candle volume with `currency=token` is in quote-token units**, not USD (a STONK/SOL candle of 117.62 equals the
  wallet's own ~117.7 SOL of sells that minute). The first version compared it to USD; I caught and fixed this before committing.
- Two real SOL/USDC fills were computed independently in Python and the TS engine matches to 6+ decimals
  (a buy at −3.87 bps, i.e. price improvement; a sell at +11.80 bps cost).
- Sign on synthetic buys and sells, no data → unmeasured with no cost field, and buckets add up to the totals.
- `trades/range` takes `from`/`to` as unix seconds (an ISO string with seconds is rejected), and `to` can't be in the future.
  Wallet trades default to 7 days, and `from`+`to` must be given together (30 days worked).

**Assumed / not verified:**
- That ±60s median is a fair "market price". It includes other traders' own slippage and fees, but buys and sells
  roughly balance around mid. LP fees are part of the measured cost (stated in the UI).
- Minutes with no trades have no candle (looks that way, not confirmed in docs).
- `pools/multi` takes up to 30 addresses (only tested with 2 plus the demo's 13). OHLCV `limit` max of 1000 comes from the docs, not tested.
- On Vercel, each instance has its own throttle, so many concurrent instances could together exceed 300/min.
  That's fine for a demo, not for real traffic.
- `MIN_REFERENCE_TRADES = 3` and "a candle with >50% own volume is unusable" are my choices, not from your spec.

## What blocked me / judgment calls (please check)

1. **The demo wallet has 33 of 85 fills unmeasured** (about $44k of $82k volume), almost all on an illiquid STONK/SOL
   Orca pool where the wallet is basically the only trader. That minute's candle *is* its own trades, so using it would
   be the "missing data = zero slippage" mistake in disguise. I added the own-volume check (a deviation from "use that
   minute's close"; it's stricter). An option for you: fall back to the **previous** minute's close (an arrival-price
   benchmark), which would measure most of these. I didn't do it because it changes the spec's method.
2. Busy pools (e.g. SOL/USDC Orca, ~100 trades per 2 minutes): a window is capped at 400 trades, newest first, and a note
   appears in the report when that happens.
3. Analysis is capped at the 150 most recent legs (3 wallet pages) to bound API calls and latency. A note appears when capped.
4. Not deployed: deploying publishes the app and needs your Vercel account and env vars.

## Next 3 steps

1. **Deploy to Vercel**: set `CG_KEY` and `ENABLE_EXPERIMENTAL_COREPACK=1` (see README), then open
   `/?wallet=76xX3nW3e5KWvZW38f67bh8Jo2ufYGg9xgdHiuMvCz8j` on the deployed URL and check it finishes within the function limit.
2. **Decide on the unmeasured fallback** (point 1 above). Either keep it strict, or add the previous-minute close as a
   clearly labelled third method. Re-run `yarn capture` and update the test snapshot afterwards.
3. **Polish for judges:** a "risk" callout (e.g. the worst DEX/token by bps, and the share of volume that was
   unmeasurable), a short screen recording, and possibly an offline demo mode that replays `fixtures/demo-76xX` if the
   API quota runs out during judging.
