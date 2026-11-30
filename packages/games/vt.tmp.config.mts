import { defineConfig } from 'vitest/config';
export default defineConfig({
  root: '/home/user/nocap-app/apps/api',
  resolve: { alias: { '@nocap/games': '/home/user/nocap-app/packages/games/src/index.ts' } },
  test: {
    setupFiles: ['/home/user/nocap-app/apps/api/test/preload-maps.ts'],
    include: ['src/**/*.test.ts'],
    poolMatchGlobs: [['**/*.integration.test.ts', 'threads']],
    testTimeout: 60000,
  },
});
