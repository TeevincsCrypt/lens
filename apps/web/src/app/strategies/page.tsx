import type { Metadata } from 'next';
import Link from 'next/link';
import { Marketplace } from '@/components/marketplace';
import { getRepository } from '@/server/data';

export const metadata: Metadata = { title: 'Strategies' };
export const dynamic = 'force-dynamic';

export default async function StrategiesPage() {
  const repo = await getRepository();
  const strategies = await repo.listStrategies();
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Strategies</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-muted">
            Every listed creator proved ownership of their wallet. Performance is computed from indexed on-chain spot
            swaps — see the <Link href="/methodology" className="text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg">methodology</Link>.
          </p>
        </div>
      </div>
      <div className="mt-8">
        <Marketplace strategies={strategies} />
      </div>
    </div>
  );
}
