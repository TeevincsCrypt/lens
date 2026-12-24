import 'server-only';
import type { Sql } from '@lens/db';
import { solUsdCandles } from '../solana/pyth';

const MIN = 60_000;
const DAY = 86_400_000;

/** SOL/USD at (the minute of) `tsMs`, from cached Pyth candles; fetches the whole UTC day on a miss. */
export async function solPriceAt(sql: Sql, tsMs: number): Promise<number | null> {
  const lookup = async () => {
    const [row] = await sql<{ price_usd: string }[]>`
      select price_usd from price_points
      where mint = 'SOL' and source = 'pyth'
        and ts between ${new Date(tsMs - 5 * MIN)} and ${new Date(tsMs + MIN)}
      order by abs(extract(epoch from ts) - ${tsMs / 1000}) asc limit 1`;
    return row ? Number(row.price_usd) : null;
  };
  const hit = await lookup();
  if (hit !== null) return hit;
  const dayStart = Math.floor(tsMs / DAY) * DAY;
  const fetched = await prefetchSolDay(sql, dayStart).catch(() => 0);
  return fetched > 0 ? lookup() : null;
}

/** Load one UTC day of 1-minute SOL/USD candles into price_points (idempotent). */
export async function prefetchSolDay(sql: Sql, dayStartMs: number): Promise<number> {
  const [cnt] = await sql<{ n: number }[]>`
    select count(*)::int as n from price_points
    where mint = 'SOL' and source = 'pyth' and ts >= ${new Date(dayStartMs)} and ts < ${new Date(dayStartMs + DAY)}`;
  if ((cnt?.n ?? 0) > 1000) return cnt!.n;
  const candles = await solUsdCandles(dayStartMs / 1000, Math.min(dayStartMs + DAY, Date.now()) / 1000);
  if (candles.length === 0) return 0;
  const rows = candles.map((c) => ({ mint: 'SOL', ts: new Date(c.t * 1000), price_usd: String(c.c), source: 'pyth' }));
  for (let i = 0; i < rows.length; i += 500) {
    await sql`insert into price_points ${sql(rows.slice(i, i + 500))} on conflict do nothing`;
  }
  return rows.length;
}
