import type { WebContents } from 'electron';
import { isDarkTheme } from '../../core/theme/contrast';
import { failure, success } from '../../core/result';
import {
  DEFAULT_THEME_CHOICE,
  OFFICIAL_THEMES,
  readThemeChoice,
  type ThemeChoice,
} from '../../core/theme/theme-choice';
import { IPC_CHANNELS, type BridgeResult } from '../../preload/bridge-contract';
import { handleChannel } from '../ipc-channels';
import type { TrustCheck } from '../ipc-trust';
import { isSystemError } from '../stored-files';
import { loadThemeChoice, storeThemeChoice } from './appearance-settings';

export type ThemeSource = 'system' | 'light' | 'dark';

export interface AppearanceServices {
  readonly assertTrusted: TrustCheck;
  readonly storePath: string;
  readonly setThemeSource: (source: ThemeSource) => void;
  readonly otherPages: (sender: WebContents) => readonly WebContents[];
}

/** Tells the system whether to draw the frame and the fields of the windows light, dark or as it prefers, for a choice of a theme. */
export function themeSourceOf(choice: ThemeChoice): ThemeSource {
  if (choice.kind === 'system') {
    return 'system';
  }
  return isDarkTheme(OFFICIAL_THEMES[choice.theme]) ? 'dark' : 'light';
}

/** Reads the theme chosen on this computer, a store the system cannot read being logged and giving the default theme. */
export async function readStoredThemeChoice(storePath: string): Promise<ThemeChoice> {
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

/** Answers the channels of the theme: which one this computer uses, and the choice of another, which is kept, given to the system and told to the other windows. */
export function registerAppearanceHandlers(services: AppearanceServices): void {
  handleChannel(services.assertTrusted, IPC_CHANNELS.themeChoice, async () =>
    success(await readStoredThemeChoice(services.storePath)),
  );
  handleChannel(services.assertTrusted, IPC_CHANNELS.setThemeChoice, (event, value) =>
    chooseTheme(services, event.sender, value),
  );
}

/** Keeps the theme chosen from an untrusted value, then gives it to the system and the other windows, refusing anything but a choice of a theme. */
async function chooseTheme(
  services: AppearanceServices,
  sender: WebContents,
  value: unknown,
): Promise<BridgeResult<null>> {
  const choice = readThemeChoice(value);
  if (choice === null) {
    console.error('The page asked for a theme that is not a choice of a theme:', value);
    return failure({ code: 'TASK_FAILED' });
  }
  try {
    await storeThemeChoice(services.storePath, choice);
  } catch (error) {
    if (!isSystemError(error)) {
      throw error;
    }
    console.error('The appearance settings could not be written:', error);
    return failure({ code: 'WRITE_FAILED' });
  }
  services.setThemeSource(themeSourceOf(choice));
  for (const page of services.otherPages(sender)) {
    page.send(IPC_CHANNELS.themeChanged, choice);
  }
  return success(null);
}
