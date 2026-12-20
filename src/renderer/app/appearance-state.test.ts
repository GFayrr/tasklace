import { afterEach, describe, expect, it, vi } from 'vitest';
import { GRAPHITE } from '../../core/theme/graphite';
import { SAND_GRAPHITE } from '../../core/theme/sand-graphite';
import { AppearanceState } from './appearance-state.svelte';
import { AppState } from './app-state.svelte';
import { fakeAppContext, type FakeBridgeControl } from './testing/fake-app-context';
import { customTheme, PASTEL_COLORS } from '../../core/testing/custom-themes';
import { findContrastIssues } from '../../core/theme/contrast';
import type { ThemeChoice } from '../../core/theme/theme-choice';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Builds the state of the theme over a fake bridge and a fake preference of the system. */
function appearanceOf(systemPrefersDark = false) {
  const fake = fakeAppContext();
  fake.control.appearance.systemPrefersDark = systemPrefersDark;
  return {
    appearance: new AppearanceState(fake.context.bridge, fake.context.systemPrefersDark),
    ...fake,
  };
}

/** Makes the main process answer that a theme is chosen. */
function choose({ appearance }: FakeBridgeControl, choice: ThemeChoice): void {
  appearance.shown = { ...appearance.shown, choice };
}

describe('AppearanceState', () => {
  it('shows Sand & Graphite until it asks the main process, then the theme chosen', async () => {
    const { appearance, control } = appearanceOf();
    choose(control, { kind: 'official', theme: 'graphite' });
    expect([appearance.choice, appearance.theme]).toEqual([
      { kind: 'official', theme: 'sand-graphite' },
      SAND_GRAPHITE,
    ]);
    await appearance.load();
    expect([appearance.choice, appearance.theme]).toEqual([
      { kind: 'official', theme: 'graphite' },
      GRAPHITE,
    ]);
    expect(control.appearance.requests).toEqual([['appearance']]);
  });

  it('keeps Sand & Graphite when the theme cannot be read, logging why', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { appearance, control } = appearanceOf(true);
    control.appearance.failure = { code: 'READ_FAILED' };
    expect(await appearance.load()).toBe(false);
    expect(appearance.theme).toBe(SAND_GRAPHITE);
    expect(warn.mock.calls).toEqual([
      ['The theme chosen on this computer could not be read:', 'READ_FAILED'],
    ]);
  });

  it('follows the system, at once and when it changes, for the choice of the system', async () => {
    const { appearance, control } = appearanceOf(true);
    choose(control, { kind: 'system' });
    await appearance.load();
    expect(appearance.theme).toBe(GRAPHITE);
    control.appearance.systemListener?.({ matches: false });
    expect(appearance.theme).toBe(SAND_GRAPHITE);
    control.appearance.systemListener?.({ matches: true });
    expect(appearance.theme).toBe(GRAPHITE);
  });

  it('shows a theme chosen once this computer kept it, and keeps the theme shown when it could not', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { appearance, control } = appearanceOf();
    expect(await appearance.choose({ kind: 'official', theme: 'graphite' })).toBe('kept');
    expect(appearance.theme).toBe(GRAPHITE);
    control.appearance.failure = { code: 'WRITE_FAILED' };
    expect(await appearance.choose({ kind: 'official', theme: 'sand-graphite' })).toBe('failed');
    expect(appearance.theme).toBe(GRAPHITE);
    control.appearance.failure = { code: 'READ_FAILED' };
    expect(await appearance.choose({ kind: 'system' })).toBe('unusable');
    expect(control.appearance.requests).toEqual([
      ['setThemeChoice', { kind: 'official', theme: 'graphite' }],
      ['setThemeChoice', { kind: 'official', theme: 'sand-graphite' }],
      ['setThemeChoice', { kind: 'system' }],
    ]);
    expect(warn.mock.calls).toEqual([
      ['The theme could not be kept on this computer:', 'WRITE_FAILED'],
      ['The theme could not be kept on this computer:', 'READ_FAILED'],
    ]);
  });

  it('shows the theme chosen in another window', () => {
    const { appearance, control } = appearanceOf();
    control.appearance.listener?.({
      ...control.appearance.shown,
      choice: { kind: 'official', theme: 'graphite' },
    });
    expect(appearance.theme).toBe(GRAPHITE);
  });

  it('gives the application state the theme it shows', async () => {
    const { context } = fakeAppContext();
    const app = new AppState(context);
    expect(app.theme).toBe(SAND_GRAPHITE);
    await app.appearance.choose({ kind: 'official', theme: 'graphite' });
    expect(app.theme).toBe(GRAPHITE);
  });
});

