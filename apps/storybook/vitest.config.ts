import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

const connected = process.env.NARYS_TEST_LIVE_OVERVIEW === '1';

export default defineConfig({
  resolve: { dedupe: ['react', 'react-dom', '@ui-sdk/react', '@xyflow/react'] },
  optimizeDeps: {
    include: [
      '@xyflow/react',
      '@ui-sdk/react/agent',
      '@ui-sdk/react/alert-dialog',
      '@ui-sdk/react/avatar',
      '@ui-sdk/react/button',
      '@ui-sdk/react/calendar',
      '@ui-sdk/react/checkbox',
      '@ui-sdk/react/collapsible',
      '@ui-sdk/react/combobox',
      '@ui-sdk/react/dialog',
      '@ui-sdk/react/input',
      '@ui-sdk/react/menu',
      '@ui-sdk/react/otp-input',
      '@ui-sdk/react/popover',
      '@ui-sdk/react/primitive',
      '@ui-sdk/react/progress',
      '@ui-sdk/react/radio',
      '@ui-sdk/react/select',
      '@ui-sdk/react/separator',
      '@ui-sdk/react/shortcuts',
      '@ui-sdk/react/slider',
      '@ui-sdk/react/switch',
      '@ui-sdk/react/tabs',
      '@ui-sdk/react/toast',
      '@ui-sdk/react/toggle',
      '@ui-sdk/react/toolbar',
      '@ui-sdk/react/tooltip',
      '@ui-sdk/react/label',
      '@ui-sdk/react/field',
      '@ui-sdk/react/textarea',
      'react-email',
    ],
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'golden-contract',
          include: ['fixtures/golden/*.test.ts', 'fixtures/projection/*.test.ts'],
          testTimeout: 15_000,
        },
      },
      {
        extends: true,
        plugins: [storybookTest({ configDir: '.storybook', tags: { include: ['narys-catalog'] } })],
        // Exercise the real preview process and keep exports out of the browser bundle.
        ...(connected && {
          server: {
            proxy: {
              '^/__narys/live-overview(?:\\?|$)': {
                target: 'http://127.0.0.1:6006',
                changeOrigin: true,
                rewrite: (path: string) =>
                  path.replace('/__narys/live-overview', '/__narys/overview'),
              },
            },
          },
        }),
        define: {
          'import.meta.env.NARYS_CATALOG_TEST': 'true',
          'import.meta.env.NARYS_CONNECTED_TEST': JSON.stringify(connected),
        },
        test: {
          name: 'storybook',
          // Finish the golden projection checks before starting all four browser profiles.
          sequence: { groupOrder: 1 },
          browser: {
            enabled: true,
            headless: true,
            instances: (['light', 'dark'] as const).flatMap((colorScheme) =>
              [
                { size: 'desktop', width: 1440, height: 900 },
                { size: 'narrow', width: 320, height: 720 },
              ].map(({ size, width, height }) => ({
                browser: 'chromium' as const,
                name: 'storybook-' + size + (colorScheme === 'dark' ? '-dark' : ''),
                viewport: { width, height },
                provider: playwright({ contextOptions: { colorScheme } }),
              })),
            ),
          },
        },
      },
    ],
  },
});
