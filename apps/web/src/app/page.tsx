import Link from 'next/link';
import { StrategyCard } from '@/components/strategy-card';
import { ProductPreview } from '@/components/landing/product-preview';
import { ActivityLog, BentoCard, LimitsList, RankPanel, SizingExample, VerifyFlow } from '@/components/landing/bento';
import { LensMark } from '@/components/brand';
import { buttonPrimary, buttonSecondary, cx } from '@/components/ui';
import { getRepository } from '@/server/data';

export const dynamic = 'force-dynamic';

const VENUES = ['Jupiter', 'Raydium', 'Orca', 'Meteora', 'Phoenix', 'Pump.fun'];

const STEPS = [
  ['01', 'Discover', 'Compare creators on verified on-chain history: return, drawdown, consistency, hold time and sample size. Never profit alone.'],
  ['02', 'Set your limits', 'Choose your allocation and sizing model, then cap per-trade size, token exposure, slippage, daily loss and creator drawdown.'],
  ['03', 'Approve each copy', 'When the creator makes an eligible spot swap, LENS sizes it, checks your limits and prepares the trade. You sign it in your wallet.'],
] as const;

export default async function Home() {
  const repo = await getRepository();
  const strategies = await repo.listStrategies();
  const ranked = strategies
    .filter((s) => s.metrics && s.verification === 'verified')
    .sort((a, b) => b.metrics!.consistencyScore - a.metrics!.consistencyScore);
  const top = ranked[0];
  const detail = top ? await repo.getStrategy(top.slug) : null;
  const dash = await repo.getDashboard(null);
  const activity = dash?.activity ?? [];
  const now = top?.metrics?.asOf ?? Date.now();
  const logItems = [
    ...activity.filter((a) => a.status === 'confirmed').slice(0, 2),
    ...activity.filter((a) => a.status === 'skipped').slice(0, 1),
  ].sort((a, b) => b.ts - a.ts);

  return (
    <div>
      {/* ---------- Hero ---------- */}
      <section className="theme-ink relative overflow-hidden bg-bg">
        <div className="relative z-10 mx-auto max-w-7xl px-4 pt-16 sm:px-6 sm:pt-24">
          <div className="eyebrow !text-muted">Social trading on Solana · Spot tokens only</div>
          <h1 className="font-display mt-6 max-w-4xl text-[clamp(46px,8vw,96px)] font-light leading-[0.98]">
            Every trade,
            <br />
            in plain sight
          </h1>
          <p className="mt-7 max-w-xl text-base leading-relaxed text-muted sm:text-[17px]">
            Discover Solana traders whose records are verified on-chain, then mirror their spot trades with your own
            wallet, your own sizing and your own limits.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link href="/strategies" className={buttonPrimary}>Explore strategies</Link>
            <Link href="#how" className={buttonSecondary}>How it works</Link>
          </div>
          <div className="mt-12 inline-flex max-w-full overflow-x-auto rounded-xl border border-line bg-bg text-[13px]">
            <span className="flex shrink-0 items-center gap-2 px-4 py-2.5 text-faint">
              <span className="size-1.5 rounded-full bg-live shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-live)_20%,transparent)]" aria-hidden />
              Reads swaps from
            </span>
            {VENUES.map((v) => (
              <span key={v} className="flex shrink-0 items-center border-l border-line px-4 py-2.5 font-medium">{v}</span>
            ))}
          </div>
        </div>
        <div className="relative -mt-[4vw] sm:-mt-[17vw]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/landscape-a-1600.webp"
            srcSet="/brand/landscape-a-1600.webp 1600w, /brand/landscape-a-2800.webp 2800w"
            sizes="100vw"
            alt="Engraved landscape: a lone figure with a spyglass looks across the dunes toward a distant peak."
            fetchPriority="high"
            className="block aspect-[3/1] min-h-[300px] w-full object-cover object-[60%_50%]"
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-b from-transparent to-paper" />
        </div>
      </section>

      {/* ---------- Product preview ---------- */}
      <section className="relative z-10 mx-auto -mt-[8vw] max-w-6xl px-4 sm:px-6 lg:-mt-[7vw]">
        <ProductPreview list={ranked.slice(0, 6)} detail={detail} activity={activity} />
        <p className="mt-4 text-center text-xs text-faint">
          Product preview rendered from LENS demo data. Synthetic traders, processed by the real analytics engine.
        </p>
      </section>

      {/* ---------- Benefits ---------- */}
      <section className="mx-auto mt-32 max-w-7xl px-4 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <div className="eyebrow">Why LENS</div>
          <h2 className="font-display mt-5 text-[clamp(32px,4.6vw,54px)] font-light leading-[1.04]">
            <span className="text-faint">Discover, </span>verify<span className="text-faint"> and </span>copy
            <br />
            <span className="text-faint">with limits </span>you set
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
          <BentoCard title="Ranked on more than profit" body="Consistency, drawdown, win rate and sample size sit beside return, so a lucky streak can't pass for skill.">
            <RankPanel s={top} />
          </BentoCard>
          <BentoCard title="Sized to your account" body="Proportional, fixed-amount or fixed-percent sizing. Amounts below your minimum are skipped, never rounded up.">
            <SizingExample />
          </BentoCard>
          <BentoCard title="Your limits come first" body="Every copy passes your risk rules before it is quoted. A creator can never override them.">
            <LimitsList />
          </BentoCard>
          <BentoCard title="Every copy explained" body="Copied, skipped or failed, each trade carries its reason, so you always know what happened and why.">
            <ActivityLog items={logItems} now={now} />
          </BentoCard>
        </div>
      </section>

      {/* ---------- How it works ---------- */}
      <section id="how" className="mx-auto mt-32 max-w-7xl scroll-mt-24 px-4 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-[1fr_2fr]">
          <div>
            <div className="eyebrow">How it works</div>
            <h2 className="font-display mt-5 text-4xl font-light leading-[1.05] sm:text-5xl">Three steps.<br /><span className="text-faint">No custody.</span></h2>
            <p className="mt-5 max-w-sm text-sm leading-relaxed text-muted">
              In this release you sign every copied trade yourself. Automated copying will follow through an audited
              on-chain program that only you can withdraw from.
            </p>
          </div>
          <ol className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-3">
            {STEPS.map(([n, t, d]) => (
              <li key={n} className="flex flex-col bg-surface p-6">
                <span className="font-display text-5xl font-light text-faint">{n}</span>
                <span className="mt-10 font-medium">{t}</span>
                <p className="mt-2 text-sm leading-relaxed text-muted">{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ---------- Principle ---------- */}
      <section className="mx-auto mt-36 max-w-4xl px-4 text-center sm:px-6">
        <span className="theme-ink mx-auto flex size-14 items-center justify-center rounded-full bg-bg">
          <LensMark className="h-4 w-auto" />
        </span>
        <p className="font-display mt-8 text-[clamp(26px,3.6vw,42px)] font-light leading-[1.18]">
          &ldquo;We never rank traders by profit alone. <span className="text-faint">A strategy earns its place with a verified record, honest drawdowns and consistency over time.&rdquo;</span>
        </p>
        <Link href="/methodology" className="mt-8 inline-flex items-center gap-1.5 text-sm font-medium underline decoration-line-strong underline-offset-[6px] hover:decoration-fg">
          Read the methodology <span aria-hidden>→</span>
        </Link>
      </section>

      {/* ---------- Featured ---------- */}
      {ranked.length > 0 && (
        <section className="mx-auto mt-36 max-w-7xl px-4 sm:px-6">
          <div className="mb-6 flex items-end justify-between gap-4">
            <div>
              <div className="eyebrow">Marketplace</div>
              <h2 className="font-display mt-4 text-3xl font-light sm:text-4xl">Most consistent this month</h2>
            </div>
            <Link href="/strategies" className="shrink-0 text-sm text-muted hover:text-fg">View all →</Link>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {ranked.slice(0, 3).map((s) => <StrategyCard key={s.id} s={s} />)}
          </div>
        </section>
      )}

      {/* ---------- Narrow + creators ---------- */}
      <section className="mx-auto mt-28 grid max-w-7xl gap-4 px-4 sm:px-6 md:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface p-8 shadow-[var(--shadow-card)] sm:p-10">
          <div className="eyebrow">Deliberately narrow</div>
          <p className="font-display mt-5 text-2xl font-light leading-snug">Solana spot swaps through existing liquidity. Nothing else.</p>
          <p className="mt-4 text-sm leading-relaxed text-muted">
            No leverage, perps, lending or pooled funds. Only identifiable swaps are mirrored. Transfers, LP activity and
            anything ambiguous are ignored.
          </p>
        </div>
        <div className={cx('theme-ink rounded-2xl border border-line bg-bg p-8 sm:p-10')}>
          <div className="eyebrow">For creators</div>
          <p className="font-display mt-5 text-2xl font-light leading-snug">Already trading on Solana? Let your record speak.</p>
          <p className="mt-4 text-sm leading-relaxed text-muted">
            Prove ownership of your wallet with a signature. LENS indexes your history and publishes verified metrics.
            You never share keys and never touch follower funds.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/create" className={buttonPrimary}>List your strategy</Link>
            <Link href="/methodology" className={buttonSecondary}>See how metrics work</Link>
          </div>
        </div>
      </section>
    </div>
  );
}
