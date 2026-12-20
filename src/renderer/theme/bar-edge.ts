import { contrastRatio, INTERFACE_MINIMUM_RATIO, isDarkTheme } from '../../core/theme/contrast';
import type { Theme } from '../../core/theme/theme';

const edges = new WeakMap<Theme, Map<string, string>>();

/** Gives the color of the edge of a bar or a milestone: its own color, or a light one on a dark theme when its color is too dark to be seen on the surface, remembered for each theme and color. */
export function barEdgeOf(theme: Theme, color: string): string {
  let known = edges.get(theme);
  if (known === undefined) {
    known = new Map();
    edges.set(theme, known);
  }
  let edge = known.get(color);
  if (edge === undefined) {
    edge =
      isDarkTheme(theme) && contrastRatio(color, theme.surface) < INTERFACE_MINIMUM_RATIO
        ? theme.textSecondary
        : color;
    known.set(color, edge);
  }
  return edge;
}
