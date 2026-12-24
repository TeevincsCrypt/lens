import 'server-only';
import { hasDatabase } from '@/lib/config';
import type { Repository } from './types';

const unconfigured: Repository = {
  configured: false,
  listStrategies: async () => [],
  getStrategy: async () => null,
  getDashboard: async () => null,
};

/** The single, real data source. Without DATABASE_URL every view is an honest empty state. */
export async function getRepository(): Promise<Repository> {
  if (!hasDatabase()) return unconfigured;
  const { liveRepository } = await import('./live');
  return liveRepository;
}

export type * from './types';
