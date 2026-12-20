import { describe, expect, it } from 'vitest';
import type { ThemeFileIssue } from '../../core/theme/theme-file';
import english from '../locales/en.json';
import { contrastIssueText, refusedThemeText } from './theme-text';

describe('refusedThemeText', () => {
  it.each<[ThemeFileIssue, string]>([
    [{ code: 'TOO_LARGE' }, 'It is larger than 64 kB; a theme file is far smaller.'],
    [{ code: 'UNSAFE_FILE_NAME' }, 'Give the file a shorter name, without “:” or “\\”.'],
    [
      { code: 'UNKNOWN_KEY', key: 'shadow' },
      'It has an unknown key “shadow”. A theme holds only its name and its 17 colors.',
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
