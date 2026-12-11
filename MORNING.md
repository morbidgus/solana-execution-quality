# Morning report: session 4 (2026-12-11)

Both items are done and committed on branch **`fast-market-unreliable`**. HEAD was detached, so I created that branch
off it. **57 tests pass** (49 before), types check, and `next build` passes. Nothing was deployed or pushed.

Commits:
1. `Fast-market fills as unreliable state, launch-stage demo, risk line`: the session-3 working tree, committed as-is.
2. `One-directional outlier rule: beats-all-peers fills are unreliable, worse-than-all stay counted`

Try it: `yarn build && yarn start`, then open
`http://localhost:3000/?demo=1&wallet=Ctd7qXMWD9WxJkfXNEhb9DFY6RDsDyfv9MMWKi36t1PK`.

## What changed

1. **Peer range on the reference.** Both peer tiers now store `peerMin` and `peerMax` in quote per base. The
   cross-pool tier converts its USD peer prices with the same quote USD price it uses for the median. Candles have
   no range, so they are never flagged.
2. **Better than every peer → `unreliable`, reason `beats-all-peers`.** This means a buy strictly below the lowest
   peer price, or a sell strictly above the highest. `UnreliableFill` now carries
   `reason: "fast-market" | "beats-all-peers"`. Fast-market is checked first, so a fill that matches both reads as
   fast-market. It gets the same exclusions as fast-market fills (net, paid/improvement, averages, buckets, over
   time, risk line) and the same striped mix segment.
3. **Worse than every peer → stays `measured`, counted in full**, with `worseThanAllPeers: true`. The "Worst
   fills" table shows a "worse than all peers" chip with a tooltip.
4. **Totals:**
   - `totals.unreliable` gains `byReason`
   - new `totals.worseThanAllPeers` (count, volume, cost; already included in net)
5. **UI wording now covers both reasons:**
   - mix label "Unreliable benchmark (not counted)"
   - the callout has one line per reason
   - the table is "Unreliable-benchmark fills", with a "Why" column that shows the spread or the peer edge the
     fill beat
   - the bucket column is "Not counted", and an empty bucket reads "unreliable only"
6. **Methodology panel and README** explain the asymmetry in one sentence: *the rule can only remove implausible
   gains, never hide real costs.*
7. **Tests (+8):**
   - beats-all for buy and sell
   - strict edges and inside the range stay untagged
   - worse-than-all buy is tagged and counted
   - a sandwich-style sell at 0.90 against ~1.00 peers stays measured and counts $10 in net, gross and the risk line
   - beats-all gets the same exclusions as fast-market
   - the cross-pool tier with its converted range
   - candles are never flagged
   - fixture invariants now check every beats-all fill against its range, and that every worse-than-all fill has a
     positive cost

## Numbers now

| Wallet | Measured / fast / beats-all / unmeasured | Net cost | Avg | Worse-than-all (counted) | Worst DEX · token |
|---|---|---|---|---|---|
| 6kD1 (liquid) | 75 / 0 / 1 / 6 | $99.85 (was $96.15) | 9.2 bps | 13 fills, $23.23 | Raydium CLMM 15.6 · STONK 12.5 |
| 76xX (illiquid) | 81 / 0 / 0 / 4 | $238.82 (unchanged) | 29.9 bps | 21 fills, $41.24 | Orca 41.1 · STONK 37.2 |
| Ctd7 (launch-stage) | 40 / 109 / 1 / 0 | **+$32.99** (was −$235.26) | 43.1 bps | 2 fills, $0.07 | PumpSwap 207.2 · bun 207.2 |

**Ctd7's new headline is +$32.99 (43.1 bps on $7,660 measured).** The rule catches exactly the fill from last
session's note: the $1,912 bun/SOL PumpSwap buy at −1,230 bps (−$268). Its price was below all 96 peers, at
1.695e-6 against a peer range of 1.794e-6 to 2.063e-6.

## Please check

1. **Ctd7's risk line is now PumpSwap / bun at 207 bps on just 2 fills.** Those are bun's remaining measured fills
   after the sniper buy left. It's correct under the "no minimum size" rule, but a 2-fill bucket now leads the
   demo. A minimum (e.g. ≥ 3 fills or ≥ $500) would change that.
2. **6kD1 lost one fill:** a $1,069 STONK/SOL Orca buy at −34 bps, with only 4 peers in its window. With few
   peers, "beats all" is easier to hit. A minimum peer count for the rule (e.g. ≥ 10) would keep it measured.
   I didn't add one, since you didn't ask for it.
3. **Worse-than-all fills are common on calm pools** (13 of 75 in 6kD1, 21 of 81 in 76xX). That's expected: the
   wallet's size moves the pool more than the small peer trades do. It's only a tag and changes no numbers, but
   it shows up often in the Worst-fills table.

## Next 3 steps

1. Decide on points 1 and 2 above (thresholds or leave as is).
2. Push `fast-market-unreliable` and **deploy to Vercel** with `CG_KEY` and `ENABLE_EXPERIMENTAL_COREPACK=1`. Check
   `/?demo=1` (all 3 wallets) first, then a live 150-leg wallet's duration against the 60s `maxDuration`.
3. A screen recording of the demo: liquid → illiquid → launch-stage. It shows the callout with both reasons and
   the striped segment.
