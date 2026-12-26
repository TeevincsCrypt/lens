'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

/**
 * Minimal single-series charts in the LENS palette. Recessive axes, 2px line, 4px rounded bar
 * ends on the baseline, a crosshair (line) or per-bar (bars) readout on hover and keyboard focus,
 * and the same numbers in a table view underneath. Only recorded data is plotted.
 */

const H = 220;
const PAD = { top: 26, right: 16, bottom: 28, left: 48 };
const INK = 'var(--color-brand)';

function useWidth(initial = 720) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Round "nice" axis maximum and step. */
function niceScale(max: number, ticks = 4, integer = false) {
  if (max <= 0) return { max: integer ? ticks : 1, step: integer ? 1 : 0.25 };
  const raw = max / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  let step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  if (integer) step = Math.max(1, Math.ceil(step));
  return { max: Math.ceil(max / step) * step, step };
}

function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const left = Math.min(Math.max(x, 70), width - 70);
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs shadow-sm"
      style={{ left, top: Math.max(y - 8, 4) }}
    >
      {children}
    </div>
  );
}

function YAxis({ max, step, width, fmt }: { max: number; step: number; width: number; fmt: (v: number) => string }) {
  const lines = [];
  for (let v = 0; v <= max + 1e-9; v += step) {
    const y = PAD.top + (1 - v / max) * (H - PAD.top - PAD.bottom);
    lines.push(
      <g key={v}>
        <line x1={PAD.left} x2={width - PAD.right} y1={y} y2={y} stroke="var(--color-line)" strokeWidth={1} strokeDasharray={v === 0 ? undefined : '2 4'} />
        <text x={PAD.left - 8} y={y} dy="0.32em" textAnchor="end" className="fill-faint text-[11px] tabular-nums">{fmt(v)}</text>
      </g>,
    );
  }
  return <g aria-hidden="true">{lines}</g>;
}

function XLabels({ labels, xs, width }: { labels: string[]; xs: number[]; width: number }) {
  // At most ~6 labels, always including the last.
  const every = Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor(width / 120))));
  return (
    <g aria-hidden="true">
      {labels.map((l, i) =>
        (labels.length - 1 - i) % every === 0 ? (
          <text
            key={i}
            x={xs[i]}
            y={H - 8}
            textAnchor={i === labels.length - 1 && (xs[i] ?? 0) > width - PAD.right - 30 ? 'end' : i === 0 && (xs[i] ?? 0) < PAD.left + 30 ? 'start' : 'middle'}
            className="fill-faint text-[11px]"
          >
            {l}
          </text>
        ) : null,
      )}
    </g>
  );
}

