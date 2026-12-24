import type { Metadata } from 'next';
import { SettingsSection } from '@/components/dashboard';
import { getRepository } from '@/server/data';
import { dashboardUser } from '@/server/data/page-context';
import { getTradingSummary } from '@/server/data/trading';

export const metadata: Metadata = { title: 'Settings · Dashboard' };

export default async function SettingsPage() {
  const ctx = await dashboardUser();
  if (ctx.kind !== 'ok') return null;
  const [data, summary] = await Promise.all([(await getRepository()).getDashboard(ctx.wallet), getTradingSummary(ctx.sql, ctx.userId)]);
  return data ? <SettingsSection data={data} summary={summary} /> : null;
}
