/**
 * In-memory fake Solana chain + Jupiter for integration tests: RPC, quotes, swap
 * instructions, prices and token search. Tests mutate `chain` to steer it.
 */
import bs58 from 'bs58';
import { Keypair, VersionedTransaction } from '@solana/web3.js';
import type { ParsedTxLike } from '@lens/core';

export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const TOKEN = 'Tok1111111111111111111111111111111111111111';
export const JUP = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
export const creator = Keypair.generate().publicKey.toBase58();
export const follower = Keypair.generate();
export const followerAddr = follower.publicKey.toBase58();
export const treasury = Keypair.generate().publicKey.toBase58();

// ---------------- fake chain ----------------
const txs = new Map<string, ParsedTxLike>();
const balances = new Map<string, Map<string, bigint>>(); // wallet -> mint -> raw
export const chain = {
  /** USD per TOKEN; null = no price available. */
  tokenPrice: 10 as number | null,
  nextQuote: { inAmount: 0n, outAmount: 0n, threshold: 0n },
  sent: [] as string[],
  onSend: null as ((sig: string, tx: VersionedTransaction) => void) | null,
  /** When set, a sent transaction lands as failed on-chain. */
  failNext: false,
};
const failed = new Set<string>();
let slot = 1000;

export function setBal(wallet: string, mint: string, amount: bigint) {
  if (!balances.has(wallet)) balances.set(wallet, new Map());
  balances.get(wallet)!.set(mint, amount);
}
export const bal = (wallet: string, mint: string) => balances.get(wallet)?.get(mint) ?? 0n;

/** Record a swap by `wallet`: applies deltas to balances and stores a jsonParsed-like tx. */
export function chainSwap(wallet: string, deltas: Array<[string, bigint, number]>, signature = bs58.encode(Keypair.generate().publicKey.toBytes()).padEnd(88, '1').slice(0, 88)) {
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
      chain.sent.push(sig);
      if (chain.failNext) {
        chain.failNext = false;
        failed.add(sig);
        return sig;
      }
      chain.onSend?.(sig, t);
      return sig;
    }
    case 'getSignatureStatuses':
      {
        const s = (params[0] as string[])[0]!;
        if (failed.has(s)) return { value: [{ confirmationStatus: 'confirmed', err: { InstructionError: [2, { Custom: 6001 }] } }] };
        return { value: [txs.has(s) ? { confirmationStatus: 'confirmed', err: null } : null] };
      }
    default:
      throw new Error(`unmocked rpc ${method}`);
  }
}

export function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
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
        if (id === TOKEN && chain.tokenPrice !== null) p[id] = { usdPrice: chain.tokenPrice };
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
        inAmount: u.searchParams.get('amount'), outAmount: chain.nextQuote.outAmount.toString(), otherAmountThreshold: chain.nextQuote.threshold.toString(),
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

