"use client";
import styled from "styled-components";
import { MAX_OWN_SHARE_OF_CANDLE, MIN_REFERENCE_TRADES, VOLATILE_SPREAD, WINDOW_SECONDS } from "@/lib/engine/reference";

/** Short, expandable explanation of how every number on the page is produced. Mirrors README "Methodology". */
export function Methodology({ notes }: { notes: string[] }) {
  return (
    <details>
      <summary>
        <h2>Methodology</h2> <span className="muted">how each fill is priced</span>
      </summary>
      <List>
        <li>
          <b>Your price</b>: for each swap leg, quote tokens ÷ base tokens, from the onchain amounts. A multi-hop
          route counts each pool leg on its own.
        </li>
        <li>
          <b>Market price</b>: the first of these that applies.
          <ol>
            <li>
              <b>Same-pool peers</b>: median price of other traders&apos; trades in the same pool within ±
              {WINDOW_SECONDS}s. Needs at least {MIN_REFERENCE_TRADES}.
            </li>
            <li>
              <b>Same-pool candle</b>: that minute&apos;s closing price, unless more than{" "}
              {MAX_OWN_SHARE_OF_CANDLE * 100}% of the minute&apos;s volume was this wallet (then it&apos;s your own price).
            </li>
            <li>
              <b>Cross-pool peers</b>: median USD price of other traders&apos; trades of the same token in other pools
              within ±{WINDOW_SECONDS}s (at least {MIN_REFERENCE_TRADES}), converted into this pool&apos;s quote token
              using the market USD price of that quote token in the same trades. If a busy window can&apos;t be
              fetched in full, the window shrinks evenly around the fill.
            </li>
            <li>
              <b>Unmeasured</b>: shown and counted, but left out of every cost figure. Never counted as zero.
            </li>
          </ol>
          Your own transactions, other trades by your wallet, and trades CoinGecko marks as anomalous are always
          left out.
        </li>
        <li>
          <b>Cost</b>: how much worse your price was than the market price, times the size, in USD. Negative means
          you beat the market. Fees charged inside the pool are part of your price, so they count as cost.
        </li>
        <li>
          <b>Fast markets</b>: when the market prices spread more than {VOLATILE_SPREAD * 100}% (interquartile range)
          within the window, the fill is flagged. There a ±{WINDOW_SECONDS}s benchmark mixes execution with timing.
        </li>
        <li>
          The API&apos;s per-trade USD prices are worked out from each trade itself, so we compare in the pool&apos;s
          own token units and use USD only to convert.
        </li>
        {notes.map((n) => (
          <li key={n} className="note">
            {n}
          </li>
        ))}
      </List>
    </details>
  );
}

const List = styled.ul`
  padding-left: 18px;
  color: #c9c9c9;
  margin-top: 12px;
  li {
    margin-bottom: 8px;
  }
  ol {
    margin: 6px 0;
    padding-left: 20px;
  }
  .note {
    color: #e0c068;
  }
`;
