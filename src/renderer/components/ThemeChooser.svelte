<script lang="ts">
  import type { AppState } from '../app/app-state.svelte';
  import { TAG_PALETTE } from '../../core/tags/tag-palette';
  import { OFFICIAL_THEMES, type ThemeChoice } from '../../core/theme/theme-choice';
  import type { Theme } from '../../core/theme/theme';

  type ThemeCard = 'sandGraphite' | 'graphite' | 'system';

  const CARDS: readonly ThemeCard[] = ['sandGraphite', 'graphite', 'system'];
  const CHOICES: Readonly<Record<ThemeCard, ThemeChoice>> = {
    sandGraphite: { kind: 'official', theme: 'sand-graphite' },
    graphite: { kind: 'official', theme: 'graphite' },
    system: { kind: 'system' },
  };
  const LOOKS: Readonly<Record<ThemeCard, readonly Theme[]>> = {
    sandGraphite: [OFFICIAL_THEMES['sand-graphite']],
    graphite: [OFFICIAL_THEMES.graphite],
    system: [OFFICIAL_THEMES['sand-graphite'], OFFICIAL_THEMES.graphite],
  };
  const PREVIEW_TAGS: readonly string[] = TAG_PALETTE.slice(0, 2);

  let { app }: { app: AppState } = $props();
  const text = $derived(app.messages.tasklace);
  let picked = $derived(cardOf(app.appearance.choice));
  let notKept = $state(false);

  /** Names the card of a choice of a theme. */
  function cardOf(choice: ThemeChoice): ThemeCard {
    if (choice.kind === 'system') {
      return 'system';
    }
    return choice.theme === 'graphite' ? 'graphite' : 'sandGraphite';
  }

  /** Chooses the theme of a card, putting the card of the theme shown back when this computer could not keep it. */
  async function choose(card: ThemeCard): Promise<void> {
    notKept = !(await app.appearance.choose(CHOICES[card]));
    picked = cardOf(app.appearance.choice);
  }
</script>

<section class="part" aria-labelledby="tasklace-appearance-title">
  <h3 id="tasklace-appearance-title">{text.appearanceHeading}</h3>
  <div class="themes" role="radiogroup" aria-labelledby="tasklace-appearance-title">
    {#each CARDS as card (card)}
      <label class={['card', { chosen: picked === card }]}>
        <input
          type="radio"
          name="tasklace-theme"
          value={card}
          bind:group={picked}
          onchange={() => void choose(card)}
        />
        <span class="preview" aria-hidden="true">
          {#each LOOKS[card] as look (look)}
            <span class="look" style:background-color={look.background}>
              <span class="strip" style:background-color={look.surface}></span>
              {#each PREVIEW_TAGS as color (color)}
                <span class="bar" style:background-color={color}></span>
              {/each}
              <span class="bar short" style:background-color={look.action}></span>
            </span>
          {/each}
        </span>
        <span class="name">{text.themes[card].name}</span>
        <span class="hint">{text.themes[card].hint}</span>
      </label>
    {/each}
  </div>
  {#if notKept}
    <p class="problem" role="alert">{text.themeNotKept}</p>
  {/if}
</section>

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

  .card {
    position: relative;
    display: grid;
    gap: 2px;
    padding: var(--space-2);
    font-size: 13px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    cursor: pointer;
  }

  .card.chosen {
    outline: 2px solid var(--color-action);
    outline-offset: 1px;
  }

  .card:has(input:focus-visible) {
    outline: 2px solid var(--color-focus);
    outline-offset: 2px;
  }

  input {
    position: absolute;
    inset: 0;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }

  .preview {
    display: flex;
    height: 44px;
    margin-bottom: var(--space-1);
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: 4px;
  }

  .look {
    flex: 1;
    display: grid;
    align-content: start;
    gap: 3px;
  }

  .strip {
    height: 9px;
    margin-bottom: 2px;
  }

  .bar {
    width: 60%;
    height: 5px;
    margin-left: 8px;
    border-radius: 2px;
  }

  .bar.short {
    width: 30%;
  }

  .name {
    font-weight: 500;
  }

  .hint {
    font-size: 12px;
    color: var(--color-text-secondary);
  }

  .problem {
    margin: 0;
    font-size: 13px;
    color: var(--color-error);
  }
</style>
