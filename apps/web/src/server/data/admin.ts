import 'server-only';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import type { Sql } from '@lens/db';
import { isAdminWallet } from '@/lib/config';
import type { Bucket } from '@/lib/dates';
import { dashboardUser } from './page-context';

export type AdminAccess = { kind: 'ok'; sql: Sql; wallet: string } | { kind: 'locked'; signedInAs: string | null };

/**
 * Admin access, resolved once per request. Only wallets listed in ADMIN_WALLETS, proven by a
 * signed-in session, get 'ok'. Everyone else (signed out, or signed in with another wallet)
 * gets 'locked' and sees only a sign-in prompt, never any data. Every admin page checks this
 * itself before querying; the layout's check alone is not relied on.
 */
export const adminAccess = cache(async (): Promise<AdminAccess> => {
  const ctx = await dashboardUser();
  if (ctx.kind === 'unconfigured') notFound();
  if (ctx.kind !== 'ok') return { kind: 'locked', signedInAs: null };
  if (!isAdminWallet(ctx.wallet)) return { kind: 'locked', signedInAs: ctx.wallet };
  return { kind: 'ok', sql: ctx.sql, wallet: ctx.wallet };
});

export type AdminRange = '7d' | '30d' | '90d' | '1y';
export const ADMIN_RANGES: Array<{ value: AdminRange; label: string; days: number; bucket: Bucket }> = [
  { value: '7d', label: '7 days', days: 7, bucket: 'day' },
  { value: '30d', label: '30 days', days: 30, bucket: 'day' },
  { value: '90d', label: '90 days', days: 90, bucket: 'week' },
  { value: '1y', label: '1 year', days: 365, bucket: 'month' },
];
export const pickRange = (v?: string) => ADMIN_RANGES.find((r) => r.value === v) ?? ADMIN_RANGES[1]!;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const n = (v: string | number | null | undefined) => (v === null || v === undefined ? 0 : Number(v));
const ms = (d: Date | null | undefined) => d?.getTime() ?? null;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function rangeStart(days: number): Date {
  const since = new Date(Date.now() - (days - 1) * 86_400_000);
  since.setUTCHours(0, 0, 0, 0);
  return since;
}

// ───────────────────────────── Overview ─────────────────────────────

export interface AdminOverview {
  range: AdminRange;
  bucket: Bucket;
  totals: {
    users: number;
    newUsers: number;
    activeUsers: number;
    creators: number;
    strategiesListed: number;
    strategiesDraft: number;
    followers: number;
    followsActive: number;
    followsPaused: number;
    trades: number;
    periodTrades: number;
    volumeUsd: number;
    periodVolumeUsd: number;
    lensRevenueUsd: number;
    periodLensRevenueUsd: number;
    creatorPayoutsUsd: number;
    feePayments: number;
    followerRealizedUsd: number;
    awaitingSignature: number;
  };
  userSeries: Array<{ day: string; count: number }>;
  signups: Array<{ start: string; count: number }>;
  volume: Array<{ start: string; usd: number; trades: number }>;
  revenue: Array<{ start: string; usd: number; payments: number }>;
}

