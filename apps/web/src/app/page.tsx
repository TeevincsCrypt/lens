import Link from 'next/link';
import { StrategyCard } from '@/components/strategy-card';
import { buttonPrimary, buttonSecondary } from '@/components/ui';
import { getRepository } from '@/server/data';

export const dynamic = 'force-dynamic';

const STEPS = [
  ['01', 'Discover', 'Compare creators on verified on-chain history: return, drawdown, consistency, hold time and sample size — not profit alone.'],
  ['02', 'Allocate', 'Choose how much capital to commit and set your own limits: per-trade size, token exposure, slippage, daily loss and drawdown.'],
  ['03', 'Mirror', 'When the creator makes an eligible spot swap, LENS sizes it to your allocation, checks your limits, quotes, simulates and executes.'],
] as const;

const CONTROL = [
  ['Your keys, your wallet', 'No seed phrases. No private keys. Sign-in is a message signature that can never move funds.'],
  ['Your limits come first', 'Every copied trade passes your risk rules before it is quoted. The creator cannot override them.'],
  ['Exit is always open', 'Pause, stop and revoke whenever you want. In automated mode, withdrawals never depend on LENS being online.'],
  ['Verified, not self-reported', 'Performance is computed from indexed on-chain swaps. Incomplete data is labelled, never hidden.'],
] as const;

export default async function Home() {
  const repo = await getRepository();
  const strategies = await repo.listStrategies();
  const featured = strategies
    .filter((s) => s.metrics && s.verification === 'verified')
    .sort((a, b) => (b.metrics!.consistencyScore - a.metrics!.consistencyScore))
    .slice(0, 3);

  return (
    <div>
      <section className="mx-auto max-w-7xl px-4 pb-16 pt-20 sm:px-6 sm:pt-28">
        <div className="max-w-3xl">
          <p className="text-sm text-muted">Social trading protocol on Solana · Spot only</p>
          <h1 className="mt-4 text-4xl font-semibold leading-[1.08] tracking-tight sm:text-6xl">
            Discover strategies.
            <br />
            Follow traders.
            <br />
            <span className="text-muted">Stay in control.</span>
          </h1>
          <p className="mt-6 max-w-xl text-base leading-relaxed text-muted">
            LENS lets you evaluate Solana traders by their verifiable on-chain record and mirror their eligible spot swaps
            with your own capital — sized to your allocation, bounded by your limits.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/strategies" className={buttonPrimary}>Explore strategies</Link>
            <Link href="/create" className={buttonSecondary}>List your strategy</Link>
          </div>
        </div>
      </section>

      {featured.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="text-sm font-medium">Most consistent this month</h2>
            <Link href="/strategies" className="text-sm text-muted hover:text-fg">View all →</Link>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {featured.map((s) => <StrategyCard key={s.id} s={s} />)}
          </div>
        </section>
      )}

      <section className="mx-auto mt-24 max-w-7xl px-4 sm:px-6">
        <h2 className="text-2xl font-semibold tracking-tight">How it works</h2>
        <div className="mt-8 grid gap-px overflow-hidden rounded-xl border border-line bg-line md:grid-cols-3">
          {STEPS.map(([n, t, d]) => (
            <div key={n} className="bg-surface p-6">
              <div className="num text-xs text-faint">{n}</div>
              <div className="mt-3 font-medium">{t}</div>
              <p className="mt-2 text-sm leading-relaxed text-muted">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto mt-24 max-w-7xl px-4 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-[1fr_2fr]">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">Control by design</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              Copy trading only works if followers can trust what they see and keep authority over their funds. LENS is
              built around both.
            </p>
            <Link href="/methodology#security" className="mt-4 inline-block text-sm text-muted underline decoration-line-strong underline-offset-4 hover:text-fg">Read the security model</Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {CONTROL.map(([t, d]) => (
              <div key={t} className="rounded-xl border border-line p-5">
                <div className="font-medium">{t}</div>
                <p className="mt-2 text-sm leading-relaxed text-muted">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto mt-24 max-w-7xl px-4 sm:px-6">
        <div className="rounded-xl border border-line bg-surface p-8 sm:p-10">
          <div className="grid gap-8 md:grid-cols-[2fr_1fr] md:items-center">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">Deliberately narrow</h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
                LENS copies Solana spot token swaps routed through existing liquidity. No leverage, perps, lending or pooled
                funds. Only identifiable swaps are mirrored — transfers, LP activity and anything ambiguous are ignored.
              </p>
            </div>
            <div className="flex md:justify-end">
              <Link href="/methodology" className={buttonSecondary}>See the methodology</Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
