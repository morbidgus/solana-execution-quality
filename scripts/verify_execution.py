#!/usr/bin/env python3
"""Independent check of execution cost, for every fill of the three demo wallets.

Recomputes reference tier, reference price, bps, USD cost and status from the recorded CoinGecko responses
(fixtures/demo-*/index.json + responses/), following the rules in README.md "Methodology", then compares with
what the engine returns for the same recording. Nothing from src/ is used in the recomputation: the engine is
only run, in a separate process, to get the output being checked. Offline, standard library only.

    python3 scripts/verify_execution.py            # all three wallets
    python3 scripts/verify_execution.py demo-6kD1  # one
    python3 scripts/verify_execution.py --csv out.csv   # also write both sides of every fill

Exit code: 0 = every fill matches, 1 = mismatches, 2 = could not run.

fixtures/*/report.snapshot.json is not used: it predates the current status rules.
"""
import argparse
import csv
import json
import os
import subprocess
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from decimal import Decimal, getcontext
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

getcontext().prec = 40
D = Decimal
ROOT = Path(__file__).resolve().parent.parent
WALLETS = ["demo-6kD1", "demo-76xX", "demo-Ctd7"]

# The documented rules (README.md, "Methodology"), restated here on purpose instead of read from the engine.
WINDOW = 60  # seconds either side of the fill
MIN_PEERS = 3
MAX_OWN_CANDLE_SHARE = D("0.5")
FAST_MARKET_SPREAD = D("0.05")
OUTLIER_MIN_PEERS = 10
OUTLIER_BPS = 100
MAX_FILLS = 150

REL_TOL = D("1e-9")  # the engine works in doubles
# These can be ~0, where a relative test means nothing (spread is a difference of near-equal prices).
ABS_TOL = {"bps": D("1e-9"), "cost_usd": D("1e-9"), "spread": D("1e-12")}


# ---------- raw responses ----------

def unix(iso):
    return int(datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp())


def load(path):
    return json.loads(path.read_text(), parse_float=D)


class Recording:
    """The recorded responses, arranged by what they are. Pages are joined by following meta.next_cursor."""

    def __init__(self, directory):
        index = load(directory / "index.json")
        self.wallet, self.now = index["wallet"], index["now"]
        self.pools = {}  # address -> {base, quote, name}
        self.candles = defaultdict(dict)  # pool -> minute -> (close, volume)
        self.candle_base = {}
        self.trades = {"pools": defaultdict(dict), "tokens": defaultdict(dict)}  # kind -> address -> id -> attributes
        self.covered = {"pools": defaultdict(list), "tokens": defaultdict(list)}  # seconds held in full
        self.wallet_trades = []

        firsts, by_cursor = [], {}
        for url, name in index["index"].items():
            parts = urlsplit(url)
            query = {k: v[0] for k, v in parse_qs(parts.query).items()}
            body = load(directory / "responses" / name)
            path = parts.path.removeprefix("/onchain/networks/solana/")
            if path.startswith("pools/multi/"):
                self._pools(body)
            elif path.endswith("/ohlcv/minute"):
                self._candles(path.split("/")[1], query, body)
            elif "cursor" in query:
                by_cursor[(path, query.get("from"), query.get("to"), query["cursor"])] = body
            elif path.endswith("/trades") or path.endswith("/trades/range"):
                firsts.append((path, query, body))
        for path, query, body in firsts:
            self._pages(path, query, body, by_cursor)

    def _pools(self, body):
        for p in body["data"]:
            rel = p["relationships"]
            self.pools[p["attributes"]["address"]] = {
                "name": p["attributes"]["name"],
                "base": rel["base_token"]["data"]["id"].removeprefix("solana_"),
                "quote": rel["quote_token"]["data"]["id"].removeprefix("solana_"),
            }

    def _candles(self, pool, query, body):
        if (query.get("currency"), query.get("token"), query.get("aggregate")) != ("token", "base", "1"):
            raise ValueError(f"candles of {pool} are not 1-minute quote-per-base")
        self.candle_base[pool] = body["meta"]["base"]["address"]
        for t, _open, _high, _low, close, volume in body["data"]["attributes"]["ohlcv_list"]:
            self.candles[pool][t] = (D(close), D(volume))

    def _pages(self, path, query, body, by_cursor):
        rows = list(body["data"])
        cursor = body["meta"].get("next_cursor")
        while cursor:
            page = by_cursor.get((path, query.get("from"), query.get("to"), cursor))
            if page is None:
                break
            rows += page["data"]
            cursor = page["meta"].get("next_cursor")
        kind, address = path.split("/")[:2]
        if kind == "wallets":
            self.wallet_trades = rows
            return
        store = self.trades[kind][address]
        for t in rows:
            store[t["id"]] = {**t["attributes"], "ts": unix(t["attributes"]["block_timestamp"])}
        start, end = int(query["from"]), int(query["to"])
        if cursor:  # newest first and cut off: the oldest second may be incomplete
            start = min(unix(t["attributes"]["block_timestamp"]) for t in rows) + 1
        if start <= end:
            self.covered[kind][address].append((start, end))

    def half_width(self, kind, address, ts):
        """Largest d <= 60 with every second of [ts - d, ts + d] held in full. -1 if not even ts is."""
        def held(s):
            return any(a <= s <= b for a, b in self.covered[kind][address])
        d = -1
        while d < WINDOW and held(ts - d - 1) and held(ts + d + 1):
            d += 1
        return d


