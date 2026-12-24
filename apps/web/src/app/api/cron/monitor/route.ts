import { json } from '@/server/auth/request';
import { db, secretMatches } from '@/server/api';
import { runMonitor } from '@/server/automation/monitor';
import { reconcileExecutions } from '@/server/copy/submit';

export const maxDuration = 60;

/**
 * Exit/Intent monitor for every user. Call it every minute from an external scheduler
 * (Supabase pg_cron + pg_net, see README) with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(req: Request) {
  if (!secretMatches(req.headers.get('authorization'), process.env.CRON_SECRET ? `Bearer ${process.env.CRON_SECRET}` : undefined)) {
    return json({ error: 'unauthorized' }, 401);
  }
  const sql = await db();
  if (!sql) return json({ ok: true, skipped: 'no_database' });
  await reconcileExecutions(sql).catch((e) => console.error('reconcile failed', e));
  const report = await runMonitor(sql);
  return json({ ok: true, report });
}
