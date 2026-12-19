import 'server-only';
import { dataMode } from '@/lib/config';
import { demoRepository } from './demo';
import type { Repository } from './types';

export async function getRepository(): Promise<Repository> {
  if (dataMode() === 'live') {
    const { liveRepository } = await import('./live');
    return liveRepository;
  }
  return demoRepository;
}

export type * from './types';
