import 'server-only';
import { NATIVE_SOL, WSOL_MINT } from '@lens/core';
import { jupiterBase } from '@/lib/config';

/** LENS uses 'SOL' for native SOL; Jupiter uses the wSOL mint. */
export const toJupMint = (mint: string) => (mint === NATIVE_SOL ? WSOL_MINT : mint);
export const fromJupMint = (mint: string) => (mint === WSOL_MINT ? NATIVE_SOL : mint);

async function jget<T>(path: string): Promise<T> {
  const headers: Record<string, string> = {};
  if (process.env.JUPITER_API_KEY) headers['x-api-key'] = process.env.JUPITER_API_KEY;
  const res = await fetch(`${jupiterBase()}${path}`, { headers, cache: 'no-store' });
  if (!res.ok) throw new Error(`jupiter ${path.split('?')[0]} http ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

async function jpost<T>(path: string, body: unknown): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (process.env.JUPITER_API_KEY) headers['x-api-key'] = process.env.JUPITER_API_KEY;
  const res = await fetch(`${jupiterBase()}${path}`, { method: 'POST', headers, body: JSON.stringify(body), cache: 'no-store' });
  if (!res.ok) throw new Error(`jupiter ${path} http ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

const chunks = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Current USD prices (Jupiter Price API v3). Missing mints are simply absent. */
export async function getPrices(mints: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const uniq = [...new Set(mints.map(toJupMint))];
  for (const batch of chunks(uniq, 50)) {
    if (batch.length === 0) continue;
    const r = await jget<Record<string, { usdPrice?: number } | null>>(`/price/v3?ids=${batch.join(',')}`);
    for (const [mint, v] of Object.entries(r)) {
      if (v && typeof v.usdPrice === 'number' && v.usdPrice > 0) out.set(fromJupMint(mint), v.usdPrice);
    }
  }
  return out;
}

export interface TokenInfo {
  mint: string;
  symbol: string | null;
  name: string | null;
  decimals: number;
  logoUrl: string | null;
  liquidityUsd: number | null;
  verified: boolean;
  riskFlags: string[];
}

interface JupToken {
  id: string;
  symbol?: string;
  name?: string;
  decimals?: number;
  icon?: string;
  liquidity?: number;
  isVerified?: boolean;
  tags?: string[];
  audit?: { mintAuthorityDisabled?: boolean; freezeAuthorityDisabled?: boolean };
}

function toTokenInfo(t: JupToken): TokenInfo | null {
  if (typeof t.decimals !== 'number') return null;
  const flags: string[] = [];
  if (t.audit?.mintAuthorityDisabled === false) flags.push('mint_authority');
  if (t.audit?.freezeAuthorityDisabled === false) flags.push('freeze_authority');
  return {
    mint: fromJupMint(t.id),
    symbol: t.symbol ?? null,
    name: t.name ?? null,
    decimals: t.decimals,
    logoUrl: t.icon ?? null,
    liquidityUsd: typeof t.liquidity === 'number' ? t.liquidity : null,
    verified: Boolean(t.isVerified),
    riskFlags: flags,
  };
}

/** Token metadata, liquidity and safety flags (Jupiter Tokens API v2). */
export async function getTokenInfo(mints: string[]): Promise<Map<string, TokenInfo>> {
  const out = new Map<string, TokenInfo>();
  const uniq = [...new Set(mints.map(toJupMint))];
  for (const batch of chunks(uniq, 100)) {
    if (batch.length === 0) continue;
    const list = await jget<JupToken[]>(`/tokens/v2/search?query=${batch.join(',')}`);
    for (const t of list) {
      if (!batch.includes(t.id)) continue;
      const info = toTokenInfo(t);
      if (info) out.set(info.mint, info);
    }
  }
  return out;
}

/** Search tokens by symbol, name or mint (Jupiter Tokens API v2), most liquid first. */
export async function searchTokens(query: string, limit = 12): Promise<TokenInfo[]> {
  const list = await jget<JupToken[]>(`/tokens/v2/search?query=${encodeURIComponent(query)}`);
  return list
    .map(toTokenInfo)
    .filter((t): t is TokenInfo => t !== null)
    .sort((a, b) => Number(b.verified) - Number(a.verified) || (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0))
    .slice(0, limit);
}

export interface JupQuote {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  slippageBps: number;
  priceImpactPct: string;
  swapMode: string;
  routePlan: Array<{ swapInfo: { label?: string } }>;
  [k: string]: unknown;
}

export function getQuote(p: { inputMint: string; outputMint: string; amount: bigint; slippageBps: number }) {
  const q = new URLSearchParams({
    inputMint: toJupMint(p.inputMint),
    outputMint: toJupMint(p.outputMint),
    amount: p.amount.toString(),
    slippageBps: String(p.slippageBps),
    restrictIntermediateTokens: 'true',
    swapMode: 'ExactIn',
    // Leave room in the transaction for the profit-share transfers.
    maxAccounts: '48',
  });
  return jget<JupQuote>(`/swap/v1/quote?${q}`);
}

export interface JupInstruction {
  programId: string;
  accounts: Array<{ pubkey: string; isSigner: boolean; isWritable: boolean }>;
  data: string; // base64
}

export interface JupSwapInstructions {
  computeBudgetInstructions: JupInstruction[];
  setupInstructions: JupInstruction[];
  swapInstruction: JupInstruction;
  cleanupInstruction: JupInstruction | null;
  otherInstructions?: JupInstruction[];
  addressLookupTableAddresses: string[];
}

export function getSwapInstructions(quote: JupQuote, userPublicKey: string) {
  return jpost<JupSwapInstructions>('/swap/v1/swap-instructions', {
    quoteResponse: quote,
    userPublicKey,
    wrapAndUnwrapSol: true,
    dynamicComputeUnitLimit: true,
    prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 1_000_000, priorityLevel: 'high' } },
  });
}
