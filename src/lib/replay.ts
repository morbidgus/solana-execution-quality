// Replay a run recorded by scripts/capture.ts: every request path must have been recorded.
// Used by the tests and by the offline demo mode (no network, no API key).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Fetcher } from "./analyze";

export interface Recording {
  wallet: string;
  now: number;
  calls: number;
  index: Record<string, string>;
}

export function loadRecording(dir: string): { rec: Recording; get: Fetcher; requested: string[] } {
  const rec = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as Recording;
  const requested: string[] = [];
  const get: Fetcher = async (path) => {
    requested.push(path);
    const file = rec.index[path];
    if (!file) throw new Error(`not in recording: ${path}`);
    return JSON.parse(readFileSync(join(dir, "responses", file), "utf8"));
  };
  return { rec, get, requested };
}
