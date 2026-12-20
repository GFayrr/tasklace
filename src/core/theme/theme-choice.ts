import { isOneOf } from '../one-of';
import { GRAPHITE } from './graphite';
import { SAND_GRAPHITE } from './sand-graphite';
import type { Theme } from './theme';
import { isThemeFileName, type CustomTheme, type ThemeFileName } from './theme-file';

export const OFFICIAL_THEME_IDS = ['sand-graphite', 'graphite'] as const;

export type OfficialThemeId = (typeof OFFICIAL_THEME_IDS)[number];

export const OFFICIAL_THEMES: Readonly<Record<OfficialThemeId, Theme>> = {
  'sand-graphite': SAND_GRAPHITE,
  graphite: GRAPHITE,
};

export type ThemeChoice =
  | { readonly kind: 'official'; readonly theme: OfficialThemeId }
  | { readonly kind: 'system' }
  | { readonly kind: 'custom'; readonly file: ThemeFileName };

const DEFAULT_THEME_ID: OfficialThemeId = 'sand-graphite';

export const DEFAULT_THEME_CHOICE: ThemeChoice = { kind: 'official', theme: DEFAULT_THEME_ID };

const LIGHT_SYSTEM_THEME: OfficialThemeId = 'sand-graphite';
const DARK_SYSTEM_THEME: OfficialThemeId = 'graphite';

/** Reads the choice of a theme from an untrusted value, or returns null when it is not exactly such a choice. */
export function readThemeChoice(value: unknown): ThemeChoice | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const keys = Object.keys(value).sort().join(',');
  const kind: unknown = Reflect.get(value, 'kind');
  if (kind === 'system') {
    return keys === 'kind' ? { kind } : null;
  }
  if (kind === 'custom') {
    const file: unknown = Reflect.get(value, 'file');
    return keys === 'file,kind' && isThemeFileName(file) ? { kind, file } : null;
  }
  const theme: unknown = Reflect.get(value, 'theme');
  return kind === 'official' && keys === 'kind,theme' && isOneOf(OFFICIAL_THEME_IDS, theme)
    ? { kind, theme }
    : null;
}

/** Gives the theme a choice stands for, the choice of the system giving the light or the dark official theme as the system prefers, and a custom theme that is not among those given giving the default theme. */
export function themeOfChoice(
  choice: ThemeChoice,
  systemPrefersDark: boolean,
  customThemes: readonly CustomTheme[],
): Theme {
  if (choice.kind === 'official') {
    return OFFICIAL_THEMES[choice.theme];
  }
  if (choice.kind === 'system') {
    return OFFICIAL_THEMES[systemPrefersDark ? DARK_SYSTEM_THEME : LIGHT_SYSTEM_THEME];
  }
  return (
    customThemes.find((theme) => theme.fileName === choice.file)?.colors ??
    OFFICIAL_THEMES[DEFAULT_THEME_ID]
  );
}
