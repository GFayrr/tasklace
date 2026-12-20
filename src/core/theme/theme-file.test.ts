import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { PASTEL_COLORS, themeText } from '../testing/custom-themes';
import { findContrastIssues } from './contrast';
import { GRAPHITE } from './graphite';
import { THEME_COLORS } from './theme';
import { isThemeFileName, readThemeFile, requireThemeFileName } from './theme-file';

const DEEP = 9_000;

/** Gives the colors of Graphite without one of them. */
function without(color: string): object {
  return Object.fromEntries(Object.entries(GRAPHITE).filter(([key]) => key !== color));
}

describe('readThemeFile', () => {
  it('reads a theme with its name, the spaces around it left out', () => {
    expect(readThemeFile(themeText('  Harbour '))).toEqual({
      ok: true,
      value: { name: 'Harbour', colors: GRAPHITE },
    });
  });

  it('accepts a theme whose colors are too close, the contrast being told apart', () => {
    expect(readThemeFile(themeText('Pastel', PASTEL_COLORS)).ok).toBe(true);
    expect(findContrastIssues(PASTEL_COLORS)).toHaveLength(6);
  });

  it.each([
    ['', 'NOT_JSON'],
    ['{broken', 'NOT_JSON'],
    ['null', 'NOT_A_THEME'],
    ['[]', 'NOT_A_THEME'],
    ['"tasklace-theme"', 'NOT_A_THEME'],
    [themeText('A', GRAPHITE, { format: 'tasklace' }), 'NOT_A_THEME'],
    [themeText('A', GRAPHITE, { version: '1' }), 'NOT_A_THEME'],
    [themeText('A', GRAPHITE, { version: 1.5 }), 'NOT_A_THEME'],
    [themeText('A', GRAPHITE, { version: 0 }), 'NOT_A_THEME'],
    [themeText('A', GRAPHITE, { version: 2, shadow: true }), 'NEWER_FORMAT'],
    [themeText(''), 'INVALID_NAME'],
    [themeText('   '), 'INVALID_NAME'],
    [themeText('a\nb'), 'INVALID_NAME'],
    [themeText('a'.repeat(51)), 'INVALID_NAME'],
    [themeText('A', GRAPHITE, { name: 3 }), 'INVALID_NAME'],
    [themeText('A', null), 'MISSING_COLORS'],
    [themeText('A', []), 'MISSING_COLORS'],
  ])('refuses %s as %s', (text, code) => {
    expect(readThemeFile(text)).toEqual({ ok: false, error: { code } });
  });

  it('accepts a name of 50 characters', () => {
    expect(readThemeFile(themeText('é'.repeat(50))).ok).toBe(true);
  });

  it('names the first unknown key, shortened when it is long, inherited names included', () => {
    /** Describes the refusal of a file for an unknown key. */
    const unknown = (key: string) => ({ ok: false, error: { code: 'UNKNOWN_KEY', key } });
    expect(readThemeFile(themeText('A', GRAPHITE, { shadow: 1 }))).toEqual(unknown('shadow'));
    expect(readThemeFile(themeText('A', { ...GRAPHITE, font: 'Arial' }))).toEqual(unknown('font'));
    expect(readThemeFile(themeText('A', GRAPHITE, { ['k'.repeat(32)]: 1 }))).toEqual(
      unknown('k'.repeat(32)),
    );
    expect(readThemeFile(themeText('A', GRAPHITE, { ['k'.repeat(33)]: 1 }))).toEqual(
      unknown(`${'k'.repeat(32)}…`),
    );
    const forged = themeText('A').replace('"colors":{', '"colors":{"__proto__":{},');
    expect(readThemeFile(forged)).toEqual(unknown('__proto__'));
  });

  it.each(THEME_COLORS)('requires the color %s', (color) => {
    expect(readThemeFile(themeText('A', without(color)))).toEqual({
      ok: false,
      error: { code: 'MISSING_COLOR', color },
    });
  });

  it.each([
    ['orange', 'orange'],
    ['#FFF', '#FFF'],
    ['#12345G', '#12345G'],
    ['#12345678', '#12345678'],
    ['#123456;', '#123456;'],
    ['url(https://example.com/a.png?long)', 'url(https://example.com/a.png?lo…'],
    [12, '12'],
    [null, 'null'],
    [['#123456'], '[…]'],
    [{ red: 1 }, '{…}'],
  ])('refuses the color %j', (value, written) => {
    expect(readThemeFile(themeText('A', { ...GRAPHITE, warning: value }))).toEqual({
      ok: false,
      error: { code: 'INVALID_COLOR', color: 'warning', written },
    });
  });

  it.each([
    ['[', ']', '[…]'],
    ['{"a":', '}', '{…}'],
  ])('refuses a color nested as deep as a file can hold with %s', (open, close, written) => {
    const deep = `${open.repeat(DEEP)}1${close.repeat(DEEP)}`;
    const text = themeText('A', { ...GRAPHITE, background: 'deep' }).replace('"deep"', deep);
    expect(readThemeFile(text)).toEqual({
      ok: false,
      error: { code: 'INVALID_COLOR', color: 'background', written },
    });
  });

  it('never throws for a text of any kind', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.json()), (text) => {
        expect(readThemeFile(text).ok).toBe(false);
      }),
    );
    fc.assert(
      fc.property(fc.jsonValue(), fc.jsonValue(), (name, colors) => {
        readThemeFile(themeText('A', colors, { name }));
      }),
    );
  });

  it('throws again an error that does not come from the text', () => {
    const bug = new TypeError('a bug');
    vi.spyOn(JSON, 'parse').mockImplementationOnce(() => {
      throw bug;
    });
    expect(() => readThemeFile('{}')).toThrow(bug);
  });
});

describe('isThemeFileName', () => {
  it.each(['harbour.tasklace-theme', 'Été 2026.Tasklace-Theme', 'a..b.tasklace-theme'])(
    'accepts %s',
    (name) => {
      expect(isThemeFileName(name)).toBe(true);
      expect(requireThemeFileName(name)).toBe(name);
    },
  );

  it.each([
    '../a.tasklace-theme',
    '..\\a.tasklace-theme',
    '/a.tasklace-theme',
    'b/a.tasklace-theme',
    'C:a.tasklace-theme',
    '.tasklace-theme',
    '.a.tasklace-theme',
    'a\u0000.tasklace-theme',
    'a\n.tasklace-theme',
    'a.tasklace-theme\n',
    'a.tasklace',
    `${'a'.repeat(241)}.tasklace-theme`,
    3,
    null,
  ])('refuses %j', (name) => {
    expect(isThemeFileName(name)).toBe(false);
  });

  it('accepts a name as long as the limit, and throws for a name the program should not give', () => {
    expect(isThemeFileName(`${'a'.repeat(240)}.tasklace-theme`)).toBe(true);
    expect(() => requireThemeFileName('../a')).toThrow(
      new TypeError('Not the name of a theme file: ../a'),
    );
  });
});
