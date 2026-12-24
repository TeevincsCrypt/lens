import 'server-only';
import { QUOTE_MINTS, STABLE_MINTS } from '@lens/core';
import type { Sql } from '@lens/db';
import { refreshTokens } from './indexer/tokens';
import { getPrices, getTokenInfo } from './solana/jupiter';

/**
 * Shared market data for Mirror, Risk, Exit and Intent: current prices (Jupiter Price v3,
 * cached for a few seconds so one monitor pass makes one call) and token metadata.
 * Prices are never invented: a missing price stays missing and callers skip with a reason.
 */
const PRICE_TTL_MS = 10_000;
const priceCache = new Map<string, { price: number; at: number }>();

export async function currentPrices(mints: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const now = Date.now();
  const need: string[] = [];
  for (const m of new Set(mints)) {
    if (STABLE_MINTS.has(m)) {
      out.set(m, 1);
      continue;
    }
    const c = priceCache.get(m);
    if (c && now - c.at < PRICE_TTL_MS) out.set(m, c.price);
    else need.push(m);
  }
  if (need.length) {
    try {
      const fresh = await getPrices(need);
      for (const [m, p] of fresh) {
        priceCache.set(m, { price: p, at: now });
        out.set(m, p);
      }
    } catch {
      /* missing prices are reported by callers */
    }
  }
  return out;
}

/** Test hook. */
export function clearPriceCache() {
  priceCache.clear();
}

export interface TokenMeta {
  mint: string;
  symbol: string | null;
  name: string | null;
  decimals: number;
  liquidityUsd: number | null;
  supported: boolean;
  riskFlags: string[];
  logoUrl: string | null;
}

/** Quote assets have deep, multi-venue liquidity; LENS doesn't gate them on a liquidity figure. */
const DEEP = 1e12;

/** Metadata for mints, fetching unknown ones from Jupiter. Unknown tokens are absent. */
export async function tokenMeta(sql: Sql, mints: string[]): Promise<Map<string, TokenMeta>> {
  const wanted = [...new Set(mints)];
  const known = await sql<{ mint: string }[]>`select mint from tokens where mint = any(${wanted})`;
  const missing = wanted.filter((m) => !known.some((k) => k.mint === m) && m !== 'SOL');
  if (missing.length) {
    try {
      const info = await getTokenInfo(missing);
      for (const t of info.values()) {
        await sql`insert into tokens (mint, decimals) values (${t.mint}, ${t.decimals}) on conflict (mint) do nothing`;
      }
    } catch {
      /* unknown tokens stay absent */
    }
  }
  await refreshTokens(sql, wanted);
  const rows = await sql<
    { mint: string; symbol: string | null; name: string | null; decimals: number; liquidity_usd: string | null; is_supported: boolean; risk_flags: string[]; logo_url: string | null }[]
  >`select mint, symbol, name, decimals, liquidity_usd, is_supported, risk_flags, logo_url from tokens where mint = any(${wanted})`;
  return new Map(
    rows.map((r) => [
      r.mint,
      {
        mint: r.mint,
        symbol: r.symbol,
        name: r.name,
        decimals: r.decimals,
        liquidityUsd: QUOTE_MINTS.has(r.mint) ? DEEP : r.liquidity_usd === null ? null : Number(r.liquidity_usd),
        supported: QUOTE_MINTS.has(r.mint) || r.is_supported,
        riskFlags: r.risk_flags,
        logoUrl: r.logo_url,
      },
    ]),
  );
}
