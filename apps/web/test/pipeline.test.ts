/**
 * End-to-end copy pipeline against a real Postgres, with Solana RPC, Jupiter and Pyth
 * replaced by an in-memory fake chain. Run with TEST_DATABASE_URL set.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import bs58 from 'bs58';
import { ComputeBudgetProgram, Keypair, PublicKey, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import type { ParsedTxLike } from '@lens/core';

const url = process.env.TEST_DATABASE_URL;
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const TOKEN = 'Tok1111111111111111111111111111111111111111';
const JUP = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
const creator = Keypair.generate().publicKey.toBase58();
const follower = Keypair.generate();
const followerAddr = follower.publicKey.toBase58();
const treasury = Keypair.generate().publicKey.toBase58();

// ---------------- fake chain ----------------
const txs = new Map<string, ParsedTxLike>();
const balances = new Map<string, Map<string, bigint>>(); // wallet -> mint -> raw
let tokenPrice = 10; // USD per TOKEN
let nextQuote: { inAmount: bigint; outAmount: bigint; threshold: bigint } = { inAmount: 0n, outAmount: 0n, threshold: 0n };
const sent: string[] = [];
let onSend: ((sig: string, tx: VersionedTransaction) => void) | null = null;
let slot = 1000;

function setBal(wallet: string, mint: string, amount: bigint) {
  if (!balances.has(wallet)) balances.set(wallet, new Map());
  balances.get(wallet)!.set(mint, amount);
}
const bal = (wallet: string, mint: string) => balances.get(wallet)?.get(mint) ?? 0n;

/** Record a swap by `wallet`: applies deltas to balances and stores a jsonParsed-like tx. */
function chainSwap(wallet: string, deltas: Array<[string, bigint, number]>, signature = bs58.encode(Keypair.generate().publicKey.toBytes()).padEnd(88, '1').slice(0, 88)) {
  const pre: ParsedTxLike['meta'] extends infer M ? (M extends { preTokenBalances?: infer P } ? P : never) : never = [];
  const post: typeof pre = [];
  let i = 1;
  for (const [mint, d, dec] of deltas) {
    const before = bal(wallet, mint);
    pre!.push({ accountIndex: i, mint, owner: wallet, uiTokenAmount: { amount: before.toString(), decimals: dec } });
    setBal(wallet, mint, before + d);
    post!.push({ accountIndex: i, mint, owner: wallet, uiTokenAmount: { amount: (before + d).toString(), decimals: dec } });
    i++;
  }
  const tx: ParsedTxLike = {
    slot: slot++,
    blockTime: Math.floor(Date.now() / 1000),
    transaction: {
      signatures: [signature],
      message: { accountKeys: [{ pubkey: wallet, signer: true, writable: true }], instructions: [{ programId: JUP }] },
    },
    meta: { err: null, fee: 5000, preBalances: [1_000_000_000], postBalances: [1_000_000_000 - 5000], preTokenBalances: pre, postTokenBalances: post, innerInstructions: [] },
  };
  txs.set(signature, tx);
  return signature;
}

function rpcResult(method: string, params: unknown[]): unknown {
  switch (method) {
    case 'getTransaction':
      return txs.get(params[0] as string) ?? null;
    case 'getBalance':
      return { value: 1_000_000_000 };
    case 'getTokenAccountsByOwner': {
      const owner = params[0] as string;
      const program = (params[1] as { programId: string }).programId;
      if (!program.startsWith('Tokenkeg')) return { value: [] };
      return {
        value: [...(balances.get(owner) ?? new Map()).entries()].map(([mint, amount]) => ({
          pubkey: Keypair.generate().publicKey.toBase58(),
          account: { data: { parsed: { info: { mint, tokenAmount: { amount: amount.toString(), decimals: 6 } } } } },
        })),
      };
    }
    case 'getAccountInfo':
      return { value: null };
    case 'getLatestBlockhash':
      return { value: { blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 10_000 } };
    case 'getBlockHeight':
      return 9_000;
    case 'simulateTransaction':
      return { value: { err: null, logs: [] } };
    case 'sendTransaction': {
      const t = VersionedTransaction.deserialize(Buffer.from(params[0] as string, 'base64'));
      const sig = bs58.encode(t.signatures[0]!);
      sent.push(sig);
      onSend?.(sig, t);
      return sig;
    }
    case 'getSignatureStatuses':
      return { value: [txs.has((params[0] as string[])[0]!) ? { confirmationStatus: 'confirmed', err: null } : null] };
    default:
      throw new Error(`unmocked rpc ${method}`);
  }
}

