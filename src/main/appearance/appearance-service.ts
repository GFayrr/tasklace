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
  type RefusedTheme,
  type ThemeFileName,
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
import { copyThemeInto, NO_THEMES, readThemeFolder, type ThemeFolderReading } from './theme-folder';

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

/** Gives what the system is to be told for a choice of a theme: to draw the frame and the fields of the windows light, dark or as it prefers. */
export function themeSourceOf(
  choice: ThemeChoice,
  customThemes: readonly CustomTheme[],
): ThemeSource {
  if (choice.kind === 'system') {
    return 'system';
  }
  return isDarkTheme(themeOfChoice(choice, false, customThemes)) ? 'dark' : 'light';
}

/** Reads the theme chosen on this computer and the custom themes, telling a chosen custom theme that cannot be shown, whose choice is given up only once its file is gone. */
export async function readAppearance(places: AppearancePlaces): Promise<Appearance> {
  const stored = await readStoredThemeChoice(places.storePath);
  const choice = stored ?? DEFAULT_THEME_CHOICE;
  const file = choice.kind === 'custom' ? choice.file : null;
  const folder = await readThemeFolder(places.themesFolder, file);
  const reading = {
    ...(folder ?? NO_THEMES),
    isFolderUnread: folder === null,
    isChoiceUnread: stored === null,
  };
  if (file === null || holdsTheme(reading.customThemes, file)) {
    return { choice, ...reading, lostTheme: null };
  }
  const isChoiceKept = folder === null || refusalOf(folder, file) !== undefined;
  return {
    choice: isChoiceKept ? choice : DEFAULT_THEME_CHOICE,
    ...reading,
    lostTheme: { file, isChoiceKept },
  };
}

/** Answers the channels of the appearance, those that read or change the themes one after the other, while the user chooses a file or the folder opens without holding them back. */
export function registerAppearanceHandlers(services: AppearanceServices): void {
  const inOrder = createSerialQueue();
  handleChannel(services.assertTrusted, IPC_CHANNELS.appearance, () =>
    inOrder(async () => success(await currentAppearance(services))),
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

/** Reads the theme chosen on this computer, a store the system cannot read being logged and giving null. */
async function readStoredThemeChoice(storePath: string): Promise<ThemeChoice | null> {
  try {
    return await loadThemeChoice(storePath);
  } catch (error) {
    if (!isSystemError(error)) {
      throw error;
    }
    console.error('The appearance settings could not be read:', error);
    return null;
  }
}

/** Reads the appearance and draws the windows for it, logging why a chosen theme cannot be shown and keeping the default theme in place of one whose file is gone, so that this is told only once. */
async function currentAppearance(services: AppearanceServices): Promise<Appearance> {
  const appearance = await readAppearance(services);
  const { choice, lostTheme } = appearance;
  if (lostTheme !== null) {
    const reason = reasonOfLoss(appearance, lostTheme.file);
    console.warn(
      `The theme ${lostTheme.file} cannot be shown (${reason}), so Tasklace shows its default theme.`,
    );
  }
  if (lostTheme?.isChoiceKept === false) {
    await attempt('The appearance settings could not be written:', () =>
      storeThemeChoice(services.storePath, choice),
    );
  }
  services.setThemeSource(themeSourceOf(choice, appearance.customThemes));
  return appearance;
}

/** Names for the log why a custom theme is not among those that can be used. */
function reasonOfLoss(
  reading: ThemeFolderReading & Pick<Appearance, 'isFolderUnread'>,
  file: ThemeFileName,
): string {
  return reading.isFolderUnread
    ? 'FOLDER_UNREAD'
    : (refusalOf(reading, file)?.issue.code ?? 'MISSING');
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
  const file = choice.kind === 'custom' ? choice.file : null;
  const folder = await readThemeFolder(services.themesFolder, file);
  const reading = { ...(folder ?? NO_THEMES), isFolderUnread: folder === null };
  if (file !== null && !holdsTheme(reading.customThemes, file)) {
    console.error(
      `The theme ${file} cannot be used (${reasonOfLoss(reading, file)}), so it was not chosen.`,
    );
    return failure({ code: 'READ_FAILED' });
  }
  const isKept = await attempt('The appearance settings could not be written:', () =>
    storeThemeChoice(services.storePath, choice),
  );
  if (!isKept) {
    return failure({ code: 'WRITE_FAILED' });
  }
  const appearance: Appearance = { choice, ...reading, lostTheme: null, isChoiceUnread: false };
  services.setThemeSource(themeSourceOf(choice, reading.customThemes));
  tellOtherPages(services, sender, appearance);
  return success(appearance);
}

/** Gives the appearance to the other windows. */
function tellOtherPages(
  services: AppearanceServices,
  sender: WebContents,
  appearance: Appearance,
): void {
  for (const page of services.otherPages(sender)) {
    page.send(IPC_CHANNELS.appearanceChanged, appearance);
  }
}

/** Copies a theme file the user chose into the folder of themes and chooses it, or tells why it cannot be used, a theme copied that could not be chosen staying in the list. */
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
    return success(
      kept.ok
        ? { ...copy, appearance: kept.value }
        : { kind: 'unchosen', appearance: await currentAppearance(services) },
    );
  } catch (error) {
    if (!isSystemError(error)) {
      throw error;
    }
    console.error('The theme could not be copied into the folder of themes:', error);
    return failure({ code: 'WRITE_FAILED' });
  }
}

/** Moves the file of a custom theme to the trash, the default theme taking its place when it was the one chosen and any other choice being left as it is. */
async function removeTheme(
  services: AppearanceServices,
  sender: WebContents,
  file: unknown,
): Promise<BridgeResult<Appearance>> {
  if (!isThemeFileName(file)) {
    console.error('The page asked to remove a theme that is not the name of a theme file:', file);
    return failure({ code: 'TASK_FAILED' });
  }
  const choice = await readStoredThemeChoice(services.storePath);
  try {
    await services.moveToTrash(join(services.themesFolder, file));
  } catch (error) {
    console.error(`The theme ${file} could not be moved to the trash:`, error);
    return failure({ code: 'WRITE_FAILED' });
  }
  if (choice?.kind === 'custom' && choice.file === file) {
    await attempt('The appearance settings could not be written:', () =>
      storeThemeChoice(services.storePath, DEFAULT_THEME_CHOICE),
    );
  }
  const appearance = await currentAppearance(services);
  tellOtherPages(services, sender, appearance);
  return success(appearance);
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
function holdsTheme(customThemes: readonly CustomTheme[], file: ThemeFileName): boolean {
  return customThemes.some((theme) => theme.fileName === file);
}

/** Finds what is wrong with a theme file among those that cannot be used. */
function refusalOf(
  { refusedThemes }: Pick<ThemeFolderReading, 'refusedThemes'>,
  file: ThemeFileName,
): RefusedTheme | undefined {
  return refusedThemes.find((theme) => theme.fileName === file);
}
