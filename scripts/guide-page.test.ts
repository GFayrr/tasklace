import { describe, expect, it } from 'vitest';
import {
  footerTitle,
  guidePageHtml,
  pageOf,
  pageReferences,
  shownDate,
  TEXT_WIDTH_POINTS,
  UNKNOWN_PAGE,
} from './guide-page.ts';

const MARKDOWN = [
  '# Working remotely: <a relay>',
  '',
  'See [Settings](#settings--limits).',
  '',
  '## Settings & limits',
  '',
  '### Behind Apache',
].join('\n');
const ICON = '<svg viewBox="0 0 1 1"></svg>';
const PAGES = new Map([
  ['settings--limits', 8],
  ['behind-apache', 10],
]);

/** Builds the printed guide of the test Markdown with the pages of its parts, when known, and a version. */
function pageWith(pages: ReadonlyMap<string, number> | null, version = '0.5.0'): string {
  return guidePageHtml({ markdown: MARKDOWN, version, date: '2026-11-30', icon: ICON, pages });
}

/** Gives the one piece of a printed guide that a pattern finds, failing when it finds none. */
function pieceOf(html: string, pattern: RegExp): string {
  const piece = pattern.exec(html)?.[0];
  if (piece === undefined) {
    throw new Error(`The printed guide has nothing like ${String(pattern)}.`);
  }
  return piece;
}

describe('the printed guide', () => {
  it('opens with its title, then its cover, its contents and its parts', () => {
    const html = pageWith(null);
    expect([
      pieceOf(html, /^[\s\S]*?<title>.*<\/title>/),
      pieceOf(html, /<section class="cover">[\s\S]*?<\/section>/),
      pieceOf(html, /<\/nav>[\s\S]*$/),
    ]).toEqual([
      '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>Working remotely: &lt;a relay&gt;</title>',
      `<section class="cover"><div class="top">${ICON}<span class="kicker">Tasklace · guide for IT departments</span><span class="title">Working remotely: &lt;a relay&gt;</span><span class="sentence">How a school or a company runs its own relay, so that people can share plans from anywhere: with Docker and Caddy, behind Apache or nginx, or on its own with systemd.</span></div><div class="meta"><span><strong>Tasklace 0.5.0</strong> · 30 November 2026</span><span>The latest version of this guide: github.com/GFayrr/tasklace/blob/main/docs/working-remotely.md</span></div></section>`,
      [
        '</nav>',
        `<p>See <a href="#settings--limits">Settings</a> <span class="page-ref">(page ${UNKNOWN_PAGE})</span>.</p>`,
        '<h2 id="settings--limits">Settings &amp; limits</h2>',
        '<h3 id="behind-apache">Behind Apache</h3>',
        '</body></html>',
      ].join('\n'),
    ]);
  });

  it('gives the contents and the links between parts the same pages, a placeholder before they are known', () => {
    /** Gives the contents of a printed guide and the page its link shows. */
    const pagesShown = (html: string): string[] => [
      pieceOf(html, /<nav class="contents">.*<\/nav>/),
      pieceOf(html, /<span class="page-ref">[^<]*<\/span>/),
    ];
    expect([pagesShown(pageWith(null)), pagesShown(pageWith(PAGES))]).toEqual([
      [
        `<nav class="contents"><h2>Contents</h2><a href="#settings--limits"><span>Settings &amp; limits</span><span class="number">${UNKNOWN_PAGE}</span></a><a href="#behind-apache" class="sub"><span>Behind Apache</span><span class="number">${UNKNOWN_PAGE}</span></a></nav>`,
        `<span class="page-ref">(page ${UNKNOWN_PAGE})</span>`,
      ],
      [
        '<nav class="contents"><h2>Contents</h2><a href="#settings--limits"><span>Settings &amp; limits</span><span class="number">8</span></a><a href="#behind-apache" class="sub"><span>Behind Apache</span><span class="number">10</span></a></nav>',
        '<span class="page-ref">(page 8)</span>',
      ],
    ]);
  });

  it('names the guide and its version at the foot of every page but the cover, with the page number', () => {
    const html = pageWith(null);
    expect([
      footerTitle('0.5.0'),
      pieceOf(html, /@bottom-left \{[^}]*\}/),
      pieceOf(html, /@bottom-right \{[^}]*\}/),
      pieceOf(html, /@page :first \{.*\} \}/),
    ]).toEqual([
      'Working remotely: setting up a relay · Tasklace 0.5.0',
      `@bottom-left { content: "Working remotely: setting up a relay · Tasklace 0.5.0"; font: 400 8pt 'Jost Print'; color: #5f5b55; vertical-align: top; padding-top: 18pt; }`,
      `@bottom-right { content: "Page " counter(page) " of " counter(pages); font: 400 8pt 'Jost Print'; color: #5f5b55; vertical-align: top; padding-top: 18pt; }`,
      '@page :first { margin: 72pt 56pt 56pt; @bottom-left { content: none; } @bottom-right { content: none; } }',
    ]);
  });

  it('escapes the version where the style writes it, so that it can never end the string of the footer', () => {
    expect(pieceOf(pageWith(null, '1"\\\n'), /@bottom-left \{ content: "[^;]*;/)).toBe(
      '@bottom-left { content: "Working remotely: setting up a relay · Tasklace 1\\22 \\5c \\a ";',
    );
  });

  it('lays its text out on the width of an A4 page less its two side margins', () => {
    expect(TEXT_WIDTH_POINTS).toBeCloseTo(483.28, 10);
  });
});

describe('the page each link shows', () => {
  it('is a placeholder of the same width before the pages are known, then the page of the part', () => {
    expect([pageReferences(null)('anything'), pageReferences(PAGES)('behind-apache')]).toEqual([
      UNKNOWN_PAGE,
      '10',
    ]);
  });
});

describe('the date of the cover', () => {
  it('is written as a day, a month and a year', () => {
    expect([shownDate('2026-11-30'), shownDate('2027-01-01'), shownDate('2028-02-29')]).toEqual([
      '30 November 2026',
      '1 January 2027',
      '29 February 2028',
    ]);
  });

  it('refuses a date not written YYYY-MM-DD, or a day the calendar does not have', () => {
    expect(
      ['30/11/2026', '2026-02-30', '2027-02-29', '2026-13-01', '0050-01-01'].map((date) => {
        try {
          return shownDate(date);
        } catch (error) {
          return error;
        }
      }),
    ).toEqual([
      new RangeError('The date of the guide, “30/11/2026”, is not written YYYY-MM-DD.'),
      new RangeError('The date of the guide, “2026-02-30”, is not a day of the calendar.'),
      new RangeError('The date of the guide, “2027-02-29”, is not a day of the calendar.'),
      new RangeError('The date of the guide, “2026-13-01”, is not a day of the calendar.'),
      new RangeError('The date of the guide, “0050-01-01”, is not a day of the calendar.'),
    ]);
  });
});

describe('the page of a part', () => {
  it('is the one found when printing, and must be known', () => {
    expect(pageOf(PAGES, 'settings--limits')).toBe(8);
    expect(() => pageOf(PAGES, 'missing')).toThrow(
      new RangeError('The page of the part “missing” of the guide is not known.'),
    );
  });
});
