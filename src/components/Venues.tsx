"use client";
import styled from "styled-components";
import { bps, short, usd } from "@/lib/format";
import { PEER_OUTLIER_MIN_PEERS, VENUE_MIN_GAP_BPS } from "@/lib/engine/reference";
import type { VenuePool, VenueReport, VenueSkipReason } from "@/lib/engine/types";
import { plural, share } from "./inspect";
import { Attribution, TokenLogo } from "./shared";

/** Why fills have no venue comparison, in the order they are listed. */
const SKIP_LABEL: Record<VenueSkipReason, string> = {
  "set-aside": "set aside",
  unmeasured: "unmeasured",
  "cross-pool-reference": "priced from other pools already",
  "own-pool-thin": `fewer than ${PEER_OUTLIER_MIN_PEERS} trades in your pool`,
  "request-cap": "over the request cap",
  "fetch-failed": "market data failed to load",
  "no-other-pool": "no other pool active enough for your size",
  "no-quote-conversion": "quote token unpriced",
  "fast-market": "fast market across pools",
};

const Pool = ({ pool }: { pool: VenuePool }) => (
  <span className="pool">
    <span className="pn" title={pool.name ?? pool.address}>
      {pool.name ?? short(pool.address)}
    </span>
    <span className="sub">{pool.dexName ?? "Unknown DEX"}</span>
  </span>
);

/**
 * Venue cost per token: the pool used against the best other pool it could have used in the same minute. Hindsight, and apart from net
 * cost. Explicit table roles, because phones re-lay the rows as grids and would otherwise lose the semantics.
 */
