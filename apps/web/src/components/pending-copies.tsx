'use client';

import { useWallet } from '@solana/wallet-adapter-react';
import { VersionedTransaction } from '@solana/web3.js';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { PendingCopyView } from '@/server/data/types';
import { price, qty, usd } from '@/lib/format';
import { SideTag, TxLink } from './trades-table';
import { buttonPrimary, buttonSecondary, cx } from './ui';

interface PlanSummary {
  source?: 'mirror' | 'exit' | 'intent' | 'manual';
  slippageBps?: number;
  side: 'buy' | 'sell';
  inAmount: string;
  quotedOut: string;
  minOut: string;
  inDecimals: number;
  outDecimals: number;
  priceImpactBps: number;
  route: string[];
  estimate: { minProceedsUsd: number | null; costReleasedUsd: number | null; tradePnlUsd: number | null };
  fee: { charged: boolean; profitBaseUsd: number; creatorFeeUsd: number; platformFeeUsd: number; creatorRaw: string; platformRaw: string; decimals: number | null; creatorWallet: string; platformWallet: string };
}

const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const bytesToB64 = (bytes: Uint8Array) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
const raw = (amount: string, decimals: number) => Number(amount) / 10 ** decimals;

function Countdown({ until }: { until: number }) {
  // Starts on the client only: a server-rendered countdown would mismatch on hydration.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (now === null) return <span className="num">–:––</span>;
  const left = Math.max(0, Math.round((until - now) / 1000));
  return <span className={cx('num', left < 60 && 'text-warn')}>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>;
}

