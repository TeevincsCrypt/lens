'use client';

import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import { type ReactNode, useMemo } from 'react';
import { SessionProvider } from './wallet/session';

/**
 * Wallet Standard: with an empty adapter list, every installed Wallet-Standard wallet
 * (Phantom, Solflare, Backpack, …) is discovered automatically.
 */
export function Providers({ children }: { children: ReactNode }) {
  const endpoint = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  const wallets = useMemo(() => [], []);
  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect>
        <SessionProvider>{children}</SessionProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
