'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cx } from '../ui';

export function DashboardNav({
  items,
  root = '/dashboard',
  label = 'Dashboard',
}: {
  items: Array<{ href: string; label: string; badge?: number | null }>;
  /** The section's index page: active only on an exact match. */
  root?: string;
  label?: string;
}) {
  const path = usePathname();
  return (
    <nav aria-label={label} className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-1 border-b border-line">
        {items.map((i) => {
          const active = i.href === root ? path === root : path?.startsWith(i.href);
          return (
            <li key={i.href}>
              <Link
                href={i.href}
                aria-current={active ? 'page' : undefined}
                className={cx('-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm', active ? 'border-fg text-fg' : 'border-transparent text-muted hover:text-fg')}
              >
                {i.label}
                {i.badge ? <span className="num rounded-full bg-surface-3 px-1.5 text-[11px] text-muted">{i.badge}</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
