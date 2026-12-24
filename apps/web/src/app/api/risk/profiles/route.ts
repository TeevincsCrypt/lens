import { validateAccountRules } from '@lens/core';
import { json } from '@/server/auth/request';
import { invalid, readJson, userRoute } from '@/server/api';
import { ProfileSchema } from '@/server/automation/schemas';
import { getControls } from '@/server/risk/service';

/** Create a risk profile; activates it when asked or when no profile is active yet. */
export async function POST(req: Request) {
  return userRoute(req, async ({ sql, userId }) => {
    const b = ProfileSchema.safeParse(await readJson(req));
    if (!b.success) return invalid(b.error.issues);
    const bad = validateAccountRules(b.data.rules);
    if (bad) return json({ error: 'invalid_rules', message: bad }, 400);
    const controls = await getControls(sql, userId);
    const [count] = await sql<{ n: number }[]>`select count(*)::int as n from risk_profiles where user_id = ${userId}`;
    if ((count?.n ?? 0) >= 10) return json({ error: 'too_many', message: 'You can keep up to 10 risk profiles.' }, 409);
    const rows = await sql<{ id: string }[]>`
      insert into risk_profiles (user_id, name, trading_capital_usd, rules)
      values (${userId}, ${b.data.name}, ${b.data.tradingCapitalUsd}, ${sql.json(b.data.rules as never)})
      on conflict (user_id, name) do nothing returning id`;
    if (!rows[0]) return json({ error: 'name_taken', message: 'You already have a profile with that name.' }, 409);
    if (b.data.activate || !controls.activeProfileId) {
      await sql`update trading_controls set active_profile_id = ${rows[0].id}, peak_equity_usd = null where user_id = ${userId}`;
    }
    await sql`insert into audit_log (actor_id, action, entity, entity_id, detail)
              values (${userId}, 'risk.profile_created', 'risk_profile', ${rows[0].id}, ${sql.json(b.data as never)})`;
    return json({ ok: true, id: rows[0].id });
  });
}
