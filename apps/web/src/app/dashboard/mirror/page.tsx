import type { Metadata } from 'next';
import { MirrorSection } from '@/components/dashboard';
import { getRepository } from '@/server/data';
import { dashboardUser } from '@/server/data/page-context';

export const metadata: Metadata = { title: 'Mirror · Dashboard' };

export default async function MirrorPage() {
  const ctx = await dashboardUser();
  if (ctx.kind !== 'ok') return null;
  const data = await (await getRepository()).getDashboard(ctx.wallet);
  return data ? <MirrorSection data={data} /> : null;
}
