import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      // 'server-only' throws outside React Server Components; tests run server modules directly.
      'server-only': path.resolve(import.meta.dirname, 'test/stubs/server-only.ts'),
    },
  },
  // Integration suites reset the same test database, so files run one at a time.
  test: { environment: 'node', testTimeout: 30_000, hookTimeout: 30_000, fileParallelism: false },
});
