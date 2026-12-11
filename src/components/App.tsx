"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import styled from "styled-components";
import { bps, price, short, time, usd } from "@/lib/format";
import type { Bucket, FillResult, MeasuredFill, MixKey, Reference, Report, RiskItem, UnmeasuredReason, UnreliableFill } from "@/lib/engine/types";
import { DEFAULT_DEMO, DEMO_WALLETS } from "@/lib/demo";
import {
  PEER_OUTLIER_MIN_BPS,
  PEER_OUTLIER_MIN_PEERS,
  RISK_MIN_FILLS,
  RISK_MIN_MEASURED_USD,
  VOLATILE_SPREAD,
  WINDOW_SECONDS,
} from "@/lib/engine/reference";
import { CostChart } from "./CostChart";
import { Methodology } from "./Methodology";

type State =
  | { kind: "idle" }
  | { kind: "loading"; wallet: string }
  | { kind: "error"; message: string }
  | { kind: "done"; report: Report };

const REASON: Record<UnmeasuredReason, string> = {
  "no-market-data": "No other trades in the pool within ±60s and no candle for that minute",
  "candle-is-own-trade": "The only market data that minute is this wallet's own trading",
  "no-quote-conversion": "Other pools traded the token, but nobody priced this pool's quote token to convert with",
  "bad-fill-data": "Swap amounts were zero or unreadable",
};

export const TIER_LABEL: Record<MixKey, string> = {
  "same-pool-peers": "Same-pool peers",
  "same-pool-candle": "Same-pool candle",
  "cross-pool-peers": "Cross-pool peers",
  unreliable: "Unreliable benchmark (not counted)",
  unmeasured: "Unmeasured",
};

/**
 * Categorical slots 1-3 in fixed order (validated on the dark surface); neutral gray = no reference.
 * Unreliable-benchmark fills (fast market or beats every peer) get the warning amber as diagonal stripes, so they don't read as a fourth tier
 * (and never as the orange candle tier).
 */
const TIER_COLOR: Record<MixKey, string> = {
  "same-pool-peers": "#338ced",
  "same-pool-candle": "#e76624",
  "cross-pool-peers": "#00a888",
  unreliable: "repeating-linear-gradient(135deg, #e0c068 0 3px, #5c4c18 3px 6px)",
  unmeasured: "#6b6b6b",
};

function referenceDetail(r: Reference): string {
  if (r.method === "same-pool-candle") return "1-min close";
  return `${r.sampleSize} trades ±${r.windowSeconds ?? 60}s`;
}

const pct = (x: number) => `${(x * 100).toFixed(0)}%`;

function unreliableWhy(f: UnreliableFill): string {
  if (f.reason === "fast-market") return `Fast market: peer prices spread ${pct(f.reference.spread ?? 0)}`;
  const { peerMin, peerMax } = f.reference;
  const edge = f.side === "buy" ? `below the lowest peer (${price(peerMin ?? 0)})` : `above the highest peer (${price(peerMax ?? 0)})`;
  return `Beat every peer: your price is ${edge}`;
}

