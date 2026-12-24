import 'server-only';
import { QUOTE_MINTS, STABLE_MINTS, nextTriggerPrice, type AccountRiskRules, type ExitConfig, type ExitState, type IntentConditions, type IntentTrigger } from '@lens/core';
import type { Sql } from '@lens/db';
import { currentPrices } from '../market';
import { getControls, listProfiles, riskSnapshot } from '../risk/service';
import { getSolBalance, getTokenHoldings } from '../solana/rpc';
import { executionFeed, sym } from './live';
import type {
  ExitRuleView,
  ExitsView,
  IntentView,
  IntentsView,
  PositionRow,
  PositionsView,
  RiskEventView,
  RiskView,
  TradingStatusView,
  TradingSummary,
  WalletHolding,
} from './trading-types';

async function symbols(sql: Sql, mints: string[]) {
  const rows = await sql<{ mint: string; symbol: string | null; decimals: number }[]>`
    select mint, symbol, decimals from tokens where mint = any(${[...new Set(mints)]})`;
  return new Map(rows.map((r) => [r.mint, r]));
}

function statusView(c: Awaited<ReturnType<typeof getControls>>): TradingStatusView {
  return { status: c.status, reason: c.statusReason, since: c.statusChangedAt.getTime(), exitsWhenPaused: c.exitsWhenPaused };
}

async function events(sql: Sql, userId: string, limit = 40): Promise<RiskEventView[]> {
  const rows = await sql<{ id: string; created_at: Date; rule: string; action: RiskEventView['action']; source: string | null; detail: string | null }[]>`
    select id::text, created_at, rule, action, source, detail from risk_events where user_id = ${userId} order by created_at desc limit ${limit}`;
  return rows.map((r) => ({ id: r.id, ts: r.created_at.getTime(), rule: r.rule, action: r.action, source: r.source, detail: r.detail }));
}

export async function getRiskView(sql: Sql, userId: string): Promise<RiskView> {
  const snap = await riskSnapshot(sql, userId);
  const profiles = await listProfiles(sql, userId);
  const syms = await symbols(sql, [...snap.exposureByMint.keys()]);
  const capital = snap.profile?.tradingCapitalUsd ?? null;
  const ev = await events(sql, userId);
  const dayAgo = Date.now() - 86_400_000;
  return {
    status: statusView(snap.controls),
    profile: snap.profile ? { ...snap.profile, active: true } : null,
    profiles: profiles.map((p) => ({ ...p, active: p.id === snap.profile?.id })),
    committedUsd: snap.committedUsd,
    allocationPct: capital ? snap.committedUsd / capital : null,
    realizedTodayUsd: snap.realizedTodayUsd,
    unrealizedUsd: snap.unrealizedUsd,
    dailyPnlUsd: snap.dailyPnlUsd,
    remainingDailyLossUsd: snap.remainingDailyLossUsd,
    equityUsd: snap.equityUsd,
    peakEquityUsd: snap.peakEquityUsd,
    drawdownPct: snap.drawdownPct,
    unpricedPositions: snap.unpricedPositions,
    exposure: [...snap.exposureByMint.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([mint, v]) => ({ token: { mint, symbol: sym(mint, syms.get(mint)?.symbol) }, valueUsd: v, shareOfCapital: capital ? v / capital : null })),
    events: ev,
    alerts: ev.filter((e) => e.ts > dayAgo && (e.action === 'paused' || e.action === 'blocked' || e.action === 'stopped')),
  };
}

export async function getTrackedPositions(sql: Sql, userId: string): Promise<PositionRow[]> {
  const rows = await sql<
    { follow_id: string | null; strategy_name: string | null; strategy_slug: string | null; mint: string; quantity: string; cost_basis_usd: string;
      realized_pnl_usd: string; opened_at: Date | null; symbol: string | null; decimals: number | null; cost_source: 'lens' | 'manual'; rules: number }[]
  >`
    select p.follow_id, s.name as strategy_name, s.slug as strategy_slug, p.mint, p.quantity, p.cost_basis_usd, p.realized_pnl_usd, p.opened_at,
           t.symbol, t.decimals, 'lens' as cost_source,
           (select count(*)::int from exit_rules x where x.follow_id = p.follow_id and x.mint = p.mint and x.status in ('active','triggered')) as rules
    from follower_positions p join follows f on f.id = p.follow_id join strategies s on s.id = f.strategy_id left join tokens t on t.mint = p.mint
    where f.follower_id = ${userId} and f.status <> 'stopped' and p.quantity > 0
    union all
    select null, null, null, o.mint, o.quantity, o.cost_basis_usd, o.realized_pnl_usd, o.opened_at, t.symbol, t.decimals, o.cost_source,
           (select count(*)::int from exit_rules x where x.user_id = o.user_id and x.follow_id is null and x.mint = o.mint and x.status in ('active','triggered'))
    from own_positions o left join tokens t on t.mint = o.mint
    where o.user_id = ${userId} and o.quantity > 0`;
  const prices = await currentPrices(rows.map((r) => r.mint));
  return rows.map((r) => {
    const dec = r.decimals ?? 0;
    const q = Number(r.quantity) / 10 ** dec;
    const price = prices.get(r.mint) ?? null;
    const cost = Number(r.cost_basis_usd);
    const value = price === null ? null : q * price;
    return {
      key: `${r.follow_id ?? 'own'}:${r.mint}`,
      followId: r.follow_id,
      strategyName: r.strategy_name,
      strategySlug: r.strategy_slug,
      token: { mint: r.mint, symbol: sym(r.mint, r.symbol) },
      decimals: dec,
      quantity: q,
      costBasisUsd: cost,
      entryPrice: q > 0 && cost > 0 ? cost / q : null,
      price,
      valueUsd: value,
      unrealizedPnlUsd: value === null ? null : value - cost,
      realizedPnlUsd: Number(r.realized_pnl_usd),
      costSource: r.cost_source,
      activeRules: r.rules,
      openedAt: r.opened_at?.getTime() ?? null,
    };
  });
}

