import { describe, expect, it } from 'vitest';
import { GRAPHITE } from '../../core/theme/graphite';
import { SAND_GRAPHITE } from '../../core/theme/sand-graphite';
import { barEdgeOf } from './bar-edge';

describe('barEdgeOf', () => {
  it('keeps the color of every bar on a light theme, however pale', () => {
    expect(
      ['#eda100', '#4a3aa7', '#a00070'].map((color) => barEdgeOf(SAND_GRAPHITE, color)),
    ).toEqual(['#eda100', '#4a3aa7', '#a00070']);
  });

  it('gives a light edge on a dark theme to the colors too dark to be seen, and only to them', () => {
    expect(
      ['#4a3aa7', '#a00070', '#884800', '#2a78d6', '#eda100'].map((color) =>
        barEdgeOf(GRAPHITE, color),
      ),
    ).toEqual([
      GRAPHITE.textSecondary,
      GRAPHITE.textSecondary,
      GRAPHITE.textSecondary,
      '#2a78d6',
      '#eda100',
    ]);
  });

  it('gives the same answer again for a theme and a color it already saw', () => {
    expect(barEdgeOf(GRAPHITE, '#4a3aa7')).toBe(barEdgeOf(GRAPHITE, '#4a3aa7'));
    expect(barEdgeOf({ ...GRAPHITE }, '#2a78d6')).toBe('#2a78d6');
  });
});
