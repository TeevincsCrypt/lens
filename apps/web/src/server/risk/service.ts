import 'server-only';
import {
  dailyPnl,
  drawdown,
  evaluateAccountRisk,
  type AccountRiskDecision,
  type AccountRiskRules,
  type ExecutionSource,
  type TradingStatus,
} from '@lens/core';
import type { Sql } from '@lens/db';
import { currentPrices, tokenMeta } from '../market';

export interface RiskProfile {
  id: string;
  name: string;
  tradingCapitalUsd: number;
  rules: AccountRiskRules;
}

export interface Controls {
  status: TradingStatus;
  statusReason: string | null;
  statusChangedAt: Date;
  exitsWhenPaused: boolean;
  activeProfileId: string | null;
  peakEquityUsd: number | null;
  day: string | null;
  dayUnrealizedStartUsd: number | null;
}

type Db = Sql;

export async function getControls(sql: Db, userId: string): Promise<Controls> {
  await sql`insert into trading_controls (user_id) values (${userId}) on conflict (user_id) do nothing`;
  const [c] = await sql<
    { status: TradingStatus; status_reason: string | null; status_changed_at: Date; exits_when_paused: boolean; active_profile_id: string | null;
      peak_equity_usd: string | null; day: string | null; day_unrealized_start_usd: string | null }[]
  >`select status, status_reason, status_changed_at, exits_when_paused, active_profile_id, peak_equity_usd, day::text as day, day_unrealized_start_usd
    from trading_controls where user_id = ${userId}`;
  return {
    status: c!.status,
    statusReason: c!.status_reason,
    statusChangedAt: c!.status_changed_at,
    exitsWhenPaused: c!.exits_when_paused,
    activeProfileId: c!.active_profile_id,
    peakEquityUsd: c!.peak_equity_usd === null ? null : Number(c!.peak_equity_usd),
    day: c!.day,
    dayUnrealizedStartUsd: c!.day_unrealized_start_usd === null ? null : Number(c!.day_unrealized_start_usd),
  };
}

export async function getActiveProfile(sql: Db, userId: string): Promise<RiskProfile | null> {
  const [p] = await sql<{ id: string; name: string; trading_capital_usd: string; rules: AccountRiskRules }[]>`
    select p.id, p.name, p.trading_capital_usd, p.rules from trading_controls c join risk_profiles p on p.id = c.active_profile_id
    where c.user_id = ${userId}`;
  return p ? { id: p.id, name: p.name, tradingCapitalUsd: Number(p.trading_capital_usd), rules: p.rules } : null;
}

export async function listProfiles(sql: Db, userId: string): Promise<RiskProfile[]> {
  const rows = await sql<{ id: string; name: string; trading_capital_usd: string; rules: AccountRiskRules }[]>`
    select id, name, trading_capital_usd, rules from risk_profiles where user_id = ${userId} order by created_at`;
  return rows.map((p) => ({ id: p.id, name: p.name, tradingCapitalUsd: Number(p.trading_capital_usd), rules: p.rules }));
}

export async function notify(sql: Db, userId: string, kind: string, payload: Record<string, unknown>) {
  await sql`insert into notifications (user_id, kind, payload) values (${userId}, ${kind}, ${sql.json(payload as never)})`;
}

/** Log a rule outcome. Identical events for the same reference within 10 minutes are collapsed. */
export async function recordRiskEvent(
  sql: Db,
  e: { userId: string; rule: string; action: 'blocked' | 'paused' | 'stopped' | 'resumed' | 'alert'; source?: string | null; refId?: string | null; detail?: string | null },
) {
  const [dup] = await sql`
    select 1 from risk_events where user_id = ${e.userId} and rule = ${e.rule} and action = ${e.action}
      and ref_id is not distinct from ${e.refId ?? null} and created_at > now() - interval '10 minutes' limit 1`;
  if (dup) return;
  await sql`insert into risk_events (user_id, rule, action, source, ref_id, detail)
            values (${e.userId}, ${e.rule}, ${e.action}, ${e.source ?? null}, ${e.refId ?? null}, ${e.detail ?? null})`;
}

/**
 * Change the account trading status. Stop pauses every follow and cancels unsigned
 * executions; pause cancels the unsigned executions it no longer allows. Resume restores
 * follows that were paused by a stop.
 */
