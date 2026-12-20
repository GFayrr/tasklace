import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { BrowserWindow, dialog, type WebContents } from 'electron';
import { failure, success } from '../../core/result';
import { isDarkTheme } from '../../core/theme/contrast';
import {
  DEFAULT_THEME_CHOICE,
  readThemeChoice,
  themeOfChoice,
  type ThemeChoice,
} from '../../core/theme/theme-choice';
import {
  isThemeFileName,
  THEME_FILE_EXTENSION,
  type CustomTheme,
} from '../../core/theme/theme-file';
import {
  IPC_CHANNELS,
  type Appearance,
  type BridgeResult,
  type ThemeAddition,
} from '../../preload/bridge-contract';
import { handleChannel } from '../ipc-channels';
import type { TrustCheck } from '../ipc-trust';
import { MESSAGES } from '../messages';
import { createSerialQueue } from '../serial-queue';
import { isSystemError } from '../stored-files';
import { loadThemeChoice, storeThemeChoice } from './appearance-settings';
import { copyThemeInto, readThemeFolder, type ThemeFolderReading } from './theme-folder';

export type ThemeSource = 'system' | 'light' | 'dark';

export interface AppearancePlaces {
  readonly storePath: string;
  readonly themesFolder: string;
}

export interface AppearanceServices extends AppearancePlaces {
  readonly assertTrusted: TrustCheck;
  readonly setThemeSource: (source: ThemeSource) => void;
  readonly otherPages: (sender: WebContents) => readonly WebContents[];
  readonly moveToTrash: (path: string) => Promise<void>;
  readonly openFolder: (path: string) => Promise<string>;
}

const NO_THEMES: ThemeFolderReading = { customThemes: [], refusedThemes: [], unreadThemes: 0 };

/** Tells the system whether to draw the frame and the fields of the windows light, dark or as it prefers, for a choice of a theme. */
export function themeSourceOf(
  choice: ThemeChoice,
  customThemes: readonly CustomTheme[],
): ThemeSource {
  if (choice.kind === 'system') {
    return 'system';
  }
  return isDarkTheme(themeOfChoice(choice, false, customThemes)) ? 'dark' : 'light';
}

/** Reads the theme chosen on this computer and the custom themes, a custom theme chosen that can no longer be used giving way to the default theme and being named as lost. */
export async function readAppearance(places: AppearancePlaces): Promise<Appearance> {
  const choice = await readStoredThemeChoice(places.storePath);
  const folder = (await readThemeFolder(places.themesFolder)) ?? NO_THEMES;
  if (choice.kind !== 'custom' || holdsTheme(folder.customThemes, choice.file)) {
    return { choice, ...folder, lostTheme: null };
  }
  return { choice: DEFAULT_THEME_CHOICE, ...folder, lostTheme: choice.file };
}

/** Answers the channels of the appearance one after the other: the themes and the one chosen, the choice of another, and adding, removing and finding the files of custom themes. */
export function registerAppearanceHandlers(services: AppearanceServices): void {
  const inOrder = createSerialQueue();
  handleChannel(services.assertTrusted, IPC_CHANNELS.appearance, () =>
    inOrder(() => currentAppearance(services)),
  );
  handleChannel(services.assertTrusted, IPC_CHANNELS.setThemeChoice, (event, value) =>
    inOrder(() => chooseTheme(services, event.sender, value)),
  );
  handleChannel(services.assertTrusted, IPC_CHANNELS.addTheme, async (event) => {
    const path = await chooseThemeFile(event.sender);
    return path === null
      ? failure({ code: 'CANCELLED' })
      : inOrder(() => addTheme(services, event.sender, path));
  });
  handleChannel(services.assertTrusted, IPC_CHANNELS.removeTheme, (event, file) =>
    inOrder(() => removeTheme(services, event.sender, file)),
  );
  handleChannel(services.assertTrusted, IPC_CHANNELS.openThemesFolder, () =>
    openThemesFolder(services),
  );
}

/** Reads the theme chosen on this computer, a store the system cannot read being logged and giving the default theme. */
async function readStoredThemeChoice(storePath: string): Promise<ThemeChoice> {
  try {
    return await loadThemeChoice(storePath);
  } catch (error) {
    if (!isSystemError(error)) {
      throw error;
    }
    console.error('The appearance settings could not be read:', error);
    return DEFAULT_THEME_CHOICE;
  }
}

/** Gives the appearance to a page, keeping the default theme in place of a lost one so that its loss is told only once, and drawing the windows for the theme as it now reads. */
async function currentAppearance(services: AppearanceServices): Promise<BridgeResult<Appearance>> {
  const appearance = await readAppearance(services);
  if (appearance.lostTheme !== null) {
    console.warn(
      `The theme ${appearance.lostTheme} can no longer be used, so Tasklace shows its default theme.`,
    );
    await attempt('The appearance settings could not be written:', () =>
      storeThemeChoice(services.storePath, appearance.choice),
    );
  }
  services.setThemeSource(themeSourceOf(appearance.choice, appearance.customThemes));
  return success(appearance);
}

