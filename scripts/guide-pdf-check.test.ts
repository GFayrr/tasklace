import { describe, expect, it } from 'vitest';
import {
  CONTENTS_TITLE,
  firstMissingWord,
  guidePdfProblems,
  guideWords,
  pagesOfHeadings,
  readPrintedGuide,
  titleOf,
} from './guide-pdf-check.ts';

/** Writes the objects of a PDF in the form Chromium gives them, enough for its pages and outline to be read. */
function pdfOf(objects: Readonly<Record<number, string>>): Buffer {
  const text = Object.entries(objects)
    .map(([number, body]) => `${number} 0 obj\n${body}\nendobj`)
    .join('\n');
  return Buffer.from(`%PDF-1.4\n${text}\n%%EOF`, 'latin1');
}

const PRINTED = pdfOf({
  1: '<</Type /Catalog /Pages 2 0 R /Outlines 9 0 R>>',
  2: '<</Type /Pages /Kids [3 0 R 4 0 R] /Count 3>>',
  3: '<</Type /Page /Parent 2 0 R>>',
  4: '<</Type /Pages /Kids [5 0 R 6 0 R] /Count 2>>',
  5: '<</Type /Page /Parent 4 0 R>>',
  6: '<</Type /Page /Parent 4 0 R>>',
  9: '<</Type /Outlines /First 10 0 R /Last 11 0 R>>',
  10: '<</Title (Contents) /Parent 9 0 R /Next 11 0 R /Dest [5 0 R /XYZ 0 0 0]>>',
  11: '<</Title <FEFF00530065007400740069006E00670073> /Parent 9 0 R /Prev 10 0 R /First 12 0 R /Dest [5 0 R /XYZ 0 0 0]>>',
  12: '<</Title (Behind \\(Apache\\)) /Parent 11 0 R /Dest [6 0 R /XYZ 0 0 0]>>',
});

describe('the printed guide read back', () => {
  it('gives its pages in reading order and each outline entry before the entries under it, with its page', () => {
    expect(readPrintedGuide(PRINTED)).toEqual({
      pageCount: 3,
      outline: [
        { title: 'Contents', page: 2 },
        { title: 'Settings', page: 2 },
        { title: 'Behind (Apache)', page: 3 },
      ],
    });
  });

  it('refuses a PDF without a tree of pages, without an outline, or whose outline leads nowhere', () => {
    expect(() => readPrintedGuide(pdfOf({ 1: '<</Type /Page>>' }))).toThrow(
      new Error('The PDF of the guide has no tree of pages.'),
    );
    expect(() =>
      readPrintedGuide(pdfOf({ 1: '<</Type /Catalog /Pages 2 0 R>>', 2: '<</Type /Page>>' })),
    ).toThrow(new Error('The PDF of the guide has no outline.'));
    expect(() =>
      readPrintedGuide(
        pdfOf({
          1: '<</Type /Catalog /Pages 2 0 R /Outlines 3 0 R>>',
          2: '<</Type /Page>>',
          3: '<</Type /Outlines /First 4 0 R>>',
          4: '<</Title (Lost) /Dest [7 0 R /XYZ 0 0 0]>>',
        }),
      ),
    ).toThrow(new Error('The outline entry 4 of the guide leads to no page.'));
    expect(() => readPrintedGuide(pdfOf({ 1: '<</Type /Catalog /Pages 2 0 R>>' }))).toThrow(
      new Error('The PDF of the guide has no object 2.'),
    );
  });
});

describe('the title of an outline entry', () => {
  it('reads the escapes of a literal string, octal ones included', () => {
    expect(titleOf('/Title (a\\(b\\)\\\\c\\n\\351)')).toBe('a(b)\\c\né');
  });

  it('refuses an entry without a title', () => {
    expect(() => titleOf('/Dest [3 0 R]')).toThrow(
      new Error('An outline entry of the guide has no title.'),
    );
  });
});

describe('the pages of the parts', () => {
  const headings = [
    { level: 2, id: 'settings', text: 'Settings' },
    { level: 3, id: 'behind-apache', text: 'Behind (Apache)' },
  ] as const;

  it('come from the outline, after the contents', () => {
    expect([...pagesOfHeadings(headings, readPrintedGuide(PRINTED))]).toEqual([
      ['settings', 2],
      ['behind-apache', 3],
    ]);
  });

  it('are refused when the outline does not follow the headings', () => {
    expect(() =>
      pagesOfHeadings(headings, { pageCount: 1, outline: [{ title: CONTENTS_TITLE, page: 1 }] }),
    ).toThrow(
      new Error('The outline of the printed guide does not follow its headings: ["Contents"].'),
    );
  });
});

describe('the words of the guide', () => {
  it('leave out the marks of Markdown, the fences of code, the line under a table header and the targets of links', () => {
    expect(
      guideWords(
        [
          '# Title',
          '',
          '1. A **strong** `code` [link](https://example.org/x).',
          '- item',
          '| a | b |',
          '| - | - |',
          '```sh',
          'run it',
          '```',
        ].join('\n'),
      ),
    ).toEqual(['Title', 'A', 'strong', 'code', 'link', '.', 'item', 'a', 'b', 'run', 'it']);
  });

  it('are found in order in the pages, whatever the spaces, the wrap marks and the footers between them', () => {
    const footer = 'Working remotely · Tasklace 0.5.0';
    expect([
      firstMissingWord(
        ['one', 'two', 'three'],
        ['on', 'e ↩ t', 'Page 2 of 9', footer, 'wo three'],
        footer,
      ),
      firstMissingWord(['two', 'one'], ['one two'], footer),
      firstMissingWord(['one', 'four'], ['one two'], footer),
    ]).toEqual([null, 'one', 'four']);
  });
});

describe('the problems of the printed guide', () => {
  it('names a font that is not its own, a font of its own it lacks, an image and a missing word', () => {
    const pdf = pdfOf({
      1: '<</Type /Font /BaseFont /AAAAAA+Jost-Book>>',
      2: '<</Type /Font /BaseFont /BAAAAA+Jost-Medium>>',
      3: '<</Type /Font /BaseFont /CAAAAA+DejaVuSansMono>>',
      4: '<</Type /Font /BaseFont /DAAAAA+DejaVuSans>>',
      5: '<</Type /XObject /Subtype /Image>>',
    });
    expect(guidePdfProblems(pdf, '# Title', '0.5.0')).toEqual([
      'The guide uses the font DejaVuSans, which is not one of its own.',
      'The guide does not use its font Jost-Semi.',
      'The guide holds an image, so some of it was printed as a picture.',
      'The printed guide lacks “Title” or has it out of order.',
    ]);
  });

  it('finds nothing wrong with a guide that uses its own fonts only and shows every word', () => {
    const pdf = pdfOf({
      1: '<</Type /Font /BaseFont /AAAAAA+Jost-Book>>',
      2: '<</Type /Font /BaseFont /BAAAAA+Jost-Medium>>',
      3: '<</Type /Font /BaseFont /CAAAAA+Jost-Semi>>',
      4: '<</Type /Font /BaseFont /DAAAAA+DejaVuSansMono>>',
    });
    expect(guidePdfProblems(pdf, '', '0.5.0')).toEqual([]);
  });
});
