'use client';

import { useEffect, useRef, useState } from 'react';
import { cx } from '../ui';

/**
 * An animated walkthrough of one copy: the creator's swap is detected, LENS
 * classifies and sizes it, the follower's limits are checked one by one, and the
 * trade lands in the follower's wallet to sign. It alternates a copied run with a
 * skipped one, because skipping is part of the product. Amounts are illustrative.
 */

type Check = { label: string; detail: string; pass: boolean };
type Scenario = {
  swap: { from: string; to: string; amount: string; venue: string; share: string };
  sized: string;
  checks: Check[];
  outcome: { ok: boolean; title: string; body: string };
};

const SCENARIOS: Scenario[] = [
  {
    swap: { from: 'USDC', to: 'TIDE', amount: '4,800 USDC', venue: 'Jupiter', share: '6%' },
    sized: '$60 of your $1,000',
    checks: [
      { label: 'Max per trade', detail: '$60 ≤ $100', pass: true },
      { label: 'Token exposure', detail: '6% ≤ 25%', pass: true },
      { label: 'Slippage quote', detail: '0.4% ≤ 1.0%', pass: true },
      { label: 'Daily loss', detail: 'Within limit', pass: true },
    ],
    outcome: { ok: true, title: 'Ready to sign', body: 'Buy $60 of TIDE. You approve it in your wallet.' },
  },
  {
    swap: { from: 'USDC', to: 'FERN', amount: '12,000 USDC', venue: 'Raydium', share: '15%' },
    sized: '$150 → capped at $100',
    checks: [
      { label: 'Max per trade', detail: 'Capped to $100', pass: true },
      { label: 'Token exposure', detail: '31% > 25%', pass: false },
      { label: 'Slippage quote', detail: 'Not reached', pass: false },
      { label: 'Daily loss', detail: 'Not reached', pass: false },
    ],
    outcome: { ok: false, title: 'Copy skipped', body: 'Would exceed your 25% token exposure cap. Nothing was traded.' },
  },
];

// Phases: 0 idle · 1 swap detected · 2 sized · 3..6 checks · 7 outcome
const LAST = 7;
const TICK = 900;

