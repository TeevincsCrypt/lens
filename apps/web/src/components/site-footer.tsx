import Link from 'next/link';
import { Logo } from './site-header';

export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-line">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 text-sm sm:px-6 md:grid-cols-[1fr_auto]">
        <div className="max-w-2xl space-y-3">
          <Logo />
          <p className="text-xs leading-relaxed text-faint">
            LENS is software for discovering and mirroring Solana spot trades. It is not investment advice and does not
            manage pooled funds. Copy trading carries substantial risk: you can lose some or all of the capital you
            allocate. Past performance does not predict future results. Risk controls reduce exposure to specific
            failure modes; they are not guarantees against loss. Copied trades execute after the creator&apos;s trade
            and usually at a different price.
          </p>
        </div>
        <div className="flex gap-10 text-muted">
          <div className="space-y-2">
            <Link href="/strategies" className="block hover:text-fg">Strategies</Link>
            <Link href="/dashboard" className="block hover:text-fg">Dashboard</Link>
            <Link href="/create" className="block hover:text-fg">For creators</Link>
          </div>
          <div className="space-y-2">
            <Link href="/methodology" className="block hover:text-fg">Methodology</Link>
            <Link href="/methodology#risk" className="block hover:text-fg">Risk disclosure</Link>
            <Link href="/methodology#security" className="block hover:text-fg">Security model</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