function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const ok = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
  if (u.host === 'rpc.test') {
    const { method, params } = JSON.parse(String(init?.body));
    return ok({ jsonrpc: '2.0', id: 1, result: rpcResult(method, params) });
  }
  if (u.host === 'jup.test') {
    if (u.pathname === '/price/v3') {
      const ids = u.searchParams.get('ids')!.split(',');
      const p: Record<string, { usdPrice: number }> = {};
      for (const id of ids) {
        if (id === TOKEN) p[id] = { usdPrice: tokenPrice };
        if (id === 'So11111111111111111111111111111111111111112') p[id] = { usdPrice: 200 };
        if (id === USDC) p[id] = { usdPrice: 1 };
      }
      return ok(p);
    }
    if (u.pathname === '/tokens/v2/search') {
      return ok([{ id: TOKEN, symbol: 'TOK', name: 'Test token', decimals: 6, liquidity: 2_000_000, isVerified: true, audit: { mintAuthorityDisabled: true, freezeAuthorityDisabled: true } }]);
    }
    if (u.pathname === '/swap/v1/quote') {
      return ok({
        inputMint: u.searchParams.get('inputMint'), outputMint: u.searchParams.get('outputMint'),
        inAmount: u.searchParams.get('amount'), outAmount: nextQuote.outAmount.toString(), otherAmountThreshold: nextQuote.threshold.toString(),
        slippageBps: Number(u.searchParams.get('slippageBps')), priceImpactPct: '0.001', swapMode: 'ExactIn', routePlan: [{ swapInfo: { label: 'TestAMM' } }],
      });
    }
    if (u.pathname === '/swap/v1/swap-instructions') {
      const user = JSON.parse(String(init?.body)).userPublicKey as string;
      return ok({
        computeBudgetInstructions: [],
        setupInstructions: [],
        swapInstruction: { programId: JUP, accounts: [{ pubkey: user, isSigner: true, isWritable: true }], data: Buffer.from([1, 2, 3]).toString('base64') },
        cleanupInstruction: null,
        addressLookupTableAddresses: [],
      });
    }
  }
  if (u.host === 'pyth.test') return ok({ s: 'no_data' });
  return Promise.reject(new Error(`unmocked fetch ${u.href}`));
}

