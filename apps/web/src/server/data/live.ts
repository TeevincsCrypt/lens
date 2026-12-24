import 'server-only';
import {
  getEquityPoints,
  getRecentEquityByStrategy,
  getRecentSwaps,
  getSql,
  getStrategyBySlug,
  getStrategyPositions,
  getUserByWallet,
  listPublicStrategies,
  type StrategyRow,
} from '@lens/db';
import { STABLE_MINTS, riskLevel } from '@lens/core';
import { getPrices } from '../solana/jupiter';
import type { ActivityView, PendingCopyView, DashboardView, Repository, StrategyDetail, StrategySummary, TradingStyle, Verification } from './types';

export const num = (v: string | number | null | undefined): number | null => (v === null || v === undefined ? null : Number(v));
export const sym = (mint: string, symbol: string | null | undefined) => symbol ?? (mint === 'SOL' ? 'SOL' : `${mint.slice(0, 4)}…`);

function verificationOf(row: StrategyRow): Verification {
  if (row.verification === 'verified') return 'verified';
  if (row.verification === 'partial') return 'partial';
  return 'indexing';
}

function sample(points: number[], n = 60): number[] {
  if (points.length <= n) return points;
  return Array.from({ length: n }, (_, i) => points[Math.round((i / (n - 1)) * (points.length - 1))]!);
}

function toSummary(row: StrategyRow, spark: number[] = []): StrategySummary {
  const verification = verificationOf(row);
  const hasMetrics = verification !== 'indexing' && row.as_of !== null;
  const exposure = (row.token_exposure ?? []).filter((e) => !STABLE_MINTS.has(e.mint) && e.mint !== 'SOL');
  const risk = hasMetrics
    ? riskLevel({
        maxDrawdown: num(row.max_drawdown_pct) ?? 0,
        largestExposure: exposure[0]?.share ?? 0,
        typicalHoldSeconds: num(row.avg_hold_seconds),
        tradeCount: row.trade_count ?? 0,
      })
    : null;
  const realized = num(row.realized_pnl_usd) ?? 0;
  const unrealized = num(row.unrealized_pnl_usd) ?? 0;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    style: row.style as TradingStyle,
    walletAddress: row.wallet_address,
    creatorName: row.creator_name ?? `${row.creator_wallet.slice(0, 4)}…${row.creator_wallet.slice(-4)}`,
    verification,
    createdAt: row.created_at.getTime(),
    followerCount: row.follower_count,
    newFollowers7d: 0,
    metrics:
      hasMetrics && risk
        ? {
            asOf: row.as_of!.getTime(),
            totalReturn: num(row.total_return_pct) ?? 0,
            totalPnlUsd: realized + unrealized,
            realizedPnlUsd: realized,
            unrealizedPnlUsd: unrealized,
            winRate: num(row.win_rate),
            maxDrawdown: num(row.max_drawdown_pct) ?? 0,
            tradeCount: row.trade_count ?? 0,
            avgHoldSeconds: num(row.avg_hold_seconds),
            tradesPerWeek: num(row.trades_per_week) ?? 0,
            firstTradeAt: row.first_trade_at?.getTime() ?? null,
            riskLevel: (row.risk_level as 'low' | 'medium' | 'high' | null) ?? risk.level,
            riskReasons: risk.reasons,
            consistencyScore: num(row.consistency_score) ?? 0,
            return30d: spark.length > 30 ? spark[spark.length - 1]! / spark[spark.length - 31]! - 1 : null,
            unpricedTrades: row.unpriced_trades ?? 0,
            unclassifiedTxs: row.unclassified_txs ?? 0,
            sparkline: sample(spark),
          }
        : null,
  };
}

async function symbols(mints: string[]): Promise<Map<string, string | null>> {
  if (mints.length === 0) return new Map();
  const rows = await getSql()<{ mint: string; symbol: string | null }[]>`select mint, symbol from tokens where mint = any(${mints})`;
  return new Map(rows.map((r) => [r.mint, r.symbol]));
}

