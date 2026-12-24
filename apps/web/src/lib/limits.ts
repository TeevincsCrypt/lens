/** Shared, non-secret limits (safe for client components). */
export const BACKFILL_LIMITS = { maxTxs: 3000, maxDays: 365 } as const;
/** Profit share: basis points of realized profit above the follow's high-water mark. */
export const PROFIT_SHARE = { creatorBps: 70, platformBps: 30 } as const;
