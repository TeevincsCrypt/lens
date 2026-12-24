import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Methodology' };

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 border-t border-line py-12">
      <h2 className="font-display text-[28px] font-medium leading-tight">{title}</h2>
      <div className="mt-5 space-y-4 text-[15px] leading-[1.7] text-muted [&_strong]:font-medium [&_strong]:text-fg">{children}</div>
    </section>
  );
}

const TOC = [
  ['what-counts', 'What counts as a trade'], ['pnl', 'PnL and returns'], ['verification', 'Verification labels'],
  ['risk-level', 'Risk level & consistency'], ['sizing', 'How copy sizing works'], ['profit-share', 'Profit share'], ['security', 'Security model'], ['risk', 'Risk disclosure'],
] as const;

export default function MethodologyPage() {
  return (
    <div className="mx-auto grid max-w-6xl gap-12 px-4 pb-10 pt-14 sm:px-6 lg:grid-cols-[210px_1fr]">
      <nav className="hidden lg:block" aria-label="On this page">
        <div className="sticky top-28">
        <div className="eyebrow">On this page</div>
        <ul className="mt-4 space-y-2.5 border-l border-line pl-4 text-[13px]">
          {TOC.map(([id, t]) => (
            <li key={id}><a href={`#${id}`} className="text-muted hover:text-fg">{t}</a></li>
          ))}
        </ul>
        </div>
      </nav>
      <div className="max-w-3xl">
        <div className="eyebrow">Trust</div>
        <h1 className="font-display mt-4 text-[clamp(34px,4.4vw,52px)] font-medium leading-[1.02]">Methodology</h1>
        <p className="mb-10 mt-4 text-[15px] leading-relaxed text-muted">How LENS turns on-chain activity into the numbers you see, and what it deliberately leaves out.</p>

        <Section id="what-counts" title="What counts as a trade">
          <p>LENS indexes only wallets whose owners have <strong>opted in by signing a message</strong>. For each transaction, it computes what the wallet actually gave and received from the transaction&apos;s balance changes, independent of which DEX was used.</p>
          <p>A transaction is a <strong>spot swap</strong> only if the wallet signed it, exactly one asset decreased and one increased, and a known swap program (Jupiter, Raydium, Orca, Meteora and others) was invoked. Transfers, LP deposits, staking and multi-leg activity are recorded as unsupported and are never copied.</p>
          <p>Network fees and refundable account rent are netted out. Wrapped and native SOL are treated as one asset.</p>
        </Section>

        <Section id="pnl" title="PnL and returns">
          <p><strong>Realized PnL</strong> uses first-in-first-out lots: each sell is matched against the oldest open buys, in USD at execution time. <strong>Unrealized PnL</strong> marks remaining lots to current prices.</p>
          <p><strong>Total return is time-weighted.</strong> Deposits and withdrawals don&apos;t count as performance: the history is split at every external transfer, and returns are chained across those periods. Total return covers the whole tracked portfolio, including SOL and stablecoin balances.</p>
          <p><strong>Win rate</strong> is the share of closing trades with positive realized PnL. <strong>Max drawdown</strong> is the largest peak-to-trough fall of the time-weighted index.</p>
          <p>Swaps that can&apos;t be priced are excluded and counted, not estimated. Tokens that arrived by transfer have no known cost basis and are excluded from realized PnL.</p>
        </Section>

        <Section id="verification" title="Verification labels">
          <ul className="space-y-2">
            <li><strong>Verified on-chain</strong> — ownership proven by signature; full history indexed; at least 98% of swaps priced.</li>
            <li><strong>Partial data</strong> — ownership proven, but more than 2% of swaps are unpriced or more than 10% of signed transactions are unsupported. Shown with a warning.</li>
            <li><strong>Indexing</strong> — ownership proven; history still processing. Performance hidden.</li>
            <li>Wallets that haven&apos;t proven ownership are <strong>never listed</strong>.</li>
          </ul>
        </Section>

        <Section id="risk-level" title="Risk level & consistency">
          <p><strong>Risk level</strong> is the highest level any rule triggers. High: max drawdown ≥ 40%, a single token ≥ 60% of the portfolio, or a typical hold under 10 minutes. Medium: drawdown ≥ 20%, single-token exposure ≥ 35%, or fewer than 30 trades.</p>
          <p><strong>Consistency score (v1, 0–100)</strong> weights positive-week share (35%), drawdown-adjusted return capped at 3× (25%), track-record length up to 180 days (20%) and sample size up to 200 trades (20%). Profit alone never decides ranking.</p>
        </Section>

        <Section id="sizing" title="How copy sizing works">
          <p><strong>Buys — proportional (default):</strong> your trade = creator&apos;s trade ÷ creator&apos;s portfolio × your allocation. A creator with $10,000 who buys $1,000 (10%) results in a $50 buy for a $500 allocation.</p>
          <p>The result is then capped, in order, by your max per trade, your available balance and your per-token exposure limit. If it ends below your minimum, the trade is <strong>skipped — never rounded up</strong>. Fixed-amount and fixed-percentage models are also available.</p>
          <p><strong>Sells</strong> mirror the share of the position the creator sold. A full exit by the creator closes your position, even if it&apos;s below your minimum. Sells are never blocked by buy-side limits.</p>
          <p>Signals older than your max signal age are skipped rather than chased at a worse price.</p>
        </Section>

        <Section id="profit-share" title="Profit share">
          <p>When a copied <strong>sell</strong> realizes profit, <strong>0.7% of that profit goes to the strategy creator and 0.3% to LENS</strong>. Nothing else is charged by LENS: no fee on buys, on deposits, on allocation or on losing trades. Solana network fees and DEX route fees still apply and are shown before you sign.</p>
          <p><strong>High-water mark.</strong> Each follow tracks its cumulative realized copy PnL. A fee is due only on the part of that running total that rises above its previous charged peak, so the same profit is never charged twice, and after a loss nothing is charged until the loss is recovered.</p>
          <p>Profit for this purpose uses the <strong>average cost</strong> of the tokens your copies bought, and the trade&apos;s <strong>guaranteed minimum output</strong> (after your slippage limit), so the fee is computed on a conservative profit figure. Only sells into SOL, USDC or USDT carry a fee; the fee is paid in that asset.</p>
          <p>The two payments are <strong>transfers inside the same transaction you sign</strong>, to the creator&apos;s strategy wallet and to the LENS treasury. Your wallet shows them before you approve, and the dashboard shows the exact amounts and the profit they are based on. LENS refuses a signed transaction that drops or changes them.</p>
          <p>The calculation runs on LENS servers and is not enforced by an on-chain program. It has not been externally audited. Fee terms are recorded on your follow when you start following and cannot be raised on that follow.</p>
        </Section>

        <Section id="security" title="Security model">
          <p>LENS never requests, receives or stores seed phrases or private keys. Signing in signs a message, not a transaction.</p>
          <p><strong>Assisted mode</strong> (live): you sign every copied trade; LENS holds no permission over your wallet. <strong>Automated mode</strong> (after an external audit): a program-owned Copy Account per follower per strategy. The executor can only swap inside your on-chain limits through allow-listed programs, and funds can only return to your Copy Account. Withdraw, pause, revoke and close are yours alone and remain available even if the protocol is paused.</p>
          <p>Detection, sizing, quoting, simulation and the profit-share calculation run off-chain — a Solana program cannot watch wallets. In automated mode, the on-chain program will enforce permissions and limits.</p>
        </Section>

        <Section id="risk" title="Risk disclosure">
          <p>Copy trading is risky. You can lose some or all of the capital you allocate. Followers trade after the creator, usually at a different price; thin liquidity, latency and slippage can make results materially worse. Tokens can become illiquid or untradeable.</p>
          <p>Past performance, including verified on-chain performance, does not predict future results. Risk controls limit specific failure modes and are not guarantees. LENS does not provide investment advice and does not operate pooled funds.</p>
        </Section>
      </div>
    </div>
  );
}