export function CopyFlow() {
  const [run, setRun] = useState(0);
  const [phase, setPhase] = useState(0);
  const [visible, setVisible] = useState(false);
  const [reduced, setReduced] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const sc = SCENARIOS[run % SCENARIOS.length]!;

  // Where the run stops: after the first failed check, jump straight to the outcome.
  const failAt = sc.checks.findIndex((c) => !c.pass);

  useEffect(() => {
    setReduced(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (reduced) {
      setPhase(LAST);
      return;
    }
    if (!visible) return;
    const atOutcome = phase === LAST;
    const t = setTimeout(
      () => {
        if (atOutcome) {
          setPhase(0);
          setRun((r) => r + 1);
          return;
        }
        // a failed check short-circuits the remaining ones
        if (failAt >= 0 && phase === 3 + failAt) return setPhase(LAST);
        setPhase((p) => p + 1);
      },
      atOutcome ? 3200 : phase === 0 ? 500 : TICK,
    );
    return () => clearTimeout(t);
  }, [phase, visible, reduced, failAt]);

  const checkState = (i: number): 'wait' | 'pass' | 'fail' | 'skip' => {
    if (failAt >= 0 && i > failAt) return phase >= LAST ? 'skip' : 'wait';
    if (phase >= 3 + i) return sc.checks[i]!.pass ? 'pass' : 'fail';
    return 'wait';
  };

  const nodes = [
    { k: 'creator', title: 'Creator wallet', on: phase >= 1 },
    { k: 'lens', title: 'LENS', on: phase >= 2 },
    { k: 'limits', title: 'Your limits', on: phase >= 3 },
    { k: 'you', title: 'Your wallet', on: phase >= LAST },
  ];

  return (
    <div ref={ref} className="relative">
      {/* run selector: shows which scenario is playing and lets you switch */}
      <div className="mb-8 flex flex-wrap items-center justify-center gap-2" role="tablist" aria-label="Walkthrough">
        {SCENARIOS.map((s, i) => (
          <button
            key={i}
            role="tab"
            aria-selected={run % SCENARIOS.length === i}
            onClick={() => {
              setRun(i);
              setPhase(0);
            }}
            className={cx(
              'rounded-full border px-3.5 py-1.5 text-xs transition-colors',
              run % SCENARIOS.length === i ? 'border-accent/60 bg-accent/15 text-fg' : 'border-line text-muted hover:text-fg',
            )}
          >
            {s.outcome.ok ? 'A trade gets copied' : 'A trade gets skipped'}
          </button>
        ))}
      </div>

      <div className="grid gap-3 lg:grid-cols-[1fr_44px_1fr_44px_1fr_44px_1fr] lg:gap-0">
        {nodes.map((n, i) => (
          <FlowPiece key={n.k} index={i} active={i < 3 ? nodes[i + 1]!.on : false} last={i === nodes.length - 1}>
            <Node title={n.title} on={n.on} step={i + 1} tone={i === 3 && phase >= LAST ? (sc.outcome.ok ? 'ok' : 'warn') : 'brand'}>
              {i === 0 && (
                <div className={cx('transition-all duration-500', phase >= 1 ? 'opacity-100' : 'translate-y-1 opacity-30')}>
                  <div className="text-[11px] text-faint">Spot swap on {sc.swap.venue}</div>
                  <div className="num mt-1.5 text-sm font-medium">
                    {sc.swap.amount} <span className="text-faint">→</span> {sc.swap.to}
                  </div>
                  <div className="mt-3 flex items-center gap-2 text-[11px] text-muted">
                    <span className="relative flex size-2">
                      {phase === 1 && <span className="pulse-ring absolute inset-0 rounded-full bg-accent" />}
                      <span className="relative size-2 rounded-full bg-accent" />
                    </span>
                    {sc.swap.share} of their portfolio
                  </div>
                </div>
              )}
              {i === 1 && (
                <div className={cx('space-y-2 text-[11px] transition-all duration-500', phase >= 2 ? 'opacity-100' : 'translate-y-1 opacity-30')}>
                  <Row k="Classified" v="Spot swap" />
                  <Row k="Priced at" v="trade time" />
                  <Row k="Sized" v={sc.sized} strong />
                </div>
              )}
              {i === 2 && (
                <ul className="space-y-1.5 text-[11px]">
                  {sc.checks.map((c, ci) => {
                    const st = checkState(ci);
                    return (
                      <li key={c.label} className={cx('flex items-center gap-2 transition-opacity duration-300', st === 'wait' || st === 'skip' ? 'opacity-35' : 'opacity-100')}>
                        <CheckIcon state={st} />
                        <span className="text-muted">{c.label}</span>
                        <span className={cx('num ml-auto', st === 'fail' ? 'text-down' : 'text-fg')}>{st === 'wait' ? '…' : c.detail}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
              {i === 3 && (
                <div className={cx('transition-all duration-500', phase >= LAST ? 'opacity-100' : 'translate-y-1 opacity-30')}>
                  <div className={cx('text-sm font-medium', phase >= LAST && (sc.outcome.ok ? 'text-up' : 'text-warn'))}>
                    {phase >= LAST ? sc.outcome.title : 'Waiting'}
                  </div>
                  <p className="mt-1.5 text-[11px] leading-snug text-muted">{phase >= LAST ? sc.outcome.body : 'Nothing reaches your wallet until every check passes.'}</p>
                  {/* same height either way, so the section never jumps between runs */}
                  <div
                    className={cx(
                      'mt-3 flex h-8 items-center justify-center rounded-lg text-xs font-medium transition-all duration-500',
                      phase < LAST
                        ? 'bg-surface-3 text-faint'
                        : sc.outcome.ok
                          ? 'bg-brand text-white shadow-[0_0_0_4px_rgb(143_123_255/0.25)]'
                          : 'border border-warn/40 text-warn',
                    )}
                  >
                    {sc.outcome.ok || phase < LAST ? 'Approve in wallet' : 'Logged in your activity'}
                  </div>
                </div>
              )}
            </Node>
          </FlowPiece>
        ))}
      </div>
      <p className="mt-8 text-center text-[11px] text-faint">Illustrative walkthrough. Tokens, amounts and limits are examples, not trading records.</p>
    </div>
  );
}

function FlowPiece({ children, index, active, last }: { children: React.ReactNode; index: number; active: boolean; last: boolean }) {
  return (
    <>
      {children}
      {!last && <Connector active={active} key={`c${index}`} />}
    </>
  );
}

/** A beam between two nodes; a light pulse travels along it when the next node activates. */
function Connector({ active }: { active: boolean }) {
  return (
    <div className="relative flex h-6 items-center justify-center lg:h-auto" aria-hidden>
      <div className="relative h-full w-px overflow-hidden bg-line lg:h-px lg:w-full">
        <div className={cx('absolute inset-0 bg-gradient-to-b from-accent to-accent/40 transition-transform duration-700 lg:bg-gradient-to-r', active ? 'scale-100' : 'scale-0', 'origin-top lg:origin-left')} />
        {active && <span className="beam absolute size-1.5 rounded-full bg-white shadow-[0_0_12px_3px_rgb(143_123_255)]" />}
      </div>
    </div>
  );
}

function Node({ title, step, on, tone, children }: { title: string; step: number; on: boolean; tone: 'brand' | 'ok' | 'warn'; children: React.ReactNode }) {
  return (
    <div
      className={cx(
        'relative rounded-2xl border bg-surface/70 p-4 backdrop-blur transition-all duration-500',
        on ? 'border-accent/50 shadow-[0_0_0_1px_rgb(143_123_255/0.15),0_20px_50px_-20px_rgb(91_63_243/0.7)]' : 'border-line',
        tone === 'ok' && 'border-up/50',
        tone === 'warn' && 'border-warn/50',
      )}
    >
      <div className="mb-3 flex items-center gap-2">
        <span className={cx('flex size-5 items-center justify-center rounded-full text-[10px] font-medium transition-colors', on ? 'bg-accent text-night' : 'bg-surface-3 text-faint')}>{step}</span>
        <span className="text-xs font-medium">{title}</span>
      </div>
      {children}
    </div>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-faint">{k}</span>
      <span className={cx('num', strong ? 'font-medium text-fg' : 'text-muted')}>{v}</span>
    </div>
  );
}

function CheckIcon({ state }: { state: 'wait' | 'pass' | 'fail' | 'skip' }) {
  if (state === 'pass')
    return (
      <span className="flex size-3.5 items-center justify-center rounded-full bg-up/20 text-up">
        <svg viewBox="0 0 12 12" className="size-2.5" aria-label="Passed"><path d="M2.5 6.2 5 8.5l4.5-5" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>
    );
  if (state === 'fail')
    return (
      <span className="flex size-3.5 items-center justify-center rounded-full bg-down/20 text-down">
        <svg viewBox="0 0 12 12" className="size-2.5" aria-label="Failed"><path d="M3.5 3.5l5 5m0-5-5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
      </span>
    );
  return <span className="size-3.5 rounded-full border border-line-strong" aria-hidden />;
}
