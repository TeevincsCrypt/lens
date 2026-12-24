import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FollowFlow } from '@/components/follow-flow';
import { treasuryWallet } from '@/lib/config';
import { getRepository } from '@/server/data';

export const metadata: Metadata = { title: 'Follow strategy' };
export const dynamic = 'force-dynamic';

export default async function FollowPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await (await getRepository()).getStrategy(slug);
  if (!s || !s.metrics) notFound();
  return (
    <div className="mx-auto max-w-6xl px-4 pb-10 pt-10 sm:px-6">
      <Link href={`/strategies/${s.slug}`} className="text-sm text-muted hover:text-fg">← {s.name}</Link>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <h1 className="font-display text-[clamp(32px,4vw,46px)] font-medium leading-[1.05]">Follow {s.name}</h1>
      </div>
      <p className="mt-3 text-[15px] text-muted">Set your capital and limits. Your limits always take priority over the creator&apos;s activity.</p>
      <div className="mt-10">
        <FollowFlow strategy={{ slug: s.slug, name: s.name, creatorName: s.creatorName, typicalTradePct: null }} feesConfigured={treasuryWallet() !== null} />
      </div>
    </div>
  );
}
