import { json } from '@/server/auth/request';
import { requireUser } from '@/server/api';
import { afterNewSwaps, syncWallet } from '@/server/indexer/run';
import { reconcileExecutions } from '@/server/copy/submit';
import { runMonitor } from '@/server/automation/monitor';

export const maxDuration = 30;

/**
 * Polled by an open dashboard. Besides listing pending copies, it checks the followed
 * strategies' wallets for new swaps (at most every 10 s per wallet), so copies surface
 * even where no webhook is configured.
 */
export async function GET() {
  const ctx = await requireUser();
  if (ctx instanceof Response) return ctx;
  const { sql, userId } = ctx;
  const stale = await sql<{ wallet_address: string }[]>`
    select distinct s.wallet_address from follows f join strategies s on s.id = f.strategy_id
    join wallet_index_state w on w.wallet_address = s.wallet_address
    where f.follower_id = ${userId} and f.status = 'active' and w.backfill_complete
      and w.updated_at < now() - interval '10 seconds'
    limit 5`;
  for (const w of stale) {
    try {
      await afterNewSwaps(sql, await syncWallet(sql, w.wallet_address));
    } catch (e) {
      console.error('sync failed', w.wallet_address, e);
    }
  }
  await reconcileExecutions(sql).catch(() => {});
  // Exit rules and intents for this user, at most every 10 s, while the dashboard is open.
  const [due] = await sql`select 1 from trading_controls where user_id = ${userId}
                            and (last_monitor_at is null or last_monitor_at < now() - interval '10 seconds')`;
  const [known] = await sql`select 1 from trading_controls where user_id = ${userId}`;
  if (due || !known) await runMonitor(sql, { userId }).catch((e) => console.error('monitor failed', e));
  const pending = await sql<{ id: string }[]>`
    select e.id from copy_executions e
    where e.user_id = ${userId} and e.status in ('awaiting_signature', 'submitted') and (e.expires_at is null or e.expires_at > now())`;
  return json({ pending: pending.map((p) => p.id) });
}
