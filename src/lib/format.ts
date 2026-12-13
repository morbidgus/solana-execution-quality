export function usd(x: number, opts: { sign?: boolean } = {}): string {
  const abs = Math.abs(x);
  const digits = abs >= 100 ? 0 : 2;
  const s = abs.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const tiny = abs < 0.005;
  if (tiny) return "$0.00";
  if (x < 0) return `−$${s}`;
  return `${opts.sign ? "+" : ""}$${s}`;
}

export function bps(x: number | null, opts: { sign?: boolean } = {}): string {
  if (x === null || !Number.isFinite(x)) return "–";
  if (Math.abs(x) < 0.05) return "0.0 bps";
  return `${x < 0 ? "−" : opts.sign ? "+" : ""}${Math.abs(x).toFixed(1)} bps`;
}

export function price(x: number): string {
  if (!Number.isFinite(x)) return "–";
  if (x >= 1000) return x.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return x.toPrecision(6);
}

export function time(ts: number): string {
  const d = new Date(ts * 1000).toISOString();
  return `${d.slice(5, 10)} ${d.slice(11, 19)}`;
}

export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
