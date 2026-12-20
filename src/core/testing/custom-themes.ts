import { GRAPHITE } from '../theme/graphite';
import { SAND_GRAPHITE } from '../theme/sand-graphite';
import type { Theme } from '../theme/theme';
import { requireThemeFileName, type CustomTheme } from '../theme/theme-file';

export const PASTEL_COLORS: Theme = {
  ...SAND_GRAPHITE,
  background: '#FFF8F2',
  textSecondary: '#A08C80',
  action: '#F2A07B',
  actionText: '#FFFFFF',
};

/** Describes a custom theme of a file, with the colors of Graphite unless others are given. */
export function customTheme(file: string, name: string, colors: Theme = GRAPHITE): CustomTheme {
  return { fileName: requireThemeFileName(file), name, colors };
}

/** Writes the text of a theme file, some of its fields being replaced. */
export function themeText(name: string, colors: unknown = GRAPHITE, changes: object = {}): string {
  return JSON.stringify({ format: 'tasklace-theme', version: 1, name, colors, ...changes });
}
