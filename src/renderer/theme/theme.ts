import { isDarkTheme } from '../../core/theme/contrast';
import { THEME_COLORS, type Theme, type ThemeColor } from '../../core/theme/theme';
import { personColorVariable, personPaletteOf } from './person-colors';

export const PERSON_INITIALS_VARIABLE = '--color-person-initials';
export const SWATCH_EDGE_VARIABLE = '--color-swatch-edge';
export const VEIL_VARIABLE = '--color-veil';

const NO_EDGE = 'transparent';
const DARK_VEIL = '#000000';

/** Returns the name of the style variable holding a color of the theme. */
export function themeVariable(color: ThemeColor): string {
  return `--color-${color.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

/** Gives an element the colors of a theme as style variables for the style sheets, with the palette of people, the edge of swatches and the veil behind windows that suit it, and the light or dark scheme of the fields the system draws. */
export function applyTheme(theme: Theme, element: HTMLElement): void {
  THEME_COLORS.forEach((color) => {
    element.style.setProperty(themeVariable(color), theme[color]);
  });
  const dark = isDarkTheme(theme);
  const people = personPaletteOf(theme);
  people.colors.forEach((color, place) => {
    element.style.setProperty(personColorVariable(place), color);
  });
  element.style.setProperty(PERSON_INITIALS_VARIABLE, people.initials);
  element.style.setProperty(SWATCH_EDGE_VARIABLE, dark ? theme.textSecondary : NO_EDGE);
  element.style.setProperty(VEIL_VARIABLE, dark ? DARK_VEIL : theme.text);
  element.style.colorScheme = dark ? 'dark' : 'light';
}