describe('custom themes', () => {
  const pastel = customTheme('pastel.tasklace-theme', 'Pastel', PASTEL_COLORS);
  const harbour = customTheme('harbour.tasklace-theme', 'Harbour');

  it('are shown with the files that cannot be used, and one can be chosen', async () => {
    const { appearance, control } = appearanceOf();
    const refusedThemes = [{ fileName: 'a', issue: { code: 'NOT_A_THEME' } }] as const;
    control.appearance.shown = {
      ...control.appearance.shown,
      customThemes: [harbour, pastel],
      refusedThemes,
      unreadThemes: 2,
      lostTheme: { file: harbour.fileName, isChoiceKept: true },
      isFolderUnread: true,
      isChoiceUnread: true,
    };
    expect(await appearance.load()).toBe(true);
    expect(appearance.lostTheme).toEqual({ file: harbour.fileName, isChoiceKept: true });
    expect([appearance.isFolderUnread, appearance.isChoiceUnread]).toEqual([true, true]);
    expect(appearance.customThemes).toEqual([harbour, pastel]);
    expect(appearance.refusedThemes).toBe(refusedThemes);
    expect(appearance.unreadThemes).toBe(2);
    await appearance.choose({ kind: 'custom', file: pastel.fileName });
    expect(appearance.theme).toBe(PASTEL_COLORS);
  });

  it('are added from a file and shown at once, telling the pairs too close and the theme shown before', async () => {
    const { appearance, control } = appearanceOf();
    const previous: ThemeChoice = { kind: 'official', theme: 'graphite' };
    await appearance.choose(previous);
    control.appearance.addResult = {
      ok: true,
      value: {
        kind: 'added',
        file: pastel.fileName,
        appearance: {
          ...control.appearance.shown,
          choice: { kind: 'custom', file: pastel.fileName },
          customThemes: [harbour, pastel],
        },
      },
    };
    expect(await appearance.add()).toEqual({
      kind: 'added',
      name: 'Pastel',
      contrastIssues: findContrastIssues(PASTEL_COLORS),
      previous,
    });
    expect(appearance.theme).toBe(PASTEL_COLORS);
  });

  it('lead back to Sand & Graphite when the one chosen could not be shown', async () => {
    const { appearance, control } = appearanceOf();
    const choice = { kind: 'custom', file: harbour.fileName } as const;
    const lostTheme = { file: harbour.fileName, isChoiceKept: true };
    control.appearance.shown = { ...control.appearance.shown, choice, lostTheme };
    await appearance.load();
    expect([appearance.choice, appearance.theme]).toEqual([choice, SAND_GRAPHITE]);
    expect(appearance.choiceShown).toEqual({ kind: 'official', theme: 'sand-graphite' });
  });

  it('are in the list even when one added could not be chosen', async () => {
    const { appearance, control } = appearanceOf();
    control.appearance.addResult = {
      ok: true,
      value: {
        kind: 'unchosen',
        appearance: { ...control.appearance.shown, customThemes: [pastel] },
      },
    };
    expect(await appearance.add()).toEqual({ kind: 'unchosen' });
    expect([appearance.customThemes, appearance.theme]).toEqual([[pastel], SAND_GRAPHITE]);
  });

  it('are not added when the user cancels, the file is refused or this computer fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { appearance, control } = appearanceOf();
    expect(await appearance.add()).toEqual({ kind: 'cancelled' });
    const refused = {
      kind: 'refused',
      refused: { fileName: 'a', issue: { code: 'NOT_A_THEME' } },
    } as const;
    control.appearance.addResult = { ok: true, value: refused };
    expect(await appearance.add()).toEqual(refused);
    control.appearance.addResult = { ok: false, error: { code: 'WRITE_FAILED' } };
    expect(await appearance.add()).toEqual({ kind: 'failed' });
    control.appearance.addResult = {
      ok: true,
      value: { kind: 'added', file: pastel.fileName, appearance: control.appearance.shown },
    };
    expect(await appearance.add()).toEqual({ kind: 'failed' });
    expect(warn.mock.calls).toEqual([['The theme could not be added:', 'WRITE_FAILED']]);
    expect(error.mock.calls).toEqual([
      ['The theme pastel.tasklace-theme was added but is not among the themes.'],
    ]);
    expect(appearance.theme).toBe(SAND_GRAPHITE);
  });

  it('are removed, and their folder opens, telling when either fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { appearance, control } = appearanceOf();
    control.appearance.shown = { ...control.appearance.shown, customThemes: [harbour, pastel] };
    expect(await appearance.remove(harbour.fileName)).toBe(true);
    expect(appearance.customThemes).toEqual([pastel]);
    expect(await appearance.openFolder()).toBe(true);
    control.appearance.failure = { code: 'WRITE_FAILED' };
    control.appearance.folderResult = { ok: false, error: { code: 'READ_FAILED' } };
    expect(await appearance.remove(pastel.fileName)).toBe(false);
    expect(await appearance.openFolder()).toBe(false);
    expect(control.appearance.requests).toEqual([
      ['removeTheme', harbour.fileName],
      ['openThemesFolder'],
      ['removeTheme', pastel.fileName],
      ['openThemesFolder'],
    ]);
    expect(warn.mock.calls).toEqual([
      ['The theme could not be removed:', 'WRITE_FAILED'],
      ['The folder of themes could not be opened:', 'READ_FAILED'],
    ]);
  });
});
