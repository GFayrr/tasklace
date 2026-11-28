import { describe, expect, it } from 'vitest';
import type { GuideBody } from './guide-markdown.ts';
import { footerTitle, guidePageHtml, pageOf, shownDate, UNKNOWN_PAGE } from './guide-page.ts';

const BODY: GuideBody = {
  title: 'Working remotely: <a relay>',
  html: '<p>Body of the guide</p>',
  headings: [
    { level: 2, id: 'settings', text: 'Settings & limits' },
    { level: 3, id: 'behind-apache', text: 'Behind Apache' },
  ],
};
const ICON = '<svg viewBox="0 0 1 1"></svg>';

/** Builds the printed guide of the test body with the pages of its parts, when known. */
function pageWith(pages: ReadonlyMap<string, number> | null): string {
  return guidePageHtml({ body: BODY, version: '0.5.0', date: '2026-11-30', icon: ICON, pages });
}

describe('the printed guide', () => {
  it('opens with its cover, then its contents, then its parts, its title escaped', () => {
    const html = pageWith(null);
    const cover = html.indexOf('<section class="cover">');
    const contents = html.indexOf('<nav class="contents">');
    const parts = html.indexOf('<p>Body of the guide</p>');
    expect([
      html.startsWith('<!doctype html>'),
      html.includes('<title>Working remotely: &lt;a relay&gt;</title>'),
      html.includes(ICON),
      html.includes('<span class="title">Working remotely: &lt;a relay&gt;</span>'),
      html.includes('<strong>Tasklace 0.5.0</strong> · 30 November 2026'),
      html.includes(
        'The latest version of this guide: github.com/GFayrr/tasklace/blob/main/docs/working-remotely.md',
      ),
      cover < contents && contents < parts,
    ]).toEqual([true, true, true, true, true, true, true]);
  });

  it('lists every part in its contents with a placeholder before the pages are known, then with their pages', () => {
    /** Lists the lines of the contents of a printed guide. */
    const lines = (html: string): string[] =>
      [
        ...html.matchAll(
          /<a href="#[^"]+"(?: class="sub")?><span>[^<]+<\/span><span class="number">[^<]+<\/span><\/a>/g,
        ),
      ].map(([line]) => line);
    expect([
      lines(pageWith(null)),
      lines(
        pageWith(
          new Map([
            ['settings', 8],
            ['behind-apache', 10],
          ]),
        ),
      ),
    ]).toEqual([
      [
        `<a href="#settings"><span>Settings &amp; limits</span><span class="number">${UNKNOWN_PAGE}</span></a>`,
        `<a href="#behind-apache" class="sub"><span>Behind Apache</span><span class="number">${UNKNOWN_PAGE}</span></a>`,
      ],
      [
        '<a href="#settings"><span>Settings &amp; limits</span><span class="number">8</span></a>',
        '<a href="#behind-apache" class="sub"><span>Behind Apache</span><span class="number">10</span></a>',
      ],
    ]);
  });

  it('names the guide and its version at the foot of every page but the cover, with the page number', () => {
    const html = pageWith(null);
    expect([
      footerTitle('0.5.0'),
      html.includes(
        '@bottom-left { content: "Working remotely: setting up a relay · Tasklace 0.5.0";',
      ),
      html.includes('@bottom-right { content: "Page " counter(page) " of " counter(pages);'),
      html.includes(
        '@page :first { margin: 72pt 56pt 56pt; @bottom-left { content: none; } @bottom-right { content: none; } }',
      ),
    ]).toEqual(['Working remotely: setting up a relay · Tasklace 0.5.0', true, true, true]);
  });
});

describe('the date of the cover', () => {
  it('is written as a day, a month and a year', () => {
    expect([shownDate('2026-11-30'), shownDate('2027-01-01')]).toEqual([
      '30 November 2026',
      '1 January 2027',
    ]);
  });

  it('refuses a date not written YYYY-MM-DD', () => {
    expect(() => shownDate('30/11/2026')).toThrow(
      new RangeError('The date of the guide, “30/11/2026”, is not written YYYY-MM-DD.'),
    );
  });
});

describe('the page of a part', () => {
  it('is the one found when printing, and must be known', () => {
    const pages = new Map([['settings', 8]]);
    expect(pageOf(pages, 'settings')).toBe(8);
    expect(() => pageOf(pages, 'missing')).toThrow(
      new RangeError('The page of the part “missing” of the guide is not known.'),
    );
  });
});
