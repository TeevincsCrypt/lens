import { z } from 'zod';
import { json } from '@/server/auth/request';
import { invalid, readJson, userRoute } from '@/server/api';
import { IntentSchema, isUuid } from '@/server/automation/schemas';
import { cancelIntent, editIntent } from '@/server/automation/manage';

/** Cancel an intent. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return userRoute(req, async ({ sql, userId }) => {
    const { id } = await params;
    if (!isUuid(id)) return json({ error: 'not_found' }, 404);
    const b = z.object({ action: z.literal('cancel') }).safeParse(await readJson(req));
    if (!b.success) return invalid();
    await cancelIntent(sql, userId, id);
    return json({ ok: true });
  });
}

/** Replace an active intent's settings. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return userRoute(req, async ({ sql, userId, wallet }) => {
    const { id } = await params;
    if (!isUuid(id)) return json({ error: 'not_found' }, 404);
    const b = IntentSchema.safeParse(await readJson(req));
    if (!b.success) return invalid(b.error.issues);
    await editIntent(sql, userId, wallet, id, b.data);
    return json({ ok: true });
  });
}
