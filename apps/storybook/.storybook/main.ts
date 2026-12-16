import type { StorybookConfig } from '@storybook/react-vite';
import tailwindcss from '@tailwindcss/vite';
import { overviewPlugin } from './overview-plugin.ts';

const config: StorybookConfig = {
  stories: [
    '../src/Foundations/*.stories.tsx',
    '../src/Primitives/*.stories.tsx',
    '../src/Components/*.stories.tsx',
    '../src/Patterns/*.stories.tsx',
    '../src/Journeys/*.stories.tsx',
    '../src/better-auth-ui/**/*.stories.tsx',
    '../src/shadcn/sidebar-07/*.stories.tsx',
  ],
  addons: ['@storybook/addon-a11y', '@storybook/addon-vitest'],
  framework: '@storybook/react-vite',
  core: {
    disableTelemetry: true,
  },
  viteFinal: (vite) => ({
    ...vite,
    plugins: [...(vite.plugins ?? []), tailwindcss(), overviewPlugin],
    resolve: {
      ...vite.resolve,
      dedupe: [
        ...(vite.resolve?.dedupe ?? []),
        'react',
        'react-dom',
        '@ui-sdk/react',
        '@xyflow/react',
        '@tanstack/react-query',
      ],
    },
  }),
};

export default config;
