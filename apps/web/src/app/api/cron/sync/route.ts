import { json } from '@/server/auth/request';
import { db, secretMatches } from '@/server/api';
import { afterNewSwaps, indexStrategy, syncWallet } from '@/server/indexer/run';
import { reconcileExecutions } from '@/server/copy/submit';
import { runMonitor } from '@/server/automation/monitor';

export const maxDuration = 60;

/** Scheduled maintenance: advance backfills, pick up missed swaps, reconcile copies. */
export async function GET(req: Request) {
  if (!secretMatches(req.headers.get('authorization'), process.env.CRON_SECRET ? `Bearer ${process.env.CRON_SECRET}` : undefined)) {
    return json({ error: 'unauthorized' }, 401);
  }
  const sql = await db();
  if (!sql) return json({ ok: true, skipped: 'no_database' });
  const started = Date.now();
  const report: Array<{ id: string; action: string; detail?: unknown }> = [];
  await reconcileExecutions(sql).catch((e) => report.push({ id: '-', action: 'reconcile_failed', detail: String(e) }));
  const strategies = await sql<{ id: string; wallet_address: string; backfill_complete: boolean | null }[]>`
    select s.id, s.wallet_address, w.backfill_complete from strategies s
    left join wallet_index_state w on w.wallet_address = s.wallet_address
    where s.status = 'active' order by w.updated_at asc nulls first`;
  for (const s of strategies) {
    if (Date.now() - started > 45_000) break;
    try {
      if (!s.backfill_complete) {
        report.push({ id: s.id, action: 'backfill', detail: await indexStrategy(sql, s.id, 20_000) });
      } else {
        const swaps = await syncWallet(sql, s.wallet_address);
        await afterNewSwaps(sql, swaps);
        report.push({ id: s.id, action: 'sync', detail: swaps.length });
      }
    } catch (e) {
      report.push({ id: s.id, action: 'error', detail: String(e).slice(0, 200) });
    }
  }
  await runMonitor(sql).catch((e) => report.push({ id: '-', action: 'monitor_failed', detail: String(e) }));
  return json({ ok: true, report });
}
