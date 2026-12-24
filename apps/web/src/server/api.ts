import 'server-only';
import type { Sql } from '@lens/db';
import { hasDatabase } from '@/lib/config';
import { currentSession, json } from './auth/request';
import { CopyError } from './copy/build';

export const notConfigured = () =>
  json({ error: 'not_configured', message: 'This deployment has no database configured yet.' }, 503);

export async function db(): Promise<Sql | null> {
  if (!hasDatabase()) return null;
  const { getSql } = await import('@lens/db');
  return getSql();
}

/** Signed-in user (wallet proven by SIWS) with a users row. */
export async function requireUser(): Promise<{ sql: Sql; userId: string; wallet: string } | Response> {
  const sql = await db();
  if (!sql) return notConfigured();
  const session = await currentSession();
  if (!session) return json({ error: 'sign_in_required' }, 401);
  let userId = session.userId;
  if (!userId) {
    const { upsertUserByWallet } = await import('@lens/db');
    userId = (await upsertUserByWallet(sql, session.wallet)).id;
  }
  return { sql, userId, wallet: session.wallet };
}

export function errorResponse(err: unknown): Response {
  if (err instanceof CopyError) return json({ error: err.code, message: err.message }, err.status);
  console.error(err);
  return json({ error: 'internal_error', message: 'Something went wrong. Nothing was signed or sent.' }, 500);
}

/** Constant-time comparison of a shared secret. */
export function secretMatches(given: string | null, expected: string | undefined): boolean {
  if (!given || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}
