'use client';

import { useWallet } from '@solana/wallet-adapter-react';
import { useRouter } from 'next/navigation';
import { ConnectButton } from './wallet/connect-button';
import { useSession } from './wallet/session';
import { Card, buttonPrimary } from './ui';

export function SignInPanel({ title, body }: { title: string; body: string }) {
  const { publicKey } = useWallet();
  const { signIn, signingIn, error } = useSession();
  const router = useRouter();
  return (
    <Card className="mx-auto max-w-lg p-8 text-center">
      <h2 className="text-lg font-medium">{title}</h2>
      <p className="mt-2 text-sm text-muted">{body}</p>
      <div className="mt-6 flex justify-center">
        {!publicKey ? (
          <ConnectButton />
        ) : (
          <button className={buttonPrimary} disabled={signingIn} onClick={async () => (await signIn()) && router.refresh()}>
            {signingIn ? 'Check your wallet…' : 'Sign in with wallet'}
          </button>
        )}
      </div>
      {error && <p className="mt-3 text-sm text-down">{error}</p>}
      <p className="mt-6 text-xs text-faint">Signing in signs a message — not a transaction. It costs nothing and grants no trading permission.</p>
    </Card>
  );
}