export function App({ initialWallet, demo }: { initialWallet: string; demo: boolean }) {
  const [wallet, setWallet] = useState(initialWallet);
  const [state, setState] = useState<State>({ kind: "idle" });
  const started = useRef(false);

  const run = useCallback(async (w: string) => {
    const addr = w.trim();
    if (!addr) return;
    setWallet(addr);
    setState({ kind: "loading", wallet: addr });
    const url = new URL(window.location.href);
    url.searchParams.set("wallet", addr);
    window.history.replaceState(null, "", url);
    try {
      const res = await fetch(`/api/report?wallet=${encodeURIComponent(addr)}${demo ? "&demo=1" : ""}`);
      const body = await res.json();
      if (!res.ok) setState({ kind: "error", message: body.error ?? `Request failed (${res.status})` });
      else setState({ kind: "done", report: body as Report });
    } catch {
      setState({ kind: "error", message: "Couldn't reach the server. Check your connection and try again." });
    }
  }, [demo]);

  useEffect(() => {
    if (started.current) return;
    const first = initialWallet || (demo ? DEFAULT_DEMO.wallet : "");
    if (first) {
      started.current = true;
      void run(first);
    }
  }, [initialWallet, demo, run]);

  return (
    <Main>
      <Header>
        <h1>Hidden Slippage</h1>
        <p>
          Paste a Solana wallet. We rebuild its swaps from the last 7 days and compare each fill with what everyone
          else in the same pool was paying at that moment. The gap is the cost your DEX receipt never shows.
        </p>
      </Header>

      {demo && (
        <DemoBanner>
          <b>Offline demo.</b> Reports are replayed from CoinGecko responses recorded earlier. No live API calls are made,
          and only the recorded wallets below are available. <a href="/">Switch to live mode</a>
        </DemoBanner>
      )}

      <Form
        onSubmit={(e) => {
          e.preventDefault();
          void run(wallet);
        }}
      >
        <label htmlFor="wallet">Solana wallet address</label>
        <div>
          <input
            id="wallet"
            value={wallet}
            onChange={(e) => setWallet(e.target.value)}
            placeholder="e.g. 76xX3nW3e5KWvZW38f67bh8Jo2ufYGg9xgdHiuMvCz8j"
            spellCheck={false}
            autoComplete="off"
          />
          <button type="submit" disabled={state.kind === "loading" || !wallet.trim()}>
            {state.kind === "loading" ? "Analyzing…" : "Analyze"}
          </button>
        </div>
        <small>
          {demo ? "Recorded wallets: " : "No wallet handy? Try "}
          {DEMO_WALLETS.map((d, i) => (
            <span key={d.wallet}>
              {i > 0 && " · "}
              <button type="button" className="link" title={d.blurb} onClick={() => void run(d.wallet)}>
                {d.label}
              </button>
            </span>
          ))}
          {!demo && (
            <>
              {" "}
              · <a href={`/?demo=1&wallet=${DEFAULT_DEMO.wallet}`}>offline demo</a>
            </>
          )}
        </small>
      </Form>

      {state.kind === "loading" && (
        <Panel aria-live="polite">
          <Loading>
            <span className="dot" />{" "}
            {demo
              ? `Replaying the recorded run for ${short(state.wallet)}…`
              : `Pulling swaps for ${short(state.wallet)}, then every other trade in the same pools (and, where needed, other pools) around each fill. Usually 10–40 seconds for an active wallet.`}
          </Loading>
        </Panel>
      )}
      {state.kind === "error" && (
        <Panel role="alert">
          <ErrorText>{state.message}</ErrorText>
        </Panel>
      )}
      {state.kind === "done" && <ReportView report={state.report} />}

      <Footer>
        Market data from{" "}
        <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
          CoinGecko
        </a>{" "}
        onchain DEX API (GeckoTerminal). Built for the CoinGecko Long Tail hackathon. Not financial advice.
      </Footer>
    </Main>
  );
}

