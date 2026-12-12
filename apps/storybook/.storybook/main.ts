import type { StorybookConfig } from '@storybook/react-vite';
import tailwindcss from '@tailwindcss/vite';

const config: StorybookConfig = {
  stories: [
    '../src/Primitives/*.stories.tsx',
    '../src/better-auth-ui/**/*.stories.tsx',
    '../src/shadcn/sidebar-07/*.stories.tsx',
    '../src/{NarysRepositoryExtraction,ManagedRepositoryWorkspace,RepositorySelection}.stories.tsx',
    '../src/narys-repository/{Components,Primitives}/**/*.stories.tsx',
    '../src/*Glyph.stories.tsx',
    '../src/ProjectionComponents.stories.tsx',
    '../src/ScopedProjection.stories.tsx',
    '../src/ScopedTaskBoard.stories.tsx',
    '../src/ScopedWorkflow.stories.tsx',
    '../src/ScopedWitnessSources.stories.tsx',
    '../src/CapabilityInspection.stories.tsx',
    '../src/RelationshipContributions.stories.tsx',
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
        'react-intl',
        '@ui-sdk/react',
        '@tanstack/react-query',
      ],
    },
  }),
};

export default config;
