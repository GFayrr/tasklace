import { MAX_THEME_FILE_NAME_LENGTH, MAX_THEME_NAME_LENGTH } from '../limits';
import { readText } from '../validation/value-readers';
import { createIssueList } from '../validation/validation-issues';
import { isThemeHexColor } from './contrast';
import { THEME_COLORS, type Theme, type ThemeColor } from './theme';

declare const THEME_FILE_NAME_BRAND: unique symbol;

export type ThemeFileName = string & { readonly [THEME_FILE_NAME_BRAND]: true };

export interface CustomTheme {
  readonly fileName: ThemeFileName;
  readonly name: string;
  readonly colors: Theme;
}

export const PLAIN_THEME_ISSUES = [
  'TOO_LARGE',
  'TOO_MANY_THEMES',
  'UNREADABLE',
  'UNSAFE_FILE_NAME',
  'NOT_A_THEME',
  'NEWER_FORMAT',
  'INVALID_NAME',
  'MISSING_COLORS',
] as const;

export type PlainThemeIssue = (typeof PLAIN_THEME_ISSUES)[number];

export type ThemeFileIssue =
  | { readonly code: PlainThemeIssue }
  | { readonly code: 'UNKNOWN_KEY'; readonly key: string }
  | { readonly code: 'MISSING_COLOR'; readonly color: ThemeColor }
  | { readonly code: 'INVALID_COLOR'; readonly color: ThemeColor; readonly written: string };

export interface RefusedTheme {
  readonly fileName: string;
  readonly issue: ThemeFileIssue;
}

export type ThemeFileReading =
  | { readonly ok: true; readonly name: string; readonly colors: Theme }
  | { readonly ok: false; readonly issue: ThemeFileIssue };

export const THEME_FILE_EXTENSION = 'tasklace-theme';
const THEME_FORMAT = 'tasklace-theme';
const THEME_FORMAT_VERSION = 1;
const THEME_KEYS: readonly string[] = ['format', 'version', 'name', 'colors'];
const COLOR_KEYS: readonly string[] = THEME_COLORS;
const SAFE_FILE_NAME = /^[^.\\/:\p{Cc}][^\\/:\p{Cc}]*\.tasklace-theme$/iu;
const MAX_QUOTED_LENGTH = 32;

/** Tells whether a value is the name of a theme file that can only lead to a file of the folder of themes itself. */
export function isThemeFileName(value: unknown): value is ThemeFileName {
  return (
    typeof value === 'string' &&
    value.length <= MAX_THEME_FILE_NAME_LENGTH &&
    SAFE_FILE_NAME.test(value)
  );
}

/** Gives a value known to be the name of a theme file as one, throwing for any other value since only a programming error can give one. */
export function requireThemeFileName(value: string): ThemeFileName {
  if (!isThemeFileName(value)) {
    throw new TypeError(`Not the name of a theme file: ${value}`);
  }
  return value;
}

/** Reads the untrusted text of a theme file, which holds its format, its version, its name and its 17 colors and nothing else, or tells the first thing wrong with it. */
export function readThemeFile(text: string): ThemeFileReading {
  const data = parsedObject(text);
  if (data?.['format'] !== THEME_FORMAT) {
    return refused({ code: 'NOT_A_THEME' });
  }
  const version = data['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < THEME_FORMAT_VERSION) {
    return refused({ code: 'NOT_A_THEME' });
  }
  if (version > THEME_FORMAT_VERSION) {
    return refused({ code: 'NEWER_FORMAT' });
  }
  const unknownKey = unknownKeyOf(data, THEME_KEYS);
  if (unknownKey !== null) {
    return refused(unknownKey);
  }
  const name = themeNameOf(data['name']);
  if (name === null) {
    return refused({ code: 'INVALID_NAME' });
  }
  const colors = readThemeColors(data['colors']);
  return colors.ok ? { ok: true, name, colors: colors.colors } : colors;
}

/** Reads the 17 colors of a theme from an untrusted value, or tells the first thing wrong with them. */
export function readThemeColors(
  value: unknown,
):
  | { readonly ok: true; readonly colors: Theme }
  | { readonly ok: false; readonly issue: ThemeFileIssue } {
  if (!isObject(value)) {
    return refused({ code: 'MISSING_COLORS' });
  }
  const issue = unknownKeyOf(value, COLOR_KEYS) ?? colorIssueOf(value);
  return issue === null ? { ok: true, colors: copiedColors(value) } : refused(issue);
}

/** Reads the name of a theme without the spaces around it, or returns null for a value that cannot be shown as a name. */
export function themeNameOf(value: unknown): string | null {
  const name = readText({ value, path: 'name' }, createIssueList(), MAX_THEME_NAME_LENGTH);
  return name?.trim() ?? null;
}

/** Wraps what is wrong with a theme as a refused reading. */
function refused(issue: ThemeFileIssue): { readonly ok: false; readonly issue: ThemeFileIssue } {
  return { ok: false, issue };
}

/** Parses a text as a JSON object, giving null for any other text. */
function parsedObject(text: string): Readonly<Record<string, unknown>> | null {
  try {
    const data: unknown = JSON.parse(text);
    return isObject(data) ? data : null;
  } catch (error) {
    if (error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
}

/** Tells whether a value is an object that is not a list. */
function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Finds the first key of an object that is not among those allowed. */
function unknownKeyOf(
  record: Readonly<Record<string, unknown>>,
  allowed: readonly string[],
): ThemeFileIssue | null {
  const key = Object.keys(record).find((each) => !allowed.includes(each));
  return key === undefined ? null : { code: 'UNKNOWN_KEY', key: quoted(key) };
}

/** Finds the first color of a theme that is missing or not written as a hash and six hexadecimal digits. */
function colorIssueOf(record: Readonly<Record<string, unknown>>): ThemeFileIssue | null {
  for (const color of THEME_COLORS) {
    if (!Object.hasOwn(record, color)) {
      return { code: 'MISSING_COLOR', color };
    }
    const written = record[color];
    if (typeof written !== 'string') {
      return { code: 'INVALID_COLOR', color, written: quoted(JSON.stringify(written)) };
    }
    if (!isThemeHexColor(written)) {
      return { code: 'INVALID_COLOR', color, written: quoted(written) };
    }
  }
  return null;
}

/** Copies the colors of a checked record, and nothing else, into a theme. */
function copiedColors(record: Readonly<Record<string, unknown>>): Theme {
  return Object.fromEntries(
    THEME_COLORS.map((color) => [color, record[color]]),
  ) as unknown as Theme;
}

/** Shortens a text of an untrusted file so that a message can quote it. */
function quoted(text: string): string {
  const characters = Array.from(text.toWellFormed());
  return characters.length <= MAX_QUOTED_LENGTH
    ? characters.join('')
    : `${characters.slice(0, MAX_QUOTED_LENGTH).join('')}…`;
}
