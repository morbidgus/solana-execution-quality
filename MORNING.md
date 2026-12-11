# Morning report: session 5 (2026-12-11)

All three threshold changes are done. They're committed on **`fast-market-unreliable`**, and that branch is merged
into **`main`** locally. Nothing was pushed or deployed. **64 tests pass** (57 before), types check, and
`next build` passes.

Try it: `yarn build && yarn start`, then open
`http://localhost:3000/?demo=1&wallet=Ctd7qXMWD9WxJkfXNEhb9DFY6RDsDyfv9MMWKi36t1PK`.

## What changed

All four thresholds are shared constants in `src/lib/engine/reference.ts`. The Methodology panel and README read
them from there.

1. **Risk line minimum.** A DEX or token is ranked only with **≥ 5 measured fills** and **≥ $1,000 measured
   volume** (`RISK_MIN_FILLS`, `RISK_MIN_MEASURED_USD`). `of` now counts the buckets that qualified.
   - If neither side qualifies, the line reads "Worst DEX / token: not enough measured volume to rank".
   - If only one side qualifies, the other side says "not enough measured volume to rank" by itself.
   - With no measured fills at all, the line is hidden, as before.
2. **Beats-all-peers** needs the window to have **≥ 10 peers** and the fill to be **> 100 bps** past the best
   peer price (`PEER_OUTLIER_MIN_PEERS`, `PEER_OUTLIER_MIN_BPS`). Otherwise the fill stays measured.
3. **Worse-than-all-peers** uses the same two thresholds, mirrored.
4. **Wording updates:**
   - Methodology: "The thresholds are symmetric and small samples aren't judged", plus a new entry for the
     risk-line minimum.
   - README: the same sentence, the constant names and the risk-line rule.
   - The UI callout, the table intro and the "worse than all peers" chip tooltip now give the 100 bps margin
     (the tooltip also gives the peer count).
5. **Tests (+7 net; the outlier and risk tests were rewritten for the new minimums):**
   - **Outlier edges in both directions**, on a peer range of 100–125 chosen so that 1% is exact in floating
     point. Buy at 99 and sell at 126.25 are exactly 100 bps out and stay measured; 98.99 and 126.5 are
     flagged. The same holds for worse-than-all with the sides swapped.
   - **Peer count:** 9 peers are never judged, however far out the fill is; 10 peers are, in all four cases.
   - **Risk line:** 4 fills aren't ranked and 5 are; $999.99 isn't ranked and $1,000.00 is; it's null when no
     bucket qualifies.
   - **Fixture invariant:** on every replayed fill, each tag is set exactly when its condition holds (both
     directions, against the constants).

## Numbers now (all three recordings replayed)

| Wallet | Measured / fast / beats-all / unmeasured | Net cost | Avg | Worse-than-all | Risk line |
|---|---|---|---|---|---|
| 6kD1 (liquid) | 76 / 0 / **0** / 6 | **$96.15** (was $99.85) | 8.8 bps | **0** (was 13) | Raydium CLMM 15.6 (of 5) · STONK 11.9 (of 3) |
| 76xX (illiquid) | 81 / 0 / 0 / 4 | $238.82 (unchanged) | 29.9 bps | **0** (was 21) | Orca 41.1 (of 4) · STONK 37.2 (of 4) |
| Ctd7 (launch-stage) | 40 / 109 / 1 / 0 | +$32.99 (unchanged) | 43.1 bps | **0** (was 2) | **Raydium CLMM 79.2 · FRONTIER 79.2 (13 fills, of 2)** (was PumpSwap/bun 207 bps on 2 fills) |

- **6kD1:** the $1,069 STONK/SOL Orca buy comes back as measured. It had only 4 peers.
- **Ctd7:** still sets aside the $1,912 bun sniper buy. It had 96 peers and was 554 bps below the lowest, far
  past both thresholds, so the headline stays +$32.99.
- **Risk line:** it no longer leads with a 2-fill bucket.

## Please check

1. **"Worse than all peers" no longer fires on any demo wallet.** The closest fills are 22 bps (6kD1, 13 peers)
   and 40 bps (76xX, only 8 peers) past the worst peer. Both are well under 100 bps, so the chip and the
   `worseThanAllPeers` total read 0 everywhere. The code and tests still cover the tag, but the demo won't show
   it. If you want it visible, a lower bar such as 25 bps for this tag would break the symmetry you asked for.
2. **I checked the risk line's "not enough measured volume" wording only in code and tests**, not in a browser.
   None of the three demo wallets reaches that state.

## Next 3 steps

1. Push `main` and **deploy to Vercel** with `CG_KEY` and `ENABLE_EXPERIMENTAL_COREPACK=1`. Check `/?demo=1`
   (all 3 wallets) first, then how long a live 150-leg wallet takes against the 60s `maxDuration`.
2. A screen recording of the demo: liquid → illiquid → launch-stage.
3. Decide on point 1 above.
