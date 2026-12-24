import { z } from 'zod';
import { CREATOR_FEE_BPS, PLATFORM_FEE_BPS } from '@lens/core';
import { treasuryWallet } from '@/lib/config';
import { isSameOrigin, json } from '@/server/auth/request';
import { errorResponse, requireUser } from '@/server/api';

const Body = z
  .object({
    slug: z.string().regex(/^[a-z0-9][a-z0-9-]{2,39}$/),
    allocationUsd: z.number().positive().max(10_000_000),
    sizing: z.enum(['proportional', 'fixed_amount', 'fixed_pct']),
    sizingParam: z.number().positive().nullable().default(null),
    maxTradeUsd: z.number().positive(),
    minTradeUsd: z.number().min(0).default(5),
    maxDailyLossUsd: z.number().positive().nullable().default(null),
    maxTokenExposurePct: z.number().gt(0).max(1).default(0.25),
    maxSlippageBps: z.number().int().min(1).max(5000).default(100),
    minLiquidityUsd: z.number().min(0).default(50_000),
    maxDrawdownPct: z.number().gt(0).max(1).nullable().default(0.3),
    maxSignalAgeSeconds: z.number().int().min(10).max(600).default(120),
    acceptedFees: z.literal(true),
  })
  .refine((b) => b.minTradeUsd <= b.maxTradeUsd, { message: 'min_above_max' })
  .refine((b) => b.sizing === 'proportional' || b.sizingParam !== null, { message: 'sizing_param_required' })
  .refine((b) => b.sizing !== 'fixed_pct' || (b.sizingParam ?? 0) <= 1, { message: 'pct_above_one' });

/** Follow a strategy in assisted mode. Fee terms (0.7% creator, 0.3% LENS of profit) are locked on the follow. */
export async function POST(req: Request) {
  if (!isSameOrigin(req)) return json({ error: 'forbidden' }, 403);
  const ctx = await requireUser();
  if (ctx instanceof Response) return ctx;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid_request', issues: parsed.error.issues }, 400);
  const b = parsed.data;
  const treasury = treasuryWallet();
  if (!treasury) return json({ error: 'fees_not_configured', message: 'Following opens once the LENS treasury wallet is configured.' }, 503);
  const { sql, userId, wallet } = ctx;
  try {
    const [s] = await sql<{ id: string; wallet_address: string; creator_id: string; status: string }[]>`
      select id, wallet_address, creator_id, status from strategies where slug = ${b.slug}`;
    if (!s || s.status !== 'active') return json({ error: 'not_found' }, 404);
    if (s.creator_id === userId || s.wallet_address === wallet) return json({ error: 'own_strategy', message: 'You cannot follow your own strategy.' }, 409);
    const id = await sql.begin(async (tx) => {
      const [f] = await tx<{ id: string }[]>`
        insert into follows (follower_id, strategy_id, status, mode, allocation_usd, sizing, sizing_param,
          creator_fee_bps, platform_fee_bps, creator_payout_wallet, platform_payout_wallet)
        values (${userId}, ${s.id}, 'active', 'assisted', ${b.allocationUsd}, ${b.sizing}::sizing_model, ${b.sizingParam},
          ${CREATOR_FEE_BPS}, ${PLATFORM_FEE_BPS}, ${s.wallet_address}, ${treasury})
        returning id`;
      await tx`
        insert into risk_settings (follow_id, max_trade_usd, min_trade_usd, max_daily_loss_usd, max_token_exposure_pct,
          max_slippage_bps, min_liquidity_usd, max_drawdown_pct, max_signal_age_seconds)
        values (${f!.id}, ${b.maxTradeUsd}, ${b.minTradeUsd}, ${b.maxDailyLossUsd}, ${b.maxTokenExposurePct},
          ${b.maxSlippageBps}, ${b.minLiquidityUsd}, ${b.maxDrawdownPct}, ${b.maxSignalAgeSeconds})`;
      await tx`insert into audit_log (actor_id, action, entity, entity_id, detail)
               values (${userId}, 'follow.create', 'follow', ${f!.id},
                       ${tx.json({ strategy: b.slug, creatorFeeBps: CREATOR_FEE_BPS, platformFeeBps: PLATFORM_FEE_BPS, acceptedFees: true })})`;
      return f!.id;
    });
    return json({ id }, 201);
  } catch (err) {
    if ((err as { code?: string }).code === '23505') return json({ error: 'already_following', message: 'You already follow this strategy.' }, 409);
    return errorResponse(err);
  }
}
