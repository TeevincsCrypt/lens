import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FollowFlow } from '@/components/follow-flow';
import { DemoTag } from '@/components/ui';
import { getRepository } from '@/server/data';

export const metadata: Metadata = { title: 'Follow strategy' };
export const dynamic = 'force-dynamic';

export default async function FollowPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await (await getRepository()).getStrategy(slug);
  if (!s) notFound();
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Link href={`/strategies/${s.slug}`} className="text-sm text-muted hover:text-fg">← {s.name}</Link>
      <div className="mt-4 flex items-center gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Follow {s.name}</h1>
        {s.isDemo && <DemoTag />}
      </div>
      <p className="mt-1.5 text-sm text-muted">Set your capital and limits. Your limits always take priority over the creator&apos;s activity.</p>
      <div className="mt-8">
        <FollowFlow strategy={{ slug: s.slug, name: s.name, creatorName: s.creatorName, isDemo: s.isDemo, typicalTradePct: null }} />
      </div>
    </div>
  );
}
