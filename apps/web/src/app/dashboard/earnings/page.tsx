import type { Metadata } from 'next';
import { EarningsSection } from '@/components/dashboard/earnings';
import { getCreatorAnalytics } from '@/server/data/creator';
import { dashboardUser } from '@/server/data/page-context';

export const metadata: Metadata = { title: 'Earnings · Dashboard' };

export default async function EarningsPage({ searchParams }: { searchParams: Promise<{ range?: string; strategy?: string }> }) {
  const ctx = await dashboardUser();
  if (ctx.kind !== 'ok') return null;
  const data = await getCreatorAnalytics(ctx.sql, ctx.userId, await searchParams);
  if (!data) return <p className="text-sm text-muted">Earnings appear once you list a strategy. Followers and profit share will show here.</p>;
  return <EarningsSection data={data} />;
}
