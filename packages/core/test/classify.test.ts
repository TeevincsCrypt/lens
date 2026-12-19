import { describe, expect, it } from 'vitest';
import { classifyTransaction, type ParsedTxLike, type TokenBalanceLike } from '../src/classify';
import { USDC_MINT, WSOL_MINT } from '../src/assets';

const WALLET = 'Wa11et1111111111111111111111111111111111111';
const POOL = 'Poo11111111111111111111111111111111111111111';
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const JUP = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
const RENT = 2_039_280;

function tb(accountIndex: number, mint: string, owner: string, amount: bigint, decimals = 6): TokenBalanceLike {
  return { accountIndex, mint, owner, uiTokenAmount: { amount: amount.toString(), decimals } };
}

function tx(p: {
  signer?: boolean;
  feePayer?: boolean;
  err?: unknown;
  fee?: number;
  pre: number[];
  post: number[];
  preTok?: TokenBalanceLike[];
  postTok?: TokenBalanceLike[];
  programs?: string[];
  inner?: string[];
}): ParsedTxLike {
  const walletKey = { pubkey: WALLET, signer: p.signer ?? true, writable: true };
  const other = { pubkey: 'Other111111111111111111111111111111111111111', signer: true, writable: true };
  const keys = p.feePayer === false ? [other, walletKey] : [walletKey];
  // account indices: 0 wallet (or other), then token accounts 1..n follow
  while (keys.length < p.pre.length) keys.push({ pubkey: `Acct${keys.length}`, signer: false, writable: true });
  return {
    slot: 100,
    blockTime: 1_700_000_000,
    transaction: {
      signatures: ['sig1'],
      message: { accountKeys: keys, instructions: (p.programs ?? [JUP]).map((programId) => ({ programId })) },
    },
    meta: {
      err: p.err ?? null,
      fee: p.fee ?? 5000,
      preBalances: p.pre,
      postBalances: p.post,
      preTokenBalances: p.preTok ?? [],
      postTokenBalances: p.postTok ?? [],
      innerInstructions: p.inner ? [{ instructions: p.inner.map((programId) => ({ programId })) }] : [],
    },
  };
}

