import type { Decorator } from '@storybook/react-vite';
import { createContext, useContext, useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react';
import { darkColorSchemeQuery, readThemePreference, resolveColorScheme, type ColorScheme, type ThemePreference } from './theme';

const ColorSchemeContext = createContext<ColorScheme>('light');

export function useCatalogColorScheme() {
  return useContext(ColorSchemeContext);
}

function subscribeToSystemTheme(onChange: () => void) {
  const media = window.matchMedia(darkColorSchemeQuery);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function systemIsDark() {
  return window.matchMedia(darkColorSchemeQuery).matches;
}

function PreviewTheme({ preference, children }: { preference: ThemePreference; children: ReactNode }) {
  const prefersDark = useSyncExternalStore(subscribeToSystemTheme, systemIsDark, () => false);
  const colorScheme = resolveColorScheme(preference, prefersDark);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const previousTheme = root.getAttribute('data-storybook-theme');
    const previousDark = root.classList.contains('dark');
    root.setAttribute('data-storybook-theme', colorScheme);
    root.classList.toggle('dark', colorScheme === 'dark');

    return () => {
      if (previousTheme === null) root.removeAttribute('data-storybook-theme');
      else root.setAttribute('data-storybook-theme', previousTheme);
      root.classList.toggle('dark', previousDark);
    };
  }, [colorScheme]);

  return <ColorSchemeContext.Provider value={colorScheme}>{children}</ColorSchemeContext.Provider>;
}

export const withCatalogTheme: Decorator = (Story, { globals }) => (
  <PreviewTheme preference={readThemePreference(globals.theme)}>
    <Story />
  </PreviewTheme>
);
