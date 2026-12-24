import { json } from '@/server/auth/request';
import { searchTokens } from '@/server/solana/jupiter';

/** Token picker: Jupiter token search (symbol, name or mint). */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get('q')?.trim() ?? '';
  if (q.length < 2 || q.length > 64) return json({ tokens: [] });
  try {
    const tokens = await searchTokens(q);
    return json({
      tokens: tokens.map((t) => ({
        mint: t.mint, symbol: t.symbol, name: t.name, decimals: t.decimals, logoUrl: t.logoUrl, liquidityUsd: t.liquidityUsd,
        verified: t.verified, riskFlags: t.riskFlags,
      })),
    });
  } catch {
    return json({ error: 'search_unavailable', message: 'Token search is unavailable right now.' }, 503);
  }
}
