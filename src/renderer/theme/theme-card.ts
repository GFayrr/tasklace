import type { Theme } from '../../core/theme/theme';
import type { ThemeChoice } from '../../core/theme/theme-choice';

export interface ThemeCardContent {
  readonly key: string;
  readonly choice: ThemeChoice;
  readonly looks: readonly Theme[];
  readonly name: string;
  readonly hint: string;
}
