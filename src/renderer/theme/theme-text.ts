import type { ContrastIssue } from '../../core/theme/contrast';
import type { RefusedTheme, ThemeFileIssue } from '../../core/theme/theme-file';
import type { Appearance } from '../../preload/bridge-contract';
import { fillMessage, type Messages } from '../i18n/messages';

const RATIO_STEPS = 10;

/** Says why a theme file cannot be used, naming the file and what is wrong with it. */
export function refusedThemeText(messages: Messages, { fileName, issue }: RefusedTheme): string {
  const refused = fillMessage(messages.tasklace.customThemes.cannotBeUsed, { file: fileName });
  return `${refused} ${themeIssueText(messages, issue)}`;
}

/** Says why the theme chosen on this computer is not the one shown, or returns null when it is. */
export function appearanceProblemText(
  messages: Messages,
  { lostTheme, isChoiceUnread }: Pick<Appearance, 'lostTheme' | 'isChoiceUnread'>,
  isRead: boolean,
): string | null {
  const { choiceNotRead, lost, lostForNow } = messages.tasklace.customThemes;
  if (!isRead || isChoiceUnread) {
    return choiceNotRead;
  }
  return lostTheme === null
    ? null
    : fillMessage(lostTheme.isChoiceKept ? lostForNow : lost, { file: lostTheme.file });
}

/** Says which two colors of a theme are too close, with their contrast and the least it should be, rounded down so that it never reads as enough. */
export function contrastIssueText(
  messages: Messages,
  locale: string,
  { foreground, background, ratio, minimum }: ContrastIssue,
): string {
  const { colorNames, tooClose } = messages.tasklace.customThemes;
  const numbers = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const text = fillMessage(tooClose, {
    foreground: colorNames[foreground],
    background: colorNames[background],
    ratio: numbers.format(Math.floor(ratio * RATIO_STEPS) / RATIO_STEPS),
    minimum: numbers.format(minimum),
  });
  return `${text.charAt(0).toLocaleUpperCase(locale)}${text.slice(1)}`;
}

/** Says what is wrong with a theme file. */
function themeIssueText(messages: Messages, issue: ThemeFileIssue): string {
  const reasons = messages.tasklace.customThemes.issues;
  switch (issue.code) {
    case 'UNKNOWN_KEY':
      return fillMessage(reasons.UNKNOWN_KEY, { key: issue.key });
    case 'MISSING_COLOR':
      return fillMessage(reasons.MISSING_COLOR, { color: issue.color });
    case 'INVALID_COLOR':
      return fillMessage(reasons.INVALID_COLOR, { color: issue.color, written: issue.written });
    default:
      return reasons[issue.code];
  }
}
