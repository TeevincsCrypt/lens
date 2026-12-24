import { z } from 'zod';
import { validateAccountRules } from '@lens/core';
import { json } from '@/server/auth/request';
import { invalid, readJson, userRoute } from '@/server/api';
import { RulesSchema, isUuid } from '@/server/automation/schemas';

const Patch = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  tradingCapitalUsd: z.number().positive().max(1_000_000_000).optional(),
  rules: RulesSchema.optional(),
  activate: z.boolean().optional(),
});

/** Edit or activate a risk profile. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return userRoute(req, async ({ sql, userId }) => {
    const { id } = await params;
    if (!isUuid(id)) return json({ error: 'not_found' }, 404);
    const b = Patch.safeParse(await readJson(req));
    if (!b.success) return invalid(b.error.issues);
    if (b.data.rules) {
      const bad = validateAccountRules(b.data.rules);
      if (bad) return json({ error: 'invalid_rules', message: bad }, 400);
    }
    const rows = await sql<{ id: string }[]>`
      update risk_profiles set
        name = coalesce(${b.data.name ?? null}, name),
        trading_capital_usd = coalesce(${b.data.tradingCapitalUsd ?? null}, trading_capital_usd),
        rules = coalesce(${b.data.rules ? sql.json(b.data.rules as never) : null}, rules),
        updated_at = now()
      where id = ${id} and user_id = ${userId} returning id`;
    if (!rows[0]) return json({ error: 'not_found' }, 404);
    if (b.data.activate) await sql`update trading_controls set active_profile_id = ${id}, peak_equity_usd = null where user_id = ${userId}`;
    else if (b.data.tradingCapitalUsd) {
      // A new capital base restarts drawdown tracking for the active profile.
      await sql`update trading_controls set peak_equity_usd = null where user_id = ${userId} and active_profile_id = ${id}`;
    }
    await sql`insert into audit_log (actor_id, action, entity, entity_id, detail)
              values (${userId}, 'risk.profile_updated', 'risk_profile', ${id}, ${sql.json(b.data as never)})`;
    return json({ ok: true });
  });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return userRoute(req, async ({ sql, userId }) => {
    const { id } = await params;
    if (!isUuid(id)) return json({ error: 'not_found' }, 404);
    const rows = await sql`delete from risk_profiles where id = ${id} and user_id = ${userId} returning id`;
    if (!rows[0]) return json({ error: 'not_found' }, 404);
    await sql`insert into audit_log (actor_id, action, entity, entity_id) values (${userId}, 'risk.profile_deleted', 'risk_profile', ${id})`;
    return json({ ok: true });
  });
}
