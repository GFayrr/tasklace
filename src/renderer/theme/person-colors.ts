import { valueAt } from '../../core/table-value';
import { isDarkTheme } from '../../core/theme/contrast';
import type { Theme } from '../../core/theme/theme';

export interface PersonPalette {
  readonly colors: readonly string[];
  readonly initials: string;
}

export const PERSON_COLORS: readonly string[] = [
  '#1F5FA8',
  '#8A3A8F',
  '#1D7A5A',
  '#A1532A',
  '#B0305A',
  '#5E6414',
  '#4F5868',
  '#6B3FC0',
];

export const PERSON_COLORS_ON_DARK: readonly string[] = [
  '#3084E5',
  '#C359C9',
  '#0E976D',
  '#CD6730',
  '#EB4179',
  '#828A20',
  '#788499',
  '#9665FF',
];

const PALETTE_ON_LIGHT: PersonPalette = { colors: PERSON_COLORS, initials: '#FFFFFF' };
const PALETTE_ON_DARK: PersonPalette = { colors: PERSON_COLORS_ON_DARK, initials: '#1B1A18' };

/** Gives the palette of people that stays visible on a theme: deep colors with white initials on a light ground, light ones with dark initials on a dark ground, in the same order. */
export function personPaletteOf(theme: Theme): PersonPalette {
  return isDarkTheme(theme) ? PALETTE_ON_DARK : PALETTE_ON_LIGHT;
}

/** Returns the name of the style variable holding the color of a place of the palette of people. */
export function personColorVariable(color: number): string {
  return `--color-person-${String(color)}`;
}

/** Gives the style value of the color of a person from the place the host gave them, in the palette of the theme shown, throwing for a place outside the palette. */
export function personColorOf(color: number): string {
  valueAt(PERSON_COLORS, color);
  return `var(${personColorVariable(color)})`;
}