function PendingRow({ c }: { c: PendingCopyView }) {
  const { signTransaction } = useWallet();
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'preparing' | 'review' | 'signing' | 'sent' | 'error'>('idle');
  const [plan, setPlan] = useState<PlanSummary | null>(null);
  const [tx, setTx] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [signature, setSignature] = useState<string | null>(null);

  async function prepare() {
    setState('preparing');
    setMsg(null);
    const res = await fetch(`/api/executions/${c.id}/transaction`, { method: 'POST' });
    const body = (await res.json().catch(() => ({}))) as { transaction?: string; plan?: PlanSummary; message?: string };
    if (!res.ok || !body.transaction || !body.plan) {
      setState('error');
      setMsg(body.message ?? 'Could not prepare this trade.');
      if (res.status === 409 || res.status === 422) setTimeout(() => router.refresh(), 2500);
      return;
    }
    setTx(body.transaction);
    setPlan(body.plan);
    setState('review');
  }

  async function signAndSend() {
    if (!tx || !signTransaction) {
      setMsg('This wallet cannot sign transactions.');
      return;
    }
    setState('signing');
    setMsg(null);
    try {
      const signed = await signTransaction(VersionedTransaction.deserialize(b64ToBytes(tx)));
      const res = await fetch(`/api/executions/${c.id}/submit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ transaction: bytesToB64(signed.serialize()) }),
      });
      const body = (await res.json().catch(() => ({}))) as { status?: string; signature?: string; message?: string };
      if (!res.ok) throw new Error(body.message ?? 'Submission failed.');
      setSignature(body.signature ?? null);
      setState('sent');
      setMsg(body.status === 'confirmed' ? 'Confirmed on-chain.' : body.status === 'failed' ? 'Failed on-chain. No swap happened.' : 'Sent. Confirming…');
      setTimeout(() => router.refresh(), 1500);
    } catch (e) {
      const m = e instanceof Error ? e.message : 'Signing failed.';
      setState('review');
      setMsg(/reject|declin|cancel/i.test(m) ? 'You declined the signature. Prepare again any time before it expires.' : m);
    }
  }

  return (
    <li className="rounded-xl border border-line p-4">
      <div className="flex flex-wrap items-center gap-3">
        <SideTag side={c.side} />
        <div className="min-w-0 flex-1">
          <div className="text-sm">
            {c.input.symbol} → {c.output.symbol} <span className="text-faint">· {c.label}</span>
          </div>
          <div className="text-xs text-faint">
            {c.plannedUsd !== null ? `≈ ${usd(c.plannedUsd)} · ` : ''}
            {c.triggerPriceUsd !== null ? `triggered at ${price(c.triggerPriceUsd)} · ` : ''}
            expires in <Countdown until={c.expiresAt} />
          </div>
        </div>
        {state === 'idle' || state === 'error' ? (
          <button className={buttonPrimary} onClick={() => void prepare()}>Review &amp; sign</button>
        ) : state === 'preparing' ? (
          <span className="text-xs text-muted">Quoting and simulating…</span>
        ) : null}
      </div>

      {plan && (state === 'review' || state === 'signing') && (
        <div className="mt-4 space-y-3 border-t border-line pt-4 text-sm">
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            <div className="flex justify-between gap-3"><dt className="text-muted">You pay</dt><dd className="num">{qty(raw(plan.inAmount, plan.inDecimals))} {c.input.symbol}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">You receive (quoted)</dt><dd className="num">{qty(raw(plan.quotedOut, plan.outDecimals))} {c.output.symbol}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Minimum received</dt><dd className="num">{qty(raw(plan.minOut, plan.outDecimals))} {c.output.symbol}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Price impact</dt><dd className="num">{plan.priceImpactBps} bps</dd></div>
            {plan.slippageBps !== undefined && (
              <div className="flex justify-between gap-3"><dt className="text-muted">Max slippage</dt><dd className="num">{plan.slippageBps} bps</dd></div>
            )}
            {plan.estimate.tradePnlUsd !== null && (
              <div className="flex justify-between gap-3"><dt className="text-muted">Realized PnL (at minimum)</dt><dd className="num">{usd(plan.estimate.tradePnlUsd, { signed: true })}</dd></div>
            )}
            <div className="flex justify-between gap-3"><dt className="text-muted">Route</dt><dd className="truncate text-right">{plan.route.join(' → ') || 'Jupiter'}</dd></div>
          </dl>
          {plan.fee.charged ? (
            <div className="rounded-lg border border-brand/30 bg-brand/5 p-3 text-xs leading-relaxed text-muted">
              <div className="font-medium text-fg">Profit share in this transaction</div>
              Profit above your high-water mark: {usd(plan.fee.profitBaseUsd)}. Creator 0.7%: {qty(raw(plan.fee.creatorRaw, plan.fee.decimals ?? 0))} {c.output.symbol} ({usd(plan.fee.creatorFeeUsd)}).
              LENS 0.3%: {qty(raw(plan.fee.platformRaw, plan.fee.decimals ?? 0))} {c.output.symbol} ({usd(plan.fee.platformFeeUsd)}).
            </div>
          ) : c.strategyName ? (
            <p className="text-xs text-faint">No profit share on this trade{plan.side === 'buy' ? ' (buys are never charged)' : ' (no new profit above your high-water mark)'}.</p>
          ) : (
            <p className="text-xs text-faint">Your own trade: no profit share. Network fees only.</p>
          )}
          {c.source !== 'mirror' && c.source !== 'manual' && (
            <p className="text-xs text-faint">The price moved since the trigger; the quote above is what executes. Decline if it no longer suits you.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button className={buttonPrimary} disabled={state === 'signing'} onClick={() => void signAndSend()}>
              {state === 'signing' ? 'Check your wallet…' : 'Sign & send'}
            </button>
            <button className={buttonSecondary} disabled={state === 'signing'} onClick={() => setState('idle')}>Not now</button>
          </div>
        </div>
      )}
      {state === 'sent' && (
        <p className="mt-3 text-sm text-muted">{msg} {signature && <TxLink signature={signature} />}</p>
      )}
      {msg && state !== 'sent' && <p className="mt-3 text-sm text-down">{msg}</p>}
    </li>
  );
}

/** Executions waiting for the user's signature: Mirror copies, triggered exits and intents, manual closes. */
export function PendingCopies({ items, emptyText }: { items: PendingCopyView[]; emptyText?: string }) {
  if (items.length === 0) {
    return <p className="text-sm text-muted">{emptyText ?? 'Nothing waiting. When a strategy you follow trades, or one of your exit rules or intents triggers, the trade appears here for you to review and sign.'}</p>;
  }
  return (
    <ul className="space-y-3">
      {items.map((c) => <PendingRow key={c.id} c={c} />)}
    </ul>
  );
}

/**
 * Keeps the dashboard current while it is open: every 15 s asks the server to reconcile in-flight trades and
 * evaluate this user's exit rules and intents, and refreshes the page when the signing queue changes.
 */
export function DashboardPoller({ pendingIds }: { pendingIds: string[] }) {
  const router = useRouter();
  useEffect(() => {
    const known = new Set(pendingIds);
    const tick = async () => {
      if (document.hidden) return;
      const res = await fetch('/api/copies').catch(() => null);
      if (!res?.ok) return;
      const { pending } = (await res.json()) as { pending: string[] };
      if (pending.length !== known.size || pending.some((id) => !known.has(id))) router.refresh();
    };
    const first = setTimeout(tick, 1500);
    const t = setInterval(tick, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [pendingIds, router]);
  return null;
}
