'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { DashboardView, ExecutionStatus } from '@/server/data/types';
import { pct, qty, reasonLabel, relativeTime, signClass, usd } from '@/lib/format';
import { PendingCopies } from './pending-copies';
import { SideTag, TxLink } from './trades-table';
import { Card, SectionTitle, Stat, cx } from './ui';

const BASE_TABS = ['Overview', 'My strategies', 'Positions', 'Activity', 'Earnings', 'Settings'] as const;
type Tab = (typeof BASE_TABS)[number];


function StatusTag({ status }: { status: ExecutionStatus }) {
  const c = { confirmed: 'text-up', skipped: 'text-muted', failed: 'text-down', expired: 'text-faint', submitted: 'text-warn' }[status];
  return <span className={cx('text-xs font-medium capitalize', c)}>{status}</span>;
}

export function Dashboard({ data, now }: { data: DashboardView; now: number }) {
  const [tab, setTab] = useState<Tab>('Overview');
  const [filter, setFilter] = useState<'all' | 'confirmed' | 'skipped' | 'failed'>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [controlError, setControlError] = useState<string | null>(null);
  const router = useRouter();
  const t = data.totals;
  const pnl = t.realizedPnlUsd + t.unrealizedPnlUsd;
  const activity = filter === 'all' ? data.activity : data.activity.filter((a) => (filter === 'skipped' ? a.status === 'skipped' || a.status === 'expired' : a.status === filter));
  const TABS = BASE_TABS.filter((x) => x !== 'Earnings' || data.earnings);

  async function control(ids: string[], action: 'pause' | 'resume' | 'stop') {
    if (action === 'stop' && !window.confirm('Stop following? Your open positions are kept; nothing is sold.')) return;
    setBusy(ids.join(',') + action);
    setControlError(null);
    try {
      for (const id of ids) {
        const res = await fetch(`/api/follows/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action }) });
        if (!res.ok && res.status !== 409) throw new Error('Could not update the follow.');
      }
      router.refresh();
    } catch (e) {
      setControlError(e instanceof Error ? e.message : 'Could not update the follow.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap gap-1 border-b border-line" role="tablist">
        {TABS.map((x) => (
          <button
            key={x}
            role="tab"
            aria-selected={tab === x}
            onClick={() => setTab(x)}
            className={cx('-mb-px border-b-2 px-3 py-2.5 text-sm', tab === x ? 'border-fg text-fg' : 'border-transparent text-muted hover:text-fg')}
          >
            {x}
          </button>
        ))}
      </div>

      {tab === 'Overview' && (
        <div className="mt-6 space-y-6">
          <Card className="grid grid-cols-2 gap-6 p-5 md:grid-cols-5">
            <Stat label="Allocated capital" value={usd(t.allocatedUsd)} />
            <Stat label="Open positions" value={usd(t.valueUsd)} sub="copied tokens, at current prices" />
            <Stat label="Realized PnL" value={usd(t.realizedPnlUsd, { signed: true })} valueClass={signClass(t.realizedPnlUsd)} />
            <Stat label="Unrealized PnL" value={usd(t.unrealizedPnlUsd, { signed: true })} valueClass={signClass(t.unrealizedPnlUsd)} />
            <Stat label="Active strategies" value={t.activeStrategies} sub={`${data.follows.length} followed · ${usd(data.feesPaidUsd)} profit share paid`} />
          </Card>
          <Card className="p-5">
            <SectionTitle aside={data.pending.length ? `${data.pending.length} waiting` : undefined}>Waiting for your signature</SectionTitle>
            <PendingCopies items={data.pending} />
          </Card>
          {data.follows.length === 0 ? (
            <Card className="p-10 text-center">
              <h2 className="font-medium">You&apos;re not following any strategies yet</h2>
              <p className="mt-2 text-sm text-muted">Browse verified strategies, compare risk and consistency, then follow with your own limits.</p>
              <Link href="/strategies" className="mt-5 inline-block text-sm underline underline-offset-4">Explore strategies</Link>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <Card className="min-w-0 p-5 lg:col-span-2">
                <SectionTitle>Followed strategies</SectionTitle>
                <ul className="divide-y divide-line/60">
                  {data.follows.map((f) => (
                    <li key={f.id} className="flex items-center gap-4 py-3 text-sm">
                      <div className="min-w-0 flex-1">
                        <Link href={`/strategies/${f.strategy.slug}`} className="font-medium hover:underline">{f.strategy.name}</Link>
                        <div className="text-xs text-faint">{f.copiedTrades} copied · {f.skippedTrades} skipped · high-water mark {usd(f.highWaterMarkUsd)}</div>
                      </div>
                      <div className="text-right">
                        <div className={cx('num', signClass(f.realizedPnlUsd + f.unrealizedPnlUsd))}>{usd(f.realizedPnlUsd + f.unrealizedPnlUsd, { signed: true })}</div>
                        <div className="text-xs capitalize text-muted">{f.status.replace('_', ' ')}</div>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs text-faint">Total PnL {usd(pnl, { signed: true })}: realized from confirmed copies, unrealized marked at current Jupiter prices.</p>
              </Card>
              <Card className="p-5">
                <SectionTitle aside={<button className="hover:text-fg" onClick={() => setTab('Activity')}>View all</button>}>Recent activity</SectionTitle>
                <ul className="space-y-3">
                  {data.activity.length === 0 && <li className="text-sm text-muted">No copied trades yet.</li>}
                {data.activity.slice(0, 7).map((a) => (
                    <li key={a.id} className="flex items-center gap-3 text-sm">
                      <SideTag side={a.side} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate">
                          {a.side === 'buy' ? a.output.symbol : a.input.symbol} <span className="text-faint">· {a.strategyName}</span>
                        </div>
                        <div className="text-xs text-faint">{relativeTime(a.ts, now)}</div>
                      </div>
                      <div className="text-right">
                        <div className="num">{usd(a.usdValue)}</div>
                        <StatusTag status={a.status} />
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          )}
        </div>
      )}

      {tab === 'My strategies' && (
        <Card className="mt-6 overflow-x-auto p-0">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-xs text-faint">
              <tr className="border-b border-line">
                {['Strategy', 'Status', 'Allocated', 'Value', 'Realized', 'Unrealized', 'Copied / skipped', ''].map((h, i) => (
                  <th key={i} className={cx('px-4 py-3 font-normal', i < 2 ? 'text-left' : 'text-right')}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.follows.map((f) => (
                <tr key={f.id} className="border-b border-line/60 last:border-0">
                  <td className="px-4 py-3">
                    <Link href={`/strategies/${f.strategy.slug}`} className="font-medium hover:underline">{f.strategy.name}</Link>
                    <div className="text-xs text-faint">since {new Date(f.since).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })} · {f.mode}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={cx('inline-flex items-center gap-1.5 text-xs capitalize', f.status === 'active' ? 'text-up' : f.status === 'paused' ? 'text-warn' : 'text-muted')}>
                      <span className="size-1.5 rounded-full bg-current" aria-hidden />{f.status.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="num px-4 py-3 text-right">{usd(f.allocationUsd)}</td>
                  <td className="num px-4 py-3 text-right">{usd(f.valueUsd)}</td>
                  <td className={`num px-4 py-3 text-right ${signClass(f.realizedPnlUsd)}`}>{usd(f.realizedPnlUsd, { signed: true })}</td>
                  <td className={`num px-4 py-3 text-right ${signClass(f.unrealizedPnlUsd)}`}>{usd(f.unrealizedPnlUsd, { signed: true })}</td>
                  <td className="num px-4 py-3 text-right text-muted">{f.copiedTrades} / {f.skippedTrades}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-1.5">
                      <button
                        disabled={busy !== null || f.status === 'pending_authorization'}
                        onClick={() => void control([f.id], f.status === 'paused' ? 'resume' : 'pause')}
                        className="rounded-md border border-line px-2 py-1 text-xs text-muted hover:text-fg disabled:opacity-50"
                      >
                        {f.status === 'paused' ? 'Resume' : 'Pause'}
                      </button>
                      <button disabled={busy !== null} onClick={() => void control([f.id], 'stop')} className="rounded-md border border-line px-2 py-1 text-xs text-down disabled:opacity-50">Stop</button>
                    </div>
                  </td>
                </tr>
              ))}
              {data.follows.length === 0 && (
                <tr><td colSpan={8} className="px-4 py-10 text-center text-muted">No followed strategies.</td></tr>
              )}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'Positions' && (
        <Card className="mt-6 overflow-x-auto p-0">
          <table className="w-full min-w-[680px] text-sm">
            <thead className="text-xs text-faint">
              <tr className="border-b border-line">
                {['Token', 'Strategy', 'Quantity', 'Avg entry', 'Value', 'Unrealized'].map((h, i) => (
                  <th key={h} className={cx('px-4 py-3 font-normal', i < 2 ? 'text-left' : 'text-right')}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.positions.map((p) => (
                <tr key={`${p.strategySlug}-${p.token.mint}`} className="border-b border-line/60 last:border-0">
                  <td className="px-4 py-3 font-medium">{p.token.symbol}</td>
                  <td className="px-4 py-3 text-muted">{p.strategySlug}</td>
                  <td className="num px-4 py-3 text-right">{qty(p.quantity)}</td>
                  <td className="num px-4 py-3 text-right">{p.quantity > 0 ? usd(p.costBasisUsd / p.quantity) : '—'}</td>
                  <td className="num px-4 py-3 text-right">{usd(p.valueUsd)}</td>
                  <td className={`num px-4 py-3 text-right ${signClass(p.unrealizedPnlUsd)}`}>
                    {usd(p.unrealizedPnlUsd, { signed: true })}
                    {p.costBasisUsd > 0 && p.unrealizedPnlUsd !== null && <span className="ml-1 text-xs">({pct(p.unrealizedPnlUsd / p.costBasisUsd, 1, true)})</span>}
                  </td>
                </tr>
              ))}
              {data.positions.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-muted">No open positions.</td></tr>
              )}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'Activity' && (
        <div className="mt-6">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {(['all', 'confirmed', 'skipped', 'failed'] as const).map((f) => (
              <button key={f} onClick={() => setFilter(f)} aria-pressed={filter === f} className={cx('rounded-lg border px-3 py-1.5 text-xs capitalize', filter === f ? 'border-fg text-fg' : 'border-line text-muted hover:text-fg')}>
                {f}
              </button>
            ))}
            <span className="ml-auto text-xs text-faint">Profit share paid: {usd(data.feesPaidUsd)}</span>
          </div>
          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="text-xs text-faint">
                <tr className="border-b border-line">
                  {['Side', 'Trade', 'Strategy', 'Value', 'Profit share', 'Status', 'Time', 'Tx'].map((h, i) => (
                    <th key={h} className={cx('px-4 py-3 font-normal', [3, 4, 6, 7].includes(i) ? 'text-right' : 'text-left')}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {activity.map((a) => (
                  <tr key={a.id} className="border-b border-line/60 align-top last:border-0">
                    <td className="px-4 py-3"><SideTag side={a.side} /></td>
                    <td className="px-4 py-3">
                      {a.status === 'confirmed' ? (
                        <><span className="num">{qty(a.input.amount)}</span> <span className="text-muted">{a.input.symbol}</span><span className="px-1.5 text-faint">→</span><span className="num">{qty(a.output.amount)}</span> <span className="text-muted">{a.output.symbol}</span></>
                      ) : (
                        <span className="text-muted">{a.input.symbol} → {a.output.symbol}</span>
                      )}
                      {a.reason && <div className="mt-0.5 text-xs text-faint">{reasonLabel(a.reason)}</div>}
                    </td>
                    <td className="px-4 py-3 text-muted">{a.strategyName}</td>
                    <td className="num px-4 py-3 text-right">{usd(a.usdValue)}</td>
                    <td className="num px-4 py-3 text-right text-muted">{a.feeUsd === null ? '—' : usd(a.feeUsd)}</td>
                    <td className="px-4 py-3"><StatusTag status={a.status} /></td>
                    <td className="px-4 py-3 text-right text-muted">{relativeTime(a.ts, now)}</td>
                    <td className="px-4 py-3 text-right">{a.signature ? <TxLink signature={a.signature} /> : <span className="text-faint">—</span>}</td>
                  </tr>
                ))}
                {activity.length === 0 && (
                  <tr><td colSpan={8} className="px-4 py-10 text-center text-muted">No activity.</td></tr>
                )}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === 'Earnings' && data.earnings && (
        <div className="mt-6 space-y-6">
          <Card className="grid grid-cols-2 gap-6 p-5 md:grid-cols-3">
            <Stat label="Profit share received" value={usd(data.earnings.totalUsd)} sub="0.7% of followers' realized profit" />
            <Stat label="Followers" value={data.earnings.strategies.reduce((n, s) => n + s.followers, 0)} />
            <Stat label="Payments" value={data.earnings.strategies.reduce((n, s) => n + s.payments, 0)} sub="each one an on-chain transfer" />
          </Card>
          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-[520px] text-sm">
              <thead className="text-xs text-faint">
                <tr className="border-b border-line">
                  {['Strategy', 'Followers', 'Payments', 'Received'].map((h, i) => (
                    <th key={h} className={cx('px-4 py-3 font-normal', i === 0 ? 'text-left' : 'text-right')}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.earnings.strategies.map((s) => (
                  <tr key={s.slug} className="border-b border-line/60 last:border-0">
                    <td className="px-4 py-3"><Link href={`/strategies/${s.slug}`} className="font-medium hover:underline">{s.name}</Link></td>
                    <td className="num px-4 py-3 text-right">{s.followers}</td>
                    <td className="num px-4 py-3 text-right">{s.payments}</td>
                    <td className="num px-4 py-3 text-right">{usd(s.earnedUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <p className="text-xs leading-relaxed text-faint">
            Payments arrive directly in your strategy wallet, in SOL, USDC or USDT, inside the follower&apos;s own sell transaction.
            They only happen when a follower realizes profit above their previous peak. Amounts are valued at the time of the trade.
          </p>
        </div>
      )}

      {tab === 'Settings' && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <Card className="p-5">
            <SectionTitle>Wallet permissions</SectionTitle>
            <div className="rounded-lg border border-line bg-surface-2 p-4 text-sm">
              <div className="font-medium">No delegated permissions</div>
              <p className="mt-1 text-muted">Assisted mode: every copied trade requires your wallet signature. There is nothing to revoke.</p>
            </div>
          </Card>
          <Card className="p-5">
            <SectionTitle>Pause &amp; stop</SectionTitle>
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted">Pause all copying</span>
                <button
                  disabled={busy !== null || !data.follows.some((f) => f.status === 'active')}
                  onClick={() => void control(data.follows.filter((f) => f.status === 'active').map((f) => f.id), 'pause')}
                  className="rounded-md border border-line px-3 py-1.5 text-xs disabled:opacity-50"
                >
                  Pause all
                </button>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted">Stop following everything</span>
                <button
                  disabled={busy !== null || data.follows.length === 0}
                  onClick={() => void control(data.follows.map((f) => f.id), 'stop')}
                  className="rounded-md border border-line px-3 py-1.5 text-xs text-down disabled:opacity-50"
                >
                  Stop all
                </button>
              </div>
            </div>
            <p className="mt-4 text-xs text-faint">Stopping never sells your positions automatically; you choose whether to close them.</p>
          </Card>
          <Card className="p-5 lg:col-span-2">
            <SectionTitle>Profit share</SectionTitle>
            <p className="text-sm leading-relaxed text-muted">
              On copied sells that realize profit above your high-water mark for a strategy, 0.7% of that profit goes to the
              creator and 0.3% to LENS, paid inside the transaction you sign. Losses and profit already charged are never
              charged. Risk controls reduce exposure to specific failure modes; they are not guarantees against loss.
            </p>
          </Card>
        </div>
      )}
      {controlError && <p className="mt-4 text-sm text-down">{controlError}</p>}
    </div>
  );
}
