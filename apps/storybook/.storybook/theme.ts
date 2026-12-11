export type ColorScheme = 'light' | 'dark';
export type ThemePreference = ColorScheme | 'system';

export const darkColorSchemeQuery = '(prefers-color-scheme: dark)';

export function readThemePreference(value: unknown): ThemePreference {
  return value === 'dark' || value === 'system' ? value : 'light';
}

export function resolveColorScheme(preference: ThemePreference, systemIsDark: boolean): ColorScheme {
  if (preference === 'system') return systemIsDark ? 'dark' : 'light';
  return preference;
}
