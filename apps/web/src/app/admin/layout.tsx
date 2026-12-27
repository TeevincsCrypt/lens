import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { DashboardNav } from '@/components/dashboard/nav';
import { PageIntro } from '@/components/ui';
import { shortAddress } from '@/lib/format';
import { AdminLocked } from '@/components/admin/locked';
import { adminAccess } from '@/server/data/admin';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false } };

const NAV = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/users', label: 'Users' },
  { href: '/admin/strategies', label: 'Strategies' },
  { href: '/admin/activity', label: 'Activity' },
];

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const access = await adminAccess();
  if (access.kind !== 'ok') {
    // Pages render the same prompt; nothing below this point is rendered for non-admins.
    return (
      <div className="mx-auto max-w-7xl px-4 pb-10 pt-20 sm:px-6">
        <AdminLocked signedInAs={access.signedInAs} />
      </div>
    );
  }
  const { wallet } = access;
  return (
    <div className="mx-auto max-w-7xl px-4 pb-10 pt-14 sm:px-6">
      <PageIntro
        eyebrow="Admin · private"
        title="LENS admin"
        aside={<span className="rounded-full border border-line px-3 py-1 font-mono text-xs text-muted">Signed in as {shortAddress(wallet)}</span>}
      >
        Platform stats from recorded data only. Read-only: nothing here can change a user&apos;s account, move funds or sign anything.
      </PageIntro>
      <div className="mt-8">
        <DashboardNav items={NAV} root="/admin" label="Admin" />
      </div>
      <div className="mt-6">{children}</div>
    </div>
  );
}
