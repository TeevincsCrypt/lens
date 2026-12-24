import { z } from 'zod';
import { json } from '@/server/auth/request';
import { invalid, readJson, userRoute } from '@/server/api';
import { buildRevokeTransaction, listApprovals } from '@/server/solana/approvals';

/** Token approvals (delegations) currently on the signed-in wallet. */
export async function GET(req: Request) {
  return userRoute(
    req,
    async ({ wallet }) => {
      try {
        return json({ approvals: await listApprovals(wallet) });
      } catch {
        return json({ error: 'rpc_unavailable', message: 'Couldn’t read your token accounts right now.' }, 503);
      }
    },
    { write: false },
  );
}

/** Build an unsigned revoke transaction for the chosen token accounts. */
export async function POST(req: Request) {
  return userRoute(req, async ({ wallet }) => {
    const b = z.object({ accounts: z.array(z.string().min(32).max(44)).min(1).max(20) }).safeParse(await readJson(req));
    if (!b.success) return invalid();
    const tx = await buildRevokeTransaction(wallet, b.data.accounts);
    if (!tx) return json({ error: 'nothing_to_revoke', message: 'Those approvals are no longer on your wallet.' }, 409);
    return json(tx);
  });
}