export async function getAdminOverview(sql: Sql, rangeValue?: string): Promise<AdminOverview> {
  const range = pickRange(rangeValue);
  const since = rangeStart(range.days);
  const step = `1 ${range.bucket}`;
  const [totals, userSeries, signups, volume, revenue] = await Promise.all([
    sql<Record<string, string | number>[]>`
      select
        (select count(*)::int from users) as users,
        (select count(*)::int from users where created_at >= ${since}) as new_users,
        (select count(*)::int from users where last_login_at >= ${since}) as active_users,
        (select count(distinct creator_id)::int from strategies where status <> 'archived') as creators,
        (select count(*)::int from strategies where status = 'active') as strategies_listed,
        (select count(*)::int from strategies where status = 'draft') as strategies_draft,
        (select count(distinct follower_id)::int from follows where status in ('active', 'paused')) as followers,
        (select count(*)::int from follows where status = 'active') as follows_active,
        (select count(*)::int from follows where status = 'paused') as follows_paused,
        (select count(*)::int from copy_executions where status = 'confirmed') as trades,
        (select count(*)::int from copy_executions where status = 'confirmed' and confirmed_at >= ${since}) as period_trades,
        (select coalesce(sum(usd_value), 0) from copy_executions where status = 'confirmed') as volume,
        (select coalesce(sum(usd_value), 0) from copy_executions where status = 'confirmed' and confirmed_at >= ${since}) as period_volume,
        (select coalesce(sum(usd_value), 0) from fee_ledger where role = 'platform') as lens_revenue,
        (select coalesce(sum(usd_value), 0) from fee_ledger where role = 'platform' and created_at >= ${since}) as period_lens_revenue,
        (select coalesce(sum(usd_value), 0) from fee_ledger where role = 'creator') as creator_payouts,
        (select count(distinct execution_id)::int from fee_ledger) as fee_payments,
        (select coalesce(sum(realized_pnl_usd), 0) from follows) as follower_realized,
        (select count(*)::int from copy_executions where status = 'awaiting_signature') as awaiting`,
    sql<{ day: Date; count: number }[]>`
      select d::date as day, (select count(*)::int from users u where u.created_at < d + interval '1 day') as count
      from generate_series(${since}::timestamptz, now(), interval '1 day') d order by d`,
    sql<{ start: Date; count: number }[]>`
      select b as start, count(u.id)::int as count
      from generate_series(date_trunc(${range.bucket}, ${since}::timestamptz), date_trunc(${range.bucket}, now()), ${step}::interval) b
      left join users u on u.created_at >= ${since} and date_trunc(${range.bucket}, u.created_at) = b
      group by b order by b`,
    sql<{ start: Date; usd: string; trades: number }[]>`
      select b as start, coalesce(sum(e.usd_value), 0) as usd, count(e.id)::int as trades
      from generate_series(date_trunc(${range.bucket}, ${since}::timestamptz), date_trunc(${range.bucket}, now()), ${step}::interval) b
      left join copy_executions e on e.status = 'confirmed' and e.confirmed_at >= ${since} and date_trunc(${range.bucket}, e.confirmed_at) = b
      group by b order by b`,
    sql<{ start: Date; usd: string; payments: number }[]>`
      select b as start, coalesce(sum(l.usd_value), 0) as usd, count(l.id)::int as payments
      from generate_series(date_trunc(${range.bucket}, ${since}::timestamptz), date_trunc(${range.bucket}, now()), ${step}::interval) b
      left join fee_ledger l on l.role = 'platform' and l.created_at >= ${since} and date_trunc(${range.bucket}, l.created_at) = b
      group by b order by b`,
  ]);
  const t = totals[0]!;
  return {
    range: range.value,
    bucket: range.bucket,
    totals: {
      users: n(t.users),
      newUsers: n(t.new_users),
      activeUsers: n(t.active_users),
      creators: n(t.creators),
      strategiesListed: n(t.strategies_listed),
      strategiesDraft: n(t.strategies_draft),
      followers: n(t.followers),
      followsActive: n(t.follows_active),
      followsPaused: n(t.follows_paused),
      trades: n(t.trades),
      periodTrades: n(t.period_trades),
      volumeUsd: n(t.volume),
      periodVolumeUsd: n(t.period_volume),
      lensRevenueUsd: n(t.lens_revenue),
      periodLensRevenueUsd: n(t.period_lens_revenue),
      creatorPayoutsUsd: n(t.creator_payouts),
      feePayments: n(t.fee_payments),
      followerRealizedUsd: n(t.follower_realized),
      awaitingSignature: n(t.awaiting),
    },
    userSeries: userSeries.map((r) => ({ day: iso(r.day), count: r.count })),
    signups: signups.map((r) => ({ start: iso(r.start), count: r.count })),
    volume: volume.map((r) => ({ start: iso(r.start), usd: n(r.usd), trades: r.trades })),
    revenue: revenue.map((r) => ({ start: iso(r.start), usd: n(r.usd), payments: r.payments })),
  };
}

// ───────────────────────────── Health ─────────────────────────────

export interface AdminHealth {
  outcomes: Array<{ status: string; count: number }>;
  skipReasons: Array<{ reason: string; count: number }>;
  errors: Array<{ code: string; count: number }>;
  bySource: Array<{ source: string; count: number }>;
  riskEvents: Array<{ action: string; count: number }>;
  indexer: {
    wallets: number;
    backfilling: number;
    withErrors: number;
    lastIngestAt: number | null;
    failing: Array<{ wallet: string; errors: number; lastError: string | null; updatedAt: number }>;
  };
  lastTradeAt: number | null;
}

