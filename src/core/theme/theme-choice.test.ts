import { describe, expect, it } from 'vitest';
import { customTheme, PASTEL_COLORS } from '../testing/custom-themes';
import { GRAPHITE } from './graphite';
import { SAND_GRAPHITE } from './sand-graphite';
import {
  DEFAULT_THEME_CHOICE,
  readThemeChoice,
  themeOfChoice,
  type ThemeChoice,
} from './theme-choice';

const SYSTEM: ThemeChoice = { kind: 'system' };
const DARK: ThemeChoice = { kind: 'official', theme: 'graphite' };

describe('readThemeChoice', () => {
  it.each([
    [{ kind: 'system' }],
    [{ kind: 'official', theme: 'sand-graphite' }],
    [{ kind: 'official', theme: 'graphite' }],
    [{ kind: 'custom', file: 'harbour.tasklace-theme' }],
  ])('reads %j', (value) => {
    expect(readThemeChoice(value)).toEqual(value);
  });

  it.each([
    [null],
    ['graphite'],
    [{}],
    [{ kind: 'custom' }],
    [{ kind: 'custom', file: '../harbour.tasklace-theme' }],
    [{ kind: 'custom', file: 'harbour.tasklace-theme', name: 'Harbour' }],
    [{ kind: 'system', theme: 'graphite' }],
    [{ kind: 'official' }],
    [{ kind: 'official', theme: 'night' }],
    [{ kind: 'official', theme: 'graphite', extra: true }],
    [{ kind: 'official', theme: 'constructor' }],
  ])('refuses %j', (value) => {
    expect(readThemeChoice(value)).toBeNull();
  });
});

describe('themeOfChoice', () => {
  it('gives the official theme chosen, whatever the system prefers', () => {
    expect(themeOfChoice(DEFAULT_THEME_CHOICE, true, [])).toBe(SAND_GRAPHITE);
    expect(themeOfChoice(DARK, false, [])).toBe(GRAPHITE);
  });

  it('follows the system for the choice of the system', () => {
    expect([themeOfChoice(SYSTEM, false, []), themeOfChoice(SYSTEM, true, [])]).toEqual([
      SAND_GRAPHITE,
      GRAPHITE,
    ]);
  });

  it('gives the colors of the custom theme chosen, or the default theme when it is not there', () => {
    const pastel = customTheme('pastel.tasklace-theme', 'Pastel', PASTEL_COLORS);
    const choice: ThemeChoice = { kind: 'custom', file: pastel.fileName };
    const other = customTheme('harbour.tasklace-theme', 'Harbour');
    expect(themeOfChoice(choice, true, [other, pastel])).toBe(PASTEL_COLORS);
    expect(themeOfChoice(choice, true, [other])).toBe(SAND_GRAPHITE);
  });
});
