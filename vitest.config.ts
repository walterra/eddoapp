import { resolve } from 'path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      'tailwindcss/version.js': resolve(
        __dirname,
        'packages/web-client/src/tailwindcss-version-shim.js',
      ),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./test/setup.js'],
    include: [
      'packages/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
      'scripts/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
      'e2e/visual/**/*.test.ts',
    ],
    exclude: ['**/*.e2e.test.ts', '**/integration-tests/**'],
    testTimeout: 10000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: [
        'packages/web-client/src/**/*.{ts,tsx}',
        'packages/core-shared/src/**/*.ts',
        'packages/core-server/src/**/*.ts',
      ],
      exclude: ['**/*.test.{ts,tsx}', '**/*.d.ts', '**/test-*.{ts,tsx}', '**/index.ts'],
      thresholds: {
        // Baseline measured with Vitest 4 V8 coverage remapping.
        // Increase these as test coverage improves.
        lines: 10,
        functions: 32,
        branches: 28,
        statements: 10,
      },
    },
    projects: [
      {
        name: 'unit',
        resolve: {
          alias: {
            'tailwindcss/version.js': resolve(
              __dirname,
              'packages/web-client/src/tailwindcss-version-shim.js',
            ),
            '@eddo/core-client': resolve(__dirname, 'packages/core-client/src'),
            '@eddo/core-instrumentation': resolve(__dirname, 'packages/core-instrumentation/src'),
            '@eddo/assistant-server': resolve(__dirname, 'packages/assistant-server/src'),
            '@eddo/core-server': resolve(__dirname, 'packages/core-server/src'),
            '@eddo/core-shared': resolve(__dirname, 'packages/core-shared/src'),
          },
        },
        test: {
          globals: true,
          environment: 'jsdom',
          setupFiles: ['./test/setup.js'],
          include: [
            'packages/web-client/src/**/*.test.{ts,tsx}',
            'packages/web-api/src/**/*.test.ts',
            'packages/core-shared/src/**/*.test.ts',
            'packages/core-server/src/**/*.test.ts',
            'packages/core-client/src/**/*.test.ts',
            'packages/core-instrumentation/src/**/*.test.ts',
            'packages/assistant-server/src/**/*.test.ts',
            'packages/mcp_server/src/**/*.test.ts',
            'packages/chat-agent/skills/**/*.test.js',
            'packages/telegram_bot/src/**/*.test.ts',
            'packages/printer_service/src/**/*.test.ts',
            'packages/setup/src/**/*.test.ts',
            'scripts/benchmarks/*.test.ts',
            'scripts/integration_process_cleanup.test.ts',
            'scripts/no_zod_policy.test.ts',
            'scripts/backup-interactive.test.ts',
            'scripts/backup_*.test.ts',
            'scripts/backup-retention.test.ts',
            'scripts/backup-scheduler.test.ts',
            'scripts/create-release-pr.test.js',
            'e2e/visual/**/*.test.ts',
          ],
          exclude: ['**/node_modules/**', '**/*.e2e.test.ts', '**/integration-tests/**'],
          testTimeout: 10000,
        },
      },
      {
        name: 'integration',
        resolve: {
          alias: {
            'tailwindcss/version.js': resolve(
              __dirname,
              'packages/web-client/src/tailwindcss-version-shim.js',
            ),
            '@eddo/core-client': resolve(__dirname, 'packages/core-client/src'),
            '@eddo/core-server': resolve(__dirname, 'packages/core-server/src'),
            '@eddo/core-shared': resolve(__dirname, 'packages/core-shared/src'),
          },
        },
        test: {
          globals: true,
          environment: 'node',
          include: ['packages/mcp_server/src/integration-tests/**/*.test.ts'],
          testTimeout: 60000,
        },
      },
      {
        name: 'e2e',
        resolve: {
          alias: {
            'tailwindcss/version.js': resolve(
              __dirname,
              'packages/web-client/src/tailwindcss-version-shim.js',
            ),
            '@eddo/core-client': resolve(__dirname, 'packages/core-client/src'),
            '@eddo/core-server': resolve(__dirname, 'packages/core-server/src'),
            '@eddo/core-shared': resolve(__dirname, 'packages/core-shared/src'),
          },
        },
        test: {
          globals: true,
          environment: 'node',
          globalSetup: ['./test/e2e-global-setup.ts'],
          setupFiles: ['./test/e2e-setup.js'],
          include: ['scripts/__tests__/e2e/*.e2e.test.ts'],
          testTimeout: 60000,
          // Run e2e tests sequentially to avoid race conditions with shared testcontainer
          fileParallelism: false,
        },
      },
    ],
  },
});