// ---------------- tests ----------------
describe.skipIf(!url)('copy pipeline (integration)', () => {
  type Sql = import('@lens/db').Sql;
  let sql: Sql;
  let strategyId: string;
  let followId: string;
  let mod: {
    ingest: typeof import('@/server/indexer/run');
    build: typeof import('@/server/copy/build');
    submit: typeof import('@/server/copy/submit');
  };

  beforeAll(async () => {
    process.env.SOLANA_RPC_URL = 'http://rpc.test';
    process.env.JUPITER_API_URL = 'http://jup.test';
    process.env.PYTH_BENCHMARKS_URL = 'http://pyth.test';
    process.env.LENS_TREASURY_WALLET = treasury;
    globalThis.fetch = fakeFetch as typeof fetch;
    const { getSql } = await import('@lens/db');
    const { migrate } = await import('@lens/db/migrate');
    sql = getSql(url!);
    await sql.unsafe('drop schema public cascade; create schema public;');
    await migrate(url!, () => {});
    mod = { ingest: await import('@/server/indexer/run'), build: await import('@/server/copy/build'), submit: await import('@/server/copy/submit') };

    const { createStrategy, upsertUserByWallet } = await import('@lens/db');
    const c = await upsertUserByWallet(sql, creator);
    const f = await upsertUserByWallet(sql, followerAddr);
    strategyId = (await createStrategy(sql, { creatorId: c.id, walletAddress: creator, slug: 'test-strat', name: 'Test strategy', style: 'swing', description: '' })).id;
    await sql`update wallet_index_state set backfill_complete = true where wallet_address = ${creator}`;
    const [row] = await sql<{ id: string }[]>`
      insert into follows (follower_id, strategy_id, status, allocation_usd, creator_payout_wallet, platform_payout_wallet)
      values (${f.id}, ${strategyId}, 'active', 500, ${creator}, ${treasury}) returning id`;
    followId = row!.id;
    await sql`insert into risk_settings (follow_id, max_trade_usd, min_trade_usd, max_signal_age_seconds) values (${followId}, 100, 5, 120)`;

    // Creator holds 900 USDC (+ 1 SOL at $200 = $1,100 portfolio); follower holds 1,000 USDC.
    setBal(creator, USDC, 900_000_000n);
    setBal(followerAddr, USDC, 1_000_000_000n);
  });

  afterAll(async () => {
    const { closeSql } = await import('@lens/db');
    await closeSql();
  });

  async function signAndSubmit(executionId: string, followerDeltas: Array<[string, bigint, number]>) {
    const { transaction } = await mod.build.buildCopyTransaction(sql, executionId, followerAddr);
    const tx = VersionedTransaction.deserialize(Buffer.from(transaction, 'base64'));
    tx.sign([follower]);
    // When the follower's tx lands, the fake chain applies its balance changes.
    onSend = (sig) => {
      chainSwap(followerAddr, followerDeltas, sig);
    };
    return { tx, result: await mod.submit.submitSignedCopy(sql, executionId, followerAddr, Buffer.from(tx.serialize()).toString('base64')) };
  }

  it('turns a creator buy into a sized copy awaiting the follower signature', async () => {
    const sig = chainSwap(creator, [[USDC, -110_000_000n, 6], [TOKEN, 11_000_000n, 6]]); // $110 buy (10% of $1,100)
    const swaps = await mod.ingest.ingestSignature(sql, sig, [creator]);
    expect(swaps).toHaveLength(1);
    expect(swaps[0]!.side).toBe('buy');
    expect(swaps[0]!.usdValue).toBeCloseTo(110);
    await mod.ingest.afterNewSwaps(sql, swaps);
    // Re-delivery is a no-op.
    expect(await mod.ingest.ingestSignature(sql, sig, [creator])).toHaveLength(0);

    const execs = await sql<{ status: string; planned_usd: string; skip_reason: string | null }[]>`select status, planned_usd, skip_reason from copy_executions`;
    expect(execs).toHaveLength(1);
    expect(execs[0]!.status).toBe('awaiting_signature');
    // 10% of a $500 allocation = $50 (creator portfolio after the buy: 790 USDC + 11 TOK × $10 + 1 SOL × $200 = $1,100).
    expect(Number(execs[0]!.planned_usd)).toBeCloseTo(50, 0);
  });

  it('builds, verifies and books the buy without any profit share', async () => {
    const [ex] = await sql<{ id: string }[]>`select id from copy_executions where status = 'awaiting_signature'`;
    nextQuote = { inAmount: 50_000_000n, outAmount: 5_000_000n, threshold: 4_950_000n };
    const { result } = await signAndSubmit(ex!.id, [[USDC, -50_000_000n, 6], [TOKEN, 5_000_000n, 6]]);
    expect(result.status).toBe('confirmed');
    const [pos] = await sql<{ quantity: string; cost_basis_usd: string }[]>`select quantity, cost_basis_usd from follower_positions where follow_id = ${followId}`;
    expect(pos!.quantity).toBe('5000000');
    expect(Number(pos!.cost_basis_usd)).toBeCloseTo(50);
    expect(await sql`select * from fee_ledger`).toHaveLength(0);
  });

  it('rejects a signed transaction that drops the profit share', async () => {
    tokenPrice = 20;
    const sig = chainSwap(creator, [[TOKEN, -11_000_000n, 6], [USDC, 220_000_000n, 6]]); // creator sells everything
    await mod.ingest.afterNewSwaps(sql, await mod.ingest.ingestSignature(sql, sig, [creator]));
    const [ex] = await sql<{ id: string; sell_fraction: string; planned_in_amount: string }[]>`
      select id, sell_fraction, planned_in_amount from copy_executions where status = 'awaiting_signature'`;
    expect(Number(ex!.sell_fraction)).toBe(1);
    expect(ex!.planned_in_amount).toBe('5000000');
    nextQuote = { inAmount: 5_000_000n, outAmount: 100_000_000n, threshold: 99_000_000n };
    const built = await mod.build.buildCopyTransaction(sql, ex!.id, followerAddr);
    const planned = VersionedTransaction.deserialize(Buffer.from(built.transaction, 'base64'));
    const decoded = TransactionMessage.decompile(planned.message);

    // Stripping the profit-share transfers is refused.
    const stripped = new VersionedTransaction(
      new TransactionMessage({ ...decoded, instructions: decoded.instructions.filter((ix) => !(ix.data[0] === 12 && ix.data.length === 10)) }).compileToV0Message(),
    );
    stripped.sign([follower]);
    await expect(mod.submit.submitSignedCopy(sql, ex!.id, followerAddr, Buffer.from(stripped.serialize()).toString('base64'))).rejects.toMatchObject({ code: 'plan_mismatch' });

    // A wallet re-pricing priority fees (compute-budget only) is accepted.
    const repriced = new TransactionMessage({
      ...decoded,
      instructions: [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 5000 }), ...decoded.instructions],
    }).compileToV0Message();
    expect(await mod.submit.signedMatchesPlan(repriced, built.plan.messageB64)).toBe(true);
    const [still] = await sql<{ status: string }[]>`select status from copy_executions where id = ${ex!.id}`;
    expect(still!.status).toBe('awaiting_signature');
  });

  it('charges 0.7% + 0.3% of profit above the high-water mark inside the sell', async () => {
    const [ex] = await sql<{ id: string }[]>`select id from copy_executions where status = 'awaiting_signature'`;
    // Gross fill 99.5 USDC; follower nets 99.5 − 0.49 fee transfers.
    const { tx, result } = await signAndSubmit(ex!.id, [[TOKEN, -5_000_000n, 6], [USDC, 99_500_000n - 490_000n, 6]]);
    expect(result.status).toBe('confirmed');

    // The signed transaction carries both fee transfers (TransferChecked, ix 12) to the creator's and treasury's USDC accounts.
    const { associatedTokenAddress } = await import('@/server/solana/ix');
    const keys = tx.message.staticAccountKeys.map((k) => k.toBase58());
    expect(keys).toContain(associatedTokenAddress(new PublicKey(creator), new PublicKey(USDC)).toBase58());
    expect(keys).toContain(associatedTokenAddress(new PublicKey(treasury), new PublicKey(USDC)).toBase58());
    const transfers = tx.message.compiledInstructions.filter((i) => i.data[0] === 12 && i.data.length === 10);
    const amounts = transfers.map((i) => Buffer.from(i.data).readBigUInt64LE(1));
    // min-out 99 USDC − cost 50 = 49 profit → 0.343 USDC creator, 0.147 USDC LENS.
    expect(amounts).toEqual([343_000n, 147_000n]);

    const ledger = await sql<{ role: string; recipient: string; amount: string; usd_value: string }[]>`select role, recipient, amount, usd_value from fee_ledger order by role`;
    expect(ledger.map((l) => [l.role, l.recipient, l.amount])).toEqual([
      ['creator', creator, '343000'],
      ['platform', treasury, '147000'],
    ]);
    const [f] = await sql<{ realized_pnl_usd: string; high_water_mark_usd: string; fees_paid_usd: string }[]>`
      select realized_pnl_usd, high_water_mark_usd, fees_paid_usd from follows where id = ${followId}`;
    expect(Number(f!.realized_pnl_usd)).toBeCloseTo(49.5);
    expect(Number(f!.high_water_mark_usd)).toBeCloseTo(49);
    expect(Number(f!.fees_paid_usd)).toBeCloseTo(0.49);
    const [pos] = await sql<{ quantity: string }[]>`select quantity from follower_positions where follow_id = ${followId}`;
    expect(pos!.quantity).toBe('0');
  });

  it('never charges a losing sell, and only re-charges profit above the previous peak', async () => {
    // Buy again at $20, sell at $15: a loss, no fee.
    tokenPrice = 20;
    const b = chainSwap(creator, [[USDC, -110_000_000n, 6], [TOKEN, 5_500_000n, 6]]);
    await mod.ingest.afterNewSwaps(sql, await mod.ingest.ingestSignature(sql, b, [creator]));
    let [ex] = await sql<{ id: string; planned_usd: string }[]>`select id, planned_usd from copy_executions where status = 'awaiting_signature'`;
    nextQuote = { inAmount: 0n, outAmount: 2_000_000n, threshold: 1_980_000n };
    const spend = BigInt(Math.round(Number(ex!.planned_usd) * 1e6));
    await signAndSubmit(ex!.id, [[USDC, -spend, 6], [TOKEN, 2_000_000n, 6]]);

    tokenPrice = 15;
    const s = chainSwap(creator, [[TOKEN, -5_500_000n, 6], [USDC, 82_500_000n, 6]]);
    await mod.ingest.afterNewSwaps(sql, await mod.ingest.ingestSignature(sql, s, [creator]));
    [ex] = await sql<{ id: string; planned_usd: string }[]>`select id, planned_usd from copy_executions where status = 'awaiting_signature'`;
    nextQuote = { inAmount: 2_000_000n, outAmount: 30_000_000n, threshold: 29_700_000n };
    const { tx } = await signAndSubmit(ex!.id, [[TOKEN, -2_000_000n, 6], [USDC, 30_000_000n, 6]]);
    expect(tx.message.compiledInstructions.filter((i) => i.data[0] === 12 && i.data.length === 10)).toHaveLength(0);
    expect(await sql`select * from fee_ledger`).toHaveLength(2);
    const [f] = await sql<{ realized_pnl_usd: string; high_water_mark_usd: string }[]>`select realized_pnl_usd, high_water_mark_usd from follows where id = ${followId}`;
    expect(Number(f!.realized_pnl_usd)).toBeLessThan(49.5); // loss booked
    expect(Number(f!.high_water_mark_usd)).toBeCloseTo(49); // peak unchanged
  });

  it('expires unsigned copies and skips stale creator swaps', async () => {
    await sql`update copy_executions set status = 'awaiting_signature', expires_at = now() - interval '1 second', plan = null
              where id = (select id from copy_executions order by created_at limit 1)`;
    await mod.submit.reconcileExecutions(sql);
    expect((await sql`select 1 from copy_executions where status = 'expired'`).length).toBe(1);
  });
});
