// Token logos: presentation data only. Fetched after the analysis, never read by the engine, and never allowed to
// fail or stall a report: any error just means fewer logos (the UI falls back to a monogram).
import type { Fetcher } from "./analyze";
import type { Report } from "./engine/types";

const NET = "/onchain/networks/solana";
/** /tokens/multi takes at most 50 addresses on our plan (51 gives HTTP 400 "maximum 50 addresses allowed"). */
export const TOKENS_PER_MULTI = 50;
/** At most this many /tokens/multi requests per report (150 tokens); the rest get monograms. */
export const MAX_TOKEN_REQUESTS = 3;
const TIMEOUT_MS = 5000;

/** What the API route returns: the engine's report plus token logo URLs keyed by mint address. */
export type ReportPayload = Report & { tokenImages?: Record<string, string> };

interface CgTokensMulti {
  data?: Array<{ attributes?: { address?: string; image_url?: string | null } }>;
}

/**
 * Every base and quote token in the report, biggest traded volume first (address breaks ties), so the request
 * paths are deterministic for a given report and the cap drops the least-seen tokens.
 */
export function tokenOrder(report: Report): string[] {
  const vol = new Map<string, number>();
  for (const f of report.fills)
    for (const t of [f.pool.base, f.pool.quote]) vol.set(t.address, (vol.get(t.address) ?? 0) + f.notionalUsd);
  return [...vol].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([a]) => a);
}

/**
 * A usable logo URL, or null. CoinGecko returns null or the relative placeholder "missing_large.png" for tokens
 * without one. coin-images.coingecko.com serves a 50px "small" variant of its "large" images (~1.5 KB, not ~5–100 KB).
 */
export function logoUrl(raw: string | null | undefined): string | null {
  if (!raw || !raw.startsWith("https://")) return null;
  try {
    const u = new URL(raw);
    if (u.hostname === "coin-images.coingecko.com") u.pathname = u.pathname.replace("/large/", "/small/");
    return u.toString();
  } catch {
    return null;
  }
}

export function tokenImagePaths(report: Report): string[] {
  const addrs = tokenOrder(report).slice(0, TOKENS_PER_MULTI * MAX_TOKEN_REQUESTS);
  const paths: string[] = [];
  for (let i = 0; i < addrs.length; i += TOKENS_PER_MULTI)
    paths.push(`${NET}/tokens/multi/${addrs.slice(i, i + TOKENS_PER_MULTI).join(",")}`);
  return paths;
}

/** Logo URL per mint address. Batches that fail or time out are skipped. */
export async function fetchTokenImages(report: Report, get: Fetcher, timeoutMs = TIMEOUT_MS): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const batches = tokenImagePaths(report).map(async (path) => {
    const res = (await get(path)) as CgTokensMulti;
    for (const t of res.data ?? []) {
      const url = logoUrl(t.attributes?.image_url);
      if (t.attributes?.address && url) out[t.attributes.address] = url;
    }
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.allSettled(batches),
    new Promise((r) => {
      timer = setTimeout(r, timeoutMs);
    }),
  ]);
  clearTimeout(timer);
  return { ...out };
}
