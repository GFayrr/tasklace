import { readContentTexts } from '../tests/e2e/pdf-texts.ts';
import { guideBody, WRAP_MARK, type GuideHeading } from './guide-markdown.ts';
import { CONTENTS_TITLE, footerTitle, pageOf, pageReferences, shownDate } from './guide-page.ts';

export interface OutlineEntry {
  readonly title: string;
  readonly page: number;
}

export interface PrintedGuide {
  readonly pageCount: number;
  readonly outline: readonly OutlineEntry[];
  readonly pageTexts: readonly string[];
}

export interface ExpectedGuide {
  readonly markdown: string;
  readonly version: string;
  readonly date: string;
}

export type PrintWith = (pages: ReadonlyMap<string, number> | null) => Promise<Buffer>;

export const GUIDE_FONTS = ['Jost-Book', 'Jost-Medium', 'Jost-Semi', 'DejaVuSansMono'] as const;

const OBJECT = /(\d+) 0 obj([\s\S]*?)endobj/g;
const CATALOG_PAGES = /\/Type\s*\/Catalog[\s\S]*?\/Pages (\d+) 0 R/;
const KIDS = /\/Kids\s*\[([^\]]*)\]/;
const CONTENTS = /\/Contents\s*(\[[^\]]*\]|\d+ 0 R)/;
const REFERENCE = /(\d+) 0 R/g;
const OUTLINES = /\/Outlines (\d+) 0 R/;
const FIRST = /\/First (\d+) 0 R/;
const NEXT = /\/Next (\d+) 0 R/;
const DESTINATION_PAGE = /\/Dest\s*\[(\d+) 0 R/;
const LITERAL_TITLE = /\/Title\s*\(((?:\\.|[^\\)])*)\)/;
const HEX_TITLE = /\/Title\s*<FEFF([0-9A-Fa-f]*)>/;
const BASE_FONT = /\/BaseFont\s*\/(?:[A-Z]{6}\+)?([^\s/<>[\]]+)/g;
const IMAGE = /\/Subtype\s*\/Image/;
const TYPE_3_FONT = /\/Subtype\s*\/Type3/;
const LITERAL_ESCAPE = /\\([nrtbf()\\]|[0-7]{1,3})/g;
const ESCAPED: Readonly<Record<string, string>> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
const OCTAL_RADIX = 8;
const HEX_RADIX = 16;
const UNIT_DIGITS = 4;
const FENCE_LINE = /^\s*```/;
const TABLE_ROW_LINE = /^\|.*\|$/;
const TABLE_SEPARATOR_LINE = /^\|(?:\s*:?-+:?\s*\|)+$/;
const LINE_MARK = /^\s*(?:#{1,3}|\d+\.|-) /;
const LINK_SYNTAX = /\[([^\]]*)\]\([^)]*\)/g;
const STRONG_MARK = /\*\*/g;
const CODE_SPAN_MARK = '`';
const TABLE_CELL_MARK = '|';
const WHITESPACE = /\s+/g;
const PAGE_FOOTER = /Page\d+of\d+/g;
const WRAP = `\\s*${WRAP_MARK}\\s*`;
const SPACE_OR_WRAP = `(?:${WRAP}|\\s+)`;
const OPTIONAL_WRAP = `(?:${WRAP})?`;
const REGEXP_SYNTAX = /[.*+?^${}()|[\]\\]/g;
const COVER_PAGE = 1;

/** Reads the pages, their texts and the outline of a PDF printed by Chromium with a document outline, giving each entry the number of its page from 1. */
export function readPrintedGuide(pdf: Buffer): PrintedGuide {
  const objects = objectsOf(pdf.toString('latin1'));
  const pages = pageObjects(objects);
  const pageNumber = new Map(pages.map((object, index) => [object, index + 1]));
  const outline = outlineObjects(objects).map((object) => {
    const body = bodyOf(objects, object);
    const page = pageNumber.get(Number(DESTINATION_PAGE.exec(body)?.[1]));
    if (page === undefined) {
      throw new Error(`The outline entry ${String(object)} of the guide leads to no page.`);
    }
    return { title: titleOf(body), page };
  });
  const pageTexts = pages.map((object) =>
    readContentTexts(pdf, contentsOf(objects, object)).flat().join(''),
  );
  return { pageCount: pages.length, outline, pageTexts };
}

/** Lists the objects of a PDF by number. */
function objectsOf(text: string): ReadonlyMap<number, string> {
  return new Map(
    [...text.matchAll(OBJECT)].map(([, number = '', body = '']) => [Number(number), body]),
  );
}