function ReportView({ report }: { report: Report }) {
  const t = report.totals;
  if (t.fills === 0) {
    return (
      <Panel>
        <h2>No swaps found</h2>
        <p className="muted">
          CoinGecko has no DEX swaps for {short(report.wallet)} in the last 7 days. Check the address, or try a wallet
          that trades more often.
        </p>
      </Panel>
    );
  }
  const measured = report.fills.filter((f): f is MeasuredFill => f.status === "measured");
  const worst = [...measured].sort((a, b) => b.costUsd - a.costUsd).slice(0, 15);
  const unmeasured = report.fills.filter((f) => f.status === "unmeasured");
  const unreliable = report.fills
    .filter((f): f is UnreliableFill => f.status === "unreliable")
    .sort((a, b) => Math.abs(b.costUsd) - Math.abs(a.costUsd));
  const showFastCol = unreliable.length > 0;
  const fast = t.unreliable.byReason["fast-market"];
  const beats = t.unreliable.byReason["beats-all-peers"];

  return (
    <>
      <Panel>
        <Hero>
          <div className="label">Hidden cost, last 7 days</div>
          <div className={`big ${t.costUsd > 0 ? "cost" : "gain"}`}>{usd(t.costUsd)}</div>
          <div className="sub">
            {t.avgBps !== null ? <>{bps(t.avgBps)} on </> : null}
            {usd(t.measuredNotionalUsd)} of measured volume, across {t.fills} swap legs in {t.txs} transactions
          </div>
          <RiskLine risk={report.risk} measured={t.measured} />
        </Hero>
        <Tiles>
          <Tile>
            <div className="k">Measured fills</div>
            <div className="v">{t.measured}</div>
            <div className="s">priced against the market at that moment</div>
          </Tile>
          <Tile $warn={t.unmeasured > 0}>
            <div className="k">Unmeasured fills</div>
            <div className="v">{t.unmeasured}</div>
            <div className="s">
              {usd(t.unmeasuredNotionalUsd)} of volume with no fair reference. Left out, <b>not counted as zero</b>.
            </div>
          </Tile>
          <Tile>
            <div className="k">Paid above market</div>
            <div className="v cost">{usd(t.grossCostUsd)}</div>
            <div className="s">sum of the fills that came in worse</div>
          </Tile>
          <Tile>
            <div className="k">Price improvement</div>
            <div className="v gain">{usd(t.improvementUsd)}</div>
            <div className="s">sum of the fills that came in better</div>
          </Tile>
        </Tiles>
        {t.unreliable.fills > 0 && (
          <Callout role="note">
            <b>
              ⚠ {t.unreliable.fills} {t.unreliable.fills === 1 ? "fill has" : "fills have"} an unreliable
              benchmark: measured, but not counted.
            </b>{" "}
            {usd(t.unreliable.notionalUsd)} of volume, with a gap to the ±{WINDOW_SECONDS}s median of{" "}
            <b>{usd(t.unreliable.costUsd)}</b> that is <b>not</b> in the figures above. They are listed below.
            <ul>
              {fast.fills > 0 && (
                <li>
                  <b>Fast market</b> ({fast.fills} {fast.fills === 1 ? "fill" : "fills"}, {usd(fast.costUsd)}): other
                  traders&apos; prices spread more than {VOLATILE_SPREAD * 100}% (interquartile range ÷ median), typical
                  of a token launch pumping or dumping within the minute, so the window mixes timing with execution.
                </li>
              )}
              {beats.fills > 0 && (
                <li>
                  <b>Beat every peer</b> ({beats.fills} {beats.fills === 1 ? "fill" : "fills"}, {usd(beats.costUsd)}):
                  your price was more than {PEER_OUTLIER_MIN_BPS} bps better than every one of at least{" "}
                  {PEER_OUTLIER_MIN_PEERS} other trades in the window, so the window doesn&apos;t describe the market you
                  traded in (e.g. a sniper entry just before a pump).
                </li>
              )}
            </ul>
          </Callout>
        )}
        <ReferenceMix mix={t.referenceMix} total={t.notionalUsd} />
        {report.source?.kind === "recording" && (
          <p className="muted small">
            Offline demo: replayed from CoinGecko responses recorded{" "}
            {new Date(report.source.recordedAt * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC.
          </p>
        )}
        <Attribution />
      </Panel>

      <Panel>
        <h2>Cost over time</h2>
        <p className="muted">
          Net slippage per {report.overTime.granularity} (UTC). Bars above the line are money lost to worse-than-market
          fills.
        </p>
        <CostChart buckets={report.overTime.buckets} granularity={report.overTime.granularity} />
        <Attribution />
      </Panel>

      <Panel>
        <h2>Worst fills</h2>
        <p className="muted">
          The {worst.length} measured fills that cost the most. Prices are in quote tokens per base token, as the pool
          trades them.
        </p>
        <TableWrap>
          <table>
            <thead>
              <tr>
                <th>Time (UTC)</th>
                <th>Pool</th>
                <th>DEX</th>
                <th>Side</th>
                <th className="n">Size</th>
                <th className="n">Your price</th>
                <th className="n">Market</th>
                <th className="n">Slippage</th>
                <th className="n">Cost</th>
                <th>Reference</th>
              </tr>
            </thead>
            <tbody>
              {worst.map((f) => (
                <tr key={f.id}>
                  <td>
                    <a href={`https://solscan.io/tx/${f.txHash}`} target="_blank" rel="noreferrer">
                      {time(f.ts)}
                    </a>
                  </td>
                  <td>{f.pool.name}</td>
                  <td>{f.pool.dexName}</td>
                  <td>{f.side === "buy" ? `Buy ${f.pool.base.symbol}` : `Sell ${f.pool.base.symbol}`}</td>
                  <td className="n">{usd(f.notionalUsd)}</td>
                  <td className="n">{price(f.execPrice)}</td>
                  <td className="n">{price(f.reference.price)}</td>
                  <td className={`n ${f.slippageBps > 0 ? "cost" : "gain"}`}>{bps(f.slippageBps)}</td>
                  <td className={`n ${f.costUsd > 0 ? "cost" : "gain"}`}>{usd(f.costUsd)}</td>
                  <td>
                    <TierTag $color={TIER_COLOR[f.reference.method]}>{TIER_LABEL[f.reference.method]}</TierTag>{" "}
                    <span className="muted">{referenceDetail(f.reference)}</span>
                    {f.worseThanAllPeers && (
                      <>
                        {" "}
                        <Flag
                          title={`Your price was more than ${PEER_OUTLIER_MIN_BPS} bps worse than every one of the ${f.reference.sampleSize} other trades in the window. Still counted in full.`}
                        >
                          worse than all peers
                        </Flag>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <Attribution />
      </Panel>

      <Split>
        <Panel>
          <h2>By token</h2>
          <BucketTable buckets={report.byToken} showFast={showFastCol} />
        </Panel>
        <Panel>
          <h2>By DEX</h2>
          <BucketTable buckets={report.byDex} showFast={showFastCol} />
        </Panel>
      </Split>

      {unreliable.length > 0 && (
        <Panel>
          <details>
            <summary>
              <h2>Unreliable-benchmark fills ({unreliable.length})</h2>{" "}
              <span className="muted">measured, not counted</span>
            </summary>
            <p className="muted">
              Priced the same way as every other fill, but either the market prices in the window spread more than{" "}
              {VOLATILE_SPREAD * 100}% (a fast market), or your price beat every other trade in the window by more than{" "}
              {PEER_OUTLIER_MIN_BPS} bps. Either way
              the gap mostly measures when you traded, not how well. These numbers are shown for reference and are
              left out of every cost figure and average above. Fills <i>worse</i> than every peer are not moved here:
              they stay counted.
            </p>
            <TableWrap>
              <table>
                <thead>
                  <tr>
                    <th>Time (UTC)</th>
                    <th>Pool</th>
                    <th>DEX</th>
                    <th>Side</th>
                    <th className="n">Size</th>
                    <th className="n">Your price</th>
                    <th className="n">Median</th>
                    <th className="n">Gap (not counted)</th>
                    <th>Why</th>
                    <th>Reference</th>
                  </tr>
                </thead>
                <tbody>
                  {unreliable.map((f) => (
                    <tr key={f.id}>
                      <td>
                        <a href={`https://solscan.io/tx/${f.txHash}`} target="_blank" rel="noreferrer">
                          {time(f.ts)}
                        </a>
                      </td>
                      <td>{f.pool.name}</td>
                      <td>{f.pool.dexName}</td>
                      <td>{f.side === "buy" ? `Buy ${f.pool.base.symbol}` : `Sell ${f.pool.base.symbol}`}</td>
                      <td className="n">{usd(f.notionalUsd)}</td>
                      <td className="n">{price(f.execPrice)}</td>
                      <td className="n">{price(f.reference.price)}</td>
                      <td className="n muted">
                        {bps(f.slippageBps)} · {usd(f.costUsd)}
                      </td>
                      <td>{unreliableWhy(f)}</td>
                      <td>
                        <span className="muted">
                          {TIER_LABEL[f.reference.method]}, {referenceDetail(f.reference)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </details>
        </Panel>
      )}

      {unmeasured.length > 0 && (
        <Panel>
          <details>
            <summary>
              <h2>Unmeasured fills ({unmeasured.length})</h2>
            </summary>
            <p className="muted">
              We only report slippage when there is an honest reference price. These fills had none, so they are left
              out of every cost figure above rather than counted as zero.
            </p>
            <TableWrap>
              <table>
                <thead>
                  <tr>
                    <th>Time (UTC)</th>
                    <th>Pool</th>
                    <th>DEX</th>
                    <th className="n">Size</th>
                    <th>Why</th>
                  </tr>
                </thead>
                <tbody>
                  {unmeasured.map((f: FillResult) => (
                    <tr key={f.id}>
                      <td>
                        <a href={`https://solscan.io/tx/${f.txHash}`} target="_blank" rel="noreferrer">
                          {time(f.ts)}
                        </a>
                      </td>
                      <td>{f.pool.name}</td>
                      <td>{f.pool.dexName}</td>
                      <td className="n">{usd(f.notionalUsd)}</td>
                      <td>
                        <TierTag $color={TIER_COLOR.unmeasured}>Unmeasured</TierTag>{" "}
                        <span className="muted">{f.status === "unmeasured" ? REASON[f.reason] : ""}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </details>
        </Panel>
      )}

      <Panel>
        <Methodology notes={report.notes} />
        <p className="muted">
          Report for{" "}
          <a href={`https://solscan.io/account/${report.wallet}`} target="_blank" rel="noreferrer">
            {short(report.wallet)}
          </a>
          , generated {new Date(report.generatedAt * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC.
        </p>
      </Panel>
    </>
  );
}

function ReferenceMix({ mix, total }: { mix: Report["totals"]["referenceMix"]; total: number }) {
  const order = ["same-pool-peers", "same-pool-candle", "cross-pool-peers", "unreliable", "unmeasured"] as const;
  return (
    <MixWrap>
      <div className="title">How each fill was priced (share of volume)</div>
      <div className="bar" role="img" aria-label="Reference mix by volume">
        {order.map((k) =>
          mix[k].notionalUsd > 0 ? (
            <span key={k} style={{ flexGrow: mix[k].notionalUsd, background: TIER_COLOR[k] }} />
          ) : null,
        )}
      </div>
      <ul>
        {order.map((k) => (k === "unreliable" && mix[k].fills === 0 ? null : (
          <li key={k}>
            <i style={{ background: TIER_COLOR[k] }} />
            {TIER_LABEL[k]} <b>{total > 0 ? ((mix[k].notionalUsd / total) * 100).toFixed(0) : 0}%</b>
            <span className="muted">
              {" "}
              ({mix[k].fills} {mix[k].fills === 1 ? "fill" : "fills"})
            </span>
          </li>
        )))}
      </ul>
    </MixWrap>
  );
}

function BucketTable({ buckets, showFast }: { buckets: Bucket[]; showFast: boolean }) {
  return (
    <TableWrap>
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th className="n">Fills</th>
            <th className="n">Unmeasured</th>
            {showFast && (
              <th className="n" title="Unreliable-benchmark fills (fast market or beat every peer): measured, not counted">
                Not counted
              </th>
            )}
            <th className="n">Volume</th>
            <th className="n">Avg</th>
            <th className="n">Cost</th>
          </tr>
        </thead>
        <tbody>
          {buckets.map((b) => (
            <tr key={b.key}>
              <td>{b.label}</td>
              <td className="n">{b.fills}</td>
              <td className="n">{b.unmeasured || ""}</td>
              {showFast && <td className="n">{b.unreliable || ""}</td>}
              <td className="n">{usd(b.notionalUsd)}</td>
              <td className="n">{bps(b.avgBps)}</td>
              <td className={`n ${b.measured === 0 ? "muted" : b.costUsd > 0 ? "cost" : "gain"}`}>
                {b.measured > 0 ? usd(b.costUsd) : b.unreliable > 0 ? "unreliable only" : "not measurable"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Attribution />
    </TableWrap>
  );
}

/**
 * One line under the headline: where the wallet pays the most, per dollar traded (measured fills only).
 * Only buckets with enough measured fills and volume are ranked; otherwise it says so.
 */
function RiskLine({ risk, measured }: { risk: Report["risk"]; measured: number }) {
  if (measured === 0) return null;
  const part = (kind: string, plural: string, r: RiskItem | null) =>
    r ? (
      <span>
        Worst {kind} <b>{r.label}</b> <span className={r.avgBps > 0 ? "cost" : "gain"}>{bps(r.avgBps)}</span>{" "}
        <span className="muted">
          on {usd(r.measuredNotionalUsd)} ({r.measured} fills, {r.of > 1 ? `of ${r.of} ranked ${plural}` : `only ${kind} ranked`})
        </span>
      </span>
    ) : (
      <span>
        Worst {kind}: <span className="muted">not enough measured volume to rank</span>
      </span>
    );
  return (
    <Risk>
      {!risk.worstDex && !risk.worstToken ? (
        <span className="muted">Worst DEX / token: not enough measured volume to rank</span>
      ) : (
        <>
          {part("DEX", "DEXes", risk.worstDex)}
          <span className="sep"> · </span>
          {part("token", "tokens", risk.worstToken)}
        </>
      )}
      <span className="muted">
        {" "}
        (volume-weighted, measured fills only; ranked with ≥{RISK_MIN_FILLS} fills and ≥{usd(RISK_MIN_MEASURED_USD)})
      </span>
    </Risk>
  );
}

function Attribution() {
  return (
    <Attr>
      Data:{" "}
      <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
        CoinGecko
      </a>
    </Attr>
  );
}

/* ---------- styles ---------- */

const Main = styled.main`
  max-width: 1080px;
  margin: 0 auto;
  padding: 40px 20px 60px;
  font-size: 15px;
  line-height: 1.5;
  a {
    color: #9dc8f7;
  }
  .muted {
    color: #9c9c9c;
  }
  .small {
    font-size: 12px;
    margin-top: 10px;
  }
  .cost {
    color: #eb6263;
  }
  .gain {
    color: #519ced;
  }
  h2 {
    font-size: 17px;
    margin: 0 0 4px;
    display: inline-block;
  }
  p {
    margin: 4px 0 14px;
  }
`;

const Header = styled.header`
  margin-bottom: 24px;
  h1 {
    font-size: 30px;
    margin: 0 0 8px;
    letter-spacing: -0.02em;
  }
  p {
    color: #9c9c9c;
    max-width: 680px;
    margin: 0;
  }
`;

const Form = styled.form`
  margin-bottom: 24px;
  label {
    display: block;
    font-size: 13px;
    color: #9c9c9c;
    margin-bottom: 6px;
  }
  > div {
    display: flex;
    gap: 8px;
  }
  input {
    flex: 1;
    min-width: 0;
    background: #191919;
    border: 1px solid #474747;
    border-radius: 8px;
    color: #efefef;
    font: 14px ui-monospace, SFMono-Regular, Menlo, monospace;
    padding: 11px 12px;
  }
  input:focus-visible {
    outline: 2px solid #338ced;
    outline-offset: 1px;
  }
  button[type="submit"] {
    background: #efefef;
    color: #0b0b0b;
    border: 0;
    border-radius: 8px;
    padding: 0 20px;
    font-weight: 600;
    font-size: 14px;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  small {
    display: block;
    margin-top: 8px;
    color: #9c9c9c;
  }
  .link {
    background: none;
    border: 0;
    padding: 0;
    color: #9dc8f7;
    text-decoration: underline;
    cursor: pointer;
    font: inherit;
  }
`;

const Panel = styled.section`
  background: #191919;
  border: 1px solid #262626;
  border-radius: 12px;
  padding: 20px;
  margin-bottom: 16px;
  details summary {
    cursor: pointer;
  }
`;

const Hero = styled.div`
  margin-bottom: 18px;
  .label {
    color: #9c9c9c;
    font-size: 13px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .big {
    font-size: 48px;
    font-weight: 700;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
    line-height: 1.15;
  }
  .sub {
    color: #9c9c9c;
  }
`;

const Tiles = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 10px;
`;

const Tile = styled.div<{ $warn?: boolean }>`
  border: 1px solid ${(p) => (p.$warn ? "#6b5a1e" : "#303030")};
  border-radius: 10px;
  padding: 12px 14px;
  .k {
    font-size: 13px;
    color: #9c9c9c;
  }
  .v {
    font-size: 24px;
    font-weight: 650;
    font-variant-numeric: tabular-nums;
  }
  .s {
    font-size: 12px;
    color: #9c9c9c;
  }
`;

const TableWrap = styled.div`
  overflow-x: auto;
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  th {
    text-align: left;
    font-weight: 500;
    color: #9c9c9c;
    border-bottom: 1px solid #303030;
    padding: 6px 8px;
    white-space: nowrap;
  }
  td {
    padding: 7px 8px;
    border-bottom: 1px solid #242424;
    white-space: nowrap;
  }
  .n {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
`;

const Split = styled.div``;

const Attr = styled.div`
  margin-top: 10px;
  font-size: 11px;
  color: #7a7a7a;
  text-align: right;
  a {
    color: #9c9c9c;
  }
`;

const Loading = styled.div`
  display: flex;
  gap: 10px;
  align-items: center;
  color: #c9c9c9;
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #338ced;
    flex: none;
    animation: pulse 1s ease-in-out infinite alternate;
  }
  @keyframes pulse {
    from {
      opacity: 0.3;
    }
    to {
      opacity: 1;
    }
  }
`;

const ErrorText = styled.div`
  color: #eb6263;
`;

const Footer = styled.footer`
  margin-top: 28px;
  font-size: 12px;
  color: #7a7a7a;
`;

const DemoBanner = styled.div`
  border: 1px solid #1b64be;
  background: #0e1a2b;
  border-radius: 10px;
  padding: 10px 14px;
  margin-bottom: 18px;
  font-size: 14px;
`;

const Callout = styled.div`
  margin-top: 12px;
  border: 1px solid #6b5a1e;
  background: #1f1a0b;
  border-radius: 10px;
  padding: 10px 14px;
  font-size: 13px;
  color: #e6dcc0;
  ul {
    margin: 6px 0 0;
    padding-left: 18px;
  }
`;

const MixWrap = styled.div`
  margin-top: 16px;
  .title {
    font-size: 13px;
    color: #9c9c9c;
    margin-bottom: 6px;
  }
  .bar {
    display: flex;
    gap: 2px;
    height: 10px;
    border-radius: 5px;
    overflow: hidden;
  }
  .bar span {
    flex-basis: 0;
    min-width: 3px;
  }
  ul {
    list-style: none;
    padding: 0;
    margin: 8px 0 0;
    display: flex;
    flex-wrap: wrap;
    gap: 6px 18px;
    font-size: 13px;
  }
  li {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  i {
    width: 10px;
    height: 10px;
    border-radius: 2px;
    display: inline-block;
  }
`;

const Flag = styled.span`
  display: inline-block;
  border: 1px solid #7a3b2a;
  color: #f0a58c;
  border-radius: 4px;
  padding: 0 5px;
  font-size: 11px;
  white-space: nowrap;
`;

const TierTag = styled.span<{ $color: string }>`
  display: inline-flex;
  align-items: center;
  gap: 5px;
  &::before {
    content: "";
    width: 8px;
    height: 8px;
    border-radius: 2px;
    background: ${(p) => p.$color};
  }
`;

const Risk = styled.div`
  margin-top: 8px;
  font-size: 14px;
  color: #c9c9c9;
  .sep {
    color: #6b6b6b;
  }
`;
