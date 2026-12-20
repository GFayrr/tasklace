<script lang="ts">
  import type { AppState } from '../app/app-state.svelte';
  import type { AddedTheme } from '../app/appearance-state.svelte';
  import { SAND_GRAPHITE } from '../../core/theme/sand-graphite';
  import type { Theme } from '../../core/theme/theme';
  import { OFFICIAL_THEMES, type ThemeChoice } from '../../core/theme/theme-choice';
  import type { CustomTheme, ThemeFileName } from '../../core/theme/theme-file';
  import { countMessage, fillMessage } from '../i18n/messages';
  import { applyTheme } from '../theme/theme';
  import { contrastIssueText, refusedThemeText } from '../theme/theme-text';
  import type { ThemeCardContent } from '../theme/theme-card';
  import ThemeCard from './ThemeCard.svelte';
  import type { ConfirmQuestion } from './confirm-question';
  import ConfirmDialog from './ConfirmDialog.svelte';

  type WarnedTheme = Extract<AddedTheme, { readonly kind: 'added' }>;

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
  const question = $derived(warned === null ? null : contrastQuestion(warned));

  /** Reads the folder of themes again each time the settings open, telling when the theme chosen can no longer be used. */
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

  /** Asks whether to keep a theme just added whose colors are too close, naming the first pairs. */
  function contrastQuestion({ name, contrastIssues }: WarnedTheme): ConfirmQuestion {
    const shown = contrastIssues
      .slice(0, MAX_SHOWN_ISSUES)
      .map((issue) => contrastIssueText(app.messages, app.locale, issue));
    const others = contrastIssues.length - shown.length;
    return {
      title: fillMessage(customText.addedTitle, { name }),
      body: customText.addedBody,
      details:
        others > 0 ? [...shown, fillMessage(customText.andMore, { count: String(others) })] : shown,
      confirm: customText.keep,
      danger: false,
    };
  }

  /** Reads the themes of this computer again, telling when the one chosen was lost. */
  async function reload(): Promise<void> {
    const lost = await appearance.load();
    if (lost !== null) {
      problem = fillMessage(customText.lost, { file: lost });
    }
  }

  /** Chooses a theme, putting the card of the theme shown back when this computer could not keep it. */
  async function choose(choice: ThemeChoice): Promise<void> {
    picked = keyOf(choice);
    problem = (await appearance.choose(choice)) ? null : text.themeNotKept;
    picked = keyOf(appearance.choice);
  }

  /** Adds a theme from a file, asking whether to keep one whose colors are too close, and telling why one was not added. */
  async function add(): Promise<void> {
    const added = await appearance.add();
    if (added.kind === 'cancelled') {
      return;
    }
    if (added.kind === 'added') {
      problem = null;
      warned = added.contrastIssues.length > 0 ? added : null;
      return;
    }
    problem =
      added.kind === 'refused'
        ? refusedThemeText(app.messages, added.refused)
        : customText.notAdded;
  }

  /** Removes a custom theme, reading the themes again when it could not be, since its file may be gone all the same. */
  async function remove(file: ThemeFileName): Promise<void> {
    if (await appearance.remove(file)) {
      problem = null;
      return;
    }
    await appearance.load();
    problem = customText.notRemoved;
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

  /** Shows the theme shown before the one just added again, unless the question was already answered. */
  function goBack(): void {
    if (warned === null) {
      return;
    }
    const { previous } = warned;
    warned = null;
    void choose(previous);
  }
</script>

<section class="part" aria-labelledby="tasklace-appearance-title" {@attach followOpening}>
  <h3 id="tasklace-appearance-title">{text.appearanceHeading}</h3>
  <div class="themes" role="radiogroup" aria-labelledby="tasklace-appearance-title">
    {#each officialCards as card (card.key)}
      <ThemeCard {card} chosen={picked === card.key} choose={() => void choose(card.choice)} />
    {/each}
    {#each appearance.customThemes as theme (theme.fileName)}
      {@const card = customCard(theme)}
      <div class="custom">
        <ThemeCard {card} chosen={picked === card.key} choose={() => void choose(card.choice)} />
        <button
          type="button"
          class="link"
          aria-label={fillMessage(customText.removeNamed, { name: theme.name })}
          disabled={busy}
          onclick={() => void run(() => remove(theme.fileName))}>{customText.remove}</button
        >
      </div>
    {/each}
  </div>
  <p class="about">{customText.about}</p>
  <div class="files">
    <button type="button" class="button" disabled={busy} onclick={() => void run(openFolder)}
      >{customText.openFolder}</button
    >
    <button type="button" class="button" disabled={busy} onclick={() => void run(add)}
      >{customText.add}</button
    >
  </div>
  {#if problem !== null}
    <p class="problem" role="alert">{problem}</p>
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
