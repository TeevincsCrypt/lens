import 'server-only';
import { afterConfirmedExit, nextRunAfter, parseExitKey, type ExitConfig, type ExitState, type IntentTrigger } from '@lens/core';
import type { Sql } from '@lens/db';

/** Consecutive failed or unsigned attempts before a rule/intent stops and asks for attention. */
export const MAX_ATTEMPTS = 3;

const TERMINAL = ['confirmed', 'failed', 'expired', 'skipped'];
/** Cancelled by the user's own pause/stop — not a failed attempt. */
const NOT_AN_ATTEMPT = ['trading_paused', 'trading_stopped', 'cancelled'];

/**
 * Move the exit rule or intent behind a finished execution to its next state. Only a
 * confirmed execution advances a rule (ladder leg, gradual slice, recurring run) or
 * completes it; failures re-arm it up to MAX_ATTEMPTS. Idempotent via settled_at.
 */
export async function settleExecution(sql: Sql, executionId: string): Promise<void> {
  const notes: Array<{ userId: string; kind: string; payload: Record<string, unknown> }> = [];
  await sql.begin(async (t) => {
    const [e] = await t<
      { id: string; user_id: string; status: string; source: string; exit_rule_id: string | null; intent_id: string | null; trigger_key: string | null;
        follow_id: string | null; skip_reason: string | null; error_code: string | null; settled_at: Date | null }[]
    >`select id, user_id, status, source, exit_rule_id, intent_id, trigger_key, follow_id, skip_reason, error_code, settled_at
      from copy_executions where id = ${executionId} for update`;
    if (!e || e.settled_at || !TERMINAL.includes(e.status)) return;
    if (!e.exit_rule_id && !e.intent_id) {
      await t`update copy_executions set settled_at = now() where id = ${e.id}`;
      return;
    }
    const reason = e.skip_reason ?? e.error_code ?? e.status;
    const counts = e.status !== 'confirmed' && !NOT_AN_ATTEMPT.includes(reason);

    if (e.exit_rule_id) {
      const [r] = await t<{ id: string; status: string; kind: string; config: ExitConfig; state: ExitState; attempts: number; mint: string; follow_id: string | null }[]>`
        select id, status, kind, config, state, attempts, mint, follow_id from exit_rules where id = ${e.exit_rule_id} for update`;
      if (r && ['active', 'triggered', 'disabled'].includes(r.status)) {
        if (e.status === 'confirmed') {
          const [pos] = r.follow_id
            ? await t<{ quantity: string }[]>`select quantity from follower_positions where follow_id = ${r.follow_id} and mint = ${r.mint}`
            : await t<{ quantity: string }[]>`select quantity from own_positions where user_id = ${e.user_id} and mint = ${r.mint}`;
          const qtyAfter = pos ? BigInt(pos.quantity) : 0n;
          const { state, done } = afterConfirmedExit(r.config, r.state, parseExitKey(e.trigger_key ?? ''), qtyAfter);
          const interval = r.config.kind === 'gradual' ? r.config.intervalMinutes : null;
          const status = done ? 'completed' : r.status === 'disabled' ? 'disabled' : 'active';
          await t`
            update exit_rules set state = ${t.json(state as never)}, attempts = 0, last_error = null, status = ${status},
              completed_at = ${done ? new Date() : null},
              next_run_at = ${interval !== null && !done ? new Date(Date.now() + interval * 60_000) : null}, updated_at = now()
            where id = ${r.id}`;
          if (done) notes.push({ userId: e.user_id, kind: 'exit_completed', payload: { ruleId: r.id } });
        } else {
          const attempts = r.attempts + (counts ? 1 : 0);
          const failed = attempts >= MAX_ATTEMPTS;
          const status = failed ? 'failed' : r.status === 'disabled' ? 'disabled' : 'active';
          await t`update exit_rules set attempts = ${attempts}, last_error = ${reason}, status = ${status}, updated_at = now() where id = ${r.id}`;
          if (failed) notes.push({ userId: e.user_id, kind: 'exit_failed', payload: { ruleId: r.id, reason } });
        }
      }
    }

    if (e.intent_id) {
      const [i] = await t<{ id: string; status: string; trigger: IntentTrigger; attempts: number; runs_done: number; max_runs: number | null }[]>`
        select id, status, trigger, attempts, runs_done, max_runs from intents where id = ${e.intent_id} for update`;
      if (i && ['active', 'triggered'].includes(i.status)) {
        const recurring = i.trigger.type === 'recurring';
        const next = () => (i.trigger.type === 'recurring' ? new Date(nextRunAfter(i.trigger, Date.now())) : null);
        if (e.status === 'confirmed') {
          const runs = i.runs_done + 1;
          const done = !recurring || (i.max_runs !== null && runs >= i.max_runs);
          await t`
            update intents set runs_done = ${runs}, attempts = 0, last_error = null, status = ${done ? 'completed' : 'active'},
              completed_at = ${done ? new Date() : null}, next_run_at = ${done ? null : next()}, updated_at = now()
            where id = ${i.id}`;
          notes.push({ userId: e.user_id, kind: done ? 'intent_completed' : 'intent_run_confirmed', payload: { intentId: i.id, run: runs } });
        } else {
          const attempts = i.attempts + (counts ? 1 : 0);
          if (attempts >= MAX_ATTEMPTS && recurring) {
            // Skip this run; the schedule continues.
            await t`update intents set attempts = 0, last_error = ${'run skipped: ' + reason}, status = 'active', next_run_at = ${next()}, updated_at = now()
                    where id = ${i.id}`;
            notes.push({ userId: e.user_id, kind: 'intent_run_skipped', payload: { intentId: i.id, reason } });
          } else if (attempts >= MAX_ATTEMPTS) {
            await t`update intents set attempts = ${attempts}, last_error = ${reason}, status = 'failed', updated_at = now() where id = ${i.id}`;
            notes.push({ userId: e.user_id, kind: 'intent_failed', payload: { intentId: i.id, reason } });
          } else {
            await t`update intents set attempts = ${attempts}, last_error = ${reason}, status = 'active', updated_at = now() where id = ${i.id}`;
          }
        }
      }
    }
    await t`update copy_executions set settled_at = now() where id = ${e.id}`;
  });
  for (const n of notes) {
    await sql`insert into notifications (user_id, kind, payload) values (${n.userId}, ${n.kind}, ${sql.json(n.payload as never)})`;
  }
}

/** Settle every finished exit/intent execution that hasn't been settled yet. */
export async function settleAll(sql: Sql) {
  const rows = await sql<{ id: string }[]>`
    select id from copy_executions
    where settled_at is null and source in ('exit', 'intent') and status in ('confirmed', 'failed', 'expired', 'skipped')
    order by created_at limit 200`;
  for (const r of rows) await settleExecution(sql, r.id);
}
