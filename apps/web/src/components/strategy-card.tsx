import Link from 'next/link';
import type { StrategySummary } from '@/server/data/types';
import { age, pct, shortAddress, signClass } from '@/lib/format';
import { Sparkline } from './charts/sparkline';
import { Avatar, DemoTag, RiskBadge, VerificationBadge } from './ui';

const STYLE_LABEL: Record<string, string> = {
  scalper: 'Scalper', swing: 'Swing', position: 'Position', momentum: 'Momentum', rotation: 'Rotation', algorithmic: 'Algorithmic', other: 'Mixed',
};
export const styleLabel = (s: string) => STYLE_LABEL[s] ?? s;

export function StrategyCard({ s }: { s: StrategySummary }) {
  const m = s.metrics;
  return (
    <Link
      href={`/strategies/${s.slug}`}
      className="group flex flex-col rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-card)] transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-[var(--shadow-float)]"
    >
      <div className="flex items-start gap-3">
        <Avatar name={s.creatorName} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-[15px] font-medium">{s.name}</h3>
            {s.isDemo && <DemoTag />}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
            <span className="truncate">{s.creatorName}</span>
            <span className="text-faint">·</span>
            <span className="num text-faint">{shortAddress(s.walletAddress)}</span>
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <VerificationBadge v={s.verification} />
        <span className="rounded-full border border-line bg-surface px-2 py-[3px] text-[11px] leading-none text-muted">{styleLabel(s.style)}</span>
      </div>

      {m ? (
        <>
          <div className="mt-4 flex items-end justify-between gap-3">
            <div>
              <div className="text-xs text-muted">Total return</div>
              <div className={`num mt-0.5 font-display text-[28px] font-medium leading-none ${signClass(m.totalReturn)}`}>{pct(m.totalReturn, 1, true)}</div>
            </div>
            <Sparkline points={m.sparkline} label={`Equity curve for ${s.name}`} />
          </div>
          <dl className="mt-4 grid grid-cols-3 gap-y-3 border-t border-line pt-3 text-xs">
            <div>
              <dt className="text-faint">Win rate</dt>
              <dd className="num mt-0.5 text-fg">{pct(m.winRate, 0)}</dd>
            </div>
            <div>
              <dt className="text-faint">Max drawdown</dt>
              <dd className="num mt-0.5 text-fg">{pct(-m.maxDrawdown, 1)}</dd>
            </div>
            <div>
              <dt className="text-faint">Trades</dt>
              <dd className="num mt-0.5 text-fg">{m.tradeCount.toLocaleString()}</dd>
            </div>
            <div>
              <dt className="text-faint">Age</dt>
              <dd className="num mt-0.5 text-fg">{age(m.firstTradeAt, m.asOf)}</dd>
            </div>
            <div>
              <dt className="text-faint">Followers</dt>
              <dd className="num mt-0.5 text-fg">{s.followerCount.toLocaleString()}</dd>
            </div>
            <div>
              <dt className="text-faint">Consistency</dt>
              <dd className="num mt-0.5 text-fg">{m.consistencyScore.toFixed(0)}</dd>
            </div>
          </dl>
          <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
            <RiskBadge level={m.riskLevel} />
            <span className="text-xs text-faint transition-colors group-hover:text-muted">View strategy →</span>
          </div>
        </>
      ) : (
        <div className="mt-4 flex flex-1 flex-col justify-center rounded-lg border border-dashed border-line p-4 text-center text-xs text-muted">
          History is being indexed. Performance appears once the full on-chain record is processed.
        </div>
      )}
    </Link>
  );
}
