import { describe, expect, it } from 'vitest';
import {
  CONTRAST_PAIRS,
  contrastRatio,
  findContrastIssues,
  isDarkTheme,
  isThemeHexColor,
} from './contrast';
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
    expect(
      issues.map(({ foreground, background, ratio, minimum }) => [
        foreground,
        background,
        ratio.toFixed(2),
        minimum,
      ]),
    ).toEqual([
      ['textSecondary', 'background', '2.09', 4.5],
      ['textSecondary', 'surface', '2.26', 4.5],
      ['textSecondary', 'panel', '1.91', 4.5],
      ['textSecondary', 'selection', '1.83', 4.5],
    ]);
  });

  it('measures every pair of colors the interface puts together, 4.5 for what is read and 3 for what is only seen', () => {
    /** Writes the pairs held to one minimum as texts. */
    const pairsOf = (minimum: number) =>
      CONTRAST_PAIRS.filter((pair) => pair.minimum === minimum)
        .map((pair) => `${pair.foreground} on ${pair.background}`)
        .sort();
    expect(pairsOf(4.5)).toEqual([
      'actionText on action',
      'actionText on actionHover',
      'actionText on error',
      'error on selection',
      'error on surface',
      'focus on background',
      'focus on surface',
      'success on surface',
      'text on background',
      'text on nonWorking',
      'text on panel',
      'text on selection',
      'text on surface',
      'textSecondary on background',
      'textSecondary on panel',
      'textSecondary on selection',
      'textSecondary on surface',
      'warning on selection',
      'warning on surface',
    ]);
    expect(pairsOf(3)).toEqual([
      'action on background',
      'bar on nonWorking',
      'bar on surface',
      'error on nonWorking',
    ]);
    expect(pairsOf(4.5).length + pairsOf(3).length).toBe(CONTRAST_PAIRS.length);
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
