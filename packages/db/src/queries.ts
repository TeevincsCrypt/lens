import type { Sql } from './client';

export interface UserRow {
  id: string;
  wallet_address: string;
  display_name: string | null;
  avatar_url: string | null;
}

export async function upsertUserByWallet(sql: Sql, wallet: string): Promise<UserRow> {
  const [row] = await sql<UserRow[]>`
    insert into users (wallet_address, last_login_at) values (${wallet}, now())
    on conflict (wallet_address) do update set last_login_at = now()
    returning id, wallet_address, display_name, avatar_url`;
  return row!;
}

export async function getUserByWallet(sql: Sql, wallet: string): Promise<UserRow | null> {
  const [row] = await sql<UserRow[]>`
    select id, wallet_address, display_name, avatar_url from users where wallet_address = ${wallet}`;
  return row ?? null;
}

export async function createNonce(sql: Sql, nonce: string, wallet: string, ttlSeconds: number): Promise<Date> {
  const [row] = await sql<{ expires_at: Date }[]>`
    insert into auth_nonces (nonce, wallet_address, expires_at)
    values (${nonce}, ${wallet}, now() + make_interval(secs => ${ttlSeconds}))
    returning expires_at`;
  // Opportunistic cleanup keeps the table small without a cron.
  await sql`delete from auth_nonces where expires_at < now() - interval '1 day'`;
  return row!.expires_at;
}

/** Atomically marks a nonce used. Returns false if unknown, expired, already used, or for another wallet. */
export async function consumeNonce(sql: Sql, nonce: string, wallet: string): Promise<boolean> {
  const rows = await sql`
    update auth_nonces set used_at = now()
    where nonce = ${nonce} and wallet_address = ${wallet} and used_at is null and expires_at > now()
    returning nonce`;
  return rows.length === 1;
}

export interface StrategyRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  style: string;
  wallet_address: string;
  status: string;
  verification: string;
  created_at: Date;
  creator_wallet: string;
  creator_name: string | null;
  creator_avatar: string | null;
  follower_count: number;
  // metrics (nullable until first analytics run)
  as_of: Date | null;
  total_return_pct: string | null;
  realized_pnl_usd: string | null;
  unrealized_pnl_usd: string | null;
  win_rate: string | null;
  max_drawdown_pct: string | null;
  trade_count: number | null;
  avg_hold_seconds: string | null;
  trades_per_week: string | null;
  first_trade_at: Date | null;
  unpriced_trades: number | null;
  unclassified_txs: number | null;
  risk_level: string | null;
  consistency_score: string | null;
  token_exposure: Array<{ mint: string; share: number; valueUsd: number }> | null;
  sell_events: number | null;
  untracked_sells: number | null;
}

const strategySelect = (sql: Sql) => sql`
  select s.id, s.slug, s.name, s.description, s.style, s.wallet_address, s.status, s.verification, s.created_at,
         u.wallet_address as creator_wallet, u.display_name as creator_name, u.avatar_url as creator_avatar,
         (select count(*)::int from follows f where f.strategy_id = s.id and f.status in ('active','paused')) as follower_count,
         m.as_of, m.total_return_pct, m.realized_pnl_usd, m.unrealized_pnl_usd, m.win_rate, m.max_drawdown_pct,
         m.trade_count, m.avg_hold_seconds, m.trades_per_week, m.first_trade_at, m.unpriced_trades,
         m.unclassified_txs, m.risk_level, m.consistency_score, m.token_exposure, m.sell_events, m.untracked_sells
  from strategies s
  join users u on u.id = s.creator_id
  left join strategy_metrics m on m.strategy_id = s.id`;

/** Public marketplace: active strategies whose ownership is proven. Unverified wallets are never listed. */
export async function listPublicStrategies(sql: Sql): Promise<StrategyRow[]> {
  return sql<StrategyRow[]>`
    ${strategySelect(sql)}
    where s.status = 'active' and s.verification <> 'unverified'
    order by s.created_at desc
    limit 500`;
}

export async function getStrategyBySlug(sql: Sql, slug: string): Promise<StrategyRow | null> {
  const [row] = await sql<StrategyRow[]>`${strategySelect(sql)} where s.slug = ${slug} and s.status <> 'archived'`;
  return row ?? null;
}

export async function getEquityPoints(sql: Sql, strategyId: string) {
  return sql<{ ts: Date; equity_index: string; value_usd: string | null }[]>`
    select ts, equity_index, value_usd from strategy_equity_points
    where strategy_id = ${strategyId} order by ts asc`;
}

