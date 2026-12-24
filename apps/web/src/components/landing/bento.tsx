import type { ActivityView, StrategySummary } from '@/server/data/types';
import { pct, qty, reasonLabel, relativeTime } from '@/lib/format';
import { LensMark } from '../brand';
import { cx } from '../ui';

export function BentoCard({ title, body, children, className, delay = 0 }: { title: string; body: string; children: React.ReactNode; className?: string; delay?: number }) {
  return (
    <div
      style={{ ['--d' as string]: `${delay}ms` }}
      className={cx(
        'reveal group flex flex-col overflow-hidden rounded-3xl border border-line bg-surface-2 transition-[box-shadow,translate] duration-500 hover:-translate-y-1 hover:shadow-[var(--shadow-float)]',
        className,
      )}
    >
      <div className="relative flex min-h-[220px] flex-1 items-center justify-center p-6">{children}</div>
      <div className="px-6 pb-6">
        <h3 className="text-[15px] font-medium">{title}</h3>
        <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{body}</p>
      </div>
    </div>
  );
}

const chip = 'rounded-full border border-line bg-surface px-2.5 py-1.5 text-[11px] sm:px-3 sm:text-xs shadow-[var(--shadow-card)] whitespace-nowrap';

/** Inputs converging into LENS, then out to metrics. */
export function VerifyFlow() {
  const inputs = ['Wallet signature', 'Indexed swap history', 'USD price at trade time'];
  return (
    <div className="grid w-full max-w-xl grid-cols-[auto_1fr_auto_1fr_auto] items-center">
      <div className="flex flex-col gap-5">
        {inputs.map((t) => (
          <span key={t} className={chip}>{t}</span>
        ))}
      </div>
      <svg viewBox="0 0 100 120" preserveAspectRatio="none" className="h-[132px] w-full min-w-3" aria-hidden>
        {[16, 60, 104].map((y) => (
          <g key={y}>
            <path d={`M0 ${y} C 55 ${y}, 45 60, 100 60`} fill="none" stroke="var(--color-line-strong)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            <path d={`M0 ${y} C 55 ${y}, 45 60, 100 60`} fill="none" stroke="var(--color-brand)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" className="flow-dash" />
          </g>
        ))}
      </svg>
      <span className="relative flex size-16 items-center justify-center">
        <span className="pulse-ring absolute inset-2 rounded-full border border-brand/40" aria-hidden />
        <span style={{ ['--d' as string]: '1s' }} className="pulse-ring absolute inset-2 rounded-full border border-brand/40" aria-hidden />
        <span className="relative flex size-16 items-center justify-center rounded-full border border-line bg-surface shadow-[0_12px_30px_-10px_rgb(91_63_243/0.55)]">
          <LensMark className="h-[18px] w-auto" />
        </span>
      </span>
      <svg viewBox="0 0 100 10" preserveAspectRatio="none" className="h-[10px] w-full" aria-hidden>
        <path d="M0 5 H100" stroke="var(--color-brand)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" className="flow-dash" />
      </svg>
      <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-3 text-xs shadow-[var(--shadow-card)]">
        {['Return', 'Drawdown', 'Consistency'].map((t) => (
          <span key={t} className="flex items-center gap-2 whitespace-nowrap">
            <span className="size-1.5 rounded-full bg-brand" aria-hidden />
            {t}
          </span>
        ))}
      </div>
    </div>
  );
}

