/** Static SVG sparkline (server-renderable). Single series: no legend; color is not the only cue (the card shows the % beside it). */
export function Sparkline({ points, width = 120, height = 36, label }: { points: number[]; width?: number; height?: number; label: string }) {
  if (points.length < 2) {
    return <div style={{ width, height }} className="flex items-center text-[11px] text-faint">No history</div>;
  }
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const pad = 2;
  const xy = points.map((p, i) => [
    (i / (points.length - 1)) * width,
    pad + (1 - (p - min) / span) * (height - pad * 2),
  ] as const);
  const d = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  const up = points[points.length - 1]! >= points[0]!;
  const stroke = up ? 'var(--color-up)' : 'var(--color-down)';
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="overflow-visible">
      <path d={`${d}L${width},${height}L0,${height}Z`} fill={stroke} opacity={0.08} />
      <path d={d} fill="none" stroke={stroke} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
