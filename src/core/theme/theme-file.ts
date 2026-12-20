import { MAX_THEME_FILE_NAME_LENGTH, MAX_THEME_NAME_LENGTH } from '../limits';
import { failure, success, type Result } from '../result';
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
  'NOT_UTF8',
  'NOT_JSON',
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

export type ThemeContent = Omit<CustomTheme, 'fileName'>;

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
export function readThemeFile(text: string): Result<ThemeContent, ThemeFileIssue> {
  const parsed = parsedJson(text);
  if (!parsed.ok) {
    return parsed;
  }
  const data = parsed.value;
  if (!isObject(data) || data['format'] !== THEME_FORMAT) {
    return failure({ code: 'NOT_A_THEME' });
  }
  const version = data['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < THEME_FORMAT_VERSION) {
    return failure({ code: 'NOT_A_THEME' });
  }
  if (version > THEME_FORMAT_VERSION) {
    return failure({ code: 'NEWER_FORMAT' });
  }
  const unknownKey = unknownKeyOf(data, THEME_KEYS);
  if (unknownKey !== null) {
    return failure(unknownKey);
  }
  const name = themeNameOf(data['name']);
  if (name === null) {
    return failure({ code: 'INVALID_NAME' });
  }
  const colors = readThemeColors(data['colors']);
  return colors.ok ? success({ name, colors: colors.value }) : colors;
}

/** Reads the 17 colors of a theme from an untrusted value, or tells the first thing wrong with them. */
export function readThemeColors(value: unknown): Result<Theme, ThemeFileIssue> {
  if (!isObject(value)) {
    return failure({ code: 'MISSING_COLORS' });
  }
  const issue = unknownKeyOf(value, COLOR_KEYS) ?? colorIssueOf(value);
  return issue === null ? success(copiedColors(value)) : failure(issue);
}

/** Reads the name of a theme without the spaces around it, or returns null for a value that cannot be shown as a name. */
export function themeNameOf(value: unknown): string | null {
  const name = readText({ value, path: 'name' }, createIssueList(), MAX_THEME_NAME_LENGTH);
  return name?.trim() ?? null;
}

/** Parses a text as JSON, telling a text that is not. */
function parsedJson(text: string): Result<unknown, ThemeFileIssue> {
  try {
    return success<unknown>(JSON.parse(text));
  } catch (error) {
    if (error instanceof SyntaxError) {
      return failure({ code: 'NOT_JSON' });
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
      return { code: 'INVALID_COLOR', color, written: describedValue(written) };
    }
    if (!isThemeHexColor(written)) {
      return { code: 'INVALID_COLOR', color, written: quoted(written) };
    }
  }
  return null;
}

/** Describes a value that is not a text in a few words, never writing out a list or an object, which a file can nest deeper than the program can follow. */
function describedValue(value: unknown): string {
  if (Array.isArray(value)) {
    return '[…]';
  }
  return isObject(value) ? '{…}' : String(value);
}

/** Copies the colors of a checked record, and nothing else, into a theme. */
function copiedColors(record: Readonly<Record<string, unknown>>): Theme {
  return Object.fromEntries(THEME_COLORS.map((color) => [color, record[color]])) as Theme;
}

/** Shortens a text of an untrusted file so that a message can quote it. */
function quoted(text: string): string {
  const characters = Array.from(text.toWellFormed());
  return characters.length <= MAX_QUOTED_LENGTH
    ? characters.join('')
    : `${characters.slice(0, MAX_QUOTED_LENGTH).join('')}…`;
}
