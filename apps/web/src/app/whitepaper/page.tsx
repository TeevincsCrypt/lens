import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PrintButton } from '@/components/print-button';

export const metadata: Metadata = {
  title: 'Whitepaper',
  description: 'How LENS verifies Solana trading records on-chain and lets you mirror spot trades from your own wallet, within your own limits.',
};

const VERSION = '1.0';
const DATE = 'December 2026';

const TOC = [
  ['abstract', 'Abstract'],
  ['problem', '1. The problem'],
  ['principles', '2. Design principles'],
  ['overview', '3. How LENS works'],
  ['records', '4. Verified track records'],
  ['mirror', '5. Mirror: copy trading'],
  ['controls', '6. Risk, Exit and Intent'],
  ['economics', '7. Economics'],
  ['creators', '8. For creators'],
  ['security', '9. Security model'],
  ['architecture', '10. Architecture'],
  ['roadmap', '11. Status and roadmap'],
  ['token', '12. Token'],
  ['risks', '13. Limitations and risks'],
  ['disclaimer', 'Disclaimer'],
] as const;

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 border-t border-line py-12 print:break-inside-auto print:py-8">
      <h2 className="font-display text-[28px] font-medium leading-tight">{title}</h2>
      <div className="mt-5 space-y-4 text-[15px] leading-[1.7] text-muted [&_h3]:pt-3 [&_h3]:font-display [&_h3]:text-[19px] [&_h3]:font-medium [&_h3]:text-fg [&_strong]:font-medium [&_strong]:text-fg [&_li]:pl-1 [&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
        {children}
      </div>
    </section>
  );
}