export function RankPanel({ s }: { s: StrategySummary | undefined }) {
  const m = s?.metrics;
  if (!s || !m) return <span className="text-sm text-faint">No ranked strategies yet.</span>;
  const rows: Array<[string, string, number]> = [
    ['Consistency score', m.consistencyScore.toFixed(0), m.consistencyScore / 100],
    ['Max drawdown', pct(-m.maxDrawdown, 1), Math.min(1, m.maxDrawdown / 0.5)],
    ['Win rate', pct(m.winRate, 0), m.winRate ?? 0],
    ['Sample size', `${m.tradeCount} trades`, Math.min(1, m.tradeCount / 800)],
  ];
  return (
    <div className="w-full max-w-[260px] rounded-xl border border-line bg-surface p-4 shadow-[var(--shadow-card)]">
      <div className="truncate text-xs font-medium">{s.name}</div>
      <div className="mt-3 space-y-3">
        {rows.map(([k, v, f]) => (
          <div key={k}>
            <div className="flex justify-between text-[11px]">
              <span className="text-muted">{k}</span>
              <span className="num font-medium">{v}</span>
            </div>
            <div className="mt-1 h-1 rounded-full bg-surface-3">
              <div className="grow h-1 rounded-full bg-brand" style={{ width: `${Math.max(4, f * 100)}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SizingExample() {
  return (
    <div className="w-full max-w-[280px] space-y-2 text-xs">
      <div className="rounded-xl border border-line bg-surface p-3 shadow-[var(--shadow-card)]">
        <div className="text-[10px] uppercase tracking-[0.14em] text-faint">Creator</div>
        <div className="mt-1">Buys with <span className="num font-medium">8%</span> of their portfolio</div>
      </div>
      <div className="flex justify-center text-faint" aria-hidden>↓</div>
      <div className="rounded-xl border border-brand bg-brand p-3 text-white shadow-[0_12px_30px_-12px_rgb(91_63_243/0.8)]">
        <div className="text-[10px] uppercase tracking-[0.14em] opacity-60">You, $1,000 allocated</div>
        <div className="mt-1">Buy <span className="num font-medium">$80</span>, capped by your per-trade limit</div>
      </div>
      <p className="pt-1 text-center text-[10px] text-faint">Illustrative example of proportional sizing</p>
    </div>
  );
}

export function LimitsList() {
  const rules: Array<[string, boolean]> = [
    ['Max per trade', true],
    ['Max token exposure', true],
    ['Max slippage', true],
    ['Daily loss limit', true],
    ['Pause at your loss limit', true],
    ['Skip tokens below liquidity floor', false],
  ];
  return (
    <ul className="w-full max-w-[280px] divide-y divide-line rounded-xl border border-line bg-surface text-xs shadow-[var(--shadow-card)]">
      {rules.map(([t, on]) => (
        <li key={t} className="flex items-center justify-between gap-3 px-3 py-2">
          <span className="text-muted">{t}</span>
          <span className={cx('relative h-4 w-7 shrink-0 rounded-full transition-colors', on ? 'bg-brand' : 'bg-surface-3')} role="img" aria-label={on ? 'On' : 'Off'}>
            <span className={cx('absolute top-0.5 size-3 rounded-full bg-bg shadow', on ? 'left-3.5' : 'left-0.5')} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ActivityLog({ items, now }: { items: ActivityView[]; now: number }) {
  if (items.length === 0) return <span className="text-sm text-faint">Copied trades will appear here.</span>;
  return (
    <ul className="w-full max-w-[300px] space-y-2 text-xs">
      {items.map((a) => (
        <li key={a.id} className="rounded-xl border border-line bg-surface p-2.5 shadow-[var(--shadow-card)]">
          <div className="flex items-center gap-2">
            <span className={cx('size-1.5 rounded-full', a.status === 'confirmed' ? 'bg-up' : a.status === 'skipped' ? 'bg-warn' : 'bg-down')} aria-hidden />
            <span className="font-medium capitalize">{a.status === 'confirmed' ? (a.side === 'sell' ? 'Sold' : 'Bought') : a.status}</span>
            <span className="num text-muted">{a.status === 'confirmed' ? `${qty(a.output.amount)} ${a.output.symbol}` : a.output.symbol}</span>
            <span className="ml-auto text-[10px] text-faint">{relativeTime(a.ts, now)}</span>
          </div>
          {a.reason && <p className="mt-1 line-clamp-2 pl-3.5 text-[11px] leading-snug text-muted">{reasonLabel(a.reason)}</p>}
        </li>
      ))}
    </ul>
  );
}

/** Worked example of the profit share on $100 of new profit (arithmetic, not a performance claim). */
export function ProfitShare() {
  const rows: Array<[string, string, string]> = [
    ['You keep', '$99.00', 'bg-up'],
    ['Creator · 0.7%', '$0.70', 'bg-brand'],
    ['LENS · 0.3%', '$0.30', 'bg-[var(--color-lens)]'],
  ];
  return (
    <div className="w-full max-w-[280px] rounded-xl border border-line bg-surface p-4 shadow-[var(--shadow-card)]">
      <div className="text-[11px] text-faint">Example: a copied sell realizes $100 above your peak</div>
      <div className="mt-3 flex h-2 overflow-hidden rounded-full">
        <span className="grow bg-up" style={{ flexBasis: '90%' }} />
        <span className="bg-brand" style={{ flexBasis: '7%' }} />
        <span className="bg-[var(--color-lens)]" style={{ flexBasis: '3%' }} />
      </div>
      <ul className="mt-3 space-y-1.5 text-xs">
        {rows.map(([k, v, c]) => (
          <li key={k} className="flex items-center gap-2">
            <span className={cx('size-1.5 rounded-full', c)} aria-hidden />
            <span className="text-muted">{k}</span>
            <span className="num ml-auto font-medium">{v}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 border-t border-line pt-2 text-[11px] text-faint">A losing sell: $0 fee. Bar widths exaggerated to be visible.</div>
    </div>
  );
}
