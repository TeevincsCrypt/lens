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
        {repo.mode === 'demo' ? 'Demo simulation of a follower portfolio.' : 'Your followed strategies, positions and copy activity.'}
      </PageIntro>
      <div className="mt-10">
        {data ? (
          <Dashboard data={data} now={Date.now()} />
        ) : (
          <SignInPanel title="Sign in to view your dashboard" body="Connect your Solana wallet and sign a message to prove ownership." />
        )}
      </div>
    </div>
  );
}
