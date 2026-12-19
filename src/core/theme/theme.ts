export interface Theme {
  readonly background: string;
  readonly surface: string;
  readonly panel: string;
  readonly border: string;
  readonly text: string;
  readonly textSecondary: string;
  readonly action: string;
  readonly actionHover: string;
  readonly actionText: string;
  readonly selection: string;
  readonly focus: string;
  readonly success: string;
  readonly warning: string;
  readonly error: string;
  readonly bar: string;
  readonly nonWorking: string;
  readonly gridLine: string;
}

export type ThemeColor = keyof Theme;

export const THEME_COLORS: readonly ThemeColor[] = [
  'background',
  'surface',
  'panel',
  'border',
  'text',
  'textSecondary',
  'action',
  'actionHover',
  'actionText',
  'selection',
  'focus',
  'success',
  'warning',
  'error',
  'bar',
  'nonWorking',
  'gridLine',
];
