import Link from 'next/link';
import { Logo } from './brand';

const COLS = [
  { title: 'Product', links: [['Strategies', '/strategies'], ['Dashboard', '/dashboard'], ['For creators', '/create']] },
  { title: 'Trust', links: [['Methodology', '/methodology'], ['Risk disclosure', '/methodology#risk'], ['Security model', '/methodology#security']] },
] as const;

export function SiteFooter() {
  return (
    <footer className="theme-ink mt-28 bg-bg">
      <div className="mx-auto max-w-7xl px-4 pt-16 sm:px-6">
        <div className="grid gap-12 md:grid-cols-[1.4fr_1fr]">
          <div className="max-w-xl">
            <Logo />
            <p className="mt-6 font-display text-3xl font-light leading-tight text-fg sm:text-4xl">Every trade, in plain sight.</p>
            <p className="mt-6 text-xs leading-relaxed text-faint">
              LENS is software for discovering and mirroring Solana spot trades. It is not investment advice and does
              not manage pooled funds. Copy trading carries substantial risk: you can lose some or all of the capital
              you allocate. Past performance does not predict future results. Risk controls reduce exposure to specific
              failure modes; they are not guarantees against loss. Copied trades execute after the creator&apos;s trade
              and usually at a different price.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-8 text-sm md:justify-self-end">
            {COLS.map((c) => (
              <div key={c.title}>
                <div className="eyebrow">{c.title}</div>
                <ul className="mt-4 space-y-2.5">
                  {c.links.map(([label, href]) => (
                    <li key={href}>
                      <Link href={href} className="text-muted transition-colors hover:text-fg">{label}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="relative mt-14 overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/brand/landscape-b-1600.webp"
          srcSet="/brand/landscape-b-1600.webp 1600w, /brand/landscape-b-2800.webp 2800w"
          sizes="100vw"
          alt=""
          loading="lazy"
          className="block h-[220px] w-full object-cover object-[50%_35%] sm:h-[300px]"
        />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-bg to-transparent" />
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-xs text-faint sm:px-6">
          <span>Solana spot tokens only. No leverage, perps, lending or pooled funds.</span>
          <span>Illustrations © LENS</span>
        </div>
      </div>
    </footer>
  );
}
