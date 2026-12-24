import type { Metadata } from 'next';
import Link from 'next/link';
import { Marketplace } from '@/components/marketplace';
import { PageIntro } from '@/components/ui';
import { getRepository } from '@/server/data';

export const metadata: Metadata = { title: 'Strategies' };
export const dynamic = 'force-dynamic';

export default async function StrategiesPage() {
  const repo = await getRepository();
  const strategies = await repo.listStrategies();
  return (
    <div className="mx-auto max-w-7xl px-4 pb-10 pt-14 sm:px-6">
      <PageIntro eyebrow="Marketplace" title="Strategies">
        Every listed creator proved ownership of their wallet. Performance is computed from indexed on-chain spot
        swaps. See the <Link href="/methodology" className="text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg">methodology</Link>.
      </PageIntro>
      <div className="mt-10">
        <Marketplace strategies={strategies} />
      </div>
    </div>
  );
}
