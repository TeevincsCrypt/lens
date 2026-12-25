import 'server-only';
import { PublicKey, TransactionMessage, VersionedMessage, VersionedTransaction, type TransactionInstruction } from '@solana/web3.js';
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import { EMPTY_POSITION, STABLE_MINTS, applyBuy, applySell, classifyTransaction, type CostPosition } from '@lens/core';
import type { Sql } from '@lens/db';
import { getBlockHeight, getParsedTransaction, getSignatureStatus, sendRawTransaction } from '../solana/rpc';
import { getPrices } from '../solana/jupiter';
import { solPriceAt } from '../indexer/prices';
import { COMPUTE_BUDGET, CopyError, lookupTables, type ExecutionPlan } from './build';
import { notify } from './signals';
import { settleAll, settleExecution } from '../automation/settle';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ixKey = (ix: TransactionInstruction) =>
  `${ix.programId.toBase58()}|${ix.keys.map((k) => `${k.pubkey.toBase58()}:${+k.isSigner}${+k.isWritable}`).join(',')}|${Buffer.from(ix.data).toString('base64')}`;

/**
 * The signed message must be the prepared plan. Byte-identical is accepted directly. Some
 * wallets re-price priority fees before signing, so a message that differs only in
 * compute-budget instructions (and blockhash) is also accepted: every swap and profit-share
 * instruction, and the fee payer, must still match exactly.
 */
export async function signedMatchesPlan(signed: VersionedMessage, planB64: string): Promise<boolean> {
  const planBytes = Buffer.from(planB64, 'base64');
  if (Buffer.from(signed.serialize()).equals(planBytes)) return true;
  const planned = VersionedMessage.deserialize(planBytes);
  const altKeys = [...new Set([...planned.addressTableLookups, ...signed.addressTableLookups].map((l) => l.accountKey.toBase58()))];
  const alts = await lookupTables(altKeys);
  const decode = (m: VersionedMessage) => TransactionMessage.decompile(m, { addressLookupTableAccounts: alts });
  let a: TransactionMessage;
  let b: TransactionMessage;
  try {
    a = decode(planned);
    b = decode(signed);
  } catch {
    return false;
  }
  if (!a.payerKey.equals(b.payerKey)) return false;
  const core = (m: TransactionMessage) => m.instructions.filter((ix) => !ix.programId.equals(COMPUTE_BUDGET)).map(ixKey);
  const x = core(a);
  const y = core(b);
  return x.length === y.length && x.every((k, i) => k === y[i]);
}

/**
 * Accept the follower's signed transaction, check it is exactly the prepared plan,
 * broadcast it, and wait briefly for confirmation.
 */
