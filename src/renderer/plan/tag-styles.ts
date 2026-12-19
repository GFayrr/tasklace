import type { Project, TagId } from '../../core/model/project';
import { computeTagAppearances, type TagPattern } from '../../core/tags/tag-appearance';
import type { Theme } from '../../core/theme/theme';

export interface TagStyle {
  readonly color: string;
  readonly pattern: TagPattern | null;
  readonly isDistinguishable: boolean;
}

const PALE_MIX = 0.55;
const WHITE = '#FFFFFF';
const HEX_RADIX = 16;
const CHANNEL_DIGITS = 2;
const CHANNEL_OFFSETS = [1, 3, 5] as const;

/** Gives every tag of a project the color and pattern of its bars, and whether it can be told apart from the other tags. */
export function tagStylesOf(project: Project | null): ReadonlyMap<TagId, TagStyle> {
  const styles = new Map<TagId, TagStyle>();
  const appearances =
    project === null
      ? null
      : computeTagAppearances(project.tags, project.options.alwaysShowPatterns);
  if (appearances?.ok !== true) {
    return styles;
  }
  for (const appearance of appearances.value) {
    styles.set(appearance.tagId, {
      color: appearance.color,
      pattern: appearance.pattern,
      isDistinguishable: appearance.isDistinguishable,
    });
  }
  return styles;
}

const paleColors = new WeakMap<Theme, Map<string, string>>();

/** Mixes a color written as six hexadecimal digits with a ground, white by default, giving the ground its share. */
export function paleColor(color: string, groundShare = PALE_MIX, ground = WHITE): string {
  const channels = CHANNEL_OFFSETS.map((offset) => {
    const value = channelOf(color, offset);
    const mixed = Math.round(value + (channelOf(ground, offset) - value) * groundShare);
    return mixed.toString(HEX_RADIX).padStart(CHANNEL_DIGITS, '0');
  });
  return `#${channels.join('')}`;
}

/** Gives the pale version of a color on the surface of a theme, so that it stays faint on a dark theme as on a light one, remembered for each theme, share and color. */
export function paleOn(theme: Theme, color: string, groundShare = PALE_MIX): string {
  let known = paleColors.get(theme);
  if (known === undefined) {
    known = new Map();
    paleColors.set(theme, known);
  }
  const key = `${String(groundShare)} ${color}`;
  let pale = known.get(key);
  if (pale === undefined) {
    pale = paleColor(color, groundShare, theme.surface);
    known.set(key, pale);
  }
  return pale;
}

/** Reads one channel of a color written as six hexadecimal digits. */
function channelOf(color: string, offset: number): number {
  return Number.parseInt(color.slice(offset, offset + CHANNEL_DIGITS), HEX_RADIX);
}
