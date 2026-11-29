import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { guideBody } from '../../scripts/guide-markdown.ts';
import { pageReferences } from '../../scripts/guide-page.ts';
import {
  firstMissingLine,
  firstMissingWord,
  guideCodeLines,
  guideWords,
} from '../../scripts/guide-pdf-check.ts';

const GUIDE = readFileSync('docs/working-remotely.md', 'utf8');
const TAG = /<[^>]+>/g;
const ENTITIES: Readonly<Record<string, string>> = {
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&amp;': '&',
};
const ENTITY = /&(?:lt|gt|quot|amp);/g;

/** Gives the text the HTML of the printed guide shows, its tags removed again until none is left. */
function textOf(html: string): string {
  let previous = '';
  let stripped = html;
  while (stripped !== previous) {
    previous = stripped;
    stripped = stripped.replace(TAG, '');
  }
  return stripped.replace(ENTITY, (entity) => ENTITIES[entity] ?? entity);
}

describe('the relay guide', () => {
  it('converts for printing, with its title and the parts its contents list', () => {
    const body = guideBody(GUIDE, pageReferences(null));
    expect([
      body.title,
      body.headings.map(({ level, text }) => `${'#'.repeat(level)} ${text}`),
    ]).toEqual([
      'Working remotely: setting up a relay',
      [
        '## What the relay sees, and what it does not',
        '## What you need',
        '## Set up with Docker Compose',
        '## Set up without Docker',
        '### Behind Apache',
        '### Behind nginx',
        '### Alone, without a web server',
        '### Check the relay',
        '### Renew the certificate',
        '## Settings',
        '## Look after the relay',
        '## Remove the relay',
        '## Try it on a single computer',
        '## Troubleshooting',
      ],
    ]);
  });

  it('keeps every word and every line of code of the guide after its title in its printed HTML, in order', () => {
    const shown = textOf(guideBody(GUIDE, pageReferences(null)).html);
    expect([
      firstMissingWord(guideWords(GUIDE.slice(GUIDE.indexOf('\n'))), [shown], ''),
      firstMissingLine(guideCodeLines(GUIDE), shown),
    ]).toEqual([null, null]);
  });
});
