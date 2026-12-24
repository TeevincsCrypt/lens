import type { Metadata } from 'next';
import { EarningsSection } from '@/components/dashboard';
import { getRepository } from '@/server/data';
import { dashboardUser } from '@/server/data/page-context';

export const metadata: Metadata = { title: 'Earnings · Dashboard' };

export default async function EarningsPage() {
  const ctx = await dashboardUser();
  if (ctx.kind !== 'ok') return null;
  const data = await (await getRepository()).getDashboard(ctx.wallet);
  if (!data?.earnings) return <p className="text-sm text-muted">Earnings appear once you list a strategy and followers realize profit.</p>;
  return <EarningsSection earnings={data.earnings} />;
}
