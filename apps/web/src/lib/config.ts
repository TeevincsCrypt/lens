/** Server-side configuration. Never import from client components. */
import { PublicKey } from '@solana/web3.js';

export function hasDatabase(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

/** Private RPC used by the indexer and transaction builder (server only). */
export function rpcUrl(): string {
  return process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
}

export function jupiterBase(): string {
  return (process.env.JUPITER_API_URL || 'https://lite-api.jup.ag').replace(/\/+$/, '');
}

/** Wallet that receives the LENS share (0.3%) of follower profit. Null when unset or invalid. */
export function treasuryWallet(): string | null {
  const w = process.env.LENS_TREASURY_WALLET?.trim();
  if (!w) return null;
  try {
    return new PublicKey(w).toBase58();
  } catch {
    return null;
  }
}

/**
 * Wallets allowed into /admin: ADMIN_WALLETS, a comma- or space-separated list of Solana
 * addresses (public keys only). Invalid entries are ignored; unset means no one is an admin.
 */
export function adminWallets(): Set<string> {
  const out = new Set<string>();
  for (const part of (process.env.ADMIN_WALLETS ?? '').split(/[\s,]+/)) {
    if (!part) continue;
    try {
      out.add(new PublicKey(part).toBase58());
    } catch {
      /* not a valid address: ignored */
    }
  }
  return out;
}

export function isAdminWallet(wallet: string | null | undefined): boolean {
  return Boolean(wallet) && adminWallets().has(wallet!);
}

/** Public base URL of this deployment (used for the Helius webhook target). */
export function appUrl(): string | null {
  const explicit = process.env.APP_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return prod ? `https://${prod}` : null;
}

/** How long a follower has to sign a prepared copy before it expires. */
export const COPY_SIGNING_WINDOW_SECONDS = 300;
import { BACKFILL_LIMITS } from './limits';
/** Backfill caps per creator wallet. */
export const BACKFILL_MAX_TXS = BACKFILL_LIMITS.maxTxs;
export const BACKFILL_MAX_DAYS = BACKFILL_LIMITS.maxDays;
