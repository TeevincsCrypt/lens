'use client';

import { useEffect, useState } from 'react';
import { qty, usd } from '@/lib/format';
import { fieldBox } from './forms';
import { cx } from './ui';

export interface PickedToken {
  mint: string;
  symbol: string | null;
  name: string | null;
  liquidityUsd: number | null;
  verified: boolean;
  riskFlags: string[];
}

/** Well-known mints offered as quick picks; every pick is re-resolved through Jupiter's token search before use. */
const QUICK = ['SOL', 'JUP', 'BONK', 'JTO', 'PYTH', 'WIF', 'RAY'];

export function TokenPicker({ value, onChange, holdings }: { value: PickedToken | null; onChange: (t: PickedToken | null) => void; holdings?: Array<{ mint: string; symbol: string; quantity: number }> }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<PickedToken[]>([]);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setResults([]);
      return;
    }
    const t = setTimeout(async () => {
      setState('loading');
      const res = await fetch(`/api/tokens/search?q=${encodeURIComponent(term)}`).catch(() => null);
      if (!res?.ok) {
        setState('error');
        return;
      }
      const body = (await res.json()) as { tokens: PickedToken[] };
      setResults(body.tokens);
      setState('idle');
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  async function pickSymbol(sym: string) {
    if (sym === 'SOL') {
      onChange({ mint: 'SOL', symbol: 'SOL', name: 'Solana', liquidityUsd: null, verified: true, riskFlags: [] });
      return;
    }
    setQ(sym);
  }

  if (value) {
    return (
      <div className={cx(fieldBox, 'justify-between')}>
        <span className="truncate text-sm">
          <span className="font-medium">{value.symbol ?? 'Unknown'}</span> <span className="text-faint">{value.name}</span>
          <span className="ml-2 font-mono text-[11px] text-faint">{value.mint === 'SOL' ? 'native' : `${value.mint.slice(0, 4)}…${value.mint.slice(-4)}`}</span>
        </span>
        <button type="button" className="text-xs text-muted hover:text-fg" onClick={() => onChange(null)}>Change</button>
      </div>
    );
  }
  return (
    <div>
      <span className={fieldBox}>
        <input className="w-full bg-transparent text-sm outline-none placeholder:text-faint" placeholder="Search by symbol, name or mint address" value={q} onChange={(e) => setQ(e.target.value)} />
      </span>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {(holdings?.length ? holdings.slice(0, 6).map((h) => h.symbol) : QUICK).map((s) => (
          <button key={s} type="button" onClick={() => void pickSymbol(s)} className="rounded-md border border-line px-2 py-1 text-xs text-muted hover:text-fg">{s}</button>
        ))}
      </div>
      {state === 'error' && <p className="mt-2 text-xs text-down">Token search is unavailable right now.</p>}
      {results.length > 0 && (
        <ul className="mt-2 max-h-64 overflow-auto rounded-lg border border-line">
          {results.map((t) => {
            const held = holdings?.find((h) => h.mint === t.mint);
            return (
              <li key={t.mint}>
                <button type="button" onClick={() => onChange(t)} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-surface-3">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{t.symbol}</span> <span className="text-faint">{t.name}</span>
                    {t.verified && <span className="ml-1.5 text-[11px] text-up">verified</span>}
                    {t.riskFlags.includes('freeze_authority') && <span className="ml-1.5 text-[11px] text-down">freezable</span>}
                    <span className="block font-mono text-[11px] text-faint">{t.mint}</span>
                  </span>
                  <span className="text-right text-xs text-muted">
                    {t.liquidityUsd !== null ? `${usd(t.liquidityUsd, { compact: true })} liquidity` : 'liquidity unknown'}
                    {held && <span className="block">you hold {qty(held.quantity)}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
