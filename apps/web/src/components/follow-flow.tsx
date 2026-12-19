'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useWallet } from '@solana/wallet-adapter-react';
import { DEFAULT_RISK_SETTINGS, sizeBuy, type SizingModel } from '@lens/core';
import { usd } from '@/lib/format';
import { ConnectButton } from './wallet/connect-button';
import { Card, buttonPrimary, buttonSecondary, cx } from './ui';

interface Props {
  strategy: { slug: string; name: string; creatorName: string; isDemo: boolean; typicalTradePct: number | null };
}

const STEPS = ['Allocation', 'Limits', 'Permissions', 'Review'] as const;

function NumberField(props: {
  label: string; help: string; value: number; onChange: (n: number) => void; prefix?: string; suffix?: string; min?: number; max?: number; step?: number;
}) {
  return (
    <label className="block">
      <span className="text-sm">{props.label}</span>
      <span className="mt-0.5 block text-xs text-faint">{props.help}</span>
      <span className="mt-2 flex h-10 items-center rounded-lg border border-line bg-surface-2 px-3 focus-within:border-line-strong">
        {props.prefix && <span className="mr-1 text-muted">{props.prefix}</span>}
        <input
          type="number"
          inputMode="decimal"
          className="num w-full bg-transparent outline-none"
          value={Number.isFinite(props.value) ? props.value : ''}
          min={props.min}
          max={props.max}
          step={props.step ?? 1}
          onChange={(e) => props.onChange(Number(e.target.value))}
        />
        {props.suffix && <span className="ml-1 text-muted">{props.suffix}</span>}
      </span>
    </label>
  );
}

