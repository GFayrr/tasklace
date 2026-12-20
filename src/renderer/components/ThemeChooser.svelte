<script lang="ts">
  import { tick } from 'svelte';
  import type { AppState } from '../app/app-state.svelte';
  import { findContrastIssues, type ContrastIssue } from '../../core/theme/contrast';
  import { SAND_GRAPHITE } from '../../core/theme/sand-graphite';
  import type { Theme } from '../../core/theme/theme';
  import { OFFICIAL_THEMES, type ThemeChoice } from '../../core/theme/theme-choice';
  import type { CustomTheme, ThemeFileName } from '../../core/theme/theme-file';
  import { countMessage, fillMessage } from '../i18n/messages';
  import { applyTheme } from '../theme/theme';
  import { appearanceProblemText, contrastIssueText, refusedThemeText } from '../theme/theme-text';
  import type { ThemeCardContent } from '../theme/theme-card';
  import ThemeCard from './ThemeCard.svelte';
  import type { ConfirmQuestion } from './confirm-question';
  import ConfirmDialog from './ConfirmDialog.svelte';

  interface WarnedTheme {
    readonly title: string;
    readonly contrastIssues: readonly ContrastIssue[];
    readonly previous: ThemeChoice;
  }

  const MAX_SHOWN_ISSUES = 4;

  let { app }: { app: AppState } = $props();
  const appearance = $derived(app.appearance);
  const text = $derived(app.messages.tasklace);
  const customText = $derived(text.customThemes);
  const officialCards = $derived<readonly ThemeCardContent[]>([
    cardOf(
      { kind: 'official', theme: 'sand-graphite' },
      [OFFICIAL_THEMES['sand-graphite']],
      text.themes.sandGraphite,
    ),
    cardOf(
      { kind: 'official', theme: 'graphite' },
      [OFFICIAL_THEMES.graphite],
      text.themes.graphite,
    ),
    cardOf(
      { kind: 'system' },
      [OFFICIAL_THEMES['sand-graphite'], OFFICIAL_THEMES.graphite],
      text.themes.system,
    ),
  ]);
  let picked = $derived(keyOf(appearance.choice));
  let problem = $state<string | null>(null);
  let warned = $state.raw<WarnedTheme | null>(null);
  let busy = $state(false);
  const isHardToRead = $derived(appearance.contrastIssues.length > 0);
  const question = $derived(warned === null ? null : contrastQuestion(warned));

  /** Reads the folder of themes again each time the settings open, telling when the theme chosen cannot be shown. */
  function followOpening(): void {
    $effect(() => {
      if (app.isTasklaceSettingsOpen) {
        problem = null;
        void reload();
      }
    });
  }

  /** Names the card of a choice of a theme. */
  function keyOf(choice: ThemeChoice): string {
    switch (choice.kind) {
      case 'system':
        return 'system';
      case 'official':
        return `official ${choice.theme}`;
      case 'custom':
        return `custom ${choice.file}`;
    }
  }

  /** Describes the card of a choice of a theme. */
  function cardOf(
    choice: ThemeChoice,
    looks: readonly Theme[],
    { name, hint }: { readonly name: string; readonly hint: string },
  ): ThemeCardContent {
    return { key: keyOf(choice), choice, looks, name, hint };
  }

  /** Describes the card of a custom theme. */
  function customCard({ fileName, name, colors }: CustomTheme): ThemeCardContent {
    return cardOf({ kind: 'custom', file: fileName }, [colors], {
      name,
      hint: fillMessage(customText.hint, { file: fileName }),
    });
  }

  /** Asks whether to keep a theme just added or chosen whose colors are too close, naming the first pairs. */
  function contrastQuestion({ title, contrastIssues }: WarnedTheme): ConfirmQuestion {
    const shown = contrastIssues
      .slice(0, MAX_SHOWN_ISSUES)
      .map((issue) => contrastIssueText(app.messages, app.locale, issue));
    const others = contrastIssues.length - shown.length;
    return {
      title,
      body: customText.addedBody,
      details:
        others > 0 ? [...shown, fillMessage(customText.andMore, { count: String(others) })] : shown,
      confirm: customText.keep,
      danger: false,
    };
  }

  /** Reads the themes of this computer again, telling when the one chosen cannot be shown. */
  async function reload(): Promise<void> {
    const isRead = await appearance.load();
    problem = appearanceProblemText(app.messages, appearance, isRead);
  }

  /** Shows a theme, putting the card of the theme shown back when it could not be kept and reading the themes again when it cannot be used any more, and tells whether it shows. */
  async function show(choice: ThemeChoice): Promise<boolean> {
    picked = keyOf(choice);
    try {
      const outcome = await appearance.choose(choice);
      problem = outcome === 'failed' ? text.themeNotKept : null;
      if (outcome === 'unusable') {
        await appearance.load();
        problem = customText.unusable;
      }
      return outcome === 'kept';
    } catch (error) {
      app.reportUnexpectedError(error);
      return false;
    } finally {
      picked = keyOf(appearance.choice);
    }
  }

  /** Chooses a theme, asking whether to keep a custom one whose colors are too close. */
  async function choose({ choice, name }: ThemeCardContent): Promise<void> {
    const previous = appearance.choiceShown;
    const isShown = await show(choice);
    const { contrastIssues } = appearance;
    if (isShown && contrastIssues.length > 0) {
      warned = { title: fillMessage(customText.chosenTitle, { name }), contrastIssues, previous };
    }
  }

  /** Adds a theme from a file, asking whether to keep one whose colors are too close, and telling why one was not added. */
  async function add(): Promise<void> {
    const added = await appearance.add();
    if (added.kind === 'cancelled') {
      return;
    }
    if (added.kind === 'added') {
      problem = null;
      const { name, contrastIssues, previous } = added;
      const title = fillMessage(customText.addedTitle, { name });
      warned = contrastIssues.length > 0 ? { title, contrastIssues, previous } : null;
      return;
    }
    if (added.kind === 'unchosen') {
      problem = customText.notChosen;
      return;
    }
    problem =
      added.kind === 'refused'
        ? refusedThemeText(app.messages, added.refused)
        : customText.notAdded;
  }

  /** Removes a custom theme, telling when the one chosen cannot be shown, and reading the themes again when it could not be removed, since its file may be gone all the same. */
  async function remove(file: ThemeFileName): Promise<void> {
    if (await appearance.remove(file)) {
      problem = appearanceProblemText(app.messages, appearance, true);
      return;
    }
    const isRead = await appearance.load();
    const lost = appearanceProblemText(app.messages, appearance, isRead);
    problem = lost === null ? customText.notRemoved : `${customText.notRemoved} ${lost}`;
  }

  /** Removes the custom theme at a place of the list, then moves the focus to the button that takes its place, or to the last one, or to "Add a theme…" without any. */
  async function removeAt(index: number, file: ThemeFileName, pressed: HTMLElement): Promise<void> {
    const section = pressed.closest('section');
    await run(() => remove(file));
    await tick();
    const buttons = [...(section?.querySelectorAll<HTMLElement>('.custom .link') ?? [])];
    const next = buttons[Math.min(index, buttons.length - 1)];
    (next ?? section?.querySelector<HTMLElement>('.files .add'))?.focus();
  }

  /** Opens the folder of themes, telling when it could not open. */
  async function openFolder(): Promise<void> {
    problem = (await appearance.openFolder()) ? null : customText.folderNotOpened;
  }

  /** Runs an action on the files of themes, its buttons waiting until it ends, an unexpected error being reported. */
  async function run(action: () => Promise<void>): Promise<void> {
    busy = true;
    try {
      await action();
    } catch (error) {
      app.reportUnexpectedError(error);
    } finally {
      busy = false;
    }
  }

  /** Gives the question about a theme the colors of Sand & Graphite, so that it reads well whatever the theme. */
  function showReadably(element: HTMLElement): void {
    applyTheme(SAND_GRAPHITE, element);
  }

  /** Gives the choice of a theme the colors of the theme shown, or those of Sand & Graphite while its own are too close, so that there is always a way back that reads well. */
  function keepReadable(element: HTMLElement): void {
    applyTheme(isHardToRead ? SAND_GRAPHITE : app.theme, element);
  }

  /** Shows the theme shown before the one just added or chosen again, unless the question was already answered. */
  function goBack(): void {
    if (warned === null) {
      return;
    }
    const { previous } = warned;
    warned = null;
    void show(previous);
  }
