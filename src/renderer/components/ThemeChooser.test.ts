import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppState } from '../app/app-state.svelte';
import { fakeAppContext, settle } from '../app/testing/fake-app-context';
import english from '../locales/en.json';
import App from './App.svelte';
import { button, click, render, update } from './testing/render';

const TEXT = english.tasklace;

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.removeAttribute('style');
});

/** Renders the welcome screen and opens the settings of this computer. */
async function openSettings() {
  const fake = fakeAppContext();
  const app = new AppState(fake.context);
  await app.appearance.load();
  const root = render(App, { app });
  click(button(root, TEXT.footerLink));
  return { app, root, ...fake };
}

/** Lists the cards of the themes with their names, hints and whether each is chosen. */
function cardsIn(root: ParentNode): (readonly [string, string, boolean])[] {
  return [...root.querySelectorAll<HTMLLabelElement>('.themes .card')].map((card) => [
    card.querySelector('.name')?.textContent ?? '',
    card.querySelector('.hint')?.textContent ?? '',
    card.querySelector('input')?.checked ?? false,
  ]);
}

/** Chooses the card of a theme as a person would, and waits for what it started. */
async function pick(root: ParentNode, position: number): Promise<void> {
  const input = root.querySelectorAll<HTMLInputElement>('.themes input')[position];
  if (input === undefined) {
    throw new Error(`No card at ${String(position)}`);
  }
  input.checked = true;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
  update();
}

describe('the choice of a theme', () => {
  it('shows the three themes as cards named for screen readers, the one in use chosen', async () => {
    const { root } = await openSettings();
    expect(root.querySelector('[role="radiogroup"]')?.getAttribute('aria-labelledby')).toBe(
      'tasklace-appearance-title',
    );
    expect(root.querySelector('#tasklace-appearance-title')?.textContent).toBe('Appearance');
    expect(cardsIn(root)).toEqual([
      ['Sand & Graphite', 'Light · official', true],
      ['Graphite', 'Dark · official', false],
      ['Same as the system', 'Light or dark, as your computer is set', false],
    ]);
    expect(root.querySelectorAll('.themes .card')[2]?.querySelectorAll('.look')).toHaveLength(2);
  });

  it('shows a theme at once once it is kept, the page taking its colors', async () => {
    const { root, control } = await openSettings();
    await pick(root, 1);
    expect(control.appearance.requests).toEqual([
      ['themeChoice'],
      ['setThemeChoice', { kind: 'official', theme: 'graphite' }],
    ]);
    expect(cardsIn(root).map(([, , chosen]) => chosen)).toEqual([false, true, false]);
    expect(document.documentElement.style.getPropertyValue('--color-background')).toBe('#1B1A18');
    expect(root.querySelector('[role="alert"]')).toBeNull();
    await pick(root, 2);
    expect(control.appearance.requests.at(-1)).toEqual(['setThemeChoice', { kind: 'system' }]);
  });

  it('says a theme could not be kept and keeps the card of the theme shown', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { root, control } = await openSettings();
    control.appearance.setResult = { ok: false, error: { code: 'WRITE_FAILED' } };
    await pick(root, 1);
    expect(root.querySelector('[role="alert"]')?.textContent).toBe(TEXT.themeNotKept);
    expect(cardsIn(root).map(([, , chosen]) => chosen)).toEqual([true, false, false]);
    expect(document.documentElement.style.getPropertyValue('--color-background')).toBe('#F7F6F3');
    control.appearance.setResult = { ok: true, value: null };
    await pick(root, 1);
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });

  it('follows a theme chosen in another window', async () => {
    const { root, control } = await openSettings();
    control.appearance.listener?.({ kind: 'system' });
    update();
    expect(cardsIn(root).map(([, , chosen]) => chosen)).toEqual([false, false, true]);
  });
});
