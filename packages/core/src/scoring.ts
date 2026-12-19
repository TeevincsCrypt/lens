/**
 * Risk indicator, consistency score and verification label. Formulas are specified
 * in docs/METRICS.md and versioned so stored snapshots can be recomputed.
 */
export const SCORE_VERSION = 1;

export type RiskLevel = 'low' | 'medium' | 'high';

export interface RiskInputs {
  maxDrawdown: number; // 0-1
  largestExposure: number; // 0-1, largest single non-quote token share
  /** Typical hold: the cost-weighted average from computePerformance. */
  typicalHoldSeconds: number | null;
  tradeCount: number;
}

export function riskLevel(i: RiskInputs): { level: RiskLevel; reasons: string[] } {
  const high: string[] = [];
  const medium: string[] = [];
  if (i.maxDrawdown >= 0.4) high.push('Max drawdown ≥ 40%');
  else if (i.maxDrawdown >= 0.2) medium.push('Max drawdown ≥ 20%');
  if (i.largestExposure >= 0.6) high.push('Single-token exposure ≥ 60%');
  else if (i.largestExposure >= 0.35) medium.push('Single-token exposure ≥ 35%');
  if (i.typicalHoldSeconds !== null && i.typicalHoldSeconds < 600) high.push('Typical hold under 10 minutes');
  if (i.tradeCount < 30) medium.push('Fewer than 30 trades');
  if (high.length) return { level: 'high', reasons: high };
  if (medium.length) return { level: 'medium', reasons: medium };
  return { level: 'low', reasons: [] };
}

export interface ConsistencyInputs {
  positiveWeekShare: number | null;
  totalReturn: number;
  maxDrawdown: number;
  ageDays: number;
  tradeCount: number;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** 0–100. Never ranks by profit alone: return only enters drawdown-adjusted, capped. */
export function consistencyScore(i: ConsistencyInputs): number {
  const weeks = i.positiveWeekShare ?? 0;
  const riskAdj = clamp01(i.totalReturn / Math.max(i.maxDrawdown, 0.05) / 3);
  const age = clamp01(i.ageDays / 180);
  const sample = clamp01(i.tradeCount / 200);
  return Math.round(100 * (0.35 * weeks + 0.25 * riskAdj + 0.2 * age + 0.2 * sample) * 10) / 10;
}

export type VerificationLabel = 'verified' | 'partial' | 'indexing' | 'unverified';

export interface VerificationInputs {
  ownershipProved: boolean;
  backfillComplete: boolean;
  tradeCount: number;
  unpricedTrades: number;
  unclassifiedTxs: number;
  totalTxs: number;
}

export function verificationLabel(i: VerificationInputs): VerificationLabel {
  if (!i.ownershipProved) return 'unverified';
  if (!i.backfillComplete) return 'indexing';
  const unpricedShare = i.tradeCount > 0 ? i.unpricedTrades / i.tradeCount : 0;
  const unclassifiedShare = i.totalTxs > 0 ? i.unclassifiedTxs / i.totalTxs : 0;
  if (unpricedShare > 0.02 || unclassifiedShare > 0.1) return 'partial';
  return 'verified';
}