export function BetterVenues({ venue }: { venue: VenueReport }) {
  const scale = Math.max(0, ...venue.byToken.map((t) => t.costUsd));
  const skipped = (Object.keys(SKIP_LABEL) as VenueSkipReason[]).filter((k) => venue.skipped[k].fills > 0);
  return (
    <Wrap>
      {venue.evaluated > 0 && (
        <p className="count num">
          <b>
            Materially better on {venue.better} of {plural(venue.evaluated, "evaluated fill")}
          </b>{" "}
          <span>Gaps of {VENUE_MIN_GAP_BPS} bps or less are within noise and cost $0.</span>
        </p>
      )}
      {venue.byToken.length > 0 ? (
        <table role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col" className="c-name">
                Token
              </th>
              <th role="columnheader" scope="col" className="c-pool">
                Pool used
              </th>
              <th role="columnheader" scope="col" className="c-pool">
                Best pool
              </th>
              <th role="columnheader" scope="col" className="n c-share">
                Materially better
              </th>
              <th role="columnheader" scope="col" className="n c-gap">
                Avg gap
              </th>
              <th role="columnheader" scope="col" className="n c-cost">
                Venue cost
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {venue.byToken.map((t) => (
              <tr role="row" key={t.key}>
                <th role="rowheader" scope="row" className="name">
                  <TokenLogo token={{ address: t.key, symbol: t.label }} />
                  <span className="what">
                    <span className="nm">{t.label}</span>
                    <span className="sub">
                      <span className="num">{usd(t.evaluatedNotionalUsd)}</span> evaluated
                    </span>
                  </span>
                </th>
                <td role="cell" className="used">
                  <span className="lbl">Pool used</span>
                  <Pool pool={t.top?.used ?? t.mainPool} />
                </td>
                <td role="cell" className="best">
                  <span className="lbl">Best pool</span>
                  {t.top ? (
                    <>
                      <Pool pool={t.top.best} />
                      {t.pairs > 1 && (
                        <span className="sub" title="Shown: the pair with the most venue cost">
                          +{plural(t.pairs - 1, "other pair")}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="own">None materially better</span>
                  )}
                </td>
                <td role="cell" className="n shr">
                  <span className="lbl">Materially better</span>
                  <span className="num">{share(t.better / t.evaluated)}</span>
                  <span className="sub num">
                    {t.better} of {plural(t.evaluated, "fill")}
                  </span>
                </td>
                <td role="cell" className="n gap">
                  <span className="lbl">Avg gap</span>
                  <span className="num">{bps(t.avgBps)}</span>
                </td>
                <td role="cell" className="n cost">
                  <span className="amt num">{usd(t.costUsd)}</span>
                  <span className="bar" aria-hidden>
                    <i style={{ width: t.costUsd > 0 ? `max(2px, ${((t.costUsd / scale) * 100).toFixed(3)}%)` : 0 }} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty">No fill could be compared with another pool.</p>
      )}
      <div className="foot">
        {skipped.length > 0 && (
          <p className="num">
            <b>{plural(venue.fills - venue.evaluated, "fill")} not evaluated:</b>{" "}
            {skipped.map((k) => `${venue.skipped[k].fills} ${SKIP_LABEL[k]}`).join(", ")}.
            {venue.skipped["request-cap"].fills > 0 &&
              ` Used ${venue.requests} of at most ${venue.maxRequests} extra requests.`}
          </p>
        )}
        <Attribution />
      </div>
    </Wrap>
  );
}

const Wrap = styled.div`
  margin-top: 10px;
  .count {
    margin: 0 0 18px;
    font-size: 15px;
    color: var(--muted);
  }
  .count b {
    margin-right: 8px;
    font-weight: 600;
    color: var(--ink);
  }
  table {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
    font-size: 15px;
  }
  th,
  td {
    padding: 0 12px;
    text-align: left;
    font-weight: 400;
    border-bottom: 1px solid var(--line);
  }
  thead th {
    padding-top: 12px;
    padding-bottom: 10px;
    font-size: 13.5px;
    font-weight: 500;
    color: var(--ink-2);
    white-space: nowrap;
    vertical-align: bottom;
    border-top: 1px solid var(--line-strong);
    border-bottom-color: var(--line-strong);
  }
  tbody th,
  tbody td {
    height: 84px;
    vertical-align: middle;
    line-height: 1.35;
  }
  th:first-child {
    padding-left: 6px;
  }
  th:last-child,
  td:last-child {
    padding-right: 6px;
  }
  .c-name {
    width: 18%;
  }
  .c-pool {
    width: 19%;
  }
  .c-share {
    width: 15%;
  }
  .c-gap {
    width: 12%;
  }
  .c-cost {
    width: 17%;
  }
  .n,
  thead .n {
    text-align: right;
  }
  .sub {
    display: block;
    margin-top: 2px;
    font-size: 13.5px;
    color: var(--muted);
  }
  .name .tlogo {
    float: left;
    margin: 2px 10px 0 0;
  }
  .what {
    display: block;
    overflow: hidden;
  }
  .nm {
    display: block;
    font-size: 16px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .pool,
  .pn {
    display: block;
  }
  .pn {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .own,
  .gap {
    color: var(--ink-2);
  }
  .amt {
    display: block;
    font-family: var(--font-display);
    font-size: 19px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  .bar {
    display: block;
    height: 5px;
    margin-top: 7px;
    border-radius: 3px;
    background: var(--line);
    overflow: hidden;
  }
  .bar i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: #b9a6ff;
  }
  .lbl {
    display: none;
  }
  .empty {
    margin: 0;
    color: var(--ink-2);
  }
  .foot {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 6px 24px;
    padding-top: 12px;
    > p {
      margin: 0;
      font-size: 13.5px;
      color: var(--muted);
      max-width: 80ch;
    }
    > p:last-child {
      margin-left: auto;
      font-size: 13px;
    }
    b {
      font-weight: 500;
      color: var(--ink-2);
    }
  }

  /* Phones: one block per token. Token and cost on top, the two pools side by side, then share and gap. */
  @media (max-width: 719px) {
    table,
    tbody {
      display: block;
    }
    thead {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
    tbody tr {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 14px 16px;
      padding: 16px 2px;
      border-bottom: 1px solid var(--line);
    }
    tbody tr:first-child {
      border-top: 1px solid var(--line-strong);
    }
    tbody th,
    tbody td {
      display: block;
      height: auto;
      padding: 0;
      border: 0;
    }
    .cost {
      order: 1;
    }
    .name {
      order: 0;
    }
    .used,
    .best,
    .shr,
    .gap {
      order: 2;
      text-align: left;
    }
    .lbl {
      display: block;
      font-size: 12.5px;
      color: var(--muted);
    }
  }
`;
