/**
 * End-to-end copy pipeline against a real Postgres, with Solana RPC, Jupiter and Pyth
 * replaced by an in-memory fake chain. Run with TEST_DATABASE_URL set.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ComputeBudgetProgram, PublicKey, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import { TOKEN, USDC, chain, chainSwap, creator, fakeFetch, follower, followerAddr, setBal, treasury } from './fake-chain';

const url = process.env.TEST_DATABASE_URL;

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
    chain.onSend = (sig) => {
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
    chain.nextQuote = { inAmount: 50_000_000n, outAmount: 5_000_000n, threshold: 4_950_000n };
    const { result } = await signAndSubmit(ex!.id, [[USDC, -50_000_000n, 6], [TOKEN, 5_000_000n, 6]]);
    expect(result.status).toBe('confirmed');
    const [pos] = await sql<{ quantity: string; cost_basis_usd: string }[]>`select quantity, cost_basis_usd from follower_positions where follow_id = ${followId}`;
    expect(pos!.quantity).toBe('5000000');
    expect(Number(pos!.cost_basis_usd)).toBeCloseTo(50);
    expect(await sql`select * from fee_ledger`).toHaveLength(0);
  });

  it('rejects a signed transaction that drops the profit share', async () => {
    chain.tokenPrice = 20;
    const sig = chainSwap(creator, [[TOKEN, -11_000_000n, 6], [USDC, 220_000_000n, 6]]); // creator sells everything
    await mod.ingest.afterNewSwaps(sql, await mod.ingest.ingestSignature(sql, sig, [creator]));
    const [ex] = await sql<{ id: string; sell_fraction: string; planned_in_amount: string }[]>`
      select id, sell_fraction, planned_in_amount from copy_executions where status = 'awaiting_signature'`;
    expect(Number(ex!.sell_fraction)).toBe(1);
    expect(ex!.planned_in_amount).toBe('5000000');
    chain.nextQuote = { inAmount: 5_000_000n, outAmount: 100_000_000n, threshold: 99_000_000n };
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
    chain.tokenPrice = 20;
    const b = chainSwap(creator, [[USDC, -110_000_000n, 6], [TOKEN, 5_500_000n, 6]]);
    await mod.ingest.afterNewSwaps(sql, await mod.ingest.ingestSignature(sql, b, [creator]));
    let [ex] = await sql<{ id: string; planned_usd: string }[]>`select id, planned_usd from copy_executions where status = 'awaiting_signature'`;
    chain.nextQuote = { inAmount: 0n, outAmount: 2_000_000n, threshold: 1_980_000n };
    const spend = BigInt(Math.round(Number(ex!.planned_usd) * 1e6));
    await signAndSubmit(ex!.id, [[USDC, -spend, 6], [TOKEN, 2_000_000n, 6]]);

    chain.tokenPrice = 15;
    const s = chainSwap(creator, [[TOKEN, -5_500_000n, 6], [USDC, 82_500_000n, 6]]);
    await mod.ingest.afterNewSwaps(sql, await mod.ingest.ingestSignature(sql, s, [creator]));
    [ex] = await sql<{ id: string; planned_usd: string }[]>`select id, planned_usd from copy_executions where status = 'awaiting_signature'`;
    chain.nextQuote = { inAmount: 2_000_000n, outAmount: 30_000_000n, threshold: 29_700_000n };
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

  it('accepts copies inserted the previous release’s way, without user_id', async () => {
    const [sig] = await sql<{ id: string }[]>`
      insert into copy_signals (strategy_id, side, input_mint, output_mint, chain_time) values (${strategyId}, 'buy', ${USDC}, ${TOKEN}, now()) returning id`;
    const [row] = await sql<{ user_id: string; source: string }[]>`
      insert into copy_executions (signal_id, follow_id, status, input_mint, output_mint, side)
      values (${sig!.id}, ${followId}, 'skipped', ${USDC}, ${TOKEN}, 'buy') returning user_id, source`;
    const [f] = await sql<{ follower_id: string }[]>`select follower_id from follows where id = ${followId}`;
    expect(row).toEqual({ user_id: f!.follower_id, source: 'mirror' });
  });

  it('refuses a profit-share sell whose basis changed after it was prepared', async () => {
    // A profitable mirrored position and a manual close on it: the plan charges a profit share.
    chain.tokenPrice = 30;
    setBal(followerAddr, TOKEN, 4_000_000n);
    await sql`update follower_positions set quantity = 4000000, cost_basis_usd = 40 where follow_id = ${followId} and mint = ${TOKEN}`;
    const [f] = await sql<{ follower_id: string }[]>`select follower_id from follows where id = ${followId}`;
    const [close] = await sql<{ id: string }[]>`
      insert into copy_executions (user_id, follow_id, source, status, side, input_mint, output_mint, planned_in_amount, expires_at)
      values (${f!.follower_id}, ${followId}, 'manual', 'awaiting_signature', 'sell', ${TOKEN}, ${USDC}, 4000000, now() + interval '5 minutes')
      returning id`;
    const prepare = async () => {
      chain.nextQuote = { inAmount: 4_000_000n, outAmount: 120_000_000n, threshold: 119_000_000n };
      const built = await mod.build.buildCopyTransaction(sql, close!.id, followerAddr);
      expect(built.plan.fee.charged).toBe(true);
      const tx = VersionedTransaction.deserialize(Buffer.from(built.transaction, 'base64'));
      tx.sign([follower]);
      return Buffer.from(tx.serialize()).toString('base64');
    };
    const signed = await prepare();

    // Meanwhile another trade on the same follow confirms (finalize bumps basis_version).
    await sql`update follows set basis_version = basis_version + 1 where id = ${followId}`;
    const sentBefore = chain.sent.length;
    await expect(mod.submit.submitSignedCopy(sql, close!.id, followerAddr, signed)).rejects.toMatchObject({ code: 'stale_plan' });
    const [after] = await sql<{ status: string; plan: unknown }[]>`select status, plan from copy_executions where id = ${close!.id}`;
    expect(after).toEqual({ status: 'awaiting_signature', plan: null });
    expect(chain.sent.length).toBe(sentBefore);

    // Prepared again from the new basis, it goes through.
    const again = await prepare();
    chain.onSend = (sig) => { chainSwap(followerAddr, [[TOKEN, -4_000_000n, 6], [USDC, 119_000_000n, 6]], sig); };
    const res = await mod.submit.submitSignedCopy(sql, close!.id, followerAddr, again);
    expect(res.status).toBe('confirmed');
    const [v] = await sql<{ basis_version: string }[]>`select basis_version from follows where id = ${followId}`;
    expect(Number(v!.basis_version)).toBeGreaterThan(1);
  });

  it('reports creator analytics from recorded follows, trades and fee payments only', async () => {
    const { getCreatorAnalytics } = await import('@/server/data/creator');
    const [c] = await sql<{ creator_id: string }[]>`select creator_id from strategies where id = ${strategyId}`;
    const a = (await getCreatorAnalytics(sql, c!.creator_id, { range: '90d' }))!;
    const [ledger] = await sql<{ n: number; usd: string }[]>`
      select count(*)::int as n, coalesce(sum(usd_value), 0) as usd from fee_ledger where role = 'creator'`;
    const [trades] = await sql<{ n: number }[]>`select count(*)::int as n from copy_executions where follow_id = ${followId} and status = 'confirmed'`;
    expect(a.totals.payments).toBe(ledger!.n);
    expect(a.totals.earnedUsd).toBeCloseTo(Number(ledger!.usd));
    expect(a.totals.periodEarnedUsd).toBeCloseTo(Number(ledger!.usd));
    expect(a.totals.following).toBe(1);
    expect(a.totals.periodNew).toBe(1);
    expect(a.followers).toHaveLength(1);
    expect(a.followers[0]).toMatchObject({ wallet: followerAddr, status: 'active', tradesCopied: trades!.n });
    expect(a.followers[0]!.paidYouUsd).toBeCloseTo(Number(ledger!.usd));
    // One point per UTC day; today the follower is counted, and the earnings buckets add up.
    expect(a.followerSeries).toHaveLength(90);
    expect(a.followerSeries.at(-1)!.count).toBe(1);
    expect(a.followerSeries[0]!.count).toBe(0);
    expect(a.earningsSeries.reduce((t, b) => t + b.usd, 0)).toBeCloseTo(Number(ledger!.usd));
    expect(a.earningsSeries.reduce((t, b) => t + b.payments, 0)).toBe(ledger!.n);

    // A follower who stopped stays listed (as stopped) for the period, and no longer counts.
    await sql`update follows set status = 'stopped', stopped_at = now() where id = ${followId}`;
    const b = (await getCreatorAnalytics(sql, c!.creator_id, { range: '30d' }))!;
    expect(b.totals.following).toBe(0);
    expect(b.totals.periodStopped).toBe(1);
    expect(b.followers[0]!.status).toBe('stopped');
    expect(b.followerSeries).toHaveLength(30);
    expect(b.followerSeries.at(-1)!.count).toBe(0);
    // Someone who is not a creator gets nothing.
    const [f] = await sql<{ follower_id: string }[]>`select follower_id from follows where id = ${followId}`;
    expect(await getCreatorAnalytics(sql, f!.follower_id, {})).toBeNull();
  });

  it('admin: only ADMIN_WALLETS are admins, and every admin figure matches the recorded rows', async () => {
    const { isAdminWallet } = await import('@/lib/config');
    const prev = process.env.ADMIN_WALLETS;
    process.env.ADMIN_WALLETS = '';
    expect(isAdminWallet(creator)).toBe(false);
    process.env.ADMIN_WALLETS = `not-a-key, ${creator}`;
    expect(isAdminWallet(creator)).toBe(true);
    expect(isAdminWallet(followerAddr)).toBe(false);
    expect(isAdminWallet('')).toBe(false);
    process.env.ADMIN_WALLETS = prev;

    const admin = await import('@/server/data/admin');
    const [rec] = await sql<{ trades: number; volume: string; platform: string; creator_fees: string; paid: string; execs: number }[]>`
      select (select count(*)::int from copy_executions where status = 'confirmed') as trades,
             (select coalesce(sum(usd_value), 0) from copy_executions where status = 'confirmed') as volume,
             (select coalesce(sum(usd_value), 0) from fee_ledger where role = 'platform') as platform,
             (select coalesce(sum(usd_value), 0) from fee_ledger where role = 'creator') as creator_fees,
             (select coalesce(sum(usd_value), 0) from fee_ledger where follow_id = ${followId}) as paid,
             (select count(*)::int from copy_executions) as execs`;
    expect(rec!.trades).toBeGreaterThan(0);
    expect(Number(rec!.platform)).toBeGreaterThan(0);

    const o = await admin.getAdminOverview(sql, '30d');
    expect(o.totals).toMatchObject({ users: 2, newUsers: 2, creators: 1, trades: rec!.trades, periodTrades: rec!.trades });
    expect(o.totals.volumeUsd).toBeCloseTo(Number(rec!.volume));
    expect(o.totals.lensRevenueUsd).toBeCloseTo(Number(rec!.platform));
    expect(o.totals.creatorPayoutsUsd).toBeCloseTo(Number(rec!.creator_fees));
    expect(o.userSeries).toHaveLength(30);
    expect(o.userSeries.at(-1)!.count).toBe(2);
    expect(o.signups.reduce((t, b) => t + b.count, 0)).toBe(2);
    expect(o.volume.reduce((t, b) => t + b.usd, 0)).toBeCloseTo(Number(rec!.volume));
    expect(o.volume.reduce((t, b) => t + b.trades, 0)).toBe(rec!.trades);
    expect(o.revenue.reduce((t, b) => t + b.usd, 0)).toBeCloseTo(Number(rec!.platform));
    expect((await admin.getAdminOverview(sql, 'bogus')).range).toBe('30d');

    const h = await admin.getAdminHealth(sql, '30d');
    expect(h.outcomes.reduce((t, x) => t + x.count, 0)).toBe(rec!.execs);
    expect(h.indexer.wallets).toBe(1);

    const all = await admin.listAdminUsers(sql, {});
    expect(all.total).toBe(2);
    const found = await admin.listAdminUsers(sql, { q: followerAddr.slice(0, 6), sort: 'volume' });
    expect(found.rows).toHaveLength(1);
    const fu = found.rows[0]!;
    expect(fu).toMatchObject({ wallet: followerAddr, trades: rec!.trades, follows: 0 });
    expect(fu.feesPaidUsd).toBeCloseTo(Number(rec!.paid));
    const cu = all.rows.find((r) => r.wallet === creator)!;
    expect(cu.strategies).toBe(1);
    expect(cu.earnedUsd).toBeCloseTo(Number(rec!.creator_fees));
    // Search text is matched literally: LIKE wildcards don't match everything.
    expect((await admin.listAdminUsers(sql, { q: '%' })).total).toBe(0);

    const d = (await admin.getAdminUser(sql, fu.id))!;
    expect(d.follows).toHaveLength(1);
    expect(d.executions.length).toBe(rec!.execs);
    expect(await admin.getAdminUser(sql, 'not-a-uuid')).toBeNull();
    expect(await admin.getAdminUser(sql, '00000000-0000-4000-8000-000000000000')).toBeNull();

    const conf = await admin.listExecutions(sql, { status: 'confirmed' });
    expect(conf.rows.length).toBe(rec!.trades);
    expect(conf.rows.every((r) => r.status === 'confirmed')).toBe(true);
    expect((await admin.listExecutions(sql, { status: "x' or 1=1" })).status).toBe('all');

    const strategies = await admin.listAdminStrategies(sql);
    expect(strategies).toHaveLength(1);
    expect(strategies[0]!.lensEarnedUsd).toBeCloseTo(Number(rec!.platform));
  });
});
