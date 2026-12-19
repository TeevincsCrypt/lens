import { NATIVE_SOL, WSOL_MINT, isQuote, normaliseMint } from './assets';
import { CLASSIFIER_VERSION, venueFor } from './programs';

/**
 * Minimal subset of a `getTransaction(..., { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 })`
 * response that the classifier needs. Keeping the input narrow makes the classifier
 * provider-agnostic (RPC, Helius raw webhooks, Yellowstone after conversion).
 */
export interface ParsedTxLike {
  slot: number;
  blockTime: number | null;
  transaction: {
    signatures: string[];
    message: {
      accountKeys: Array<{ pubkey: string; signer: boolean; writable?: boolean }>;
      instructions: Array<{ programId: string }>;
    };
  };
  meta: {
    err: unknown;
    fee: number;
    preBalances: number[];
    postBalances: number[];
    preTokenBalances?: TokenBalanceLike[] | null;
    postTokenBalances?: TokenBalanceLike[] | null;
    innerInstructions?: Array<{ instructions: Array<{ programId: string }> }> | null;
  } | null;
}

export interface TokenBalanceLike {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string; decimals: number };
}

export interface AssetAmount {
  /** Mint address, or 'SOL' for native SOL / wSOL. */
  mint: string;
  /** Raw base units. */
  amount: bigint;
  decimals: number;
}

export type Classification =
  | {
      kind: 'swap';
      input: AssetAmount;
      output: AssetAmount;
      side: 'buy' | 'sell' | 'swap';
      venue: string;
      feeLamports: bigint;
    }
  | {
      kind: 'transfer_in' | 'transfer_out' | 'unsupported' | 'failed' | 'ignored';
      reason: string;
      feeLamports: bigint;
    };

export interface ClassifiedTx {
  signature: string;
  wallet: string;
  slot: number;
  blockTime: number | null;
  classifierVersion: number;
  deltas: AssetAmount[];
  result: Classification;
}

export interface ClassifyOptions {
  /**
   * A SOL decrease at or below this many lamports, alongside a token→token swap,
   * is treated as tips/priority fees rather than a swap leg. Default 0.01 SOL.
   */
  solTipThresholdLamports?: bigint;
}

const DEFAULT_SOL_TIP_THRESHOLD = 10_000_000n;

/**
 * Classify a transaction from the perspective of `wallet` using net balance deltas.
 * See docs/INDEXING.md §3 for the rules.
 */
export function classifyTransaction(
  tx: ParsedTxLike,
  wallet: string,
  opts: ClassifyOptions = {},
): ClassifiedTx {
  const signature = tx.transaction.signatures[0] ?? '';
  const base = {
    signature,
    wallet,
    slot: tx.slot,
    blockTime: tx.blockTime,
    classifierVersion: CLASSIFIER_VERSION,
  };
  const meta = tx.meta;
  const keys = tx.transaction.message.accountKeys;
  const walletIndex = keys.findIndex((k) => k.pubkey === wallet);
  const isFeePayer = walletIndex === 0;
  const feeLamports = meta && isFeePayer ? BigInt(meta.fee) : 0n;

  if (!meta) {
    return { ...base, deltas: [], result: { kind: 'ignored', reason: 'missing_meta', feeLamports } };
  }
  if (meta.err !== null && meta.err !== undefined) {
    return { ...base, deltas: [], result: { kind: 'failed', reason: 'transaction_error', feeLamports } };
  }

  const deltas = computeDeltas(tx, wallet, walletIndex, feeLamports);
  const isSigner = walletIndex >= 0 && keys[walletIndex]!.signer;

  const decreases = deltas.filter((d) => d.amount < 0n);
  const increases = deltas.filter((d) => d.amount > 0n);

  if (!isSigner) {
    // Value can be pushed to any wallet; only signer-initiated activity can be a trade.
    if (increases.length > 0) {
      return { ...base, deltas, result: { kind: 'transfer_in', reason: 'not_signer', feeLamports } };
    }
    return { ...base, deltas, result: { kind: 'ignored', reason: 'not_signer', feeLamports } };
  }

  let dec = decreases;
  // Token→token swap that also spent a little SOL on tips: drop the SOL leg.
  const tipThreshold = opts.solTipThresholdLamports ?? DEFAULT_SOL_TIP_THRESHOLD;
  if (dec.length === 2 && increases.length === 1) {
    const solLeg = dec.find((d) => d.mint === NATIVE_SOL);
    if (solLeg && -solLeg.amount <= tipThreshold && increases[0]!.mint !== NATIVE_SOL) {
      dec = dec.filter((d) => d !== solLeg);
    }
  }

  if (dec.length === 0 && increases.length === 0) {
    return { ...base, deltas, result: { kind: 'ignored', reason: 'no_balance_change', feeLamports } };
  }
  if (increases.length === 0) {
    return { ...base, deltas, result: { kind: 'transfer_out', reason: 'only_decreases', feeLamports } };
  }
  if (dec.length === 0) {
    return { ...base, deltas, result: { kind: 'transfer_in', reason: 'only_increases', feeLamports } };
  }
  if (dec.length !== 1 || increases.length !== 1) {
    return {
      ...base,
      deltas,
      result: {
        kind: 'unsupported',
        reason: `multi_leg_${dec.length}_out_${increases.length}_in`,
        feeLamports,
      },
    };
  }

  const programIds = collectProgramIds(tx);
  const venue = venueFor(programIds);
  if (!venue) {
    return { ...base, deltas, result: { kind: 'unsupported', reason: 'no_known_swap_program', feeLamports } };
  }

  const inLeg = dec[0]!;
  const outLeg = increases[0]!;
  const input: AssetAmount = { ...inLeg, amount: -inLeg.amount };
  const output: AssetAmount = { ...outLeg };
  const side = isQuote(input.mint) && !isQuote(output.mint)
    ? 'buy'
    : !isQuote(input.mint) && isQuote(output.mint)
      ? 'sell'
      : 'swap';

  return { ...base, deltas, result: { kind: 'swap', input, output, side, venue, feeLamports } };
}

