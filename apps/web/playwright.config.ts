import { defineConfig } from '@playwright/test';
import { phone } from './e2e/helpers';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  // One shared local database: one test at a time.
  workers: 1,
  use: { ...phone },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts$/ },
    // Primary target: a 390px-wide budget Android phone.
    { name: 'phone', dependencies: ['setup'], testIgnore: /auth\.setup\.ts$/ },
  ],
  webServer: {
    command: 'pnpm build && pnpm start',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
