/** View models shared by demo and live repositories. Plain JSON — safe to pass to client components. */

export type Verification = 'verified' | 'partial' | 'indexing';
export type RiskLevel = 'low' | 'medium' | 'high';
export type TradingStyle = 'scalper' | 'swing' | 'position' | 'momentum' | 'rotation' | 'algorithmic' | 'other';

export interface TokenRef {
  mint: string;
  symbol: string;
}

export interface StrategyMetrics {
  asOf: number;
  totalReturn: number;
  totalPnlUsd: number;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number;
  winRate: number | null;
  maxDrawdown: number;
  tradeCount: number;
  avgHoldSeconds: number | null;
  tradesPerWeek: number;
  firstTradeAt: number | null;
  riskLevel: RiskLevel;
  riskReasons: string[];
  consistencyScore: number;
  return30d: number | null;
  unpricedTrades: number;
  unclassifiedTxs: number;
  /** Normalised equity index samples for card sparklines (≤ 60 points). */
  sparkline: number[];
}

export interface StrategySummary {
  id: string;
  slug: string;
  name: string;
  description: string;
  style: TradingStyle;
  walletAddress: string;
  creatorName: string;
  verification: Verification;
  isDemo: boolean;
  createdAt: number;
  followerCount: number;
  newFollowers7d: number;
  /** Null while indexing — metrics are hidden rather than shown incomplete. */
  metrics: StrategyMetrics | null;
}

export interface TradeView {
  id: string;
  signature: string | null;
  ts: number;
  side: 'buy' | 'sell' | 'swap';
  venue: string | null;
  input: TokenRef & { amount: number };
  output: TokenRef & { amount: number };
  usdValue: number | null;
}

export interface PositionView {
  token: TokenRef;
  quantity: number;
  costBasisUsd: number;
  valueUsd: number | null;
  unrealizedPnlUsd: number | null;
  realizedPnlUsd: number;
  openedAt: number | null;
}

export interface StrategyDetail extends StrategySummary {
  equity: Array<{ ts: number; index: number }>;
  positions: PositionView[];
  exposure: Array<{ token: TokenRef; share: number; valueUsd: number }>;
  recentTrades: TradeView[];
  sellEvents: number;
  untrackedSells: number;
}

export type ExecutionStatus = 'confirmed' | 'skipped' | 'failed';

export interface ActivityView {
  id: string;
  ts: number;
  strategySlug: string;
  strategyName: string;
  side: 'buy' | 'sell' | 'swap';
  status: ExecutionStatus;
  reason: string | null;
  input: TokenRef & { amount: number };
  output: TokenRef & { amount: number };
  usdValue: number | null;
  feeUsd: number | null;
  signature: string | null;
}

export interface FollowView {
  id: string;
  strategy: Pick<StrategySummary, 'slug' | 'name' | 'creatorName' | 'verification' | 'isDemo'>;
  status: 'pending_authorization' | 'active' | 'paused' | 'stopped';
  mode: 'assisted' | 'automated';
  allocationUsd: number;
  valueUsd: number;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number;
  copiedTrades: number;
  skippedTrades: number;
  since: number;
}

export interface DashboardView {
  isDemo: boolean;
  totals: {
    allocatedUsd: number;
    valueUsd: number;
    realizedPnlUsd: number;
    unrealizedPnlUsd: number;
    activeStrategies: number;
  };
  follows: FollowView[];
  positions: Array<PositionView & { strategySlug: string }>;
  activity: ActivityView[];
  equity: Array<{ ts: number; index: number }>;
}

export interface Repository {
  mode: 'demo' | 'live';
  listStrategies(): Promise<StrategySummary[]>;
  getStrategy(slug: string): Promise<StrategyDetail | null>;
  /** wallet = connected follower wallet (live) — demo ignores it and returns a simulated follower. */
  getDashboard(wallet: string | null): Promise<DashboardView | null>;
}