export async function getAdminHealth(sql: Sql, rangeValue?: string): Promise<AdminHealth> {
  const since = rangeStart(pickRange(rangeValue).days);
  const [outcomes, skips, errors, sources, risk, idx, failing] = await Promise.all([
    sql<{ status: string; count: number }[]>`
      select status::text, count(*)::int from copy_executions where created_at >= ${since} group by status order by count desc`,
    sql<{ reason: string; count: number }[]>`
      select coalesce(skip_reason, 'unspecified') as reason, count(*)::int from copy_executions
      where status = 'skipped' and created_at >= ${since} group by 1 order by 2 desc limit 6`,
    sql<{ code: string; count: number }[]>`
      select coalesce(error_code, status::text) as code, count(*)::int from copy_executions
      where status in ('failed', 'expired') and created_at >= ${since} group by 1 order by 2 desc limit 6`,
    sql<{ source: string; count: number }[]>`
      select source, count(*)::int from copy_executions where status = 'confirmed' and confirmed_at >= ${since} group by 1 order by 2 desc`,
    sql<{ action: string; count: number }[]>`
      select action, count(*)::int from risk_events where created_at >= ${since} group by 1 order by 2 desc`,
    sql<{ wallets: number; backfilling: number; with_errors: number; last_ingest: Date | null; last_trade: Date | null }[]>`
      select (select count(*)::int from wallet_index_state) as wallets,
             (select count(*)::int from wallet_index_state where not backfill_complete) as backfilling,
             (select count(*)::int from wallet_index_state where error_count > 0) as with_errors,
             (select max(ingested_at) from indexed_transactions) as last_ingest,
             (select max(confirmed_at) from copy_executions where status = 'confirmed') as last_trade`,
    sql<{ wallet_address: string; error_count: number; last_error: string | null; updated_at: Date }[]>`
      select wallet_address, error_count, last_error, updated_at from wallet_index_state
      where error_count > 0 order by updated_at desc limit 8`,
  ]);
  const i = idx[0]!;
  return {
    outcomes,
    skipReasons: skips,
    errors,
    bySource: sources,
    riskEvents: risk,
    indexer: {
      wallets: i.wallets,
      backfilling: i.backfilling,
      withErrors: i.with_errors,
      lastIngestAt: ms(i.last_ingest),
      failing: failing.map((f) => ({ wallet: f.wallet_address, errors: f.error_count, lastError: f.last_error, updatedAt: f.updated_at.getTime() })),
    },
    lastTradeAt: ms(i.last_trade),
  };
}

// ───────────────────────────── Users ─────────────────────────────

export type UserSort = 'newest' | 'active' | 'volume' | 'trades';
export const USER_SORTS: Array<{ value: UserSort; label: string }> = [
  { value: 'newest', label: 'Newest' },
  { value: 'active', label: 'Last sign-in' },
  { value: 'volume', label: 'Volume' },
  { value: 'trades', label: 'Trades' },
];
export const USERS_PER_PAGE = 50;

export interface AdminUserRow {
  id: string;
  wallet: string;
  joinedAt: number;
  lastLoginAt: number | null;
  strategies: number;
  follows: number;
  trades: number;
  volumeUsd: number;
  lastTradeAt: number | null;
  realizedUsd: number;
  feesPaidUsd: number;
  earnedUsd: number;
  tradingStatus: 'active' | 'paused' | 'stopped' | null;
}

