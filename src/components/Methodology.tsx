"use client";
import styled from "styled-components";
import {
  MAX_OWN_SHARE_OF_CANDLE,
  MIN_REFERENCE_TRADES,
  PEER_OUTLIER_MIN_BPS,
  PEER_OUTLIER_MIN_PEERS,
  RISK_MIN_FILLS,
  RISK_MIN_MEASURED_USD,
  VOLATILE_SPREAD,
  WINDOW_SECONDS,
} from "@/lib/engine/reference";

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
              <b>Unmeasured</b>: no reference at all. Shown and counted, but left out of every cost figure. Never
              counted as zero.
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
          <b>Fast markets (measured, unreliable benchmark)</b>: for the peer tiers we take the market prices in the
          window and divide their interquartile range (75th minus 25th percentile) by their median. Above{" "}
          {VOLATILE_SPREAD * 100}%, the market moved too fast for a ±{WINDOW_SECONDS}s median to separate execution
          from timing (e.g. a token launch running up 50% within the minute), so the fill gets its own state. We
          still price it and show it in its own list, with count, volume and dollar gap, and as its own segment of
          the reference mix, but it is left out of net cost, paid/improvement totals, every average and the
          worst-DEX/token line. On calm pools the spread is well under 1%; on the liquid and illiquid demo wallets
          every fill is under 2%.
        </li>
        <li>
          <b>Outliers (one-directional)</b>: on the peer tiers, a fill whose price is <i>better</i> than every peer
          price in its window by more than {PEER_OUTLIER_MIN_BPS} bps (a buy below the lowest, a sell above the
          highest) gets the same treatment as a fast-market fill: priced and listed, but not counted. A fill{" "}
          <i>worse</i> than every peer by more than {PEER_OUTLIER_MIN_BPS} bps (e.g. a sandwiched trade) stays measured
          and counted, tagged &ldquo;worse than all peers&rdquo;. Both tags need at least {PEER_OUTLIER_MIN_PEERS} peer
          trades in the window. The thresholds are symmetric and small samples aren&apos;t judged; the rule is
          one-directional so it can only remove implausible gains, never hide real costs.
        </li>
        <li>
          <b>Worst DEX / token</b>: the DEX and the token with the highest volume-weighted slippage (cost ÷ measured
          volume, in bps), counting measured fills only. A DEX or token is only ranked with at least {RISK_MIN_FILLS}{" "}
          measured fills and ${RISK_MIN_MEASURED_USD.toLocaleString("en-US")} of measured volume; if none qualifies the
          line says there isn&apos;t enough measured volume to rank.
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
