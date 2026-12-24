import { z } from 'zod';
import { json } from '@/server/auth/request';
import { invalid, readJson, userRoute } from '@/server/api';
import { getControls, setTradingStatus } from '@/server/risk/service';

const Body = z.object({
  action: z.enum(['pause', 'resume', 'stop']).optional(),
  exitsWhenPaused: z.boolean().optional(),
});

/** Pause, resume or stop all automated trading; toggle whether exits keep running while paused. */
export async function POST(req: Request) {
  return userRoute(req, async ({ sql, userId }) => {
    const b = Body.safeParse(await readJson(req));
    if (!b.success || (!b.data.action && b.data.exitsWhenPaused === undefined)) return invalid();
    const before = await getControls(sql, userId);
    if (b.data.exitsWhenPaused !== undefined) {
      await sql`update trading_controls set exits_when_paused = ${b.data.exitsWhenPaused} where user_id = ${userId}`;
    }
    if (b.data.action) {
      const status = b.data.action === 'pause' ? 'paused' : b.data.action === 'stop' ? 'stopped' : 'active';
      if (status === before.status) return json({ ok: true, status });
      if (status === 'active' && before.statusReason?.startsWith('account_drawdown')) {
        // Acknowledging a drawdown pause restarts drawdown tracking from current equity.
        await sql`update trading_controls set peak_equity_usd = null where user_id = ${userId}`;
      }
      await setTradingStatus(sql, userId, status, b.data.action === 'resume' ? null : b.data.action === 'pause' ? 'paused_by_user' : 'stopped_by_user', 'user');
      return json({ ok: true, status });
    }
    return json({ ok: true });
  });
}
