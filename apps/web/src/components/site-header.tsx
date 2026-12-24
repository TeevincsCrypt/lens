'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ConnectButton } from './wallet/connect-button';
import { Logo } from './brand';
import { cx } from './ui';

const NAV = [
  { href: '/strategies', label: 'Strategies' },
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/create', label: 'For creators' },
  { href: '/methodology', label: 'Methodology' },
];

export function SiteHeader() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  return (
    <header className="theme-night sticky top-0 z-40 border-b border-line bg-bg">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-8 px-4 sm:px-6">
        <Link href="/" aria-label="LENS home" className="shrink-0">
          <Logo />
        </Link>
        <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
          {NAV.map((n) => {
            const active = path?.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? 'page' : undefined}
                className={cx('rounded-lg px-3 py-1.5 text-[13px] transition-colors', active ? 'bg-surface-3 text-fg' : 'text-muted hover:text-fg')}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ConnectButton />
          <button
            className="rounded-lg p-2 text-muted hover:text-fg md:hidden"
            aria-label="Menu"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            <svg viewBox="0 0 20 20" className="size-5" aria-hidden>
              <path d={open ? 'M5 5l10 10M15 5 5 15' : 'M3 7h14M3 13h14'} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>
      {open && (
        <nav className="border-t border-line px-4 py-2 md:hidden" aria-label="Mobile">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="block rounded-lg px-2 py-3 text-sm text-muted hover:text-fg">
              {n.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}
