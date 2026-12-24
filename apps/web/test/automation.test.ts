/**
 * LENS Risk, Exit and Intent end to end against a real Postgres, with Solana RPC and
 * Jupiter replaced by the in-memory fake chain. Run with TEST_DATABASE_URL set.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Keypair, VersionedTransaction } from '@solana/web3.js';
import { DEFAULT_ACCOUNT_RULES, type AccountRiskRules } from '@lens/core';
import { TOKEN, USDC, chain, fakeFetch, setBal } from './fake-chain';

const url = process.env.TEST_DATABASE_URL;
const trader = Keypair.generate();
const wallet = trader.publicKey.toBase58();

describe.skipIf(!url)('risk, exits and intents (integration)', () => {
  type Sql = import('@lens/db').Sql;
  let sql: Sql;
  let userId: string;
  let m: {
    build: typeof import('@/server/copy/build');
    submit: typeof import('@/server/copy/submit');
    monitor: typeof import('@/server/automation/monitor');
    manage: typeof import('@/server/automation/manage');
    risk: typeof import('@/server/risk/service');
    approvals: typeof import('@/server/solana/approvals');
    market: typeof import('@/server/market');
  };

  beforeAll(async () => {
    process.env.SOLANA_RPC_URL = 'http://rpc.test';
    process.env.JUPITER_API_URL = 'http://jup.test';
    process.env.PYTH_BENCHMARKS_URL = 'http://pyth.test';
    globalThis.fetch = fakeFetch as typeof fetch;
    const { getSql, upsertUserByWallet } = await import('@lens/db');
    const { migrate } = await import('@lens/db/migrate');
    sql = getSql(url!);
    await sql.unsafe('drop schema public cascade; create schema public;');
    await migrate(url!, () => {});
    m = {
      build: await import('@/server/copy/build'),
      submit: await import('@/server/copy/submit'),
      monitor: await import('@/server/automation/monitor'),
      manage: await import('@/server/automation/manage'),
      risk: await import('@/server/risk/service'),
      approvals: await import('@/server/solana/approvals'),
      market: await import('@/server/market'),
    };
    userId = (await upsertUserByWallet(sql, wallet)).id;
    await sql`insert into tokens (mint, symbol, decimals, is_supported, liquidity_usd) values
              (${USDC}, 'USDC', 6, true, null), (${TOKEN}, 'TOK', 6, true, 2000000) on conflict (mint) do nothing`;
    setBal(wallet, USDC, 1_000_000_000n);
  });

  afterAll(async () => {
    const { closeSql } = await import('@lens/db');
    await closeSql();
  });

  beforeEach(() => m.market.clearPriceCache());

  const executions = (where = sql`true`) =>
    sql<{ id: string; status: string; source: string; trigger_key: string | null; skip_reason: string | null; error_code: string | null; planned_in_amount: string | null }[]>`
      select id, status, source, trigger_key, skip_reason, error_code, planned_in_amount from copy_executions where ${where} order by created_at`;
  const awaiting = () => executions(sql`status = 'awaiting_signature'`);

  async function price(p: number | null) {
    chain.tokenPrice = p;
    m.market.clearPriceCache();
  }

  async function signAndSubmit(executionId: string, deltas: Array<[string, bigint, number]>, opts: { fail?: boolean } = {}) {
    const { transaction } = await m.build.buildCopyTransaction(sql, executionId, wallet);
    const tx = VersionedTransaction.deserialize(Buffer.from(transaction, 'base64'));
    tx.sign([trader]);
    const { chainSwap } = await import('./fake-chain');
    chain.failNext = !!opts.fail;
    chain.onSend = (sig) => chainSwap(wallet, deltas, sig);
    return m.submit.submitSignedCopy(sql, executionId, wallet, Buffer.from(tx.serialize()).toString('base64'));
  }

  async function setProfile(rules: Partial<AccountRiskRules>, capital = 1000) {
    await sql`delete from risk_profiles where user_id = ${userId}`;
    const [p] = await sql<{ id: string }[]>`
      insert into risk_profiles (user_id, name, trading_capital_usd, rules)
      values (${userId}, 'test', ${capital}, ${sql.json({ ...DEFAULT_ACCOUNT_RULES, ...rules } as never)}) returning id`;
    await m.risk.getControls(sql, userId);
    await sql`update trading_controls set active_profile_id = ${p!.id}, peak_equity_usd = null where user_id = ${userId}`;
  }

  it('fires a price intent once, books the buy to an own position with no fee', async () => {
    await price(10);
    const id = await m.manage.createIntent(sql, userId, wallet, {
      side: 'buy', mint: TOKEN, quoteMint: USDC, amountUsd: 50, sellPct: null, trigger: { type: 'price', op: 'lte', value: 9 },
      conditions: {}, maxSlippageBps: 100, maxRuns: null, expiresAt: null,
    });
    expect((await m.monitor.runMonitor(sql)).triggered).toBe(0);

    await price(9);
    expect((await m.monitor.runMonitor(sql)).triggered).toBe(1);
    // A second pass, or a concurrent one, can't create another trade for the same trigger.
    await Promise.all([m.monitor.runMonitor(sql), m.monitor.runMonitor(sql, { userId })]);
    const pending = await awaiting();
    expect(pending).toHaveLength(1);
    expect(pending[0]!.source).toBe('intent');

    chain.nextQuote = { inAmount: 50_000_000n, outAmount: 5_500_000n, threshold: 5_445_000n };
    const res = await signAndSubmit(pending[0]!.id, [[USDC, -50_000_000n, 6], [TOKEN, 5_500_000n, 6]]);
    expect(res.status).toBe('confirmed');

    const [pos] = await sql<{ quantity: string; cost_basis_usd: string; cost_source: string }[]>`
      select quantity, cost_basis_usd, cost_source from own_positions where user_id = ${userId} and mint = ${TOKEN}`;
    expect(pos!.quantity).toBe('5500000');
    expect(Number(pos!.cost_basis_usd)).toBeCloseTo(50);
    expect(pos!.cost_source).toBe('lens');
    const [i] = await sql<{ status: string; runs_done: number }[]>`select status, runs_done from intents where id = ${id}`;
    expect(i).toEqual({ status: 'completed', runs_done: 1 });
    expect(await sql`select 1 from fee_ledger`).toHaveLength(0);
  });

  it('triggers a stop loss, closes the position and cancels the sibling take profit', async () => {
    const sl = await m.manage.createExitRule(sql, userId, { followId: null, mint: TOKEN, config: { kind: 'stop_loss', trigger: { type: 'pct', value: 0.2 }, sellPct: 1 }, outputMint: USDC, maxSlippageBps: null });
    const tp = await m.manage.createExitRule(sql, userId, { followId: null, mint: TOKEN, config: { kind: 'take_profit', trigger: { type: 'pct', value: 0.5 }, sellPct: 1 }, outputMint: USDC, maxSlippageBps: null });
    // Entry ≈ $9.09: stop at ≈ $7.27.
    await price(8);
    expect((await m.monitor.runMonitor(sql)).triggered).toBe(0);
    await price(7);
    expect((await m.monitor.runMonitor(sql)).triggered).toBe(1);
    await m.monitor.runMonitor(sql);
    const pending = await awaiting();
    expect(pending).toHaveLength(1);
    expect(pending[0]!.planned_in_amount).toBe('5500000');

    chain.nextQuote = { inAmount: 5_500_000n, outAmount: 38_500_000n, threshold: 38_000_000n };
    expect((await signAndSubmit(pending[0]!.id, [[TOKEN, -5_500_000n, 6], [USDC, 38_500_000n, 6]])).status).toBe('confirmed');

    const [pos] = await sql<{ quantity: string; realized_pnl_usd: string }[]>`select quantity, realized_pnl_usd from own_positions where user_id = ${userId} and mint = ${TOKEN}`;
    expect(pos!.quantity).toBe('0');
    expect(Number(pos!.realized_pnl_usd)).toBeCloseTo(38.5 - 50);
    const rules = await sql<{ id: string; status: string }[]>`select id, status from exit_rules order by created_at`;
    expect(rules.find((r) => r.id === sl)!.status).toBe('completed');
    expect(rules.find((r) => r.id === tp)!.status).toBe('cancelled');
    const [day] = await sql<{ realized_pnl_usd: string }[]>`select realized_pnl_usd from user_daily_pnl where user_id = ${userId}`;
    expect(Number(day!.realized_pnl_usd)).toBeCloseTo(-11.5);
    expect(await sql`select 1 from fee_ledger`).toHaveLength(0);
  });

  it('pause blocks intents but not exits; stop blocks exits; resume re-arms', async () => {
    setBal(wallet, TOKEN, 10_000_000n);
    await m.manage.importHolding(sql, userId, wallet, { mint: TOKEN, entryPriceUsd: 10 });
    await price(7);
    const rule = await m.manage.createExitRule(sql, userId, { followId: null, mint: TOKEN, config: { kind: 'take_profit', trigger: { type: 'price', value: 5 }, sellPct: 0.5 }, outputMint: USDC, maxSlippageBps: null });
    const intent = await m.manage.createIntent(sql, userId, wallet, {
      side: 'buy', mint: TOKEN, quoteMint: USDC, amountUsd: 20, sellPct: null, trigger: { type: 'price', op: 'gte', value: 1 },
      conditions: {}, maxSlippageBps: 100, maxRuns: null, expiresAt: null,
    });

    await m.risk.setTradingStatus(sql, userId, 'paused', 'paused_by_user', 'user');
    expect((await m.monitor.runMonitor(sql)).triggered).toBe(1);
    let pending = await awaiting();
    expect(pending.map((p) => p.source)).toEqual(['exit']);

    // Stop cancels the waiting exit; it isn't counted as a failed attempt.
    await m.risk.setTradingStatus(sql, userId, 'stopped', 'stopped_by_user', 'user');
    expect(await awaiting()).toHaveLength(0);
    expect((await m.monitor.runMonitor(sql)).triggered).toBe(0);
    const [r1] = await sql<{ status: string; attempts: number; last_error: string | null }[]>`select status, attempts, last_error from exit_rules where id = ${rule}`;
    expect(r1).toEqual({ status: 'active', attempts: 0, last_error: 'trading_stopped' });

    // A manual close still works while stopped.
    const close = await m.manage.closePosition(sql, userId, { followId: null, mint: TOKEN, pct: 1, outputMint: USDC });
    expect(close).toBeTruthy();
    await sql`update copy_executions set status = 'expired', error_code = 'cancelled' where id = ${close}`;

    await m.risk.setTradingStatus(sql, userId, 'active', null, 'user');
    expect((await m.monitor.runMonitor(sql)).triggered).toBe(2);
    pending = await awaiting();
    expect(pending.map((p) => p.source).sort()).toEqual(['exit', 'intent']);
    await m.manage.updateExitRule(sql, userId, rule, 'cancel');
    await m.manage.cancelIntent(sql, userId, intent);
    expect(await awaiting()).toHaveLength(0);
  });

  it('re-arms a failed exit and disables it after three failed attempts', async () => {
    await m.monitor.runMonitor(sql); // settle the cancellations above
    await price(7);
    const rule = await m.manage.createExitRule(sql, userId, { followId: null, mint: TOKEN, config: { kind: 'take_profit', trigger: { type: 'price', value: 5 }, sellPct: 0.1 }, outputMint: USDC, maxSlippageBps: null });
    chain.nextQuote = { inAmount: 1_000_000n, outAmount: 7_000_000n, threshold: 6_900_000n };
    for (let attempt = 1; attempt <= 3; attempt++) {
      expect((await m.monitor.runMonitor(sql)).triggered).toBe(1);
      const [p] = await awaiting();
      expect(p!.trigger_key).toBe(`tp#a${attempt - 1}`);
      expect((await signAndSubmit(p!.id, [], { fail: true })).status).toBe('failed');
      const [r] = await sql<{ status: string; attempts: number }[]>`select status, attempts from exit_rules where id = ${rule}`;
      expect(r).toEqual({ status: attempt < 3 ? 'active' : 'failed', attempts: attempt });
    }
    expect((await m.monitor.runMonitor(sql)).triggered).toBe(0);
    const [n] = await sql<{ n: number }[]>`select count(*)::int as n from notifications where user_id = ${userId} and kind = 'exit_failed'`;
    expect(n!.n).toBe(1);
  });

  it('skips a trade whose price impact exceeds the account slippage limit and logs it', async () => {
    await setProfile({ maxSlippageBps: { enabled: true, value: 5 } }); // fake quotes carry 10 bps impact
    await price(7);
    await m.manage.createIntent(sql, userId, wallet, {
      side: 'buy', mint: TOKEN, quoteMint: USDC, amountUsd: 10, sellPct: null, trigger: { type: 'price', op: 'gte', value: 1 },
      conditions: {}, maxSlippageBps: 300, maxRuns: null, expiresAt: null,
    });
    await m.monitor.runMonitor(sql);
    const [p] = await awaiting();
    chain.nextQuote = { inAmount: 10_000_000n, outAmount: 1_400_000n, threshold: 1_390_000n };
    await expect(m.build.buildCopyTransaction(sql, p!.id, wallet)).rejects.toMatchObject({ code: 'price_impact' });
    const [ex] = await executions(sql`id = ${p!.id}`);
    expect(ex).toMatchObject({ status: 'skipped', skip_reason: 'price_impact' });
    expect(await sql`select 1 from risk_events where user_id = ${userId} and rule = 'price_impact' and action = 'blocked'`).toHaveLength(1);
    await sql`update intents set status = 'cancelled' where user_id = ${userId} and status in ('active', 'triggered')`;
  });

  it('blocks a buy above the account max trade size at creation and at execution', async () => {
    await setProfile({ maxTradeUsd: { enabled: true, value: 25 } });
    await expect(
      m.manage.createIntent(sql, userId, wallet, {
        side: 'buy', mint: TOKEN, quoteMint: USDC, amountUsd: 40, sellPct: null, trigger: { type: 'price', op: 'gte', value: 1 },
        conditions: {}, maxSlippageBps: 100, maxRuns: null, expiresAt: null,
      }),
    ).rejects.toMatchObject({ code: 'account_max_trade' });
    // The limit tightened after an intent was created: the monitor refuses to fire it.
    await setProfile({ maxTradeUsd: { enabled: true, value: 100 } });
    const id = await m.manage.createIntent(sql, userId, wallet, {
      side: 'buy', mint: TOKEN, quoteMint: USDC, amountUsd: 40, sellPct: null, trigger: { type: 'price', op: 'gte', value: 1 },
      conditions: {}, maxSlippageBps: 100, maxRuns: null, expiresAt: null,
    });
    await setProfile({ maxTradeUsd: { enabled: true, value: 25 } });
    const report = await m.monitor.runMonitor(sql);
    expect(report.triggered).toBe(0);
    expect(report.blocked).toBe(1);
    const [i] = await sql<{ status: string; last_error: string | null }[]>`select status, last_error from intents where id = ${id}`;
    expect(i).toEqual({ status: 'active', last_error: 'account_max_trade' });
    await m.manage.cancelIntent(sql, userId, id);
  });

  it('pauses trading automatically when the daily loss limit is reached', async () => {
    // Realized −11.5 today (stop loss above) + unrealized drop since the day's first snapshot.
    await setProfile({ dailyLossUsd: { enabled: true, value: 10 }, maxTradeUsd: { enabled: true, value: 100 } });
    await price(7);
    const id = await m.manage.createIntent(sql, userId, wallet, {
      side: 'buy', mint: TOKEN, quoteMint: USDC, amountUsd: 10, sellPct: null, trigger: { type: 'price', op: 'gte', value: 1 },
      conditions: {}, maxSlippageBps: 100, maxRuns: null, expiresAt: null,
    });
    const report = await m.monitor.runMonitor(sql);
    expect(report.triggered).toBe(0);
    const c = await m.risk.getControls(sql, userId);
    expect(c.status).toBe('paused');
    expect(c.statusReason).toMatch(/^account_daily_loss/);
    expect(await sql`select 1 from risk_events where user_id = ${userId} and action = 'paused' and rule like 'account_daily_loss%'`).toHaveLength(1);
    await m.manage.cancelIntent(sql, userId, id);
    await m.risk.setTradingStatus(sql, userId, 'active', null, 'user');
    await sql`delete from risk_profiles where user_id = ${userId}`;
  });

  it('schedules recurring runs and expires intents', async () => {
    await price(7);
    const rec = await m.manage.createIntent(sql, userId, wallet, {
      side: 'buy', mint: TOKEN, quoteMint: USDC, amountUsd: 5, sellPct: null,
      trigger: { type: 'recurring', every: 'day', time: '09:00', timeZone: 'UTC' }, conditions: {}, maxSlippageBps: 100, maxRuns: 2, expiresAt: null,
    });
    // Make the first run due now.
    await sql`update intents set next_run_at = now() - interval '1 second' where id = ${rec}`;
    expect((await m.monitor.runMonitor(sql)).triggered).toBe(1);
    const [p] = await awaiting();
    chain.nextQuote = { inAmount: 5_000_000n, outAmount: 700_000n, threshold: 690_000n };
    expect((await signAndSubmit(p!.id, [[USDC, -5_000_000n, 6], [TOKEN, 700_000n, 6]])).status).toBe('confirmed');
    const [i] = await sql<{ status: string; runs_done: number; next_run_at: Date }[]>`select status, runs_done, next_run_at from intents where id = ${rec}`;
    expect(i!.status).toBe('active');
    expect(i!.runs_done).toBe(1);
    expect(i!.next_run_at.getUTCHours()).toBe(9);
    expect(i!.next_run_at.getTime()).toBeGreaterThan(Date.now());
    expect((await m.monitor.runMonitor(sql)).triggered).toBe(0); // not due yet

    const exp = await m.manage.createIntent(sql, userId, wallet, {
      side: 'buy', mint: TOKEN, quoteMint: USDC, amountUsd: 5, sellPct: null, trigger: { type: 'price', op: 'lte', value: 1 },
      conditions: {}, maxSlippageBps: 100, maxRuns: null, expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    await sql`update intents set expires_at = now() - interval '1 second' where id = ${exp}`;
    expect((await m.monitor.runMonitor(sql)).expired).toBe(1);
    const [e] = await sql<{ status: string }[]>`select status from intents where id = ${exp}`;
    expect(e!.status).toBe('expired');
    await m.manage.cancelIntent(sql, userId, rec);
  });

  it('never fires on a missing price', async () => {
    await price(null);
    const rule = await m.manage.createExitRule(sql, userId, { followId: null, mint: TOKEN, config: { kind: 'stop_loss', trigger: { type: 'price', value: 100 }, sellPct: 1 }, outputMint: USDC, maxSlippageBps: null });
    expect((await m.monitor.runMonitor(sql)).triggered).toBe(0);
    const [r] = await sql<{ last_error: string | null }[]>`select last_error from exit_rules where id = ${rule}`;
    expect(r!.last_error).toBe('no_price');
    await m.manage.updateExitRule(sql, userId, rule, 'cancel');
  });

  it('refuses intents and sells for tokens the wallet does not hold', async () => {
    setBal(wallet, TOKEN, 0n);
    await expect(
      m.manage.createIntent(sql, userId, wallet, {
        side: 'sell', mint: TOKEN, quoteMint: USDC, amountUsd: null, sellPct: 1, trigger: { type: 'price', op: 'gte', value: 100 },
        conditions: {}, maxSlippageBps: 100, maxRuns: null, expiresAt: null,
      }),
    ).rejects.toMatchObject({ code: 'no_balance' });
  });

  it('only broadcasts revoke transactions that contain nothing but revokes for the signer', async () => {
    const { buildRevokeTransaction, isRevokeOnly } = m.approvals;
    const acct = Keypair.generate().publicKey.toBase58();
    // buildRevokeTransaction re-reads approvals on chain; craft the message directly instead.
    const { revokeIx } = m.approvals;
    const { PublicKey, TransactionMessage, SystemProgram } = await import('@solana/web3.js');
    const owner = new PublicKey(wallet);
    const ok = new TransactionMessage({ payerKey: owner, recentBlockhash: Keypair.generate().publicKey.toBase58(), instructions: [revokeIx(acct, wallet, 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')] }).compileToV0Message();
    expect(isRevokeOnly(ok, wallet)).toBe(true);
    const sneaky = new TransactionMessage({
      payerKey: owner, recentBlockhash: Keypair.generate().publicKey.toBase58(),
      instructions: [revokeIx(acct, wallet, 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'), SystemProgram.transfer({ fromPubkey: owner, toPubkey: Keypair.generate().publicKey, lamports: 1 })],
    }).compileToV0Message();
    expect(isRevokeOnly(sneaky, wallet)).toBe(false);
    expect(isRevokeOnly(ok, Keypair.generate().publicKey.toBase58())).toBe(false);
    expect(typeof buildRevokeTransaction).toBe('function');
  });
});
