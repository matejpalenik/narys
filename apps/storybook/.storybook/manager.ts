import { GLOBALS_UPDATED, SET_GLOBALS } from 'storybook/internal/core-events';
import { addons } from 'storybook/manager-api';
import { themes } from 'storybook/theming';
import { darkColorSchemeQuery, readThemePreference, resolveColorScheme, type ColorScheme } from './theme';

addons.register('narys/theme', (api) => {
  const systemTheme = window.matchMedia(darkColorSchemeQuery);
  let preference = readThemePreference(api.getGlobals().theme);
  let currentScheme: ColorScheme | undefined;

  const syncTheme = () => {
    const colorScheme = resolveColorScheme(preference, systemTheme.matches);
    if (colorScheme === currentScheme) return;

    currentScheme = colorScheme;
    addons.setConfig({ theme: themes[colorScheme] });
    document.documentElement.style.colorScheme = colorScheme;
  };

  const onGlobals = ({ globals }: { globals: { theme?: unknown } }) => {
    preference = readThemePreference(globals.theme);
    syncTheme();
  };

  api.on(SET_GLOBALS, onGlobals);
  api.on(GLOBALS_UPDATED, onGlobals);
  systemTheme.addEventListener('change', syncTheme);
  syncTheme();
});
