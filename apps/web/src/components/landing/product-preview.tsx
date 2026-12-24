import { DEFAULT_RISK_SETTINGS } from '@lens/core';
import type { ActivityView, StrategyDetail, StrategySummary } from '@/server/data/types';
import { pct, qty, reasonLabel, shortAddress, signClass } from '@/lib/format';
import { LensMark } from '../brand';
import Link from 'next/link';
import { Avatar, RiskBadge, VerificationBadge, cx } from '../ui';

/** Equity curve (return since start), wiped in from the left on load. */
function Curve({ equity, width = 560, height = 170 }: { equity: StrategyDetail['equity']; width?: number; height?: number }) {
  if (equity.length < 2) return null;
  const base = equity[0]!.index;
  const r = equity.map((e) => e.index / base - 1);
  const min = Math.min(0, ...r);
  const max = Math.max(0, ...r);
  const span = max - min || 1;
  const pad = 6;
  const x = (i: number) => (i / (r.length - 1)) * width;
  const y = (v: number) => pad + (1 - (v - min) / span) * (height - pad * 2);
  const d = r.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="wipe h-[170px] w-full" role="img" aria-label="Equity curve">
      <defs>
        <linearGradient id="pv-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--color-brand)" stopOpacity="0.18" />
          <stop offset="1" stopColor="var(--color-brand)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((t) => (
        <line key={t} x1="0" x2={width} y1={height * t} y2={height * t} stroke="var(--color-line)" strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
      ))}
      <line x1="0" x2={width} y1={y(0)} y2={y(0)} stroke="var(--color-line-strong)" vectorEffect="non-scaling-stroke" />
      <path d={`${d}L${width},${height}L0,${height}Z`} fill="url(#pv-fill)" />
      <path d={d} fill="none" stroke="var(--color-brand)" strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

function statusLabel(a: ActivityView) {
  if (a.status === 'confirmed') return a.side === 'sell' ? 'Sold' : 'Bought';
  return a.status === 'skipped' ? 'Skipped' : 'Failed';
}