export async function getPositionsView(sql: Sql, userId: string, wallet: string): Promise<PositionsView> {
  const positions = await getTrackedPositions(sql, userId);
  const tracked = new Set(positions.filter((p) => p.followId === null).map((p) => p.token.mint));
  let untracked: WalletHolding[] = [];
  let walletError = false;
  try {
    const [lamports, holdings] = await Promise.all([getSolBalance(wallet), getTokenHoldings(wallet)]);
    const items = [
      ...(lamports > 0n ? [{ mint: 'SOL', amount: lamports, decimals: 9 }] : []),
      ...holdings.filter((h) => h.amount > 0n && !STABLE_MINTS.has(h.mint)),
    ].filter((h) => !tracked.has(h.mint));
    const prices = await currentPrices(items.map((i) => i.mint).slice(0, 60));
    const syms = await symbols(sql, items.map((i) => i.mint));
    untracked = items
      .map((h) => {
        const q = Number(h.amount) / 10 ** h.decimals;
        const p = prices.get(h.mint) ?? null;
        return { token: { mint: h.mint, symbol: sym(h.mint, syms.get(h.mint)?.symbol) }, quantity: q, price: p, valueUsd: p === null ? null : q * p };
      })
      .filter((h) => h.valueUsd === null || h.valueUsd >= 1)
      .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0))
      .slice(0, 25);
  } catch {
    walletError = true;
  }
  return { positions, untracked, walletError };
}

export async function getExitsView(sql: Sql, userId: string): Promise<ExitsView> {
  const positions = await getTrackedPositions(sql, userId);
  const byKey = new Map(positions.map((p) => [p.key, p]));
  const rows = await sql<
    { id: string; follow_id: string | null; strategy_name: string | null; mint: string; kind: ExitConfig['kind']; config: ExitConfig; state: ExitState;
      status: ExitRuleView['status']; output_mint: string; max_slippage_bps: number | null; attempts: number; last_error: string | null;
      last_price_usd: string | null; last_checked_at: Date | null; next_run_at: Date | null; created_at: Date }[]
  >`
    select x.id, x.follow_id, s.name as strategy_name, x.mint, x.kind, x.config, x.state, x.status, x.output_mint, x.max_slippage_bps,
           x.attempts, x.last_error, x.last_price_usd, x.last_checked_at, x.next_run_at, x.created_at
    from exit_rules x left join follows f on f.id = x.follow_id left join strategies s on s.id = f.strategy_id
    where x.user_id = ${userId}
    order by case when x.status in ('active','triggered','failed','disabled') then 0 else 1 end, x.created_at desc
    limit 200`;
  const syms = await symbols(sql, rows.flatMap((r) => [r.mint, r.output_mint]));
  const prices = await currentPrices(rows.filter((r) => ['active', 'triggered', 'disabled', 'failed'].includes(r.status)).map((r) => r.mint));
  const rules: ExitRuleView[] = rows.map((r) => {
    const key = `${r.follow_id ?? 'own'}:${r.mint}`;
    const pos = byKey.get(key);
    const entry = pos?.entryPrice ?? null;
    const next = nextTriggerPrice(r.config, r.state, entry);
    const qty = pos?.quantity ?? 0;
    const sellPct = 'sellPct' in r.config ? r.config.sellPct : null;
    return {
      id: r.id,
      positionKey: key,
      followId: r.follow_id,
      strategyName: r.strategy_name,
      token: { mint: r.mint, symbol: sym(r.mint, syms.get(r.mint)?.symbol) },
      kind: r.kind,
      config: r.config,
      state: r.state,
      status: r.status,
      output: { mint: r.output_mint, symbol: sym(r.output_mint, syms.get(r.output_mint)?.symbol) },
      maxSlippageBps: r.max_slippage_bps,
      entryPrice: entry,
      price: prices.get(r.mint) ?? (r.last_price_usd === null ? null : Number(r.last_price_usd)),
      nextTriggerPrice: next,
      estPnlAtTriggerUsd: next !== null && entry !== null && sellPct !== null ? (next - entry) * qty * sellPct : null,
      positionQty: qty,
      attempts: r.attempts,
      lastError: r.last_error,
      lastCheckedAt: r.last_checked_at?.getTime() ?? null,
      nextRunAt: r.next_run_at?.getTime() ?? null,
      createdAt: r.created_at.getTime(),
    };
  });
  const { activity } = await executionFeed(sql, userId);
  return { rules, positions, history: activity.filter((a) => a.source === 'exit' || a.source === 'manual') };
}