export const liveRepository: Repository = {
  configured: true,

  async listStrategies() {
    const sql = getSql();
    const [rows, sparks] = await Promise.all([listPublicStrategies(sql), getRecentEquityByStrategy(sql)]);
    return rows.map((r) => toSummary(r, sparks.get(r.id)));
  },

  async getStrategy(slug) {
    const sql = getSql();
    const row = await getStrategyBySlug(sql, slug);
    if (!row || row.verification === 'unverified') return null;
    const [equity, positions, swaps] = await Promise.all([
      getEquityPoints(sql, row.id),
      getStrategyPositions(sql, row.id),
      getRecentSwaps(sql, row.wallet_address, 40),
    ]);
    const summary = toSummary(row, equity.map((e) => Number(e.equity_index)));
    const scale = (amount: string, decimals: number | null) => Number(amount) / 10 ** (decimals ?? 0);
    const exposure = row.token_exposure ?? [];
    const syms = await symbols(exposure.map((e) => e.mint));
    const detail: StrategyDetail = {
      ...summary,
      equity: summary.metrics ? equity.map((e) => ({ ts: e.ts.getTime(), index: Number(e.equity_index) })) : [],
      positions: summary.metrics
        ? positions.map((p) => {
            const value = num(p.value_usd);
            const cost = Number(p.cost_basis_usd);
            return {
              token: { mint: p.mint, symbol: sym(p.mint, p.symbol) },
              quantity: scale(p.quantity, p.decimals),
              costBasisUsd: cost,
              valueUsd: value,
              unrealizedPnlUsd: value === null ? null : value - cost,
              realizedPnlUsd: Number(p.realized_pnl_usd),
              openedAt: p.opened_at?.getTime() ?? null,
            };
          })
        : [],
      exposure: exposure.map((e) => ({ token: { mint: e.mint, symbol: sym(e.mint, syms.get(e.mint)) }, share: e.share, valueUsd: e.valueUsd })),
      recentTrades: swaps.map((s) => ({
        id: s.signature,
        signature: s.signature,
        ts: s.block_time.getTime(),
        side: s.side,
        venue: s.venue,
        input: { mint: s.input_mint, symbol: sym(s.input_mint, s.in_symbol), amount: scale(s.input_amount, s.in_decimals) },
        output: { mint: s.output_mint, symbol: sym(s.output_mint, s.out_symbol), amount: scale(s.output_amount, s.out_decimals) },
        usdValue: num(s.usd_value),
      })),
      sellEvents: row.sell_events ?? 0,
      untrackedSells: row.untracked_sells ?? 0,
    };
    return detail;
  },

  async getDashboard(wallet) {
    if (!wallet) return null;
    const sql = getSql();
    const user = await getUserByWallet(sql, wallet);
    if (!user) return emptyDashboard();

    const follows = await sql<
      {
        id: string; strategy_slug: string; strategy_name: string; verification: string; creator_name: string | null; creator_wallet: string;
        status: DashboardView['follows'][number]['status']; mode: 'assisted' | 'automated'; allocation_usd: string; realized_pnl_usd: string;
        fees_paid_usd: string; high_water_mark_usd: string; creator_fee_bps: number; platform_fee_bps: number; created_at: Date;
        copied: number; skipped: number;
      }[]
    >`
      select f.id, s.slug as strategy_slug, s.name as strategy_name, s.verification, u.display_name as creator_name,
             u.wallet_address as creator_wallet, f.status, f.mode, f.allocation_usd, f.realized_pnl_usd, f.fees_paid_usd,
             f.high_water_mark_usd, f.creator_fee_bps, f.platform_fee_bps, f.created_at,
             (select count(*)::int from copy_executions e where e.follow_id = f.id and e.status = 'confirmed') as copied,
             (select count(*)::int from copy_executions e where e.follow_id = f.id and e.status in ('skipped','expired')) as skipped
      from follows f join strategies s on s.id = f.strategy_id join users u on u.id = s.creator_id
      where f.follower_id = ${user.id} and f.status <> 'stopped'
      order by f.created_at desc`;

    const positions = await sql<
      { follow_id: string; strategy_slug: string; mint: string; quantity: string; cost_basis_usd: string; realized_pnl_usd: string; opened_at: Date | null; symbol: string | null; decimals: number | null }[]
    >`
      select p.follow_id, s.slug as strategy_slug, p.mint, p.quantity, p.cost_basis_usd, p.realized_pnl_usd, p.opened_at, t.symbol, t.decimals
      from follower_positions p join follows f on f.id = p.follow_id join strategies s on s.id = f.strategy_id
      left join tokens t on t.mint = p.mint
      where f.follower_id = ${user.id} and f.status <> 'stopped' and p.quantity > 0`;
    let prices = new Map<string, number>();
    try {
      prices = await getPrices(positions.map((p) => p.mint).filter((m) => !STABLE_MINTS.has(m)));
    } catch {
      /* values fall back to "—" */
    }
    const posViews = positions.map((p) => {
      const q = Number(p.quantity) / 10 ** (p.decimals ?? 0);
      const price = STABLE_MINTS.has(p.mint) ? 1 : prices.get(p.mint) ?? null;
      const value = price === null ? null : q * price;
      const cost = Number(p.cost_basis_usd);
      return {
        followId: p.follow_id,
        strategySlug: p.strategy_slug,
        token: { mint: p.mint, symbol: sym(p.mint, p.symbol) },
        quantity: q,
        costBasisUsd: cost,
        valueUsd: value,
        unrealizedPnlUsd: value === null ? null : value - cost,
        realizedPnlUsd: Number(p.realized_pnl_usd),
        openedAt: p.opened_at?.getTime() ?? null,
      };
    });

    const { activity, pending } = await executionFeed(sql, user.id);

    const earningRows = await sql<{ slug: string; name: string; followers: number; earned: string | null; payments: number }[]>`
      select s.slug, s.name,
             (select count(*)::int from follows f where f.strategy_id = s.id and f.status in ('active','paused')) as followers,
             (select sum(usd_value) from fee_ledger l where l.strategy_id = s.id and l.role = 'creator') as earned,
             (select count(*)::int from fee_ledger l where l.strategy_id = s.id and l.role = 'creator') as payments
      from strategies s where s.creator_id = ${user.id} and s.status <> 'archived' order by s.created_at`;
    const earnings = earningRows.length
      ? {
          totalUsd: earningRows.reduce((t, r) => t + Number(r.earned ?? 0), 0),
          strategies: earningRows.map((r) => ({ slug: r.slug, name: r.name, followers: r.followers, earnedUsd: Number(r.earned ?? 0), payments: r.payments })),
        }
      : null;

    const followViews = follows.map((f) => {
      const mine = posViews.filter((p) => p.followId === f.id);
      const value = mine.reduce((t, p) => t + (p.valueUsd ?? p.costBasisUsd), 0);
      const unreal = mine.reduce((t, p) => t + (p.unrealizedPnlUsd ?? 0), 0);
      return {
        id: f.id,
        strategy: {
          slug: f.strategy_slug,
          name: f.strategy_name,
          creatorName: f.creator_name ?? `${f.creator_wallet.slice(0, 4)}…${f.creator_wallet.slice(-4)}`,
          verification: (['verified', 'partial'].includes(f.verification) ? f.verification : 'indexing') as Verification,
        },
        status: f.status,
        mode: f.mode,
        allocationUsd: Number(f.allocation_usd),
        valueUsd: value,
        realizedPnlUsd: Number(f.realized_pnl_usd),
        unrealizedPnlUsd: unreal,
        copiedTrades: f.copied,
        skippedTrades: f.skipped,
        feesPaidUsd: Number(f.fees_paid_usd),
        highWaterMarkUsd: Number(f.high_water_mark_usd),
        creatorFeeBps: f.creator_fee_bps,
        platformFeeBps: f.platform_fee_bps,
        since: f.created_at.getTime(),
      };
    });

    return {
      totals: {
        allocatedUsd: followViews.reduce((t, f) => t + f.allocationUsd, 0),
        valueUsd: followViews.reduce((t, f) => t + f.valueUsd, 0),
        realizedPnlUsd: followViews.reduce((t, f) => t + f.realizedPnlUsd, 0),
        unrealizedPnlUsd: followViews.reduce((t, f) => t + f.unrealizedPnlUsd, 0),
        activeStrategies: followViews.filter((f) => f.status === 'active').length,
      },
      follows: followViews,
      positions: posViews.map(({ followId: _f, ...p }) => p),
      activity,
      pending,
      earnings,
      feesPaidUsd: followViews.reduce((t, f) => t + f.feesPaidUsd, 0),
    };
  },
};


