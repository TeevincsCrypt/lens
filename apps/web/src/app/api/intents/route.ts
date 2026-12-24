import { json } from '@/server/auth/request';
import { invalid, readJson, userRoute } from '@/server/api';
import { IntentSchema } from '@/server/automation/schemas';
import { createIntent } from '@/server/automation/manage';

/** Create a conditional, scheduled or recurring spot order. */
export async function POST(req: Request) {
  return userRoute(req, async ({ sql, userId, wallet }) => {
    const b = IntentSchema.safeParse(await readJson(req));
    if (!b.success) return invalid(b.error.issues);
    const id = await createIntent(sql, userId, wallet, b.data);
    return json({ ok: true, id });
  });
}