# ---------- the method ----------

def median(xs):
    return quantile(xs, D("0.5"))


def quantile(xs, p):
    s = sorted(xs)
    at = (len(s) - 1) * p
    low = int(at)
    high = min(low + 1, len(s) - 1)
    return s[low] + (s[high] - s[low]) * (at - low)


def amounts(a, base):
    """(side, base amount, quote amount) of a trade, or None if it can't give a price."""
    if a["to_token_address"] == base:
        out = "buy", D(a["to_token_amount"]), D(a["from_token_amount"])
    elif a["from_token_address"] == base:
        out = "sell", D(a["from_token_amount"]), D(a["to_token_amount"])
    else:
        return None
    return out if out[1] > 0 and out[2] > 0 else None


def read_fills(rec):
    fills, unreadable = [], 0
    for t in rec.wallet_trades[:MAX_FILLS]:
        a = t["attributes"]
        pool = rec.pools.get(a["pool_address"])
        legs = pool and amounts(a, pool["base"])
        if not legs:
            unreadable += 1
            continue
        side, base_amount, quote_amount = legs
        fills.append({
            "id": t["id"], "tx": a["tx_hash"], "ts": unix(a["block_timestamp"]), "pool": a["pool_address"],
            "name": pool["name"], "base": pool["base"], "quote": pool["quote"], "side": side,
            "base_amount": base_amount, "quote_amount": quote_amount, "price": quote_amount / base_amount,
            "quote_usd": D(a["volume_in_usd"]) / quote_amount,
        })
    return fills, unreadable


def others(rec, fill, trades, d):
    """Other traders' trades within ±d seconds: not this transaction, not this wallet, not flagged anomalous."""
    return [a for a in trades if abs(a["ts"] - fill["ts"]) <= d and a["tx_hash"] != fill["tx"]
            and a["tx_from_address"] != rec.wallet and not a["is_anomalous"]]


def peer_reference(tier, prices, window):
    return {"tier": tier, "ref": median(prices), "n": len(prices), "window": window, "low": min(prices),
            "high": max(prices), "spread": (quantile(prices, D("0.75")) - quantile(prices, D("0.25"))) / median(prices)}


def same_pool(rec, fill):
    """Peers on an equal stretch of time either side of the fill: ±60s, or less when the recording was cut off."""
    d = rec.half_width("pools", fill["pool"], fill["ts"])
    prices = []
    for a in others(rec, fill, rec.trades["pools"][fill["pool"]].values(), d):
        legs = amounts(a, fill["base"])
        if legs:
            prices.append(legs[2] / legs[1])
    return peer_reference("same-pool-peers", prices, d) if len(prices) >= MIN_PEERS else None


