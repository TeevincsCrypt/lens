'use client';

import { useWallet } from '@solana/wallet-adapter-react';
import { WalletReadyState, type WalletName } from '@solana/wallet-adapter-base';
import { useEffect, useRef, useState } from 'react';
import { shortAddress } from '@/lib/format';
import { useSession } from './session';

const INSTALL_LINKS = [
  { name: 'Phantom', url: 'https://phantom.com/download' },
  { name: 'Solflare', url: 'https://solflare.com/download' },
  { name: 'Backpack', url: 'https://backpack.app/download' },
];

export function ConnectButton({ className = '' }: { className?: string }) {
  const { wallets, select, connect, publicKey, wallet, connecting } = useWallet();
  const { sessionWallet, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [pending, setPending] = useState<WalletName | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  // After select() the adapter changes; connect once it matches the chosen wallet.
  useEffect(() => {
    if (pending && wallet?.adapter.name === pending) {
      connect()
        .catch(() => {})
        .finally(() => setPending(null));
      setOpen(false);
    }
  }, [pending, wallet, connect]);

  const detected = wallets.filter(
    (w) => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable,
  );

  if (publicKey) {
    const addr = publicKey.toBase58();
    return (
      <div className="relative">
        <button
          onClick={() => setMenu((m) => !m)}
          className={`flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm hover:border-line-strong ${className}`}
          aria-haspopup="menu"
          aria-expanded={menu}
        >
          <span className={`size-1.5 rounded-full ${sessionWallet ? 'bg-up' : 'bg-warn'}`} aria-hidden />
          <span className="num">{shortAddress(addr)}</span>
        </button>
        {menu && (
          <div
            role="menu"
            className="absolute right-0 z-50 mt-2 w-60 rounded-xl border border-line bg-surface-2 p-1.5 text-sm shadow-xl shadow-black/40"
          >
            <div className="px-2.5 py-2 text-xs text-muted">
              {sessionWallet ? 'Signed in — ownership verified' : 'Connected — not signed in'}
            </div>
            <button
              role="menuitem"
              onClick={() => {
                navigator.clipboard?.writeText(addr);
                setMenu(false);
              }}
              className="w-full rounded-lg px-2.5 py-2 text-left hover:bg-surface-3"
            >
              Copy address
            </button>
            <button
              role="menuitem"
              onClick={() => {
                setMenu(false);
                void signOut();
              }}
              className="w-full rounded-lg px-2.5 py-2 text-left text-down hover:bg-surface-3"
            >
              Disconnect
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        disabled={connecting}
        className={`h-9 rounded-lg bg-brand px-3.5 text-sm font-medium text-white transition-colors hover:bg-brand-strong disabled:opacity-60 ${className}`}
      >
        {connecting ? 'Connecting…' : 'Connect wallet'}
      </button>
      <dialog
        ref={dialogRef}
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === dialogRef.current && setOpen(false)}
        className="m-auto w-[min(400px,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-fg backdrop:bg-black/60"
      >
        <div className="p-5">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-base font-semibold">Connect a Solana wallet</h2>
              <p className="mt-1 text-sm text-muted">LENS never asks for your seed phrase or private key.</p>
            </div>
            <button onClick={() => setOpen(false)} className="rounded-md px-2 py-1 text-muted hover:text-fg" aria-label="Close">
              ✕
            </button>
          </div>
          <div className="mt-5 space-y-2">
            {detected.length > 0 ? (
              detected.map((w) => (
                <button
                  key={w.adapter.name}
                  onClick={() => {
                    setPending(w.adapter.name);
                    select(w.adapter.name);
                  }}
                  className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface-2 px-3.5 py-3 text-left text-sm hover:border-line-strong"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={w.adapter.icon} alt="" className="size-6 rounded-md" />
                  <span className="font-medium">{w.adapter.name}</span>
                  <span className="ml-auto text-xs text-faint">Detected</span>
                </button>
              ))
            ) : (
              <div className="rounded-xl border border-line bg-surface-2 p-4 text-sm">
                <p className="text-muted">No Wallet Standard wallet detected in this browser.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {INSTALL_LINKS.map((l) => (
                    <a
                      key={l.name}
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-lg border border-line px-3 py-1.5 hover:border-line-strong"
                    >
                      Get {l.name}
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
          <p className="mt-5 text-xs leading-relaxed text-faint">
            Connecting shares your public address only. Signing in asks you to sign a message — it is not a transaction
            and grants no trading permission.
          </p>
        </div>
      </dialog>
    </>
  );
}
