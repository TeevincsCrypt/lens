import type { Metadata } from 'next';
import { IntentsSection } from '@/components/dashboard/intents';
import { dashboardUser } from '@/server/data/page-context';
import { getIntentsView, getTrackedPositions } from '@/server/data/trading';

export const metadata: Metadata = { title: 'Intents · Dashboard' };

export default async function IntentsPage() {
  const ctx = await dashboardUser();
  if (ctx.kind !== 'ok') return null;
  const [view, positions] = await Promise.all([getIntentsView(ctx.sql, ctx.userId), getTrackedPositions(ctx.sql, ctx.userId)]);
  return <IntentsSection view={view} positions={positions} now={Date.now()} />;
}
