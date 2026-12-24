import type { Metadata } from 'next';
import { PositionsSection } from '@/components/dashboard/positions';
import { dashboardUser } from '@/server/data/page-context';
import { getPositionsView } from '@/server/data/trading';

export const metadata: Metadata = { title: 'Positions · Dashboard' };

export default async function PositionsPage() {
  const ctx = await dashboardUser();
  if (ctx.kind !== 'ok') return null;
  return <PositionsSection view={await getPositionsView(ctx.sql, ctx.userId, ctx.wallet)} />;
}
