"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import styled from "styled-components";
import { bps, price, short, time, usd } from "@/lib/format";
import type { Bucket, FillResult, MeasuredFill, Report, UnmeasuredReason } from "@/lib/engine/types";
import { CostChart } from "./CostChart";

const DEMO_WALLET = "76xX3nW3e5KWvZW38f67bh8Jo2ufYGg9xgdHiuMvCz8j";

type State =
  | { kind: "idle" }
  | { kind: "loading"; wallet: string }
  | { kind: "error"; message: string }
  | { kind: "done"; report: Report };

const REASON: Record<UnmeasuredReason, string> = {
  "no-market-data": "No other trades in the pool within ±60s and no candle for that minute",
  "candle-is-own-trade": "The only market data that minute is this wallet's own trading",
  "bad-fill-data": "Swap amounts were zero or unreadable",
};

export function App({ initialWallet }: { initialWallet: string }) {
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
      const res = await fetch(`/api/report?wallet=${encodeURIComponent(addr)}`);
      const body = await res.json();
      if (!res.ok) setState({ kind: "error", message: body.error ?? `Request failed (${res.status})` });
      else setState({ kind: "done", report: body as Report });
    } catch {
      setState({ kind: "error", message: "Couldn't reach the server. Check your connection and try again." });
    }
  }, []);

  useEffect(() => {
    if (initialWallet && !started.current) {
      started.current = true;
      void run(initialWallet);
    }
  }, [initialWallet, run]);

  return (
    <Main>
      <Header>
        <h1>Hidden Slippage</h1>
        <p>
          Paste a Solana wallet. We rebuild its swaps from the last 7 days and compare each fill with what everyone
          else in the same pool was paying at that moment. The gap is the cost your DEX receipt never shows.
        </p>
      </Header>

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
          No wallet handy?{" "}
          <button type="button" className="link" onClick={() => void run(DEMO_WALLET)}>
            Try an active trader
          </button>
        </small>
      </Form>

      {state.kind === "loading" && (
        <Panel aria-live="polite">
          <Loading>
            <span className="dot" /> Pulling swaps for {short(state.wallet)}, then every other trade in the same pools
            around each fill. Usually 10–40 seconds for an active wallet.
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
                  <td className="muted">
                    {f.reference.method === "trades-median"
                      ? `median of ${f.reference.sampleSize} trades ±60s`
                      : "1-min candle close"}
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
          <BucketTable buckets={report.byToken} />
        </Panel>
        <Panel>
          <h2>By DEX</h2>
          <BucketTable buckets={report.byDex} />
        </Panel>
      </Split>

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
                      <td className="muted">{f.status === "unmeasured" ? REASON[f.reason] : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </details>
        </Panel>
      )}

      <Panel>
        <h2>How this is measured</h2>
        <Method>
          <li>
            <b>Your price</b> for each swap leg = quote tokens paid ÷ base tokens received (or the reverse for a sell),
            straight from the onchain amounts. Multi-hop routes count each pool leg separately.
          </li>
          <li>
            <b>Market price</b> = the median price of everyone else&apos;s trades in the same pool within ±60 seconds
            (at least 3 trades; your own transactions excluded). If there are fewer, we use that minute&apos;s
            closing price, unless that minute was mostly your own trading. Otherwise the fill is unmeasured.
          </li>
          <li>
            <b>Cost</b> = how much worse your price was than the market, times the size. Negative means you beat
            the market. Fees charged inside the pool are part of your price, so they count as cost too.
          </li>
          <li>
            Per-trade USD prices from the API are worked out from each trade itself, so we compare in the
            pool&apos;s own token units and use USD only to convert the result.
          </li>
          {report.notes.map((n) => (
            <li key={n} className="note">
              {n}
            </li>
          ))}
        </Method>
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

function BucketTable({ buckets }: { buckets: Bucket[] }) {
  return (
    <TableWrap>
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th className="n">Fills</th>
            <th className="n">Unmeasured</th>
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
              <td className="n">{usd(b.notionalUsd)}</td>
              <td className="n">{bps(b.avgBps)}</td>
              <td className={`n ${b.measured === 0 ? "muted" : b.costUsd > 0 ? "cost" : "gain"}`}>
                {b.measured === 0 ? "not measurable" : usd(b.costUsd)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Attribution />
    </TableWrap>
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

const Method = styled.ul`
  padding-left: 18px;
  color: #c9c9c9;
  li {
    margin-bottom: 8px;
  }
  .note {
    color: #e0c068;
  }
`;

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
