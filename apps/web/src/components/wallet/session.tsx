'use client';

import { useWallet } from '@solana/wallet-adapter-react';
import bs58 from 'bs58';
import { type ReactNode, createContext, useCallback, useContext, useEffect, useState } from 'react';

interface SessionState {
  /** Wallet proven by a signed message (server session), or null. */
  sessionWallet: string | null;
  signingIn: boolean;
  error: string | null;
  signIn: () => Promise<boolean>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const { publicKey, signMessage, disconnect } = useWallet();
  const [sessionWallet, setSessionWallet] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/auth/session')
      .then((r) => r.json())
      .then((d: { wallet: string | null }) => setSessionWallet(d.wallet))
      .catch(() => {});
  }, []);

  // A session for a different wallet than the connected one is not valid for this user.
  const connected = publicKey?.toBase58() ?? null;
  const effective = sessionWallet && connected === sessionWallet ? sessionWallet : null;

  const signIn = useCallback(async () => {
    setError(null);
    if (!publicKey) {
      setError('Connect a wallet first.');
      return false;
    }
    if (!signMessage) {
      setError('This wallet does not support message signing.');
      return false;
    }
    setSigningIn(true);
    try {
      const n = await fetch('/api/auth/nonce', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ address: publicKey.toBase58() }),
      });
      if (!n.ok) throw new Error('Could not start sign-in.');
      const { message, challenge } = (await n.json()) as { message: string; challenge: string };
      const sig = await signMessage(new TextEncoder().encode(message));
      const v = await fetch('/api/auth/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ challenge, signature: bs58.encode(sig) }),
      });
      if (!v.ok) throw new Error('Signature could not be verified.');
      const { wallet } = (await v.json()) as { wallet: string };
      setSessionWallet(wallet);
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Sign-in failed.';
      setError(/reject/i.test(msg) ? 'Signature request was declined.' : msg);
      return false;
    } finally {
      setSigningIn(false);
    }
  }, [publicKey, signMessage]);

  const signOut = useCallback(async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setSessionWallet(null);
    await disconnect().catch(() => {});
  }, [disconnect]);

  return (
    <Ctx.Provider value={{ sessionWallet: effective, signingIn, error, signIn, signOut }}>{children}</Ctx.Provider>
  );
}

export function useSession(): SessionState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession must be used inside SessionProvider');
  return v;
}
