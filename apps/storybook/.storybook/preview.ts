import type { Preview } from '@storybook/react-vite';
import '@narys/ui/globals.css';
import './preview-theme.css';
import { withCatalogTheme } from './preview-theme';
import { verifyCatalogLayout } from './verify-catalog-layout';

// The addon defaults to 1200 × 900. Standalone browser tests control their own viewport.
const testViewport =
  import.meta.env.NARYS_CATALOG_TEST && typeof window !== 'undefined'
    ? { width: window.innerWidth, height: window.innerHeight }
    : undefined;

const preview: Preview = {
  decorators: [withCatalogTheme],
  beforeEach: ({ globals, parameters }) => {
    if (
      testViewport &&
      globals.viewport?.value === 'catalog' &&
      (window.innerWidth !== testViewport.width || window.innerHeight !== testViewport.height)
    ) {
      throw new Error(
        `Expected a ${testViewport.width} × ${testViewport.height} preview. Got ${window.innerWidth} × ${window.innerHeight}.`,
      );
    }
    const root = document.documentElement;
    const direction = root.dir;
    if (parameters.verifyRtl) root.dir = 'rtl';
    return () => {
      root.dir = direction;
    };
  },
  afterEach: verifyCatalogLayout,
  initialGlobals: {
    theme:
      testViewport && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    ...(testViewport && { viewport: { value: 'catalog', isRotated: false } }),
  },
  globalTypes: {
    theme: {
      name: 'Theme',
      toolbar: {
        title: 'Theme',
        icon: 'contrast',
        items: [
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark' },
          { value: 'system', title: 'System' },
        ],
      },
    },
  },
  parameters: {
    ...(testViewport && {
      viewport: { options: { catalog: { name: 'Catalog', styles: testViewport } } },
    }),
    a11y: { test: 'error' },
    layout: 'fullscreen',
    options: {
      storySort: {
        order: [
          'Narys',
          ['Foundations', 'Primitives', 'Components', 'Patterns', 'Screens', 'Journeys'],
        ],
      },
    },
  },
};

export default preview;
