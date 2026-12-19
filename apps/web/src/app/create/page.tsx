import type { Metadata } from 'next';
import { CreateStrategy } from '@/components/create-strategy';
import { dataMode } from '@/lib/config';

export const metadata: Metadata = { title: 'For creators' };

const POINTS = [
  ['Verified, not self-reported', 'Your track record is computed from your wallet\'s on-chain swaps. Nothing you type affects your numbers.'],
  ['Judged on more than profit', 'Followers see drawdown, consistency, hold time and sample size alongside returns.'],
  ['Your keys stay yours', 'Listing requires a signed message only. LENS never touches the creator wallet.'],
] as const;

export default function CreatePage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <h1 className="text-2xl font-semibold tracking-tight">List your strategy</h1>
      <p className="mt-1.5 max-w-2xl text-sm text-muted">Let others follow your Solana spot trades with their own capital and their own risk limits.</p>
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        {POINTS.map(([t, d]) => (
          <div key={t} className="rounded-xl border border-line p-4">
            <div className="text-sm font-medium">{t}</div>
            <p className="mt-1 text-xs leading-relaxed text-muted">{d}</p>
          </div>
        ))}
      </div>
      <div className="mt-10">
        <CreateStrategy live={dataMode() === 'live'} />
      </div>
    </div>
  );
}