function DataTable({ caption, head, rows }: { caption: string; head: [string, string]; rows: Array<[string, string]> }) {
  return (
    <details className="mt-3 text-xs">
      <summary className="cursor-pointer text-faint hover:text-fg">Show data</summary>
      <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-line">
        <table className="w-full">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 bg-surface-2 text-faint">
            <tr><th className="px-3 py-1.5 text-left font-normal">{head[0]}</th><th className="px-3 py-1.5 text-right font-normal">{head[1]}</th></tr>
          </thead>
          <tbody>
            {rows.map(([a, b], i) => (
              <tr key={i} className="border-t border-line/60"><td className="px-3 py-1.5">{a}</td><td className="num px-3 py-1.5 text-right">{b}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** A count over time (e.g. followers at the end of each day), drawn as a step line. */
export function StepLineChart({
  points,
  label,
  valueLabel,
  fmtX,
  fmtXLong,
  headY = 'Followers',
}: {
  points: Array<{ x: string; v: number }>;
  label: string;
  valueLabel: (v: number) => string;
  fmtX: (x: string) => string;
  fmtXLong: (x: string) => string;
  /** Column name for the values in the data table. */
  headY?: string;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const n = points.length;
  const { max, step } = niceScale(Math.max(0, ...points.map((p) => p.v)), 4, true);
  const plotW = width - PAD.left - PAD.right;
  const xAt = (i: number) => PAD.left + (n <= 1 ? plotW : (i / (n - 1)) * plotW);
  const yAt = (v: number) => PAD.top + (1 - v / max) * (H - PAD.top - PAD.bottom);
  const xs = points.map((_, i) => xAt(i));

  let d = '';
  points.forEach((p, i) => {
    d += i === 0 ? `M${xAt(i)},${yAt(p.v)}` : `H${xAt(i)}V${yAt(p.v)}`;
  });
  const area = n ? `${d}H${xAt(n - 1)}V${yAt(0)}H${xAt(0)}Z` : '';
  const last = points[n - 1];

  const pick = (clientX: number, rect: DOMRect) => {
    const rel = clientX - rect.left - PAD.left;
    setHover(Math.min(n - 1, Math.max(0, Math.round((rel / plotW) * (n - 1)))));
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      setHover((h) => Math.min(n - 1, Math.max(0, (h ?? n - 1) + (e.key === 'ArrowLeft' ? -1 : 1))));
    }
  };
  const h = hover === null ? null : points[hover];

  return (
    <div>
      <div ref={ref} className="relative">
        <svg
          width={width}
          height={H}
          role="img"
          aria-label={`${label}. ${last ? `${valueLabel(last.v)} on ${fmtXLong(last.x)}.` : ''} Use arrow keys to read values.`}
          tabIndex={0}
          className="block outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
          onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setHover(null)}
          onFocus={() => setHover((x) => x ?? n - 1)}
          onBlur={() => setHover(null)}
          onKeyDown={onKey}
        >
          <YAxis max={max} step={step} width={width} fmt={(v) => String(v)} />
          <path d={area} fill={INK} fillOpacity={0.07} />
          <path d={d} fill="none" stroke={INK} strokeWidth={2} strokeLinejoin="round" />
          {last && (
            <>
              <circle cx={xAt(n - 1)} cy={yAt(last.v)} r={4} fill={INK} stroke="var(--color-surface)" strokeWidth={2} />
              <text x={xAt(n - 1) - 8} y={yAt(last.v) - 10} textAnchor="end" className="fill-fg text-[12px] font-medium tabular-nums">{last.v}</text>
            </>
          )}
          {h && hover !== null && (
            <g aria-hidden="true">
              <line x1={xAt(hover)} x2={xAt(hover)} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--color-line-strong)" strokeWidth={1} />
              <circle cx={xAt(hover)} cy={yAt(h.v)} r={4} fill={INK} stroke="var(--color-surface)" strokeWidth={2} />
            </g>
          )}
          <XLabels labels={points.map((p) => fmtX(p.x))} xs={xs} width={width} />
        </svg>
        {h && hover !== null && (
          <Tooltip x={xAt(hover)} y={yAt(h.v)} width={width}>
            <div className="font-semibold tabular-nums text-fg">{valueLabel(h.v)}</div>
            <div className="text-faint">{fmtXLong(h.x)}</div>
          </Tooltip>
        )}
      </div>
      <DataTable caption={label} head={['Day (UTC)', headY]} rows={[...points].reverse().map((p) => [fmtXLong(p.x), String(p.v)])} />
    </div>
  );
}

/** An amount per period, as bars. Zero periods draw nothing; every bar is hoverable and focusable. */
export function BarChart({
  bars,
  label,
  fmtValue,
  fmtX,
  fmtXLong,
  detail,
  headX,
  headY = 'Received',
  integer = false,
  fmtAxis,
}: {
  /** Shorter labels for the y-axis (defaults to fmtValue). */
  fmtAxis?: (v: number) => string;
  /** Column name for the values in the data table. */
  headY?: string;
  /** Values are counts: whole-number axis ticks. */
  integer?: boolean;
  bars: Array<{ x: string; v: number; n: number }>;
  label: string;
  fmtValue: (v: number) => string;
  fmtX: (x: string) => string;
  fmtXLong: (x: string) => string;
  detail: (b: { v: number; n: number }) => string;
  headX: string;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const n = bars.length;
  const { max, step } = niceScale(Math.max(0, ...bars.map((b) => b.v)), 4, integer);
  const plotW = width - PAD.left - PAD.right;
  const slot = plotW / Math.max(1, n);
  const bw = Math.max(2, Math.min(40, slot - 2)); // 2px surface gap between bars
  const xAt = (i: number) => PAD.left + slot * i + slot / 2;
  const yAt = (v: number) => PAD.top + (1 - v / max) * (H - PAD.top - PAD.bottom);
  const base = yAt(0);
  const r = Math.min(4, bw / 2);
  const barPath = (x: number, top: number) => {
    const hgt = base - top;
    if (hgt <= 0) return '';
    const rr = Math.min(r, hgt);
    const l = x - bw / 2;
    return `M${l},${base}V${top + rr}Q${l},${top} ${l + rr},${top}H${l + bw - rr}Q${l + bw},${top} ${l + bw},${top + rr}V${base}Z`;
  };
  const hb = hover === null ? null : bars[hover];
  const peak = bars.reduce((best, b, i) => (b.v > (bars[best]?.v ?? 0) ? i : best), 0);

  return (
    <div>
      <div ref={ref} className="relative">
        <svg width={width} height={H} role="group" aria-label={label} className="block">
          <YAxis max={max} step={step} width={width} fmt={fmtAxis ?? fmtValue} />
          {bars.map((b, i) => (
            <g
              key={b.x}
              tabIndex={b.v > 0 ? 0 : -1}
              role="img"
              aria-label={`${fmtXLong(b.x)}: ${fmtValue(b.v)}, ${detail(b)}`}
              className="outline-none"
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
            >
              {/* Hit target: the whole slot, taller than the bar. */}
              <rect x={xAt(i) - slot / 2} y={PAD.top} width={slot} height={base - PAD.top} fill="transparent" />
              <path d={barPath(xAt(i), yAt(b.v))} fill={INK} fillOpacity={hover === null || hover === i ? 1 : 0.55} />
            </g>
          ))}
          {bars[peak] && bars[peak]!.v > 0 && hover === null && (
            <text x={xAt(peak)} y={yAt(bars[peak]!.v) - 6} textAnchor="middle" className="fill-fg text-[11px] font-medium tabular-nums" aria-hidden="true">
              {fmtValue(bars[peak]!.v)}
            </text>
          )}
          <XLabels labels={bars.map((b) => fmtX(b.x))} xs={bars.map((_, i) => xAt(i))} width={width} />
        </svg>
        {hb && hover !== null && (
          <Tooltip x={xAt(hover)} y={yAt(hb.v)} width={width}>
            <div className="font-semibold tabular-nums text-fg">{fmtValue(hb.v)}</div>
            <div className="text-faint">{fmtXLong(hb.x)} · {detail(hb)}</div>
          </Tooltip>
        )}
      </div>
      <DataTable caption={label} head={[headX, headY]} rows={[...bars].reverse().map((b) => [fmtXLong(b.x), `${fmtValue(b.v)} (${detail(b)})`])} />
    </div>
  );
}
