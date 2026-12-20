import { describe, expect, it } from 'vitest';
import { customTheme } from '../core/testing/custom-themes';
import { GRAPHITE } from '../core/theme/graphite';
import { isAppearance, isThemeAddition } from './appearance-answers';

const HARBOUR = customTheme('harbour.tasklace-theme', 'Harbour');
const APPEARANCE = {
  choice: { kind: 'custom', file: HARBOUR.fileName },
  customThemes: [HARBOUR],
  refusedThemes: [
    { fileName: 'a', issue: { code: 'NOT_A_THEME' } },
    { fileName: 'b', issue: { code: 'UNKNOWN_KEY', key: 'shadow' } },
    { fileName: 'c', issue: { code: 'MISSING_COLOR', color: 'bar' } },
    { fileName: 'd', issue: { code: 'INVALID_COLOR', color: 'bar', written: 'red' } },
  ],
  unreadThemes: 2,
  lostTheme: { file: 'lost.tasklace-theme', isChoiceKept: true },
  isFolderUnread: false,
  isChoiceUnread: true,
};

describe('isAppearance', () => {
  it('accepts an appearance, with or without a lost theme', () => {
    expect(isAppearance(APPEARANCE)).toBe(true);
    expect(isAppearance({ ...APPEARANCE, lostTheme: null })).toBe(true);
  });

  it.each([
    [{ choice: { kind: 'custom', file: '../a.tasklace-theme' } }],
    [{ customThemes: null }],
    [{ customThemes: [{ ...HARBOUR, fileName: '../a.tasklace-theme' }] }],
    [{ customThemes: [{ ...HARBOUR, name: '' }] }],
    [{ customThemes: [{ ...HARBOUR, colors: { ...GRAPHITE, bar: 'url(x)' } }] }],
    [{ refusedThemes: {} }],
    [{ refusedThemes: [{ fileName: 3, issue: { code: 'NOT_A_THEME' } }] }],
    [{ refusedThemes: [{ fileName: 'a', issue: { code: 'OTHER' } }] }],
    [{ refusedThemes: [{ fileName: 'a', issue: { code: 'UNKNOWN_KEY' } }] }],
    [{ refusedThemes: [{ fileName: 'a', issue: { code: 'MISSING_COLOR', color: 'x' } }] }],
    [{ refusedThemes: [{ fileName: 'a', issue: { code: 'INVALID_COLOR', color: 'bar' } }] }],
    [
      {
        refusedThemes: [
          { fileName: 'a', issue: { code: 'INVALID_COLOR', color: 'x', written: 'red' } },
        ],
      },
    ],
    [{ unreadThemes: -1 }],
    [{ unreadThemes: 1.5 }],
    [{ lostTheme: 'lost.tasklace-theme' }],
    [{ lostTheme: { file: 'lost', isChoiceKept: true } }],
    [{ lostTheme: { file: 'lost.tasklace-theme' } }],
    [{ isFolderUnread: undefined }],
    [{ isChoiceUnread: 1 }],
    [{ refusedThemes: [{ fileName: 'a', issue: { code: 'constructor' } }] }],
    [{ refusedThemes: [{ fileName: 'a', issue: {} }] }],
    [{ lostTheme: undefined }],
  ])('refuses an appearance with %j', (changes) => {
    expect(isAppearance({ ...APPEARANCE, ...changes })).toBe(false);
  });

  it('refuses a value of any other kind', () => {
    expect([null, undefined, 3, 'a', []].map(isAppearance)).toEqual(Array(5).fill(false));
  });
});

describe('isThemeAddition', () => {
  it('accepts a theme added and a file refused, and nothing else', () => {
    const added = { kind: 'added', file: HARBOUR.fileName, appearance: APPEARANCE };
    const refused = { kind: 'refused', refused: APPEARANCE.refusedThemes[0] };
    const unchosen = { kind: 'unchosen', appearance: APPEARANCE };
    expect([added, refused, unchosen].map(isThemeAddition)).toEqual([true, true, true]);
    expect(
      [
        { ...added, file: 'a' },
        { ...added, appearance: null },
        { ...refused, refused: null },
        { ...unchosen, appearance: null },
        { ...added, kind: 'other' },
        null,
      ].map(isThemeAddition),
    ).toEqual(Array(6).fill(false));
  });
});
