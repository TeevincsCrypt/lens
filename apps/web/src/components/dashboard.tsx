'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ActivityView, DashboardView, ExecutionSource, ExecutionStatus } from '@/server/data/types';
import type { PositionRow, TradingSummary } from '@/server/data/trading-types';
import { reasonLabel, relativeTime, signClass, usd, qty } from '@/lib/format';
import { send, Toggle } from './forms';
import { SideTag, TxLink } from './trades-table';
import { Card, SectionTitle, Stat, cx } from './ui';

export function StatusTag({ status }: { status: ExecutionStatus }) {
  const c = { confirmed: 'text-up', skipped: 'text-muted', failed: 'text-down', expired: 'text-faint', submitted: 'text-warn' }[status];
  return <span className={cx('text-xs font-medium capitalize', c)}>{status}</span>;
}

const SOURCE_LABEL: Record<ExecutionSource, string> = { mirror: 'Mirror', exit: 'Exit', intent: 'Intent', manual: 'Manual' };

export function SourceTag({ source }: { source: ExecutionSource }) {
  return <span className="rounded border border-line px-1.5 py-0.5 text-[11px] font-medium text-muted">{SOURCE_LABEL[source]}</span>;
}

function useFollowControl() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function control(ids: string[], action: 'pause' | 'resume' | 'stop') {
    if (action === 'stop' && !window.confirm('Stop following? Your open positions are kept; nothing is sold.')) return;
    setBusy(ids.join(',') + action);
    setError(null);
    try {
      for (const id of ids) {
        const res = await fetch(`/api/follows/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action }) });
        if (!res.ok && res.status !== 409) throw new Error('Could not update the follow.');
      }
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the follow.');
    } finally {
      setBusy(null);
    }
  }
  return { busy, error, control };
}

export function Overview({ data, positions, summary, now }: { data: DashboardView; positions: PositionRow[]; summary: TradingSummary; now: number }) {
  const unpriced = positions.filter((p) => p.price === null).length;
  const allUnpriced = positions.length > 0 && unpriced === positions.length;
  const value = allUnpriced ? null : positions.reduce((s, p) => s + (p.valueUsd ?? 0), 0);
  const unrealized = allUnpriced ? null : positions.reduce((s, p) => s + (p.unrealizedPnlUsd ?? 0), 0);
  return (
    <div className="space-y-6">
      <Card className="grid grid-cols-2 gap-6 p-5 md:grid-cols-5">
        <Stat label="Tracked positions" value={usd(value)} sub={`${positions.length} open${unpriced ? ` · ${unpriced} unpriced, not counted` : ''}`} />
        <Stat label="Unrealized PnL" value={usd(unrealized, { signed: true })} valueClass={signClass(unrealized)} sub={allUnpriced ? 'no reliable prices right now' : 'at current Jupiter prices'} />
        <Stat
          label="Today's PnL"
          value={summary.dailyPnlUsd === null ? '—' : usd(summary.dailyPnlUsd, { signed: true })}
          valueClass={signClass(summary.dailyPnlUsd)}
          sub={summary.remainingDailyLossUsd !== null ? `${usd(summary.remainingDailyLossUsd)} loss allowance left` : summary.profileName ? 'no daily loss limit set' : 'needs a risk profile'}
        />
        <Stat label="Active exit rules" value={summary.activeExits} sub={<Link href="/dashboard/exits" className="hover:text-fg">Manage exits →</Link>} />
        <Stat label="Active intents" value={summary.activeIntents} sub={<Link href="/dashboard/intents" className="hover:text-fg">Manage intents →</Link>} />
      </Card>

      {!summary.profileName && (
        <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <h2 className="text-[15px] font-medium">Set your account risk limits</h2>
            <p className="mt-1 text-sm text-muted">One profile caps trade size, daily loss, allocation, token exposure, slippage and liquidity across Mirror, Exit and Intent.</p>
          </div>
          <Link href="/dashboard/risk" className="rounded-lg border border-line-strong px-3 py-2 text-sm font-medium hover:bg-surface-3">Create a risk profile</Link>
        </Card>
      )}

      {data.pending.length === 0 && (
        <Card className="p-5">
          <SectionTitle>Waiting for your signature</SectionTitle>
          <p className="text-sm text-muted">
            Nothing waiting. Copies from strategies you follow, triggered exit rules and intents appear here, and at the top of every dashboard page, for you to review and sign.
          </p>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="min-w-0 p-5 lg:col-span-2">
          <SectionTitle aside={<Link className="hover:text-fg" href="/dashboard/positions">All positions</Link>}>Open positions</SectionTitle>
          {positions.length === 0 ? (
            <p className="text-sm text-muted">
              No open positions. Follow a <Link href="/strategies" className="underline underline-offset-4">strategy</Link>, create a buy <Link href="/dashboard/intents" className="underline underline-offset-4">intent</Link>, or{' '}
              <Link href="/dashboard/positions" className="underline underline-offset-4">track a token you already hold</Link>.
            </p>
          ) : (
            <ul className="divide-y divide-line/60">
              {positions.slice(0, 8).map((p) => (
                <li key={p.key} className="flex items-center gap-4 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <span className="font-medium">{p.token.symbol}</span>{' '}
                    <span className="text-faint">· {p.strategyName ?? (p.costSource === 'manual' ? 'own · your entry price' : 'own')}</span>
                    <div className="text-xs text-faint">{qty(p.quantity)} · {p.activeRules ? `${p.activeRules} exit rule${p.activeRules > 1 ? 's' : ''}` : 'no exit rules'}</div>
                  </div>
                  <div className="text-right">
                    <div className="num">{usd(p.valueUsd)}</div>
                    <div className={cx('num text-xs', signClass(p.unrealizedPnlUsd))}>{usd(p.unrealizedPnlUsd, { signed: true })}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-5">
          <SectionTitle aside={<Link className="hover:text-fg" href="/dashboard/activity">View all</Link>}>Recent activity</SectionTitle>
          <ul className="space-y-3">
            {data.activity.length === 0 && <li className="text-sm text-muted">No trades yet.</li>}
            {data.activity.slice(0, 7).map((a) => (
              <li key={a.id} className="flex items-center gap-3 text-sm">
                <SideTag side={a.side} />
                <div className="min-w-0 flex-1">
                  <div className="truncate">
                    {a.side === 'buy' ? a.output.symbol : a.input.symbol} <span className="text-faint">· {a.label}</span>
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
    </div>
  );
}

export function MirrorSection({ data }: { data: DashboardView }) {
  const { busy, error, control } = useFollowControl();
  const t = data.totals;
  return (
    <div className="space-y-6">
      <Card className="grid grid-cols-2 gap-6 p-5 md:grid-cols-5">
        <Stat label="Allocated capital" value={usd(t.allocatedUsd)} />
        <Stat label="Mirrored positions" value={usd(t.valueUsd)} sub="at current prices" />
        <Stat label="Realized PnL" value={usd(t.realizedPnlUsd, { signed: true })} valueClass={signClass(t.realizedPnlUsd)} />
        <Stat label="Unrealized PnL" value={usd(t.unrealizedPnlUsd, { signed: true })} valueClass={signClass(t.unrealizedPnlUsd)} />
        <Stat label="Active strategies" value={t.activeStrategies} sub={`${usd(data.feesPaidUsd)} profit share paid`} />
      </Card>
      {data.follows.length === 0 ? (
        <Card className="p-10 text-center">
          <h2 className="font-medium">You&apos;re not following any strategies yet</h2>
          <p className="mt-2 text-sm text-muted">Mirror is optional. Exit rules, intents and risk limits all work on your own trades too.</p>
          <Link href="/strategies" className="mt-5 inline-block text-sm underline underline-offset-4">Explore strategies</Link>
        </Card>
      ) : (
        <Card className="overflow-x-auto p-0">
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
                    <div className="text-xs text-faint">since {new Date(f.since).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })} · {f.mode} · HWM {usd(f.highWaterMarkUsd)}</div>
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
            </tbody>
          </table>
        </Card>
      )}
      <p className="text-xs text-faint">Your account risk profile applies on top of each follow&apos;s own limits; the stricter limit wins. Copies of a paused or stopped account are not created.</p>
      {error && <p className="text-sm text-down">{error}</p>}
    </div>
  );
}

export function ActivityTable({ activity, now, feesPaidUsd, sources = true }: { activity: ActivityView[]; now: number; feesPaidUsd?: number; sources?: boolean }) {
  const [filter, setFilter] = useState<'all' | 'confirmed' | 'skipped' | 'failed'>('all');
  const [source, setSource] = useState<'all' | ExecutionSource>('all');
  const rows = activity.filter(
    (a) =>
      (filter === 'all' || (filter === 'skipped' ? a.status === 'skipped' || a.status === 'expired' : a.status === filter)) &&
      (source === 'all' || a.source === source),
  );
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {(['all', 'confirmed', 'skipped', 'failed'] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} aria-pressed={filter === f} className={cx('rounded-lg border px-3 py-1.5 text-xs capitalize', filter === f ? 'border-fg text-fg' : 'border-line text-muted hover:text-fg')}>
            {f}
          </button>
        ))}
        {sources && (
          <>
            <span className="mx-1 h-4 w-px bg-line" aria-hidden />
            {(['all', 'mirror', 'exit', 'intent', 'manual'] as const).map((s) => (
              <button key={s} onClick={() => setSource(s)} aria-pressed={source === s} className={cx('rounded-lg border px-3 py-1.5 text-xs capitalize', source === s ? 'border-fg text-fg' : 'border-line text-muted hover:text-fg')}>
                {s === 'all' ? 'All sources' : SOURCE_LABEL[s]}
              </button>
            ))}
          </>
        )}
        {feesPaidUsd !== undefined && <span className="ml-auto text-xs text-faint">Profit share paid: {usd(feesPaidUsd)}</span>}
      </div>
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="text-xs text-faint">
            <tr className="border-b border-line">
              {['Side', 'Trade', 'Source', 'Value', 'Profit share', 'Status', 'Time', 'Tx'].map((h, i) => (
                <th key={h} className={cx('px-4 py-3 font-normal', [3, 4, 6, 7].includes(i) ? 'text-right' : 'text-left')}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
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
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2"><SourceTag source={a.source} /><span className="truncate text-xs text-muted">{a.label.replace(/^(Exit|Intent) · /, '')}</span></div>
                </td>
                <td className="num px-4 py-3 text-right">{usd(a.usdValue)}</td>
                <td className="num px-4 py-3 text-right text-muted">{a.feeUsd === null ? '—' : usd(a.feeUsd)}</td>
                <td className="px-4 py-3"><StatusTag status={a.status} /></td>
                <td className="px-4 py-3 text-right text-muted">{relativeTime(a.ts, now)}</td>
                <td className="px-4 py-3 text-right">{a.signature ? <TxLink signature={a.signature} /> : <span className="text-faint">—</span>}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={8} className="px-4 py-10 text-center text-muted">No activity.</td></tr>
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

export function EarningsSection({ earnings }: { earnings: NonNullable<DashboardView['earnings']> }) {
  return (
    <div className="space-y-6">
      <Card className="grid grid-cols-2 gap-6 p-5 md:grid-cols-3">
        <Stat label="Profit share received" value={usd(earnings.totalUsd)} sub="0.7% of followers' realized profit" />
        <Stat label="Followers" value={earnings.strategies.reduce((n, s) => n + s.followers, 0)} />
        <Stat label="Payments" value={earnings.strategies.reduce((n, s) => n + s.payments, 0)} sub="each one an on-chain transfer" />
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
            {earnings.strategies.map((s) => (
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
        Exit rules on mirrored positions follow the same rule; intents and your own positions are never charged.
      </p>
    </div>
  );
}

export function SettingsSection({ data, summary }: { data: DashboardView; summary: TradingSummary }) {
  const { busy, error, control } = useFollowControl();
  const router = useRouter();
  const [exitsBusy, setExitsBusy] = useState(false);
  const [exitsError, setExitsError] = useState<string | null>(null);

  async function setExitsWhenPaused(v: boolean) {
    setExitsBusy(true);
    setExitsError(null);
    const r = await send('/api/risk/status', 'POST', { exitsWhenPaused: v });
    setExitsBusy(false);
    if (!r.ok) setExitsError(r.message);
    else router.refresh();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="p-5">
        <SectionTitle>Execution authority</SectionTitle>
        <div className="rounded-lg border border-line bg-surface-2 p-4 text-sm">
          <div className="font-medium">Assisted signing — no delegated permissions</div>
          <p className="mt-1 leading-relaxed text-muted">
            LENS never holds your keys and has no permission to move your tokens. Copies, exit rules and intents prepare a
            trade when they trigger; nothing executes until you review and sign it in your wallet.
          </p>
        </div>
        <p className="mt-3 text-xs text-faint">
          Unattended execution would need an audited on-chain program or a scoped session key; it isn&apos;t available.{' '}
          <Link href="/dashboard/risk#approvals" className="underline underline-offset-4">Review token approvals other apps hold on your wallet</Link>.
        </p>
      </Card>
      <Card className="p-5">
        <SectionTitle>Emergency controls</SectionTitle>
        <div className="space-y-4 text-sm">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div>Keep exit rules running while paused</div>
              <div className="text-xs text-faint">Pausing stops new Mirror copies and intents. Exits can keep protecting positions.</div>
            </div>
            <Toggle checked={summary.status.exitsWhenPaused} onChange={(v) => void setExitsWhenPaused(v)} label="Keep exit rules running while paused" disabled={exitsBusy} />
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-muted">Pause every followed strategy</span>
            <button
              disabled={busy !== null || !data.follows.some((f) => f.status === 'active')}
              onClick={() => void control(data.follows.filter((f) => f.status === 'active').map((f) => f.id), 'pause')}
              className="rounded-md border border-line px-3 py-1.5 text-xs disabled:opacity-50"
            >
              Pause all follows
            </button>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-muted">Stop following everything</span>
            <button
              disabled={busy !== null || data.follows.length === 0}
              onClick={() => void control(data.follows.map((f) => f.id), 'stop')}
              className="rounded-md border border-line px-3 py-1.5 text-xs text-down disabled:opacity-50"
            >
              Stop all follows
            </button>
          </div>
        </div>
        <p className="mt-4 text-xs text-faint">The account-wide Pause trading and Stop all controls are at the top of every dashboard page. Stopping never sells positions.</p>
        {(error || exitsError) && <p className="mt-2 text-sm text-down">{error ?? exitsError}</p>}
      </Card>
      <Card className="p-5">
        <SectionTitle>Notifications</SectionTitle>
        <p className="text-sm leading-relaxed text-muted">
          Triggered trades, risk blocks and pauses are recorded and shown in this dashboard, which checks your exit rules and
          intents while it is open. Push, email or Telegram alerts aren&apos;t available yet, so a trigger can wait unseen until you open LENS;
          it expires after 5 minutes and re-arms.
        </p>
      </Card>
      <Card className="p-5">
        <SectionTitle>Profit share</SectionTitle>
        <p className="text-sm leading-relaxed text-muted">
          On mirrored sells, including exit rules and manual closes of mirrored positions, that realize profit above your
          high-water mark for a strategy, 0.7% of that profit goes to the creator and 0.3% to LENS, paid inside the transaction you sign.
          Losses and profit already charged are never charged. Your own trades and intents carry no LENS fee. Risk controls reduce exposure to
          specific failure modes; they are not guarantees against loss.
        </p>
      </Card>
    </div>
  );
}