export async function listAdminUsers(
  sql: Sql,
  opts: { q?: string; sort?: string; page?: string },
): Promise<{ rows: AdminUserRow[]; total: number; page: number; pages: number; q: string; sort: UserSort }> {
  const q = (opts.q ?? '').trim().slice(0, 64);
  const sort = USER_SORTS.find((s) => s.value === opts.sort)?.value ?? 'newest';
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const where = q ? sql`where u.wallet_address ilike ${like}` : sql``;
  const order =
    sort === 'active'
      ? sql`u.last_login_at desc nulls last`
      : sort === 'volume'
        ? sql`x.volume desc, u.created_at desc`
        : sort === 'trades'
          ? sql`x.trades desc, u.created_at desc`
          : sql`u.created_at desc`;
  const total = (await sql<{ c: number }[]>`select count(*)::int as c from users u ${where}`)[0]!.c;
  const pages = Math.max(1, Math.ceil(total / USERS_PER_PAGE));
  const page = Math.min(pages, Math.max(1, Number.parseInt(opts.page ?? '1', 10) || 1));
  const rows = await sql<
    {
      id: string; wallet_address: string; created_at: Date; last_login_at: Date | null; strategies: number; follows: number;
      trades: number; volume: string; last_trade: Date | null; realized: string; fees_paid: string; earned: string; trading_status: AdminUserRow['tradingStatus'];
    }[]
  >`
    select u.id, u.wallet_address, u.created_at, u.last_login_at,
           (select count(*)::int from strategies s where s.creator_id = u.id and s.status <> 'archived') as strategies,
           (select count(*)::int from follows f where f.follower_id = u.id and f.status in ('active', 'paused')) as follows,
           x.trades, x.volume, x.last_trade,
           (select coalesce(sum(f.realized_pnl_usd), 0) from follows f where f.follower_id = u.id)
             + (select coalesce(sum(o.realized_pnl_usd), 0) from own_positions o where o.user_id = u.id) as realized,
           (select coalesce(sum(l.usd_value), 0) from fee_ledger l join follows f on f.id = l.follow_id where f.follower_id = u.id) as fees_paid,
           (select coalesce(sum(l.usd_value), 0) from fee_ledger l join strategies s on s.id = l.strategy_id
             where s.creator_id = u.id and l.role = 'creator') as earned,
           coalesce(tc.status, 'active') as trading_status
    from users u
    left join lateral (
      select count(*)::int as trades, coalesce(sum(e.usd_value), 0) as volume, max(e.confirmed_at) as last_trade
      from copy_executions e where e.user_id = u.id and e.status = 'confirmed'
    ) x on true
    left join trading_controls tc on tc.user_id = u.id
    ${where}
    order by ${order}
    limit ${USERS_PER_PAGE} offset ${(page - 1) * USERS_PER_PAGE}`;
  return {
    rows: rows.map((r) => ({
      id: r.id,
      wallet: r.wallet_address,
      joinedAt: r.created_at.getTime(),
      lastLoginAt: ms(r.last_login_at),
      strategies: r.strategies,
      follows: r.follows,
      trades: r.trades,
      volumeUsd: n(r.volume),
      lastTradeAt: ms(r.last_trade),
      realizedUsd: n(r.realized),
      feesPaidUsd: n(r.fees_paid),
      earnedUsd: n(r.earned),
      tradingStatus: r.trading_status,
    })),
    total,
    page,
    pages,
    q,
    sort,
  };
}

// ───────────────────────────── Strategies ─────────────────────────────

export interface AdminStrategyRow {
  id: string;
  slug: string;
  name: string;
  status: string;
  verification: string;
  creatorId: string;
  creatorWallet: string;
  createdAt: number;
  followers: number;
  tradeCount: number;
  consistency: number | null;
  riskLevel: string | null;
  backfillComplete: boolean | null;
  indexErrors: number;
  creatorEarnedUsd: number;
  lensEarnedUsd: number;
}

export async function listAdminStrategies(sql: Sql): Promise<AdminStrategyRow[]> {
  const rows = await sql<
    {
      id: string; slug: string; name: string; status: string; verification: string; creator_id: string; creator: string; created_at: Date;
      followers: number; trade_count: number | null; consistency_score: string | null; risk_level: string | null;
      backfill_complete: boolean | null; error_count: number | null; creator_earned: string; lens_earned: string;
    }[]
  >`
    select s.id, s.slug, s.name, s.status::text, s.verification::text, s.creator_id, u.wallet_address as creator, s.created_at,
           (select count(*)::int from follows f where f.strategy_id = s.id and f.status in ('active', 'paused')) as followers,
           m.trade_count, m.consistency_score, m.risk_level, w.backfill_complete, w.error_count,
           (select coalesce(sum(l.usd_value), 0) from fee_ledger l where l.strategy_id = s.id and l.role = 'creator') as creator_earned,
           (select coalesce(sum(l.usd_value), 0) from fee_ledger l where l.strategy_id = s.id and l.role = 'platform') as lens_earned
    from strategies s
    join users u on u.id = s.creator_id
    left join strategy_metrics m on m.strategy_id = s.id
    left join wallet_index_state w on w.wallet_address = s.wallet_address
    where s.status <> 'archived'
    order by followers desc, s.created_at desc
    limit 200`;
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    status: r.status,
    verification: r.verification,
    creatorId: r.creator_id,
    creatorWallet: r.creator,
    createdAt: r.created_at.getTime(),
    followers: r.followers,
    tradeCount: r.trade_count ?? 0,
    consistency: r.consistency_score === null ? null : Number(r.consistency_score),
    riskLevel: r.risk_level,
    backfillComplete: r.backfill_complete,
    indexErrors: r.error_count ?? 0,
    creatorEarnedUsd: n(r.creator_earned),
    lensEarnedUsd: n(r.lens_earned),
  }));
}

