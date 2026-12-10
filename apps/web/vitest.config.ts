import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    env: { TZ: 'Asia/Kolkata' },
    // Playwright owns e2e/; vitest runs unit tests only.
    exclude: ['e2e/**', 'node_modules/**', '.next/**'],
  },
});