/**
 * Net per-asset deltas for `wallet`.
 *
 * SOL is treated as the wallet's *economic* SOL: its own lamports plus lamports held in
 * token accounts it owns (rent deposits and wrapped SOL). This makes ATA rent and
 * temporary wSOL accounts net out correctly, and avoids double-counting wSOL.
 * The transaction fee is added back: it is a cost, not a trade leg.
 */
function computeDeltas(
  tx: ParsedTxLike,
  wallet: string,
  walletIndex: number,
  feeLamports: bigint,
): AssetAmount[] {
  const meta = tx.meta!;
  const byMint = new Map<string, { amount: bigint; decimals: number }>();
  const add = (mint: string, amount: bigint, decimals: number) => {
    const cur = byMint.get(mint);
    byMint.set(mint, { amount: (cur?.amount ?? 0n) + amount, decimals });
  };

  let sol = 0n;
  if (walletIndex >= 0) {
    sol += BigInt(meta.postBalances[walletIndex] ?? 0) - BigInt(meta.preBalances[walletIndex] ?? 0);
    sol += feeLamports;
  }

  const ownedTokenAccounts = new Set<number>();
  for (const b of meta.preTokenBalances ?? []) {
    if (b.owner !== wallet) continue;
    ownedTokenAccounts.add(b.accountIndex);
    if (b.mint !== WSOL_MINT) add(b.mint, -BigInt(b.uiTokenAmount.amount), b.uiTokenAmount.decimals);
  }
  for (const b of meta.postTokenBalances ?? []) {
    if (b.owner !== wallet) continue;
    ownedTokenAccounts.add(b.accountIndex);
    if (b.mint !== WSOL_MINT) add(b.mint, BigInt(b.uiTokenAmount.amount), b.uiTokenAmount.decimals);
  }
  for (const idx of ownedTokenAccounts) {
    if (idx === walletIndex) continue;
    sol += BigInt(meta.postBalances[idx] ?? 0) - BigInt(meta.preBalances[idx] ?? 0);
  }
  if (sol !== 0n) add(NATIVE_SOL, sol, 9);

  return [...byMint.entries()]
    .filter(([, v]) => v.amount !== 0n)
    .map(([mint, v]) => ({ mint: normaliseMint(mint), amount: v.amount, decimals: v.decimals }));
}

function collectProgramIds(tx: ParsedTxLike): Set<string> {
  const ids = new Set<string>();
  for (const ix of tx.transaction.message.instructions) ids.add(ix.programId);
  for (const inner of tx.meta?.innerInstructions ?? []) {
    for (const ix of inner.instructions) ids.add(ix.programId);
  }
  return ids;
}
