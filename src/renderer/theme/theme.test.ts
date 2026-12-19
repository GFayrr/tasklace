import { describe, expect, it } from 'vitest';
import { GRAPHITE } from '../../core/theme/graphite';
import { SAND_GRAPHITE } from '../../core/theme/sand-graphite';
import { THEME_COLORS } from '../../core/theme/theme';
import { PERSON_COLORS, PERSON_COLORS_ON_DARK } from './person-colors';
import {
  applyTheme,
  PERSON_INITIALS_VARIABLE,
  SWATCH_EDGE_VARIABLE,
  themeVariable,
  VEIL_VARIABLE,
} from './theme';

/** Reads the colors of people an element was given. */
function peopleOf(element: HTMLElement): string[] {
  return PERSON_COLORS.map((_color, place) =>
    element.style.getPropertyValue(`--color-person-${String(place)}`),
  );
}

describe('applyTheme', () => {
  it('gives an element every color of a theme as a style variable', () => {
    const element = document.createElement('div');
    applyTheme(SAND_GRAPHITE, element);
    for (const color of THEME_COLORS) {
      expect(element.style.getPropertyValue(themeVariable(color))).toBe(SAND_GRAPHITE[color]);
    }
  });

  it('gives a light theme the deep colors of people, no edge on the swatches, a veil of its text and the light scheme of the system', () => {
    const element = document.createElement('div');
    applyTheme(SAND_GRAPHITE, element);
    expect(peopleOf(element)).toEqual(PERSON_COLORS);
    expect(element.style.getPropertyValue(PERSON_INITIALS_VARIABLE)).toBe('#FFFFFF');
    expect(element.style.getPropertyValue(SWATCH_EDGE_VARIABLE)).toBe('transparent');
    expect(element.style.getPropertyValue(VEIL_VARIABLE)).toBe(SAND_GRAPHITE.text);
    expect(element.style.colorScheme).toBe('light');
  });

  it('gives a dark theme the light colors of people, a light edge on the swatches, a black veil and the dark scheme of the system, and goes back', () => {
    const element = document.createElement('div');
    applyTheme(GRAPHITE, element);
    expect(peopleOf(element)).toEqual(PERSON_COLORS_ON_DARK);
    expect(element.style.getPropertyValue(PERSON_INITIALS_VARIABLE)).toBe('#1B1A18');
    expect(element.style.getPropertyValue(SWATCH_EDGE_VARIABLE)).toBe(GRAPHITE.textSecondary);
    expect(element.style.getPropertyValue(VEIL_VARIABLE)).toBe('#000000');
    expect(element.style.colorScheme).toBe('dark');
    applyTheme(SAND_GRAPHITE, element);
    expect([peopleOf(element), element.style.colorScheme]).toEqual([PERSON_COLORS, 'light']);
  });
});

describe('themeVariable', () => {
  it('names the style variables in kebab case', () => {
    expect(themeVariable('textSecondary')).toBe('--color-text-secondary');
    expect(themeVariable('text')).toBe('--color-text');
  });
});
