import { json } from '@/server/auth/request';
import { invalid, readJson, userRoute } from '@/server/api';
import { CreateExitSchema } from '@/server/automation/schemas';
import { createExitRule } from '@/server/automation/manage';

/** Add an exit rule (take profit, stop loss, trailing stop, ladder, gradual) to a position. */
export async function POST(req: Request) {
  return userRoute(req, async ({ sql, userId }) => {
    const b = CreateExitSchema.safeParse(await readJson(req));
    if (!b.success) return invalid(b.error.issues);
    const id = await createExitRule(sql, userId, b.data);
    return json({ ok: true, id });
  });
}
