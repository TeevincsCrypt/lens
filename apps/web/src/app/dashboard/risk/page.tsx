import type { Metadata } from 'next';
import { RiskSection } from '@/components/dashboard/risk';
import { dashboardUser } from '@/server/data/page-context';
import { getRiskView } from '@/server/data/trading';

export const metadata: Metadata = { title: 'Risk · Dashboard' };

export default async function RiskPage() {
  const ctx = await dashboardUser();
  if (ctx.kind !== 'ok') return null;
  return <RiskSection view={await getRiskView(ctx.sql, ctx.userId)} />;
}