/** Gives the body of an object of a PDF, which must exist. */
function bodyOf(objects: ReadonlyMap<number, string>, object: number): string {
  const body = objects.get(object);
  if (body === undefined) {
    throw new Error(`The PDF of the guide has no object ${String(object)}.`);
  }
  return body;
}

/** Lists the content streams a page draws, one or several. */
function contentsOf(objects: ReadonlyMap<number, string>, page: number): number[] {
  const contents = CONTENTS.exec(bodyOf(objects, page))?.[1] ?? '';
  return [...contents.matchAll(REFERENCE)].map(([, object = '']) => Number(object));
}

/** Notes an object met while going through a tree of the PDF, refusing one met twice, which would make the tree a loop. */
function visit(seen: Set<number>, object: number, tree: string): void {
  if (seen.has(object)) {
    throw new Error(`The ${tree} of the PDF of the guide meets object ${String(object)} twice.`);
  }
  seen.add(object);
}

/** Lists the page objects of a PDF in reading order, going down its tree of pages. */
function pageObjects(objects: ReadonlyMap<number, string>): number[] {
  const root = [...objects.values()]
    .map((body) => CATALOG_PAGES.exec(body)?.[1])
    .find((found) => found !== undefined);
  if (root === undefined) {
    throw new Error('The PDF of the guide has no tree of pages.');
  }
  const pages: number[] = [];
  const seen = new Set<number>();
  const waiting = [Number(root)];
  for (let object = waiting.shift(); object !== undefined; object = waiting.shift()) {
    visit(seen, object, 'tree of pages');
    const kids = KIDS.exec(bodyOf(objects, object))?.[1];
    if (kids === undefined) {
      pages.push(object);
      continue;
    }
    waiting.unshift(...[...kids.matchAll(REFERENCE)].map(([, kid = '']) => Number(kid)));
  }
  return pages;
}

/** Lists the entries of the outline of a PDF in reading order, each before the entries under it. */
function outlineObjects(objects: ReadonlyMap<number, string>): number[] {
  const root = [...objects.values()]
    .map((body) => OUTLINES.exec(body)?.[1])
    .find((found) => found !== undefined);
  if (root === undefined) {
    throw new Error('The PDF of the guide has no outline.');
  }
  const entries: number[] = [];
  const seen = new Set<number>();
  const waiting = [FIRST.exec(bodyOf(objects, Number(root)))?.[1]];
  while (waiting.length > 0) {
    const entry = waiting.shift();
    if (entry === undefined) {
      continue;
    }
    visit(seen, Number(entry), 'outline');
    const body = bodyOf(objects, Number(entry));
    entries.push(Number(entry));
    waiting.unshift(FIRST.exec(body)?.[1], NEXT.exec(body)?.[1]);
  }
  return entries;
}

/** Reads the title of an outline entry, written as a literal string or as UTF-16 in hexadecimal. */
export function titleOf(body: string): string {
  const hex = HEX_TITLE.exec(body)?.[1];
  if (hex !== undefined) {
    const units = hex.match(new RegExp(`.{${String(UNIT_DIGITS)}}`, 'g')) ?? [];
    return String.fromCharCode(...units.map((unit) => Number.parseInt(unit, HEX_RADIX)));
  }
  const literal = LITERAL_TITLE.exec(body)?.[1];
  if (literal === undefined) {
    throw new Error('An outline entry of the guide has no title.');
  }
  return literal.replace(LITERAL_ESCAPE, (_, escaped: string) =>
    /^[0-7]/.test(escaped)
      ? String.fromCharCode(Number.parseInt(escaped, OCTAL_RADIX))
      : (ESCAPED[escaped] ?? escaped),
  );
}

/** Gives the page of each part of the guide from the outline, which must hold the contents and then every heading, in order. */
export function pagesOfHeadings(
  headings: readonly GuideHeading[],
  printed: PrintedGuide,
): ReadonlyMap<string, number> {
  const expected = [CONTENTS_TITLE, ...headings.map(({ text }) => text)];
  const found = printed.outline.map(({ title }) => title);
  if (JSON.stringify(expected) !== JSON.stringify(found)) {
    throw new Error(
      `The outline of the printed guide does not follow its headings: ${JSON.stringify(found)}.`,
    );
  }
  return new Map(headings.map(({ id }, index) => [id, entryAt(printed.outline, index + 1).page]));
}

