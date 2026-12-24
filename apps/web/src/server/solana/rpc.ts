import 'server-only';
import { rpcUrl } from '@/lib/config';
import type { ParsedTxLike } from '@lens/core';

export class RpcError extends Error {
  constructor(message: string, readonly code?: number) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** JSON-RPC call with retry on rate limits and transient errors. */
export async function rpc<T>(method: string, params: unknown[], attempts = 4): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(rpcUrl(), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        cache: 'no-store',
      });
      if (res.status === 429 || res.status >= 500) throw new RpcError(`rpc ${method} http ${res.status}`, res.status);
      const body = (await res.json()) as { result?: T; error?: { code: number; message: string } };
      if (body.error) throw new RpcError(`rpc ${method}: ${body.error.message}`, body.error.code);
      return body.result as T;
    } catch (err) {
      last = err;
      const code = err instanceof RpcError ? err.code : undefined;
      const retryable = code === undefined || code === 429 || (code >= 500 && code < 600) || code === -32005 || code === -32004;
      if (!retryable || i === attempts - 1) break;
      await sleep(400 * 2 ** i);
    }
  }
  throw last instanceof Error ? last : new RpcError(String(last));
}

export interface SignatureInfo {
  signature: string;
  slot: number;
  blockTime: number | null;
  err: unknown;
}

export function getSignaturesForAddress(address: string, opts: { before?: string; until?: string; limit?: number } = {}) {
  return rpc<SignatureInfo[]>('getSignaturesForAddress', [address, { limit: 1000, commitment: 'confirmed', ...opts }]);
}

export function getParsedTransaction(signature: string) {
  return rpc<ParsedTxLike | null>('getTransaction', [
    signature,
    { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' },
  ]);
}

export async function getSolBalance(owner: string): Promise<bigint> {
  const r = await rpc<{ value: number }>('getBalance', [owner, { commitment: 'confirmed' }]);
  return BigInt(r.value);
}

export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

export interface TokenHolding {
  mint: string;
  amount: bigint;
  decimals: number;
  account: string;
  program: string;
}

/** All SPL token balances of a wallet (both token programs), aggregated per mint. */
export async function getTokenHoldings(owner: string): Promise<TokenHolding[]> {
  type R = {
    value: Array<{
      pubkey: string;
      account: { data: { parsed: { info: { mint: string; tokenAmount: { amount: string; decimals: number } } } } };
    }>;
  };
  const out = new Map<string, TokenHolding>();
  for (const programId of [TOKEN_PROGRAM, TOKEN_2022_PROGRAM]) {
    const r = await rpc<R>('getTokenAccountsByOwner', [owner, { programId }, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
    for (const a of r.value) {
      const info = a.account.data.parsed.info;
      const amount = BigInt(info.tokenAmount.amount);
      const cur = out.get(info.mint);
      if (cur) cur.amount += amount;
      else out.set(info.mint, { mint: info.mint, amount, decimals: info.tokenAmount.decimals, account: a.pubkey, program: programId });
    }
  }
  return [...out.values()];
}

export async function accountExists(address: string): Promise<boolean> {
  const r = await rpc<{ value: unknown | null }>('getAccountInfo', [address, { encoding: 'base64', commitment: 'confirmed' }]);
  return r.value !== null;
}

export async function getLatestBlockhash() {
  const r = await rpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>('getLatestBlockhash', [{ commitment: 'confirmed' }]);
  return r.value;
}

export function sendRawTransaction(base64: string) {
  return rpc<string>('sendTransaction', [base64, { encoding: 'base64', skipPreflight: false, preflightCommitment: 'confirmed', maxRetries: 5 }], 1);
}

export async function getSignatureStatus(signature: string) {
  const r = await rpc<{ value: Array<{ confirmationStatus: string | null; err: unknown } | null> }>('getSignatureStatuses', [
    [signature],
    { searchTransactionHistory: true },
  ]);
  return r.value[0] ?? null;
}

export async function getBlockHeight(): Promise<number> {
  return rpc<number>('getBlockHeight', [{ commitment: 'confirmed' }]);
}

/** Raw account data (base64) for address lookup tables. */
export async function getAccountData(address: string): Promise<Buffer | null> {
  const r = await rpc<{ value: { data: [string, string] } | null }>('getAccountInfo', [address, { encoding: 'base64', commitment: 'confirmed' }]);
  return r.value ? Buffer.from(r.value.data[0], 'base64') : null;
}