export function ProductPreview({
  list,
  detail,
  activity,
}: {
  list: StrategySummary[];
  detail: StrategyDetail | null;
  activity: ActivityView[];
}) {
  const m = detail?.metrics;
  const skipped = activity.find((a) => a.status === 'skipped' && a.reason);
  const copied = activity.find((a) => a.status === 'confirmed');
  return (
    <div className="relative">
      {/* floating callouts, as in a product shot */}
      {detail && m && (
        <div className="bob absolute -left-16 bottom-12 z-10 hidden w-60 rounded-xl border border-line bg-surface p-3 shadow-[var(--shadow-float)] lg:block">
          <div className="flex items-center gap-2.5">
            <Avatar name={detail.creatorName} size={28} />
            <div className="min-w-0">
              <div className="truncate text-xs font-medium">{detail.creatorName}</div>
              <div className="mono text-[10px] text-faint">{shortAddress(detail.walletAddress)}</div>
            </div>
          </div>
          <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2.5 text-[11px] text-muted">
            <span>Swaps indexed</span>
            <span className="num font-medium text-fg">{m.tradeCount.toLocaleString()}</span>
          </div>
        </div>
      )}
      {skipped && (
        <div style={{ ['--d' as string]: '-3s' }} className="bob absolute -right-12 top-28 z-10 hidden w-64 rounded-xl border border-line bg-surface p-3 shadow-[var(--shadow-float)] lg:block">
          <div className="flex items-center gap-2 text-[11px] font-medium">
            <span className="size-1.5 rounded-full bg-warn" aria-hidden /> Copy skipped · {skipped.output.symbol}
          </div>
          <p className="mt-1.5 text-[11px] leading-snug text-muted">{reasonLabel(skipped.reason)}</p>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-float)]">
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <LensMark className="h-3.5 w-auto" />
          <span className="text-xs text-faint">Strategies</span>
          <span className="text-xs text-faint">/</span>
          <span className="truncate text-xs font-medium">{detail?.name ?? 'Marketplace'}</span>
          <span className="ml-auto inline-flex items-center gap-1.5 text-[11px] font-medium text-up"><span className="pulse-ring size-1.5 rounded-full bg-up" aria-hidden />Live</span>
        </div>

        {!detail || !m ? (
          <div className="px-6 py-16 text-center">
            <LensMark className="mx-auto h-8 w-auto opacity-80" />
            <div className="mt-5 font-medium">No verified strategies yet</div>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted">
              Creators appear here once they prove wallet ownership and LENS finishes indexing their on-chain history.
              Nothing is shown until the record is complete.
            </p>
            <Link href="/create" className="mt-5 inline-block text-sm font-medium text-brand underline-offset-4 hover:underline">
              List your strategy and earn 0.7% of follower profit →
            </Link>
          </div>
        ) : (
          <div className="grid md:grid-cols-[240px_1fr] xl:grid-cols-[240px_1fr_250px]">
            <aside className="hidden border-r border-line bg-surface-2 p-2 md:block">
              <div className="px-2 pb-2 pt-1 text-[10px] font-medium uppercase tracking-[0.14em] text-faint">Most consistent</div>
              {list.map((s, i) => (
                <div key={s.id} className={cx('flex items-center gap-2.5 rounded-lg px-2 py-2', i === 0 && 'bg-surface shadow-[var(--shadow-card)]')}>
                  <Avatar name={s.creatorName} size={26} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium">{s.name}</div>
                    <div className="truncate text-[10px] text-faint">{s.creatorName}</div>
                  </div>
                  <span className={cx('num text-[11px] font-medium', signClass(s.metrics?.totalReturn))}>{pct(s.metrics?.totalReturn, 0, true)}</span>
                </div>
              ))}
            </aside>

            <section className="min-w-0 p-5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-xl font-normal">{detail.name}</h3>
                <VerificationBadge v={detail.verification} />
              </div>
              <div className="mt-4 flex items-baseline gap-3">
                <span className={cx('num font-display text-3xl font-medium', signClass(m.totalReturn))}>{pct(m.totalReturn, 1, true)}</span>
                <span className="text-xs text-muted">time-weighted return</span>
              </div>
              <div className="mt-3">
                <Curve equity={detail.equity} />
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-4 text-xs sm:grid-cols-4">
                {[
                  ['Max drawdown', pct(-m.maxDrawdown, 1)],
                  ['Win rate', pct(m.winRate, 0)],
                  ['Trades', m.tradeCount.toLocaleString()],
                  ['Consistency', m.consistencyScore.toFixed(0)],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-faint">{k}</dt>
                    <dd className="num mt-1 text-sm font-medium">{v}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <aside className="hidden border-l border-line p-4 xl:block">
              <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-faint">Your copy settings</div>
              <dl className="mt-3 space-y-2.5 text-xs">
                {[
                  ['Allocation', '$1,000'],
                  ['Sizing', 'Proportional'],
                  ['Max token exposure', pct(DEFAULT_RISK_SETTINGS.maxTokenExposurePct, 0)],
                  ['Max slippage', pct(DEFAULT_RISK_SETTINGS.maxSlippageBps / 10_000, 1)],
                  ['Stop if creator drawdown', pct(DEFAULT_RISK_SETTINGS.maxDrawdownPct, 0)],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-3">
                    <dt className="text-muted">{k}</dt>
                    <dd className="num font-medium">{v}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-4 border-t border-line pt-3">
                <RiskBadge level={m.riskLevel} />
              </div>
              {copied && (
                <div className="mt-4 rounded-lg border border-line bg-surface-2 p-2.5 text-[11px]">
                  <div className="flex items-center gap-1.5 font-medium">
                    <span className="size-1.5 rounded-full bg-up" aria-hidden /> {statusLabel(copied)} {copied.output.symbol}
                  </div>
                  <div className="num mt-1 text-muted">
                    {qty(copied.input.amount)} {copied.input.symbol} → {qty(copied.output.amount)} {copied.output.symbol}
                  </div>
                </div>
              )}
              <div className="mt-4 flex h-8 items-center justify-center rounded-lg bg-brand text-xs font-medium text-white">Review &amp; copy</div>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
