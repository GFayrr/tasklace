<script lang="ts">
  import { TAG_PALETTE } from '../../core/tags/tag-palette';
  import type { ThemeCardContent } from '../theme/theme-card';

  const PREVIEW_TAGS: readonly string[] = TAG_PALETTE.slice(0, 2);

  let { card, chosen, choose }: { card: ThemeCardContent; chosen: boolean; choose: () => void } =
    $props();
</script>

<label class={['card', { chosen }]}>
  <input type="radio" name="tasklace-theme" value={card.key} checked={chosen} onchange={choose} />
  <span class="preview" aria-hidden="true">
    {#each card.looks as look (look)}
      <span class="look" style:background-color={look.background}>
        <span class="strip" style:background-color={look.surface}></span>
        {#each PREVIEW_TAGS as color (color)}
          <span class="bar" style:background-color={color}></span>
        {/each}
        <span class="bar short" style:background-color={look.action}></span>
      </span>
    {/each}
  </span>
  <span class="name">{card.name}</span>
  <span class="hint">{card.hint}</span>
</label>

<style>
  .card {
    position: relative;
    display: grid;
    align-content: start;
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

  .name,
  .hint {
    overflow-wrap: anywhere;
  }

  .hint {
    font-size: 12px;
    color: var(--color-text-secondary);
  }
</style>
