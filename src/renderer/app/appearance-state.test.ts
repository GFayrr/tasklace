import { afterEach, describe, expect, it, vi } from 'vitest';
import { GRAPHITE } from '../../core/theme/graphite';
import { SAND_GRAPHITE } from '../../core/theme/sand-graphite';
import { AppearanceState } from './appearance-state.svelte';
import { AppState } from './app-state.svelte';
import { fakeAppContext } from './testing/fake-app-context';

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

describe('AppearanceState', () => {
  it('shows Sand & Graphite until it asks the main process, then the theme chosen', async () => {
    const { appearance, control } = appearanceOf();
    control.appearance.choiceResult = { ok: true, value: { kind: 'official', theme: 'graphite' } };
    expect([appearance.choice, appearance.theme]).toEqual([
      { kind: 'official', theme: 'sand-graphite' },
      SAND_GRAPHITE,
    ]);
    await appearance.load();
    expect([appearance.choice, appearance.theme]).toEqual([
      { kind: 'official', theme: 'graphite' },
      GRAPHITE,
    ]);
    expect(control.appearance.requests).toEqual([['themeChoice']]);
  });

  it('keeps Sand & Graphite when the theme cannot be read, logging why', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { appearance, control } = appearanceOf(true);
    control.appearance.choiceResult = { ok: false, error: { code: 'READ_FAILED' } };
    await appearance.load();
    expect(appearance.theme).toBe(SAND_GRAPHITE);
    expect(warn.mock.calls).toEqual([
      ['The theme chosen on this computer could not be read:', 'READ_FAILED'],
    ]);
  });

  it('follows the system, at once and when it changes, for the choice of the system', async () => {
    const { appearance, control } = appearanceOf(true);
    control.appearance.choiceResult = { ok: true, value: { kind: 'system' } };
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
    expect(await appearance.choose({ kind: 'official', theme: 'graphite' })).toBe(true);
    expect(appearance.theme).toBe(GRAPHITE);
    control.appearance.setResult = { ok: false, error: { code: 'WRITE_FAILED' } };
    expect(await appearance.choose({ kind: 'official', theme: 'sand-graphite' })).toBe(false);
    expect(appearance.theme).toBe(GRAPHITE);
    expect(control.appearance.requests).toEqual([
      ['setThemeChoice', { kind: 'official', theme: 'graphite' }],
      ['setThemeChoice', { kind: 'official', theme: 'sand-graphite' }],
    ]);
    expect(warn.mock.calls).toEqual([
      ['The theme could not be kept on this computer:', 'WRITE_FAILED'],
    ]);
  });

  it('shows the theme chosen in another window', () => {
    const { appearance, control } = appearanceOf();
    control.appearance.listener?.({ kind: 'official', theme: 'graphite' });
    expect(appearance.theme).toBe(GRAPHITE);
  });

  it('gives the application state the theme it shows', async () => {
    const { context, control } = fakeAppContext();
    const app = new AppState(context);
    expect(app.theme).toBe(SAND_GRAPHITE);
    control.appearance.setResult = { ok: true, value: null };
    await app.appearance.choose({ kind: 'official', theme: 'graphite' });
    expect(app.theme).toBe(GRAPHITE);
  });
});
