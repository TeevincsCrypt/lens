import 'server-only';
import type { Sql } from '@lens/db';
import { getTokenInfo } from '../solana/jupiter';

/** Minimum liquidity for a token to be copy-buyable at all (followers can raise it). */
const SUPPORT_MIN_LIQUIDITY = 10_000;

/** Make sure every mint has a tokens row (decimals are known from the transaction itself). */
export async function ensureTokens(sql: Sql, items: Array<{ mint: string; decimals: number }>) {
  const uniq = new Map(items.map((i) => [i.mint, i.decimals]));
  for (const [mint, decimals] of uniq) {
    await sql`insert into tokens (mint, decimals) values (${mint}, ${decimals}) on conflict (mint) do nothing`;
  }
}

/** Refresh symbol, logo, liquidity and support flags for tokens that are missing or stale (> 6h). */
export async function refreshTokens(sql: Sql, mints: string[], force = false) {
  const wanted = [...new Set(mints)].filter((m) => m !== 'SOL');
  if (wanted.length === 0) return;
  const stale = force
    ? wanted
    : (
        await sql<{ mint: string }[]>`
          select mint from tokens where mint = any(${wanted})
          and (symbol is null or updated_at < now() - interval '6 hours')`
      ).map((r) => r.mint);
  if (stale.length === 0) return;
  let info;
  try {
    info = await getTokenInfo(stale);
  } catch {
    return; // metadata is best-effort; never block indexing on it
  }
  for (const t of info.values()) {
    const supported = t.liquidityUsd !== null && t.liquidityUsd >= SUPPORT_MIN_LIQUIDITY && !t.riskFlags.includes('freeze_authority');
    await sql`
      insert into tokens (mint, symbol, name, decimals, logo_url, is_supported, risk_flags, liquidity_usd, updated_at)
      values (${t.mint}, ${t.symbol}, ${t.name}, ${t.decimals}, ${t.logoUrl}, ${supported}, ${t.riskFlags}, ${t.liquidityUsd}, now())
      on conflict (mint) do update set symbol = excluded.symbol, name = excluded.name, logo_url = excluded.logo_url,
        is_supported = excluded.is_supported, risk_flags = excluded.risk_flags, liquidity_usd = excluded.liquidity_usd,
        updated_at = now()`;
  }
}
