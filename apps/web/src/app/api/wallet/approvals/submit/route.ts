import { PublicKey, VersionedTransaction } from '@solana/web3.js';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import { z } from 'zod';
import { json } from '@/server/auth/request';
import { invalid, readJson, userRoute } from '@/server/api';
import { isRevokeOnly } from '@/server/solana/approvals';
import { getSignatureStatus, sendRawTransaction } from '@/server/solana/rpc';

export const maxDuration = 30;

/** Broadcast a signed revoke transaction — only if it contains nothing but SPL Revoke instructions for this wallet. */
export async function POST(req: Request) {
  return userRoute(req, async ({ sql, userId, wallet }) => {
    const b = z.object({ signed: z.string().min(10).max(4000) }).safeParse(await readJson(req));
    if (!b.success) return invalid();
    let tx: VersionedTransaction;
    try {
      tx = VersionedTransaction.deserialize(Buffer.from(b.data.signed, 'base64'));
    } catch {
      return json({ error: 'invalid_transaction', message: 'Could not read the signed transaction.' }, 400);
    }
    if (!isRevokeOnly(tx.message, wallet)) return json({ error: 'not_revoke_only', message: 'Only revoke transactions can be sent here.' }, 400);
    if (!nacl.sign.detached.verify(tx.message.serialize(), tx.signatures[0]!, new PublicKey(wallet).toBytes())) {
      return json({ error: 'bad_signature', message: 'The transaction is not signed by your wallet.' }, 400);
    }
    try {
      await sendRawTransaction(b.data.signed);
    } catch {
      return json({ error: 'send_failed', message: 'The network rejected the transaction. Nothing changed.' }, 502);
    }
    const signature = bs58.encode(tx.signatures[0]!);
    await sql`insert into audit_log (actor_id, action, entity, entity_id, detail)
              values (${userId}, 'wallet.revoke_sent', 'wallet', ${wallet}, ${sql.json({ signature } as never)})`;
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const st = await getSignatureStatus(signature).catch(() => null);
      if (st?.err) return json({ status: 'failed', signature });
      if (st?.confirmationStatus === 'confirmed' || st?.confirmationStatus === 'finalized') return json({ status: 'confirmed', signature });
    }
    return json({ status: 'submitted', signature });
  });
}
