import { z } from 'zod';
import { json } from '@/server/auth/request';
import { invalid, readJson, userRoute } from '@/server/api';
import { ExitConfigSchema, isUuid } from '@/server/automation/schemas';
import { updateExitRule } from '@/server/automation/manage';

const Body = z.object({ action: z.enum(['disable', 'enable', 'cancel']), config: ExitConfigSchema.optional() });

/** Edit, disable, re-enable or cancel an exit rule. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return userRoute(req, async ({ sql, userId }) => {
    const { id } = await params;
    if (!isUuid(id)) return json({ error: 'not_found' }, 404);
    const b = Body.safeParse(await readJson(req));
    if (!b.success) return invalid(b.error.issues);
    await updateExitRule(sql, userId, id, b.data.action, b.data.config);
    return json({ ok: true });
  });
}
