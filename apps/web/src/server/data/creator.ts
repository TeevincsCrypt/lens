import 'server-only';
import type { Sql } from '@lens/db';

export type CreatorRange = '30d' | '90d' | '1y';
export const CREATOR_RANGES: Array<{ value: CreatorRange; label: string; days: number; bucket: 'day' | 'week' | 'month' }> = [
  { value: '30d', label: '30 days', days: 30, bucket: 'day' },
  { value: '90d', label: '90 days', days: 90, bucket: 'week' },
  { value: '1y', label: '1 year', days: 365, bucket: 'month' },
];

export interface CreatorFollowerRow {
  id: string;
  wallet: string;
  strategySlug: string;
  strategyName: string;
  status: 'active' | 'paused' | 'stopped';
  since: number;
  stoppedAt: number | null;
  tradesCopied: number;
  lastTradeAt: number | null;
  /** Realized PnL of the follower's mirrored trades on this strategy (closed trades only). */
  realizedPnlUsd: number;
  paidYouUsd: number;
}

export interface CreatorAnalytics {
  strategies: Array<{ slug: string; name: string }>;
  strategy: string | null;
  range: CreatorRange;
  bucket: 'day' | 'week' | 'month';
  totals: {
    earnedUsd: number;
    payments: number;
    following: number;
    paused: number;
    /** Followers with at least one closed mirrored trade, and how many of them are net positive. */
    withClosedTrades: number;
    inProfit: number;
    periodEarnedUsd: number;
    periodNew: number;
    periodStopped: number;
  };
  /** Followers (active or paused) at the end of each UTC day in the range. */
  followerSeries: Array<{ day: string; count: number }>;
  /** Profit share received per bucket (UTC), valued at the time of each trade. */
  earningsSeries: Array<{ start: string; usd: number; payments: number }>;
  followers: CreatorFollowerRow[];
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Creator analytics. Everything comes from recorded rows: follows (with their start and stop
 * times), confirmed executions and the fee ledger. Nothing is estimated or extrapolated.
 */
export async function getCreatorAnalytics(
  sql: Sql,
  userId: string,
  opts: { range?: string; strategy?: string },
): Promise<CreatorAnalytics | null> {
  const strategies = await sql<{ id: string; slug: string; name: string }[]>`
    select id, slug, name from strategies where creator_id = ${userId} and status <> 'archived' order by created_at`;
  if (strategies.length === 0) return null;
  const range = CREATOR_RANGES.find((r) => r.value === opts.range) ?? CREATOR_RANGES[1]!;
  const picked = strategies.find((s) => s.slug === opts.strategy) ?? null;
  const ids = picked ? [picked.id] : strategies.map((s) => s.id);
  const since = new Date(Date.now() - (range.days - 1) * 86_400_000);
  since.setUTCHours(0, 0, 0, 0);

  const [followers, series, earnings, totals] = await Promise.all([
    sql<
      {
        id: string; wallet: string; slug: string; name: string; status: 'active' | 'paused' | 'stopped'; created_at: Date; stopped_at: Date | null;
        realized: string; trades: number; last_trade: Date | null; paid: string;
      }[]
    >`
      select f.id, u.wallet_address as wallet, s.slug, s.name, f.status, f.created_at, f.stopped_at, f.realized_pnl_usd as realized,
             (select count(*)::int from copy_executions e where e.follow_id = f.id and e.status = 'confirmed') as trades,
             (select max(e.confirmed_at) from copy_executions e where e.follow_id = f.id and e.status = 'confirmed') as last_trade,
             (select coalesce(sum(l.usd_value), 0) from fee_ledger l where l.follow_id = f.id and l.role = 'creator') as paid
      from follows f join strategies s on s.id = f.strategy_id join users u on u.id = f.follower_id
      where f.strategy_id = any(${ids}) and f.status in ('active', 'paused', 'stopped')
        and (f.status <> 'stopped' or f.stopped_at >= ${since})
      order by (f.status = 'stopped'), paid desc, f.created_at`,
    sql<{ day: Date; count: number }[]>`
      select d::date as day,
             (select count(*)::int from follows f
              where f.strategy_id = any(${ids}) and f.status in ('active', 'paused', 'stopped')
                and f.created_at < d + interval '1 day' and (f.stopped_at is null or f.stopped_at >= d + interval '1 day')) as count
      from generate_series(${since}::timestamptz, now(), interval '1 day') d
      order by d`,
    sql<{ start: Date; usd: string; payments: number }[]>`
      select b as start, coalesce(sum(l.usd_value), 0) as usd, count(l.id)::int as payments
      from generate_series(date_trunc(${range.bucket}, ${since}::timestamptz), date_trunc(${range.bucket}, now()), ${'1 ' + range.bucket}::interval) b
      left join fee_ledger l on l.role = 'creator' and l.strategy_id = any(${ids})
        and l.created_at >= ${since} and date_trunc(${range.bucket}, l.created_at) = b
      group by b order by b`,
    sql<{ earned: string; payments: number; period_earned: string; period_new: number; period_stopped: number }[]>`
      select (select coalesce(sum(usd_value), 0) from fee_ledger where role = 'creator' and strategy_id = any(${ids})) as earned,
             (select count(*)::int from fee_ledger where role = 'creator' and strategy_id = any(${ids})) as payments,
             (select coalesce(sum(usd_value), 0) from fee_ledger where role = 'creator' and strategy_id = any(${ids}) and created_at >= ${since}) as period_earned,
             (select count(*)::int from follows where strategy_id = any(${ids}) and status in ('active', 'paused', 'stopped') and created_at >= ${since}) as period_new,
             (select count(*)::int from follows where strategy_id = any(${ids}) and status = 'stopped' and stopped_at >= ${since}) as period_stopped`,
  ]);

  const rows: CreatorFollowerRow[] = followers.map((f) => ({
    id: f.id,
    wallet: f.wallet,
    strategySlug: f.slug,
    strategyName: f.name,
    status: f.status,
    since: f.created_at.getTime(),
    stoppedAt: f.stopped_at?.getTime() ?? null,
    tradesCopied: f.trades,
    lastTradeAt: f.last_trade?.getTime() ?? null,
    realizedPnlUsd: Number(f.realized),
    paidYouUsd: Number(f.paid),
  }));
  const current = rows.filter((r) => r.status !== 'stopped');
  const closed = current.length
    ? await sql<{ follow_id: string }[]>`
        select distinct e.follow_id from copy_executions e
        where e.follow_id = any(${current.map((r) => r.id)}) and e.status = 'confirmed' and e.side = 'sell'`
    : [];
  const withClosed = new Set(closed.map((c) => c.follow_id));
  const t = totals[0]!;

  return {
    strategies: strategies.map((s) => ({ slug: s.slug, name: s.name })),
    strategy: picked?.slug ?? null,
    range: range.value,
    bucket: range.bucket,
    totals: {
      earnedUsd: Number(t.earned),
      payments: t.payments,
      following: current.length,
      paused: current.filter((r) => r.status === 'paused').length,
      withClosedTrades: withClosed.size,
      inProfit: current.filter((r) => withClosed.has(r.id) && r.realizedPnlUsd > 0).length,
      periodEarnedUsd: Number(t.period_earned),
      periodNew: t.period_new,
      periodStopped: t.period_stopped,
    },
    followerSeries: series.map((s) => ({ day: iso(s.day), count: s.count })),
    earningsSeries: earnings.map((e) => ({ start: iso(e.start), usd: Number(e.usd), payments: e.payments })),
    followers: rows,
  };
}
