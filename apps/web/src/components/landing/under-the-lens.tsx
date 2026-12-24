'use client';

import { useEffect, useRef } from 'react';
import type { TradeView } from '@/server/data/types';
import { qty, relativeTime, shortAddress, usd } from '@/lib/format';
import { cx } from '../ui';

/**
 * A list of swaps rendered twice: a hazy layer, and a sharp layer clipped to a
 * circular lens that follows the pointer (and drifts on its own on touch screens
 * or before the visitor moves). It's the brand promise made literal: put any trade
 * under the lens and its full, verifiable record is there.
 */
export function UnderTheLens({ trades, now }: { trades: TradeView[]; now: number }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let user = false;
    let target = { x: 0.3, y: 0.35 };
    let pos = { ...target };
    let t0 = performance.now();

    const set = () => {
      el.style.setProperty('--lx', `${(pos.x * 100).toFixed(2)}%`);
      el.style.setProperty('--ly', `${(pos.y * 100).toFixed(2)}%`);
    };
    const loop = (t: number) => {
      if (!user) {
        // a slow Lissajous drift across the list
        const s = (t - t0) / 1000;
        target = { x: 0.5 + 0.36 * Math.sin(s * 0.45), y: 0.5 + 0.32 * Math.sin(s * 0.7 + 1) };
      }
      pos = { x: pos.x + (target.x - pos.x) * 0.12, y: pos.y + (target.y - pos.y) * 0.12 };
      set();
      raf = requestAnimationFrame(loop);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const r = el.getBoundingClientRect();
      user = true;
      target = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
    };
    const leave = () => {
      user = false;
      t0 = performance.now() - 2000;
    };
    set();
    if (!reduced) raf = requestAnimationFrame(loop);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', leave);
    };
  }, []);

  if (trades.length === 0) return null;
  const rows = trades.slice(0, 7);

  return (
    <div ref={box} className="lens-box relative cursor-none select-none overflow-hidden rounded-3xl border border-line bg-surface shadow-[var(--shadow-float)]">
      <Table rows={rows} now={now} className="opacity-70 blur-[3.5px] saturate-0" />
      <div className="lens-clip absolute inset-0 bg-surface" aria-hidden>
        <Table rows={rows} now={now} sharp />
      </div>
      {/* the lens rim */}
      <div className="lens-rim pointer-events-none absolute" aria-hidden />
    </div>
  );
}

function Table({ rows, now, sharp, className }: { rows: TradeView[]; now: number; sharp?: boolean; className?: string }) {
  return (
    <table className={cx('w-full text-left text-[13px]', className)}>
      <thead>
        <tr className="border-b border-line text-[11px] text-faint">
          <th className="px-5 py-3 font-normal">Side</th>
          <th className="px-5 py-3 font-normal">Swap</th>
          <th className="hidden px-5 py-3 font-normal sm:table-cell">Value at trade time</th>
          <th className="hidden px-5 py-3 font-normal md:table-cell">Venue</th>
          <th className="px-5 py-3 text-right font-normal">Signature</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => (
          <tr key={t.id} className="border-b border-line last:border-0">
            <td className="px-5 py-3.5">
              <span className={cx('rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase', t.side === 'sell' ? 'bg-down/10 text-down' : 'bg-up/10 text-up')}>{t.side}</span>
            </td>
            <td className="num px-5 py-3.5">
              {qty(t.input.amount)} {t.input.symbol} <span className="text-faint">→</span> {qty(t.output.amount)} {t.output.symbol}
            </td>
            <td className="num hidden px-5 py-3.5 sm:table-cell">{t.usdValue != null ? usd(t.usdValue) : '—'}</td>
            <td className="hidden px-5 py-3.5 text-muted md:table-cell">{t.venue ?? '—'}</td>
            <td className="px-5 py-3.5 text-right">
              <span className={cx('mono text-[11px]', sharp ? 'text-brand' : 'text-muted')}>{t.signature ? shortAddress(t.signature) : 'demo'}</span>
              <span className="block text-[10px] text-faint">{relativeTime(t.ts, now)}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
