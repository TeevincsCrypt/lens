import 'server-only';
import { cache } from 'react';
import type { Sql } from '@lens/db';
import { hasDatabase } from '@/lib/config';
import { currentSession } from '../auth/request';

export type DashboardUser = { kind: 'unconfigured' } | { kind: 'signed_out' } | { kind: 'ok'; sql: Sql; userId: string; wallet: string };

/** The signed-in user for dashboard pages, resolved once per request (layout and page share it). */
export const dashboardUser = cache(async (): Promise<DashboardUser> => {
  if (!hasDatabase()) return { kind: 'unconfigured' };
  const session = await currentSession();
  if (!session) return { kind: 'signed_out' };
  const { getSql, upsertUserByWallet } = await import('@lens/db');
  const sql = getSql();
  const userId = session.userId ?? (await upsertUserByWallet(sql, session.wallet)).id;
  return { kind: 'ok', sql, userId, wallet: session.wallet };
});
