import { defineConfig, devices } from '@playwright/test';

const origin = 'http://127.0.0.1:4318';
const scopedOrigin = 'http://127.0.0.1:4328';
const recoveryOrigin = 'http://127.0.0.1:4338';
const demonstration = process.env.NARYS_BROWSER_DEMO_PROJECT;
const servers = [
  { project: 'chromium', origin, fixture: '' },
  { project: 'scoped-chromium', origin: scopedOrigin, fixture: ' scoped' },
  { project: 'scope-recovery-chromium', origin: recoveryOrigin, fixture: ' work-limit' },
] as const;

export default defineConfig({
  testDir: './tests/browser',
  use: {
    baseURL: origin,
    trace: 'retain-on-failure',
    ...(demonstration === undefined
      ? {}
      : {
          video: { mode: 'on', size: { width: 1280, height: 720 } },
          launchOptions: { slowMo: 350 },
        }),
  },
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
  webServer: servers
    .filter(({ project }) => demonstration === undefined || project === demonstration)
    .map(({ origin, fixture }) => ({
      command: `pnpm exec tsx tests/browser/server.ts ${origin}${fixture}`,
      url: `${origin}/api/auth/ok`,
      timeout: 60_000,
      gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 5_000 },
    })),
});
