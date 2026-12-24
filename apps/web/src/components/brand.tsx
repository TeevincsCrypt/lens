import { cx } from './ui';

/**
 * The LENS mark: three overlapping lenses, the last one carrying the L.
 * Outline-only with transparent interiors: the overlaps are cut geometrically
 * (the left ring stops behind the centre disc; the centre disc is cut where the
 * right lens sits in front), so the mark needs no background fill on any surface.
 * Outlines use the current text colour, the centre lens the brand violet.
 */
export const MARK_PATHS = {
  left: 'M165.63 27.59A100 100 0 1 0 165.63 196.41',
  centre: 'M254.5 17.24A106 106 0 1 0 254.5 206.76A106 106 0 0 1 254.5 17.24Z',
  L: 'M272 68h22v66h46v22h-68z',
} as const;

export function LensMark({ className, title, centre = 'var(--color-brand)' }: { className?: string; title?: string; centre?: string }) {
  return (
    <svg viewBox="0 0 414 224" className={className} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <path d={MARK_PATHS.left} fill="none" stroke="currentColor" strokeWidth="12" />
      <path d={MARK_PATHS.centre} fill={centre} />
      <circle cx="302" cy="112" r="100" fill="none" stroke="currentColor" strokeWidth="12" />
      <path d={MARK_PATHS.L} fill="currentColor" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx('flex items-center gap-2.5', className)}>
      <LensMark className="h-[18px] w-auto" />
      <span className="font-display text-[16px] font-semibold !tracking-[0.14em]">LENS</span>
    </span>
  );
}
