import { describe, expect, it } from 'vitest';
import { PARTICIPANT_COLOR_COUNT } from '../../core/collaboration/participants';
import { colorDistance } from '../../core/tags/color-vision';
import { TAG_PALETTE } from '../../core/tags/tag-palette';
import {
  contrastRatio,
  INTERFACE_MINIMUM_RATIO,
  isThemeHexColor,
  TEXT_MINIMUM_RATIO,
} from '../../core/theme/contrast';
import { GRAPHITE } from '../../core/theme/graphite';
import { SAND_GRAPHITE } from '../../core/theme/sand-graphite';
import {
  PERSON_COLORS,
  PERSON_COLORS_ON_DARK,
  personColorOf,
  personColorVariable,
  personPaletteOf,
} from './person-colors';

const MIN_PERSON_COLOR_DISTANCE = 9;

describe.each([
  ['Sand & Graphite', SAND_GRAPHITE],
  ['Graphite', GRAPHITE],
])('the colors of people on %s', (_name, theme) => {
  const palette = personPaletteOf(theme);

  it('gives one color to each place of the palette of people, written as six hexadecimal digits', () => {
    expect(palette.colors.length).toBe(PARTICIPANT_COLOR_COUNT);
    expect(palette.colors.every(isThemeHexColor)).toBe(true);
  });

  it('keeps the initials readable on each color, and each color visible on the surfaces of the theme', () => {
    const tooPale = palette.colors.filter(
      (color) =>
        contrastRatio(palette.initials, color) < TEXT_MINIMUM_RATIO ||
        [theme.background, theme.surface, theme.selection].some(
          (surface) => contrastRatio(color, surface) < INTERFACE_MINIMUM_RATIO,
        ),
    );
    expect(tooPale).toEqual([]);
  });

  it('keeps every two colors of people apart, and none equal to a color of the tags', () => {
    const close = palette.colors.flatMap((first, index) =>
      palette.colors
        .slice(index + 1)
        .filter((second) => colorDistance(first, second, 'normal') < MIN_PERSON_COLOR_DISTANCE)
        .map((second) => [first, second]),
    );
    const tags = new Set(TAG_PALETTE.map((color) => color.toUpperCase()));
    expect([close, palette.colors.filter((color) => tags.has(color))]).toEqual([[], []]);
  });
});

describe('personPaletteOf', () => {
  it('gives deep colors with white initials on a light theme, and light ones with dark initials on a dark theme', () => {
    expect(personPaletteOf(SAND_GRAPHITE)).toEqual({ colors: PERSON_COLORS, initials: '#FFFFFF' });
    expect(personPaletteOf(GRAPHITE)).toEqual({
      colors: PERSON_COLORS_ON_DARK,
      initials: '#1B1A18',
    });
  });
});

describe('personColorOf', () => {
  it('gives the style variable of a place, and throws for a place outside the palette', () => {
    expect(personColorVariable(2)).toBe('--color-person-2');
    expect(personColorOf(2)).toBe('var(--color-person-2)');
    expect(() => personColorOf(PARTICIPANT_COLOR_COUNT)).toThrow(
      'No value at position 8 of a table of 8.',
    );
  });
});
