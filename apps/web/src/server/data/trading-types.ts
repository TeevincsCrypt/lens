import type { AccountRiskRules, ExitConfig, ExitState, IntentConditions, IntentTrigger, TradingStatus } from '@lens/core';
import type { ActivityView, TokenRef } from './types';

export interface RiskProfileView {
  id: string;
  name: string;
  tradingCapitalUsd: number;
  rules: AccountRiskRules;
  active: boolean;
}

export interface RiskEventView {
  id: string;
  ts: number;
  rule: string;
  action: 'blocked' | 'paused' | 'stopped' | 'resumed' | 'alert';
  source: string | null;
  detail: string | null;
}

export interface TradingStatusView {
  status: TradingStatus;
  reason: string | null;
  since: number;
  exitsWhenPaused: boolean;
}

export interface RiskView {
  status: TradingStatusView;
  profile: RiskProfileView | null;
  profiles: RiskProfileView[];
  committedUsd: number;
  allocationPct: number | null;
  realizedTodayUsd: number;
  unrealizedUsd: number;
  dailyPnlUsd: number;
  remainingDailyLossUsd: number | null;
  equityUsd: number | null;
  peakEquityUsd: number | null;
  drawdownPct: number;
  unpricedPositions: number;
  exposure: Array<{ token: TokenRef; valueUsd: number; shareOfCapital: number | null }>;
  events: RiskEventView[];
  alerts: RiskEventView[];
}

export interface PositionRow {
  key: string;
  followId: string | null;
  strategyName: string | null;
  strategySlug: string | null;
  token: TokenRef;
  decimals: number;
  quantity: number;
  costBasisUsd: number;
  entryPrice: number | null;
  price: number | null;
  valueUsd: number | null;
  unrealizedPnlUsd: number | null;
  realizedPnlUsd: number;
  costSource: 'lens' | 'manual';
  activeRules: number;
  openedAt: number | null;
}

export interface WalletHolding {
  token: TokenRef;
  quantity: number;
  price: number | null;
  valueUsd: number | null;
}

export interface PositionsView {
  positions: PositionRow[];
  /** Wallet holdings LENS doesn't track yet (can be added with an entry price). */
  untracked: WalletHolding[];
  walletError: boolean;
}

export interface ExitRuleView {
  id: string;
  positionKey: string;
  followId: string | null;
  strategyName: string | null;
  token: TokenRef;
  kind: ExitConfig['kind'];
  config: ExitConfig;
  state: ExitState;
  status: 'active' | 'triggered' | 'completed' | 'cancelled' | 'disabled' | 'failed';
  output: TokenRef;
  maxSlippageBps: number | null;
  entryPrice: number | null;
  price: number | null;
  nextTriggerPrice: number | null;
  estPnlAtTriggerUsd: number | null;
  positionQty: number;
  attempts: number;
  lastError: string | null;
  lastCheckedAt: number | null;
  nextRunAt: number | null;
  createdAt: number;
}

export interface ExitsView {
  rules: ExitRuleView[];
  positions: PositionRow[];
  history: ActivityView[];
}

export interface IntentView {
  id: string;
  side: 'buy' | 'sell';
  token: TokenRef;
  quote: TokenRef;
  amountUsd: number | null;
  sellPct: number | null;
  trigger: IntentTrigger;
  conditions: IntentConditions;
  maxSlippageBps: number;
  status: 'active' | 'triggered' | 'completed' | 'expired' | 'cancelled' | 'failed';
  runsDone: number;
  maxRuns: number | null;
  nextRunAt: number | null;
  expiresAt: number | null;
  lastError: string | null;
  lastPriceUsd: number | null;
  lastCheckedAt: number | null;
  createdAt: number;
}

export interface IntentsView {
  intents: IntentView[];
  history: ActivityView[];
}

export interface TradingSummary {
  status: TradingStatusView;
  activeExits: number;
  activeIntents: number;
  alerts24h: number;
  dailyPnlUsd: number | null;
  remainingDailyLossUsd: number | null;
  profileName: string | null;
}
