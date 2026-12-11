# Morning report: session 3 (2026-12-11)

All five items are done. **49 tests pass** (39 before), types check, and `next build` passes. Nothing was deployed,
pushed or committed: the changes are in the working tree, along with the new `fixtures/demo-Ctd7/`.

Try it: `yarn build && yarn start`, then open
- `http://localhost:3000/?demo=1&wallet=Ctd7qXMWD9WxJkfXNEhb9DFY6RDsDyfv9MMWKi36t1PK`: the new launch-stage demo
- `http://localhost:3000/?demo=1`: the liquid default, same as before

## What changed

1. **Fast-market fills are a separate state (option b).**
   - **New status `"unreliable"`** (`UnreliableFill` in `src/lib/engine/types.ts`) next to `measured` and
     `unmeasured`. `measureWith()` gives it to any fill whose reference spread is above 5% (IQR ÷ median, strictly
     greater). Because it's a different status, every `status === "measured"` filter leaves it out without extra code.
   - **Excluded from:** net cost, paid above market, price improvement, avg bps, every token/DEX/hour cost, the
     cost-over-time chart and the new risk line. It is still priced (reference, bps, $ gap).
   - **Shown in four places:**
     - a callout with count, volume and $ gap
     - its own striped-amber segment in the reference-mix bar ("Fast market (not counted)")
     - a collapsible "Fast-market fills" table with the spread per fill
     - a "Fast mkt" column in the token/DEX tables, which only appears when there are such fills; a bucket with
       nothing else reads "fast market only"
   - `totals.volatile` is renamed to `totals.unreliable`, and `referenceMix` gains an `unreliable` key.
     `unmeasuredNotionalUsd` now covers unmeasured fills only (it used to be "everything not measured").
   - The Methodology panel and the README explain the rule: which prices, IQR ÷ median, strictly above 5%, what's
     excluded, and that candles are never flagged.
2. **Third offline demo: "Launch-stage example"** (`Ctd7qXMWD9WxJkfXNEhb9DFY6RDsDyfv9MMWKi36t1PK`,
   `fixtures/demo-Ctd7`, 56 requests, 4.6 MB). It is in the demo wallet picker and in `DEMO_WALLETS`, and it gets a
   snapshot test. A new test checks that demo wallets and recordings match one to one. The key appears 0 times in
   the recording and in `.next`. The recording is traced into the function (58 files).
3. **Risk line under the headline:** worst DEX and worst token by volume-weighted bps, from measured fills only,
   with volume, fill count and "of N DEXes". It's computed in the engine (`report.risk`, `worstBucket()` in
   `aggregate.ts`). Ties go to the one with more volume. It reads "Only DEX" when there's just one. There's no
   minimum size, as you specified, so a small bucket can come out worst; the volume shown next to it makes that
   visible.
4. **`maxDuration = 60`** on `/api/report`. The README's deploy section is updated.
5. **Tests:**
   - Unreliable status, including the exact-5% edge, which stays measured
   - Exclusion from totals, buckets and over time
   - The mix segment
   - Three risk tests: picks the highest bps, ranks by bps not dollars, ignores fast/unmeasured fills, and gives
     null with nothing measured
   - Ctd7 replay invariants and snapshot
   - Snapshots for the two old demos gained the `unreliable` and `risk` fields. Their **cost and bps did not change**.

## Numbers now

| Wallet | Fills | Measured / fast / unmeasured | Net cost | Avg | Fast-market gap (not counted) | Worst DEX · token |
|---|---|---|---|---|---|---|
| 6kD1 (liquid, default) | 82 | 76 / 0 / 6 | $96.15 | 8.8 bps | none | Raydium CLMM 15.6 · STONK 11.9 |
| 76xX (illiquid) | 85 | 81 / 0 / 4 | $238.82 | 29.9 bps | none | Orca 41.1 · STONK 37.2 |
| Ctd7 (launch-stage) | 150 | 41 / 109 / 0 | **−$235.26** | −245.8 bps | −$1,239 on $16,977 | Raydium CLMM 79.2 · FRONTIER 79.2 |

## Found along the way (please check)

1. **Ctd7's headline is still −$235, and one fill causes all of it.** It's a $1,912 bun/SOL PumpSwap buy at
   −1,230 bps (−$268), with a reference spread of only 3.4% over 96 peers. Most likely a sniper entry: the price
   pumped right after the buy, so most of the window is already at the post-pump level, the IQR stays narrow, and
   the 5% rule doesn't catch it. Without that fill, Ctd7's other 40 measured fills are about +$33. Options:
   - keep as is (honest to the rule)
   - also flag fills whose own price sits far outside the peer range, e.g. below the 5th percentile
   - for fast pools, use only trades before the fill (your old option c)
   I didn't change anything.
2. **60s duration:** live reports took 10–40s in testing. A 150-leg wallet on busy tokens that hits the full
   cross-pool budget could get close to 60s. If it times out on Vercel, raise it again or lower
   `maxCrossPoolRequests`.

## Next 3 steps

1. Decide on point 1 above, then commit (suggested message: "Fast-market fills as unreliable state, launch-stage demo, risk line").
2. **Deploy to Vercel** with `CG_KEY` and `ENABLE_EXPERIMENTAL_COREPACK=1`. Check `/?demo=1` (all 3 wallets) first,
   then a live 150-leg wallet's duration against the 60s limit.
3. A screen recording of the demo: go liquid → illiquid → launch-stage, which shows the fast-market callout and the striped bar segment.
