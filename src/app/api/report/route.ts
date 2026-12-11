import { NextResponse } from "next/server";
import { analyzeWallet, InputError } from "@/lib/analyze";
import { CgHttpError, createCgFetcher } from "@/lib/cg/client";
import type { Fetcher } from "@/lib/analyze";
import type { Report } from "@/lib/engine/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// One fetcher per server instance, so its memo cache and throttle are shared by all requests.
let fetcher: Fetcher | null = null;
const reports = new Map<string, { exp: number; report: Report }>();
const REPORT_TTL_MS = 120_000;

export async function GET(req: Request) {
  const wallet = (new URL(req.url).searchParams.get("wallet") ?? "").trim();
  try {
    const cached = reports.get(wallet);
    if (cached && cached.exp > Date.now()) return NextResponse.json(cached.report);

    const key = process.env.CG_KEY;
    if (!key) return NextResponse.json({ error: "Server is missing its Coingecko API key (CG_KEY)." }, { status: 500 });
    fetcher ??= createCgFetcher({ key });

    const report = await analyzeWallet(wallet, fetcher, { now: Math.floor(Date.now() / 1000) - 2 });
    reports.set(wallet, { exp: Date.now() + REPORT_TTL_MS, report });
    if (reports.size > 200) reports.delete(reports.keys().next().value!);
    return NextResponse.json(report);
  } catch (e) {
    if (e instanceof InputError) return NextResponse.json({ error: e.message }, { status: 400 });
    if (e instanceof CgHttpError) {
      const msg =
        e.status === 429
          ? "Coingecko is rate-limiting us right now. Try again in a minute."
          : e.status === 404 || e.status === 400
            ? `Coingecko couldn't find swap data for that wallet (${e.message}).`
            : `Coingecko request failed (${e.status}).`;
      return NextResponse.json({ error: msg }, { status: 502 });
    }
    console.error("report failed", e instanceof Error ? e.message : "unknown error");
    return NextResponse.json({ error: "Something went wrong building the report." }, { status: 500 });
  }
}
