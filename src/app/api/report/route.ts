import { join } from "node:path";
import { NextResponse } from "next/server";
import { analyzeWallet, InputError } from "@/lib/analyze";
import type { Fetcher } from "@/lib/analyze";
import { CgHttpError, createCgFetcher } from "@/lib/cg/client";
import { DEMO_WALLETS, findDemo } from "@/lib/demo";
import { loadRecording } from "@/lib/replay";
import { fetchTokenImages, type ReportPayload } from "@/lib/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Live reports take 10–40 s (60–150 CoinGecko requests); the demo replays from disk in well under a second.
export const maxDuration = 60;

// One fetcher per server instance, so its memo cache and throttle are shared by all requests.
// CG_KEY is read here, on the server only; it never reaches the browser bundle.
let fetcher: Fetcher | null = null;
const reports = new Map<string, { exp: number; report: ReportPayload }>();
const REPORT_TTL_MS = 120_000;

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const wallet = (params.get("wallet") ?? "").trim();
  const demo = params.get("demo") === "1";
  try {
    if (demo) return NextResponse.json(await demoReport(wallet));

    const cached = reports.get(wallet);
    if (cached && cached.exp > Date.now()) return NextResponse.json(cached.report);

    const key = process.env.CG_KEY;
    if (!key) {
      return NextResponse.json(
        { error: "Live mode is not configured on this server. Try the offline demo (?demo=1)." },
        { status: 503 },
      );
    }
    fetcher ??= createCgFetcher({ key });

    const analyzed = await analyzeWallet(wallet, fetcher, { now: Math.floor(Date.now() / 1000) - 2 });
    const report: ReportPayload = { ...analyzed, tokenImages: await fetchTokenImages(analyzed, fetcher) };
    reports.set(wallet, { exp: Date.now() + REPORT_TTL_MS, report });
    if (reports.size > 200) reports.delete(reports.keys().next().value!);
    return NextResponse.json(report);
  } catch (e) {
    if (e instanceof InputError) return NextResponse.json({ error: e.message }, { status: 400 });
    if (e instanceof CgHttpError) {
      const msg =
        e.status === 429
          ? "CoinGecko is rate-limiting us right now. Try again in a minute, or use the offline demo (?demo=1)."
          : e.status === 404 || e.status === 400
            ? `CoinGecko couldn't return swap data for that wallet (${e.message}).`
            : `CoinGecko request failed (${e.status}).`;
      return NextResponse.json({ error: msg }, { status: 502 });
    }
    console.error("report failed", e instanceof Error ? e.message : "unknown error");
    return NextResponse.json({ error: "Something went wrong building the report." }, { status: 500 });
  }
}

/** Offline demo: replay recorded CoinGecko responses. No network calls, no API key needed. */
async function demoReport(wallet: string): Promise<ReportPayload> {
  const d = findDemo(wallet);
  if (!d) {
    throw new InputError(
      `The offline demo only has recorded wallets: ${DEMO_WALLETS.map((x) => x.wallet).join(", ")}.`,
    );
  }
  const { rec, get } = loadRecording(join(process.cwd(), "fixtures", d.dir));
  const report = await analyzeWallet(rec.wallet, get, { now: rec.now });
  // Token logos were recorded too (scripts/record-token-images.ts), so the demo makes no network calls for them.
  const tokenImages = await fetchTokenImages(report, get);
  return { ...report, tokenImages, source: { kind: "recording", recordedAt: rec.now } };
}
