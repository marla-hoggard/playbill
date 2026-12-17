import { defineConfig } from 'vitest/config';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    globalSetup: ['./tests/global-setup.ts'],
    setupFiles: ['./tests/setup.ts'],
    include: [
      'tests/**/*.test.ts',
      'actions/**/*.test.ts',
      'server/**/*.test.ts',
      'app/**/*.test.ts',
      'lib/**/*.test.ts',
      'components/**/*.test.ts',
    ],
    // Fixed values so tests never depend on .env. Better Auth only needs a secret for signing
    env: {
      BETTER_AUTH_SECRET: 'test-secret-not-for-production-use-0123456789',
      BETTER_AUTH_URL: 'http://localhost:3000',
    },
    clearMocks: true,
    testTimeout: 10_000,
    hookTimeout: 60_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: [
        'node_modules/**',
        'tests/**',
        '**/*.d.ts',
        '**/*.config.*',
        '**/migrations/**',
        'app/**',
        'components/**',
        'lib/**',
        'server/auth/**',
        'actions/**',
      ],
    },
  },
  resolve: {
    alias: [
      // Swap the real package (which throws outside the react-server condition) for an empty stub
      {
        find: /^server-only$/,
        replacement: path.resolve(__dirname, 'tests/utils/server-only-stub.ts'),
      },
      // "@/..." -> project root. Anchored so scoped packages like "@tanstack/..." are untouched
      {
        find: /^@\//,
        replacement: __dirname + '/',
      },
    ],
  },
});