/** Executions of every source (Mirror, Exit, Intent, manual) for one user: activity feed and signing queue. */
export async function executionFeed(sql: ReturnType<typeof getSql>, userId: string): Promise<{ activity: ActivityView[]; pending: PendingCopyView[] }> {
  const execs = await sql<
    {
      id: string; status: string; skip_reason: string | null; error_code: string | null; side: 'buy' | 'sell'; input_mint: string; output_mint: string;
      actual_in_amount: string | null; actual_out_amount: string | null; usd_value: string | null; planned_usd: string | null;
      signature: string | null; created_at: Date; confirmed_at: Date | null; expires_at: Date | null; strategy_slug: string | null; strategy_name: string | null;
      in_symbol: string | null; in_decimals: number | null; out_symbol: string | null; out_decimals: number | null; fee_usd: string | null;
      source: ActivityView['source']; exit_kind: string | null; intent_trigger: { type: string } | null; trigger_price_usd: string | null;
    }[]
  >`
    select e.id, e.status, e.skip_reason, e.error_code, e.side, e.input_mint, e.output_mint, e.actual_in_amount, e.actual_out_amount,
           e.usd_value, e.planned_usd, e.signature, e.created_at, e.confirmed_at, e.expires_at, s.slug as strategy_slug, s.name as strategy_name,
           ti.symbol as in_symbol, ti.decimals as in_decimals, tout.symbol as out_symbol, tout.decimals as out_decimals,
           (select sum(usd_value) from fee_ledger l where l.execution_id = e.id) as fee_usd,
           e.source, x.kind::text as exit_kind, i.trigger as intent_trigger, e.trigger_price_usd
    from copy_executions e left join follows f on f.id = e.follow_id left join strategies s on s.id = f.strategy_id
    left join exit_rules x on x.id = e.exit_rule_id left join intents i on i.id = e.intent_id
    left join tokens ti on ti.mint = e.input_mint left join tokens tout on tout.mint = e.output_mint
    where e.user_id = ${userId}
    order by e.created_at desc limit 200`;
  const labelOf = (e: (typeof execs)[number]) =>
    e.source === 'mirror'
      ? (e.strategy_name ?? 'Mirror')
      : e.source === 'exit'
        ? `Exit · ${EXIT_LABEL[e.exit_kind ?? ''] ?? 'rule'}${e.strategy_name ? ` · ${e.strategy_name}` : ''}`
        : e.source === 'intent'
          ? `Intent · ${e.intent_trigger?.type === 'price' ? 'price condition' : e.intent_trigger?.type === 'recurring' ? 'recurring' : 'scheduled'}`
          : `Manual close${e.strategy_name ? ` · ${e.strategy_name}` : ''}`;
  const scale = (a: string | null, d: number | null) => (a === null ? 0 : Number(a) / 10 ** (d ?? 0));
  const activity: ActivityView[] = execs
    .filter((e) => ['confirmed', 'skipped', 'failed', 'expired', 'submitted'].includes(e.status))
    .map((e) => ({
      id: e.id,
      ts: (e.confirmed_at ?? e.created_at).getTime(),
      source: e.source,
      label: labelOf(e),
      strategySlug: e.strategy_slug,
      strategyName: e.strategy_name,
      side: e.side,
      status: e.status as ActivityView['status'],
      reason: e.skip_reason ?? e.error_code,
      input: { mint: e.input_mint, symbol: sym(e.input_mint, e.in_symbol), amount: scale(e.actual_in_amount, e.in_decimals) },
      output: { mint: e.output_mint, symbol: sym(e.output_mint, e.out_symbol), amount: scale(e.actual_out_amount, e.out_decimals) },
      usdValue: num(e.usd_value) ?? num(e.planned_usd),
      feeUsd: num(e.fee_usd),
      signature: e.signature,
    }));
  const now = Date.now();
  const pending = execs
    .filter((e) => e.status === 'awaiting_signature' && e.expires_at && e.expires_at.getTime() > now)
    .map((e) => ({
      id: e.id,
      source: e.source,
      label: labelOf(e),
      triggerPriceUsd: num(e.trigger_price_usd),
      strategySlug: e.strategy_slug,
      strategyName: e.strategy_name,
      side: e.side,
      input: { mint: e.input_mint, symbol: sym(e.input_mint, e.in_symbol) },
      output: { mint: e.output_mint, symbol: sym(e.output_mint, e.out_symbol) },
      plannedUsd: num(e.planned_usd),
      expiresAt: e.expires_at!.getTime(),
      detectedAt: e.created_at.getTime(),
    }));
  return { activity, pending };
}

export const EXIT_LABEL: Record<string, string> = {
  take_profit: 'take profit',
  stop_loss: 'stop loss',
  trailing_stop: 'trailing stop',
  ladder: 'partial take profit',
  gradual: 'gradual exit',
};

function emptyDashboard(): DashboardView {
  return {
    totals: { allocatedUsd: 0, valueUsd: 0, realizedPnlUsd: 0, unrealizedPnlUsd: 0, activeStrategies: 0 },
    follows: [],
    positions: [],
    activity: [],
    pending: [],
    earnings: null,
    feesPaidUsd: 0,
  };
}