export function FollowFlow({ strategy }: Props) {
  const { publicKey } = useWallet();
  const [step, setStep] = useState(0);
  const [allocation, setAllocation] = useState(500);
  const [model, setModel] = useState<SizingModel['kind']>('proportional');
  const [fixedUsd, setFixedUsd] = useState(25);
  const [fixedPct, setFixedPct] = useState(5);
  const [maxTrade, setMaxTrade] = useState(100);
  const [minTrade, setMinTrade] = useState(DEFAULT_RISK_SETTINGS.minTradeUsd);
  const [exposurePct, setExposurePct] = useState(DEFAULT_RISK_SETTINGS.maxTokenExposurePct * 100);
  const [slippageBps, setSlippageBps] = useState(DEFAULT_RISK_SETTINGS.maxSlippageBps);
  const [dailyLoss, setDailyLoss] = useState(50);
  const [drawdownPct, setDrawdownPct] = useState((DEFAULT_RISK_SETTINGS.maxDrawdownPct ?? 0.3) * 100);
  const [signalAge, setSignalAge] = useState(DEFAULT_RISK_SETTINGS.maxSignalAgeSeconds);
  const [minLiquidity, setMinLiquidity] = useState(DEFAULT_RISK_SETTINGS.minLiquidityUsd);
  const [ack, setAck] = useState(false);

  const sizingModel: SizingModel =
    model === 'proportional' ? { kind: 'proportional' } : model === 'fixed_amount' ? { kind: 'fixed_amount', usd: fixedUsd } : { kind: 'fixed_pct', pct: fixedPct / 100 };

  // Live preview: what the real sizing engine would do for representative creator trades.
  const examples = useMemo(() => {
    const pcts = [0.02, 0.1, strategy.typicalTradePct ?? 0.15, 0.4].filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
    return pcts.map((p) => ({
      p,
      r: sizeBuy(
        { creatorTradeUsd: 10_000 * p, creatorPortfolioUsd: 10_000 },
        {
          allocationUsd: allocation,
          model: sizingModel,
          maxTradeUsd: maxTrade,
          minTradeUsd: minTrade,
          maxTokenExposurePct: exposurePct / 100,
          availableQuoteUsd: allocation,
          currentTokenExposureUsd: 0,
        },
      ),
    }));
  }, [allocation, sizingModel, maxTrade, minTrade, exposurePct, strategy.typicalTradePct]);

  const errors: string[] = [];
  if (!(allocation >= 10)) errors.push('Allocate at least $10.');
  if (!(maxTrade > 0)) errors.push('Max per trade must be above $0.');
  if (minTrade > maxTrade) errors.push('Minimum trade cannot exceed maximum trade.');
  if (!(exposurePct > 0 && exposurePct <= 100)) errors.push('Token exposure must be between 1% and 100%.');
  if (!(slippageBps >= 1 && slippageBps <= 5000)) errors.push('Slippage must be between 1 and 5000 bps.');
  if (model === 'fixed_pct' && !(fixedPct > 0 && fixedPct <= 100)) errors.push('Fixed % must be between 0 and 100.');

  const reasonText: Record<string, string> = {
    below_minimum: 'skipped — below your minimum',
    exposure_limit_reached: 'skipped — token exposure limit',
    insufficient_balance: 'skipped — insufficient balance',
    creator_portfolio_unknown: 'skipped — creator portfolio unknown',
    invalid_settings: 'invalid settings',
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <Card className="p-6">
        <ol className="flex flex-wrap gap-2 text-xs" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button
                onClick={() => i <= step && setStep(i)}
                className={cx('rounded-full border px-3 py-1', i === step ? 'border-fg text-fg' : i < step ? 'border-line text-muted hover:text-fg' : 'border-line text-faint')}
                aria-current={i === step ? 'step' : undefined}
              >
                {i + 1}. {s}
              </button>
            </li>
          ))}
        </ol>

        {step === 0 && (
          <div className="mt-6 space-y-6">
            <NumberField label="Capital to allocate" help="Funds stay in your wallet (assisted mode) or your own Copy Account (automated mode). Never pooled." value={allocation} onChange={setAllocation} prefix="$" min={10} />
            <fieldset>
              <legend className="text-sm">Sizing model</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {([
                  ['proportional', 'Proportional', 'Same share of capital as the creator'],
                  ['fixed_amount', 'Fixed amount', 'Same USD amount every buy'],
                  ['fixed_pct', 'Fixed %', 'Same % of your allocation every buy'],
                ] as const).map(([id, t, d]) => (
                  <label key={id} className={cx('cursor-pointer rounded-lg border p-3 text-sm', model === id ? 'border-fg bg-surface-2' : 'border-line hover:border-line-strong')}>
                    <input type="radio" name="model" className="sr-only" checked={model === id} onChange={() => setModel(id)} />
                    <div className="font-medium">{t}</div>
                    <div className="mt-0.5 text-xs text-muted">{d}</div>
                  </label>
                ))}
              </div>
            </fieldset>
            {model === 'fixed_amount' && <NumberField label="Amount per buy" help="Capped by your limits." value={fixedUsd} onChange={setFixedUsd} prefix="$" />}
            {model === 'fixed_pct' && <NumberField label="% of allocation per buy" help="Capped by your limits." value={fixedPct} onChange={setFixedPct} suffix="%" />}
            <p className="text-xs leading-relaxed text-faint">
              Sells mirror the share of the position the creator sold: if they sell 50% of a token, you sell 50% of yours.
            </p>
          </div>
        )}

        {step === 1 && (
          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <NumberField label="Max per trade" help="Upper bound for any single copied buy." value={maxTrade} onChange={setMaxTrade} prefix="$" />
            <NumberField label="Min per trade" help="Smaller trades are skipped, never rounded up." value={minTrade} onChange={setMinTrade} prefix="$" />
            <NumberField label="Max exposure to one token" help="Share of your allocation in any single token." value={exposurePct} onChange={setExposurePct} suffix="%" />
            <NumberField label="Max slippage / price impact" help="Quotes above this are skipped; on-chain min-out enforces it." value={slippageBps} onChange={setSlippageBps} suffix="bps" />
            <NumberField label="Max daily loss" help="New buys pause for the day once realized losses reach this." value={dailyLoss} onChange={setDailyLoss} prefix="$" />
            <NumberField label="Pause at drawdown" help="Following auto-pauses if your copy portfolio falls this far from its peak." value={drawdownPct} onChange={setDrawdownPct} suffix="%" />
            <NumberField label="Max signal age" help="Trades detected later than this are skipped, never chased." value={signalAge} onChange={setSignalAge} suffix="sec" />
            <NumberField label="Minimum token liquidity" help="Tokens with thinner liquidity are not bought." value={minLiquidity} onChange={setMinLiquidity} prefix="$" step={1000} />
            <p className="text-xs leading-relaxed text-faint sm:col-span-2">
              These controls limit specific risks. They do not guarantee against losses — prices can gap, and exits can
              fill below expectations.
            </p>
          </div>
        )}

        {step === 2 && (
          <div className="mt-6 space-y-3">
            <div className="rounded-lg border border-fg bg-surface-2 p-4">
              <div className="flex items-center justify-between">
                <div className="font-medium">Assisted mode</div>
                <span className="text-xs text-muted">Private beta</span>
              </div>
              <p className="mt-1.5 text-sm text-muted">
                LENS detects the creator&apos;s trade, sizes it with your limits, quotes and simulates it, then asks your
                wallet to sign. No delegated permission exists — nothing executes without your signature.
              </p>
            </div>
            <div className="rounded-lg border border-line p-4 opacity-70">
              <div className="flex items-center justify-between">
                <div className="font-medium">Automated mode</div>
                <span className="text-xs text-muted">After external audit</span>
              </div>
              <p className="mt-1.5 text-sm text-muted">
                You open a Copy Account owned by the LENS program — one per strategy, never pooled. The executor can only
                swap inside your on-chain limits and funds can only return to your Copy Account. You can withdraw,
                pause or revoke at any time, even if LENS is offline.
              </p>
            </div>
            <ul className="space-y-1.5 pt-2 text-sm text-muted">
              <li>• LENS never asks for your seed phrase or private key.</li>
              <li>• Pause, resume, stop following and revoke permissions are always available.</li>
              <li>• Only identifiable spot swaps are copied — never transfers, LP, staking or leverage.</li>
            </ul>
          </div>
        )}

        {step === 3 && (
          <div className="mt-6 space-y-5">
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              {[
                ['Strategy', strategy.name],
                ['Allocation', usd(allocation)],
                ['Sizing', model === 'proportional' ? 'Proportional' : model === 'fixed_amount' ? `Fixed ${usd(fixedUsd)}` : `Fixed ${fixedPct}%`],
                ['Per-trade range', `${usd(minTrade)} – ${usd(maxTrade)}`],
                ['Token exposure cap', `${exposurePct}%`],
                ['Max slippage', `${slippageBps} bps`],
                ['Daily loss limit', usd(dailyLoss)],
                ['Auto-pause drawdown', `${drawdownPct}%`],
                ['Execution', 'Assisted (you sign each trade)'],
                ['Fees', 'Solana network fees. LENS execution fee shown before each signature.'],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 border-b border-line/60 pb-2">
                  <dt className="text-muted">{k}</dt>
                  <dd className="text-right">{v}</dd>
                </div>
              ))}
            </dl>
            {errors.length > 0 && (
              <ul className="rounded-lg border border-down/30 p-3 text-sm text-down">
                {errors.map((e) => <li key={e}>{e}</li>)}
              </ul>
            )}
            <label className="flex items-start gap-3 text-sm text-muted">
              <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1" />
              I understand copy trading can lose money, that my results will differ from the creator&apos;s, and that LENS
              makes no performance guarantee.
            </label>
            {!publicKey ? (
              <ConnectButton />
            ) : (
              <button disabled className={buttonPrimary} title="Copy execution is not live yet">
                {strategy.isDemo ? 'Demo strategy — following disabled' : 'Following opens with the private beta'}
              </button>
            )}
            <p className="text-xs text-faint">
              Copy execution is under development (see roadmap). Nothing on this page creates a transaction or grants a
              permission.
            </p>
          </div>
        )}

        <div className="mt-8 flex justify-between">
          <button className={buttonSecondary} disabled={step === 0} onClick={() => setStep((s) => s - 1)}>Back</button>
          {step < STEPS.length - 1 && (
            <button className={buttonPrimary} onClick={() => setStep((s) => s + 1)} disabled={step === 1 && errors.length > 0}>
              Continue
            </button>
          )}
        </div>
      </Card>

      <aside className="space-y-4">
        <Card className="p-5">
          <h2 className="text-sm font-medium">Sizing preview</h2>
          <p className="mt-1 text-xs text-faint">
            Computed by the LENS sizing engine with your settings, for a creator with a $10,000 portfolio.
          </p>
          <table className="mt-4 w-full text-sm">
            <thead className="text-xs text-faint">
              <tr><th className="pb-2 text-left font-normal">Creator buys</th><th className="pb-2 text-right font-normal">You buy</th></tr>
            </thead>
            <tbody>
              {examples.map(({ p, r }) => (
                <tr key={p} className="border-t border-line/60">
                  <td className="num py-2">{usd(10_000 * p)} <span className="text-faint">({(p * 100).toFixed(0)}%)</span></td>
                  <td className="py-2 text-right">
                    {r.action === 'buy' ? (
                      <span className="num">{usd(r.usd)}{r.limitedBy.length > 0 && <span className="ml-1 text-xs text-faint">capped</span>}</span>
                    ) : (
                      <span className="text-xs text-warn">{reasonText[r.reason] ?? r.reason}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Link href="/methodology#sizing" className="mt-4 inline-block text-xs text-faint hover:text-fg">How sizing works →</Link>
        </Card>
      </aside>
    </div>
  );
}
