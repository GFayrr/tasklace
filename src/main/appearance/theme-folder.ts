import { mkdir, readdir } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { MAX_CUSTOM_THEMES, MAX_THEME_FILE_BYTES } from '../../core/limits';
import {
  isThemeFileName,
  readThemeFile,
  requireThemeFileName,
  THEME_FILE_EXTENSION,
  type CustomTheme,
  type RefusedTheme,
  type ThemeContent,
  type ThemeFileIssue,
  type ThemeFileName,
} from '../../core/theme/theme-file';
import { failure, success, type Result } from '../../core/result';
import { freePathIn } from '../free-path';
import { readBytes } from '../limited-read';
import { fileNameForProject } from '../project-names';
import { writeFileSafely } from '../safe-write';
import type { Appearance } from '../../preload/bridge-contract';
import { isMissingFile, isSystemError } from '../stored-files';

export type ThemeFolderReading = Pick<
  Appearance,
  'customThemes' | 'refusedThemes' | 'unreadThemes'
>;

export type ThemeCopy =
  | { readonly kind: 'added'; readonly file: ThemeFileName }
  | { readonly kind: 'refused'; readonly refused: RefusedTheme };

interface CheckedThemeFile {
  readonly bytes: Uint8Array;
  readonly theme: ThemeContent;
}

export const NO_THEMES: ThemeFolderReading = {
  customThemes: [],
  refusedThemes: [],
  unreadThemes: 0,
};
const THEME_SUFFIX = `.${THEME_FILE_EXTENSION}`;
const HIDDEN_FILE_MARK = '.';
const UNSAFE_START = /^[.\s\\/:*?"<>|\p{Cc}]+/u;
const FALLBACK_THEME_NAME = 'theme';

/** Reads the theme files of the folder of themes in the order of their names, at most as many as Tasklace keeps but always the one chosen, a missing folder holding none and one the system cannot read being logged and giving null. */
export async function readThemeFolder(
  folder: string,
  chosen: ThemeFileName | null,
): Promise<ThemeFolderReading | null> {
  let names: readonly string[];
  try {
    names = await themeFileNamesIn(folder);
  } catch (error) {
    if (!isSystemError(error)) {
      throw error;
    }
    if (isMissingFile(error)) {
      return NO_THEMES;
    }
    console.error('The folder of themes could not be read:', error);
    return null;
  }
  const customThemes: CustomTheme[] = [];
  const refusedThemes: RefusedTheme[] = [];
  const readNames = namesToRead(names, chosen);
  for (const name of readNames) {
    const reading = await readThemeIn(folder, name);
    if ('issue' in reading) {
      refusedThemes.push(reading);
    } else {
      customThemes.push(reading);
    }
  }
  return {
    customThemes,
    refusedThemes,
    unreadThemes: names.length - readNames.length,
  };
}

/** Copies a theme file into the folder of themes once it is checked, under its own name or the next free one, a theme already there with the same bytes being used instead. */
export async function copyThemeInto(folder: string, path: string): Promise<ThemeCopy> {
  const content = await readTheme(path);
  if (!content.ok) {
    return refusedCopy(path, content.error);
  }
  await mkdir(folder, { recursive: true });
  const names = await themeFileNamesIn(folder);
  const same = await fileHolding(folder, names, content.value.bytes);
  if (same !== null) {
    return { kind: 'added', file: same };
  }
  if (names.length >= MAX_CUSTOM_THEMES) {
    return refusedCopy(path, { code: 'TOO_MANY_THEMES' });
  }
  const stem = basename(path, extname(path)).replace(UNSAFE_START, '');
  const wanted = fileNameForProject(stem, THEME_FILE_EXTENSION, FALLBACK_THEME_NAME);
  const copyPath = await freePathIn(folder, wanted);
  const file = requireThemeFileName(basename(copyPath));
  await writeFileSafely(copyPath, content.value.bytes);
  return { kind: 'added', file };
}

/** Picks the first theme files of a folder, as many as Tasklace reads, the one chosen taking the last place when it comes after them. */
function namesToRead(names: readonly string[], chosen: ThemeFileName | null): readonly string[] {
  const first = names.slice(0, MAX_CUSTOM_THEMES);
  return chosen === null || first.includes(chosen) || !names.includes(chosen)
    ? first
    : [...first.slice(0, -1), chosen];
}

/** Names the theme files of a folder in the order of their names, hidden files being left out. */
async function themeFileNamesIn(folder: string): Promise<string[]> {
  return (await readdir(folder))
    .filter(
      (name) => name.toLowerCase().endsWith(THEME_SUFFIX) && !name.startsWith(HIDDEN_FILE_MARK),
    )
    .sort();
}

/** Reads one theme file of the folder of themes, or tells why it cannot be used. */
async function readThemeIn(folder: string, name: string): Promise<CustomTheme | RefusedTheme> {
  if (!isThemeFileName(name)) {
    return { fileName: name, issue: { code: 'UNSAFE_FILE_NAME' } };
  }
  const content = await readTheme(join(folder, name));
  return content.ok
    ? { fileName: name, ...content.value.theme }
    : { fileName: name, issue: content.error };
}

/** Reads and checks an untrusted theme file, keeping the bytes checked so that the same ones are copied. */
async function readTheme(path: string): Promise<Result<CheckedThemeFile, ThemeFileIssue>> {
  const bytes = await readBytes(path, MAX_THEME_FILE_BYTES);
  if (!bytes.ok) {
    return failure({ code: bytes.error.code === 'TOO_LARGE' ? 'TOO_LARGE' : 'UNREADABLE' });
  }
  const text = decodedText(bytes.value);
  if (text === null) {
    return failure({ code: 'NOT_UTF8' });
  }
  const theme = readThemeFile(text);
  return theme.ok ? success({ bytes: bytes.value, theme: theme.value }) : theme;
}

/** Decodes the bytes of a theme file as UTF-8, giving null for bytes that are not UTF-8. */
function decodedText(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (error) {
    if (error instanceof TypeError) {
      return null;
    }
    throw error;
  }
}

/** Finds the theme file of a folder that already holds exactly given bytes, or null. */
async function fileHolding(
  folder: string,
  names: readonly string[],
  bytes: Uint8Array,
): Promise<ThemeFileName | null> {
  for (const name of names.filter(isThemeFileName)) {
    const held = await readBytes(join(folder, name), MAX_THEME_FILE_BYTES);
    if (held.ok && Buffer.from(held.value).equals(bytes)) {
      return name;
    }
  }
  return null;
}

/** Tells that a theme file was not copied, and why. */
function refusedCopy(path: string, issue: ThemeFileIssue): ThemeCopy {
  return { kind: 'refused', refused: { fileName: basename(path), issue } };
}