function Table({ head, rows, num = [] }: { head: string[]; rows: ReactNode[][]; num?: number[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className="w-full text-[14px]">
        <thead className="bg-surface-2 text-xs text-faint">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`px-4 py-2.5 font-normal ${num.includes(i) ? 'text-right' : 'text-left'}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line/70 align-top">
              {r.map((c, j) => (
                <td key={j} className={`px-4 py-2.5 ${j === 0 ? 'text-fg' : ''} ${num.includes(j) ? 'num text-right' : ''}`}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Formula({ children }: { children: ReactNode }) {
  return <pre className="overflow-x-auto rounded-xl border border-line bg-surface-2 px-4 py-3 font-mono text-[13px] leading-relaxed text-fg">{children}</pre>;
}

function Note({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-brand/25 bg-brand-soft/50 px-4 py-3 text-[14px] leading-relaxed text-fg">{children}</div>;
}

const FLOW = [
  ['Opt in', 'A trader lists their wallet by signing a message with it. Nothing is indexed without that signature.'],
  ['Index & verify', 'LENS reads the wallet’s history from Solana, keeps only real spot swaps, prices them and computes the record.'],
  ['Discover', 'Followers compare strategies by risk, consistency and verified history, not by profit alone.'],
  ['Follow', 'A follower sets an allocation, a sizing model and their own limits. Fee terms are locked on the follow.'],
  ['Prepare', 'When the trader swaps, LENS sizes the copy, checks every limit, quotes the route and simulates the transaction.'],
  ['Sign', 'The follower reviews and signs in their own wallet. LENS checks the signed transaction is exactly what was prepared, then sends it.'],
] as const;

export default function WhitepaperPage() {
  return (
    <div className="mx-auto grid max-w-6xl gap-12 px-4 pb-10 pt-14 sm:px-6 lg:grid-cols-[210px_1fr] print:block print:max-w-none print:px-0 print:pt-0">
      <nav className="hidden lg:block print:hidden" aria-label="On this page">
        <div className="sticky top-28">
          <div className="eyebrow">On this page</div>
          <ul className="mt-4 space-y-2.5 border-l border-line pl-4 text-[13px]">
            {TOC.map(([id, t]) => (
              <li key={id}><a href={`#${id}`} className="text-muted hover:text-fg">{t}</a></li>
            ))}
          </ul>
        </div>
      </nav>

      <article className="min-w-0 max-w-3xl print:max-w-none">
        <div className="eyebrow">LENS Whitepaper · v{VERSION} · {DATE}</div>
        <h1 className="mt-4 font-display text-[clamp(34px,4.4vw,52px)] font-medium leading-[1.02]">
          Every trade, <span className="text-accent">in plain sight.</span>
        </h1>
        <p className="mt-5 text-[17px] leading-relaxed text-muted">
          Verified on-chain trading records, and spot trades you mirror from your own wallet, within your own limits. Built on Solana.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <PrintButton />
          <Link href="/methodology" className="text-sm text-muted underline decoration-line-strong underline-offset-4 hover:text-fg print:hidden">
            Read the methodology
          </Link>
        </div>
        <p className="mb-10 mt-6 text-xs leading-relaxed text-faint">
          This paper describes LENS as it is built today, and says plainly where something is not yet built, not on-chain or not audited. It is not an offer of
          any financial product and makes no promise of returns.
        </p>

        <Section id="abstract" title="Abstract">
          <p>
            On crypto social media, trading performance is mostly screenshots. Records are selective, hard to check and easy to fake, and the tools for
            following a trader usually ask you to hand over custody of your funds or a key to your wallet.
          </p>
          <p>
            LENS is a Solana application that does two things. First, it turns a trader’s wallet history into a <strong>verified track record</strong>: only
            wallets whose owners prove control by signature are listed, only real spot swaps count, and every metric is computed by one published
            methodology from the chain itself. Second, it lets anyone <strong>mirror those trades from their own wallet</strong>. LENS detects the trader’s swap,
            sizes the copy to the follower’s allocation, checks the follower’s limits, and prepares a transaction that the follower signs. LENS never holds
            funds, keys or trading permissions.
          </p>
          <p>
            Around that core sit three tools that work with or without copy trading: <strong>LENS Risk</strong> (account-wide limits with pause and stop
            controls), <strong>LENS Exit</strong> (take profit, stop loss, trailing and staged exits) and <strong>LENS Intent</strong> (price-triggered, scheduled
            and recurring trades). Creators earn <strong>0.7% of the profit their followers realize</strong> above a high-water mark, and LENS earns 0.3%. Nothing
            is charged on buys, deposits or losses. There is no LENS token.
          </p>
        </Section>

        <Section id="problem" title="1. The problem">
          <h3>Track records can’t be checked</h3>
          <p>
            A PnL screenshot shows one wallet, one moment and one chosen trade. It can’t show the losing trades, the wallet that was abandoned, or whether the
            wallet belongs to the person posting it. Leaderboards that rank by total profit reward luck, size and survivorship, and say nothing about how much
            risk was taken to get there.
          </p>
          <h3>Following a trader usually means giving up control</h3>
          <p>
            Copy-trading products tend to work in one of three ways: you deposit into a pooled vault someone else controls, you give a bot your private key,
            or you approve a delegate that can move your tokens. Each one trades away the main property that makes self-custody worth having.
          </p>
          <h3>Risk tools are an afterthought</h3>
          <p>
            Most traders on Solana manage risk by hand: watching charts for a stop, remembering how much is already in one token, deciding mid-drawdown whether
            to stop. Copying someone else makes this harder, because the trades arrive on their schedule, not yours.
          </p>
        </Section>

        <Section id="principles" title="2. Design principles">
          <ol>
            <li><strong>Self-custody, always.</strong> LENS never asks for, receives or stores a seed phrase or private key. Signing in signs a message, not a transaction.</li>
            <li><strong>The chain is the source of truth.</strong> Records come from on-chain transactions of wallets whose owners opted in. Data that can’t be verified or priced is labelled and excluded, never estimated.</li>
            <li><strong>One methodology, in the open.</strong> The same tested code computes every number shown, and the method is published.</li>
            <li><strong>Profit is not the ranking.</strong> Strategies are compared on consistency, drawdown, track-record length and sample size, with a risk level beside every record.</li>
            <li><strong>The follower’s limits win.</strong> A copied trade happens only if it fits every limit the follower set. When it doesn’t, it is skipped with a reason, never rounded up.</li>
            <li><strong>Honest about what is off-chain.</strong> Detection, sizing and risk checks run on LENS servers. Calling that “on-chain” to sound more decentralized would be false, so we don’t.</li>
            <li><strong>Spot only.</strong> Solana spot tokens through existing liquidity. No leverage, perpetuals, margin, lending, pooled funds or cross-chain trading.</li>
            <li><strong>Earned when followers earn.</strong> The only fees are a share of realized profit, charged once.</li>
          </ol>
        </Section>

        <Section id="overview" title="3. How LENS works">
          <ol className="!list-none !pl-0 grid gap-3 sm:grid-cols-2">
            {FLOW.map(([t, d], i) => (
              <li key={t} className="!pl-0 rounded-xl border border-line bg-surface p-4">
                <div className="flex items-baseline gap-2">
                  <span className="num text-xs text-faint">{String(i + 1).padStart(2, '0')}</span>
                  <span className="font-medium text-fg">{t}</span>
                </div>
                <p className="mt-1.5 text-[14px] leading-relaxed">{d}</p>
              </li>
            ))}
          </ol>
          <p>
            The confirmed trade is booked from the chain’s own balance changes: the follower’s position, realized profit and loss, any profit share and an audit
            entry. The follower can pause, stop or change limits at any time, and every action LENS takes on their behalf is listed in their activity log.
          </p>
        </Section>

        <Section id="records" title="4. Verified track records">
          <h3>Opt-in by signature</h3>
          <p>
            LENS only indexes wallets whose owners created a strategy and signed a Sign-In With Solana message with that wallet. A strategy can only be listed
            for the wallet that signed in, so no one can list, or collect fees on, someone else’s wallet.
          </p>
          <h3>Indexing</h3>
          <p>
            History is backfilled from Solana RPC (up to 3,000 transactions or 365 days), in resumable chunks. New activity arrives through a webhook from the
            RPC provider; the webhook is treated only as a hint, and every transaction is fetched again from the chain before it is used. All paths write
            through one idempotent step, so a duplicated or replayed delivery can’t count a trade twice.
          </p>
          <h3>What counts as a trade</h3>
          <p>LENS classifies a transaction from the wallet’s net balance change per asset, which works the same way for every DEX. A transaction is a spot swap only if:</p>
          <ul>
            <li>the wallet signed it, so tokens sent to the wallet by someone else can never look like trades;</li>
            <li>after netting network fees, account rent and dust, exactly one asset decreased and one increased;</li>
            <li>a known swap program was invoked (Jupiter, Raydium, Orca, Meteora, Phoenix, Lifinity and others).</li>
          </ul>
          <p>
            Transfers in and out are treated as deposits and withdrawals, not performance. Liquidity provision, staking, NFTs and multi-leg activity are recorded
            as unsupported and are never copied. Wrapped and native SOL are one asset.
          </p>
          <h3>Pricing</h3>
          <p>
            A swap against USDC or USDT is valued at the stablecoin amount. A swap against SOL is valued with the SOL/USD price for that minute (Pyth). A swap
            that can’t be priced reliably is excluded and counted, never guessed.
          </p>
          <h3>Metrics</h3>
          <Table
            head={['Metric', 'Definition']}
            rows={[
              ['Realized PnL', 'First-in-first-out lots in USD at execution time. Tokens that arrived by transfer have no known cost and are excluded.'],
              ['Unrealized PnL', 'Open lots marked to current prices. Lots without a current price are reported as unpriced.'],
              ['Total return', 'Time-weighted: the history is cut at every deposit, withdrawal and day end and returns are chained, so moving money in or out is not performance.'],
              ['Max drawdown', 'Largest peak-to-trough fall of the time-weighted index.'],
              ['Win rate', 'Share of closing trades with positive realized PnL.'],
              ['Holding time', 'Cost-weighted average age of lots when sold.'],
            ]}
          />
          <h3>Verification labels</h3>
          <Table
            head={['Label', 'Meaning']}
            rows={[
              ['Verified on-chain', 'Ownership proven, full history indexed, at least 98% of swaps priced.'],
              ['Partial data', 'Ownership proven, but more than 2% of swaps unpriced or more than 10% of signed transactions unsupported. Shown with a warning.'],
              ['Indexing', 'Ownership proven, history still processing. Performance hidden.'],
              ['Unverified', 'Ownership not proven. Never listed.'],
            ]}
          />
          <h3>Risk level and consistency</h3>
          <p>
            Every record carries a risk level, the highest that any rule triggers. <strong>High</strong>: max drawdown of 40% or more, one token at 60% or more of
            the portfolio, or a typical hold under 10 minutes. <strong>Medium</strong>: drawdown of 20% or more, one token at 35% or more, or fewer than 30 trades.
          </p>
          <p>Strategies are ordered by a consistency score (version 1, 0–100), not by profit:</p>
          <Formula>{`score = 100 × ( 0.35 × share of positive weeks
              + 0.25 × clamp(return ÷ max(drawdown, 5%) ÷ 3, 0, 1)
              + 0.20 × clamp(track record in days ÷ 180, 0, 1)
              + 0.20 × clamp(number of trades ÷ 200, 0, 1) )`}</Formula>
          <p>Score inputs are stored with each snapshot, so scores can be recomputed when the formula changes.</p>
        </Section>

        <Section id="mirror" title="5. Mirror: copy trading">
          <h3>Sizing</h3>
          <p>A follower chooses how copies are sized:</p>
          <Table
            head={['Model', 'Buy size']}
            rows={[
              ['Proportional (default)', 'creator’s trade ÷ creator’s portfolio × your allocation'],
              ['Fixed amount', 'a set USD amount per copied buy'],
              ['Fixed percentage', 'a set share of your allocation per copied buy'],
            ]}
          />
          <p>
            The result is then capped, in order, by the follower’s maximum per trade, their available balance and their per-token exposure limit. If it ends
            below their minimum, the copy is skipped. <strong>Example:</strong> a creator with a $10,000 portfolio buys $1,000 of a token (10%). A follower who
            allocated $500 gets a $50 buy; with a $40 maximum per trade, they buy $40.
          </p>
          <p>
            Sells mirror the share of the position the creator sold: if the creator sells half, the follower sells half of the position their copies built. A
            full exit closes the follower’s position even below their minimum, and sells are never blocked by buy-side limits.
          </p>
          <h3>Per-follow limits</h3>
          <p>
            Each follow has its own maximum and minimum trade, daily loss limit, per-token exposure cap, slippage limit, minimum token liquidity, drawdown
            auto-pause and maximum signal age. A signal older than the follower’s limit is skipped rather than chased at a worse price.
          </p>
          <h3>Assisted execution</h3>
          <ol>
            <li><strong>Detect.</strong> The creator’s confirmed swap becomes a signal, once.</li>
            <li><strong>Prepare.</strong> LENS sizes the copy, checks the follower’s limits, gets a route from Jupiter, rejects it if the price impact is above the follower’s slippage limit, checks the limits again with the quote, and simulates the transaction.</li>
            <li><strong>Sign.</strong> The follower reviews the trade, including minimum output and any fee, and signs in their wallet within five minutes.</li>
            <li><strong>Verify and send.</strong> LENS refuses a signed transaction that differs from the prepared one in anything but the wallet’s network-fee setting, then broadcasts it.</li>
            <li><strong>Book.</strong> The confirmed result is read from the chain and recorded.</li>
          </ol>
          <Note>
            Today every trade is signed by the follower. Copies are therefore only made while the follower can sign, and a follower who is away misses them.
            Unattended execution needs an on-chain program and an external audit first (see section 11).
          </Note>
        </Section>

        <Section id="controls" title="6. Risk, Exit and Intent">
          <p>
            These tools share one execution engine with Mirror and work without following anyone. Every trade they create goes through the same preparation,
            risk checks and signing as a copied trade.
          </p>
          <h3>LENS Risk</h3>
          <p>Account-wide limits, in named profiles, each rule switched on or off:</p>
          <ul>
            <li>maximum trade size, daily loss limit, maximum share of trading capital in open positions, maximum share in any single token;</li>
            <li>maximum slippage, minimum token liquidity, and a drawdown limit measured from the account’s peak.</li>
          </ul>
          <p>
            Buys must pass every enabled rule; sells are checked for slippage only, so a stop loss is never blocked by a size limit. Hitting the daily loss or
            drawdown limit pauses trading automatically. <strong>Pause</strong> stops new buys from Mirror and Intent while exits keep running (configurable).{' '}
            <strong>Stop all</strong> cancels everything waiting for a signature and pauses every follow. Closing a position by hand is always allowed. Every
            block, pause and resume is written to a risk log.
          </p>
          <h3>LENS Exit</h3>
          <Table
            head={['Rule', 'Behaviour']}
            rows={[
              ['Take profit', 'Sell a chosen share when the price reaches a target (price or % gain).'],
              ['Stop loss', 'Sell a chosen share when the price falls to a level.'],
              ['Trailing stop', 'Follow the highest price since activation and sell when it falls a set % from that high.'],
              ['Partial take profit', 'A ladder of targets, each selling part of the position.'],
              ['Gradual exit', 'Sell in equal slices at a fixed interval.'],
            ]}
          />
          <p>
            Rules work on mirrored positions, positions bought through intents, and tokens already in the wallet that the user starts tracking with their own
            entry price (labelled self-reported). When a position closes, its other rules are cancelled.
          </p>
          <h3>LENS Intent</h3>
          <p>
            A buy or sell that waits for a condition: a price above or below a level, a time, or a daily, weekly or monthly schedule. Optional extra conditions
            (price band, minimum liquidity) and an expiry can be added. Each intent is reviewed before it is created and can be edited or cancelled.
          </p>
          <h3>Reliability</h3>
          <p>
            A monitor checks rules and intents every minute on a schedule, and more often while the dashboard is open. Each trigger can create at most one live
            trade. A failed or unsigned trade re-arms the rule; after three such attempts it stops and the user is notified. A rule is never marked done until its
            trade is confirmed on-chain.
          </p>
        </Section>

        <Section id="economics" title="7. Economics">
          <h3>Profit share</h3>
          <p>
            When a copied sell realizes profit, <strong>0.7% of that profit goes to the strategy creator and 0.3% to LENS</strong>. That is the only fee LENS
            charges. Solana network fees and DEX route fees still apply and are shown before signing.
          </p>
          <ul>
            <li><strong>Realized profit only.</strong> Buys, deposits, allocations and losing trades are never charged.</li>
            <li><strong>High-water mark.</strong> Each follow tracks its cumulative realized profit. A fee is due only on the part above the previous charged peak, so the same profit is never charged twice and losses must be recovered first.</li>
            <li><strong>Conservative base.</strong> Profit is measured with the trade’s guaranteed minimum output and the average cost of the tokens sold, so slippage can’t make anyone overpay.</li>
            <li><strong>In the same transaction.</strong> The two payments are transfers inside the sell the follower signs, visible in their wallet before they approve. LENS refuses a signed transaction that drops or changes them.</li>
            <li><strong>Locked terms.</strong> Rates and payout wallets are fixed on the follow when it starts and can’t be raised for that follow.</li>
            <li><strong>Not charged</strong> on intents, manual trades on own positions, or exits on positions that weren’t mirrored.</li>
          </ul>
          <h3>Worked example</h3>
          <Table
            head={['Closed copied trade', 'Cumulative profit', 'Charged peak', 'Fee base', 'Creator 0.7%', 'LENS 0.3%']}
            num={[1, 2, 3, 4, 5]}
            rows={[
              ['Sell A: +$40', '$40', '$0 → $40', '$40', '$0.28', '$0.12'],
              ['Sell B: −$15', '$25', '$40', '—', '—', '—'],
              ['Sell C: +$30', '$55', '$40 → $55', '$15', '$0.105', '$0.045'],
            ]}
          />
          <p>After sell B, nothing is charged until the follower is back above $40 of cumulative profit; sell C is charged only on the $15 above that peak.</p>
          <h3>Later revenue</h3>
          <p>Optional creator subscriptions, premium analytics and API access may be added later. None is built today, and any new fee would be shown before a follower agrees to it.</p>
        </Section>

        <Section id="creators" title="8. For creators">
          <p>
            A creator lists the wallet they trade from, and their verified record builds from its history. Followers pay the creator directly, inside their own
            transactions, so there is no balance to withdraw from LENS and nothing for LENS to hold.
          </p>
          <p>
            The creator dashboard shows followers over time, profit share received per day, week or month, and each follower’s status, trades copied, realized
            profit on closed copied trades and payments. Followers’ allocations and limits stay private.
          </p>
          <p>
            The incentive is aligned by construction: a creator earns only when followers realize profit above their previous peak. Trading that makes
            followers lose earns nothing.
          </p>
        </Section>

        <Section id="security" title="9. Security model">
          <ul>
            <li><strong>No keys, ever.</strong> LENS has no access to seed phrases or private keys and no mechanism to request them.</li>
            <li><strong>Sign-in proves ownership only.</strong> A single-use, domain-bound, five-minute message signature; it cannot move funds or grant permission.</li>
            <li><strong>No standing permission.</strong> Every trade is a transaction the user signs. LENS holds no token approvals or delegations over user wallets.</li>
            <li><strong>Prepared means exact.</strong> A signed transaction is accepted only if it matches the prepared plan, so an altered route or a dropped fee transfer is refused.</li>
            <li><strong>Approvals check.</strong> The Risk page lists token approvals other applications hold on the wallet and lets the user revoke them; LENS only sends revoke-only transactions for this.</li>
            <li><strong>Server hygiene.</strong> HttpOnly session cookies, same-origin checks on every state change, scoped access so users only touch their own records, secret-protected scheduled jobs and webhooks, and secrets kept out of the browser and the repository.</li>
          </ul>
          <Note>
            The off-chain components, including the profit-share calculation, have been reviewed internally but <strong>not externally audited</strong>.
          </Note>
        </Section>

        <Section id="architecture" title="10. Architecture">
          <Table
            head={['Layer', 'What it does']}
            rows={[
              ['Web app (Next.js, Vercel)', 'Interface, sign-in, APIs, transaction preparation and verification. Holds no trading keys.'],
              ['Domain engine (@lens/core)', 'Pure, tested code for classification, PnL, returns, risk, scoring, sizing, fees, exits and intents. The same code produces every number.'],
              ['Database (PostgreSQL)', 'Source of truth and job queue; unique constraints make every ingest and trigger idempotent.'],
              ['Data providers', 'Solana RPC and webhooks (Helius), routes, prices and token data (Jupiter), historical SOL prices (Pyth).'],
              ['Scheduler', 'A database job calls the monitor every minute; a daily job re-syncs indexing.'],
            ]}
          />
          <h3>What runs where</h3>
          <Table
            head={['Off-chain, on LENS servers', 'On-chain']}
            rows={[
              [
                'Indexing, classification, pricing, metrics, signal detection, sizing, risk checks, rule monitoring, quoting, simulation, fee calculation.',
                'The swap itself (routed through existing Solana DEXs) and the profit-share transfers, in one transaction signed by the user’s wallet.',
              ],
            ]}
          />
          <p>There is no LENS on-chain program today. A Solana program cannot watch wallets, so detection will stay off-chain even after one exists.</p>
        </Section>

        <Section id="roadmap" title="11. Status and roadmap">
          <Table
            head={['Area', 'Status']}
            rows={[
              ['Verified records, marketplace, creator listing', 'Built'],
              ['Mirror with assisted signing, profit share', 'Built'],
              ['LENS Risk, Exit and Intent', 'Built'],
              ['Creator analytics', 'Built'],
              ['Validation with real wallets on mainnet', 'In progress'],
              ['Out-of-app alerts (e.g. Telegram), rate limiting', 'Next'],
              ['Private beta with capped access', 'Next'],
              ['Copy Account program (devnet), then external audit', 'Planned'],
              ['Automated mode on mainnet', 'Only after an external audit'],
            ]}
          />
          <h3>Automated mode, as designed</h3>
          <p>
            Unattended copying will use a program-owned Copy Account per follower per strategy, never a pooled vault. An executor could only swap inside that
            account, within the follower’s on-chain limits (per-trade and daily caps, slippage, token lists), through allow-listed swap programs, and the output
            must stay in the account. Withdraw, pause, revoke and close belong to the follower alone and keep working even if LENS or the protocol is paused. It
            will not reach mainnet before an external audit.
          </p>
          <p>The roadmap is ordered, not dated. Items move when they are built and tested, not on a schedule.</p>
        </Section>

        <Section id="token" title="12. Token">
          <Note>
            <strong>There is no LENS token</strong>, and none is part of this build. LENS works and earns without one. A token would only be considered after
            real usage, creators and revenue exist, and only for a concrete use. Anyone selling a LENS token today is not LENS.
          </Note>
        </Section>

        <Section id="risks" title="13. Limitations and risks">
          <ul>
            <li><strong>Copy trading can lose money.</strong> You can lose some or all of what you allocate. Copies execute after the creator’s trade, usually at a different price, and thin liquidity, latency and slippage can make results materially worse.</li>
            <li><strong>Assisted signing has gaps.</strong> A stop loss or copy only happens if you sign it in time. If you are away, it doesn’t.</li>
            <li><strong>Off-chain and unaudited.</strong> Detection, risk checks and the fee calculation run on LENS servers and have not been externally audited.</li>
            <li><strong>Data limits.</strong> Some swaps can’t be priced, some transactions can’t be classified, and tokens received by transfer have no cost basis. These are excluded and counted, which can make a record incomplete.</li>
            <li><strong>Infrastructure dependency.</strong> LENS relies on Solana, its RPC provider, Jupiter and Pyth. An outage can delay or skip signals and triggers.</li>
            <li><strong>Token risk.</strong> Tokens can lose liquidity, become untradeable or behave maliciously. Liquidity checks reduce this risk; they don’t remove it.</li>
            <li><strong>Risk controls aren’t guarantees.</strong> They limit specific failure modes. They do not prevent losses.</li>
            <li><strong>Regulation.</strong> Copy trading and performance fees may be regulated where you live. You are responsible for using LENS lawfully.</li>
          </ul>
        </Section>

        <Section id="disclaimer" title="Disclaimer">
          <p>
            This document is for information only. It describes software and is not investment, legal or tax advice, an offer or solicitation to buy or sell
            any asset, or a promise of any return. Past performance, including verified on-chain performance, does not predict future results. LENS does not
            manage pooled funds or hold user assets. Features described as planned may change or not be built. Version {VERSION}, {DATE}.
          </p>
        </Section>
      </article>
    </div>
  );
}
