import 'server-only';
import { STABLE_MINTS } from '@lens/core';
import { getPrices } from '../solana/jupiter';
import { getSolBalance, getTokenHoldings } from '../solana/rpc';

/** Current USD value of a wallet's SOL and SPL tokens (unpriced tokens count as 0). */
export async function walletValueUsd(wallet: string): Promise<number | null> {
  try {
    const [lamports, holdings] = await Promise.all([getSolBalance(wallet), getTokenHoldings(wallet)]);
    const held = holdings.filter((h) => h.amount > 0n);
    const prices = await getPrices(['SOL', ...held.filter((h) => !STABLE_MINTS.has(h.mint)).map((h) => h.mint).slice(0, 150)]);
    const sol = prices.get('SOL');
    if (!sol) return null;
    let total = (Number(lamports) / 1e9) * sol;
    for (const h of held) {
      const p = STABLE_MINTS.has(h.mint) ? 1 : prices.get(h.mint === 'So11111111111111111111111111111111111111112' ? 'SOL' : h.mint);
      if (p) total += (Number(h.amount) / 10 ** h.decimals) * p;
    }
    return total;
  } catch {
    return null;
  }
}

/** Raw balance of one asset ('SOL' = native lamports). */
export async function assetBalance(wallet: string, mint: string): Promise<bigint> {
  if (mint === 'SOL') return getSolBalance(wallet);
  const h = (await getTokenHoldings(wallet)).find((x) => x.mint === mint);
  return h?.amount ?? 0n;
}
