import { z } from 'zod';
import { json } from '@/server/auth/request';
import { invalid, readJson, userRoute } from '@/server/api';
import { importHolding } from '@/server/automation/manage';

const Body = z.object({ mint: z.string().min(3).max(44), entryPriceUsd: z.number().positive() });

/** Track a wallet holding with the user's own entry price so exit rules can manage it. */
export async function POST(req: Request) {
  return userRoute(req, async ({ sql, userId, wallet }) => {
    const b = Body.safeParse(await readJson(req));
    if (!b.success) return invalid(b.error.issues);
    await importHolding(sql, userId, wallet, b.data);
    return json({ ok: true });
  });
}
