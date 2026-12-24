import { json } from '@/server/auth/request';
import { db, secretMatches } from '@/server/api';
import { afterNewSwaps, ingestSignature } from '@/server/indexer/run';
import type { NewSwap } from '@/server/indexer/process';

export const maxDuration = 60;

interface RawItem {
  transaction?: { signatures?: string[]; message?: { accountKeys?: Array<string | { pubkey: string }> } };
}

/**
 * Helius raw-transaction webhook. The payload is only used as a hint: each signature is
 * re-fetched from our own RPC before anything is recorded, so a forged body can't inject trades.
 */
export async function POST(req: Request) {
  if (!secretMatches(req.headers.get('authorization'), process.env.HELIUS_WEBHOOK_SECRET)) return json({ error: 'unauthorized' }, 401);
  const sql = await db();
  if (!sql) return json({ ok: true, skipped: 'no_database' });
  const body = (await req.json().catch(() => null)) as RawItem[] | null;
  if (!Array.isArray(body)) return json({ error: 'invalid_request' }, 400);
  const items = body.slice(0, 100).flatMap((it) => {
    const sig = it.transaction?.signatures?.[0];
    const keys = (it.transaction?.message?.accountKeys ?? []).map((k) => (typeof k === 'string' ? k : k.pubkey));
    return sig ? [{ sig, keys }] : [];
  });
  const allKeys = [...new Set(items.flatMap((i) => i.keys))];
  const monitored = new Set(
    allKeys.length
      ? (await sql<{ wallet_address: string }[]>`select wallet_address from strategies where status = 'active' and wallet_address = any(${allKeys})`).map((r) => r.wallet_address)
      : [],
  );
  const swaps: NewSwap[] = [];
  for (const it of items) {
    const wallets = it.keys.filter((k) => monitored.has(k));
    if (wallets.length) swaps.push(...(await ingestSignature(sql, it.sig, wallets)));
  }
  await afterNewSwaps(sql, swaps);
  return json({ ok: true, swaps: swaps.length });
}
