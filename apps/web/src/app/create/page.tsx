import type { Metadata } from 'next';
import { CreateStrategy } from '@/components/create-strategy';
import { dataMode } from '@/lib/config';
import { PageIntro } from '@/components/ui';

export const metadata: Metadata = { title: 'For creators' };

const POINTS = [
  ['Verified, not self-reported', 'Your track record is computed from your wallet\'s on-chain swaps. Nothing you type affects your numbers.'],
  ['Judged on more than profit', 'Followers see drawdown, consistency, hold time and sample size alongside returns.'],
  ['Your keys stay yours', 'Listing requires a signed message only. LENS never touches the creator wallet.'],
] as const;

export default function CreatePage() {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-10 pt-14 sm:px-6">
      <PageIntro eyebrow="For creators" title="List your strategy">
        Let others follow your Solana spot trades with their own capital and their own risk limits.
      </PageIntro>
      <div className="mt-10 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-3">
        {POINTS.map(([t, d], i) => (
          <div key={t} className="bg-surface p-5">
            <div className="font-display text-2xl font-medium text-faint">0{i + 1}</div>
            <div className="mt-6 text-sm font-medium">{t}</div>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{d}</p>
          </div>
        ))}
      </div>
      <div className="mt-10">
        <CreateStrategy live={dataMode() === 'live'} />
      </div>
    </div>
  );
}