/** Gives an entry of the outline, which must exist. */
function entryAt(outline: readonly OutlineEntry[], index: number): OutlineEntry {
  const entry = outline[index];
  if (entry === undefined) {
    throw new RangeError(`The outline of the printed guide has no entry ${String(index + 1)}.`);
  }
  return entry;
}

/** Prints the guide a first time to find the page of each part, then again with those pages, refusing a second print that moved a part to another page. */
export async function printWithPages(
  printWith: PrintWith,
  headings: readonly GuideHeading[],
): Promise<Buffer> {
  const pages = pagesOfHeadings(headings, readPrintedGuide(await printWith(null)));
  const pdf = await printWith(pages);
  const final = pagesOfHeadings(headings, readPrintedGuide(pdf));
  if ([...final].some(([id, page]) => pages.get(id) !== page)) {
    throw new Error(
      'Writing the page numbers of the guide moved some of its parts to another page.',
    );
  }
  return pdf;
}

/** Lists what is wrong with the printed guide: its fonts, an image, its cover, its footers, its contents, and a word or a line of code of the guide missing from its pages. */
export function guidePdfProblems(pdf: Buffer, expected: ExpectedGuide): string[] {
  const text = pdf.toString('latin1');
  const fonts = new Set([...text.matchAll(BASE_FONT)].map(([, name = '']) => name));
  const strange = [...fonts].filter((font) => !GUIDE_FONTS.some((known) => known === font));
  const missingFonts = GUIDE_FONTS.filter((font) => !fonts.has(font));
  const printed = readPrintedGuide(pdf);
  const headings = guideBody(expected.markdown, pageReferences(null)).headings;
  const pages = pagesOfHeadings(headings, printed);
  const shown = printed.pageTexts.join('');
  const missingWord = firstMissingWord(
    guideWords(expected.markdown),
    printed.pageTexts,
    footerTitle(expected.version),
  );
  const missingLine = firstMissingLine(guideCodeLines(expected.markdown), shown);
  return [
    ...strange.map((font) => `The guide uses the font ${font}, which is not one of its own.`),
    ...missingFonts.map((font) => `The guide does not use its font ${font}.`),
    ...(TYPE_3_FONT.test(text)
      ? ['The guide holds a Type 3 font, so some of its text was printed as drawings.']
      : []),
    ...(IMAGE.test(text)
      ? ['The guide holds an image, so some of it was printed as a picture.']
      : []),
    ...coverProblems(printed, expected),
    ...footerProblems(printed, expected.version),
    ...contentsProblems(printed, headings, pages),
    ...(missingWord === null
      ? []
      : [`The printed guide lacks “${missingWord}” or has it out of order.`]),
    ...(missingLine === null
      ? []
      : [`The printed guide lacks the line of code “${missingLine}” or has it out of order.`]),
  ];
}

/** Removes every space from a text, since the texts of a PDF keep the spaces within a line but none between its lines. */
function packed(text: string): string {
  return text.replace(WHITESPACE, '');
}

/** Lists what is wrong with the cover: the version and the date it must show, and a footer it must not have. */
function coverProblems(printed: PrintedGuide, expected: ExpectedGuide): string[] {
  const cover = packed(printed.pageTexts[COVER_PAGE - 1] ?? '');
  const wanted = [`Tasklace ${expected.version}`, shownDate(expected.date)];
  return [
    ...wanted
      .filter((text) => !cover.includes(packed(text)))
      .map((text) => `The cover of the printed guide does not show “${text}”.`),
    ...(cover.match(PAGE_FOOTER) !== null || cover.includes(packed(footerTitle(expected.version)))
      ? ['The cover of the printed guide has a footer.']
      : []),
  ];
}

/** Lists the pages after the cover whose foot does not name the guide once and give its own number of the whole once. */
function footerProblems(printed: PrintedGuide, version: string): string[] {
  const title = footerTitle(version);
  return printed.pageTexts.slice(COVER_PAGE).flatMap((text, index) => {
    const page = index + COVER_PAGE + 1;
    const number = `Page ${String(page)} of ${String(printed.pageCount)}`;
    const shown = packed(text);
    const numbers = shown.match(PAGE_FOOTER) ?? [];
    const titles = shown.split(packed(title)).length - 1;
    return numbers.join('\n') === packed(number) && titles === 1
      ? []
      : [`Page ${String(page)} of the printed guide does not end with “${title}” and “${number}”.`];
  });
}

