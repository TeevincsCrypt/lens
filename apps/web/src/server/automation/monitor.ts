import 'server-only';
import {
  evaluateExit,
  evaluateIntent,
  nextRunAfter,
  type ExitConfig,
  type ExitState,
  type IntentConditions,
  type IntentTrigger,
  type TradingStatus,
} from '@lens/core';
import type { Sql } from '@lens/db';
import { COPY_SIGNING_WINDOW_SECONDS } from '@/lib/config';
import { currentPrices, tokenMeta } from '../market';
import { assetBalance } from '../copy/wallet';
import { checkAccountRisk, notify } from '../risk/service';
import { settleAll } from './settle';

export interface TriggeredExecution {
  userId: string;
  source: 'exit' | 'intent' | 'manual';
  followId: string | null;
  exitRuleId?: string | null;
  intentId?: string | null;
  triggerKey: string | null;
  side: 'buy' | 'sell';
  inputMint: string;
  outputMint: string;
  plannedUsd: number | null;
  plannedIn: bigint | null;
  triggerPrice: number | null;
  label: string;
}

/**
 * Create the execution for a fired rule/intent (or a manual close). It waits for the
 * user's signature like any copy. Unique indexes make a repeated trigger a no-op.
 */
export async function createTriggeredExecution(sql: Sql, a: TriggeredExecution): Promise<string | null> {
  const id = await sql.begin(async (t) => {
    const rows = await t<{ id: string }[]>`
      insert into copy_executions (user_id, source, follow_id, exit_rule_id, intent_id, trigger_key, status, side, input_mint, output_mint,
        planned_usd, planned_in_amount, trigger_price_usd, expires_at)
      values (${a.userId}, ${a.source}, ${a.followId}, ${a.exitRuleId ?? null}, ${a.intentId ?? null}, ${a.triggerKey}, 'awaiting_signature',
        ${a.side}::trade_side, ${a.inputMint}, ${a.outputMint}, ${a.plannedUsd}, ${a.plannedIn === null ? null : a.plannedIn.toString()},
        ${a.triggerPrice}, ${new Date(Date.now() + COPY_SIGNING_WINDOW_SECONDS * 1000)})
      on conflict do nothing returning id`;
    const created = rows[0]?.id ?? null;
    if (!created) return null;
    if (a.exitRuleId) await t`update exit_rules set status = 'triggered', updated_at = now() where id = ${a.exitRuleId} and status = 'active'`;
    if (a.intentId) await t`update intents set status = 'triggered', updated_at = now() where id = ${a.intentId} and status = 'active'`;
    await t`insert into audit_log (actor_id, actor_kind, action, entity, entity_id, detail)
            values (${a.userId}, 'system', ${a.source + '.triggered'}, 'copy_execution', ${created},
                    ${t.json({ key: a.triggerKey, price: a.triggerPrice, label: a.label } as never)})`;
    return created;
  });
  if (id) await notify(sql, a.userId, 'execution_ready', { executionId: id, source: a.source, label: a.label });
  return id;
}

const portion = (qty: bigint, pct: number) => (pct >= 0.999_999 ? qty : (qty * BigInt(Math.floor(pct * 1_000_000))) / 1_000_000n);

export interface MonitorReport {
  exitsChecked: number;
  intentsChecked: number;
  triggered: number;
  blocked: number;
  expired: number;
}

/**
 * One pass over active exit rules and due intents. Pass userId to limit it to one user
 * (dashboard polling); without it, it covers everyone (scheduled monitor).
 */