export async function submitSignedCopy(sql: Sql, executionId: string, followerWallet: string, signedB64: string) {
  const [ex] = await sql<{ id: string; status: string; plan: ExecutionPlan | null; follower_wallet: string }[]>`
    select e.id, e.status, e.plan, u.wallet_address as follower_wallet
    from copy_executions e join users u on u.id = e.user_id where e.id = ${executionId}`;
  if (!ex || ex.follower_wallet !== followerWallet) throw new CopyError('not_found', 'Trade not found.', 404);
  if (ex.status !== 'awaiting_signature' || !ex.plan) throw new CopyError('not_prepared', 'Prepare this trade again before signing.');

  let tx: VersionedTransaction;
  try {
    tx = VersionedTransaction.deserialize(Buffer.from(signedB64, 'base64'));
  } catch {
    throw new CopyError('invalid_transaction', 'Could not read the signed transaction.', 400);
  }
  const messageBytes = tx.message.serialize();
  if (!(await signedMatchesPlan(tx.message, ex.plan.messageB64))) {
    throw new CopyError('plan_mismatch', 'The signed transaction does not match the prepared trade.', 400);
  }
  const signer = new PublicKey(followerWallet);
  const idx = tx.message.staticAccountKeys.findIndex((k) => k.equals(signer));
  const sig = idx >= 0 ? tx.signatures[idx] : undefined;
  if (!sig || !nacl.sign.detached.verify(messageBytes, sig, signer.toBytes())) {
    throw new CopyError('bad_signature', 'The transaction is not signed by your wallet.', 400);
  }
  const signature = bs58.encode(tx.signatures[0]!);
  // A profit share is computed from the follow's position, PnL and high-water mark when the plan
  // was built. If another trade on the follow confirmed since (basis_version moved) or is in flight,
  // that basis is stale and the same profit could be charged twice: refuse, and have the user
  // prepare it again. Plans from before basis_version existed count as stale.
  const feeCharged = ex.plan.fee.charged;
  const basisVersion = String(ex.plan.basisVersion ?? -1);
  const claimed = await sql`
    update copy_executions e set status = 'submitted', signature = ${signature}, updated_at = now()
    where e.id = ${ex.id} and e.status = 'awaiting_signature'
      and (not ${feeCharged} or (
        exists (select 1 from follows f where f.id = e.follow_id and f.basis_version = ${basisVersion}::bigint)
        and not exists (select 1 from copy_executions o where o.follow_id = e.follow_id and o.id <> e.id and o.status = 'submitted')))
    returning id`;
  if (claimed.length === 0) {
    const [now] = await sql<{ status: string }[]>`select status from copy_executions where id = ${ex.id}`;
    if (now?.status !== 'awaiting_signature') throw new CopyError('not_awaiting', 'This trade was already submitted.');
    await sql`update copy_executions set plan = null, updated_at = now() where id = ${ex.id} and status = 'awaiting_signature'`;
    throw new CopyError('stale_plan', 'Another trade on this position went through after this one was prepared, so its profit share is out of date. Nothing was sent: prepare it again.');
  }
  try {
    await sendRawTransaction(signedB64);
  } catch (err) {
    await sql`update copy_executions set status = 'failed', error_code = 'send_failed', error_detail = ${String(err).slice(0, 500)}, updated_at = now() where id = ${ex.id}`;
    await settleExecution(sql, ex.id).catch(() => {});
    throw new CopyError('send_failed', 'The network rejected the transaction. Nothing was traded.');
  }
  for (let i = 0; i < 20; i++) {
    await sleep(1500);
    const st = await getSignatureStatus(signature).catch(() => null);
    if (st?.err) {
      await sql`update copy_executions set status = 'failed', error_code = 'onchain_error', error_detail = ${JSON.stringify(st.err)}, updated_at = now() where id = ${ex.id}`;
      await settleExecution(sql, ex.id).catch(() => {});
      return { status: 'failed' as const, signature };
    }
    if (st?.confirmationStatus === 'confirmed' || st?.confirmationStatus === 'finalized') {
      await finalizeExecution(sql, ex.id);
      return { status: 'confirmed' as const, signature };
    }
  }
  return { status: 'submitted' as const, signature };
}

/**
 * Book a confirmed copy: actual amounts from chain, follower position, realized PnL,
 * high-water mark and the fee ledger. Idempotent — runs once per execution.
 */
