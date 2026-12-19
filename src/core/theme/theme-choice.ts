import { isOneOf } from '../one-of';
import { GRAPHITE } from './graphite';
import { SAND_GRAPHITE } from './sand-graphite';
import type { Theme } from './theme';

export const OFFICIAL_THEME_IDS = ['sand-graphite', 'graphite'] as const;

export type OfficialThemeId = (typeof OFFICIAL_THEME_IDS)[number];

export const OFFICIAL_THEMES: Readonly<Record<OfficialThemeId, Theme>> = {
  'sand-graphite': SAND_GRAPHITE,
  graphite: GRAPHITE,
};

export type ThemeChoice =
  { readonly kind: 'official'; readonly theme: OfficialThemeId } | { readonly kind: 'system' };

export const DEFAULT_THEME_CHOICE: ThemeChoice = { kind: 'official', theme: 'sand-graphite' };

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
  const theme: unknown = Reflect.get(value, 'theme');
  return kind === 'official' && keys === 'kind,theme' && isOneOf(OFFICIAL_THEME_IDS, theme)
    ? { kind, theme }
    : null;
}

/** Gives the theme a choice stands for, the choice of the system giving the light or the dark official theme as the system prefers. */
export function themeOfChoice(choice: ThemeChoice, systemPrefersDark: boolean): Theme {
  if (choice.kind === 'official') {
    return OFFICIAL_THEMES[choice.theme];
  }
  return OFFICIAL_THEMES[systemPrefersDark ? DARK_SYSTEM_THEME : LIGHT_SYSTEM_THEME];
}

/** Tells whether two choices of a theme are the same. */
export function isSameThemeChoice(first: ThemeChoice, second: ThemeChoice): boolean {
  return (
    first.kind === second.kind &&
    (first.kind === 'system' || (second.kind === 'official' && first.theme === second.theme))
  );
}