export async function runMonitor(sql: Sql, opts: { userId?: string } = {}): Promise<MonitorReport> {
  const report: MonitorReport = { exitsChecked: 0, intentsChecked: 0, triggered: 0, blocked: 0, expired: 0 };
  const uid = opts.userId ?? null;
  await settleAll(sql);

  const expired = await sql`
    update intents set status = 'expired', updated_at = now()
    where status = 'active' and expires_at is not null and expires_at < now() and (${uid}::uuid is null or user_id = ${uid}::uuid)
    returning id`;
  report.expired = expired.length;

  const rules = await sql<
    { id: string; user_id: string; follow_id: string | null; mint: string; kind: string; config: ExitConfig; state: ExitState;
      output_mint: string; attempts: number; next_run_at: Date | null; created_at: Date }[]
  >`
    select id, user_id, follow_id, mint, kind, config, state, output_mint, attempts, next_run_at, created_at from exit_rules
    where status = 'active' and (${uid}::uuid is null or user_id = ${uid}::uuid)`;
  const intents = await sql<
    { id: string; user_id: string; wallet: string; side: 'buy' | 'sell'; mint: string; quote_mint: string; amount_usd: string | null; sell_pct: string | null;
      trigger: IntentTrigger; conditions: IntentConditions; attempts: number; runs_done: number; next_run_at: Date | null }[]
  >`
    select i.id, i.user_id, u.wallet_address as wallet, i.side, i.mint, i.quote_mint, i.amount_usd, i.sell_pct, i.trigger, i.conditions,
           i.attempts, i.runs_done, i.next_run_at
    from intents i join users u on u.id = i.user_id
    where i.status = 'active' and (i.trigger->>'type' = 'price' or i.next_run_at <= now())
      and (${uid}::uuid is null or i.user_id = ${uid}::uuid)`;
  if (rules.length === 0 && intents.length === 0) return report;

  const users = [...new Set([...rules.map((r) => r.user_id), ...intents.map((i) => i.user_id)])];
  await sql`insert into trading_controls (user_id) select unnest(${users}::uuid[]) on conflict (user_id) do nothing`;
  const ctlRows = await sql<{ user_id: string; status: TradingStatus; exits_when_paused: boolean }[]>`
    select user_id, status, exits_when_paused from trading_controls where user_id = any(${users}::uuid[])`;
  const ctl = new Map(ctlRows.map((c) => [c.user_id, c]));
  const mints = [...new Set([...rules.map((r) => r.mint), ...intents.map((i) => i.mint)])];
  const prices = await currentPrices(mints);
  const meta = await tokenMeta(sql, [...mints, ...intents.map((i) => i.quote_mint)]);
  const now = Date.now();

  for (const r of rules) {
    const c = ctl.get(r.user_id);
    if (!c || c.status === 'stopped' || (c.status === 'paused' && !c.exits_when_paused)) continue;
    report.exitsChecked++;
    const [pos] = r.follow_id
      ? await sql<{ quantity: string; cost_basis_usd: string }[]>`select quantity, cost_basis_usd from follower_positions where follow_id = ${r.follow_id} and mint = ${r.mint}`
      : await sql<{ quantity: string; cost_basis_usd: string }[]>`select quantity, cost_basis_usd from own_positions where user_id = ${r.user_id} and mint = ${r.mint}`;
    const qty = pos ? BigInt(pos.quantity) : 0n;
    if (qty <= 0n) {
      await sql`update exit_rules set status = 'cancelled', last_error = 'position_closed', updated_at = now() where id = ${r.id} and status = 'active'`;
      continue;
    }
    const dec = meta.get(r.mint)?.decimals ?? 0;
    const cost = Number(pos!.cost_basis_usd);
    const entry = cost > 0 ? cost / (Number(qty) / 10 ** dec) : null;
    const price = prices.get(r.mint) ?? null;
    if (price === null) {
      await sql`update exit_rules set last_error = 'no_price', last_checked_at = now() where id = ${r.id}`;
      continue;
    }
    const state: ExitState = { ...r.state, baseQty: r.state.baseQty ?? qty.toString() };
    const ev = evaluateExit(r.config, state, { price, entryPrice: entry, positionQty: qty, now, nextRunAt: r.next_run_at?.getTime() ?? null });
    await sql`update exit_rules set state = ${sql.json(ev.state as never)}, last_price_usd = ${price}, last_checked_at = now(),
              last_error = case when last_error in ('no_price') then null else last_error end where id = ${r.id}`;
    if (!ev.action || ev.action.sellQty <= 0n) continue;
    const tradeUsd = (Number(ev.action.sellQty) / 10 ** dec) * price;
    const d = await checkAccountRisk(sql, r.user_id, { source: 'exit', side: 'sell', tokenMint: r.mint, tradeUsd, priceImpactBps: null, refId: r.id });
    if (d.decision !== 'ok') {
      report.blocked++;
      await sql`update exit_rules set last_error = ${d.rule} where id = ${r.id}`;
      continue;
    }
    const id = await createTriggeredExecution(sql, {
      userId: r.user_id, source: 'exit', followId: r.follow_id, exitRuleId: r.id, triggerKey: `${ev.action.key}#a${r.attempts}`,
      side: 'sell', inputMint: r.mint, outputMint: r.output_mint, plannedUsd: tradeUsd, plannedIn: ev.action.sellQty, triggerPrice: price,
      label: `${r.kind.replace('_', ' ')}: ${ev.action.reason}`,
    });
    if (id) report.triggered++;
  }

  for (const i of intents) {
    const c = ctl.get(i.user_id);
    if (!c || c.status !== 'active') continue;
    report.intentsChecked++;
    const price = prices.get(i.mint) ?? null;
    const check = evaluateIntent(
      { side: i.side, trigger: i.trigger, conditions: i.conditions },
      { price, liquidityUsd: meta.get(i.mint)?.liquidityUsd ?? null, now, nextRunAt: i.next_run_at?.getTime() ?? null },
    );
    await sql`update intents set last_price_usd = ${price}, last_checked_at = now() where id = ${i.id}`;
    const skipRun = async (why: string) => {
      if (i.trigger.type === 'recurring') {
        await sql`update intents set last_error = ${'run skipped: ' + why}, next_run_at = ${new Date(nextRunAfter(i.trigger, now))} where id = ${i.id}`;
      } else {
        await sql`update intents set last_error = ${why} where id = ${i.id}`;
      }
    };
    if (!check.fire) {
      if (check.reason !== 'not_yet') await skipRun(check.reason);
      continue;
    }
    let plannedUsd: number | null = null;
    let plannedIn: bigint | null = null;
    if (i.side === 'buy') {
      plannedUsd = Number(i.amount_usd);
    } else {
      const bal = await assetBalance(i.wallet, i.mint).catch(() => 0n);
      plannedIn = portion(bal, Number(i.sell_pct));
      if (plannedIn <= 0n) {
        await skipRun('no_balance');
        continue;
      }
      plannedUsd = price === null ? null : (Number(plannedIn) / 10 ** (meta.get(i.mint)?.decimals ?? 0)) * price;
    }
    const d = await checkAccountRisk(sql, i.user_id, { source: 'intent', side: i.side, tokenMint: i.mint, tradeUsd: plannedUsd, priceImpactBps: null, refId: i.id });
    if (d.decision !== 'ok') {
      report.blocked++;
      await skipRun(d.rule);
      continue;
    }
    const run = i.trigger.type === 'recurring' ? i.runs_done : 0;
    const id = await createTriggeredExecution(sql, {
      userId: i.user_id, source: 'intent', followId: null, intentId: i.id, triggerKey: `run${run}#a${i.attempts}`,
      side: i.side, inputMint: i.side === 'buy' ? i.quote_mint : i.mint, outputMint: i.side === 'buy' ? i.mint : i.quote_mint,
      plannedUsd, plannedIn, triggerPrice: price, label: `intent: ${check.reason}`,
    });
    if (id) report.triggered++;
  }
  if (uid) await sql`update trading_controls set last_monitor_at = now() where user_id = ${uid}`;
  return report;
}
