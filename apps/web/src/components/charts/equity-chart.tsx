'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { cx } from '../ui';

type Range = '30D' | '90D' | '1Y' | 'ALL';
const RANGE_DAYS: Record<Range, number> = { '30D': 30, '90D': 90, '1Y': 365, ALL: Infinity };

interface Point {
  ts: number;
  index: number;
}

const fmtPct = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n * 100).toFixed(1)}%`;
const fmtDate = (ts: number, withYear = false) =>
  new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });

/**
 * Time-weighted equity curve, rebased to 0% at the start of the selected range.
 * Single series → no legend. Hover/keyboard crosshair with tooltip; table view toggle.
 */
export function EquityChart({ points, height = 260, label = 'Time-weighted return' }: { points: Point[]; height?: number; label?: string }) {
  const [range, setRange] = useState<Range>('ALL');
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const [hover, setHover] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const series = useMemo(() => {
    if (points.length === 0) return [];
    const last = points[points.length - 1]!.ts;
    const from = last - RANGE_DAYS[range] * 86_400_000;
    const sliced = points.filter((p) => p.ts >= from);
    if (range === 'ALL') {
      // The index starts at 1.0 before the first day's close; anchor the curve there so the
      // chart's end value equals the reported total return.
      const first = sliced[0]!;
      return [{ ts: first.ts - 86_400_000, r: 0 }, ...sliced.map((p) => ({ ts: p.ts, r: p.index - 1 }))];
    }
    const base = sliced[0]?.index ?? 1;
    return sliced.map((p) => ({ ts: p.ts, r: p.index / base - 1 }));
  }, [points, range]);

  const available = (r: Range) => r === 'ALL' || (points.length > 0 && points[points.length - 1]!.ts - points[0]!.ts > RANGE_DAYS[r] * 0.6 * 86_400_000);

  if (points.length < 2) {
    return <div className="flex h-40 items-center justify-center text-sm text-faint">Not enough history to chart yet.</div>;
  }

  const padL = 52;
  const padR = 12;
  const padT = 12;
  const padB = 26;
  const w = Math.max(width - padL - padR, 10);
  const h = height - padT - padB;
  const rs = series.map((s) => s.r);
  let min = Math.min(0, ...rs);
  let max = Math.max(0, ...rs);
  const span = max - min || 0.01;
  min -= span * 0.08;
  max += span * 0.08;
  const x = (i: number) => padL + (series.length > 1 ? (i / (series.length - 1)) * w : 0);
  const y = (r: number) => padT + (1 - (r - min) / (max - min)) * h;
  const path = series.map((s, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(s.r).toFixed(1)}`).join('');
  const ticks = niceTicks(min, max, 4);
  const xTicks = [0, Math.floor((series.length - 1) / 2), series.length - 1];
  const end = series[series.length - 1]?.r ?? 0;
  const active = hover !== null ? series[hover] : null;

  const onMove = (clientX: number) => {
    const el = wrap.current;
    if (!el || series.length === 0) return;
    const rect = el.getBoundingClientRect();
    const rel = (clientX - rect.left - padL) / w;
    setHover(Math.min(series.length - 1, Math.max(0, Math.round(rel * (series.length - 1)))));
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <span className={cx('num text-2xl font-medium', end > 0 ? 'text-up' : end < 0 ? 'text-down' : '')}>{fmtPct(end)}</span>
          <span className="text-xs text-muted">
            {label} · {range === 'ALL' ? 'since first trade' : `last ${range}`}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-line p-0.5" role="group" aria-label="Time range">
            {(Object.keys(RANGE_DAYS) as Range[]).map((r) => (
              <button
                key={r}
                disabled={!available(r)}
                onClick={() => setRange(r)}
                aria-pressed={range === r}
                className={cx(
                  'rounded-md px-2.5 py-1 text-xs disabled:opacity-30',
                  range === r ? 'bg-surface-3 text-fg' : 'text-muted hover:text-fg',
                )}
              >
                {r}
              </button>
            ))}
          </div>
          <button onClick={() => setView(view === 'chart' ? 'table' : 'chart')} className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-muted hover:text-fg">
            {view === 'chart' ? 'Table' : 'Chart'}
          </button>
        </div>
      </div>

      {view === 'table' ? (
        <div className="max-h-[260px] overflow-auto rounded-lg border border-line">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface-2 text-xs text-muted">
              <tr>
                <th className="px-3 py-2 text-left font-normal">Date (UTC)</th>
                <th className="px-3 py-2 text-right font-normal">Return since range start</th>
              </tr>
            </thead>
            <tbody>
              {series
                .filter((_, i) => i % 7 === 0 || i === series.length - 1)
                .reverse()
                .map((s) => (
                  <tr key={s.ts} className="border-t border-line">
                    <td className="px-3 py-1.5 text-muted">{fmtDate(s.ts, true)}</td>
                    <td className="num px-3 py-1.5 text-right">{fmtPct(s.r)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          ref={wrap}
          className="relative touch-none select-none outline-none"
          style={{ height }}
          tabIndex={0}
          role="img"
          aria-label={`${label}: ${fmtPct(end)} over ${range === 'ALL' ? 'full history' : range}. Use arrow keys to inspect values.`}
          onPointerMove={(e) => onMove(e.clientX)}
          onPointerLeave={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault();
              const d = e.key === 'ArrowLeft' ? -1 : 1;
              setHover((h) => Math.min(series.length - 1, Math.max(0, (h ?? series.length - 1) + d)));
            }
          }}
          onBlur={() => setHover(null)}
        >
          {width > 0 && (
            <svg width={width} height={height} className="block">
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={padL} x2={padL + w} y1={y(t)} y2={y(t)} stroke="var(--color-line)" strokeWidth={1} strokeDasharray={t === 0 ? undefined : '2 4'} />
                  <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" className="num" fontSize={11} fill="var(--color-faint)">
                    {fmtPct(t)}
                  </text>
                </g>
              ))}
              {xTicks.map((i, k) =>
                series[i] ? (
                  <text key={k} x={x(i)} y={height - 6} textAnchor={k === 0 ? 'start' : k === 2 ? 'end' : 'middle'} fontSize={11} fill="var(--color-faint)">
                    {fmtDate(series[i].ts)}
                  </text>
                ) : null,
              )}
              <path d={`${path}L${x(series.length - 1)},${y(min)}L${x(0)},${y(min)}Z`} fill="var(--color-accent)" opacity={0.07} />
              <path d={path} fill="none" stroke="var(--color-accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {active && hover !== null && (
                <g>
                  <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + h} stroke="var(--color-muted)" strokeWidth={1} />
                  <circle cx={x(hover)} cy={y(active.r)} r={4} fill="var(--color-accent)" stroke="var(--color-surface)" strokeWidth={2} />
                </g>
              )}
            </svg>
          )}
          {active && hover !== null && (
            <div
              className="pointer-events-none absolute top-2 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-xs shadow-lg shadow-black/40"
              style={{ left: Math.min(Math.max(x(hover) + 10, 0), width - 130) }}
            >
              <div className={cx('num text-sm font-medium', active.r > 0 ? 'text-up' : active.r < 0 ? 'text-down' : 'text-fg')}>{fmtPct(active.r)}</div>
              <div className="text-muted">{fmtDate(active.ts, true)}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function niceTicks(min: number, max: number, count: number): number[] {
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let t = Math.ceil(min / step) * step; t <= max + 1e-12; t += step) out.push(Math.abs(t) < 1e-12 ? 0 : t);
  return out;
}
