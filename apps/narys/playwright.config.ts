import { defineConfig, devices } from '@playwright/test';

const origin = 'http://127.0.0.1:4318';
const repositoryOrigin = 'http://127.0.0.1:4320';
const fullRepositoryOrigin = 'http://127.0.0.1:4322';

export default defineConfig({
  testDir: './tests/browser',
  use: { baseURL: origin, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: `pnpm exec tsx tests/browser/server.ts ${origin}`,
      url: `${origin}/api/auth/ok`,
      timeout: 60_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
    {
      command: `pnpm exec tsx tests/browser/server.ts ${repositoryOrigin} --repository-onboarding`,
      url: `${repositoryOrigin}/api/auth/ok`,
      timeout: 60_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
    {
      command: `pnpm exec tsx tests/browser/server.ts ${fullRepositoryOrigin} --repository-onboarding --full-repository`,
      url: `${fullRepositoryOrigin}/api/auth/ok`,
      timeout: 60_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
  ],
});