/** Keeps the theme chosen from an untrusted value and shows it, refusing anything but a choice of a theme and a custom theme that cannot be used. */
async function chooseTheme(
  services: AppearanceServices,
  sender: WebContents,
  value: unknown,
): Promise<BridgeResult<Appearance>> {
  const choice = readThemeChoice(value);
  if (choice === null) {
    console.error('The page asked for a theme that is not a choice of a theme:', value);
    return failure({ code: 'TASK_FAILED' });
  }
  return keepChoice(services, sender, choice);
}

/** Writes a choice of a theme, then gives the appearance it leads to, to the system and to the other windows. */
async function keepChoice(
  services: AppearanceServices,
  sender: WebContents,
  choice: ThemeChoice,
): Promise<BridgeResult<Appearance>> {
  const folder = (await readThemeFolder(services.themesFolder)) ?? NO_THEMES;
  if (choice.kind === 'custom' && !holdsTheme(folder.customThemes, choice.file)) {
    console.error(`The theme ${choice.file} cannot be used, so it was not chosen.`);
    return failure({ code: 'READ_FAILED' });
  }
  const isKept = await attempt('The appearance settings could not be written:', () =>
    storeThemeChoice(services.storePath, choice),
  );
  if (!isKept) {
    return failure({ code: 'WRITE_FAILED' });
  }
  const appearance: Appearance = { choice, ...folder, lostTheme: null };
  services.setThemeSource(themeSourceOf(choice, folder.customThemes));
  for (const page of services.otherPages(sender)) {
    page.send(IPC_CHANNELS.appearanceChanged, appearance);
  }
  return success(appearance);
}

/** Copies a theme file the user chose into the folder of themes and chooses it, or tells why it cannot be used. */
async function addTheme(
  services: AppearanceServices,
  sender: WebContents,
  path: string,
): Promise<BridgeResult<ThemeAddition>> {
  try {
    const copy = await copyThemeInto(services.themesFolder, path);
    if (copy.kind === 'refused') {
      return success(copy);
    }
    const kept = await keepChoice(services, sender, { kind: 'custom', file: copy.file });
    return kept.ok ? success({ ...copy, appearance: kept.value }) : kept;
  } catch (error) {
    if (!isSystemError(error)) {
      throw error;
    }
    console.error('The theme could not be copied into the folder of themes:', error);
    return failure({ code: 'WRITE_FAILED' });
  }
}

/** Moves the file of a custom theme to the trash, the default theme taking its place when it was the one chosen. */
async function removeTheme(
  services: AppearanceServices,
  sender: WebContents,
  file: unknown,
): Promise<BridgeResult<Appearance>> {
  if (!isThemeFileName(file)) {
    console.error('The page asked to remove a theme that is not the name of a theme file:', file);
    return failure({ code: 'TASK_FAILED' });
  }
  const { choice } = await readAppearance(services);
  try {
    await services.moveToTrash(join(services.themesFolder, file));
  } catch (error) {
    console.error(`The theme ${file} could not be moved to the trash:`, error);
    return failure({ code: 'WRITE_FAILED' });
  }
  const wasChosen = choice.kind === 'custom' && choice.file === file;
  return keepChoice(services, sender, wasChosen ? DEFAULT_THEME_CHOICE : choice);
}

/** Shows the folder of themes in the file manager, creating it first when it does not exist yet. */
async function openThemesFolder(services: AppearanceServices): Promise<BridgeResult<null>> {
  const isThere = await attempt('The folder of themes could not be created:', async () => {
    await mkdir(services.themesFolder, { recursive: true });
  });
  if (!isThere) {
    return failure({ code: 'WRITE_FAILED' });
  }
  const problem = await services.openFolder(services.themesFolder);
  if (problem !== '') {
    console.error('The folder of themes could not be opened:', problem);
    return failure({ code: 'READ_FAILED' });
  }
  return success(null);
}

/** Lets the user choose a theme file, giving its path or null. */
async function chooseThemeFile(sender: WebContents): Promise<string | null> {
  const options = {
    properties: ['openFile' as const],
    filters: [{ name: MESSAGES.dialogs.themeFiles, extensions: [THEME_FILE_EXTENSION] }],
  };
  const window = BrowserWindow.fromWebContents(sender);
  const chosen =
    window === null
      ? await dialog.showOpenDialog(options)
      : await dialog.showOpenDialog(window, options);
  return chosen.canceled ? null : (chosen.filePaths[0] ?? null);
}

/** Runs a write and tells whether it succeeded, logging an error of the system under a message and throwing any other again. */
async function attempt(message: string, write: () => Promise<void>): Promise<boolean> {
  try {
    await write();
    return true;
  } catch (error) {
    if (!isSystemError(error)) {
      throw error;
    }
    console.error(message, error);
    return false;
  }
}

/** Tells whether a theme file is among the custom themes that can be used. */
function holdsTheme(customThemes: readonly CustomTheme[], file: string): boolean {
  return customThemes.some((theme) => theme.fileName === file);
}
