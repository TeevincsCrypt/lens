'use client';

import { useMemo, useState } from 'react';
import type { RiskLevel, StrategySummary, TradingStyle, Verification } from '@/server/data/types';
import { StrategyCard, styleLabel } from './strategy-card';
import { cx } from './ui';

type Tab = 'consistent' | 'trending' | 'new' | 'return';
const TABS: Array<{ id: Tab; label: string; help: string }> = [
  { id: 'consistent', label: 'Most consistent', help: 'Ranked by LENS consistency score: positive weeks, drawdown-adjusted return, track-record length and sample size.' },
  { id: 'trending', label: 'Trending', help: 'Most new followers in the last 7 days.' },
  { id: 'new', label: 'New', help: 'Most recently listed strategies, including those still indexing.' },
  { id: 'return', label: 'Top return', help: 'Highest total time-weighted return. Shown with drawdown — return alone is not a quality signal.' },
];

const STYLES: TradingStyle[] = ['swing', 'position', 'momentum', 'rotation', 'scalper', 'algorithmic', 'other'];

export function Marketplace({ strategies }: { strategies: StrategySummary[] }) {
  const [tab, setTab] = useState<Tab>('consistent');
  const [q, setQ] = useState('');
  const [style, setStyle] = useState<TradingStyle | 'all'>('all');
  const [risk, setRisk] = useState<RiskLevel | 'all'>('all');
  const [verif, setVerif] = useState<Verification | 'all'>('all');
  const [minTrades, setMinTrades] = useState(0);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = strategies.filter((s) => {
      if (needle && ![s.name, s.creatorName, s.walletAddress, s.slug].some((f) => f.toLowerCase().includes(needle))) return false;
      if (style !== 'all' && s.style !== style) return false;
      if (verif !== 'all' && s.verification !== verif) return false;
      if (risk !== 'all' && s.metrics?.riskLevel !== risk) return false;
      if (minTrades > 0 && (s.metrics?.tradeCount ?? 0) < minTrades) return false;
      // Tabs other than "New" rank by performance, which indexing strategies don't have yet.
      if (tab !== 'new' && !s.metrics) return false;
      return true;
    });
    const key: Record<Tab, (s: StrategySummary) => number> = {
      consistent: (s) => s.metrics?.consistencyScore ?? -1,
      trending: (s) => s.newFollowers7d,
      new: (s) => s.createdAt,
      return: (s) => s.metrics?.totalReturn ?? -Infinity,
    };
    return filtered.sort((a, b) => key[tab](b) - key[tab](a));
  }, [strategies, tab, q, style, risk, verif, minTrades]);

  const select = 'h-9 rounded-lg border border-line bg-surface px-2.5 text-sm text-fg hover:border-line-strong';

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1 border-b border-line" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            title={t.help}
            onClick={() => setTab(t.id)}
            className={cx(
              '-mb-px border-b-2 px-3 py-2.5 text-sm',
              tab === t.id ? 'border-fg text-fg' : 'border-transparent text-muted hover:text-fg',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs text-faint">{TABS.find((t) => t.id === tab)!.help}</p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1 sm:max-w-xs">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search trader, strategy or wallet"
            aria-label="Search strategies"
            className="h-9 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-sm placeholder:text-faint hover:border-line-strong"
          />
          <svg viewBox="0 0 20 20" className="pointer-events-none absolute left-3 top-2.5 size-4 text-faint" aria-hidden>
            <circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path d="m13.5 13.5 3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </div>
        <select aria-label="Trading style" value={style} onChange={(e) => setStyle(e.target.value as TradingStyle | 'all')} className={select}>
          <option value="all">All styles</option>
          {STYLES.map((s) => (
            <option key={s} value={s}>{styleLabel(s)}</option>
          ))}
        </select>
        <select aria-label="Risk level" value={risk} onChange={(e) => setRisk(e.target.value as RiskLevel | 'all')} className={select}>
          <option value="all">Any risk</option>
          <option value="low">Low risk</option>
          <option value="medium">Medium risk</option>
          <option value="high">High risk</option>
        </select>
        <select aria-label="Verification" value={verif} onChange={(e) => setVerif(e.target.value as Verification | 'all')} className={select}>
          <option value="all">Any verification</option>
          <option value="verified">Verified on-chain</option>
          <option value="partial">Partial data</option>
          <option value="indexing">Indexing</option>
        </select>
        <select aria-label="Minimum trades" value={minTrades} onChange={(e) => setMinTrades(Number(e.target.value))} className={select}>
          <option value={0}>Any sample size</option>
          <option value={50}>50+ trades</option>
          <option value={200}>200+ trades</option>
          <option value={500}>500+ trades</option>
        </select>
        <span className="ml-auto text-xs text-faint">{list.length} strategies</span>
      </div>

      {list.length === 0 ? (
        <div className="mt-10 rounded-xl border border-dashed border-line p-10 text-center text-sm text-muted">
          {strategies.length === 0
            ? 'No strategies are listed yet. Creators appear here after proving wallet ownership.'
            : 'No strategies match these filters.'}
        </div>
      ) : (
        <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((s) => (
            <StrategyCard key={s.id} s={s} />
          ))}
        </div>
      )}
    </div>
  );
}
