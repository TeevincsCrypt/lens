import 'server-only';

/**
 * Historical SOL/USD from Pyth Benchmarks (public, no key): 1-minute candles.
 * Used to price swaps with a SOL leg at the minute they happened.
 */
const BASE = process.env.PYTH_BENCHMARKS_URL || 'https://benchmarks.pyth.network';

export async function solUsdCandles(fromSec: number, toSec: number, resolution: '1' | '60' | 'D' = '1'): Promise<Array<{ t: number; c: number }>> {
  const q = new URLSearchParams({ symbol: 'Crypto.SOL/USD', resolution, from: String(fromSec), to: String(toSec) });
  const res = await fetch(`${BASE}/v1/shims/tradingview/history?${q}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`pyth http ${res.status}`);
  const body = (await res.json()) as { s: string; t?: number[]; c?: number[] };
  if (body.s !== 'ok' || !body.t || !body.c) return [];
  return body.t.map((t, i) => ({ t, c: body.c![i]! })).filter((p) => p.c > 0);
}
