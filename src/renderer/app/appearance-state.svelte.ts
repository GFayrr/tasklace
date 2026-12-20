import type {
  Appearance,
  BridgeResult,
  LostTheme,
  TasklaceBridge,
} from '../../preload/bridge-contract';
import { findContrastIssues, type ContrastIssue } from '../../core/theme/contrast';
import type { Theme } from '../../core/theme/theme';
import {
  DEFAULT_THEME_CHOICE,
  themeOfChoice,
  type ThemeChoice,
} from '../../core/theme/theme-choice';
import type { CustomTheme, RefusedTheme, ThemeFileName } from '../../core/theme/theme-file';

export type AppearanceBridge = Pick<
  TasklaceBridge,
  | 'appearance'
  | 'setThemeChoice'
  | 'addTheme'
  | 'removeTheme'
  | 'openThemesFolder'
  | 'onAppearanceChanged'
>;

export interface ColorSchemeQuery {
  readonly matches: boolean;
  readonly addEventListener: (
    type: 'change',
    listener: (event: { readonly matches: boolean }) => void,
  ) => void;
}

export type AddedTheme =
  | {
      readonly kind: 'added';
      readonly name: string;
      readonly contrastIssues: readonly ContrastIssue[];
      readonly previous: ThemeChoice;
    }
  | { readonly kind: 'refused'; readonly refused: RefusedTheme }
  | { readonly kind: 'unchosen' }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed' };

export type ChoiceOutcome = 'kept' | 'unusable' | 'failed';

const INITIAL_APPEARANCE: Appearance = {
  choice: DEFAULT_THEME_CHOICE,
  customThemes: [],
  refusedThemes: [],
  unreadThemes: 0,
  lostTheme: null,
  isFolderUnread: false,
  isChoiceUnread: false,
};

/** Holds the theme this computer shows: the choice and the custom themes kept by the main process, and whether the system prefers dark colors, for the choice that follows it. */
export class AppearanceState {
  readonly #bridge: AppearanceBridge;
  #appearance = $state.raw<Appearance>(INITIAL_APPEARANCE);
  #systemPrefersDark = $state(false);
  readonly theme: Theme = $derived(
    themeOfChoice(this.#appearance.choice, this.#systemPrefersDark, this.#appearance.customThemes),
  );

  /** Starts with Sand & Graphite until the main process is asked, following the preference of the system and the themes chosen in other windows. */
  constructor(bridge: AppearanceBridge, systemPrefersDark: ColorSchemeQuery) {
    this.#bridge = bridge;
    this.#systemPrefersDark = systemPrefersDark.matches;
    systemPrefersDark.addEventListener('change', (event) => {
      this.#systemPrefersDark = event.matches;
    });
    bridge.onAppearanceChanged((appearance) => {
      this.#appearance = appearance;
    });
  }

  /** Gives the theme chosen on this computer. */
  get choice(): ThemeChoice {
    return this.#appearance.choice;
  }

  /** Gives the custom themes that can be used, in the order of their files. */
  get customThemes(): readonly CustomTheme[] {
    return this.#appearance.customThemes;
  }

  /** Gives the files of the folder of themes that cannot be used, with what is wrong with each. */
  get refusedThemes(): readonly RefusedTheme[] {
    return this.#appearance.refusedThemes;
  }

  /** Gives how many files of the folder of themes were left out, beyond the number Tasklace reads. */
  get unreadThemes(): number {
    return this.#appearance.unreadThemes;
  }

  /** Gives the chosen theme that cannot be shown, with whether the choice of it is kept, or null. */
  get lostTheme(): LostTheme | null {
    return this.#appearance.lostTheme;
  }

  /** Tells whether the system could not read the folder of themes. */
  get isFolderUnread(): boolean {
    return this.#appearance.isFolderUnread;
  }

  /** Tells whether the system could not read which theme was chosen. */
  get isChoiceUnread(): boolean {
    return this.#appearance.isChoiceUnread;
  }

  /** Gives the pairs of colors of the theme shown that are too close to read easily, none for an official theme. */
  get contrastIssues(): readonly ContrastIssue[] {
    return findContrastIssues(this.theme);
  }

  /** Asks the main process for the theme chosen on this computer and its custom themes, telling whether it answered, and keeping what is shown and logging why when it could not. */
  async load(): Promise<boolean> {
    return this.#take(
      await this.#bridge.appearance(),
      'The theme chosen on this computer could not be read:',
    );
  }

  /** Chooses a theme, which shows as soon as this computer has kept it, telling whether it was kept, cannot be used any more or could not be kept, and logging why not. */
  async choose(choice: ThemeChoice): Promise<ChoiceOutcome> {
    const result = await this.#bridge.setThemeChoice(choice);
    if (this.#take(result, 'The theme could not be kept on this computer:')) {
      return 'kept';
    }
    return !result.ok && result.error.code === 'READ_FAILED' ? 'unusable' : 'failed';
  }

  /** Gives the choice that leads back to the theme shown now, the default theme standing for a chosen one that cannot be shown. */
  get choiceShown(): ThemeChoice {
    return this.#appearance.lostTheme === null ? this.choice : DEFAULT_THEME_CHOICE;
  }

  /** Adds a theme from a file the user chooses and shows it, telling which of its colors are too close to read and which theme was shown before, or why it was not added. */
  async add(): Promise<AddedTheme> {
    const previous = this.choiceShown;
    const result = await this.#bridge.addTheme();
    if (!result.ok) {
      if (result.error.code === 'CANCELLED') {
        return { kind: 'cancelled' };
      }
      console.warn('The theme could not be added:', result.error.code);
      return { kind: 'failed' };
    }
    const addition = result.value;
    if (addition.kind === 'refused') {
      return addition;
    }
    this.#appearance = addition.appearance;
    if (addition.kind === 'unchosen') {
      return { kind: 'unchosen' };
    }
    const added = this.customThemes.find((theme) => theme.fileName === addition.file);
    if (added === undefined) {
      console.error(`The theme ${addition.file} was added but is not among the themes.`);
      return { kind: 'failed' };
    }
    const contrastIssues = findContrastIssues(added.colors);
    return { kind: 'added', name: added.name, contrastIssues, previous };
  }

  /** Moves the file of a custom theme to the trash, telling whether it is gone and logging why not. */
  async remove(file: ThemeFileName): Promise<boolean> {
    return this.#take(await this.#bridge.removeTheme(file), 'The theme could not be removed:');
  }

  /** Shows the folder of themes in the file manager, telling whether it opened and logging why not. */
  async openFolder(): Promise<boolean> {
    const result = await this.#bridge.openThemesFolder();
    if (!result.ok) {
      console.warn('The folder of themes could not be opened:', result.error.code);
    }
    return result.ok;
  }

  /** Shows the appearance the main process answered, telling whether it answered one and logging under a message why not. */
  #take(result: BridgeResult<Appearance>, message: string): boolean {
    if (!result.ok) {
      console.warn(message, result.error.code);
      return false;
    }
    this.#appearance = result.value;
    return true;
  }
}
