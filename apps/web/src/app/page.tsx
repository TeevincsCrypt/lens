import Link from 'next/link';
import { StrategyCard } from '@/components/strategy-card';
import { ProductPreview } from '@/components/landing/product-preview';
import { BentoCard, LimitsList, ProfitShare, RankPanel, SizingExample, VerifyFlow } from '@/components/landing/bento';
import { CopyFlow } from '@/components/landing/copy-flow';
import { UnderTheLens } from '@/components/landing/under-the-lens';
import { RevealObserver, Spotlight } from '@/components/landing/motion';
import { MARK_PATHS } from '@/components/brand';
import { Pill, buttonPrimary, cx } from '@/components/ui';
import { getRepository } from '@/server/data';

export const dynamic = 'force-dynamic';

const VENUES = [
  { name: 'Jupiter', logo: '/venues/jupiter.webp' },
  { name: 'Raydium', logo: '/venues/raydium.webp' },
  { name: 'Orca', logo: '/venues/orca.webp' },
  { name: 'Meteora', logo: '/venues/meteora.webp' },
  { name: 'Phoenix', logo: '/venues/phoenix.webp' },
  { name: 'Pump.fun', logo: '/venues/pumpfun.webp' },
  { name: 'Lifinity', logo: '/venues/lifinity.webp' },
  { name: 'OpenBook', logo: '/venues/openbook.webp' },
];

const STEPS = [
  ['01', 'Discover', 'Compare creators on verified on-chain history: return, drawdown, consistency, hold time and sample size. Never profit alone.'],
  ['02', 'Set your limits', 'Choose your allocation and sizing model, then cap per-trade size, token exposure, slippage, daily loss and creator drawdown.'],
  ['03', 'Approve each copy', 'When the creator makes an eligible spot swap, LENS sizes it, checks your limits and prepares the trade. You sign it in your wallet.'],
] as const;

const d = (ms: number) => ({ ['--d' as string]: `${ms}ms` });

