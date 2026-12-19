import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import postgres from 'postgres';
import { migrate } from '../src/migrate';
import {
  SlugTakenError,
  WalletAlreadyListedError,
  consumeNonce,
  createNonce,
  createStrategy,
  getStrategyBySlug,
  listPublicStrategies,
  upsertUserByWallet,
} from '../src/queries';
import type { Sql } from '../src/client';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('database (integration)', () => {
  let sql: Sql;

  beforeAll(async () => {
    const admin = postgres(url!, { max: 1, onnotice: () => {} });
    await admin.unsafe('drop schema public cascade; create schema public;');
    await admin.end();
    await migrate(url!, () => {});
    sql = postgres(url!, { max: 2, onnotice: () => {} }) as unknown as Sql;
  });

  afterAll(async () => {
    await sql?.end();
  });

  it('migrations are idempotent', async () => {
    expect(await migrate(url!, () => {})).toEqual([]);
  });

  it('nonces are single-use, wallet-bound and expire', async () => {
    await createNonce(sql, 'n1', 'WalletA', 300);
    expect(await consumeNonce(sql, 'n1', 'WalletB')).toBe(false);
    expect(await consumeNonce(sql, 'n1', 'WalletA')).toBe(true);
    expect(await consumeNonce(sql, 'n1', 'WalletA')).toBe(false);
    await createNonce(sql, 'n2', 'WalletA', -1);
    expect(await consumeNonce(sql, 'n2', 'WalletA')).toBe(false);
  });

  it('creates strategies and enforces slug and wallet uniqueness', async () => {
    const u = await upsertUserByWallet(sql, 'CreatorWallet1');
    const again = await upsertUserByWallet(sql, 'CreatorWallet1');
    expect(again.id).toBe(u.id);

    const s = await createStrategy(sql, {
      creatorId: u.id,
      slug: 'steady-rotation',
      name: 'Steady Rotation',
      description: 'test',
      style: 'swing',
      walletAddress: 'CreatorWallet1',
    });
    expect(s.slug).toBe('steady-rotation');

    await expect(
      createStrategy(sql, {
        creatorId: u.id,
        slug: 'steady-rotation',
        name: 'Dup',
        description: '',
        style: 'swing',
        walletAddress: 'Other',
      }),
    ).rejects.toBeInstanceOf(SlugTakenError);
    await expect(
      createStrategy(sql, {
        creatorId: u.id,
        slug: 'another-one',
        name: 'Dup wallet',
        description: '',
        style: 'swing',
        walletAddress: 'CreatorWallet1',
      }),
    ).rejects.toBeInstanceOf(WalletAlreadyListedError);

    const row = await getStrategyBySlug(sql, 'steady-rotation');
    expect(row).toMatchObject({ verification: 'ownership_verified', follower_count: 0, trade_count: null });
    expect((await listPublicStrategies(sql)).map((r) => r.slug)).toContain('steady-rotation');
  });

  it('rejects an invalid slug at the database level', async () => {
    const u = await upsertUserByWallet(sql, 'CreatorWallet2');
    await expect(
      createStrategy(sql, {
        creatorId: u.id,
        slug: 'Bad Slug!',
        name: 'Bad',
        description: '',
        style: 'other',
        walletAddress: 'CreatorWallet2',
      }),
    ).rejects.toThrow();
  });

  it('allows one live follow per pair and one execution per signal/follow', async () => {
    const creator = await upsertUserByWallet(sql, 'CreatorWallet3');
    const follower = await upsertUserByWallet(sql, 'FollowerWallet1');
    const s = await createStrategy(sql, {
      creatorId: creator.id,
      slug: 'idem-test',
      name: 'Idempotency',
      description: '',
      style: 'other',
      walletAddress: 'CreatorWallet3',
    });
    const [f] = await sql<{ id: string }[]>`
      insert into follows (follower_id, strategy_id, allocation_usd)
      values (${follower.id}, ${s.id}, 500) returning id`;
    await expect(
      sql`insert into follows (follower_id, strategy_id, allocation_usd) values (${follower.id}, ${s.id}, 100)`,
    ).rejects.toThrow(/follows_live_uidx/);

    const insertSwap = () => sql<{ id: string }[]>`
      insert into swaps (signature, wallet_address, slot, block_time, input_mint, input_amount, output_mint, output_amount, side)
      values ('sigX', 'CreatorWallet3', 1, now(), 'SOL', 1000, 'TOKEN', 5000, 'buy')
      on conflict do nothing returning id`;
    const [sw] = await insertSwap();
    // Duplicate webhook delivery of the same swap is a no-op.
    expect(await insertSwap()).toHaveLength(0);

    const [sig] = await sql<{ id: string }[]>`
      insert into copy_signals (strategy_id, swap_id, side, input_mint, output_mint, chain_time)
      values (${s.id}, ${sw!.id}, 'buy', 'SOL', 'TOKEN', now()) returning id`;
    const insertExec = () => sql`
      insert into copy_executions (signal_id, follow_id, input_mint, output_mint)
      values (${sig!.id}, ${f!.id}, 'SOL', 'TOKEN') on conflict do nothing returning id`;
    expect(await insertExec()).toHaveLength(1);
    expect(await insertExec()).toHaveLength(0);
  });

  it('enforces risk setting sanity checks', async () => {
    const [f] = await sql<{ id: string }[]>`select id from follows limit 1`;
    await expect(
      sql`insert into risk_settings (follow_id, max_trade_usd, min_trade_usd) values (${f!.id}, 10, 20)`,
    ).rejects.toThrow();
    await expect(
      sql`insert into risk_settings (follow_id, max_trade_usd, max_slippage_bps) values (${f!.id}, 10, 0)`,
    ).rejects.toThrow();
  });
});
