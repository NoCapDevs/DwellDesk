import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Fixed clock zone for every test: business dates are Asia/Kolkata.
    env: { TZ: 'Asia/Kolkata' },
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/index.ts', 'src/**/index.ts'],
      thresholds: {
        branches: 95,
        functions: 95,
        lines: 95,
        statements: 95,
      },
    },
  },
});