export async function finalizeExecution(sql: Sql, executionId: string): Promise<boolean> {
  const [ex] = await sql<
    {
      id: string; follow_id: string | null; status: string; signature: string | null; plan: ExecutionPlan | null; follower_wallet: string;
      follower_id: string; strategy_id: string | null; source: string; exit_rule_id: string | null;
    }[]
  >`
    select e.id, e.follow_id, e.status, e.signature, e.plan, u.wallet_address as follower_wallet, e.user_id as follower_id, f.strategy_id,
           e.source, e.exit_rule_id
    from copy_executions e join users u on u.id = e.user_id left join follows f on f.id = e.follow_id where e.id = ${executionId}`;
  if (!ex || ex.status !== 'submitted' || !ex.signature || !ex.plan) return false;
  const tx = await getParsedTransaction(ex.signature);
  if (!tx) return false;
  const plan = ex.plan;
  if (tx.meta?.err) {
    await sql`update copy_executions set status = 'failed', error_code = 'onchain_error', error_detail = ${JSON.stringify(tx.meta.err)}, updated_at = now() where id = ${ex.id}`;
    await settleExecution(sql, ex.id).catch(() => {});
    return true;
  }
  const c = classifyTransaction(tx, ex.follower_wallet);
  const delta = (m: string) => c.deltas.find((d) => d.mint === m)?.amount ?? 0n;
  const feeRaw = plan.fee.charged ? BigInt(plan.fee.creatorRaw) + BigInt(plan.fee.platformRaw) : 0n;
  const actualIn = -delta(plan.inputMint);
  // Profit-share transfers leave from the swap output; add them back for the gross fill.
  const actualOut = delta(plan.outputMint) + (plan.fee.charged ? feeRaw : 0n);
  if (actualIn <= 0n || actualOut <= 0n) {
    await sql`update copy_executions set status = 'failed', error_code = 'unexpected_balances', updated_at = now() where id = ${ex.id}`;
    await settleExecution(sql, ex.id).catch(() => {});
    return true;
  }
  const tsMs = (tx.blockTime ?? Math.floor(Date.now() / 1000)) * 1000;
  const quoteMint = plan.side === 'buy' ? plan.inputMint : plan.outputMint;
  const quoteRaw = plan.side === 'buy' ? actualIn : actualOut;
  const quoteDec = plan.side === 'buy' ? plan.inDecimals : plan.outDecimals;
  let quotePrice: number | null = STABLE_MINTS.has(quoteMint) ? 1 : quoteMint === 'SOL' ? await solPriceAt(sql, tsMs) : null;
  if (quotePrice === null) quotePrice = (await getPrices([quoteMint]).catch(() => new Map<string, number>())).get(quoteMint) ?? null;
  const usdValue = quotePrice === null ? null : (Number(quoteRaw) / 10 ** quoteDec) * quotePrice;
  const token = plan.side === 'buy' ? plan.outputMint : plan.inputMint;
  const feeUsd = plan.fee.charged ? plan.fee.creatorFeeUsd + plan.fee.platformFeeUsd : 0;

  await sql.begin(async (t) => {
    const locked = await t`select id from copy_executions where id = ${ex.id} and status = 'submitted' for update`;
    if (locked.length === 0) return;
    const day = new Date(tsMs).toISOString().slice(0, 10);
    let next: CostPosition;
    let pnl = 0;
    let pnlKnown = usdValue !== null;
    if (ex.follow_id) {
      // Mirrored position: books to the follow (profit share, high-water mark, follow daily PnL).
      const [row] = await t<{ quantity: string; cost_basis_usd: string; realized_pnl_usd: string }[]>`
        select quantity, cost_basis_usd, realized_pnl_usd from follower_positions where follow_id = ${ex.follow_id} and mint = ${token} for update`;
      const pos: CostPosition = row
        ? { quantity: BigInt(row.quantity), costBasisUsd: Number(row.cost_basis_usd), realizedPnlUsd: Number(row.realized_pnl_usd) }
        : EMPTY_POSITION;
      if (plan.side === 'buy') {
        next = applyBuy(pos, actualOut, usdValue ?? 0);
      } else {
        const s = applySell(pos, actualIn, usdValue ?? 0);
        next = s.position;
        pnl = usdValue === null ? 0 : s.pnlUsd;
      }
      await t`
        insert into follower_positions (follow_id, mint, quantity, cost_basis_usd, realized_pnl_usd, opened_at, updated_at)
        values (${ex.follow_id}, ${token}, ${next.quantity.toString()}, ${next.costBasisUsd}, ${next.realizedPnlUsd}, ${new Date(tsMs)}, now())
        on conflict (follow_id, mint) do update set quantity = excluded.quantity, cost_basis_usd = excluded.cost_basis_usd,
          realized_pnl_usd = excluded.realized_pnl_usd, updated_at = now()`;
      await t`
        update follows set realized_pnl_usd = realized_pnl_usd + ${pnl},
          high_water_mark_usd = greatest(high_water_mark_usd, ${plan.fee.charged ? plan.hwmAfterUsd : 0}),
          fees_paid_usd = fees_paid_usd + ${feeUsd}, basis_version = basis_version + 1
        where id = ${ex.follow_id}`;
      await t`
        insert into follow_daily_pnl (follow_id, day, realized_pnl_usd, volume_usd)
        values (${ex.follow_id}, ${day}::date, ${pnl}, ${usdValue ?? 0})
        on conflict (follow_id, day) do update set realized_pnl_usd = follow_daily_pnl.realized_pnl_usd + excluded.realized_pnl_usd,
          volume_usd = follow_daily_pnl.volume_usd + excluded.volume_usd`;
    } else {
      // Own position (Intent, manual, imported). Tokens that LENS has no cost for are sold without a PnL figure.
      const [row] = await t<{ quantity: string; cost_basis_usd: string; realized_pnl_usd: string }[]>`
        select quantity, cost_basis_usd, realized_pnl_usd from own_positions where user_id = ${ex.follower_id} and mint = ${token} for update`;
      const pos: CostPosition = row
        ? { quantity: BigInt(row.quantity), costBasisUsd: Number(row.cost_basis_usd), realizedPnlUsd: Number(row.realized_pnl_usd) }
        : EMPTY_POSITION;
      if (plan.side === 'buy') {
        next = applyBuy(pos, actualOut, usdValue ?? 0);
      } else {
        const tracked = pos.quantity < actualIn ? pos.quantity : actualIn;
        if (tracked > 0n) {
          const proceeds = (usdValue ?? 0) * (Number(tracked) / Number(actualIn));
          const s = applySell(pos, tracked, proceeds);
          next = s.position;
          pnl = usdValue === null ? 0 : s.pnlUsd;
        } else {
          next = pos;
          pnlKnown = false;
        }
      }
      if (row || plan.side === 'buy') {
        await t`
          insert into own_positions (user_id, mint, quantity, cost_basis_usd, realized_pnl_usd, opened_at, updated_at)
          values (${ex.follower_id}, ${token}, ${next.quantity.toString()}, ${next.costBasisUsd}, ${next.realizedPnlUsd}, ${new Date(tsMs)}, now())
          on conflict (user_id, mint) do update set quantity = excluded.quantity, cost_basis_usd = excluded.cost_basis_usd,
            realized_pnl_usd = excluded.realized_pnl_usd,
            opened_at = case when own_positions.quantity = 0 then excluded.opened_at else own_positions.opened_at end, updated_at = now()`;
      }
    }
    await t`
      insert into user_daily_pnl (user_id, day, realized_pnl_usd, volume_usd)
      values (${ex.follower_id}, ${day}::date, ${pnl}, ${usdValue ?? 0})
      on conflict (user_id, day) do update set realized_pnl_usd = user_daily_pnl.realized_pnl_usd + excluded.realized_pnl_usd,
        volume_usd = user_daily_pnl.volume_usd + excluded.volume_usd`;
    if (plan.side === 'sell' && next.quantity === 0n) {
      // Position closed: other exit rules on it have nothing left to manage.
      await t`
        update exit_rules set status = 'cancelled', last_error = 'position_closed', updated_at = now()
        where user_id = ${ex.follower_id} and follow_id is not distinct from ${ex.follow_id} and mint = ${token}
          and status in ('active', 'disabled') and id is distinct from ${ex.exit_rule_id}`;
    }
    if (plan.fee.charged && plan.fee.mint) {
      for (const [role, recipient, raw, usd] of [
        ['creator', plan.fee.creatorWallet, plan.fee.creatorRaw, plan.fee.creatorFeeUsd],
        ['platform', plan.fee.platformWallet, plan.fee.platformRaw, plan.fee.platformFeeUsd],
      ] as const) {
        await t`
          insert into fee_ledger (execution_id, follow_id, strategy_id, kind, role, recipient, mint, amount, usd_value, profit_base_usd, signature)
          values (${ex.id}, ${ex.follow_id}, ${ex.strategy_id}, 'performance', ${role}, ${recipient}, ${plan.fee.mint}, ${raw}, ${usd},
                  ${plan.fee.profitBaseUsd}, ${ex.signature})
          on conflict do nothing`;
      }
    }
    await t`
      update copy_executions set status = 'confirmed', actual_in_amount = ${actualIn.toString()}, actual_out_amount = ${actualOut.toString()},
        usd_value = ${usdValue}, realized_pnl_usd = ${plan.side === 'sell' && pnlKnown ? pnl : null}, network_fee_lamports = ${tx.meta?.fee ?? 0},
        realized_slippage_bps = ${Math.round((1 - Number(actualOut) / Number(plan.quotedOut)) * 10_000)},
        confirmed_at = now(), updated_at = now()
      where id = ${ex.id}`;
    await t`insert into audit_log (actor_id, actor_kind, action, entity, entity_id, detail)
            values (${ex.follower_id}, 'user', ${ex.source + '.confirmed'}, 'copy_execution', ${ex.id}, ${t.json({ signature: ex.signature, feeUsd } as never)})`;
  });
  await settleExecution(sql, ex.id);
  await notify(sql, ex.follower_id, 'execution_confirmed', { executionId: ex.id, signature: ex.signature, source: ex.source });
  return true;
}