def candle(rec, fill, fills):
    """(reference, None) or (None, why not)."""
    minute = fill["ts"] // 60 * 60
    row = rec.candles[fill["pool"]].get(minute)
    if row is None or row[0] <= 0 or rec.candle_base[fill["pool"]] != fill["base"]:
        return None, "no-market-data"
    close, volume = row
    own = sum(f["quote_amount"] for f in fills if f["pool"] == fill["pool"] and f["ts"] // 60 * 60 == minute)
    if volume <= 0 or own / volume > MAX_OWN_CANDLE_SHARE:
        return None, "candle-is-own-trade"
    return {"tier": "same-pool-candle", "ref": close, "n": 1}, None


def cross_pool(rec, fill):
    """(reference, None) or (None, why not)."""
    token = fill["base"]
    d = rec.half_width("tokens", token, fill["ts"])
    if d < 0:
        return None, "no-market-data"
    token_usd, quote_usd = [], []
    for a in others(rec, fill, rec.trades["tokens"][token].values(), d):
        legs = amounts(a, token)
        usd = D(a["volume_in_usd"])
        if not legs or usd <= 0:
            continue
        if a["pool_address"] != fill["pool"]:
            token_usd.append(usd / legs[1])
        far = "from" if legs[0] == "buy" else "to"
        if a[f"{far}_token_address"] == fill["quote"] and D(a[f"price_{far}_in_usd"]) > 0:
            quote_usd.append(D(a[f"price_{far}_in_usd"]))
    if len(token_usd) < MIN_PEERS:
        return None, "no-market-data"
    if len(quote_usd) < MIN_PEERS:
        return None, "no-quote-conversion"
    rate = median(quote_usd)
    return peer_reference("cross-pool-peers", [p / rate for p in token_usd], d), None


def judge(fill, ref):
    """(status, reason) of a priced fill."""
    if "spread" not in ref:
        return "measured", ""
    if ref["spread"] > FAST_MARKET_SPREAD:
        return "unreliable", "fast-market"
    if ref["n"] >= OUTLIER_MIN_PEERS:
        above = (fill["price"] / ref["high"] - 1) * 10000 > OUTLIER_BPS
        below = (1 - fill["price"] / ref["low"]) * 10000 > OUTLIER_BPS
        if below if fill["side"] == "buy" else above:
            return "unreliable", "beats-all-peers"
        if above if fill["side"] == "buy" else below:
            return "measured", "worse-than-all-peers"
    return "measured", ""


def price_fill(rec, fill, fills):
    ref, why = same_pool(rec, fill), None
    if ref is None:
        ref, why = candle(rec, fill, fills)
    if ref is None:
        ref, cross_why = cross_pool(rec, fill)
        if why == "no-market-data":  # an own-trade candle decides the reason, whatever other pools showed
            why = cross_why
    if ref is None:
        return {"status": "unmeasured", "reason": why, "tier": "none"}
    sign = 1 if fill["side"] == "buy" else -1
    status, reason = judge(fill, ref)
    return {
        "status": status, "reason": reason, "tier": ref["tier"], "ref_price": ref["ref"], "peers": ref["n"],
        "window": ref.get("window"), "spread": ref.get("spread"),
        "bps": sign * (fill["price"] / ref["ref"] - 1) * 10000,
        "cost_usd": sign * fill["base_amount"] * (fill["price"] - ref["ref"]) * fill["quote_usd"],
    }


# ---------- the engine's answer ----------

ENGINE = """
import { analyzeWallet } from "./src/lib/analyze";
import { loadRecording } from "./src/lib/replay";
(async () => {
  const { rec, get } = loadRecording(process.env.VERIFY_DIR!);
  const r = await analyzeWallet(rec.wallet, get, { now: rec.now });
  process.stdout.write(JSON.stringify({ fills: r.fills, costUsd: r.totals.costUsd }));
})();
"""


def engine_output(directory):
    tsx = ROOT / "node_modules" / ".bin" / "tsx"
    if not tsx.exists():
        raise RuntimeError("node_modules/.bin/tsx not found: run `yarn install` first")
    run = subprocess.run([str(tsx), "--eval", ENGINE], cwd=ROOT, capture_output=True, text=True,
                         env={**os.environ, "VERIFY_DIR": str(directory)})
    if run.returncode != 0 or not run.stdout:
        raise RuntimeError(f"the engine failed on {directory.name}:\n{run.stderr}")
    report = json.loads(run.stdout, parse_float=D)
    out = {}
    for f in report["fills"]:
        ref = f.get("reference", {})
        row = {"status": f["status"], "reason": f.get("reason", ""), "tier": ref.get("method", "none")}
        if f.get("worseThanAllPeers"):
            row["reason"] = "worse-than-all-peers"
        if ref:
            row |= {"ref_price": ref["price"], "peers": ref["sampleSize"], "window": ref.get("windowSeconds"),
                    "spread": ref.get("spread"), "bps": f["slippageBps"], "cost_usd": f["costUsd"]}
        if f["id"] in out:
            raise RuntimeError(f"the engine returned {f['id']} twice")
        out[f["id"]] = row
    return out, D(report["costUsd"])


# ---------- comparison ----------

FIELDS = ["status", "reason", "tier", "ref_price", "bps", "cost_usd", "peers", "window", "spread"]


def same(field, a, b):
    if a is None or b is None or isinstance(a, str) or isinstance(b, str):
        return a == b
    a, b = D(a), D(b)
    return abs(a - b) <= max(REL_TOL * max(abs(a), abs(b)), ABS_TOL.get(field, D(0)))


def show(v):
    return f"{float(v):.10g}" if isinstance(v, (D, int)) else str(v)


def verify(name, rows):
    directory = ROOT / "fixtures" / name
    rec = Recording(directory)
    fills, unreadable = read_fills(rec)
    engine, engine_net = engine_output(directory)
    print(f"\n{name}  {rec.wallet}")
    print(f"  {len(fills)} fills recomputed, {len(engine)} from the engine"
          + (f", {unreadable} unreadable legs" if unreadable else ""))

    bad = 0
    mine_by_id = {f["id"]: price_fill(rec, f, fills) for f in fills}
    for missing in engine.keys() - mine_by_id.keys():
        bad += 1
        print(f"  MISMATCH {missing}: only in the engine output")
    wrong_fields, narrowed, quiet = Counter(), [], []
    for f in fills:
        mine, theirs = mine_by_id[f["id"]], engine.get(f["id"])
        diff = [k for k in FIELDS if theirs is None or not same(k, mine.get(k), theirs.get(k))]
        label = f"{datetime.fromtimestamp(f['ts'], timezone.utc):%m-%d %H:%M:%S} {f['name']} {f['side']} tx {f['tx'][:12]}"
        if diff:
            bad += 1
            wrong_fields.update(diff)
            print(f"  MISMATCH {label}" + ("" if theirs else ": missing from the engine output"))
            for k in diff if theirs else []:
                print(f"    {k:<10} recomputed {show(mine.get(k))}   engine {show(theirs.get(k))}")
        d = rec.half_width("pools", f["pool"], f["ts"])
        if d < WINDOW:
            narrowed.append((label, d, mine))
        if mine["tier"] == "same-pool-peers":
            at = [a["ts"] - f["ts"] for a in others(rec, f, rec.trades["pools"][f["pool"]].values(), d)]
            if min(at) > 0 or max(at) < 0:
                quiet.append(f"{label}: {len(at)} peers, {min(at):+d}s to {max(at):+d}s")
        rows.append([name, f["id"], f["name"], f["side"]]
                    + [x.get(k, "") for k in FIELDS for x in (mine, theirs or {})] + [",".join(diff)])

    net = sum((m["cost_usd"] for m in mine_by_id.values() if m["status"] == "measured"), D(0))
    if not same("cost_usd", net, engine_net):
        bad += 1
        print(f"  MISMATCH net cost: recomputed {show(net)}   engine {show(engine_net)}")
    kinds = Counter((m["status"], m["tier"]) for m in mine_by_id.values())
    for (status, tier), n in sorted(kinds.items()):
        print(f"  {n:>4}  {status}" + (f", {tier}" if tier != "none" else ""))
    print(f"  net cost ${net:.2f} (engine ${engine_net:.2f})")
    print(f"  {len(fills) - sum(1 for r in rows if r[0] == name and r[-1])}/{len(fills)} fills match"
          + (f"; fields that differ: {dict(wrong_fields)}" if wrong_fields else ""))
    print(f"  same-pool windows: {len(fills) - len(narrowed)} fills with the full ±{WINDOW}s,"
          f" {len(narrowed)} cut off and narrowed evenly around the fill")
    for label, d, m in narrowed:
        print(f"    {label}: " + (f"±{d}s" if d >= 0 else "fill not covered") + f", priced by {m['tier']}")
    if quiet:
        print("  nothing missing, but nobody else traded on one side of the fill (thin pool):")
        for line in quiet:
            print(f"    {line}")
    return bad


def main():
    ap = argparse.ArgumentParser(description="Recompute execution cost from raw recordings and compare with the engine.")
    ap.add_argument("recordings", nargs="*", metavar="demo-XXXX", help=f"default: {' '.join(WALLETS)}")
    ap.add_argument("--csv", help="write both sides of every fill to this file")
    args = ap.parse_args()
    unknown = set(args.recordings) - set(WALLETS)
    if unknown:
        ap.error(f"unknown recording: {', '.join(sorted(unknown))}")
    rows, bad = [], 0
    try:
        for name in args.recordings or WALLETS:
            bad += verify(name, rows)
    except (RuntimeError, OSError, ValueError, KeyError) as e:
        print(f"could not verify: {type(e).__name__}: {e}", file=sys.stderr)
        return 2
    if args.csv:
        with open(args.csv, "w", newline="") as out:
            w = csv.writer(out)
            w.writerow(["recording", "id", "pair", "side"]
                       + [f"{side}_{k}" for k in FIELDS for side in ("recomputed", "engine")] + ["differs"])
            w.writerows(rows)
    print(f"\n{'OK' if bad == 0 else 'FAILED'}: {len(rows)} fills checked, {bad} mismatch(es)")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
