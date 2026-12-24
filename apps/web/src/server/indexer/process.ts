import 'server-only';
import { NATIVE_SOL, STABLE_MINTS, WSOL_MINT, classifyTransaction, type ParsedTxLike } from '@lens/core';
import type { Sql } from '@lens/db';
import { ensureTokens } from './tokens';
import { solPriceAt } from './prices';

export interface NewSwap {
  id: string;
  signature: string;
  wallet: string;
  side: 'buy' | 'sell' | 'swap';
  inputMint: string;
  inputAmount: bigint;
  inputDecimals: number;
  outputMint: string;
  outputAmount: bigint;
  outputDecimals: number;
  usdValue: number | null;
  blockTime: Date;
  /** Wallet's raw balance of the input asset immediately before the swap. */
  inputBalanceBefore: bigint;
}

export interface ProcessResult {
  signature: string;
  isNew: boolean;
  classification: string;
  swap: NewSwap | null;
}

/** USD value of a swap from its quote leg: stablecoins at $1, SOL at the Pyth price of that minute. */
export async function priceSwap(
  sql: Sql,
  leg: { inMint: string; inAmount: bigint; inDec: number; outMint: string; outAmount: bigint; outDec: number },
  tsMs: number,
): Promise<{ usd: number | null; source: string | null }> {
  const ui = (a: bigint, d: number) => Number(a) / 10 ** d;
  if (STABLE_MINTS.has(leg.inMint)) return { usd: ui(leg.inAmount, leg.inDec), source: 'stable_leg' };
  if (STABLE_MINTS.has(leg.outMint)) return { usd: ui(leg.outAmount, leg.outDec), source: 'stable_leg' };
  const solLeg = leg.inMint === NATIVE_SOL ? ui(leg.inAmount, 9) : leg.outMint === NATIVE_SOL ? ui(leg.outAmount, 9) : null;
  if (solLeg === null) return { usd: null, source: null };
  const p = await solPriceAt(sql, tsMs);
  return p === null ? { usd: null, source: null } : { usd: solLeg * p, source: 'sol_leg_pyth' };
}

function balanceBefore(tx: ParsedTxLike, wallet: string, mint: string): bigint {
  const meta = tx.meta;
  if (!meta) return 0n;
  if (mint === NATIVE_SOL) {
    const idx = tx.transaction.message.accountKeys.findIndex((k) => k.pubkey === wallet);
    let sol = idx >= 0 ? BigInt(meta.preBalances[idx] ?? 0) : 0n;
    for (const b of meta.preTokenBalances ?? []) {
      if (b.owner === wallet && b.mint === WSOL_MINT) sol += BigInt(b.uiTokenAmount.amount);
    }
    return sol;
  }
  let total = 0n;
  for (const b of meta.preTokenBalances ?? []) {
    if (b.owner === wallet && b.mint === mint) total += BigInt(b.uiTokenAmount.amount);
  }
  return total;
}

/**
 * Classify one transaction for `wallet` and persist it idempotently. Re-processing the
 * same signature is a no-op (isNew = false), so at-least-once delivery is safe.
 */
export async function processParsedTx(sql: Sql, wallet: string, tx: ParsedTxLike): Promise<ProcessResult> {
  const c = classifyTransaction(tx, wallet);
  const blockTime = new Date((tx.blockTime ?? Math.floor(Date.now() / 1000)) * 1000);
  await ensureTokens(sql, c.deltas.map((d) => ({ mint: d.mint, decimals: d.decimals })));
  const deltas = c.deltas.map((d) => ({ mint: d.mint, amount: d.amount.toString(), decimals: d.decimals }));
  const inserted = await sql<{ signature: string }[]>`
    insert into indexed_transactions (signature, wallet_address, slot, block_time, classification, classifier_ver, reason, fee_lamports, deltas)
    values (${c.signature}, ${wallet}, ${c.slot}, ${blockTime}, ${c.result.kind}::tx_classification, ${c.classifierVersion},
            ${c.result.kind === 'swap' ? null : c.result.reason}, ${c.result.feeLamports.toString()}, ${sql.json(deltas)})
    on conflict (signature, wallet_address) do nothing
    returning signature`;
  const isNew = inserted.length === 1;
  if (c.result.kind !== 'swap') return { signature: c.signature, isNew, classification: c.result.kind, swap: null };

  const r = c.result;
  const priced = await priceSwap(
    sql,
    { inMint: r.input.mint, inAmount: r.input.amount, inDec: r.input.decimals, outMint: r.output.mint, outAmount: r.output.amount, outDec: r.output.decimals },
    blockTime.getTime(),
  );
  const rows = await sql<{ id: string }[]>`
    insert into swaps (signature, wallet_address, slot, block_time, venue, input_mint, input_amount, output_mint, output_amount, side, usd_value, price_source)
    values (${c.signature}, ${wallet}, ${c.slot}, ${blockTime}, ${r.venue}, ${r.input.mint}, ${r.input.amount.toString()},
            ${r.output.mint}, ${r.output.amount.toString()}, ${r.side}::trade_side, ${priced.usd}, ${priced.source})
    on conflict (signature, wallet_address) do nothing
    returning id`;
  if (rows.length === 0) return { signature: c.signature, isNew: false, classification: 'swap', swap: null };
  return {
    signature: c.signature,
    isNew: true,
    classification: 'swap',
    swap: {
      id: rows[0]!.id,
      signature: c.signature,
      wallet,
      side: r.side,
      inputMint: r.input.mint,
      inputAmount: r.input.amount,
      inputDecimals: r.input.decimals,
      outputMint: r.output.mint,
      outputAmount: r.output.amount,
      outputDecimals: r.output.decimals,
      usdValue: priced.usd,
      blockTime,
      inputBalanceBefore: balanceBefore(tx, wallet, r.input.mint),
    },
  };
}
