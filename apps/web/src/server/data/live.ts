import 'server-only';
import {
  getEquityPoints,
  getRecentEquityByStrategy,
  getRecentSwaps,
  getSql,
  getStrategyBySlug,
  getStrategyPositions,
  getUserByWallet,
  listFollowsForUser,
  listPublicStrategies,
  type StrategyRow,
} from '@lens/db';
import { riskLevel } from '@lens/core';
import type { DashboardView, Repository, StrategyDetail, StrategySummary, TradingStyle, Verification } from './types';

const num = (v: string | number | null | undefined): number | null => (v === null || v === undefined ? null : Number(v));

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
  const exposure = row.token_exposure ?? [];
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
    creatorName: row.creator_name ?? row.creator_wallet.slice(0, 6),
    verification,
    isDemo: false,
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

export const liveRepository: Repository = {
  mode: 'live',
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
    const detail: StrategyDetail = {
      ...summary,
      equity: summary.metrics ? equity.map((e) => ({ ts: e.ts.getTime(), index: Number(e.equity_index) })) : [],
      positions: summary.metrics
        ? positions.map((p) => ({
            token: { mint: p.mint, symbol: p.symbol ?? p.mint.slice(0, 4) },
            quantity: scale(p.quantity, p.decimals),
            costBasisUsd: Number(p.cost_basis_usd),
            valueUsd: null, // live mark-to-market comes from the indexer in M2
            unrealizedPnlUsd: null,
            realizedPnlUsd: Number(p.realized_pnl_usd),
            openedAt: p.opened_at?.getTime() ?? null,
          }))
        : [],
      exposure: (row.token_exposure ?? []).map((e) => ({ token: { mint: e.mint, symbol: e.mint.slice(0, 4) }, share: e.share, valueUsd: e.valueUsd })),
      recentTrades: swaps.map((s) => ({
        id: s.signature,
        signature: s.signature,
        ts: s.block_time.getTime(),
        side: s.side,
        venue: s.venue,
        input: { mint: s.input_mint, symbol: s.in_symbol ?? s.input_mint.slice(0, 4), amount: scale(s.input_amount, s.in_decimals) },
        output: { mint: s.output_mint, symbol: s.out_symbol ?? s.output_mint.slice(0, 4), amount: scale(s.output_amount, s.out_decimals) },
        usdValue: num(s.usd_value),
      })),
      sellEvents: 0,
      untrackedSells: 0,
    };
    return detail;
  },

  async getDashboard(wallet) {
    if (!wallet) return null;
    const sql = getSql();
    const user = await getUserByWallet(sql, wallet);
    const follows = user ? await listFollowsForUser(sql, user.id) : [];
    const allocated = follows.reduce((s, f) => s + Number(f.allocation_usd), 0);
    const view: DashboardView = {
      isDemo: false,
      totals: {
        allocatedUsd: allocated,
        valueUsd: allocated,
        realizedPnlUsd: 0,
        unrealizedPnlUsd: 0,
        activeStrategies: follows.filter((f) => f.status === 'active').length,
      },
      follows: follows.map((f) => ({
        id: f.id,
        strategy: { slug: f.strategy_slug, name: f.strategy_name, creatorName: '', verification: 'indexing', isDemo: false },
        status: f.status as DashboardView['follows'][number]['status'],
        mode: f.mode as 'assisted' | 'automated',
        allocationUsd: Number(f.allocation_usd),
        valueUsd: Number(f.allocation_usd),
        realizedPnlUsd: 0,
        unrealizedPnlUsd: 0,
        copiedTrades: 0,
        skippedTrades: 0,
        since: f.created_at.getTime(),
      })),
      positions: [],
      activity: [],
      equity: [],
    };
    return view;
  },
};
