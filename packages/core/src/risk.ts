/**
 * Pre-trade risk rules. Each rule is a pure function; the executor evaluates them in
 * order and stops at the first non-ok decision. See docs/EXECUTION.md §4.
 *
 * These controls reduce exposure to specific failure modes. They do not guarantee
 * against losses.
 */

export interface RiskSettings {
  maxTradeUsd: number;
  minTradeUsd: number;
  maxDailyLossUsd: number | null;
  maxTokenExposurePct: number;
  maxSlippageBps: number;
  minLiquidityUsd: number;
  maxDrawdownPct: number | null;
  maxSignalAgeSeconds: number;
  tokenAllowlist: string[] | null;
  tokenDenylist: string[];
}

export interface RiskContext {
  followStatus: 'pending_authorization' | 'active' | 'paused' | 'stopped';
  side: 'buy' | 'sell' | 'swap';
  /** The token being acquired (buy/swap) or disposed of (sell). */
  tokenMint: string;
  tokenSupported: boolean;
  tokenLiquidityUsd: number | null;
  signalAgeSeconds: number;
  /** Realized PnL today (negative = loss). */
  todayRealizedPnlUsd: number;
  /** Follow equity drawdown from its peak, 0-1. */
  currentDrawdownPct: number;
  /** Quote price impact in bps; null before quoting. */
  priceImpactBps: number | null;
}

export type RiskDecision =
  | { decision: 'ok' }
  | { decision: 'skip'; rule: RiskRule; detail: string }
  | { decision: 'pause'; rule: RiskRule; detail: string };

export type RiskRule =
  | 'follow_not_active'
  | 'stale_signal'
  | 'token_denied'
  | 'token_not_allowed'
  | 'unsupported_token'
  | 'insufficient_liquidity'
  | 'price_impact'
  | 'daily_loss_limit'
  | 'max_drawdown';

type Rule = (s: RiskSettings, c: RiskContext) => RiskDecision;

const ok: RiskDecision = { decision: 'ok' };
const reducesRisk = (c: RiskContext) => c.side === 'sell';

export const RULES: ReadonlyArray<Rule> = [
  (_s, c) =>
    c.followStatus === 'active' ? ok : { decision: 'skip', rule: 'follow_not_active', detail: c.followStatus },

  (s, c) =>
    c.signalAgeSeconds <= s.maxSignalAgeSeconds
      ? ok
      : { decision: 'skip', rule: 'stale_signal', detail: `${c.signalAgeSeconds}s > ${s.maxSignalAgeSeconds}s` },

  // Drawdown auto-pause is checked before buys only; sells (de-risking) always proceed.
  (s, c) =>
    !reducesRisk(c) && s.maxDrawdownPct !== null && c.currentDrawdownPct >= s.maxDrawdownPct
      ? {
          decision: 'pause',
          rule: 'max_drawdown',
          detail: `drawdown ${(c.currentDrawdownPct * 100).toFixed(1)}% ≥ ${(s.maxDrawdownPct * 100).toFixed(1)}%`,
        }
      : ok,

  (s, c) =>
    !reducesRisk(c) && s.tokenDenylist.includes(c.tokenMint)
      ? { decision: 'skip', rule: 'token_denied', detail: c.tokenMint }
      : ok,

  (s, c) =>
    !reducesRisk(c) && s.tokenAllowlist !== null && !s.tokenAllowlist.includes(c.tokenMint)
      ? { decision: 'skip', rule: 'token_not_allowed', detail: c.tokenMint }
      : ok,

  // Exits are never blocked by support status; an unroutable sell fails at quote time instead.
  (_s, c) =>
    reducesRisk(c) || c.tokenSupported ? ok : { decision: 'skip', rule: 'unsupported_token', detail: c.tokenMint },

  (s, c) =>
    !reducesRisk(c) && (c.tokenLiquidityUsd === null || c.tokenLiquidityUsd < s.minLiquidityUsd)
      ? {
          decision: 'skip',
          rule: 'insufficient_liquidity',
          detail: c.tokenLiquidityUsd === null ? 'liquidity unknown' : `$${Math.round(c.tokenLiquidityUsd)}`,
        }
      : ok,

  (s, c) =>
    !reducesRisk(c) && s.maxDailyLossUsd !== null && -c.todayRealizedPnlUsd >= s.maxDailyLossUsd
      ? { decision: 'skip', rule: 'daily_loss_limit', detail: `today ${c.todayRealizedPnlUsd.toFixed(2)} USD` }
      : ok,

  (s, c) =>
    c.priceImpactBps !== null && c.priceImpactBps > s.maxSlippageBps
      ? { decision: 'skip', rule: 'price_impact', detail: `${c.priceImpactBps}bps > ${s.maxSlippageBps}bps` }
      : ok,
];

export function evaluateRisk(settings: RiskSettings, ctx: RiskContext): RiskDecision {
  for (const rule of RULES) {
    const d = rule(settings, ctx);
    if (d.decision !== 'ok') return d;
  }
  return ok;
}

export const DEFAULT_RISK_SETTINGS: Omit<RiskSettings, 'maxTradeUsd'> = {
  minTradeUsd: 5,
  maxDailyLossUsd: null,
  maxTokenExposurePct: 0.25,
  maxSlippageBps: 100,
  minLiquidityUsd: 50_000,
  maxDrawdownPct: 0.3,
  maxSignalAgeSeconds: 30,
  tokenAllowlist: null,
  tokenDenylist: [],
};
