import { cx } from './ui';

/**
 * The LENS mark: three overlapping lenses, the last one carrying the L.
 * Drawn with the current text colour on the current background token, so it
 * inverts correctly on Paper and Ink surfaces.
 */
export function LensMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 414 224" className={className} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <circle cx="112" cy="112" r="100" fill="var(--color-bg)" stroke="currentColor" strokeWidth="12" />
      <circle cx="207" cy="112" r="106" fill="var(--color-brand)" />
      <circle cx="302" cy="112" r="100" fill="var(--color-bg)" stroke="currentColor" strokeWidth="12" />
      <path d="M272 68h22v66h46v22h-68z" fill="currentColor" />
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
