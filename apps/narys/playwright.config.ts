import { defineConfig, devices } from '@playwright/test';

const origin = 'http://127.0.0.1:4318';
const scopedOrigin = 'http://127.0.0.1:4328';
const recoveryOrigin = 'http://127.0.0.1:4338';

export default defineConfig({
  testDir: './tests/browser',
  use: { baseURL: origin, trace: 'retain-on-failure' },
  projects: [
    {
      name: 'chromium',
      testIgnore: ['**/scoped-structure.spec.ts', '**/scope-recovery.spec.ts'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'scoped-chromium',
      testMatch: '**/scoped-structure.spec.ts',
      use: { ...devices['Desktop Chrome'], baseURL: scopedOrigin },
    },
    {
      name: 'scope-recovery-chromium',
      testMatch: '**/scope-recovery.spec.ts',
      use: { ...devices['Desktop Chrome'], baseURL: recoveryOrigin },
    },
  ],
  webServer: [
    {
      command: `pnpm exec tsx tests/browser/server.ts ${origin}`,
      url: `${origin}/api/auth/ok`,
      timeout: 60_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
    {
      command: `pnpm exec tsx tests/browser/server.ts ${scopedOrigin} scoped`,
      url: `${scopedOrigin}/api/auth/ok`,
      timeout: 60_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
    {
      command: `pnpm exec tsx tests/browser/server.ts ${recoveryOrigin} work-limit`,
      url: `${recoveryOrigin}/api/auth/ok`,
      timeout: 60_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
  ],
});
