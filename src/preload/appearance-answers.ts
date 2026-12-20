import type { Appearance, ThemeAddition } from './bridge-contract';
import { isOneOf } from '../core/one-of';
import { THEME_COLORS } from '../core/theme/theme';
import { readThemeChoice } from '../core/theme/theme-choice';
import {
  isThemeFileName,
  PLAIN_THEME_ISSUES,
  type PlainThemeIssue,
  readThemeColors,
  themeNameOf,
  type ThemeFileIssue,
} from '../core/theme/theme-file';

type DetailedThemeIssue = Exclude<ThemeFileIssue['code'], PlainThemeIssue>;

const DETAILED_ISSUE_CHECKS: Readonly<Record<DetailedThemeIssue, (issue: unknown) => boolean>> = {
  UNKNOWN_KEY: (issue) => typeof field(issue, 'key') === 'string',
  MISSING_COLOR: (issue) => isOneOf(THEME_COLORS, field(issue, 'color')),
  INVALID_COLOR: (issue) =>
    isOneOf(THEME_COLORS, field(issue, 'color')) && typeof field(issue, 'written') === 'string',
};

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
    (lostTheme === null || isLostTheme(lostTheme)) &&
    typeof field(value, 'isFolderUnread') === 'boolean' &&
    typeof field(value, 'isChoiceUnread') === 'boolean'
  );
}

/** Tells whether an answer is the outcome of adding a theme: the theme added, chosen or not, with the appearance it leads to, or the file refused. */
export function isThemeAddition(value: unknown): value is ThemeAddition {
  const kind = field(value, 'kind');
  return (
    (kind === 'added' &&
      isThemeFileName(field(value, 'file')) &&
      isAppearance(field(value, 'appearance'))) ||
    (kind === 'unchosen' && isAppearance(field(value, 'appearance'))) ||
    (kind === 'refused' && isRefusedTheme(field(value, 'refused')))
  );
}

/** Tells whether a value names the file of a chosen theme that cannot be shown and whether the choice of it is kept. */
function isLostTheme(value: unknown): boolean {
  return isThemeFileName(field(value, 'file')) && typeof field(value, 'isChoiceKept') === 'boolean';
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
      (isDetailedIssue(code) && DETAILED_ISSUE_CHECKS[code](issue)))
  );
}

/** Tells whether a value is the code of an issue that comes with details. */
function isDetailedIssue(code: unknown): code is DetailedThemeIssue {
  return typeof code === 'string' && Object.hasOwn(DETAILED_ISSUE_CHECKS, code);
}