// ───────────────────────────── Executions ─────────────────────────────

export interface AdminExecutionRow {
  id: string;
  userId: string;
  wallet: string;
  source: string;
  side: string | null;
  token: string;
  usd: number | null;
  status: string;
  reason: string | null;
  signature: string | null;
  strategyName: string | null;
  createdAt: number;
}

async function executions(sql: Sql, filter: ReturnType<Sql["unsafe"]>, limit: number): Promise<AdminExecutionRow[]> {
  const rows = await sql<
    {
      id: string; user_id: string; wallet: string; source: string; side: string | null; mint: string; symbol: string | null;
      usd: string | null; status: string; reason: string | null; signature: string | null; strategy: string | null; created_at: Date;
    }[]
  >`
    select e.id, e.user_id, u.wallet_address as wallet, e.source, e.side::text, e.status::text,
           case when e.side = 'sell' then e.input_mint else e.output_mint end as mint, t.symbol,
           coalesce(e.usd_value, e.planned_usd) as usd, coalesce(e.skip_reason, e.error_code) as reason, e.signature,
           s.name as strategy, e.created_at
    from copy_executions e
    join users u on u.id = e.user_id
    left join tokens t on t.mint = case when e.side = 'sell' then e.input_mint else e.output_mint end
    left join follows f on f.id = e.follow_id
    left join strategies s on s.id = f.strategy_id
    ${filter}
    order by e.created_at desc
    limit ${limit}`;
  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    wallet: r.wallet,
    source: r.source,
    side: r.side,
    token: r.symbol ?? `${r.mint.slice(0, 4)}…${r.mint.slice(-4)}`,
    usd: r.usd === null ? null : Number(r.usd),
    status: r.status,
    reason: r.reason,
    signature: r.signature,
    strategyName: r.strategy,
    createdAt: r.created_at.getTime(),
  }));
}

export const recentExecutions = (sql: Sql, limit = 20) => executions(sql, sql``, limit);

export const EXEC_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'awaiting_signature', label: 'Awaiting signature' },
  { value: 'failed', label: 'Failed' },
  { value: 'expired', label: 'Expired' },
  { value: 'skipped', label: 'Skipped' },
] as const;
export const SOURCE_FILTERS = [
  { value: 'all', label: 'All sources' },
  { value: 'mirror', label: 'Mirror' },
  { value: 'exit', label: 'Exit' },
  { value: 'intent', label: 'Intent' },
  { value: 'manual', label: 'Manual' },
] as const;
export type ExecFilter = (typeof EXEC_FILTERS)[number]['value'];
export type SourceFilter = (typeof SOURCE_FILTERS)[number]['value'];

/** The latest 200 executions, optionally filtered by status and source (values from fixed lists only). */
export async function listExecutions(sql: Sql, opts: { status?: string; source?: string }) {
  const status: ExecFilter = EXEC_FILTERS.find((f) => f.value === opts.status)?.value ?? 'all';
  const source: SourceFilter = SOURCE_FILTERS.find((f) => f.value === opts.source)?.value ?? 'all';
  const where =
    status !== 'all' && source !== 'all'
      ? sql`where e.status = ${status} and e.source = ${source}`
      : status !== 'all'
        ? sql`where e.status = ${status}`
        : source !== 'all'
          ? sql`where e.source = ${source}`
          : sql``;
  return { status, source, rows: await executions(sql, where, 200) };
}

// ───────────────────────────── One user ─────────────────────────────

