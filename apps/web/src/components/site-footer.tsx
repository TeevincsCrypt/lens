import Link from 'next/link';
import { Logo } from './brand';

const COLS = [
  { title: 'Product', links: [['Strategies', '/strategies'], ['Dashboard', '/dashboard'], ['For creators', '/create']] },
  { title: 'Trust', links: [['Whitepaper', '/whitepaper'], ['Methodology', '/methodology'], ['Risk disclosure', '/methodology#risk'], ['Security model', '/methodology#security']] },
] as const;

export function SiteFooter() {
  return (
    <footer className="theme-night relative mt-28 overflow-hidden bg-bg">
      <div className="pointer-events-none absolute -right-40 -top-40 size-[520px] rounded-full bg-[radial-gradient(closest-side,rgb(91_76_255/0.45),transparent)] blur-2xl" aria-hidden />
      <div className="relative mx-auto max-w-7xl px-4 pt-16 sm:px-6">
        <div className="grid gap-12 md:grid-cols-[1.4fr_1fr]">
          <div className="max-w-xl">
            <Logo />
            <p className="mt-6 font-display text-3xl font-medium leading-tight text-fg sm:text-4xl">Every trade, <span className="text-accent">in plain sight.</span></p>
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
      <div className="mt-16" />
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-xs text-faint sm:px-6">
          <span>Solana spot tokens only. No leverage, perps, lending or pooled funds.</span>
          <span>© LENS</span>
        </div>
      </div>
    </footer>
  );
}
