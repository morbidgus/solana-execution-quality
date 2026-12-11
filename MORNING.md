# Morning report: session 2 (2026-12-11)

All six decisions from MORNING v1 are done. **39 tests pass**, types check, and `next build` passes. Nothing was
deployed or pushed.

Try it: `yarn build && yarn start`, then open
- `http://localhost:3000/?demo=1`: the offline demo (no key, no API calls), with the liquid wallet as default
- `http://localhost:3000/?wallet=<any address>`: live

## What changed

1. **Cross-pool tier** (`src/lib/engine/reference.ts`, `analyze.ts`). Order: same-pool peers → same-pool candle
   (own-volume rule kept) → **cross-pool peers** → unmeasured. Data comes from `/tokens/{base}/trades/range` (works on
   Analyst; notes in `docs/data-notes.md`).
   - **Who counts:** other traders' trades of the same base token in *other* pools within ±60s, at least 3. The
     wallet's own trades, its own tx and anomalous trades are left out.
   - **Price conversion:** each peer's token price in USD = its `volume_in_usd` ÷ token amount. That is converted into the
     fill's quote token with the **market** USD price of the quote token, i.e. the median over ≥3 trades in the same window.
     The fill's own USD figures are never used, because they're worked out from its own (possibly bad) price.
   - **Busy windows:** the API pages newest first, so when a window can't be fetched in full, only the part held in
     full counts. The window then shrinks **evenly around the fill**, so the sample isn't lopsided. This happened once on
     the liquid demo, and the report shows a note.
   - **Request budget:** at most 60 requests per report go to this tier.
   - **New unmeasured reason:** `no-quote-conversion` (peers exist, but nobody priced the fill's quote token; e.g. STONK/SPYx).
2. **Rules documented:** a Methodology section in the README (a table of all tiers and exclusions) and a collapsible
   "Methodology" panel in the UI. Both are built from the same constants.
3. **Reference column + reference mix:** the worst-fills table shows the tier, sample size and window for each fill. The
   summary has a stacked bar of volume by tier with % and counts. Colors are validated categorical slots on the dark surface.
4. **Demo wallets:** the default is now `6kD1by4DuFkkLvFmBDW4fiDqgD513dZmJsJ3X6zTkTRo`, with **5.2% unmeasured volume**
   (78% same-pool peers, 17% cross-pool), 8 DEXes and $115k. `76xX…` is kept as the "illiquid example". Both were
   re-recorded (`fixtures/demo-6kD1`, `fixtures/demo-76xX`) and their snapshots updated. A test asserts the liquid
   one stays under 15%.
5. **Offline demo:** `?demo=1` → `/api/report?…&demo=1` replays the recordings (`src/lib/replay.ts`). There's a banner,
   and only recorded wallets are accepted. The recordings are bundled into the function via `outputFileTracingIncludes`
   (144 files traced). **Verified with `CG_KEY` blanked:** demo returns the recorded numbers, and live mode returns a clear 503.
6. **Tests:**
   - Cross-pool unit tests: conversion math, tier order, every exclusion, no cross-pool data → unmeasured with no cost,
     own-candle reason kept, no-quote-conversion, symmetric narrowing.
   - **An independently verified cross-pool fill:** STONK/SOL Orca sell at 03:05:11Z. Python on the raw recorded
     responses gives 567 peers, 235 quote observations, 33.17 bps, $6.62; the TS engine matches to 6+ decimals.

**CG_KEY:** read only in `src/app/api/report/route.ts` (`process.env.CG_KEY`, nodejs runtime) and the local
scripts. There's no `NEXT_PUBLIC_` anywhere, and I grepped the whole `.next` build output: the key value appears 0 times.

## Numbers now

| Wallet | Fills | Unmeasured vol. | Mix (peers / candle / cross / unmeasured) | Net cost | Avg |
|---|---|---|---|---|---|
| 6kD1… (liquid, default) | 82 | 5.2% | 65 / 0 / 11 / 6 | $96.15 | 8.8 bps |
| 76xX… (illiquid) | 85 | 3.2% | 52 / 0 / 29 / 4 | $238.82 | 29.9 bps |

76xX went from 33 unmeasured fills ($69 net) to 4 ($239). The cross-pool fills were its worst (30–50 bps on
100–600 peers each, the same size as what the same-pool tier measures for its Meteora fills), so
the jump is real cost that wasn't measurable before.

## Found along the way (please check)

1. **Launch-stage memecoins break the ±60s benchmark. This is the one decision you need to make.**
   - **What I saw:** a sniper wallet (`Ctd7qXMWD9…`, pump.fun / PumpSwap / StonkFun) came out at **−555 bps**, i.e.
     $1,474 of "price improvement" on $26k. It buys at launch and the price runs +50–100% within the minute, so the
     median includes the pump.
   - **What I did, without changing your method:** I added a **fast-market flag**. When the reference prices' IQR ÷ median
     is above 5%, the fill gets a "⚠ fast market" tag and a callout gives the count and $ amount. Those fills **stay in
     the net total**. On the demo wallets every fill is ≤2% spread. On Ctd7, the flagged fills hold −$1,239 of the −$1,474.
   - **Your options:** (a) keep it as is, flagged but counted; (b) exclude flagged fills from the headline and show them
     apart; or (c) use a before-the-fill-only window for those fills.
2. **Fixed bug:** the cross-pool fetch could ask for a 1-second window (`from == to`), which the API rejects with
   HTTP 400 and which failed the whole report for one wallet. It now widens the window by a second; re-checked live
   (that wallet: 150 fills, 2.1% unmeasured).
3. **Cost of a live report:** 60–150 requests now (the cross-pool tier adds up to 60), and 10–40 s. Still under the
   300/min throttle per instance.

## Next 3 steps

1. **Decide on fast markets** (point 1 above). Option (b) is about 20 lines and changes no tests except the snapshot of a wallet we don't ship.
2. **Deploy to Vercel** with `CG_KEY` and `ENABLE_EXPERIMENTAL_COREPACK=1`. Check `/?demo=1` there first (it doesn't
   need the key), then a live wallet, and the function duration for a 150-leg wallet.
3. **Judge polish:** a one-line "risk" summary under the headline (worst DEX/token by bps), a screen recording of the
   demo, and maybe a third recorded wallet showing the fast-market flag (`Ctd7…`; recording is ~56 requests).
