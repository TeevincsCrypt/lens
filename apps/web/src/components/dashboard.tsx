'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { DashboardView } from '@/server/data/types';
import { pct, qty, relativeTime, signClass, usd } from '@/lib/format';
import { EquityChart } from './charts/equity-chart';
import { SideTag, TxLink } from './trades-table';
import { Card, DemoTag, SectionTitle, Stat, cx } from './ui';

const TABS = ['Overview', 'My strategies', 'Positions', 'Activity', 'Settings'] as const;
type Tab = (typeof TABS)[number];

const REASONS: Record<string, string> = {
  below_minimum: 'Below your minimum trade size',
  exposure_limit_reached: 'Token exposure limit reached',
  insufficient_balance: 'Insufficient balance',
  creator_portfolio_unknown: 'Creator portfolio value unknown',
  slippage_exceeded: 'Slippage exceeded — transaction reverted, no funds moved',
  stale_signal: 'Signal too old',
  invalid_signal: 'Invalid signal',
};

function StatusTag({ status }: { status: 'confirmed' | 'skipped' | 'failed' }) {
  const c = { confirmed: 'text-up', skipped: 'text-muted', failed: 'text-down' }[status];
  return <span className={cx('text-xs font-medium capitalize', c)}>{status}</span>;
}

export function Dashboard({ data, now }: { data: DashboardView; now: number }) {
  const [tab, setTab] = useState<Tab>('Overview');
  const [filter, setFilter] = useState<'all' | 'confirmed' | 'skipped' | 'failed'>('all');
  const t = data.totals;
  const pnl = t.realizedPnlUsd + t.unrealizedPnlUsd;
  const activity = filter === 'all' ? data.activity : data.activity.filter((a) => a.status === filter);
  const fees = data.activity.reduce((s, a) => s + (a.feeUsd ?? 0), 0);
  const controlsDisabled = 'Controls activate with copy execution (private beta)';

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
            <Stat label="Portfolio value" value={usd(t.valueUsd)} sub={t.allocatedUsd > 0 ? pct(t.valueUsd / t.allocatedUsd - 1, 1, true) + ' vs allocated' : undefined} />
            <Stat label="Realized PnL" value={usd(t.realizedPnlUsd, { signed: true })} valueClass={signClass(t.realizedPnlUsd)} />
            <Stat label="Unrealized PnL" value={usd(t.unrealizedPnlUsd, { signed: true })} valueClass={signClass(t.unrealizedPnlUsd)} />
            <Stat label="Active strategies" value={t.activeStrategies} sub={`${data.follows.length} followed`} />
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
                <EquityChart points={data.equity} label="Copy portfolio return" />
                <p className="mt-3 text-xs text-faint">Total PnL {usd(pnl, { signed: true })}. Time-weighted across all followed strategies.</p>
              </Card>
              <Card className="p-5">
                <SectionTitle aside={<button className="hover:text-fg" onClick={() => setTab('Activity')}>View all</button>}>Recent activity</SectionTitle>
                <ul className="space-y-3">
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
                      <button disabled title={controlsDisabled} className="rounded-md border border-line px-2 py-1 text-xs text-muted disabled:opacity-50">{f.status === 'paused' ? 'Resume' : 'Pause'}</button>
                      <button disabled title={controlsDisabled} className="rounded-md border border-line px-2 py-1 text-xs text-down disabled:opacity-50">Stop</button>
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
            <span className="ml-auto text-xs text-faint">Network fees: {usd(fees)}</span>
          </div>
          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="text-xs text-faint">
                <tr className="border-b border-line">
                  {['Side', 'Trade', 'Strategy', 'Value', 'Fee', 'Status', 'Time', 'Tx'].map((h, i) => (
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
                      {a.reason && <div className="mt-0.5 text-xs text-faint">{REASONS[a.reason] ?? a.reason}</div>}
                    </td>
                    <td className="px-4 py-3 text-muted">{a.strategyName}</td>
                    <td className="num px-4 py-3 text-right">{usd(a.usdValue)}</td>
                    <td className="num px-4 py-3 text-right text-muted">{a.feeUsd === null ? '—' : usd(a.feeUsd)}</td>
                    <td className="px-4 py-3"><StatusTag status={a.status} /></td>
                    <td className="px-4 py-3 text-right text-muted">{relativeTime(a.ts, now)}</td>
                    <td className="px-4 py-3 text-right">{a.status === 'skipped' ? <span className="text-faint">—</span> : <TxLink signature={a.signature} />}</td>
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

      {tab === 'Settings' && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <Card className="p-5">
            <SectionTitle>Wallet permissions</SectionTitle>
            <div className="rounded-lg border border-line bg-surface-2 p-4 text-sm">
              <div className="font-medium">No delegated permissions</div>
              <p className="mt-1 text-muted">Assisted mode only: every copied trade requires your wallet signature. There is nothing to revoke.</p>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-faint">
              In automated mode (after audit), each followed strategy has its own Copy Account. You can revoke the executor
              or close the account — returning all funds to your wallet — directly on-chain at any time.
            </p>
          </Card>
          <Card className="p-5">
            <SectionTitle>Pause &amp; stop</SectionTitle>
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between gap-4"><span className="text-muted">Pause all copying</span><button disabled title={controlsDisabled} className="rounded-md border border-line px-3 py-1.5 text-xs disabled:opacity-50">Pause all</button></div>
              <div className="flex items-center justify-between gap-4"><span className="text-muted">Stop following everything</span><button disabled title={controlsDisabled} className="rounded-md border border-line px-3 py-1.5 text-xs text-down disabled:opacity-50">Stop all</button></div>
            </div>
            <p className="mt-4 text-xs text-faint">Stopping never sells your positions automatically; you choose whether to close them.</p>
          </Card>
          <Card className="p-5">
            <SectionTitle aside="defaults for new follows">Risk controls</SectionTitle>
            <dl className="space-y-2 text-sm">
              {[
                ['Max per trade', 'Set per follow'],
                ['Min per trade', '$5'],
                ['Max exposure to one token', '25%'],
                ['Max slippage', '100 bps'],
                ['Min token liquidity', '$50,000'],
                ['Auto-pause drawdown', '30%'],
                ['Max signal age', '30 s'],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between"><dt className="text-muted">{k}</dt><dd className="num">{v}</dd></div>
              ))}
            </dl>
            <p className="mt-4 text-xs text-faint">Risk controls reduce exposure to specific failure modes. They are not guarantees against loss.</p>
          </Card>
          <Card className="p-5">
            <SectionTitle>Notifications</SectionTitle>
            <div className="space-y-3 text-sm">
              {['Copied trade confirmed', 'Execution failed or skipped', 'Strategy auto-paused', 'Signature requested (assisted mode)'].map((n) => (
                <label key={n} className="flex items-center justify-between text-muted">
                  {n}
                  <input type="checkbox" defaultChecked disabled />
                </label>
              ))}
            </div>
            <p className="mt-4 text-xs text-faint">Delivery channels (email, Telegram, push) arrive with the private beta.</p>
          </Card>
        </div>
      )}
      {data.isDemo && (
        <p className="mt-8 flex items-center gap-2 text-xs text-faint">
          <DemoTag /> Simulated follower: creator trades replayed through the real LENS sizing engine with a 0.4% fill
          penalty and simulated failures. No real transactions.
        </p>
      )}
    </div>
  );
}