export async function getStrategyPositions(sql: Sql, strategyId: string) {
  return sql<
    {
      mint: string;
      quantity: string;
      cost_basis_usd: string;
      realized_pnl_usd: string;
      opened_at: Date | null;
      value_usd: string | null;
      symbol: string | null;
      decimals: number | null;
    }[]
  >`
    select p.mint, p.quantity, p.cost_basis_usd, p.realized_pnl_usd, p.opened_at, p.value_usd, t.symbol, t.decimals
    from strategy_positions p left join tokens t on t.mint = p.mint
    where p.strategy_id = ${strategyId} and p.quantity > 0
    order by p.cost_basis_usd desc`;
}

export async function getRecentSwaps(sql: Sql, wallet: string, limit = 50) {
  return sql<
    {
      signature: string;
      block_time: Date;
      side: 'buy' | 'sell' | 'swap';
      venue: string | null;
      input_mint: string;
      input_amount: string;
      output_mint: string;
      output_amount: string;
      usd_value: string | null;
      in_symbol: string | null;
      in_decimals: number | null;
      out_symbol: string | null;
      out_decimals: number | null;
    }[]
  >`
    select s.signature, s.block_time, s.side, s.venue, s.input_mint, s.input_amount, s.output_mint, s.output_amount,
           s.usd_value, ti.symbol as in_symbol, ti.decimals as in_decimals, tout.symbol as out_symbol, tout.decimals as out_decimals
    from swaps s
    left join tokens ti on ti.mint = s.input_mint
    left join tokens tout on tout.mint = s.output_mint
    where s.wallet_address = ${wallet}
    order by s.block_time desc
    limit ${limit}`;
}

export interface NewStrategy {
  creatorId: string;
  slug: string;
  name: string;
  description: string;
  style: string;
  walletAddress: string;
}

export class SlugTakenError extends Error {}
export class WalletAlreadyListedError extends Error {}

export async function createStrategy(sql: Sql, s: NewStrategy): Promise<{ id: string; slug: string }> {
  try {
    return await sql.begin(async (tx) => {
      const [row] = await tx<{ id: string; slug: string }[]>`
        insert into strategies (creator_id, slug, name, description, style, wallet_address, status, verification, ownership_proved_at)
        values (${s.creatorId}, ${s.slug}, ${s.name}, ${s.description}, ${s.style}::trading_style, ${s.walletAddress},
                'active', 'ownership_verified', now())
        returning id, slug`;
      await tx`insert into wallet_index_state (wallet_address) values (${s.walletAddress}) on conflict do nothing`;
      await tx`insert into audit_log (actor_id, action, entity, entity_id, detail)
               values (${s.creatorId}, 'strategy.create', 'strategy', ${row!.id}, ${tx.json({ slug: s.slug })})`;
      return row!;
    });
  } catch (err) {
    const e = err as { code?: string; constraint_name?: string };
    if (e.code === '23505' && e.constraint_name === 'strategies_slug_key') throw new SlugTakenError(s.slug);
    if (e.code === '23505' && e.constraint_name === 'strategies_wallet_active_uidx') {
      throw new WalletAlreadyListedError(s.walletAddress);
    }
    throw err;
  }
}

export interface FollowRow {
  id: string;
  strategy_id: string;
  strategy_slug: string;
  strategy_name: string;
  status: string;
  mode: string;
  allocation_usd: string;
  created_at: Date;
}

export async function listFollowsForUser(sql: Sql, userId: string): Promise<FollowRow[]> {
  return sql<FollowRow[]>`
    select f.id, f.strategy_id, s.slug as strategy_slug, s.name as strategy_name, f.status, f.mode,
           f.allocation_usd, f.created_at
    from follows f join strategies s on s.id = f.strategy_id
    where f.follower_id = ${userId} and f.status <> 'stopped'
    order by f.created_at desc`;
}

/** Last-90-day equity index per strategy, for marketplace sparklines. */
export async function getRecentEquityByStrategy(sql: Sql): Promise<Map<string, number[]>> {
  const rows = await sql<{ strategy_id: string; points: string[] }[]>`
    select strategy_id, array_agg(equity_index order by ts) as points
    from strategy_equity_points where ts > now() - interval '90 days'
    group by strategy_id`;
  return new Map(rows.map((r) => [r.strategy_id, r.points.map(Number)]));
}
