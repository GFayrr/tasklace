import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MAX_CUSTOM_THEMES,
  MAX_THEME_FILE_BYTES,
  MAX_THEME_NAME_LENGTH,
} from '../../src/core/limits';
import { CONTRAST_PAIRS } from '../../src/core/theme/contrast';
import { GRAPHITE } from '../../src/core/theme/graphite';
import { THEME_COLORS } from '../../src/core/theme/theme';
import { readThemeFile } from '../../src/core/theme/theme-file';
import english from '../../src/renderer/locales/en.json' with { type: 'json' };

const GUIDE = readFileSync('docs/themes.md', 'utf8');
const EXAMPLE = /```json\n([\s\S]*?)```/;
const COLOR_ROW = /^\| `(\w+)` +\| (.+?) +\|/gm;

describe('the guide to themes', () => {
  it('gives an example Tasklace reads as Graphite', () => {
    expect(readThemeFile(EXAMPLE.exec(GUIDE)?.[1] ?? '')).toEqual({
      ok: true,
      value: { name: 'My theme', colors: GRAPHITE },
    });
  });

  it('explains every color, and counts the colors and the pairs checked as they are', () => {
    const { colorNames } = english.tasklace.customThemes;
    expect([...GUIDE.matchAll(COLOR_ROW)].map(([, color, name]) => [color, name])).toEqual(
      THEME_COLORS.map((color) => [color, colorNames[color]]),
    );
    expect(GUIDE).toContain(`The name has 1 to ${String(MAX_THEME_NAME_LENGTH)} characters`);
    expect(GUIDE).toContain(`larger than ${String(MAX_THEME_FILE_BYTES / 1_024)} KiB`);
    expect(GUIDE).toContain(`at most ${String(MAX_CUSTOM_THEMES)} themes`);
    expect(GUIDE).toContain(`The ${String(THEME_COLORS.length)} colors are all required`);
    expect(GUIDE).toContain(`the contrast of ${String(CONTRAST_PAIRS.length)} pairs of colors`);
  });
});
