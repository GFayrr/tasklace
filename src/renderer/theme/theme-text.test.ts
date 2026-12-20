import { describe, expect, it } from 'vitest';
import type { ThemeFileIssue } from '../../core/theme/theme-file';
import english from '../locales/en.json';
import { requireThemeFileName } from '../../core/theme/theme-file';
import { MAX_CUSTOM_THEMES, MAX_THEME_FILE_BYTES, MAX_THEME_NAME_LENGTH } from '../../core/limits';
import { THEME_COLORS } from '../../core/theme/theme';
import { appearanceProblemText, contrastIssueText, refusedThemeText } from './theme-text';

describe('refusedThemeText', () => {
  it.each<[ThemeFileIssue, string]>([
    [{ code: 'TOO_LARGE' }, 'It is larger than 64 KiB; a theme file is far smaller.'],
    [{ code: 'UNSAFE_FILE_NAME' }, 'Give the file a name without “:”, “\\” or hidden characters.'],
    [
      { code: 'UNKNOWN_KEY', key: 'shadow' },
      'It has an unknown key “shadow”. Remove it: a theme holds only its “format”, “version”, “name” and 17 “colors”.',
    ],
    [{ code: 'MISSING_COLOR', color: 'gridLine' }, 'The color “gridLine” is missing.'],
    [
      { code: 'INVALID_COLOR', color: 'warning', written: '{color}' },
      'The color “warning” is written “{color}”; write it as # and six hexadecimal digits, for example #855A15.',
    ],
  ])('explains %j', (issue, reason) => {
    expect(refusedThemeText(english, { fileName: 'a.tasklace-theme', issue })).toBe(
      `“a.tasklace-theme” cannot be used. ${reason}`,
    );
  });
});

describe('contrastIssueText', () => {
  it('rounds the contrast down, so that it never reads as enough, in the numbers of this computer', () => {
    const issue = { foreground: 'actionText', background: 'action', ratio: 4.49, minimum: 4.5 };
    expect(contrastIssueText(english, 'en', { ...issue } as never)).toBe(
      'Button text on buttons: 4.4:1, at least 4.5:1',
    );
    expect(contrastIssueText(english, 'fr', { ...issue } as never)).toBe(
      'Button text on buttons: 4,4:1, at least 4,5:1',
    );
  });
});

describe('appearanceProblemText', () => {
  const file = requireThemeFileName('harbour.tasklace-theme');

  it('says nothing while the theme chosen shows', () => {
    const appearance = { lostTheme: null, isChoiceUnread: false };
    expect(appearanceProblemText(english, appearance, true)).toBeNull();
  });

  it.each([
    [
      false,
      'The file “harbour.tasklace-theme” of your theme is gone, so Tasklace shows Sand & Graphite again.',
    ],
    [
      true,
      'The theme in “harbour.tasklace-theme” cannot be used for now, so Tasklace shows Sand & Graphite. Your choice is kept.',
    ],
  ])('says whether the choice of a lost theme is kept: %s', (isChoiceKept, text) => {
    const appearance = { lostTheme: { file, isChoiceKept }, isChoiceUnread: false };
    expect(appearanceProblemText(english, appearance, true)).toBe(text);
  });

  it('says that the choice could not be read, by the main process or at all', () => {
    const text = 'The theme chosen on this computer could not be read for now.';
    const unread = { lostTheme: null, isChoiceUnread: true };
    expect(appearanceProblemText(english, unread, true)).toBe(text);
    expect(appearanceProblemText(english, { ...unread, isChoiceUnread: false }, false)).toBe(text);
  });
});

describe('the numbers the texts of themes give', () => {
  it('are the limits Tasklace applies', () => {
    const { issues, unread } = english.tasklace.customThemes;
    expect(issues.TOO_LARGE).toContain(`${String(MAX_THEME_FILE_BYTES / 1_024)} KiB`);
    expect(issues.TOO_MANY_THEMES).toContain(String(MAX_CUSTOM_THEMES));
    expect(
      [unread.one, unread.other].every((text) => text.includes(String(MAX_CUSTOM_THEMES))),
    ).toBe(true);
    expect(issues.UNKNOWN_KEY).toContain(`${String(THEME_COLORS.length)} “colors”`);
    expect(issues.INVALID_NAME).toContain(String(MAX_THEME_NAME_LENGTH));
  });
});
