'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { PositionRow, PositionsView, WalletHolding } from '@/server/data/trading-types';
import { pct, price, qty, signClass, usd } from '@/lib/format';
import { NumberInput, Segmented, Select, send } from '../forms';
import { Card, SectionTitle, buttonPrimary, buttonSecondary, cx } from '../ui';

const OUTPUTS = [
  { value: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', label: 'USDC' },
  { value: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', label: 'USDT' },
  { value: 'SOL', label: 'SOL' },
];

function CloseForm({ p, onDone }: { p: PositionRow; onDone: () => void }) {
  const router = useRouter();
  const [share, setShare] = useState<'0.25' | '0.5' | '1'>('1');
  const [output, setOutput] = useState(p.token.mint === 'SOL' ? OUTPUTS[0]!.value : OUTPUTS[0]!.value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const outputs = OUTPUTS.filter((o) => o.value !== p.token.mint && !(p.token.mint === 'SOL' && o.value === 'SOL'));
  const est = p.valueUsd === null ? null : p.valueUsd * Number(share);

  async function submit() {
    setBusy(true);
    setError(null);
    const r = await send('/api/positions/close', 'POST', { followId: p.followId, mint: p.token.mint, pct: Number(share), outputMint: output });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    onDone();
    router.refresh();
  }

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-line bg-surface-2 p-4 text-sm">
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <div className="mb-1.5 text-xs text-muted">Amount</div>
          <Segmented label="Amount to sell" value={share} onChange={setShare} options={[{ value: '0.25', label: '25%' }, { value: '0.5', label: '50%' }, { value: '1', label: 'All' }]} />
        </div>
        <div className="w-36">
          <div className="text-xs text-muted">Receive</div>
          <Select value={output} onChange={setOutput} options={outputs} />
        </div>
        <div className="text-xs text-muted">
          ≈ {usd(est)} at {price(p.price)}
          {p.strategyName && <div>Profit share applies only to profit above your high-water mark.</div>}
        </div>
      </div>
      <div className="flex gap-2">
        <button className={buttonPrimary} disabled={busy} onClick={() => void submit()}>{busy ? 'Preparing…' : 'Prepare sell'}</button>
        <button className={buttonSecondary} disabled={busy} onClick={onDone}>Cancel</button>
      </div>
      <p className="text-xs text-faint">This queues the sell for your review. You see the live quote, minimum received and any fee before you sign.</p>
      {error && <p className="text-sm text-down">{error}</p>}
    </div>
  );
}

function TrackForm({ h, onDone }: { h: WalletHolding; onDone: () => void }) {
  const router = useRouter();
  const [entry, setEntry] = useState<number | null>(h.price);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    if (!entry) return setError('Enter your average entry price.');
    setBusy(true);
    setError(null);
    const r = await send('/api/positions/import', 'POST', { mint: h.token.mint, entryPriceUsd: entry });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    onDone();
    router.refresh();
  }
  return (
    <div className="mt-3 space-y-3 rounded-xl border border-line bg-surface-2 p-4 text-sm">
      <div className="max-w-xs">
        <div className="text-xs text-muted">Your average entry price (USD per {h.token.symbol})</div>
        <NumberInput value={entry} onChange={setEntry} prefix="$" min={0} />
      </div>
      <p className="text-xs text-faint">
        LENS can&apos;t see what you paid for tokens bought elsewhere, so PnL for this position uses the price you enter and is labelled as
        self-reported. Prefilled with the current price.
      </p>
      <div className="flex gap-2">
        <button className={buttonPrimary} disabled={busy} onClick={() => void submit()}>{busy ? 'Saving…' : 'Track position'}</button>
        <button className={buttonSecondary} disabled={busy} onClick={onDone}>Cancel</button>
      </div>
      {error && <p className="text-sm text-down">{error}</p>}
    </div>
  );
}

export function PositionsSection({ view }: { view: PositionsView }) {
  const [closing, setClosing] = useState<string | null>(null);
  const [tracking, setTracking] = useState<string | null>(null);
  const { positions, untracked } = view;
  return (
    <div className="space-y-6">
      <Card className="p-5">
        <SectionTitle aside="Mirrored and your own, at current Jupiter prices">Open positions</SectionTitle>
        {positions.length === 0 ? (
          <p className="text-sm text-muted">No tracked positions yet. Positions come from Mirror copies, intent buys, or tokens you track below.</p>
        ) : (
          <ul className="divide-y divide-line/60">
            {positions.map((p) => (
              <li key={p.key} className="py-3">
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  <div className="min-w-[160px] flex-1">
                    <div className="font-medium">{p.token.symbol}</div>
                    <div className="text-xs text-faint">
                      {p.strategyName ? (
                        <>Mirror · <Link href={`/strategies/${p.strategySlug}`} className="hover:text-fg">{p.strategyName}</Link></>
                      ) : p.costSource === 'manual' ? (
                        'Own · entry price self-reported'
                      ) : (
                        'Own · bought through LENS'
                      )}
                    </div>
                  </div>
                  <dl className="grid flex-[2] grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-5">
                    <div><dt className="text-faint">Quantity</dt><dd className="num text-sm">{qty(p.quantity)}</dd></div>
                    <div><dt className="text-faint">Avg entry</dt><dd className="num text-sm">{price(p.entryPrice)}</dd></div>
                    <div><dt className="text-faint">Price</dt><dd className="num text-sm">{p.price === null ? 'unpriced' : price(p.price)}</dd></div>
                    <div><dt className="text-faint">Value</dt><dd className="num text-sm">{usd(p.valueUsd)}</dd></div>
                    <div>
                      <dt className="text-faint">Unrealized</dt>
                      <dd className={cx('num text-sm', signClass(p.unrealizedPnlUsd))}>
                        {usd(p.unrealizedPnlUsd, { signed: true })}
                        {p.costBasisUsd > 0 && p.unrealizedPnlUsd !== null && <span className="ml-1 text-xs">({pct(p.unrealizedPnlUsd / p.costBasisUsd, 1, true)})</span>}
                      </dd>
                    </div>
                  </dl>
                  <div className="flex gap-1.5">
                    <Link
                      href={`/dashboard/exits?position=${encodeURIComponent(p.key)}`}
                      className="rounded-md border border-line px-2 py-1 text-xs text-muted hover:text-fg"
                    >
                      {p.activeRules ? `Exits (${p.activeRules})` : 'Add exit'}
                    </Link>
                    <button onClick={() => setClosing(closing === p.key ? null : p.key)} className="rounded-md border border-line px-2 py-1 text-xs text-muted hover:text-fg">
                      Close
                    </button>
                  </div>
                </div>
                {closing === p.key && <CloseForm p={p} onDone={() => setClosing(null)} />}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-5">
        <SectionTitle aside="Read from your wallet on-chain">Other tokens in your wallet</SectionTitle>
        {view.walletError ? (
          <p className="text-sm text-muted">Couldn&apos;t read your wallet balances right now. Try again shortly.</p>
        ) : untracked.length === 0 ? (
          <p className="text-sm text-muted">No other token balances worth $1 or more.</p>
        ) : (
          <>
            <p className="mb-2 text-xs text-faint">Track a holding to protect it with exit rules or sell it with an intent. Stablecoins aren&apos;t listed.</p>
            <ul className="divide-y divide-line/60">
              {untracked.map((h) => (
                <li key={h.token.mint} className="py-3">
                  <div className="flex items-center gap-4 text-sm">
                    <div className="min-w-0 flex-1">
                      <span className="font-medium">{h.token.symbol}</span>
                      <span className="ml-2 font-mono text-[11px] text-faint">{h.token.mint === 'SOL' ? 'native' : `${h.token.mint.slice(0, 4)}…${h.token.mint.slice(-4)}`}</span>
                    </div>
                    <div className="num text-right">{qty(h.quantity)}</div>
                    <div className="num w-24 text-right">{h.valueUsd === null ? <span className="text-faint">unpriced</span> : usd(h.valueUsd)}</div>
                    <button
                      disabled={h.price === null}
                      title={h.price === null ? 'No reliable price for this token' : undefined}
                      onClick={() => setTracking(tracking === h.token.mint ? null : h.token.mint)}
                      className="rounded-md border border-line px-2 py-1 text-xs text-muted hover:text-fg disabled:opacity-40"
                    >
                      Track
                    </button>
                  </div>
                  {tracking === h.token.mint && <TrackForm h={h} onDone={() => setTracking(null)} />}
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  );
}