export async function setTradingStatus(
  sql: Db,
  userId: string,
  status: TradingStatus,
  reason: string | null,
  actor: 'user' | 'system',
) {
  const before = await getControls(sql, userId);
  await sql.begin(async (t) => {
    await t`update trading_controls set status = ${status}, status_reason = ${reason}, status_changed_at = now() where user_id = ${userId}`;
    if (status === 'stopped') {
      await t`update follows set status = 'paused', paused_at = now(), pause_reason = 'trading_stopped'
              where follower_id = ${userId} and status = 'active'`;
      await t`update copy_executions set status = 'expired', error_code = 'trading_stopped', updated_at = now()
              where user_id = ${userId} and status = 'awaiting_signature' and source <> 'manual'`;
    } else if (status === 'paused') {
      await t`update copy_executions set status = 'expired', error_code = 'trading_paused', updated_at = now()
              where user_id = ${userId} and status = 'awaiting_signature'
                and (source in ('mirror', 'intent') or (source = 'exit' and not ${before.exitsWhenPaused}))`;
    } else if (status === 'active' && before.status === 'stopped') {
      await t`update follows set status = 'active', paused_at = null, pause_reason = null
              where follower_id = ${userId} and status = 'paused' and pause_reason = 'trading_stopped'`;
    }
    await t`insert into audit_log (actor_id, actor_kind, action, entity, entity_id, detail)
            values (${userId}, ${actor}, ${'trading.' + status}, 'user', ${userId}, ${t.json({ reason, from: before.status } as never)})`;
  });
  const action = status === 'active' ? 'resumed' : status;
  await recordRiskEvent(sql, { userId, rule: reason ?? `trading_${status}`, action, source: actor });
  if (actor === 'system') await notify(sql, userId, 'trading_' + status, { reason });
}

export interface PositionMark {
  followId: string | null;
  mint: string;
  quantity: bigint;
  decimals: number;
  costBasisUsd: number;
  realizedPnlUsd: number;
  price: number | null;
  valueUsd: number;
  unrealizedUsd: number;
}

export interface RiskSnapshot {
  controls: Controls;
  profile: RiskProfile | null;
  positions: PositionMark[];
  committedUsd: number;
  exposureByMint: Map<string, number>;
  unrealizedUsd: number;
  realizedTotalUsd: number;
  realizedTodayUsd: number;
  dailyPnlUsd: number;
  /** How much more can be lost today before the daily-loss rule pauses trading; null if the rule is off. */
  remainingDailyLossUsd: number | null;
  equityUsd: number | null;
  peakEquityUsd: number | null;
  drawdownPct: number;
  unpricedPositions: number;
}

/**
 * Current account risk state from LENS-tracked positions (mirrored and own), marked at
 * current prices. Positions without a price are valued at cost and counted as unpriced.
 */
