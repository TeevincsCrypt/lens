import 'server-only';
import type { Sql } from '@lens/db';
import { BACKFILL_MAX_DAYS, BACKFILL_MAX_TXS } from '@/lib/config';
import { getParsedTransaction, getSignaturesForAddress, type SignatureInfo } from '../solana/rpc';
import { processParsedTx, type NewSwap } from './process';
import { refreshTokens } from './tokens';
import { recomputeStrategy } from './analytics';
import { onNewSwap } from '../copy/signals';

const DAY = 86_400_000;

/** Take a 90-second lease on a wallet so two runs never index it at once. */
async function lease(sql: Sql, wallet: string): Promise<boolean> {
  await sql`insert into wallet_index_state (wallet_address) values (${wallet}) on conflict do nothing`;
  const rows = await sql`
    update wallet_index_state set locked_until = now() + interval '90 seconds'
    where wallet_address = ${wallet} and (locked_until is null or locked_until < now())
    returning wallet_address`;
  return rows.length === 1;
}
async function release(sql: Sql, wallet: string) {
  await sql`update wallet_index_state set locked_until = null, updated_at = now() where wallet_address = ${wallet}`;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]!);
      }
    }),
  );
  return out;
}

async function processSignatures(sql: Sql, wallet: string, sigs: SignatureInfo[]) {
  const results = await mapLimit(sigs, 4, async (s) => {
    const tx = await getParsedTransaction(s.signature);
    return tx ? processParsedTx(sql, wallet, tx) : null;
  });
  return results.filter((r): r is NonNullable<typeof r> => r !== null);
}

export interface BackfillProgress {
  processed: number;
  complete: boolean;
  newSwaps: number;
}

/**
 * Index one chunk of a wallet's history, newest to oldest, within `budgetMs`.
 * Resumable: the cursor (oldest processed signature) is saved after every page.
 */
export async function backfillChunk(sql: Sql, wallet: string, budgetMs = 40_000): Promise<BackfillProgress> {
  const started = Date.now();
  const [st0] = await sql<{ backfill_complete: boolean; processed_count: number }[]>`
    select backfill_complete, processed_count from wallet_index_state where wallet_address = ${wallet}`;
  if (st0?.backfill_complete) return { processed: st0.processed_count, complete: true, newSwaps: 0 };
  if (!(await lease(sql, wallet))) return { processed: st0?.processed_count ?? 0, complete: false, newSwaps: 0 };
  let newSwaps = 0;
  try {
    const cutoff = Date.now() - BACKFILL_MAX_DAYS * DAY;
    for (;;) {
      const [st] = await sql<{ oldest_signature: string | null; newest_signature: string | null; processed_count: number }[]>`
        select oldest_signature, newest_signature, processed_count from wallet_index_state where wallet_address = ${wallet}`;
      const page = await getSignaturesForAddress(wallet, { before: st?.oldest_signature ?? undefined, limit: 100 });
      if (!st?.newest_signature && page[0]) {
        await sql`update wallet_index_state set newest_signature = ${page[0].signature}, newest_slot = ${page[0].slot} where wallet_address = ${wallet}`;
      }
      const inWindow = page.filter((s) => s.blockTime === null || s.blockTime * 1000 >= cutoff);
      const take = inWindow.slice(0, Math.max(0, BACKFILL_MAX_TXS - (st?.processed_count ?? 0)));
      const results = await processSignatures(sql, wallet, take);
      newSwaps += results.filter((r) => r.swap).length;
      const processed = (st?.processed_count ?? 0) + take.length;
      const done = page.length < 100 || inWindow.length < page.length || processed >= BACKFILL_MAX_TXS;
      await sql`
        update wallet_index_state set processed_count = ${processed}, backfill_complete = ${done},
          oldest_signature = coalesce(${take[take.length - 1]?.signature ?? null}, oldest_signature),
          error_count = 0, last_error = null, locked_until = now() + interval '90 seconds'
        where wallet_address = ${wallet}`;
      if (done || Date.now() - started > budgetMs) return { processed, complete: done, newSwaps };
    }
  } catch (err) {
    await sql`update wallet_index_state set error_count = error_count + 1, last_error = ${String(err).slice(0, 500)} where wallet_address = ${wallet}`;
    throw err;
  } finally {
    await release(sql, wallet);
  }
}

/** Pick up transactions newer than the saved cursor; fresh swaps become copy signals. */
export async function syncWallet(sql: Sql, wallet: string): Promise<NewSwap[]> {
  const [st] = await sql<{ newest_signature: string | null }[]>`select newest_signature from wallet_index_state where wallet_address = ${wallet}`;
  if (!st?.newest_signature) return [];
  if (!(await lease(sql, wallet))) return [];
  try {
    const page = await getSignaturesForAddress(wallet, { until: st.newest_signature, limit: 100 });
    if (page.length === 0) return [];
    const results = await processSignatures(sql, wallet, [...page].reverse());
    await sql`update wallet_index_state set newest_signature = ${page[0]!.signature}, newest_slot = ${page[0]!.slot},
              last_live_event_at = now() where wallet_address = ${wallet}`;
    return results.flatMap((r) => (r.swap ? [r.swap] : []));
  } finally {
    await release(sql, wallet);
  }
}

/** Process one signature pushed by a webhook for every monitored wallet it involves. */
export async function ingestSignature(sql: Sql, signature: string, wallets: string[]): Promise<NewSwap[]> {
  if (wallets.length === 0) return [];
  const tx = await getParsedTransaction(signature);
  if (!tx) return [];
  const involved = new Set(tx.transaction.message.accountKeys.map((k) => k.pubkey));
  const out: NewSwap[] = [];
  for (const w of wallets) {
    if (!involved.has(w)) continue;
    const r = await processParsedTx(sql, w, tx);
    if (r.swap) out.push(r.swap);
  }
  return out;
}

/** After new swaps land: refresh token metadata, recompute analytics, emit copy signals. */
export async function afterNewSwaps(sql: Sql, swaps: NewSwap[]) {
  if (swaps.length === 0) return;
  await refreshTokens(sql, swaps.flatMap((s) => [s.inputMint, s.outputMint]));
  const wallets = [...new Set(swaps.map((s) => s.wallet))];
  for (const w of wallets) {
    const strategies = await sql<{ id: string }[]>`select id from strategies where wallet_address = ${w} and status = 'active'`;
    for (const s of strategies) {
      for (const swap of swaps.filter((x) => x.wallet === w)) await onNewSwap(sql, s.id, swap);
      await recomputeStrategy(sql, s.id).catch((e) => console.error('recompute failed', s.id, e));
    }
  }
}

/** Full maintenance pass for one strategy (used by cron and the creator's indexing page). */
export async function indexStrategy(sql: Sql, strategyId: string, budgetMs = 40_000) {
  const [s] = await sql<{ wallet_address: string }[]>`select wallet_address from strategies where id = ${strategyId}`;
  if (!s) return null;
  const progress = await backfillChunk(sql, s.wallet_address, budgetMs);
  if (progress.newSwaps > 0 || progress.complete) {
    const [agg] = await sql<{ mints: string[] | null }[]>`
      select array_agg(distinct m) as mints from (
        select input_mint as m from swaps where wallet_address = ${s.wallet_address}
        union select output_mint from swaps where wallet_address = ${s.wallet_address}) x`;
    await refreshTokens(sql, agg?.mints ?? []);
    await recomputeStrategy(sql, strategyId);
  }
  return progress;
}
