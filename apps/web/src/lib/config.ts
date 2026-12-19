/** Server-side configuration. Never import from client components. */
export type DataMode = 'demo' | 'live';

export function dataMode(): DataMode {
  const explicit = process.env.LENS_DATA_MODE;
  if (explicit === 'live' || explicit === 'demo') return explicit;
  return process.env.DATABASE_URL ? 'live' : 'demo';
}
