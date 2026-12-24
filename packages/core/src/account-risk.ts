/**
 * LENS Risk: account-wide rules that apply to every execution source (Mirror, Exit,
 * Intent, manual). Pure functions; the server supplies the context.
 *
 * Buys must pass every enabled rule. Sells reduce exposure, so they are only checked
 * against the slippage limit — a stop-loss is never blocked by a size or allocation rule.
 * Daily loss and drawdown pause trading; the other rules block the single execution.
 *
 * These controls limit specific failure modes. They are not a guarantee against losses.
 */

export interface RuleToggle {
  enabled: boolean;
  value: number;
}

export interface AccountRiskRules {
  /** Max USD value of one buy. */
  maxTradeUsd: RuleToggle;
  /** Pause when today's PnL falls to −value USD. */
  dailyLossUsd: RuleToggle;
  /** Max share (0-1] of trading capital committed to open positions. */
  maxAllocationPct: RuleToggle;
  /** Max share (0-1] of trading capital in a single token. */
  maxTokenExposurePct: RuleToggle;
  /** Max price impact / slippage in bps. */
  maxSlippageBps: RuleToggle;
  /** Min token liquidity in USD for buys. */
  minLiquidityUsd: RuleToggle;
  /** Pause when LENS equity falls this share (0-1) below its peak. */
  maxDrawdownPct: RuleToggle;
}

export const DEFAULT_ACCOUNT_RULES: AccountRiskRules = {
  maxTradeUsd: { enabled: true, value: 250 },
  dailyLossUsd: { enabled: true, value: 100 },
  maxAllocationPct: { enabled: true, value: 0.8 },
  maxTokenExposurePct: { enabled: true, value: 0.25 },
  maxSlippageBps: { enabled: true, value: 100 },
  minLiquidityUsd: { enabled: true, value: 50_000 },
  maxDrawdownPct: { enabled: false, value: 0.25 },
};

export const RULE_KEYS = Object.keys(DEFAULT_ACCOUNT_RULES) as Array<keyof AccountRiskRules>;

/** Inclusive bounds used to validate rule values. */
export const RULE_BOUNDS: Record<keyof AccountRiskRules, [number, number]> = {
  maxTradeUsd: [1, 10_000_000],
  dailyLossUsd: [1, 10_000_000],
  maxAllocationPct: [0.01, 1],
  maxTokenExposurePct: [0.01, 1],
  maxSlippageBps: [1, 5000],
  minLiquidityUsd: [0, 1_000_000_000],
  maxDrawdownPct: [0.01, 0.99],
};

export function validateAccountRules(r: AccountRiskRules): string | null {
  for (const k of RULE_KEYS) {
    const t = r[k];
    if (!t || typeof t.enabled !== 'boolean' || !Number.isFinite(t.value)) return `${k} is invalid`;
    const [lo, hi] = RULE_BOUNDS[k];
    if (t.value < lo || t.value > hi) return `${k} must be between ${lo} and ${hi}`;
  }
  return null;
}

export type TradingStatus = 'active' | 'paused' | 'stopped';
export type ExecutionSource = 'mirror' | 'exit' | 'intent' | 'manual';

export interface AccountRiskContext {
  status: TradingStatus;
  /** While paused, exit rules keep running when true. */
  exitsWhenPaused: boolean;
  source: ExecutionSource;
  side: 'buy' | 'sell';
  /** Planned USD value of the trade; null when it can't be priced. */
  tradeUsd: number | null;
  tokenLiquidityUsd: number | null;
  /** Quote price impact in bps; null before quoting. */
  priceImpactBps: number | null;
  tradingCapitalUsd: number;
  /** USD currently committed to open LENS positions. */
  committedUsd: number;
  /** USD currently held in the token being bought. */
  tokenExposureUsd: number;
  /** Today's PnL (negative = loss). */
  dailyPnlUsd: number;
  /** Drawdown of LENS equity from its peak, 0-1. */
  drawdownPct: number;
}

export type AccountRiskRule =
  | 'trading_stopped'
  | 'trading_paused'
  | 'account_drawdown'
  | 'account_daily_loss'
  | 'account_max_trade'
  | 'account_unpriced'
  | 'account_allocation'
  | 'account_token_exposure'
  | 'account_liquidity'
  | 'account_slippage';

export type AccountRiskDecision =
  | { decision: 'ok' }
  | { decision: 'block'; rule: AccountRiskRule; detail: string }
  | { decision: 'pause'; rule: AccountRiskRule; detail: string };

