# Morning report: session 7 (2026-12-13)

**Venue cost in hindsight** is built and merged into **`main`** from `venue-cost`. 111 tests pass (the 76 existing ones unmodified), types check,
`next build` passes.

| Wallet | Net hidden cost (unchanged) | Venue cost | Evaluated | Materially better | Requests |
|---|---|---|---|---|---|
| 6kD1 | $96.15 | **$30.94** | 24 of 82 | 10 | 34 |
| 76xX | $239 | **$0.00** | 31 of 85 | 0 | 25 |
| Ctd7 | $32.99 | **$4.06** | 34 of 150 | 1 | 35 |

## The four rules

The first version let any pool with 3 trades be "best" and showed $7,155 / $376 / $20.82, mostly dust pools and one
mispriced quote token (STONK / VCF). Now another pool counts only if:

1. it trades the token against SOL, USDC or USDT (`VENUE_QUOTE_TOKENS`);
2. other traders moved at least the fill's size through it within the ±60s;
3. both it and the own pool have at least 10 trades by other traders in the ±60s (`PEER_OUTLIER_MIN_PEERS`, the outlier
   rules' minimum), so candle-priced fills are out too;
4. it beats the own pool by more than 25 bps (`VENUE_MIN_GAP_BPS`). Up to that the cost is 0 ("within noise"); above it the
   whole gap counts.

A fill with no pool passing 1–3 is "not evaluated", not 0: 17 + 14 thin own pools on 6kD1, 11 + 7 on 76xX, 2 + 0 on Ctd7.

The docs say that no pools are compared and no fill is called an outlier on fewer than 10 trades. They don't say "nothing
in the app", because execution cost still accepts a 3-trade median or a candle.

## Please check

- All 10 materially better fills on 6kD1 are STONK buys from one 3-minute burst (Dec 9, 23:52–23:55 UTC), so the $30.94
  describes one episode.
- SOL fills are never evaluated: ±60s of SOL is hundreds of pages. That is 10 fills on 6kD1 and 3 on 76xX. The
  methodology panel and README say so.

## What changed

- `src/lib/engine/venue.ts` (pure), the paging step in `src/lib/analyze.ts` (at most 40 requests), constants in
  `reference.ts`. Three filters of the cross-pool tier were pulled into shared helpers; results are the same.
- Everything in the three replayed reports except the new `venue` field is byte-identical to `main`.
- **Checked with independent Python** from the raw recorded responses: every fill's gap and cost match
  on all three wallets. One is pinned as a test (Ctd7, FRONTIER/SOL Raydium buy, $1,044, tx `2tiFJ7X2…`): 39.0231 bps /
  $4.0629 in both.
- **Live timing, Ctd7 (150 legs):** 18.7 s with venue cost, 14.2 s without, measured on the branch.
- UI: the line under Net hidden cost, the "Better venues" section, and a "Venue cost" methodology topic.
- Fixtures: venue responses added with `scripts/record-venue.ts`. A few responses from earlier versions of the
  rules are no longer requested and can be deleted. `fixtures/*/report.snapshot.json` were already out of date on `main` (older
  engine) and nothing reads them, so they were left alone.

---

# Earlier: session 6 (2026-12-11)

All five items are done, and they're live. Commit `eb2d398` on **`ui-receipt-redesign`** was fast-forwarded into
**`main`** and pushed. Vercel built it, and the production deploy is **Ready** at
**https://solana-execution-quality.vercel.app**. **64 tests pass**, types check, and `next build` passes. The engine
(`src/lib/**`) is untouched: only `src/components/`, the README, `.gitignore` and `docs/images/` changed.

Try it: https://solana-execution-quality.vercel.app/?demo=1&wallet=Ctd7qXMWD9WxJkfXNEhb9DFY6RDsDyfv9MMWKi36t1PK

**Later the same day (`282dc77`, on `main`):** a subtle ambient page background. It has a static grain tile, plus two
slow header glows and a tick tape that animate with transforms only. Both fade to the plain background before the
statement and plot. Text contrast is unchanged, reduced motion turns the animation off, and it pauses in hidden tabs.

## What changed

1. **Desktop tables fit at every width.** Before, Ctd7 overflowed badly: Worst fills was 1251px in a 1160px box,
   the set-aside table was 1755px, and By token / By DEX were 582 / 617px in 556px. Now:
   - **Pool / DEX** share one cell, with the DEX on a second, muted line. **Your price / Market** (or Median) do
     the same, right-aligned so the digits line up.
   - **Reference** puts the tier on line 1 and the sample ("17 trades ±60s") on line 2.
   - **Gap (not counted)** puts the bps on line 1 and the dollars on line 2.
   - Text cells (side, why, pool) may wrap. Numbers never wrap.
   - "Why" is capped at 28ch.
   - The timestamp can split into date and clock.
   - Cell padding went from 10px to 8px.
   - In the bucket tables, "Unmeasured" is now "Unmeas." (the full word is in the `<abbr>` title), and "set aside
     only" is now "set aside".
   - **By token / By DEX** now sit side by side only from 1200px up. Below that they stack, because half of a
     1024px screen (454px) can't hold 7 numeric columns.
   - **Verified** by measuring scrollWidth against clientWidth for every table, with all drawers open and all
     folds expanded. All 3 wallets fit at 1024, 1280 and 1440 locally, and at 1024 and 1440 on production. Phones
     (390px) still get the card layout, and the page doesn't scroll sideways.
2. **Axis breaks.** Where consecutive fills are more than 1h apart (`GAP_BREAK_SECONDS` in `FillPlot.tsx`), the
   time axis is cut with a small `//` mark between the two slots.
   - The caption now says "fills evenly spaced in time order … // a gap of more than 1 h between fills".
   - Methodology says that equal spacing isn't equal time and explains the mark. So does the README.
   - Each demo wallet has exactly one such gap: 6kD1 27h, 76xX 35h, Ctd7 1.1h.
3. **Bucket order.** Buckets with counted fills come first, in the engine's order. Buckets with only unmeasured
   fills come next. Buckets where every priced fill was set aside fold behind "+ N set-aside tokens / DEXes", which
   uses the singular when N is 1. They show dimmed when expanded.
   - On Ctd7 that leaves 4 tokens and 4 DEXes visible, with **+11 tokens** and **+2 DEXes** folded.
   - 6kD1 and 76xX have no folds.
4. **Repo housekeeping.** `AGENTS.md` and `docs/screenshots/` are in `.gitignore`. There are 3 JPGs in
   `docs/images/`, and the README shows them under the intro:
   - `liquid-1440.jpg` (139 KB)
   - `launch-stage-1440.jpg` (140 KB)
   - `liquid-390.jpg` (56 KB)
5. **Production check (`?demo=1`, all 3 wallets).** The headline numbers match the replays: 6kD1 **$96.15** /
   8.8 bps, 76xX **$239** / 29.9 bps, Ctd7 **$32.99** / 43.1 bps. Every table fits, and the break mark and caption
   both render.

## Please check

1. **The Worst fills table lost two columns** because of the merges: there's no separate DEX or Market column
   any more. The information is all still there, on the second line. If you'd rather keep separate price columns
   at 1440, they fit there; only 1024 forces the stack.
2. **The 390px screenshot is at 1× scale** (390×844), so it's small in the README. If you want it sharper,
   re-shoot it at 2×: it will still be under 300 KB.
3. Still open from session 5: "worse than all peers" never fires on the demo wallets at the 100 bps threshold.

## Next 3 steps

1. Time a live 150-leg wallet on production against the 60s `maxDuration` (`CG_KEY` must be set in Vercel).
2. Record the demo: liquid → illiquid → launch-stage.
3. Decide on point 1 above.
