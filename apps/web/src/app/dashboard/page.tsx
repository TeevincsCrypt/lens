import type { Metadata } from 'next';
import { Overview } from '@/components/dashboard';
import { getRepository } from '@/server/data';
import { dashboardUser } from '@/server/data/page-context';
import { getTrackedPositions, getTradingSummary } from '@/server/data/trading';

export const metadata: Metadata = { title: 'Dashboard' };

export default async function DashboardPage() {
  const ctx = await dashboardUser();
  if (ctx.kind !== 'ok') return null;
  const repo = await getRepository();
  const [data, positions, summary] = await Promise.all([repo.getDashboard(ctx.wallet), getTrackedPositions(ctx.sql, ctx.userId), getTradingSummary(ctx.sql, ctx.userId)]);
  if (!data) return null;
  return <Overview data={data} positions={positions} summary={summary} now={Date.now()} />;
}
