import { describe, expect, it } from 'vitest';
import { contrastRatio, findContrastIssues, isDarkTheme, isThemeHexColor } from './contrast';
import { GRAPHITE } from './graphite';
import { SAND_GRAPHITE } from './sand-graphite';
import { THEME_COLORS, type Theme } from './theme';

describe('official themes', () => {
  it.each([
    ['Sand & Graphite', SAND_GRAPHITE],
    ['Graphite', GRAPHITE],
  ])('keeps every color of %s readable, as WCAG AA asks', (_name, theme) => {
    expect(findContrastIssues(theme)).toEqual([]);
  });

  it.each([
    ['Sand & Graphite', SAND_GRAPHITE],
    ['Graphite', GRAPHITE],
  ])('writes every color of %s as six hexadecimal digits', (_name, theme) => {
    expect(THEME_COLORS.every((color) => isThemeHexColor(theme[color]))).toBe(true);
    expect(Object.keys(theme).sort()).toEqual([...THEME_COLORS].sort());
  });
});

describe('isDarkTheme', () => {
  it('tells the dark theme from the light one', () => {
    expect([isDarkTheme(SAND_GRAPHITE), isDarkTheme(GRAPHITE)]).toEqual([false, true]);
  });

  it.each([
    ['#767676', false],
    ['#757575', true],
  ])('takes a background of %s for dark: %s', (background, dark) => {
    expect(isDarkTheme({ ...SAND_GRAPHITE, background })).toBe(dark);
  });
});

describe('contrastRatio', () => {
  it.each([
    ['#000000', '#FFFFFF', 21],
    ['#FFFFFF', '#FFFFFF', 1],
    ['#777777', '#FFFFFF', 4.48],
  ])('gives %s on %s a ratio of %d', (first, second, expected) => {
    expect(contrastRatio(first, second)).toBeCloseTo(expected, 2);
    expect(contrastRatio(second, first)).toBeCloseTo(expected, 2);
  });
});

describe('findContrastIssues', () => {
  it('names each pair that is too pale, with its ratio', () => {
    const pale: Theme = { ...SAND_GRAPHITE, textSecondary: '#B0ACA5' };
    const issues = findContrastIssues(pale);
    expect(issues.map((issue) => issue.background)).toEqual(['background', 'surface', 'panel']);
    expect(issues.every((issue) => issue.foreground === 'textSecondary')).toBe(true);
    expect(issues.every((issue) => issue.ratio < issue.minimum)).toBe(true);
  });
});

describe('isThemeHexColor', () => {
  it.each(['#abcdef', '#ABCDEF'])('accepts %s', (value) => {
    expect(isThemeHexColor(value)).toBe(true);
  });

  it.each(['abcdef', '#abc', '#abcdeg', '#abcdef00', 'red'])('refuses %s', (value) => {
    expect(isThemeHexColor(value)).toBe(false);
  });
});
