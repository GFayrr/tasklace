export const THEME_COLORS = [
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
] as const;

export type ThemeColor = (typeof THEME_COLORS)[number];

export type Theme = Readonly<Record<ThemeColor, string>>;