export async function getIntentsView(sql: Sql, userId: string): Promise<IntentsView> {
  const rows = await sql<
    { id: string; side: 'buy' | 'sell'; mint: string; quote_mint: string; amount_usd: string | null; sell_pct: string | null; trigger: IntentTrigger;
      conditions: IntentConditions; max_slippage_bps: number; status: IntentView['status']; runs_done: number; max_runs: number | null;
      next_run_at: Date | null; expires_at: Date | null; last_error: string | null; last_price_usd: string | null; last_checked_at: Date | null; created_at: Date }[]
  >`
    select id, side, mint, quote_mint, amount_usd, sell_pct, trigger, conditions, max_slippage_bps, status, runs_done, max_runs,
           next_run_at, expires_at, last_error, last_price_usd, last_checked_at, created_at
    from intents where user_id = ${userId} order by created_at desc limit 200`;
  const syms = await symbols(sql, rows.flatMap((r) => [r.mint, r.quote_mint]));
  const intents: IntentView[] = rows.map((r) => ({
    id: r.id,
    side: r.side,
    token: { mint: r.mint, symbol: sym(r.mint, syms.get(r.mint)?.symbol) },
    quote: { mint: r.quote_mint, symbol: sym(r.quote_mint, syms.get(r.quote_mint)?.symbol) },
    amountUsd: r.amount_usd === null ? null : Number(r.amount_usd),
    sellPct: r.sell_pct === null ? null : Number(r.sell_pct),
    trigger: r.trigger,
    conditions: r.conditions,
    maxSlippageBps: r.max_slippage_bps,
    status: r.status,
    runsDone: r.runs_done,
    maxRuns: r.max_runs,
    nextRunAt: r.next_run_at?.getTime() ?? null,
    expiresAt: r.expires_at?.getTime() ?? null,
    lastError: r.last_error,
    lastPriceUsd: r.last_price_usd === null ? null : Number(r.last_price_usd),
    lastCheckedAt: r.last_checked_at?.getTime() ?? null,
    createdAt: r.created_at.getTime(),
  }));
  const { activity } = await executionFeed(sql, userId);
  return { intents, history: activity.filter((a) => a.source === 'intent') };
}

export async function getTradingSummary(sql: Sql, userId: string): Promise<TradingSummary> {
  const controls = await getControls(sql, userId);
  const [c] = await sql<{ exits: number; intents: number; alerts: number; profile: string | null; limit_on: boolean | null; limit_value: string | null }[]>`
    select (select count(*)::int from exit_rules where user_id = ${userId} and status in ('active','triggered')) as exits,
           (select count(*)::int from intents where user_id = ${userId} and status in ('active','triggered')) as intents,
           (select count(*)::int from risk_events where user_id = ${userId} and created_at > now() - interval '24 hours'
              and action in ('blocked','paused','stopped')) as alerts,
           p.name as profile, (p.rules->'dailyLossUsd'->>'enabled')::boolean as limit_on, p.rules->'dailyLossUsd'->>'value' as limit_value
    from trading_controls tc left join risk_profiles p on p.id = tc.active_profile_id where tc.user_id = ${userId}`;
  let daily: number | null = null;
  let remaining: number | null = null;
  if (c?.profile) {
    const snap = await riskSnapshot(sql, userId);
    daily = snap.dailyPnlUsd;
    remaining = snap.remainingDailyLossUsd;
  }
  return {
    status: statusView(controls),
    activeExits: c?.exits ?? 0,
    activeIntents: c?.intents ?? 0,
    alerts24h: c?.alerts ?? 0,
    dailyPnlUsd: daily,
    remainingDailyLossUsd: remaining,
    profileName: c?.profile ?? null,
  };
}

export type { AccountRiskRules };
export const QUOTES = [...QUOTE_MINTS];