export interface AdminUserDetail {
  user: AdminUserRow;
  follows: Array<{
    id: string; strategySlug: string; strategyName: string; status: string; allocationUsd: number; sizing: string;
    realizedUsd: number; highWaterMarkUsd: number; feesPaidUsd: number; createdAt: number; stoppedAt: number | null; pauseReason: string | null;
  }>;
  strategies: AdminStrategyRow[];
  executions: AdminExecutionRow[];
  automation: { exitRules: Array<{ status: string; count: number }>; intents: Array<{ status: string; count: number }> };
  riskEvents: Array<{ rule: string; action: string; detail: string | null; createdAt: number }>;
  positions: Array<{ token: string; source: string; costUsd: number; realizedUsd: number; open: boolean }>;
}

export async function getAdminUser(sql: Sql, id: string): Promise<AdminUserDetail | null> {
  if (!UUID.test(id)) return null;
  const u = (await sql<{ wallet_address: string }[]>`select wallet_address from users where id = ${id}`)[0];
  if (!u) return null;
  const [list, follows, strategies, execs, exitRules, intents, risk, positions] = await Promise.all([
    listAdminUsers(sql, { q: u.wallet_address }),
    sql<
      {
        id: string; slug: string; name: string; status: string; allocation_usd: string; sizing: string; realized_pnl_usd: string;
        high_water_mark_usd: string; fees: string; created_at: Date; stopped_at: Date | null; pause_reason: string | null;
      }[]
    >`
      select f.id, s.slug, s.name, f.status::text, f.allocation_usd, f.sizing::text, f.realized_pnl_usd, f.high_water_mark_usd,
             (select coalesce(sum(l.usd_value), 0) from fee_ledger l where l.follow_id = f.id) as fees,
             f.created_at, f.stopped_at, f.pause_reason
      from follows f join strategies s on s.id = f.strategy_id
      where f.follower_id = ${id} order by (f.status = 'stopped'), f.created_at desc`,
    listAdminStrategies(sql),
    executions(sql, sql`where e.user_id = ${id}`, 50),
    sql<{ status: string; count: number }[]>`select status, count(*)::int from exit_rules where user_id = ${id} group by 1 order by 2 desc`,
    sql<{ status: string; count: number }[]>`select status, count(*)::int from intents where user_id = ${id} group by 1 order by 2 desc`,
    sql<{ rule: string; action: string; detail: string | null; created_at: Date }[]>`
      select rule, action, detail, created_at from risk_events where user_id = ${id} order by created_at desc limit 20`,
    sql<{ symbol: string | null; mint: string; source: string; cost: string; realized: string; open: boolean }[]>`
      select t.symbol, p.mint, 'mirror' as source, p.cost_basis_usd as cost, p.realized_pnl_usd as realized, p.quantity > 0 as open
      from follower_positions p join follows f on f.id = p.follow_id left join tokens t on t.mint = p.mint
      where f.follower_id = ${id}
      union all
      select t.symbol, o.mint, o.cost_source, o.cost_basis_usd, o.realized_pnl_usd, o.quantity > 0
      from own_positions o left join tokens t on t.mint = o.mint
      where o.user_id = ${id}
      order by 4 desc
      limit 50`,
  ]);
  const row = list.rows.find((r) => r.id === id);
  if (!row) return null;
  return {
    user: row,
    follows: follows.map((f) => ({
      id: f.id,
      strategySlug: f.slug,
      strategyName: f.name,
      status: f.status,
      allocationUsd: n(f.allocation_usd),
      sizing: f.sizing,
      realizedUsd: n(f.realized_pnl_usd),
      highWaterMarkUsd: n(f.high_water_mark_usd),
      feesPaidUsd: n(f.fees),
      createdAt: f.created_at.getTime(),
      stoppedAt: ms(f.stopped_at),
      pauseReason: f.pause_reason,
    })),
    strategies: strategies.filter((s) => s.creatorId === id),
    executions: execs,
    automation: { exitRules, intents },
    riskEvents: risk.map((r) => ({ rule: r.rule, action: r.action, detail: r.detail, createdAt: r.created_at.getTime() })),
    positions: positions.map((p) => ({
      token: p.symbol ?? `${p.mint.slice(0, 4)}…${p.mint.slice(-4)}`,
      source: p.source,
      costUsd: n(p.cost),
      realizedUsd: n(p.realized),
      open: p.open,
    })),
  };
}