</script>

<section
  class={['part', { readable: isHardToRead }]}
  aria-labelledby="tasklace-appearance-title"
  {@attach followOpening}
  {@attach keepReadable}
>
  <h3 id="tasklace-appearance-title">{text.appearanceHeading}</h3>
  <div class="themes" role="radiogroup" aria-labelledby="tasklace-appearance-title">
    {#each officialCards as card (card.key)}
      <ThemeCard {card} chosen={picked === card.key} choose={() => void choose(card)} />
    {/each}
    {#each appearance.customThemes as theme, index (theme.fileName)}
      {@const card = customCard(theme)}
      <div class="custom">
        <ThemeCard {card} chosen={picked === card.key} choose={() => void choose(card)} />
        {#if findContrastIssues(theme.colors).length > 0}
          <p class="hard-to-read">{customText.hardToRead}</p>
        {/if}
        <button
          type="button"
          class="link"
          aria-label={fillMessage(customText.removeNamed, {
            name: theme.name,
            file: theme.fileName,
          })}
          disabled={busy}
          onclick={(event) => void removeAt(index, theme.fileName, event.currentTarget)}
          >{customText.remove}</button
        >
      </div>
    {/each}
  </div>
  <p class="about">{customText.about}</p>
  <div class="files">
    <button type="button" class="button" disabled={busy} onclick={() => void run(openFolder)}
      >{customText.openFolder}</button
    >
    <button type="button" class="button add" disabled={busy} onclick={() => void run(add)}
      >{customText.add}</button
    >
  </div>
  {#if problem !== null}
    <p class="problem" role="alert">{problem}</p>
  {/if}
  {#if appearance.isFolderUnread}
    <p class="refused">{customText.folderNotRead}</p>
  {/if}
  {#each appearance.refusedThemes as refused (refused.fileName)}
    <p class="refused">{refusedThemeText(app.messages, refused)}</p>
  {/each}
  {#if appearance.unreadThemes > 0}
    <p class="refused">{countMessage(customText.unread, appearance.unreadThemes, app.locale)}</p>
  {/if}
</section>

<div {@attach showReadably}>
  <ConfirmDialog
    {question}
    titleId="theme-contrast-title"
    cancel={customText.goBack}
    confirmed={() => {
      warned = null;
    }}
    dismissed={goBack}
  />
</div>

<style>
  .part {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3) 0;
    border-top: 1px solid var(--color-border);
  }

  .part.readable {
    padding: var(--space-3);
    color: var(--color-text);
    background: var(--color-surface);
  }

  h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 500;
  }

  .themes {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: var(--space-2);
  }

  .about {
    margin: 0;
    font-size: 13px;
    color: var(--color-text-secondary);
  }

  .custom {
    display: grid;
    align-content: start;
    gap: 2px;
  }

  .hard-to-read {
    margin: 0;
    padding: 0 var(--space-2);
    font-size: 12px;
    color: var(--color-warning);
  }

  .link {
    justify-self: start;
    padding: 0 var(--space-2);
    font: inherit;
    font-size: 12px;
    color: var(--color-focus);
    text-decoration: underline;
    text-underline-offset: 2px;
    background: none;
    border: 0;
    cursor: pointer;
  }

  .files {
    display: flex;
    gap: var(--space-2);
    flex-wrap: wrap;
  }

  .button {
    height: var(--control-height);
    padding: 0 var(--space-3);
    font-weight: 500;
    color: var(--color-text);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    cursor: pointer;
  }

  .button:disabled,
  .link:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .refused {
    margin: 0;
    font-size: 13px;
    overflow-wrap: anywhere;
    color: var(--color-warning);
  }

  .problem {
    margin: 0;
    overflow-wrap: anywhere;
    font-size: 13px;
    color: var(--color-error);
  }
</style>
