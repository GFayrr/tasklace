import { escapeHtml, guideBody, type GuideBody, type PageOf } from './guide-markdown.ts';

export interface GuidePage {
  readonly markdown: string;
  readonly version: string;
  readonly date: string;
  readonly icon: string;
  readonly pages: ReadonlyMap<string, number> | null;
}

export const UNKNOWN_PAGE = '00';
export const CONTENTS_TITLE = 'Contents';
const FOOTER_TITLE = 'Working remotely: setting up a relay';
export const GUIDE_ONLINE = 'github.com/GFayrr/tasklace/blob/main/docs/working-remotely.md';

const COVER_SENTENCE =
  'How a school or a company runs its own relay, so that people can share plans from anywhere: with Docker and Caddy, behind Apache or nginx, or on its own with systemd.';
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CSS_STRING_ESCAPED = /["\\\n\r]/g;
const HEX_RADIX = 16;
export const A4_WIDTH_POINTS = 595.28;
export const SIDE_MARGIN_POINTS = 56;
export const TEXT_WIDTH_POINTS = A4_WIDTH_POINTS - 2 * SIDE_MARGIN_POINTS;
const SHOWN_DATE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** Gives the style of the printed guide, its footer naming a version of Tasklace. */
function styleOf(version: string): string {
  return `
@font-face { font-family: 'Jost Print'; font-weight: 400; src: url('jost-print-400.ttf') format('truetype'); }
@font-face { font-family: 'Jost Print'; font-weight: 500; src: url('jost-print-500.ttf') format('truetype'); }
@font-face { font-family: 'Jost Print'; font-weight: 600; src: url('jost-print-600.ttf') format('truetype'); }
@page {
  size: A4;
  margin: 56pt ${String(SIDE_MARGIN_POINTS)}pt 64pt;
  @bottom-left { content: "${cssString(footerTitle(version))}"; font: 400 8pt 'Jost Print'; color: #5f5b55; vertical-align: top; padding-top: 18pt; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 400 8pt 'Jost Print'; color: #5f5b55; vertical-align: top; padding-top: 18pt; }
}
@page :first { margin: 72pt ${String(SIDE_MARGIN_POINTS)}pt 56pt; @bottom-left { content: none; } @bottom-right { content: none; } }
* { box-sizing: border-box; }
html { font: 400 10pt/1.5 'Jost Print'; color: #1c1b19; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; }
a { color: #3d6fb5; text-decoration: none; }
p, ul, ol, table, pre { margin: 0 0 7pt; }
h2 { font-size: 17pt; font-weight: 500; margin: 14pt 0 7pt; break-after: avoid; }
h3 { font-size: 12pt; font-weight: 600; margin: 12pt 0 5pt; break-after: avoid; }
h2 + h3 { margin-top: 4pt; }
strong { font-weight: 600; }
code, pre { font-family: 'DejaVu Sans Mono'; }
code { font-size: 0.86em; background: #eeece7; border-radius: 2pt; padding: 0 2pt; overflow-wrap: anywhere; }
pre { font-size: 8.5pt; line-height: 1.45; background: #eeece7; border-left: 2pt solid #2b2a28; padding: 6pt 8pt; white-space: pre; break-inside: avoid; }
.wrap-mark { color: #5f5b55; }
.url, .page-ref { color: #5f5b55; font-size: 0.82em; }
ul, ol { padding-left: 18pt; }
li > p:last-child, li > pre:last-child { margin-bottom: 4pt; }
table { border-collapse: collapse; width: 100%; font-size: 8.5pt; break-inside: auto; }
tr { break-inside: avoid; }
th { text-align: left; font-weight: 600; border-bottom: 1pt solid #2b2a28; padding: 3pt 4pt; vertical-align: bottom; }
td { border-bottom: 0.5pt solid #dcd8d0; padding: 3pt 4pt; vertical-align: top; }
.contents { break-after: page; }
.cover { height: 713pt; display: flex; flex-direction: column; justify-content: space-between; break-after: page; }
.cover .top { display: flex; flex-direction: column; gap: 14pt; padding-top: 150pt; }
.cover svg { width: 46pt; height: 46pt; }
.kicker { font-size: 10pt; letter-spacing: 0.08em; text-transform: uppercase; color: #5f5b55; font-weight: 500; }
.title { font-size: 32pt; font-weight: 500; line-height: 1.12; max-width: 13em; }
.sentence { font-size: 12pt; color: #5f5b55; max-width: 34em; }
.meta { font-size: 9pt; color: #5f5b55; border-top: 0.5pt solid #dcd8d0; padding-top: 10pt; display: flex; flex-direction: column; gap: 3pt; }
.meta strong { color: #1c1b19; font-weight: 500; }
.contents h2 { margin-top: 0; }
.contents a { display: flex; align-items: baseline; gap: 6pt; color: #1c1b19; margin-bottom: 5pt; }
.contents a::after { content: ""; order: 1; flex: 1; border-bottom: 0.8pt dotted #dcd8d0; }
.contents .number { order: 2; color: #5f5b55; }
.contents .sub { padding-left: 14pt; color: #5f5b55; }
`;
}

/** Escapes a text for a string of CSS written between double quotes. */
function cssString(text: string): string {
  return text.replace(
    CSS_STRING_ESCAPED,
    (character) => `\\${character.charCodeAt(0).toString(HEX_RADIX)} `,
  );
}

/** Gives the text at the foot of every page but the cover, naming the guide and the version of Tasklace it comes with. */
export function footerTitle(version: string): string {
  return `${FOOTER_TITLE} · Tasklace ${version}`;
}

/** Builds the whole printed guide: its cover, its contents, then its parts, the contents and the links between parts taking their pages from the same map. */
export function guidePageHtml(page: GuidePage): string {
  const body = guideBody(page.markdown, pageReferences(page.pages));
  const style = styleOf(page.version);
  return [
    '<!doctype html>',
    `<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(body.title)}</title><style>${style}</style></head><body>`,
    coverOf(page, body),
    contentsOf(page.pages, body),
    body.html,
    '</body></html>',
  ].join('\n');
}

/** Gives the page each link to a part shows: its page once the pages are known, a placeholder of the same width before. */
export function pageReferences(pages: ReadonlyMap<string, number> | null): PageOf {
  return pages === null ? () => UNKNOWN_PAGE : (id) => String(pageOf(pages, id));
}

/** Gives the cover: the icon, the title, one sentence, the version and date, and where the latest guide is. */
function coverOf(page: GuidePage, body: GuideBody): string {
  return `<section class="cover"><div class="top">${page.icon}<span class="kicker">Tasklace · guide for IT departments</span><span class="title">${escapeHtml(body.title)}</span><span class="sentence">${COVER_SENTENCE}</span></div><div class="meta"><span><strong>Tasklace ${escapeHtml(page.version)}</strong> · ${shownDate(page.date)}</span><span>The latest version of this guide: ${GUIDE_ONLINE}</span></div></section>`;
}

/** Writes a date given as year, month and day the way the cover shows it. */
export function shownDate(date: string): string {
  const [, year, month, day] = ISO_DATE.exec(date) ?? [];
  if (year === undefined || month === undefined || day === undefined) {
    throw new RangeError(`The date of the guide, “${date}”, is not written YYYY-MM-DD.`);
  }
  const moment = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (!moment.toISOString().startsWith(date)) {
    throw new RangeError(`The date of the guide, “${date}”, is not a day of the calendar.`);
  }
  return SHOWN_DATE.format(moment);
}

/** Gives the contents, each part linked with its page, or a placeholder of the same width before the pages are known. */
function contentsOf(pages: ReadonlyMap<string, number> | null, body: GuideBody): string {
  const pageOfPart = pageReferences(pages);
  const lines = body.headings.map(({ level, id, text }) => {
    const number = pageOfPart(id);
    const kind = level === 2 ? '' : ' class="sub"';
    return `<a href="#${id}"${kind}><span>${escapeHtml(text)}</span><span class="number">${number}</span></a>`;
  });
  return `<nav class="contents"><h2>${CONTENTS_TITLE}</h2>${lines.join('')}</nav>`;
}

/** Gives the page of a part of the guide, which must be known. */
export function pageOf(pages: ReadonlyMap<string, number>, id: string): number {
  const page = pages.get(id);
  if (page === undefined) {
    throw new RangeError(`The page of the part “${id}” of the guide is not known.`);
  }
  return page;
}
