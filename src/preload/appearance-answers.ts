import type { Appearance, ThemeAddition } from './bridge-contract';
import { isOneOf } from '../core/one-of';
import { THEME_COLORS } from '../core/theme/theme';
import { readThemeChoice } from '../core/theme/theme-choice';
import {
  isThemeFileName,
  PLAIN_THEME_ISSUES,
  readThemeColors,
  themeNameOf,
} from '../core/theme/theme-file';

/** Reads a field of a value of any shape. */
function field(value: unknown, name: string): unknown {
  return Reflect.get(Object(value), name);
}

/** Tells whether an answer or an event is the appearance of this computer: the theme chosen, the custom themes with their colors, and those that cannot be used. */
export function isAppearance(value: unknown): value is Appearance {
  const customThemes = field(value, 'customThemes');
  const refusedThemes = field(value, 'refusedThemes');
  const unreadThemes = field(value, 'unreadThemes');
  const lostTheme = field(value, 'lostTheme');
  return (
    readThemeChoice(field(value, 'choice')) !== null &&
    Array.isArray(customThemes) &&
    customThemes.every(isCustomTheme) &&
    Array.isArray(refusedThemes) &&
    refusedThemes.every(isRefusedTheme) &&
    Number.isSafeInteger(unreadThemes) &&
    Number(unreadThemes) >= 0 &&
    (lostTheme === null || isThemeFileName(lostTheme))
  );
}

/** Tells whether an answer is the outcome of adding a theme: the theme added with the appearance it leads to, or the file refused. */
export function isThemeAddition(value: unknown): value is ThemeAddition {
  const kind = field(value, 'kind');
  return (
    (kind === 'added' &&
      isThemeFileName(field(value, 'file')) &&
      isAppearance(field(value, 'appearance'))) ||
    (kind === 'refused' && isRefusedTheme(field(value, 'refused')))
  );
}

/** Tells whether a value is a custom theme, with its file, its name and its 17 colors. */
function isCustomTheme(value: unknown): boolean {
  return (
    isThemeFileName(field(value, 'fileName')) &&
    themeNameOf(field(value, 'name')) !== null &&
    readThemeColors(field(value, 'colors')).ok
  );
}

/** Tells whether a value names a theme file that cannot be used and what is wrong with it. */
function isRefusedTheme(value: unknown): boolean {
  const issue = field(value, 'issue');
  const code = field(issue, 'code');
  return (
    typeof field(value, 'fileName') === 'string' &&
    (isOneOf(PLAIN_THEME_ISSUES, code) ||
      (code === 'UNKNOWN_KEY' && typeof field(issue, 'key') === 'string') ||
      (code === 'MISSING_COLOR' && isOneOf(THEME_COLORS, field(issue, 'color'))) ||
      (code === 'INVALID_COLOR' &&
        isOneOf(THEME_COLORS, field(issue, 'color')) &&
        typeof field(issue, 'written') === 'string'))
  );
}
