import type { TasklaceBridge } from '../../preload/bridge-contract';
import {
  DEFAULT_THEME_CHOICE,
  themeOfChoice,
  type ThemeChoice,
} from '../../core/theme/theme-choice';
import type { Theme } from '../../core/theme/theme';

export type AppearanceBridge = Pick<
  TasklaceBridge,
  'themeChoice' | 'setThemeChoice' | 'onThemeChanged'
>;

export interface ColorSchemeQuery {
  readonly matches: boolean;
  readonly addEventListener: (
    type: 'change',
    listener: (event: { readonly matches: boolean }) => void,
  ) => void;
}

/** Holds the theme this computer shows: the choice kept by the main process, and whether the system prefers dark colors, for the choice that follows it. */
export class AppearanceState {
  readonly #bridge: AppearanceBridge;
  #choice = $state.raw<ThemeChoice>(DEFAULT_THEME_CHOICE);
  #systemPrefersDark = $state(false);
  readonly theme: Theme = $derived(themeOfChoice(this.#choice, this.#systemPrefersDark));

  /** Starts with Sand & Graphite until the main process is asked, following the preference of the system and the themes chosen in other windows. */
  constructor(bridge: AppearanceBridge, systemPrefersDark: ColorSchemeQuery) {
    this.#bridge = bridge;
    this.#systemPrefersDark = systemPrefersDark.matches;
    systemPrefersDark.addEventListener('change', (event) => {
      this.#systemPrefersDark = event.matches;
    });
    bridge.onThemeChanged((choice) => {
      this.#choice = choice;
    });
  }

  /** Gives the theme chosen on this computer. */
  get choice(): ThemeChoice {
    return this.#choice;
  }

  /** Asks the main process for the theme chosen on this computer, keeping Sand & Graphite and logging why when it cannot answer. */
  async load(): Promise<void> {
    const result = await this.#bridge.themeChoice();
    if (!result.ok) {
      console.warn('The theme chosen on this computer could not be read:', result.error.code);
      return;
    }
    this.#choice = result.value;
  }

  /** Chooses a theme, which shows at once once this computer has kept it, telling whether it was kept and logging why not. */
  async choose(choice: ThemeChoice): Promise<boolean> {
    const result = await this.#bridge.setThemeChoice(choice);
    if (!result.ok) {
      console.warn('The theme could not be kept on this computer:', result.error.code);
      return false;
    }
    this.#choice = choice;
    return true;
  }
}
