import 'server-only';
import {
  AddressLookupTableAccount,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { QUOTE_MINTS, STABLE_MINTS, applySell, computeProfitShare, effectiveSlippageBps, usdToRaw, type ExecutionSource } from '@lens/core';
import type { Sql } from '@lens/db';
import { treasuryWallet } from '@/lib/config';
import { getPrices, getQuote, getSwapInstructions, type JupInstruction } from '../solana/jupiter';
import { accountExists, getAccountData, getLatestBlockhash, rpc } from '../solana/rpc';
import { associatedTokenAddress, feeTransferIxs } from '../solana/ix';
import { assetBalance } from './wallet';
import { checkAccountRisk, recordRiskEvent, riskSnapshot } from '../risk/service';

export class CopyError extends Error {
  constructor(readonly code: string, message: string, readonly status = 409) {
    super(message);
  }
}

const SOL_RESERVE_LAMPORTS = 15_000_000n;
export const COMPUTE_BUDGET = new PublicKey('ComputeBudget111111111111111111111111111111');
const ui = (raw: bigint, d: number) => Number(raw) / 10 ** d;

export interface FeePlan {
  charged: boolean;
  mint: string | null;
  decimals: number | null;
  profitBaseUsd: number;
  creatorFeeUsd: number;
  platformFeeUsd: number;
  creatorRaw: string;
  platformRaw: string;
  creatorWallet: string;
  platformWallet: string;
  creatorBps: number;
  platformBps: number;
}

export interface ExecutionPlan {
  source: ExecutionSource;
  side: 'buy' | 'sell';
  slippageBps: number;
  inputMint: string;
  outputMint: string;
  inAmount: string;
  quotedOut: string;
  minOut: string;
  inDecimals: number;
  outDecimals: number;
  priceImpactBps: number;
  route: string[];
  estimate: { minProceedsUsd: number | null; costReleasedUsd: number | null; tradePnlUsd: number | null };
  realizedBeforeUsd: number;
  hwmBeforeUsd: number;
  hwmAfterUsd: number;
  fee: FeePlan;
  messageB64: string;
  lastValidBlockHeight: number;
  builtAt: number;
  /** follows.basis_version read before the position, PnL and high-water mark (mirrored only). */
  basisVersion: number | null;
}

const toIx = (j: JupInstruction) =>
  new TransactionInstruction({
    programId: new PublicKey(j.programId),
    keys: j.accounts.map((a) => ({ pubkey: new PublicKey(a.pubkey), isSigner: a.isSigner, isWritable: a.isWritable })),
    data: Buffer.from(j.data, 'base64'),
  });

export async function lookupTables(addresses: string[]): Promise<AddressLookupTableAccount[]> {
  const out: AddressLookupTableAccount[] = [];
  for (const a of addresses) {
    const data = await getAccountData(a);
    if (data) out.push(new AddressLookupTableAccount({ key: new PublicKey(a), state: AddressLookupTableAccount.deserialize(data) }));
  }
  return out;
}

/**
 * Prepare the unsigned transaction for one awaiting execution — a Mirror copy, a triggered
 * Exit rule, a triggered Intent or a manual close. The user signs it in their wallet;
 * nothing here can move funds on its own. LENS Risk is enforced before and after quoting.
 */
export async function buildCopyTransaction(sql: Sql, executionId: string, followerWallet: string) {
  const [ex] = await sql<
    {
      id: string; user_id: string; source: ExecutionSource; follow_id: string | null; status: string; side: 'buy' | 'sell';
      input_mint: string; output_mint: string; planned_usd: string | null; planned_in_amount: string | null; expires_at: Date | null;
      follower_wallet: string; realized_pnl_usd: string | null; high_water_mark_usd: string | null;
      creator_fee_bps: number | null; platform_fee_bps: number | null; creator_payout_wallet: string | null; strategy_wallet: string | null;
      follow_slippage: number | null; exit_slippage: number | null; intent_slippage: number | null;
    }[]
  >`
    select e.id, e.user_id, e.source, e.follow_id, e.status, e.side, e.input_mint, e.output_mint, e.planned_usd, e.planned_in_amount, e.expires_at,
           u.wallet_address as follower_wallet, f.realized_pnl_usd, f.high_water_mark_usd,
           f.creator_fee_bps, f.platform_fee_bps, f.creator_payout_wallet, s.wallet_address as strategy_wallet,
           r.max_slippage_bps as follow_slippage, x.max_slippage_bps as exit_slippage, i.max_slippage_bps as intent_slippage
    from copy_executions e join users u on u.id = e.user_id
    left join follows f on f.id = e.follow_id left join strategies s on s.id = f.strategy_id
    left join risk_settings r on r.follow_id = f.id
    left join exit_rules x on x.id = e.exit_rule_id left join intents i on i.id = e.intent_id
    where e.id = ${executionId}`;
  if (!ex || ex.follower_wallet !== followerWallet) throw new CopyError('not_found', 'Trade not found.', 404);
  if (ex.status !== 'awaiting_signature') throw new CopyError('not_awaiting', `This trade is ${ex.status}.`);
  if (ex.expires_at && ex.expires_at.getTime() < Date.now()) {
    await sql`update copy_executions set status = 'expired', updated_at = now() where id = ${ex.id} and status = 'awaiting_signature'`;
    throw new CopyError('expired', 'This trade expired before it was signed.');
  }
  const mirrored = ex.follow_id !== null;
  const platformWallet = treasuryWallet();
  if (mirrored && !platformWallet) throw new CopyError('fees_not_configured', 'LENS treasury wallet is not configured.', 503);
  // Read before anything the profit share depends on, so a trade that confirms meanwhile makes it stale.
  const basisVersion = mirrored
    ? Number((await sql<{ v: string }[]>`select basis_version::text as v from follows where id = ${ex.follow_id}`)[0]?.v ?? 0)
    : null;
  const token = ex.side === 'buy' ? ex.output_mint : ex.input_mint;
  const [busy] = mirrored
    ? await sql`select 1 from copy_executions where follow_id = ${ex.follow_id} and status = 'submitted' and id <> ${ex.id} limit 1`
    : await sql`select 1 from copy_executions where user_id = ${ex.user_id} and follow_id is null and status = 'submitted' and id <> ${ex.id}
                  and (input_mint = ${token} or output_mint = ${token}) limit 1`;
  if (busy) throw new CopyError('busy', 'Another trade on this position is still confirming. Try again in a few seconds.');

  // LENS Risk, before quoting: trading status and size/exposure limits on the planned amount.
  const snap = await riskSnapshot(sql, ex.user_id);
  const riskStop = async (d: Awaited<ReturnType<typeof checkAccountRisk>>) => {
    if (d.decision === 'ok') return;
    await sql`update copy_executions set status = 'skipped', skip_reason = ${d.rule}, error_detail = ${d.detail}, updated_at = now()
              where id = ${ex.id} and status = 'awaiting_signature'`;
    throw new CopyError(d.rule, `Blocked by LENS Risk: ${d.detail}.`);
  };
  await riskStop(await checkAccountRisk(sql, ex.user_id, {
    source: ex.source, side: ex.side, tokenMint: token, tradeUsd: ex.planned_usd === null ? null : Number(ex.planned_usd), priceImpactBps: null, refId: ex.id,
  }, snap));
  const featureSlippage = ex.source === 'mirror' ? ex.follow_slippage : ex.source === 'exit' ? ex.exit_slippage : ex.source === 'intent' ? ex.intent_slippage : null;
  const slippageBps = effectiveSlippageBps(snap.profile?.rules ?? null, featureSlippage ?? (mirrored ? ex.follow_slippage : null));

  const decimalsOf = async (m: string) => (await sql<{ decimals: number }[]>`select decimals from tokens where mint = ${m}`)[0]?.decimals ?? (m === 'SOL' ? 9 : 0);
  const inDec = await decimalsOf(ex.input_mint);
  const outDec = await decimalsOf(ex.output_mint);
  const prices = await getPrices([ex.input_mint, ex.output_mint].filter((m) => !STABLE_MINTS.has(m))).catch(() => new Map<string, number>());
  const priceOf = (m: string) => (STABLE_MINTS.has(m) ? 1 : prices.get(m) ?? null);

  // Amount in: buys spend planned USD of the quote asset; sells dispose of the planned token quantity.
  let balance = await assetBalance(followerWallet, ex.input_mint);
  if (ex.input_mint === 'SOL') balance = balance > SOL_RESERVE_LAMPORTS ? balance - SOL_RESERVE_LAMPORTS : 0n;
  let amount: bigint;
  if (ex.side === 'buy') {
    const p = priceOf(ex.input_mint);
    if (p === null || ex.planned_usd === null) throw new CopyError('no_price', 'Could not price the trade right now. Try again shortly.');
    amount = usdToRaw(Number(ex.planned_usd), p, inDec);
  } else {
    amount = BigInt(ex.planned_in_amount ?? '0');
  }
  if (amount > balance) amount = balance;
  if (amount <= 0n) throw new CopyError('insufficient_balance', 'Your wallet does not hold enough for this trade. Nothing was sent.');

  let quote;
  try {
    quote = await getQuote({ inputMint: ex.input_mint, outputMint: ex.output_mint, amount, slippageBps });
  } catch {
    throw new CopyError('no_route', 'No swap route is available for this token right now (liquidity or network). Nothing was sent.');
  }
  const impactBps = Math.round(Number(quote.priceImpactPct) * 10_000);
  if (impactBps > slippageBps) {
    await sql`update copy_executions set status = 'skipped', skip_reason = 'price_impact', error_detail = ${`${impactBps} bps > ${slippageBps} bps`}, updated_at = now() where id = ${ex.id}`;
    await recordRiskEvent(sql, { userId: ex.user_id, rule: 'price_impact', action: 'blocked', source: ex.source, refId: ex.id, detail: `${impactBps} bps > ${slippageBps} bps` });
    throw new CopyError('price_impact', `Price impact ${impactBps} bps exceeds your ${slippageBps} bps limit; trade skipped.`);
  }
  await riskStop(await checkAccountRisk(sql, ex.user_id, {
    source: ex.source, side: ex.side, tokenMint: token, tradeUsd: ex.planned_usd === null ? null : Number(ex.planned_usd), priceImpactBps: impactBps, refId: ex.id,
  }, snap));
  const minOut = BigInt(quote.otherAmountThreshold);

  // Profit share: only on sells into SOL/USDC/USDT, on profit above the follow's high-water mark.
  const realizedBefore = Number(ex.realized_pnl_usd ?? 0);
  const hwmBefore = Number(ex.high_water_mark_usd ?? 0);
  const creatorWallet = ex.creator_payout_wallet ?? ex.strategy_wallet ?? '';
  let estimate: ExecutionPlan['estimate'] = { minProceedsUsd: null, costReleasedUsd: null, tradePnlUsd: null };
  let fee: FeePlan = {
    charged: false, mint: null, decimals: null, profitBaseUsd: 0, creatorFeeUsd: 0, platformFeeUsd: 0, creatorRaw: '0', platformRaw: '0',
    creatorWallet, platformWallet: platformWallet ?? '', creatorBps: ex.creator_fee_bps ?? 0, platformBps: ex.platform_fee_bps ?? 0,
  };
  let hwmAfter = hwmBefore;
  if (ex.side === 'sell' && QUOTE_MINTS.has(ex.output_mint)) {
    const outPrice = priceOf(ex.output_mint);
    const [pos] = mirrored
      ? await sql<{ quantity: string; cost_basis_usd: string; realized_pnl_usd: string }[]>`
          select quantity, cost_basis_usd, realized_pnl_usd from follower_positions where follow_id = ${ex.follow_id} and mint = ${ex.input_mint}`
      : await sql<{ quantity: string; cost_basis_usd: string; realized_pnl_usd: string }[]>`
          select quantity, cost_basis_usd, realized_pnl_usd from own_positions where user_id = ${ex.user_id} and mint = ${ex.input_mint}`;
    if (outPrice !== null && pos && BigInt(pos.quantity) > 0n) {
      const tracked = BigInt(pos.quantity) < amount ? BigInt(pos.quantity) : amount;
      const proceedsAll = ui(minOut, outDec) * outPrice;
      const proceedsTracked = proceedsAll * (Number(tracked) / Number(amount));
      const sTracked = applySell({ quantity: BigInt(pos.quantity), costBasisUsd: Number(pos.cost_basis_usd), realizedPnlUsd: Number(pos.realized_pnl_usd) }, tracked, proceedsTracked);
      estimate = { minProceedsUsd: proceedsAll, costReleasedUsd: sTracked.costReleasedUsd, tradePnlUsd: sTracked.pnlUsd };
    }
    if (mirrored && outPrice !== null && pos) {
      const proceeds = ui(minOut, outDec) * outPrice;
      const s = applySell({ quantity: BigInt(pos.quantity), costBasisUsd: Number(pos.cost_basis_usd), realizedPnlUsd: Number(pos.realized_pnl_usd) }, amount, proceeds);
      estimate = { minProceedsUsd: proceeds, costReleasedUsd: s.costReleasedUsd, tradePnlUsd: s.pnlUsd };
      const share = computeProfitShare({
        realizedPnlBeforeUsd: realizedBefore,
        tradePnlUsd: s.pnlUsd,
        highWaterMarkUsd: hwmBefore,
        creatorBps: ex.creator_fee_bps ?? 0,
        platformBps: ex.platform_fee_bps ?? 0,
      });
      if (share.charged) {
        const creatorRaw = usdToRaw(share.creatorFeeUsd, outPrice, outDec);
        const platformRaw = usdToRaw(share.platformFeeUsd, outPrice, outDec);
        if (creatorRaw + platformRaw > 0n && creatorRaw + platformRaw < minOut) {
          fee = { ...fee, charged: true, mint: ex.output_mint, decimals: outDec, profitBaseUsd: share.profitBaseUsd,
            creatorFeeUsd: share.creatorFeeUsd, platformFeeUsd: share.platformFeeUsd, creatorRaw: creatorRaw.toString(), platformRaw: platformRaw.toString() };
          hwmAfter = share.highWaterMarkAfterUsd;
        }
      }
    }
  }

  // Compose: Jupiter route + profit-share transfers, in one transaction the follower signs.
  const follower = new PublicKey(followerWallet);
  const jix = await getSwapInstructions(quote, followerWallet);
  const ixs: TransactionInstruction[] = [
    ...jix.computeBudgetInstructions.map(toIx),
    ...(jix.otherInstructions ?? []).map(toIx),
    ...jix.setupInstructions.map(toIx),
    toIx(jix.swapInstruction),
    ...(jix.cleanupInstruction ? [toIx(jix.cleanupInstruction)] : []),
  ];
  if (fee.charged && fee.mint) {
    for (const [wallet, raw] of [[fee.creatorWallet, BigInt(fee.creatorRaw)], [fee.platformWallet, BigInt(fee.platformRaw)]] as const) {
      const recipient = new PublicKey(wallet);
      const missing = fee.mint === 'SOL' ? false : !(await accountExists(associatedTokenAddress(recipient, new PublicKey(fee.mint)).toBase58()));
      ixs.push(...feeTransferIxs({ follower, recipient, mint: fee.mint, amount: raw, decimals: fee.decimals!, recipientAtaMissing: missing }));
    }
  }
  if (fee.charged) {
    // Jupiter sizes the compute limit for the swap alone; leave headroom for the fee transfers
    // (and recipient token-account creation) so the transaction can't run out of compute.
    for (const ix of ixs) {
      if (ix.programId.equals(COMPUTE_BUDGET) && ix.data[0] === 2 && ix.data.length >= 5) {
        const units = Math.min(1_400_000, ix.data.readUInt32LE(1) + 80_000);
        const data = Buffer.from(ix.data);
        data.writeUInt32LE(units, 1);
        ix.data = data;
      }
    }
  }
  const alts = await lookupTables(jix.addressLookupTableAddresses);
  const bh = await getLatestBlockhash();
  const message = new TransactionMessage({ payerKey: follower, recentBlockhash: bh.blockhash, instructions: ixs }).compileToV0Message(alts);
  const tx = new VersionedTransaction(message);
  let serialized: Uint8Array;
  try {
    serialized = tx.serialize();
  } catch {
    throw new CopyError('tx_too_large', 'The route was too large for one transaction. Try again for a simpler route.');
  }
  const b64 = Buffer.from(serialized).toString('base64');

  // Simulate before handing it to the wallet.
  const sim = await rpc<{ value: { err: unknown; logs: string[] | null } }>('simulateTransaction', [
    b64,
    { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: false, commitment: 'confirmed' },
  ]);
  if (sim.value.err) {
    throw new CopyError('simulation_failed', `The transaction would fail on-chain (${JSON.stringify(sim.value.err)}). Nothing was sent; check your balance and try again.`);
  }

  const plan: ExecutionPlan = {
    source: ex.source,
    side: ex.side,
    slippageBps,
    inputMint: ex.input_mint,
    outputMint: ex.output_mint,
    inAmount: amount.toString(),
    quotedOut: quote.outAmount,
    minOut: minOut.toString(),
    inDecimals: inDec,
    outDecimals: outDec,
    priceImpactBps: impactBps,
    route: quote.routePlan.map((r) => r.swapInfo.label ?? '').filter(Boolean),
    estimate,
    realizedBeforeUsd: realizedBefore,
    hwmBeforeUsd: hwmBefore,
    hwmAfterUsd: hwmAfter,
    fee,
    messageB64: Buffer.from(message.serialize()).toString('base64'),
    lastValidBlockHeight: bh.lastValidBlockHeight,
    builtAt: Date.now(),
    basisVersion,
  };
  // Only one prepared plan per follow at a time, so two unsent sells can't both charge the same profit.
  await sql.begin(async (t) => {
    if (mirrored) await t`update copy_executions set plan = null where follow_id = ${ex.follow_id} and id <> ${ex.id} and status = 'awaiting_signature'`;
    await t`update copy_executions set plan = ${t.json(plan as never)}, quoted_out_amount = ${quote.outAmount}, min_out_amount = ${minOut.toString()},
            protocol_fee_amount = ${(BigInt(fee.creatorRaw) + BigInt(fee.platformRaw)).toString()}, updated_at = now() where id = ${ex.id}`;
  });
  return { transaction: b64, plan };
}
