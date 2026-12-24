import { z } from 'zod';
import { json } from '@/server/auth/request';
import { invalid, readJson, userRoute } from '@/server/api';
import { closePosition } from '@/server/automation/manage';

const Body = z.object({
  followId: z.string().uuid().nullable(),
  mint: z.string().min(3).max(44),
  pct: z.number().gt(0).max(1).default(1),
  outputMint: z.string().min(3).max(44),
});

/** Prepare a manual sell of a position for the user to review and sign. */
export async function POST(req: Request) {
  return userRoute(req, async ({ sql, userId }) => {
    const b = Body.safeParse(await readJson(req));
    if (!b.success) return invalid(b.error.issues);
    const id = await closePosition(sql, userId, b.data);
    return json({ ok: true, executionId: id });
  });
}
