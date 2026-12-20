import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONTRAST_PAIRS } from '../../src/core/theme/contrast';
import { GRAPHITE } from '../../src/core/theme/graphite';
import { THEME_COLORS } from '../../src/core/theme/theme';
import { readThemeFile } from '../../src/core/theme/theme-file';

const GUIDE = readFileSync('docs/themes.md', 'utf8');
const EXAMPLE = /```json\n([\s\S]*?)```/;
const COLOR_ROW = /^\| `(\w+)`/gm;

describe('the guide to themes', () => {
  it('gives an example Tasklace reads as Graphite', () => {
    expect(readThemeFile(EXAMPLE.exec(GUIDE)?.[1] ?? '')).toEqual({
      ok: true,
      name: 'My theme',
      colors: GRAPHITE,
    });
  });

  it('explains every color, and counts the colors and the pairs checked as they are', () => {
    expect([...GUIDE.matchAll(COLOR_ROW)].map(([, color]) => color)).toEqual([...THEME_COLORS]);
    expect(GUIDE).toContain(`The ${String(THEME_COLORS.length)} colors are all required`);
    expect(GUIDE).toContain(`the contrast of ${String(CONTRAST_PAIRS.length)} pairs of colors`);
  });
});