const ok: AccountRiskDecision = { decision: 'ok' };
const money = (n: number) => `$${n.toFixed(2)}`;
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

/** Whether the trading status lets this execution start at all. Manual closes always can. */
export function statusAllows(status: TradingStatus, source: ExecutionSource, exitsWhenPaused: boolean): AccountRiskDecision {
  if (source === 'manual') return ok;
  if (status === 'stopped') return { decision: 'block', rule: 'trading_stopped', detail: 'automated trading is stopped' };
  if (status === 'paused' && !(source === 'exit' && exitsWhenPaused)) {
    return { decision: 'block', rule: 'trading_paused', detail: 'trading is paused' };
  }
  return ok;
}

export function evaluateAccountRisk(rules: AccountRiskRules | null, c: AccountRiskContext): AccountRiskDecision {
  const s = statusAllows(c.status, c.source, c.exitsWhenPaused);
  if (s.decision !== 'ok') return s;
  if (!rules) return ok;

  if (c.side === 'buy') {
    const r = rules;
    if (r.maxDrawdownPct.enabled && c.drawdownPct >= r.maxDrawdownPct.value) {
      return { decision: 'pause', rule: 'account_drawdown', detail: `drawdown ${pct(c.drawdownPct)} ≥ ${pct(r.maxDrawdownPct.value)}` };
    }
    if (r.dailyLossUsd.enabled && -c.dailyPnlUsd >= r.dailyLossUsd.value) {
      return { decision: 'pause', rule: 'account_daily_loss', detail: `today ${money(c.dailyPnlUsd)}, limit −${money(r.dailyLossUsd.value)}` };
    }
    const needsSize = r.maxTradeUsd.enabled || r.maxAllocationPct.enabled || r.maxTokenExposurePct.enabled;
    if (needsSize && c.tradeUsd === null) {
      return { decision: 'block', rule: 'account_unpriced', detail: 'trade could not be priced against your limits' };
    }
    const t = c.tradeUsd ?? 0;
    if (r.maxTradeUsd.enabled && t > r.maxTradeUsd.value + 1e-9) {
      return { decision: 'block', rule: 'account_max_trade', detail: `${money(t)} > ${money(r.maxTradeUsd.value)}` };
    }
    if (r.maxAllocationPct.enabled) {
      const cap = c.tradingCapitalUsd * r.maxAllocationPct.value;
      if (c.committedUsd + t > cap + 1e-9) {
        return { decision: 'block', rule: 'account_allocation', detail: `${money(c.committedUsd + t)} would exceed ${money(cap)}` };
      }
    }
    if (r.maxTokenExposurePct.enabled) {
      const cap = c.tradingCapitalUsd * r.maxTokenExposurePct.value;
      if (c.tokenExposureUsd + t > cap + 1e-9) {
        return { decision: 'block', rule: 'account_token_exposure', detail: `${money(c.tokenExposureUsd + t)} in one token would exceed ${money(cap)}` };
      }
    }
    if (r.minLiquidityUsd.enabled && (c.tokenLiquidityUsd === null || c.tokenLiquidityUsd < r.minLiquidityUsd.value)) {
      return {
        decision: 'block',
        rule: 'account_liquidity',
        detail: c.tokenLiquidityUsd === null ? 'liquidity unknown' : `${money(c.tokenLiquidityUsd)} < ${money(r.minLiquidityUsd.value)}`,
      };
    }
  }
  if (rules.maxSlippageBps.enabled && c.priceImpactBps !== null && c.priceImpactBps > rules.maxSlippageBps.value) {
    return { decision: 'block', rule: 'account_slippage', detail: `${c.priceImpactBps} bps > ${rules.maxSlippageBps.value} bps` };
  }
  return ok;
}

/** Slippage tolerance for a quote: the strictest of the enabled account rule and a per-feature limit. */
export function effectiveSlippageBps(rules: AccountRiskRules | null, featureBps: number | null): number {
  const limits = [featureBps ?? 100];
  if (rules?.maxSlippageBps.enabled) limits.push(rules.maxSlippageBps.value);
  return Math.max(1, Math.min(...limits));
}

/** Daily PnL = realized today + change in unrealized PnL since the day's first snapshot. */
export function dailyPnl(realizedTodayUsd: number, unrealizedNowUsd: number, unrealizedStartUsd: number): number {
  return realizedTodayUsd + unrealizedNowUsd - unrealizedStartUsd;
}

export function drawdown(equityUsd: number, peakUsd: number): number {
  if (!(peakUsd > 0)) return 0;
  return Math.max(0, (peakUsd - equityUsd) / peakUsd);
}
