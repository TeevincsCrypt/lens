import type { ReactNode } from 'react';
import { DashboardNav } from '@/components/dashboard/nav';
import { TradingStatusControl } from '@/components/dashboard/trading-status';
import { DashboardPoller, PendingCopies } from '@/components/pending-copies';
import { SignInPanel } from '@/components/sign-in-panel';
import { Card, PageIntro, SectionTitle } from '@/components/ui';
import { executionFeed } from '@/server/data/live';
import { dashboardUser } from '@/server/data/page-context';
import { getTradingSummary } from '@/server/data/trading';
import { isAdminWallet } from '@/lib/config';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const ctx = await dashboardUser();
  const shell = (body: ReactNode, aside?: ReactNode) => (
    <div className="mx-auto max-w-7xl px-4 pb-10 pt-14 sm:px-6">
      <PageIntro eyebrow="Portfolio" title="Dashboard" aside={aside}>
        Mirror strategies, protect positions with exit rules, schedule trades, and keep every automated action inside your own risk limits.
      </PageIntro>
      <div className="mt-8">{body}</div>
    </div>
  );
  if (ctx.kind === 'unconfigured') return shell(<p className="text-sm text-muted">The dashboard opens once the LENS database is configured.</p>);
  if (ctx.kind === 'signed_out') {
    return shell(<SignInPanel title="Sign in to view your dashboard" body="Connect your Solana wallet and sign a message to prove ownership. LENS never asks for your seed phrase or private key." />);
  }

  const [summary, feed, earner] = await Promise.all([
    getTradingSummary(ctx.sql, ctx.userId),
    executionFeed(ctx.sql, ctx.userId),
    ctx.sql`select 1 from strategies where creator_id = ${ctx.userId} limit 1`,
  ]);
  const nav = [
    { href: '/dashboard', label: 'Overview' },
    { href: '/dashboard/mirror', label: 'Mirror' },
    { href: '/dashboard/positions', label: 'Positions' },
    { href: '/dashboard/exits', label: 'Exits', badge: summary.activeExits },
    { href: '/dashboard/intents', label: 'Intents', badge: summary.activeIntents },
    { href: '/dashboard/risk', label: 'Risk', badge: summary.alerts24h || null },
    { href: '/dashboard/activity', label: 'Activity' },
    ...(earner.length ? [{ href: '/dashboard/earnings', label: 'Earnings' }] : []),
    { href: '/dashboard/settings', label: 'Settings' },
    ...(isAdminWallet(ctx.wallet) ? [{ href: '/admin', label: 'Admin' }] : []),
  ];

  return shell(
    <>
      <DashboardPoller pendingIds={feed.pending.map((p) => p.id)} />
      <DashboardNav items={nav} />
      {feed.pending.length > 0 && (
        <Card className="mt-6 border-brand/30 p-5">
          <SectionTitle aside={`${feed.pending.length} waiting · nothing executes until you sign`}>Waiting for your signature</SectionTitle>
          <PendingCopies items={feed.pending} />
        </Card>
      )}
      <div className="mt-6">{children}</div>
    </>,
    <TradingStatusControl status={summary.status} />,
  );
}
