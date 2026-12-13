import type { StorybookConfig } from '@storybook/react-vite';
import tailwindcss from '@tailwindcss/vite';

const config: StorybookConfig = {
  stories: [
    '../src/Foundations/*.stories.tsx',
    '../src/Primitives/*.stories.tsx',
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
    plugins: [...(vite.plugins ?? []), tailwindcss()],
    resolve: {
      ...vite.resolve,
      dedupe: [
        ...(vite.resolve?.dedupe ?? []),
        'react',
        'react-dom',
        '@ui-sdk/react',
        '@tanstack/react-query',
      ],
    },
  }),
};

export default config;