/** Housekeeping: finalize submitted copies, expire unsigned ones and dead blockhashes. */
export async function reconcileExecutions(sql: Sql) {
  await sql`update copy_executions set status = 'expired', updated_at = now()
            where status = 'awaiting_signature' and expires_at < now()`;
  await settleAll(sql);
  const pending = await sql<{ id: string; signature: string; plan: ExecutionPlan | null }[]>`
    select id, signature, plan from copy_executions where status = 'submitted' and updated_at < now() - interval '15 seconds' limit 50`;
  if (pending.length === 0) return;
  const height = await getBlockHeight().catch(() => null);
  for (const p of pending) {
    const st = await getSignatureStatus(p.signature).catch(() => null);
    if (st?.err) {
      await sql`update copy_executions set status = 'failed', error_code = 'onchain_error', error_detail = ${JSON.stringify(st.err)}, updated_at = now() where id = ${p.id}`;
    } else if (st?.confirmationStatus === 'confirmed' || st?.confirmationStatus === 'finalized') {
      await finalizeExecution(sql, p.id);
    } else if (!st && height !== null && p.plan && height > p.plan.lastValidBlockHeight) {
      await sql`update copy_executions set status = 'expired', error_code = 'blockhash_expired', updated_at = now() where id = ${p.id}`;
    }
  }
  await settleAll(sql);
}
