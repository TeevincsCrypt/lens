/** Well-known Solana mints used across classification, pricing and sizing. */
export const NATIVE_SOL = 'SOL';
export const WSOL_MINT = 'So11111111111111111111111111111111111111112';
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const USDT_MINT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';

export const SOL_DECIMALS = 9;
export const LAMPORTS_PER_SOL = 1_000_000_000n;

/** Quote assets: a trade between a quote asset and a token is a buy/sell. */
export const QUOTE_MINTS: ReadonlySet<string> = new Set([NATIVE_SOL, USDC_MINT, USDT_MINT]);
export const STABLE_MINTS: ReadonlySet<string> = new Set([USDC_MINT, USDT_MINT]);

/** Normalise wSOL to the single SOL asset id used throughout LENS. */
export function normaliseMint(mint: string): string {
  return mint === WSOL_MINT ? NATIVE_SOL : mint;
}

export function isQuote(mint: string): boolean {
  return QUOTE_MINTS.has(normaliseMint(mint));
}
