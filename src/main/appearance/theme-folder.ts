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
  type ThemeFileIssue,
  type ThemeFileName,
} from '../../core/theme/theme-file';
import { freePathIn } from '../free-path';
import { readBytes } from '../limited-read';
import { fileNameForProject } from '../project-names';
import { writeFileSafely } from '../safe-write';
import { isMissingFile, isSystemError } from '../stored-files';

export interface ThemeFolderReading {
  readonly customThemes: readonly CustomTheme[];
  readonly refusedThemes: readonly RefusedTheme[];
  readonly unreadThemes: number;
}

export type ThemeCopy =
  | { readonly kind: 'added'; readonly file: ThemeFileName }
  | { readonly kind: 'refused'; readonly refused: RefusedTheme };

type ThemeContent =
  | { readonly ok: true; readonly bytes: Uint8Array; readonly theme: Omit<CustomTheme, 'fileName'> }
  | { readonly ok: false; readonly issue: ThemeFileIssue };

const EMPTY_FOLDER: ThemeFolderReading = { customThemes: [], refusedThemes: [], unreadThemes: 0 };
const THEME_SUFFIX = `.${THEME_FILE_EXTENSION}`;
const HIDDEN_FILE_MARK = '.';
const LEADING_DOTS = /^[.\s]+/;
const FALLBACK_THEME_NAME = 'theme';

/** Reads the theme files of the folder of themes in the order of their names, at most as many as Tasklace keeps, a missing folder holding none and one the system cannot read being logged and giving null. */
export async function readThemeFolder(folder: string): Promise<ThemeFolderReading | null> {
  let names: readonly string[];
  try {
    names = await themeFileNamesIn(folder);
  } catch (error) {
    if (!isSystemError(error)) {
      throw error;
    }
    if (isMissingFile(error)) {
      return EMPTY_FOLDER;
    }
    console.error('The folder of themes could not be read:', error);
    return null;
  }
  const customThemes: CustomTheme[] = [];
  const refusedThemes: RefusedTheme[] = [];
  for (const name of names.slice(0, MAX_CUSTOM_THEMES)) {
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
    unreadThemes: Math.max(names.length - MAX_CUSTOM_THEMES, 0),
  };
}

/** Copies a theme file into the folder of themes once it is checked, under its own name or the next free one, the same file already there being used as it is. */
export async function copyThemeInto(folder: string, path: string): Promise<ThemeCopy> {
  const content = await readTheme(path);
  if (!content.ok) {
    return refusedCopy(path, content.issue);
  }
  await mkdir(folder, { recursive: true });
  const stem = basename(path, extname(path)).replace(LEADING_DOTS, '');
  const fileName = fileNameForProject(stem, THEME_FILE_EXTENSION, FALLBACK_THEME_NAME);
  const names = await themeFileNamesIn(folder);
  if (names.includes(fileName) && (await holdsSameBytes(join(folder, fileName), content.bytes))) {
    return { kind: 'added', file: requireThemeFileName(fileName) };
  }
  if (names.length >= MAX_CUSTOM_THEMES) {
    return refusedCopy(path, { code: 'TOO_MANY_THEMES' });
  }
  const copyPath = await freePathIn(folder, fileName);
  await writeFileSafely(copyPath, content.bytes);
  return { kind: 'added', file: requireThemeFileName(basename(copyPath)) };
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
    ? { fileName: name, ...content.theme }
    : { fileName: name, issue: content.issue };
}

/** Reads and checks an untrusted theme file, keeping the bytes checked so that the same ones are copied. */
async function readTheme(path: string): Promise<ThemeContent> {
  const bytes = await readBytes(path, MAX_THEME_FILE_BYTES);
  if (!bytes.ok) {
    return {
      ok: false,
      issue: { code: bytes.error.code === 'TOO_LARGE' ? 'TOO_LARGE' : 'UNREADABLE' },
    };
  }
  const text = decodedText(bytes.value);
  const reading = text === null ? null : readThemeFile(text);
  if (reading === null) {
    return { ok: false, issue: { code: 'NOT_A_THEME' } };
  }
  return reading.ok
    ? { ok: true, bytes: bytes.value, theme: { name: reading.name, colors: reading.colors } }
    : reading;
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

/** Tells whether a theme file already holds exactly given bytes. */
async function holdsSameBytes(path: string, bytes: Uint8Array): Promise<boolean> {
  const held = await readBytes(path, MAX_THEME_FILE_BYTES);
  return held.ok && Buffer.from(held.value).equals(bytes);
}

/** Tells that a theme file was not copied, and why. */
function refusedCopy(path: string, issue: ThemeFileIssue): ThemeCopy {
  return { kind: 'refused', refused: { fileName: basename(path), issue } };
}
