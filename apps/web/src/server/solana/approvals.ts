import 'server-only';
import { PublicKey, TransactionInstruction, TransactionMessage, VersionedMessage, VersionedTransaction } from '@solana/web3.js';
import { getLatestBlockhash, rpc, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from './rpc';

export interface TokenApproval {
  account: string;
  program: string;
  mint: string;
  delegate: string;
  delegatedAmount: string;
  decimals: number;
}

/**
 * SPL token approvals (delegations) on a wallet, granted to any app. LENS itself holds
 * none — every LENS trade is signed by the user — but users can review and revoke these.
 */
export async function listApprovals(owner: string): Promise<TokenApproval[]> {
  type R = {
    value: Array<{
      pubkey: string;
      account: { data: { parsed: { info: { mint: string; delegate?: string; delegatedAmount?: { amount: string; decimals: number }; tokenAmount: { decimals: number } } } } };
    }>;
  };
  const out: TokenApproval[] = [];
  for (const program of [TOKEN_PROGRAM, TOKEN_2022_PROGRAM]) {
    const r = await rpc<R>('getTokenAccountsByOwner', [owner, { programId: program }, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
    for (const a of r.value) {
      const info = a.account.data.parsed.info;
      if (!info.delegate) continue;
      out.push({
        account: a.pubkey,
        program,
        mint: info.mint,
        delegate: info.delegate,
        delegatedAmount: info.delegatedAmount?.amount ?? '0',
        decimals: info.delegatedAmount?.decimals ?? info.tokenAmount.decimals,
      });
    }
  }
  return out;
}

const REVOKE = 5;

export function revokeIx(account: string, owner: string, program: string) {
  return new TransactionInstruction({
    programId: new PublicKey(program),
    keys: [
      { pubkey: new PublicKey(account), isSigner: false, isWritable: true },
      { pubkey: new PublicKey(owner), isSigner: true, isWritable: false },
    ],
    data: Buffer.from([REVOKE]),
  });
}

/** Unsigned transaction revoking the given approvals (only ones currently on the wallet). */
export async function buildRevokeTransaction(owner: string, accounts: string[]) {
  const current = await listApprovals(owner);
  const chosen = current.filter((a) => accounts.includes(a.account)).slice(0, 20);
  if (chosen.length === 0) return null;
  const bh = await getLatestBlockhash();
  const msg = new TransactionMessage({
    payerKey: new PublicKey(owner),
    recentBlockhash: bh.blockhash,
    instructions: chosen.map((a) => revokeIx(a.account, owner, a.program)),
  }).compileToV0Message();
  return { transaction: Buffer.from(new VersionedTransaction(msg).serialize()).toString('base64'), count: chosen.length };
}

/** True when every instruction is an SPL Revoke signed by `owner` — nothing else may ride along. */
export function isRevokeOnly(message: VersionedMessage, owner: string): boolean {
  if (message.addressTableLookups.length > 0) return false;
  const keys = message.staticAccountKeys;
  if (!keys[0]?.equals(new PublicKey(owner))) return false;
  return (
    message.compiledInstructions.length > 0 &&
    message.compiledInstructions.every((ix) => {
      const program = keys[ix.programIdIndex]?.toBase58();
      if (program !== TOKEN_PROGRAM && program !== TOKEN_2022_PROGRAM) return false;
      if (ix.data.length !== 1 || ix.data[0] !== REVOKE || ix.accountKeyIndexes.length !== 2) return false;
      return keys[ix.accountKeyIndexes[1]!]?.toBase58() === owner;
    })
  );
}
