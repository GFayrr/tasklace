import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppState } from '../app/app-state.svelte';
import { fakeAppContext, settle } from '../app/testing/fake-app-context';
import english from '../locales/en.json';
import App from './App.svelte';
import { button, click, render, single, update } from './testing/render';
import type { Appearance } from '../../preload/bridge-contract';
import { customTheme, PASTEL_COLORS } from '../../core/testing/custom-themes';
import { findContrastIssues } from '../../core/theme/contrast';

const TEXT = english.tasklace;

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.removeAttribute('style');
});

/** Renders the welcome screen and opens the settings of this computer. */
async function openSettings(changes: Partial<Appearance> = {}) {
  const fake = fakeAppContext();
  const { appearance } = fake.control;
  appearance.shown = { ...appearance.shown, ...changes };
  const app = new AppState(fake.context);
  const root = render(App, { app });
  click(button(root, TEXT.footerLink));
  await settle();
  update();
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

  it('shows a theme as soon as this computer has kept it, the page taking its colors', async () => {
    const { root, control } = await openSettings();
    await pick(root, 1);
    expect(control.appearance.requests).toEqual([
      ['appearance'],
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
    control.appearance.failure = { code: 'WRITE_FAILED' };
    await pick(root, 1);
    expect(root.querySelector('[role="alert"]')?.textContent).toBe(TEXT.themeNotKept);
    expect(cardsIn(root).map(([, , chosen]) => chosen)).toEqual([true, false, false]);
    expect(document.documentElement.style.getPropertyValue('--color-background')).toBe('#F7F6F3');
    control.appearance.failure = null;
    await pick(root, 1);
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });

  it('follows a theme chosen in another window', async () => {
    const { root, control } = await openSettings();
    control.appearance.listener?.({ ...control.appearance.shown, choice: { kind: 'system' } });
    update();
    expect(cardsIn(root).map(([, , chosen]) => chosen)).toEqual([false, false, true]);
  });
});

const CUSTOM = TEXT.customThemes;
const REMOVE_PASTEL = 'Remove the theme “Pastel” of pastel.tasklace-theme';
const HARBOUR = customTheme('harbour.tasklace-theme', 'Harbour');
const PASTEL = customTheme('pastel.tasklace-theme', 'Pastel', PASTEL_COLORS);

/** Clicks a button and waits for what it started. */
async function press(root: ParentNode, name: string): Promise<void> {
  click(button(root, name));
  await settle();
  update();
}

/** Opens the settings and adds a theme from a file, which the main process answers as added. */
async function addTheme(theme: typeof HARBOUR) {
  const opened = await openSettings({ choice: { kind: 'official', theme: 'graphite' } });
  const { appearance } = opened.control;
  appearance.shown = {
    ...appearance.shown,
    choice: { kind: 'custom', file: theme.fileName },
    customThemes: [theme],
  };
  appearance.addResult = {
    ok: true,
    value: { kind: 'added', file: theme.fileName, appearance: appearance.shown },
  };
  await press(opened.root, CUSTOM.add);
  return opened;
}

/** Finds the window asking whether to keep a theme whose colors are too close. */
function question(root: ParentNode): HTMLDialogElement | null {
  return root.querySelector('#theme-contrast-title')?.closest('dialog') ?? null;
}

describe('custom themes', () => {
  it('have their cards after the official ones, with their file and what is wrong with the others', async () => {
    const { root } = await openSettings({
      choice: { kind: 'custom', file: HARBOUR.fileName },
      customThemes: [HARBOUR, PASTEL],
      refusedThemes: [
        { fileName: 'a.tasklace-theme', issue: { code: 'MISSING_COLOR', color: 'gridLine' } },
      ],
      unreadThemes: 1,
    });
    expect(cardsIn(root).slice(3)).toEqual([
      ['Harbour', 'Custom · from harbour.tasklace-theme', true],
      ['Pastel', 'Custom · from pastel.tasklace-theme', false],
    ]);
    expect([...root.querySelectorAll('.refused')].map((each) => each.textContent)).toEqual([
      '“a.tasklace-theme” cannot be used. The color “gridLine” is missing.',
      '1 more theme file is not shown: Tasklace reads at most 64.',
    ]);
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });

  it('are read again each time the settings open, telling of a theme that was lost', async () => {
    const { app, root, control } = await openSettings();
    app.closeTasklaceSettings();
    update();
    control.appearance.shown = {
      ...control.appearance.shown,
      customThemes: [PASTEL],
      lostTheme: { file: HARBOUR.fileName, isChoiceKept: false },
    };
    app.openTasklaceSettings();
    update();
    await settle();
    update();
    expect(control.appearance.requests).toEqual([['appearance'], ['appearance']]);
    expect(cardsIn(root)).toHaveLength(4);
    expect(single(root, '[role="alert"]').textContent).toBe(
      'The file “harbour.tasklace-theme” of your theme is gone, so Tasklace shows Sand & Graphite again.',
    );
  });

  it('show at once when added, without a question when every color reads well', async () => {
    const { root } = await addTheme(HARBOUR);
    expect(cardsIn(root).at(-1)).toEqual(['Harbour', 'Custom · from harbour.tasklace-theme', true]);
    expect(question(root)).toBeNull();
  });

  it('are kept after a warning naming the first pairs too close, in colors that always read well', async () => {
    const { app, root } = await addTheme(PASTEL);
    const dialog = question(root);
    const others = findContrastIssues(PASTEL_COLORS).length - 4;
    expect(dialog?.open).toBe(true);
    expect(dialog?.querySelector('h3')?.textContent).toBe('“Pastel” was added');
    const items = [...(dialog?.querySelectorAll('li') ?? [])].map((item) => item.textContent);
    expect(items).toHaveLength(5);
    expect(items[0]).toBe('Secondary text on background: 3:1, at least 4.5:1');
    expect(items[4]).toBe(`and ${String(others)} more`);
    expect(dialog?.parentElement?.style.getPropertyValue('--color-text')).toBe('#1C1B19');
    expect(dialog?.parentElement?.style.getPropertyValue('--color-surface')).toBe('#FFFFFF');
    await press(root, CUSTOM.keep);
    expect(question(root)).toBeNull();
    expect(app.appearance.choice).toEqual({ kind: 'custom', file: PASTEL.fileName });
  });

  it('give way to the theme shown before when the user goes back, the theme staying in the list', async () => {
    const { app, root } = await addTheme(PASTEL);
    await press(root, CUSTOM.goBack);
    expect(question(root)).toBeNull();
    expect(app.appearance.choice).toEqual({ kind: 'official', theme: 'graphite' });
    expect(cardsIn(root).map(([name, , chosen]) => [name, chosen])).toEqual([
      ['Sand & Graphite', false],
      ['Graphite', true],
      ['Same as the system', false],
      ['Pastel', false],
    ]);
  });

  it('are not added from a file refused or that could not be copied, nor when the user cancels', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { root, control } = await openSettings();
    await press(root, CUSTOM.add);
    expect(root.querySelector('[role="alert"]')).toBeNull();
    const issue = { code: 'INVALID_COLOR', color: 'warning', written: 'orange' } as const;
    control.appearance.addResult = {
      ok: true,
      value: { kind: 'refused', refused: { fileName: 'sunset.tasklace-theme', issue } },
    };
    await press(root, CUSTOM.add);
    expect(single(root, '[role="alert"]').textContent).toBe(
      '“sunset.tasklace-theme” cannot be used. The color “warning” is written “orange”; write it as # and six hexadecimal digits, for example #855A15.',
    );
    control.appearance.addResult = { ok: false, error: { code: 'WRITE_FAILED' } };
    await press(root, CUSTOM.add);
    expect(single(root, '[role="alert"]').textContent).toBe(CUSTOM.notAdded);
  });

  it('are removed by their own button, the list being read again when the file could not be', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { root, control } = await openSettings({ customThemes: [HARBOUR, PASTEL] });
    await press(root, 'Remove the theme “Harbour” of harbour.tasklace-theme');
    expect(
      cardsIn(root)
        .slice(3)
        .map(([name]) => name),
    ).toEqual(['Pastel']);
    expect(document.activeElement).toBe(button(root, REMOVE_PASTEL));
    expect(root.querySelector('[role="alert"]')).toBeNull();
    control.appearance.failure = { code: 'WRITE_FAILED' };
    await press(root, REMOVE_PASTEL);
    expect(control.appearance.requests.slice(-2)).toEqual([
      ['removeTheme', PASTEL.fileName],
      ['appearance'],
    ]);
    expect(single(root, '[role="alert"]').textContent).toBe(
      `${CUSTOM.notRemoved} ${CUSTOM.choiceNotRead}`,
    );
  });

  it('leave the focus on “Add a theme…” once the last one is removed', async () => {
    const { root } = await openSettings({ customThemes: [PASTEL] });
    await press(root, REMOVE_PASTEL);
    expect(document.activeElement).toBe(button(root, CUSTOM.add));
  });

  it('tell that the file of the one chosen is gone after another was removed, whether it was or not', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { root, control, context } = await openSettings({ customThemes: [PASTEL] });
    const lostTheme = { file: HARBOUR.fileName, isChoiceKept: true };
    control.appearance.shown = { ...control.appearance.shown, lostTheme };
    const kept =
      'The theme in “harbour.tasklace-theme” cannot be used for now, so Tasklace shows Sand & Graphite. Your choice is kept.';
    vi.spyOn(context.bridge, 'removeTheme').mockResolvedValueOnce({
      ok: false,
      error: { code: 'WRITE_FAILED' },
    });
    await press(root, REMOVE_PASTEL);
    expect(single(root, '[role="alert"]').textContent).toBe(`${CUSTOM.notRemoved} ${kept}`);
    await press(root, REMOVE_PASTEL);
    expect(single(root, '[role="alert"]').textContent).toBe(kept);
  });

  it('ask the same question when one hard to read is chosen, its card saying so, and stay in colors that read well', async () => {
    const { app, root } = await openSettings({ customThemes: [HARBOUR, PASTEL] });
    const section = single(root, '.themes').closest('section');
    expect(
      [...root.querySelectorAll('.custom')].map(
        (card) => card.querySelector('.hard-to-read')?.textContent ?? null,
      ),
    ).toEqual([null, CUSTOM.hardToRead]);
    await pick(root, 3);
    expect(question(root)).toBeNull();
    expect(section?.style.getPropertyValue('--color-background')).toBe('#1B1A18');
    expect(section?.classList.contains('readable')).toBe(false);
    await pick(root, 4);
    expect(question(root)?.querySelector('h3')?.textContent).toBe('“Pastel” is hard to read');
    expect(document.documentElement.style.getPropertyValue('--color-background')).toBe('#FFF8F2');
    expect(section?.style.getPropertyValue('--color-background')).toBe('#F7F6F3');
    expect(section?.classList.contains('readable')).toBe(true);
    await press(root, CUSTOM.goBack);
    expect(app.appearance.choice).toEqual({ kind: 'custom', file: HARBOUR.fileName });
    expect(question(root)).toBeNull();
  });

  it('say when the earlier theme cannot be kept on going back', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { app, root, control } = await addTheme(PASTEL);
    control.appearance.failure = { code: 'WRITE_FAILED' };
    await press(root, CUSTOM.goBack);
    expect(single(root, '[role="alert"]').textContent).toBe(TEXT.themeNotKept);
    expect(app.appearance.choice).toEqual({ kind: 'custom', file: PASTEL.fileName });
  });

  it('are read again when the one picked can no longer be used', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { root, control, context } = await openSettings({ customThemes: [HARBOUR] });
    vi.spyOn(context.bridge, 'setThemeChoice').mockImplementationOnce(() => {
      control.appearance.shown = { ...control.appearance.shown, customThemes: [] };
      return Promise.resolve({ ok: false, error: { code: 'READ_FAILED' } });
    });
    await pick(root, 3);
    expect(single(root, '[role="alert"]').textContent).toBe(CUSTOM.unusable);
    expect(cardsIn(root).map(([, , chosen]) => chosen)).toEqual([true, false, false]);
  });

  it('give the card of the theme shown back and report an unexpected error of a choice', async () => {
    const { app, root } = await openSettings();
    const fault = new Error('broken on purpose');
    vi.spyOn(app.appearance, 'choose').mockRejectedValueOnce(fault);
    const reported = vi.spyOn(app, 'reportUnexpectedError').mockImplementation(() => undefined);
    await pick(root, 1);
    expect(reported.mock.calls).toEqual([[fault]]);
    expect(cardsIn(root).map(([, , chosen]) => chosen)).toEqual([true, false, false]);
  });

  it('say that one was added but could not be chosen, and that their folder could not be read', async () => {
    const { root, control } = await openSettings({ isFolderUnread: true });
    expect([...root.querySelectorAll('.refused')].map((each) => each.textContent)).toEqual([
      CUSTOM.folderNotRead,
    ]);
    control.appearance.addResult = {
      ok: true,
      value: {
        kind: 'unchosen',
        appearance: {
          ...control.appearance.shown,
          isFolderUnread: false,
          customThemes: [HARBOUR],
        },
      },
    };
    await press(root, CUSTOM.add);
    expect(single(root, '[role="alert"]').textContent).toBe(CUSTOM.notChosen);
    expect(cardsIn(root).at(-1)).toEqual([
      'Harbour',
      'Custom · from harbour.tasklace-theme',
      false,
    ]);
  });

  it('open their folder, telling when it does not open', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { root, control } = await openSettings();
    await press(root, CUSTOM.openFolder);
    expect(control.appearance.requests.at(-1)).toEqual(['openThemesFolder']);
    expect(root.querySelector('[role="alert"]')).toBeNull();
    control.appearance.folderResult = { ok: false, error: { code: 'READ_FAILED' } };
    await press(root, CUSTOM.openFolder);
    expect(single(root, '[role="alert"]').textContent).toBe(CUSTOM.folderNotOpened);
  });

  it('report an unexpected error and give their buttons back', async () => {
    const { app, root } = await openSettings();
    const fault = new Error('broken on purpose');
    vi.spyOn(app.appearance, 'openFolder').mockRejectedValueOnce(fault);
    const reported = vi.spyOn(app, 'reportUnexpectedError').mockImplementation(() => undefined);
    await press(root, CUSTOM.openFolder);
    expect(reported.mock.calls).toEqual([[fault]]);
    expect(button(root, CUSTOM.openFolder).disabled).toBe(false);
  });
});
