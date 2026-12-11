// Coingecko Pro client: self-throttled, retried on 429/5xx, cached in memory and (under Next.js)
// in the Next data cache. The API key is only ever placed in the request header.
import type { Fetcher } from "../analyze";

export const CG_BASE = "https://pro-api.coingecko.com/api/v3";

export class CgHttpError extends Error {
  constructor(
    public status: number,
    public path: string,
    message: string,
  ) {
    super(message);
  }
}

interface ClientOptions {
  key: string;
  /** Min spacing between request starts. 200ms = at most 300 req/min, well under the plan's 500. */
  minIntervalMs?: number;
  now?: () => number; // ms
}

/** How long a response can be reused, by what it is. Old history doesn't change. */
export function ttlSeconds(path: string, nowSec: number): number {
  if (path.includes("/trades/range")) {
    const to = Number(new URLSearchParams(path.split("?")[1]).get("to"));
    return to && nowSec - to > 600 ? 7 * 86400 : 60;
  }
  if (path.includes("/ohlcv/")) {
    const before = Number(new URLSearchParams(path.split("?")[1]).get("before_timestamp"));
    return before && nowSec - before > 600 ? 7 * 86400 : 60;
  }
  if (path.includes("/pools/multi/") || path.includes("/tokens/multi/")) return 86400;
  if (path.includes("/wallets/")) return 120;
  return 60;
}

const MEMO_MAX = 2000;

export function createCgFetcher({ key, minIntervalMs = 200, now = Date.now }: ClientOptions): Fetcher {
  if (!key) throw new Error("CG_KEY is not set");
  const memo = new Map<string, { exp: number; body: unknown }>();
  let nextSlot = 0;

  const waitTurn = async () => {
    const t = now();
    const slot = Math.max(t, nextSlot);
    nextSlot = slot + minIntervalMs;
    if (slot > t) await new Promise((r) => setTimeout(r, slot - t));
  };

  return async function get(path: string): Promise<unknown> {
    const nowSec = Math.floor(now() / 1000);
    const hit = memo.get(path);
    if (hit && hit.exp > now()) return hit.body;

    const ttl = ttlSeconds(path, nowSec);
    for (let attempt = 0; ; attempt++) {
      await waitTurn();
      const res = await fetch(CG_BASE + path, {
        headers: { "x-cg-pro-api-key": key, accept: "application/json" },
        // Next.js data cache (ignored outside Next).
        next: { revalidate: ttl },
      } as RequestInit);
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
        continue;
      }
      if (!res.ok) {
        let msg = `Coingecko returned HTTP ${res.status}`;
        try {
          const j = (await res.json()) as { status?: { error_message?: string }; error?: string };
          msg += `: ${j.status?.error_message ?? j.error ?? ""}`;
        } catch {}
        throw new CgHttpError(res.status, path, msg.split(key).join("[redacted]"));
      }
      const body = await res.json();
      if (memo.size >= MEMO_MAX) memo.delete(memo.keys().next().value!);
      memo.set(path, { exp: now() + ttl * 1000, body });
      return body;
    }
  };
}
