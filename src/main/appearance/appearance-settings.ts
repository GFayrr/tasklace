import {
  DEFAULT_THEME_CHOICE,
  readThemeChoice,
  type ThemeChoice,
} from '../../core/theme/theme-choice';
import { writeFileSafely } from '../safe-write';
import { parseStoredJson, readStoredText, setDamagedFileAside } from '../stored-files';

const STORE_VERSION = 1;

/** Reads the theme chosen on this computer from its store, a missing store giving the default theme and a damaged one being set aside before the default is used. */
export async function loadThemeChoice(storePath: string): Promise<ThemeChoice> {
  const text = await readStoredText(storePath);
  if (text === '') {
    return DEFAULT_THEME_CHOICE;
  }
  const data = parseStoredJson(text);
  const choice =
    Reflect.get(Object(data), 'version') === STORE_VERSION
      ? readThemeChoice(Reflect.get(Object(data), 'theme'))
      : null;
  if (choice !== null) {
    return choice;
  }
  await setDamagedFileAside(storePath, new Date(), 'The file of the appearance settings');
  return DEFAULT_THEME_CHOICE;
}

/** Writes the theme chosen on this computer to its store. */
export function storeThemeChoice(storePath: string, theme: ThemeChoice): Promise<void> {
  return writeFileSafely(storePath, JSON.stringify({ version: STORE_VERSION, theme }));
}