export async function riskSnapshot(sql: Db, userId: string): Promise<RiskSnapshot> {
  const controls = await getControls(sql, userId);
  const profile = await getActiveProfile(sql, userId);
  const rows = await sql<
    { follow_id: string | null; mint: string; quantity: string; cost_basis_usd: string; realized_pnl_usd: string; decimals: number | null }[]
  >`
    select p.follow_id, p.mint, p.quantity, p.cost_basis_usd, p.realized_pnl_usd, t.decimals
    from follower_positions p join follows f on f.id = p.follow_id left join tokens t on t.mint = p.mint
    where f.follower_id = ${userId} and f.status <> 'stopped' and p.quantity > 0
    union all
    select null, o.mint, o.quantity, o.cost_basis_usd, o.realized_pnl_usd, t.decimals
    from own_positions o left join tokens t on t.mint = o.mint
    where o.user_id = ${userId} and o.quantity > 0`;
  const prices = await currentPrices(rows.map((r) => r.mint));
  let unpriced = 0;
  const positions: PositionMark[] = rows.map((r) => {
    const q = BigInt(r.quantity);
    const dec = r.decimals ?? 0;
    const price = prices.get(r.mint) ?? null;
    const cost = Number(r.cost_basis_usd);
    if (price === null) unpriced++;
    const value = price === null ? cost : (Number(q) / 10 ** dec) * price;
    return { followId: r.follow_id, mint: r.mint, quantity: q, decimals: dec, costBasisUsd: cost, realizedPnlUsd: Number(r.realized_pnl_usd), price, valueUsd: value, unrealizedUsd: price === null ? 0 : value - cost };
  });
  const exposureByMint = new Map<string, number>();
  for (const p of positions) exposureByMint.set(p.mint, (exposureByMint.get(p.mint) ?? 0) + p.valueUsd);
  const committedUsd = positions.reduce((t, p) => t + p.valueUsd, 0);
  const unrealizedUsd = positions.reduce((t, p) => t + p.unrealizedUsd, 0);

  const [agg] = await sql<{ follows: string | null; own: string | null; today: string | null; today_date: string }[]>`
    select (select sum(realized_pnl_usd) from follows where follower_id = ${userId}) as follows,
           (select sum(realized_pnl_usd) from own_positions where user_id = ${userId}) as own,
           (select realized_pnl_usd from user_daily_pnl where user_id = ${userId} and day = (now() at time zone 'utc')::date) as today,
           ((now() at time zone 'utc')::date)::text as today_date`;
  const realizedTotalUsd = Number(agg?.follows ?? 0) + Number(agg?.own ?? 0);
  const realizedTodayUsd = Number(agg?.today ?? 0);

  // First snapshot of the UTC day fixes the unrealized baseline for today's PnL.
  let start = controls.dayUnrealizedStartUsd;
  if (controls.day !== agg!.today_date || start === null) {
    start = unrealizedUsd;
    await sql`update trading_controls set day = ${agg!.today_date}::date, day_unrealized_start_usd = ${start} where user_id = ${userId}`;
  }
  const dPnl = dailyPnl(realizedTodayUsd, unrealizedUsd, start);

  let equity: number | null = null;
  let peak = controls.peakEquityUsd;
  if (profile) {
    equity = profile.tradingCapitalUsd + realizedTotalUsd + unrealizedUsd;
    if (peak === null || equity > peak) {
      peak = equity;
      await sql`update trading_controls set peak_equity_usd = ${peak} where user_id = ${userId}`;
    }
  }
  const rule = profile?.rules.dailyLossUsd;
  return {
    controls,
    profile,
    positions,
    committedUsd,
    exposureByMint,
    unrealizedUsd,
    realizedTotalUsd,
    realizedTodayUsd,
    dailyPnlUsd: dPnl,
    remainingDailyLossUsd: rule?.enabled ? Math.max(0, rule.value + dPnl) : null,
    equityUsd: equity,
    peakEquityUsd: peak,
    drawdownPct: equity !== null && peak !== null ? drawdown(equity, peak) : 0,
    unpricedPositions: unpriced,
  };
}

export interface AccountCheck {
  source: ExecutionSource;
  side: 'buy' | 'sell';
  tokenMint: string;
  tradeUsd: number | null;
  priceImpactBps: number | null;
  refId?: string | null;
}

/**
 * Enforce LENS Risk for one execution. A block is logged; a pause also switches the
 * account to paused (until the user resumes) and notifies the user.
 */
export async function checkAccountRisk(sql: Db, userId: string, check: AccountCheck, snap?: RiskSnapshot): Promise<AccountRiskDecision> {
  const s = snap ?? (await riskSnapshot(sql, userId));
  const meta = (await tokenMeta(sql, [check.tokenMint])).get(check.tokenMint);
  const decision = evaluateAccountRisk(s.profile?.rules ?? null, {
    status: s.controls.status,
    exitsWhenPaused: s.controls.exitsWhenPaused,
    source: check.source,
    side: check.side,
    tradeUsd: check.tradeUsd,
    tokenLiquidityUsd: meta?.liquidityUsd ?? null,
    priceImpactBps: check.priceImpactBps,
    tradingCapitalUsd: s.profile?.tradingCapitalUsd ?? 0,
    committedUsd: s.committedUsd,
    tokenExposureUsd: s.exposureByMint.get(check.tokenMint) ?? 0,
    dailyPnlUsd: s.dailyPnlUsd,
    drawdownPct: s.drawdownPct,
  });
  if (decision.decision === 'block' && decision.rule !== 'trading_paused' && decision.rule !== 'trading_stopped') {
    await recordRiskEvent(sql, { userId, rule: decision.rule, action: 'blocked', source: check.source, refId: check.refId, detail: decision.detail });
  } else if (decision.decision === 'pause') {
    await recordRiskEvent(sql, { userId, rule: decision.rule, action: 'blocked', source: check.source, refId: check.refId, detail: decision.detail });
    if (s.controls.status === 'active') await setTradingStatus(sql, userId, 'paused', `${decision.rule}: ${decision.detail}`, 'system');
  }
  return decision;
}