/** Lists the parts the contents page does not show followed by their page, in order. */
function contentsProblems(
  printed: PrintedGuide,
  headings: readonly GuideHeading[],
  pages: ReadonlyMap<string, number>,
): string[] {
  const contentsPage = entryAt(printed.outline, 0).page;
  const lines = headings.map(({ id, text }) => `${text} ${String(pageOf(pages, id))}`);
  const missing = firstMissingAt(
    lines.map(packed),
    packed(printed.pageTexts[contentsPage - 1] ?? ''),
  );
  return lines
    .slice(missing, missing + 1)
    .map(
      (line) =>
        `The contents of the printed guide lack the line “${line}” or have it out of order.`,
    );
}

/** Lists the words of the guide as its pages should show them: the marks of Markdown taken from the start of its lines, from around its code and strong text and from its tables, the targets of links left out, and its code kept whole. */
export function guideWords(markdown: string): string[] {
  const words: string[] = [];
  let inCode = false;
  for (const line of markdown.split('\n')) {
    if (FENCE_LINE.test(line)) {
      inCode = !inCode;
      continue;
    }
    words.push(...(inCode ? line : proseOf(line)).split(WHITESPACE).filter((word) => word !== ''));
  }
  return words;
}

/** Gives the text a line of prose shows, without the marks of Markdown around it. */
function proseOf(line: string): string {
  if (TABLE_SEPARATOR_LINE.test(line)) {
    return '';
  }
  const cells = TABLE_ROW_LINE.test(line) ? line.replaceAll(TABLE_CELL_MARK, ' ') : line;
  return cells
    .replace(LINE_MARK, ' ')
    .replace(LINK_SYNTAX, '$1 ')
    .split(CODE_SPAN_MARK)
    .map((part, index) => (index % 2 === 0 ? part.replace(STRONG_MARK, ' ') : part))
    .join(' ');
}

/** Gives the first word that the texts of the pages do not show in order, spaces, wrap marks and footers left aside since a footer can fall inside a word cut across two pages, or null when they show them all. */
export function firstMissingWord(
  words: readonly string[],
  texts: readonly string[],
  footer: string,
): string | null {
  const shown = packed(texts.join(''))
    .replaceAll(WRAP_MARK, '')
    .replaceAll(packed(footer), '')
    .replace(PAGE_FOOTER, '');
  return words[firstMissingAt(words, shown)] ?? null;
}

/** Lists the lines of code of the guide, each trimmed and with its runs of spaces made one, as its pages must show them between their wrap marks. */
export function guideCodeLines(markdown: string): string[] {
  const lines: string[] = [];
  let inCode = false;
  for (const line of markdown.split('\n')) {
    if (FENCE_LINE.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode && line.trim() !== '') {
      lines.push(line.trim().replace(WHITESPACE, ' '));
    }
  }
  return lines;
}

/** Gives the first line of code that the text of the pages does not show in order, a wrap mark standing for a space or for nothing, or null when it shows them all. */
export function firstMissingLine(lines: readonly string[], shown: string): string | null {
  let from = 0;
  for (const line of lines) {
    const pattern = new RegExp(lineOfCodePattern(line), 'g');
    pattern.lastIndex = from;
    if (pattern.exec(shown) === null) {
      return line;
    }
    from = pattern.lastIndex;
  }
  return null;
}

/** Builds the pattern of a line of code as the pages show it: each space one or more spaces or a wrap mark, and a wrap mark allowed between any two characters. */
function lineOfCodePattern(line: string): string {
  return Array.from(line)
    .map((character) => (character === ' ' ? SPACE_OR_WRAP : escapeRegExp(character)))
    .join(OPTIONAL_WRAP);
}

/** Escapes the characters a regular expression reads as syntax. */
function escapeRegExp(text: string): string {
  return text.replace(REGEXP_SYNTAX, '\\$&');
}

/** Gives the place of the first piece that a text does not hold in order, or the number of pieces when it holds them all. */
function firstMissingAt(pieces: readonly string[], text: string): number {
  let from = 0;
  for (const [index, piece] of pieces.entries()) {
    const at = text.indexOf(piece, from);
    if (at === -1) {
      return index;
    }
    from = at + piece.length;
  }
  return pieces.length;
}

/** Turns the parts of the printed guide found wider than its page into problems. */
export function overflowProblems(found: readonly string[]): string[] {
  return found.map(
    (part) => `The printed guide is wider than its page at “${part}”, which paper would cut.`,
  );
}
