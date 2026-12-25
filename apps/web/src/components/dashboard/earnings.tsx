'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import type { CreatorAnalytics, CreatorRange } from '@/server/data/creator';
import { shortAddress, signClass, usd } from '@/lib/format';
import { BarChart, StepLineChart } from '../charts';
import { Card, Pill, SectionTitle, Stat, cx } from '../ui';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Dates are UTC calendar days, formatted by hand so server and browser render the same text.
const parts = (isoDay: string) => {
  const [y, m, d] = isoDay.split('-').map(Number);
  return { y: y!, m: m! - 1, d: d! };
};
const dayShort = (x: string) => { const p = parts(x); return `${p.d} ${MONTHS[p.m]}`; };
const dayLong = (x: string) => { const p = parts(x); return `${p.d} ${MONTHS[p.m]} ${p.y}`; };
const dateOf = (ms: number) => dayLong(new Date(ms).toISOString().slice(0, 10));
const axisUsd = (v: number) => (v >= 1000 ? `$${(v / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}k` : Number.isInteger(v) ? `$${v}` : `$${v.toFixed(2)}`);

const RANGES: Array<{ value: CreatorRange; label: string }> = [
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
  { value: '1y', label: '1 year' },
];

function FilterLinks<T extends string>({ label, options, value, href }: { label: string; options: Array<{ value: T; label: string }>; value: T; href: (v: T) => string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-line bg-surface-2 p-0.5">
      {options.map((o) => (
        <Link
          key={o.value}
          href={href(o.value)}
          scroll={false}
          role="radio"
          aria-checked={value === o.value}
          className={cx('rounded-md px-3 py-1.5 text-xs font-medium transition-colors', value === o.value ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg')}
        >
          {o.label}
        </Link>
      ))}
    </div>
  );
}

const STATUS: Record<'active' | 'paused' | 'stopped', { label: string; tone: 'up' | 'warn' | 'neutral' }> = {
  active: { label: 'Copying', tone: 'up' },
  paused: { label: 'Paused', tone: 'warn' },
  stopped: { label: 'Stopped', tone: 'neutral' },
};

export function EarningsSection({ data }: { data: CreatorAnalytics }) {
  const { totals: t } = data;
  const qs = (p: { range?: CreatorRange; strategy?: string | null }) => {
    const q = new URLSearchParams();
    const range = p.range ?? data.range;
    const strategy = p.strategy === undefined ? data.strategy : p.strategy;
    if (range !== '90d') q.set('range', range);
    if (strategy) q.set('strategy', strategy);
    const s = q.toString();
    return `/dashboard/earnings${s ? `?${s}` : ''}`;
  };
  const bucketShort = (x: string) => (data.bucket === 'month' ? `${MONTHS[parts(x).m]} ’${String(parts(x).y).slice(2)}` : dayShort(x));
  const bucketLong = (x: string) =>
    data.bucket === 'month' ? `${MONTHS[parts(x).m]} ${parts(x).y}` : data.bucket === 'week' ? `Week of ${dayLong(x)}` : dayLong(x);
  const rangeLabel = RANGES.find((r) => r.value === data.range)!.label.toLowerCase();
  const multi = data.strategies.length > 1;
  const current = data.followers.filter((f) => f.status !== 'stopped');
  const stopped = data.followers.filter((f) => f.status === 'stopped');
  const everFollowed = data.followers.length > 0 || data.followerSeries.some((p) => p.count > 0);

  return (
    <div className="space-y-6">
      <Card className="grid grid-cols-2 gap-6 p-5 md:grid-cols-4">
        <Stat label="Followers" value={t.following} sub={t.paused ? `${t.paused} paused` : 'copying you now'} />
        <Stat
          label="Followers in profit"
          value={t.withClosedTrades ? `${t.inProfit} of ${t.withClosedTrades}` : '—'}
          sub={t.withClosedTrades ? 'net realized PnL, closed trades' : 'no closed trades yet'}
          help="Counts current followers with at least one closed copied trade whose realized PnL on your strategy is above zero. Open positions are not counted."
        />
        <Stat label="Profit share received" value={usd(t.earnedUsd)} sub="all time · 0.7% of follower profit" />
        <Stat label="Payments" value={t.payments} sub="each one an on-chain transfer" />
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <FilterLinks label="Time range" options={RANGES} value={data.range} href={(v) => qs({ range: v })} />
        {multi && (
          <FilterLinks
            label="Strategy"
            options={[{ value: '', label: 'All strategies' }, ...data.strategies.map((s) => ({ value: s.slug, label: s.name }))]}
            value={data.strategy ?? ''}
            href={(v) => qs({ strategy: v || null })}
          />
        )}
        <span className="text-xs text-faint">Days in UTC</span>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <SectionTitle aside={<span className="text-xs text-faint">+{t.periodNew} new · −{t.periodStopped} stopped</span>}>Followers over time</SectionTitle>
          {everFollowed ? (
            <div className="mt-4">
              <StepLineChart
                points={data.followerSeries.map((p) => ({ x: p.day, v: p.count }))}
                label={`Followers at the end of each day, last ${rangeLabel}`}
                valueLabel={(v) => `${v} follower${v === 1 ? '' : 's'}`}
                fmtX={dayShort}
                fmtXLong={dayLong}
              />
            </div>
          ) : (
            <EmptyChart>
              No one has followed {multi && !data.strategy ? 'your strategies' : 'this strategy'} yet. Share your strategy page: followers see your verified on-chain record there.
            </EmptyChart>
          )}
        </Card>
        <Card className="p-5">
          <SectionTitle aside={<span className="num text-xs text-faint">{usd(t.periodEarnedUsd)} in the last {rangeLabel}</span>}>Profit share received</SectionTitle>
          {t.periodEarnedUsd > 0 ? (
            <div className="mt-4">
              <BarChart
                bars={data.earningsSeries.map((b) => ({ x: b.start, v: b.usd, n: b.payments }))}
                label={`Profit share received per ${data.bucket}, last ${rangeLabel}`}
                fmtValue={(v) => (v === 0 ? '$0' : usd(v))}
                fmtX={bucketShort}
                fmtXLong={bucketLong}
                detail={(b) => `${b.n} payment${b.n === 1 ? '' : 's'}`}
                headX={data.bucket === 'day' ? 'Day (UTC)' : data.bucket === 'week' ? 'Week (UTC)' : 'Month (UTC)'}
              />
            </div>
          ) : (
            <EmptyChart>
              No profit share in the last {rangeLabel}. You&apos;re paid only when a follower sells at a profit above their previous peak, so quiet or losing
              periods pay nothing.
            </EmptyChart>
          )}
        </Card>
      </div>

      <Card className="overflow-x-auto p-0">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4">
          <h3 className="text-sm font-semibold">Your followers</h3>
          <span className="text-xs text-faint">Allocations and risk limits are private to each follower and not shown.</span>
        </div>
        {current.length === 0 && stopped.length === 0 ? (
          <p className="px-4 pb-5 pt-3 text-sm text-muted">No followers yet.</p>
        ) : (
          <table className="mt-2 w-full min-w-[760px] text-sm">
            <thead className="text-xs text-faint">
              <tr className="border-b border-line">
                {['Follower', ...(multi ? ['Strategy'] : []), 'Status', 'Following since', 'Trades copied', 'Realized PnL', 'Paid you'].map((h, i) => (
                  <th key={h} className={cx('px-4 py-3 font-normal', i < (multi ? 4 : 3) ? 'text-left' : 'text-right')}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...current, ...stopped].map((f) => (
                <tr key={f.id} className={cx('border-b border-line/60 last:border-0', f.status === 'stopped' && 'text-muted')}>
                  <td className="px-4 py-3">
                    <a
                      href={`https://solscan.io/account/${f.wallet}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="num underline decoration-line-strong underline-offset-4 hover:text-fg"
                      title={f.wallet}
                    >
                      {shortAddress(f.wallet, 4)}
                    </a>
                  </td>
                  {multi && <td className="px-4 py-3"><Link href={`/strategies/${f.strategySlug}`} className="hover:underline">{f.strategyName}</Link></td>}
                  <td className="px-4 py-3">
                    <Pill tone={STATUS[f.status].tone}>{STATUS[f.status].label}</Pill>
                    {f.stoppedAt && <span className="ml-2 text-xs text-faint">{dateOf(f.stoppedAt)}</span>}
                  </td>
                  <td className="px-4 py-3">{dateOf(f.since)}</td>
                  <td className="num px-4 py-3 text-right">
                    {f.tradesCopied}
                    {f.lastTradeAt && <div className="text-xs text-faint">last {dateOf(f.lastTradeAt)}</div>}
                  </td>
                  <td className={cx('num px-4 py-3 text-right', f.tradesCopied ? signClass(f.realizedPnlUsd) : 'text-faint')}>
                    {f.tradesCopied ? usd(f.realizedPnlUsd, { signed: true }) : '—'}
                  </td>
                  <td className="num px-4 py-3 text-right">{usd(f.paidYouUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <p className="text-xs leading-relaxed text-faint">
        Realized PnL counts closed copied trades only; open positions are not included, so it is not a follower&apos;s total result. Stopped followers
        appear for the selected period. Payments arrive directly in your strategy wallet, in SOL, USDC or USDT, inside the follower&apos;s own sell
        transaction, and are valued at the time of the trade. Exit rules on mirrored positions follow the same rule; intents and followers&apos; own positions
        are never charged.
      </p>
    </div>
  );
}

function EmptyChart({ children }: { children: ReactNode }) {
  return <div className="mt-4 flex h-[220px] items-center justify-center rounded-xl border border-dashed border-line px-6 text-center text-sm text-muted">{children}</div>;
}
