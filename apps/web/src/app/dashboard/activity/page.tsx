import type { Metadata } from 'next';
import { ActivityTable } from '@/components/dashboard';
import { getRepository } from '@/server/data';
import { dashboardUser } from '@/server/data/page-context';

export const metadata: Metadata = { title: 'Activity · Dashboard' };

export default async function ActivityPage() {
  const ctx = await dashboardUser();
  if (ctx.kind !== 'ok') return null;
  const data = await (await getRepository()).getDashboard(ctx.wallet);
  return data ? <ActivityTable activity={data.activity} now={Date.now()} feesPaidUsd={data.feesPaidUsd} /> : null;
}
