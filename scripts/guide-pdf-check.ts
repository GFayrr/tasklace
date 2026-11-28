import { readPdfTexts } from '../tests/e2e/pdf-texts.ts';
import { WRAP_MARK, type GuideHeading } from './guide-markdown.ts';
import { footerTitle } from './guide-page.ts';

export interface OutlineEntry {
  readonly title: string;
  readonly page: number;
}

export interface PrintedGuide {
  readonly pageCount: number;
  readonly outline: readonly OutlineEntry[];
}

export const CONTENTS_TITLE = 'Contents';
export const GUIDE_FONTS = ['Jost-Book', 'Jost-Medium', 'Jost-Semi', 'DejaVuSansMono'] as const;

const OBJECT = /(\d+) 0 obj([\s\S]*?)endobj/g;
const CATALOG_PAGES = /\/Type\s*\/Catalog[\s\S]*?\/Pages (\d+) 0 R/;
const KIDS = /\/Kids\s*\[([^\]]*)\]/;
const REFERENCE = /(\d+) 0 R/g;
const OUTLINES = /\/Outlines (\d+) 0 R/;
const FIRST = /\/First (\d+) 0 R/;
const NEXT = /\/Next (\d+) 0 R/;
const DESTINATION_PAGE = /\/Dest\s*\[(\d+) 0 R/;
const LITERAL_TITLE = /\/Title\s*\(((?:\\.|[^\\)])*)\)/;
const HEX_TITLE = /\/Title\s*<FEFF([0-9A-Fa-f]*)>/;
const BASE_FONT = /\/BaseFont\s*\/(?:[A-Z]{6}\+)?([^\s/<>[\]]+)/g;
const IMAGE = /\/Subtype\s*\/Image/;
const LITERAL_ESCAPE = /\\([nrtbf()\\]|[0-7]{1,3})/g;
const ESCAPED: Readonly<Record<string, string>> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
const OCTAL_RADIX = 8;
const HEX_RADIX = 16;
const UNIT_DIGITS = 4;
const FENCE_LINE = /^\s*```/;
const TABLE_SEPARATOR_LINE = /^\|(?:\s*:?-+:?\s*\|)+$/;
const MARKDOWN_MARKS = /^(?:#{1,3}|\d+\.|-)$/;
const LINK_SYNTAX = /\[([^\]]*)\]\([^)]*\)/g;
const MARKDOWN_PUNCTUATION = /[`*|]/g;
const WHITESPACE = /\s+/g;
const PAGE_FOOTER = /Page\d+of\d+/g;

/** Reads the pages and the outline of a PDF printed by Chromium with a document outline, giving each entry the number of its page from 1. */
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
  return { pageCount: pages.length, outline };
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

/** Lists the page objects of a PDF in reading order, going down its tree of pages. */
function pageObjects(objects: ReadonlyMap<number, string>): number[] {
  const root = [...objects.values()]
    .map((body) => CATALOG_PAGES.exec(body)?.[1])
    .find((found) => found !== undefined);
  if (root === undefined) {
    throw new Error('The PDF of the guide has no tree of pages.');
  }
  const pages: number[] = [];
  const waiting = [Number(root)];
  while (waiting.length > 0) {
    const object = waiting.shift() ?? 0;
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
  const waiting = [FIRST.exec(bodyOf(objects, Number(root)))?.[1]];
  while (waiting.length > 0) {
    const entry = waiting.shift();
    if (entry === undefined) {
      continue;
    }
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
  if (expected.join('\n') !== found.join('\n')) {
    throw new Error(
      `The outline of the printed guide does not follow its headings: ${JSON.stringify(found)}.`,
    );
  }
  return new Map(headings.map(({ id }, index) => [id, printed.outline[index + 1]?.page ?? 0]));
}

/** Lists what is wrong with the printed guide: a font other than its own, an image, or a word of the guide missing from its pages. */
export function guidePdfProblems(pdf: Buffer, markdown: string, version: string): string[] {
  const text = pdf.toString('latin1');
  const fonts = new Set([...text.matchAll(BASE_FONT)].map(([, name = '']) => name));
  const strange = [...fonts].filter((font) => !GUIDE_FONTS.some((known) => known === font));
  const missingFonts = GUIDE_FONTS.filter((font) => !fonts.has(font));
  const missing = firstMissingWord(
    guideWords(markdown),
    readPdfTexts(pdf).texts,
    footerTitle(version),
  );
  return [
    ...strange.map((font) => `The guide uses the font ${font}, which is not one of its own.`),
    ...missingFonts.map((font) => `The guide does not use its font ${font}.`),
    ...(IMAGE.test(text)
      ? ['The guide holds an image, so some of it was printed as a picture.']
      : []),
    ...(missing === null ? [] : [`The printed guide lacks “${missing}” or has it out of order.`]),
  ];
}

/** Lists the words of the guide as its pages should show them, without the marks of Markdown and the targets of links. */
export function guideWords(markdown: string): string[] {
  return markdown
    .split('\n')
    .filter((line) => !FENCE_LINE.test(line) && !TABLE_SEPARATOR_LINE.test(line))
    .join(' ')
    .replace(LINK_SYNTAX, '$1 ')
    .replace(MARKDOWN_PUNCTUATION, ' ')
    .split(WHITESPACE)
    .filter((word) => word !== '' && !MARKDOWN_MARKS.test(word));
}

/** Gives the first word that the texts of the pages do not show in order, spaces, wrap marks and footers left aside since a footer can fall inside a word cut across two pages, or null when they show them all. */
export function firstMissingWord(
  words: readonly string[],
  texts: readonly string[],
  footer: string,
): string | null {
  const shown = texts
    .join('')
    .replace(WHITESPACE, '')
    .replaceAll(WRAP_MARK, '')
    .replaceAll(footer.replace(WHITESPACE, ''), '')
    .replace(PAGE_FOOTER, '');
  let from = 0;
  for (const word of words) {
    const at = shown.indexOf(word, from);
    if (at === -1) {
      return word;
    }
    from = at + word.length;
  }
  return null;
}
