import postgres from 'postgres';

export type Sql = postgres.Sql<Record<string, never>>;

let shared: Sql | null = null;

/**
 * Lazily-created shared client. Use the *pooled* connection string on serverless
 * (Supabase/Neon pooler) — `prepare: false` keeps it compatible with PgBouncer
 * transaction mode.
 */
export function getSql(url = process.env.DATABASE_URL): Sql {
  if (!url) throw new Error('DATABASE_URL is not set');
  if (!shared) {
    shared = postgres(url, {
      max: Number(process.env.DATABASE_POOL_MAX ?? 5),
      prepare: false,
      idle_timeout: 20,
      // NUMERIC → string (never lossy floats); BIGINT → bigint.
      types: { bigint: postgres.BigInt },
    }) as unknown as Sql;
  }
  return shared;
}

export async function closeSql(): Promise<void> {
  if (shared) {
    await shared.end({ timeout: 5 });
    shared = null;
  }
}
