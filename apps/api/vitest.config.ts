import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`.
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts'],
    // Redis specs write throwaway keys; keep them off the shared server in .env.
    env: { REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379' },
  },
});
