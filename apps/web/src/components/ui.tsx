import type { ReactNode } from 'react';
import type { RiskLevel, Verification } from '@/server/data/types';

export function cx(...xs: Array<string | false | null | undefined>): string {
  return xs.filter(Boolean).join(' ');
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('rounded-2xl border border-line bg-surface shadow-[var(--shadow-card)]', className)}>{children}</div>;
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-4">
      <h2 className="text-[15px] font-medium text-fg">{children}</h2>
      {aside && <div className="text-xs text-faint">{aside}</div>}
    </div>
  );
}

export function Pill({ children, tone = 'neutral', title }: { children: ReactNode; tone?: 'neutral' | 'up' | 'down' | 'warn' | 'accent'; title?: string }) {
  const tones = {
    neutral: 'border-line text-muted',
    up: 'border-up/30 text-up',
    down: 'border-down/30 text-down',
    warn: 'border-warn/30 text-warn',
    accent: 'border-accent/30 text-accent',
  } as const;
  return (
    <span title={title} className={cx('inline-flex items-center gap-1 rounded-full border bg-surface px-2 py-[3px] text-[11px] font-medium leading-none', tones[tone])}>
      {children}
    </span>
  );
}

export function DemoTag() {
  return (
    <Pill tone="warn" title="Synthetic demo data — not a real trader">
      DEMO
    </Pill>
  );
}

const VERIFICATION: Record<Verification, { label: string; tone: 'up' | 'warn' | 'neutral'; help: string }> = {
  verified: {
    label: 'Verified on-chain',
    tone: 'up',
    help: 'Wallet ownership proven by signature; full history indexed and priced.',
  },
  partial: {
    label: 'Partial data',
    tone: 'warn',
    help: 'Ownership proven, but some activity could not be priced or classified. Metrics exclude it.',
  },
  indexing: { label: 'Indexing', tone: 'neutral', help: 'Ownership proven; history is still being indexed. Metrics hidden.' },
};

export function VerificationBadge({ v }: { v: Verification }) {
  const c = VERIFICATION[v];
  return (
    <Pill tone={c.tone} title={c.help}>
      {v === 'verified' ? <CheckIcon /> : v === 'partial' ? <span aria-hidden>!</span> : <span aria-hidden>…</span>}
      {c.label}
    </Pill>
  );
}

export function verificationHelp(v: Verification) {
  return VERIFICATION[v].help;
}

export function RiskBadge({ level }: { level: RiskLevel }) {
  const bars = level === 'low' ? 1 : level === 'medium' ? 2 : 3;
  const color = level === 'low' ? 'bg-up' : level === 'medium' ? 'bg-warn' : 'bg-down';
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted" title={`${level} risk`}>
      <span className="flex items-end gap-[2px]" aria-hidden>
        {[1, 2, 3].map((i) => (
          <span key={i} className={cx('w-[3px] rounded-[1px]', i <= bars ? color : 'bg-line-strong')} style={{ height: 4 + i * 3 }} />
        ))}
      </span>
      <span className="capitalize">{level} risk</span>
    </span>
  );
}

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = h % 360;
  const initials = name.replace(/[^a-zA-Z0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '?';
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full font-medium ring-1 ring-inset ring-black/5"
      style={{
        width: size,
        height: size,
        background: `oklch(0.9 0.035 ${hue})`,
        color: `oklch(0.34 0.07 ${hue})`,
        fontSize: size * 0.36,
      }}
    >
      {initials}
    </span>
  );
}

export function Stat({ label, value, sub, valueClass, help }: { label: string; value: ReactNode; sub?: ReactNode; valueClass?: string; help?: string }) {
  return (
    <div>
      <div className="text-xs text-muted" title={help}>
        {label}
      </div>
      <div className={cx('num mt-1 font-display text-xl font-normal !tracking-[-0.02em]', valueClass)}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-faint">{sub}</div>}
    </div>
  );
}

export function CheckIcon() {
  return (
    <svg viewBox="0 0 12 12" className="size-2.5" aria-hidden>
      <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export const buttonPrimary =
  'inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand px-4 text-sm font-medium text-white shadow-[0_1px_0_rgb(255_255_255/0.15)_inset,0_6px_16px_-6px_rgb(91_63_243/0.6)] transition-colors hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-40';
export const buttonSecondary =
  'inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium text-fg transition-colors hover:bg-surface-3 disabled:cursor-not-allowed disabled:opacity-40';

/** Page intro: eyebrow, light display headline, short description. */
export function PageIntro({ eyebrow, title, children, aside }: { eyebrow?: string; title: ReactNode; children?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-6">
      <div className="max-w-3xl">
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1 className={cx('font-display text-[clamp(34px,4.4vw,52px)] font-medium leading-[1.02]', eyebrow && 'mt-4')}>{title}</h1>
        {children && <div className="mt-4 max-w-2xl text-[15px] leading-relaxed text-muted">{children}</div>}
      </div>
      {aside}
    </div>
  );
}
