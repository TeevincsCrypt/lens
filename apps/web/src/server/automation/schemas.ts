import { z } from 'zod';
import { RULE_KEYS } from '@lens/core';

const mint = z.string().regex(/^(SOL|[1-9A-HJ-NP-Za-km-z]{32,44})$/);
const uuid = z.string().uuid();
const pct = z.number().gt(0).max(1);
const priceTrigger = z.discriminatedUnion('type', [
  z.object({ type: z.literal('price'), value: z.number().positive() }),
  z.object({ type: z.literal('pct'), value: z.number().positive().max(100) }),
]);

export const ExitConfigSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('take_profit'), trigger: priceTrigger, sellPct: pct }),
  z.object({ kind: z.literal('stop_loss'), trigger: priceTrigger, sellPct: pct }),
  z.object({ kind: z.literal('trailing_stop'), trailPct: z.number().gt(0).lt(1), activationPrice: z.number().positive().nullable(), sellPct: pct }),
  z.object({ kind: z.literal('ladder'), legs: z.array(z.object({ gainPct: z.number().positive().max(100), sellPct: pct })).min(1).max(10) }),
  z.object({ kind: z.literal('gradual'), slices: z.number().int().min(2).max(48), intervalMinutes: z.number().int().min(5).max(10080), totalPct: pct }),
]);

export const CreateExitSchema = z.object({
  followId: uuid.nullable(),
  mint,
  config: ExitConfigSchema,
  outputMint: mint,
  maxSlippageBps: z.number().int().min(1).max(5000).nullable().default(null),
});

export const IntentTriggerSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('price'), op: z.enum(['lte', 'gte']), value: z.number().positive() }),
  z.object({ type: z.literal('time'), at: z.string().datetime({ offset: true }) }),
  z.object({
    type: z.literal('recurring'),
    every: z.enum(['day', 'week', 'month']),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    weekday: z.number().int().min(0).max(6).optional(),
    dayOfMonth: z.number().int().min(1).max(28).optional(),
    timeZone: z.string().min(1).max(64),
  }),
]);

export const IntentSchema = z.object({
  side: z.enum(['buy', 'sell']),
  mint,
  quoteMint: mint,
  amountUsd: z.number().positive().max(1_000_000).nullable().default(null),
  sellPct: pct.nullable().default(null),
  trigger: IntentTriggerSchema,
  conditions: z
    .object({
      minLiquidityUsd: z.number().min(0).optional(),
      maxPriceUsd: z.number().positive().optional(),
      minPriceUsd: z.number().positive().optional(),
    })
    .default({}),
  maxSlippageBps: z.number().int().min(1).max(5000).default(100),
  maxRuns: z.number().int().min(1).max(1000).nullable().default(null),
  expiresAt: z.string().datetime({ offset: true }).nullable().default(null),
});

const toggle = z.object({ enabled: z.boolean(), value: z.number().finite() });
export const RulesSchema = z.object(Object.fromEntries(RULE_KEYS.map((k) => [k, toggle])) as Record<(typeof RULE_KEYS)[number], typeof toggle>);

export const ProfileSchema = z.object({
  name: z.string().trim().min(1).max(40),
  tradingCapitalUsd: z.number().positive().max(1_000_000_000),
  rules: RulesSchema,
  activate: z.boolean().default(false),
});

export const isUuid = (s: string) => uuid.safeParse(s).success;
