import { currentSession, json } from '@/server/auth/request';

export async function GET() {
  const s = await currentSession();
  return json({ wallet: s?.wallet ?? null });
}
