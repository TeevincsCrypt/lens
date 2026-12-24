import type { Metadata } from 'next';
import { Dashboard } from '@/components/dashboard';
import { SignInPanel } from '@/components/sign-in-panel';
import { PageIntro } from '@/components/ui';
import { getRepository } from '@/server/data';
import { currentSession } from '@/server/auth/request';

export const metadata: Metadata = { title: 'Dashboard' };
export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const repo = await getRepository();
  const session = await currentSession();
  const data = await repo.getDashboard(session?.wallet ?? null);
  return (
    <div className="mx-auto max-w-7xl px-4 pb-10 pt-14 sm:px-6">
      <PageIntro eyebrow="Portfolio" title="Dashboard">
        Your followed strategies, copies waiting for your signature, positions and profit share.
      </PageIntro>
      <div className="mt-10">
        {!repo.configured ? (
          <p className="text-sm text-muted">The dashboard opens once the LENS database is configured.</p>
        ) : data ? (
          <Dashboard data={data} now={Date.now()} />
        ) : (
          <SignInPanel title="Sign in to view your dashboard" body="Connect your Solana wallet and sign a message to prove ownership." />
        )}
      </div>
    </div>
  );
}
