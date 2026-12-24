import { PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';

export const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const ATA_PROGRAM_ID = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');

export function associatedTokenAddress(owner: PublicKey, mint: PublicKey, tokenProgram = TOKEN_PROGRAM_ID): PublicKey {
  return PublicKey.findProgramAddressSync([owner.toBuffer(), tokenProgram.toBuffer(), mint.toBuffer()], ATA_PROGRAM_ID)[0];
}

/** Associated Token Account program: CreateIdempotent (instruction 1). */
export function createAtaIdempotentIx(payer: PublicKey, owner: PublicKey, mint: PublicKey, tokenProgram = TOKEN_PROGRAM_ID) {
  const ata = associatedTokenAddress(owner, mint, tokenProgram);
  return new TransactionInstruction({
    programId: ATA_PROGRAM_ID,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: tokenProgram, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
}

/** SPL Token TransferChecked (instruction 12): amount u64 LE, decimals u8. */
export function transferCheckedIx(p: {
  source: PublicKey;
  mint: PublicKey;
  destination: PublicKey;
  owner: PublicKey;
  amount: bigint;
  decimals: number;
  tokenProgram?: PublicKey;
}) {
  const data = Buffer.alloc(10);
  data.writeUInt8(12, 0);
  data.writeBigUInt64LE(p.amount, 1);
  data.writeUInt8(p.decimals, 9);
  return new TransactionInstruction({
    programId: p.tokenProgram ?? TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: p.source, isSigner: false, isWritable: true },
      { pubkey: p.mint, isSigner: false, isWritable: false },
      { pubkey: p.destination, isSigner: false, isWritable: true },
      { pubkey: p.owner, isSigner: true, isWritable: false },
    ],
    data,
  });
}

/**
 * Instructions that pay one profit-share amount from the follower to `recipient`.
 * SOL: a system transfer. SPL (USDC/USDT): create the recipient's token account if
 * missing (idempotent), then TransferChecked from the follower's token account.
 */
export function feeTransferIxs(p: {
  follower: PublicKey;
  recipient: PublicKey;
  mint: string; // 'SOL' or an SPL mint
  amount: bigint;
  decimals: number;
  recipientAtaMissing: boolean;
}): TransactionInstruction[] {
  if (p.amount <= 0n) return [];
  if (p.mint === 'SOL') {
    return [SystemProgram.transfer({ fromPubkey: p.follower, toPubkey: p.recipient, lamports: p.amount })];
  }
  const mint = new PublicKey(p.mint);
  const out: TransactionInstruction[] = [];
  if (p.recipientAtaMissing) out.push(createAtaIdempotentIx(p.follower, p.recipient, mint));
  out.push(
    transferCheckedIx({
      source: associatedTokenAddress(p.follower, mint),
      mint,
      destination: associatedTokenAddress(p.recipient, mint),
      owner: p.follower,
      amount: p.amount,
      decimals: p.decimals,
    }),
  );
  return out;
}
