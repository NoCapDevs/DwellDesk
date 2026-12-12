import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Same as the `@/*` path in tsconfig.json.
    alias: { '@': fileURLToPath(new URL('.', import.meta.url)) },
  },
  test: {
    env: { TZ: 'Asia/Kolkata' },
    // Playwright owns e2e/; vitest runs unit tests only.
    exclude: ['e2e/**', 'node_modules/**', '.next/**'],
  },
});
