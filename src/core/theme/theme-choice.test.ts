import { describe, expect, it } from 'vitest';
import { GRAPHITE } from './graphite';
import { SAND_GRAPHITE } from './sand-graphite';
import {
  DEFAULT_THEME_CHOICE,
  isSameThemeChoice,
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
  ])('reads %j', (value) => {
    expect(readThemeChoice(value)).toEqual(value);
  });

  it.each([
    [null],
    ['graphite'],
    [{}],
    [{ kind: 'custom' }],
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
    expect(themeOfChoice(DEFAULT_THEME_CHOICE, true)).toBe(SAND_GRAPHITE);
    expect(themeOfChoice(DARK, false)).toBe(GRAPHITE);
  });

  it('follows the system for the choice of the system', () => {
    expect([themeOfChoice(SYSTEM, false), themeOfChoice(SYSTEM, true)]).toEqual([
      SAND_GRAPHITE,
      GRAPHITE,
    ]);
  });
});

describe('isSameThemeChoice', () => {
  it('compares two choices', () => {
    expect(isSameThemeChoice(SYSTEM, { kind: 'system' })).toBe(true);
    expect(isSameThemeChoice(DARK, { kind: 'official', theme: 'graphite' })).toBe(true);
    expect(isSameThemeChoice(DARK, DEFAULT_THEME_CHOICE)).toBe(false);
    expect(isSameThemeChoice(DARK, SYSTEM)).toBe(false);
    expect(isSameThemeChoice(SYSTEM, DARK)).toBe(false);
  });
});