describe('classifyTransaction', () => {
  it('detects a SOL → token buy and nets out new-ATA rent and fee', () => {
    // Wallet spends 1 SOL + rent for a new BONK ATA + 5000 fee.
    const t = tx({
      pre: [10_000_000_000, 0],
      post: [10_000_000_000 - 1_000_000_000 - RENT - 5000, RENT],
      preTok: [],
      postTok: [tb(1, BONK, WALLET, 5_000_000_000n, 5)],
    });
    const c = classifyTransaction(t, WALLET);
    expect(c.result.kind).toBe('swap');
    if (c.result.kind !== 'swap') throw new Error();
    expect(c.result.side).toBe('buy');
    expect(c.result.input).toEqual({ mint: 'SOL', amount: 1_000_000_000n, decimals: 9 });
    expect(c.result.output).toEqual({ mint: BONK, amount: 5_000_000_000n, decimals: 5 });
    expect(c.result.venue).toBe('jupiter');
    expect(c.result.feeLamports).toBe(5000n);
  });

  it('detects a token → USDC sell', () => {
    const t = tx({
      pre: [1_000_000_000, RENT, RENT],
      post: [1_000_000_000 - 5000, RENT, RENT],
      preTok: [tb(1, BONK, WALLET, 5_000_000_000n, 5), tb(2, USDC_MINT, WALLET, 0n)],
      postTok: [tb(1, BONK, WALLET, 0n, 5), tb(2, USDC_MINT, WALLET, 120_000_000n)],
    });
    const c = classifyTransaction(t, WALLET);
    expect(c.result.kind).toBe('swap');
    if (c.result.kind !== 'swap') throw new Error();
    expect(c.result.side).toBe('sell');
    expect(c.result.input.mint).toBe(BONK);
    expect(c.result.output).toEqual({ mint: USDC_MINT, amount: 120_000_000n, decimals: 6 });
  });

  it('merges persistent wSOL account lamports into SOL without double counting', () => {
    // Wallet holds 2 wSOL in an ATA and swaps all of it for BONK; ATA stays open (rent only).
    const t = tx({
      pre: [500_000_000, RENT + 2_000_000_000, 0],
      post: [500_000_000 - 5000 - RENT, RENT, RENT],
      preTok: [tb(1, WSOL_MINT, WALLET, 2_000_000_000n, 9)],
      postTok: [tb(1, WSOL_MINT, WALLET, 0n, 9), tb(2, BONK, WALLET, 9n, 5)],
    });
    const c = classifyTransaction(t, WALLET);
    if (c.result.kind !== 'swap') throw new Error(c.result.kind);
    expect(c.result.input).toEqual({ mint: 'SOL', amount: 2_000_000_000n, decimals: 9 });
  });

  it('treats a small SOL spend alongside token→token as tips', () => {
    const t = tx({
      pre: [1_000_000_000, RENT, RENT],
      post: [1_000_000_000 - 5000 - 1_000_000, RENT, RENT], // 0.001 SOL Jito tip
      preTok: [tb(1, BONK, WALLET, 100n, 5), tb(2, USDC_MINT, WALLET, 0n)],
      postTok: [tb(1, BONK, WALLET, 0n, 5), tb(2, USDC_MINT, WALLET, 10n)],
    });
    const c = classifyTransaction(t, WALLET);
    if (c.result.kind !== 'swap') throw new Error(c.result.kind);
    expect(c.result.input.mint).toBe(BONK);
  });

  it('flags failed transactions', () => {
    const c = classifyTransaction(tx({ err: { InstructionError: [0, 'Custom'] }, pre: [1], post: [1] }), WALLET);
    expect(c.result.kind).toBe('failed');
  });

  it('never treats a non-signer balance change as a swap', () => {
    const t = tx({
      feePayer: false,
      signer: false,
      pre: [0, 1_000_000_000],
      post: [0, 1_000_000_000],
      preTok: [],
      postTok: [tb(2, BONK, WALLET, 500n, 5)],
    });
    t.meta!.preBalances.push(0);
    t.meta!.postBalances.push(0);
    const c = classifyTransaction(t, WALLET);
    expect(c.result.kind).toBe('transfer_in');
  });

  it('classifies a plain SOL send as transfer_out', () => {
    const c = classifyTransaction(
      tx({ pre: [2_000_000_000], post: [1_000_000_000 - 5000], programs: ['11111111111111111111111111111111'] }),
      WALLET,
    );
    expect(c.result.kind).toBe('transfer_out');
  });

  it('rejects one-in/one-out with no known swap program', () => {
    const t = tx({
      pre: [10_000_000_000, 0],
      post: [9_000_000_000 - RENT - 5000, RENT],
      postTok: [tb(1, BONK, WALLET, 1n, 5)],
      programs: ['Unknown111111111111111111111111111111111111'],
    });
    const c = classifyTransaction(t, WALLET);
    expect(c.result).toMatchObject({ kind: 'unsupported', reason: 'no_known_swap_program' });
  });

  it('accepts a known swap program found only in inner instructions', () => {
    const t = tx({
      pre: [10_000_000_000, 0],
      post: [9_000_000_000 - RENT - 5000, RENT],
      postTok: [tb(1, BONK, WALLET, 1n, 5)],
      programs: ['Router1111111111111111111111111111111111111'],
      inner: ['whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc'],
    });
    const c = classifyTransaction(t, WALLET);
    expect(c.result).toMatchObject({ kind: 'swap', venue: 'orca' });
  });

  it('marks LP-style deposits (two out, one in) unsupported', () => {
    const LP = 'LPmint1111111111111111111111111111111111111';
    const t = tx({
      pre: [10_000_000_000, RENT, RENT, 0],
      post: [8_000_000_000 - 5000, RENT, RENT, RENT],
      preTok: [tb(1, BONK, WALLET, 100n, 5), tb(2, USDC_MINT, WALLET, 0n)],
      postTok: [tb(1, BONK, WALLET, 0n, 5), tb(2, USDC_MINT, WALLET, 0n), tb(3, LP, WALLET, 7n)],
    });
    t.meta!.postBalances[0] = 8_000_000_000 - 5000 - RENT;
    const c = classifyTransaction(t, WALLET);
    expect(c.result.kind).toBe('unsupported');
  });

  it('ignores token balances belonging to other owners (e.g. pool vaults)', () => {
    const t = tx({
      pre: [10_000_000_000, 0, RENT],
      post: [9_000_000_000 - RENT - 5000, RENT, RENT],
      preTok: [tb(2, BONK, POOL, 1_000n, 5)],
      postTok: [tb(1, BONK, WALLET, 10n, 5), tb(2, BONK, POOL, 990n, 5)],
    });
    const c = classifyTransaction(t, WALLET);
    if (c.result.kind !== 'swap') throw new Error(c.result.kind);
    expect(c.result.output.amount).toBe(10n);
  });
});
