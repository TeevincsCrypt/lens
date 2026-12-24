import type { Metadata } from 'next';
import { ExitsSection } from '@/components/dashboard/exits';
import { dashboardUser } from '@/server/data/page-context';
import { getExitsView } from '@/server/data/trading';

export const metadata: Metadata = { title: 'Exits · Dashboard' };

export default async function ExitsPage({ searchParams }: { searchParams: Promise<{ position?: string }> }) {
  const ctx = await dashboardUser();
  if (ctx.kind !== 'ok') return null;
  const [view, { position }] = await Promise.all([getExitsView(ctx.sql, ctx.userId), searchParams]);
  const initialKey = position && view.positions.some((p) => p.key === position) ? position : undefined;
  return <ExitsSection view={view} initialKey={initialKey} now={Date.now()} />;
}