export default async function Home() {
  const repo = await getRepository();
  const strategies = await repo.listStrategies();
  // Fully verified records first, then partial ones; within each, by consistency (never by profit alone).
  const ranked = strategies
    .filter((s) => s.metrics)
    .sort((a, b) => Number(b.verification === 'verified') - Number(a.verification === 'verified') || b.metrics!.consistencyScore - a.metrics!.consistencyScore);
  const top = ranked[0];
  const detail = top ? await repo.getStrategy(top.slug) : null;
  const now = top?.metrics?.asOf ?? Date.now();

  return (
    <div className="overflow-x-clip">
      <RevealObserver />

      {/* ---------- Hero ---------- */}
      <section className="theme-night relative overflow-hidden bg-bg">
        <div className="dot-grid pointer-events-none absolute inset-0" aria-hidden />
        <div className="aurora" aria-hidden />
        <Spotlight />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[38%] bg-gradient-to-b from-transparent via-white/70 to-white" aria-hidden />

        <div className="relative z-10 mx-auto max-w-7xl px-4 pt-32 sm:px-6 sm:pt-40">
          <Link
            href="/methodology#security"
            style={d(0)}
            className="rise inline-flex items-center gap-2.5 rounded-full border border-line-strong bg-surface/60 py-1 pl-1.5 pr-3.5 text-xs text-muted backdrop-blur transition-colors hover:text-fg"
          >
            <span className="flex items-center gap-1.5 rounded-full bg-accent/20 px-2 py-0.5 text-[11px] font-medium text-fg">
              <span className="relative flex size-1.5">
                <span className="pulse-ring absolute inset-0 rounded-full bg-live" />
                <span className="relative size-1.5 rounded-full bg-live" />
              </span>
              Non-custodial
            </span>
            Your keys never leave your wallet <span aria-hidden>→</span>
          </Link>
          <h1 className="font-display mt-7 max-w-4xl text-[clamp(42px,6.6vw,80px)] font-medium leading-[1.02]">
            <span style={d(80)} className="rise block text-gradient-night">Every trade, in plain sight.</span>
            <span style={d(200)} className="rise block text-shimmer">Copy the ones you trust.</span>
          </h1>
          <p style={d(340)} className="rise mt-7 max-w-xl text-base leading-relaxed text-muted sm:text-[17px]">
            Discover Solana traders whose records are verified on-chain, then mirror their spot trades with your own
            wallet, your own sizing and your own limits.
          </p>
          <div style={d(460)} className="rise mt-9 flex flex-wrap items-center gap-3">
            <Link href="/strategies" className={cx(buttonPrimary, 'group h-11 px-5 text-[15px]')}>
              Explore strategies <span className="ml-1.5 inline-block transition-transform group-hover:translate-x-0.5" aria-hidden>→</span>
            </Link>
            <a href="#flow" className="inline-flex h-11 items-center gap-2 rounded-lg px-4 text-[15px] text-muted transition-colors hover:text-fg">
              <span className="flex size-6 items-center justify-center rounded-full border border-line-strong">
                <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden><path d="M3 2l5 3-5 3z" fill="currentColor" /></svg>
              </span>
              Watch a copy happen
            </a>
          </div>
        </div>

        {/* product shot sitting on the aurora */}
        <div style={d(600)} className="rise theme-day relative z-10 mx-auto mt-16 max-w-6xl px-4 pb-10 sm:mt-20 sm:px-6">
          <ProductPreview list={ranked.slice(0, 6)} detail={detail} activity={[]} />
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 sm:px-6">
        <p className="text-center text-xs text-faint">
          {detail
            ? 'Live: a real listed strategy, computed from its indexed on-chain swaps.'
            : 'Live view of the LENS marketplace. It fills in as creators list and their history is indexed.'}
        </p>
      </section>

      {/* ---------- Venues marquee ---------- */}
      <section className="mt-12" aria-label="Venues LENS reads swaps from">
        <div className="eyebrow text-center">Reads spot swaps routed through</div>
        <div className="relative mt-6 overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_15%,#000_85%,transparent)]">
          <div className="marquee flex w-max gap-14 pr-14">
            {[...VENUES, ...VENUES].map((v, i) => (
              <span
                key={i}
                aria-hidden={i >= VENUES.length}
                className="group flex items-center gap-3 whitespace-nowrap opacity-80 transition-opacity hover:opacity-100"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={v.logo}
                  alt=""
                  width={32}
                  height={32}
                  className="size-8 rounded-[10px] shadow-sm ring-1 ring-line"
                />
                <span className="font-display text-2xl font-semibold text-faint group-hover:text-muted">{v.name}</span>
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- The flow ---------- */}
      <section id="flow" className="mx-auto mt-28 max-w-7xl scroll-mt-20 px-4 sm:px-6">
        <div className="theme-night relative overflow-hidden rounded-[32px] bg-bg px-5 py-16 sm:px-10 sm:py-20">
          <div className="dot-grid pointer-events-none absolute inset-0 opacity-70" aria-hidden />
          <div className="pointer-events-none absolute -bottom-40 left-1/2 h-[420px] w-[900px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(91_76_255/0.45),transparent)] blur-2xl" aria-hidden />
          <Spotlight />
          <div className="reveal relative mx-auto max-w-2xl text-center">
            <div className="eyebrow">Watch a copy happen</div>
            <h2 className="font-display mt-5 text-[clamp(32px,4.6vw,54px)] font-medium leading-[1.04] text-gradient-night">
              From their swap to your signature
            </h2>
            <p className="mt-5 text-[15px] leading-relaxed text-muted">
              Every copy is sized to your account and checked against your limits before anything reaches your wallet.
              If a check fails, the copy is skipped and you see exactly why.
            </p>
          </div>
          <div style={d(150)} className="reveal relative mt-12">
            <CopyFlow />
          </div>
        </div>
      </section>

      {/* ---------- Benefits ---------- */}
      <section className="mx-auto mt-32 max-w-7xl px-4 sm:px-6">
        <div className="reveal mx-auto max-w-3xl text-center">
          <div className="eyebrow">Why LENS</div>
          <h2 className="font-display mt-5 text-[clamp(32px,4.6vw,54px)] font-medium leading-[1.04]">
            <span className="text-brand">Discover</span>, <span className="text-brand">verify</span> and <span className="text-brand">copy</span>
            <br />
            with limits you set
          </h2>
          <p className="mt-5 text-[15px] text-muted">Track records you can check. Controls that stay yours. Every copied trade explained.</p>
        </div>

        <div className="mt-14 grid gap-4 md:grid-cols-3">
          <BentoCard
            className="md:col-span-2"
            title="Records you can check"
            body="Creators prove wallet ownership with a signature. LENS indexes every swap, prices it at trade time and computes the metrics. Nothing is self-reported."
          >
            <VerifyFlow />
          </BentoCard>
          <BentoCard delay={100} title="Ranked on more than profit" body="Consistency, drawdown, win rate and sample size sit beside return, so a lucky streak can't pass for skill.">
            <RankPanel s={top} />
          </BentoCard>
          <BentoCard title="Sized to your account" body="Proportional, fixed-amount or fixed-percent sizing. Amounts below your minimum are skipped, never rounded up.">
            <SizingExample />
          </BentoCard>
          <BentoCard delay={100} title="Your limits come first" body="Every copy passes your risk rules before it is quoted. A creator can never override them.">
            <LimitsList />
          </BentoCard>
          <BentoCard delay={200} title="Creators earn when you do" body="0.7% of the profit you realize goes to the creator and 0.3% to LENS, only above your previous peak. No profit, no fee.">
            <ProfitShare />
          </BentoCard>
        </div>
      </section>

      {/* ---------- Under the lens ---------- */}
      {detail && detail.recentTrades.length > 0 && (
        <section className="relative mt-36">
          <div className="pointer-events-none absolute left-1/2 top-0 h-[640px] w-[1100px] max-w-[160vw] -translate-x-1/2 bg-[radial-gradient(closest-side,var(--color-brand-soft),transparent)]" aria-hidden />
          <div className="relative mx-auto max-w-5xl px-4 sm:px-6">
            <div className="reveal mx-auto max-w-2xl text-center">
              <div className="eyebrow">Look closer</div>
              <h2 className="font-display mt-5 text-[clamp(32px,4.6vw,54px)] font-medium leading-[1.04]">
                Put any trade <span className="text-brand">under the lens</span>
              </h2>
              <p className="mt-5 text-[15px] leading-relaxed text-muted">
                Every swap behind a creator&apos;s numbers is public: what they traded, the value at trade time, the venue
                and the transaction signature. Move your cursor over the record.
              </p>
            </div>
            <div style={d(120)} className="reveal mt-12">
              <div className="mb-3 flex items-center justify-between gap-3 text-xs text-muted">
                <span>
                  <span className="font-medium text-fg">{detail.name}</span> · recent swaps
                </span>
                <Pill tone="up" title="Read from Solana mainnet">On-chain</Pill>
              </div>
              <UnderTheLens trades={detail.recentTrades} now={now} />
            </div>
          </div>
        </section>
      )}

      {/* ---------- How it works ---------- */}
      <section id="how" className="mx-auto mt-36 max-w-7xl scroll-mt-24 px-4 sm:px-6">
        <div className="reveal flex flex-wrap items-end justify-between gap-6">
          <div>
            <div className="eyebrow">How it works</div>
            <h2 className="font-display mt-5 text-4xl font-medium leading-[1.05] sm:text-5xl">
              Three steps. <span className="text-brand">No custody.</span>
            </h2>
          </div>
          <p className="max-w-sm text-sm leading-relaxed text-muted">
            In this release you sign every copied trade yourself. Automated copying will follow through an audited
            on-chain program that only you can withdraw from.
          </p>
        </div>
        <ol className="reveal relative mt-14 grid gap-10 sm:grid-cols-3 sm:gap-6">
          <div className="absolute left-0 right-0 top-[38px] hidden h-px bg-line sm:block" aria-hidden>
            <div className="grow h-px w-full bg-gradient-to-r from-brand via-brand/60 to-transparent" />
          </div>
          {STEPS.map(([n, t, desc], i) => (
            <li key={n} style={d(i * 160)} className="reveal relative">
              <span className="font-display num-outline relative inline-block bg-bg pr-4 text-[76px] font-semibold leading-none">{n}</span>
              <span className="mt-6 block text-lg font-medium">{t}</span>
              <p className="mt-2 max-w-xs text-sm leading-relaxed text-muted">{desc}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* ---------- Principle ---------- */}
      <section className="reveal mx-auto mt-40 max-w-4xl px-4 text-center sm:px-6">
        <svg viewBox="0 0 414 224" className="assemble mx-auto h-14 w-auto text-fg" aria-hidden>
          <path className="l" d={MARK_PATHS.left} fill="none" stroke="currentColor" strokeWidth="12" />
          <path className="c" d={MARK_PATHS.centre} fill="var(--color-lens)" />
          <g className="r">
            <circle cx="302" cy="112" r="100" fill="none" stroke="currentColor" strokeWidth="12" />
            <path d={MARK_PATHS.L} fill="currentColor" />
          </g>
        </svg>
        <p className="font-display mt-10 text-[clamp(26px,3.6vw,44px)] font-medium leading-[1.18]">
          <span className="text-brand">&ldquo;We never rank traders by profit alone.</span>{' '}
          <span className="text-faint">A strategy earns its place with a verified record, honest drawdowns and consistency over time.&rdquo;</span>
        </p>
        <Link href="/methodology" className="mt-8 inline-flex items-center gap-1.5 text-sm font-medium underline decoration-line-strong underline-offset-[6px] hover:decoration-fg">
          Read the methodology <span aria-hidden>→</span>
        </Link>
      </section>

      {/* ---------- Featured ---------- */}
      {ranked.length > 0 && (
        <section className="mx-auto mt-36 max-w-7xl px-4 sm:px-6">
          <div className="reveal mb-6 flex items-end justify-between gap-4">
            <div>
              <div className="eyebrow">Marketplace</div>
              <h2 className="font-display mt-4 text-3xl font-medium sm:text-4xl">Most consistent this month</h2>
            </div>
            <Link href="/strategies" className="shrink-0 text-sm text-muted hover:text-fg">View all →</Link>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {ranked.slice(0, 3).map((s, i) => (
              <div key={s.id} style={d(i * 120)} className="reveal transition-transform duration-500 hover:-translate-y-1">
                <StrategyCard s={s} />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ---------- Closing CTA ---------- */}
      <section className="mx-auto mt-32 max-w-7xl px-4 sm:px-6">
        <div className="reveal theme-night relative overflow-hidden rounded-[32px] bg-bg px-6 pb-14 pt-16 sm:px-12 sm:pt-20">
          <div className="dot-grid pointer-events-none absolute inset-0 opacity-60" aria-hidden />
          <div className="glow-a pointer-events-none absolute -left-40 top-1/3 h-[420px] w-[720px] rounded-full bg-[radial-gradient(closest-side,rgb(91_76_255/0.55),transparent)] blur-2xl" aria-hidden />
          <div className="glow-b pointer-events-none absolute -right-32 -top-32 h-[380px] w-[560px] rounded-full bg-[radial-gradient(closest-side,rgb(157_143_255/0.35),transparent)] blur-2xl" aria-hidden />
          <Spotlight />
          <div className="relative grid gap-12 lg:grid-cols-[1.3fr_1fr] lg:items-end">
            <div>
              <h2 className="font-display text-[clamp(34px,5vw,64px)] font-medium leading-[1.02]">
                <span className="text-gradient-night">See every trade.</span>
                <br />
                <span className="text-shimmer">Copy on your terms.</span>
              </h2>
              <div className="mt-9 flex flex-wrap gap-3">
                <Link href="/strategies" className={cx(buttonPrimary, 'h-11 px-5 text-[15px]')}>Explore strategies</Link>
                <Link href="/create" className="inline-flex h-11 items-center rounded-lg border border-line-strong bg-surface/50 px-5 text-[15px] font-medium backdrop-blur transition-colors hover:bg-surface">
                  List your strategy
                </Link>
              </div>
            </div>
            <div className="rounded-2xl border border-line bg-surface/60 p-6 backdrop-blur">
              <div className="eyebrow">Deliberately narrow</div>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                Solana spot swaps through existing liquidity. Only identifiable swaps are mirrored; transfers, LP activity
                and anything ambiguous are ignored.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {['No leverage', 'No perps', 'No lending', 'No pooled funds'].map((t) => (
                  <span key={t} className="rounded-full border border-line-strong px-2.5 py-1 text-[11px] text-muted">{t}</span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
