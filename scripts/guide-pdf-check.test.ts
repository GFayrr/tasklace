import { describe, expect, it } from 'vitest';
import { CONTENTS_TITLE } from './guide-page.ts';
import {
  firstMissingLine,
  firstMissingWord,
  guideCodeLines,
  guidePdfProblems,
  guideWords,
  overflowProblems,
  pagesOfHeadings,
  printWithPages,
  readPrintedGuide,
  titleOf,
  type PrintedGuide,
} from './guide-pdf-check.ts';

interface FakeGuide {
  readonly pages: readonly (readonly string[])[];
  readonly outline: readonly { readonly title: string; readonly page: number }[];
  readonly fonts?: readonly string[];
  readonly extra?: Readonly<Record<number, string>>;
}

const FONT_OBJECT = 90;
const UNICODE_OBJECT = 91;
const FIRST_PAGE_OBJECT = 10;
const FIRST_OUTLINE_OBJECT = 60;
const OWN_FONTS = ['Jost-Book', 'Jost-Medium', 'Jost-Semi', 'DejaVuSansMono'];
const VERSION = '0.5.0';
const DATE = '2026-11-30';
const FOOTER = 'Working remotely: setting up a relay · Tasklace 0.5.0';
const MARKDOWN = [
  '# Guide',
  '',
  'Some **text** with `a | b` and [a link](https://example.org/x), port 443.',
  '',
  '## Part one',
  '',
  '1. Step',
  '',
  '   ```sh',
  '   sudo apt install x',
  '   ```',
].join('\n');

/** Writes the objects of a PDF in the form Chromium gives them, enough for its pages and outline to be read. */
function pdfOf(objects: Readonly<Record<number, string>>): Buffer {
  const text = Object.entries(objects)
    .map(([number, body]) => `${number} 0 obj\n${body}\nendobj`)
    .join('\n');
  return Buffer.from(`%PDF-1.4\n${text}\n%%EOF`, 'latin1');
}

/** Writes a text as the glyph codes of the test font, one code per character. */
function codesOf(text: string): string {
  return Array.from(text)
    .map((character) => character.charCodeAt(0).toString(16).padStart(4, '0'))
    .join('');
}

/** Writes an uncompressed stream object holding some content. */
function streamOf(content: string): string {
  return `<</Length ${String(Buffer.byteLength(content, 'latin1'))}>>\nstream\n${content}\nendstream`;
}

/** Writes a PDF printed like the guide: tagged pages of text blocks in one font read back through ToUnicode, and an outline. */
function guidePdfOf(guide: FakeGuide): Buffer {
  const characters = new Set(guide.pages.flat().join(''));
  const cmap = [...characters]
    .map((character) => `<${codesOf(character)}> <${codesOf(character)}>`)
    .join('\n');
  const objects: Record<number, string> = {
    1: `<</Type /Catalog /Pages 2 0 R /Outlines ${String(FIRST_OUTLINE_OBJECT)} 0 R>>`,
    2: `<</Type /Pages /Kids [${guide.pages.map((_, index) => `${String(FIRST_PAGE_OBJECT + 2 * index)} 0 R`).join(' ')}] /Count ${String(guide.pages.length)}>>`,
    [FONT_OBJECT]: `<</Type /Font /Subtype /Type0 /BaseFont /AAAAAA+Jost-Book /ToUnicode ${String(UNICODE_OBJECT)} 0 R>>`,
    [UNICODE_OBJECT]: streamOf(`begincmap\n${cmap}\nendcmap`),
    ...Object.fromEntries(
      (guide.fonts ?? OWN_FONTS.slice(1)).map((font, index) => [
        FONT_OBJECT + 2 + index,
        `<</Type /Font /BaseFont /BAAAAA+${font}>>`,
      ]),
    ),
  };
  guide.pages.forEach((texts, index) => {
    const page = FIRST_PAGE_OBJECT + 2 * index;
    objects[page] =
      `<</Type /Page /Resources <</Font <</F1 ${String(FONT_OBJECT)} 0 R>>>> /Contents ${String(page + 1)} 0 R /Parent 2 0 R>>`;
    objects[page + 1] = streamOf(
      texts
        .map(
          (text, at) =>
            `/P <</MCID ${String(at)}>> BDC\nBT\n/F1 10 Tf\n<${codesOf(text)}> Tj\nET\nEMC`,
        )
        .join('\n'),
    );
  });
  const entries = guide.outline.map((_, index) => FIRST_OUTLINE_OBJECT + 1 + index);
  objects[FIRST_OUTLINE_OBJECT] = `<</Type /Outlines /First ${String(entries[0] ?? 0)} 0 R>>`;
  guide.outline.forEach(({ title, page }, index) => {
    const next =
      index + 1 < entries.length ? ` /Next ${String((entries[index] ?? 0) + 1)} 0 R` : '';
    objects[entries[index] ?? 0] =
      `<</Title <FEFF${codesOf(title)}> /Parent ${String(FIRST_OUTLINE_OBJECT)} 0 R${next} /Dest [${String(FIRST_PAGE_OBJECT + 2 * (page - 1))} 0 R /XYZ 0 0 0]>>`;
  });
  return pdfOf({ ...objects, ...guide.extra });
}

/** Gives the pages of the test guide as Chromium prints them, each of its texts in its own block. */
function goodPages(): string[][] {
  return [
    ['Guide', 'Tasklace 0.5.0', ' · 30 November 2026'],
    ['Contents', 'Part one', '3', 'Page ', '2', ' of ', '3', FOOTER],
    [
      'Some ',
      'text',
      ' with ',
      'a | b',
      ' and ',
      'a link',
      ' (example.org/x), port 443.',
      'Part one',
      'Step',
      'sudo apt ',
      '↩',
      '  install x',
      'Page ',
      '3',
      ' of ',
      '3',
      FOOTER,
    ],
  ];
}

const GOOD_OUTLINE = [
  { title: CONTENTS_TITLE, page: 2 },
  { title: 'Part one', page: 3 },
];

/** Lists the problems the checks find in the test guide printed with some pages. */
function problemsOf(pages: readonly (readonly string[])[]): string[] {
  return guidePdfProblems(guidePdfOf({ pages, outline: GOOD_OUTLINE }), {
    markdown: MARKDOWN,
    version: VERSION,
    date: DATE,
  });
}

/** Gives the pages of the test guide with one text of one page replaced. */
function pagesWith(page: number, index: number, text: string): string[][] {
  const pages = goodPages();
  pages[page]?.splice(index, 1, text);
  return pages;
}

const NESTED = pdfOf({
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
    expect(readPrintedGuide(NESTED)).toEqual({
      pageCount: 3,
      outline: [
        { title: 'Contents', page: 2 },
        { title: 'Settings', page: 2 },
        { title: 'Behind (Apache)', page: 3 },
      ],
      pageTexts: ['', '', ''],
    });
  });

  it('reads the text of each tagged page through the map of its font', () => {
    expect(
      readPrintedGuide(guidePdfOf({ pages: goodPages(), outline: GOOD_OUTLINE })).pageTexts,
    ).toEqual(goodPages().map((texts) => texts.join('')));
  });

  it('reads a page drawn by several content streams, in their order', () => {
    const pdf = guidePdfOf({
      pages: [['one'], ['two']],
      outline: [{ title: CONTENTS_TITLE, page: 1 }],
      extra: { 10: '<</Type /Page /Contents [13 0 R 11 0 R] /Parent 2 0 R>>' },
    });
    expect(readPrintedGuide(pdf).pageTexts).toEqual(['twoone', 'two']);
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
    expect(() =>
      readPrintedGuide(
        pdfOf({
          1: '<</Type /Catalog /Pages 2 0 R /Outlines 3 0 R>>',
          2: '<</Type /Page /Contents 5 0 R>>',
          3: '<</Type /Outlines /First 4 0 R>>',
          4: '<</Title (Contents) /Dest [2 0 R /XYZ 0 0 0]>>',
        }),
      ),
    ).toThrow(new Error('The PDF has no object 5.'));
  });

  it('refuses a tree of pages or an outline that loops, instead of going round it forever', () => {
    expect(() =>
      readPrintedGuide(
        pdfOf({
          1: '<</Type /Catalog /Pages 2 0 R /Outlines 5 0 R>>',
          2: '<</Type /Pages /Kids [3 0 R]>>',
          3: '<</Type /Pages /Kids [2 0 R]>>',
        }),
      ),
    ).toThrow(new Error('The tree of pages of the PDF of the guide meets object 2 twice.'));
    expect(() =>
      readPrintedGuide(
        pdfOf({
          1: '<</Type /Catalog /Pages 2 0 R /Outlines 5 0 R>>',
          2: '<</Type /Page>>',
          5: '<</Type /Outlines /First 6 0 R>>',
          6: '<</Title (A) /Next 7 0 R /Dest [2 0 R]>>',
          7: '<</Title (B) /Next 6 0 R /Dest [2 0 R]>>',
        }),
      ),
    ).toThrow(new Error('The outline of the PDF of the guide meets object 6 twice.'));
  });
});

describe('the title of an outline entry', () => {
  it('reads the escapes of a literal string, octal ones included, and UTF-16 written in hexadecimal', () => {
    expect([
      titleOf('/Title (a\\(b\\)\\\\c\\n\\351)'),
      titleOf('/Title <FEFF00C9007400E9>'),
      titleOf('/Title <FEFF>'),
    ]).toEqual(['a(b)\\c\né', 'Été', '']);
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
    expect([...pagesOfHeadings(headings, readPrintedGuide(NESTED))]).toEqual([
      ['settings', 2],
      ['behind-apache', 3],
    ]);
  });

  it('are refused when the outline does not follow the headings, even with titles that join the same', () => {
    /** Gives a printed guide whose outline has the given titles, all on page 1. */
    const printedWith = (titles: readonly string[]): PrintedGuide => ({
      pageCount: 1,
      outline: titles.map((title) => ({ title, page: 1 })),
      pageTexts: [''],
    });
    expect(() => pagesOfHeadings(headings, printedWith([CONTENTS_TITLE]))).toThrow(
      new Error('The outline of the printed guide does not follow its headings: ["Contents"].'),
    );
    expect(() =>
      pagesOfHeadings(headings, printedWith([CONTENTS_TITLE, 'Settings\nBehind (Apache)'])),
    ).toThrow(
      new Error(
        'The outline of the printed guide does not follow its headings: ["Contents","Settings\\nBehind (Apache)"].',
      ),
    );
  });
});

describe('the two prints of the guide', () => {
  const headings = [{ level: 2, id: 'part-one', text: 'Part one' }] as const;

  it('print a second time with the pages the first print found, and give that second print', async () => {
    const asked: (ReadonlyMap<string, number> | null)[] = [];
    const pdf = guidePdfOf({ pages: goodPages(), outline: GOOD_OUTLINE });
    const printed = await printWithPages((pages) => {
      asked.push(pages);
      return Promise.resolve(pdf);
    }, headings);
    expect([printed, asked]).toEqual([pdf, [null, new Map([['part-one', 3]])]]);
  });

  it('refuse a second print that moved a part to another page', async () => {
    const prints = [
      guidePdfOf({ pages: goodPages(), outline: GOOD_OUTLINE }),
      guidePdfOf({
        pages: goodPages(),
        outline: [
          { title: CONTENTS_TITLE, page: 2 },
          { title: 'Part one', page: 2 },
        ],
      }),
    ];
    await expect(
      printWithPages(() => Promise.resolve(prints.shift() ?? Buffer.alloc(0)), headings),
    ).rejects.toThrow(
      new Error('Writing the page numbers of the guide moved some of its parts to another page.'),
    );
  });
});

describe('the words of the guide', () => {
  it('leave out the marks of Markdown at the start of lines, around code and strong text, in tables and the targets of links, and keep the code whole', () => {
    expect(
      guideWords(
        [
          '# Title',
          '',
          '1. A **strong** `code *x* | y` [link](https://example.org/x), port 443.',
          '   - item #2',
          '| a | `b` |',
          '| - | - |',
          '```sh',
          '# run it **now** | then',
          '```',
        ].join('\n'),
      ),
    ).toEqual([
      'Title',
      'A',
      'strong',
      'code',
      '*x*',
      '|',
      'y',
      'link',
      ',',
      'port',
      '443.',
      'item',
      '#2',
      'a',
      'b',
      '#',
      'run',
      'it',
      '**now**',
      '|',
      'then',
    ]);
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

describe('the lines of code of the guide', () => {
  it('are each trimmed, with their runs of spaces made one, inside lists too', () => {
    expect(
      guideCodeLines(
        ['Text', '', '1. Step', '', '   ```sh', '   run  it', '', '     now', '   ```'].join('\n'),
      ),
    ).toEqual(['run it', 'now']);
  });

  it('are found in order with their spaces, a wrap mark standing for a space or for nothing', () => {
    const shown = 'sudo apt ↩  install xabcdef ↩  ghijone two';
    expect([
      firstMissingLine(['sudo apt install x', 'abcdefghij', 'one two'], shown),
      firstMissingLine(['abcdefghij'], 'abcdef ghij'),
      firstMissingLine(['sudoapt install x'], shown),
      firstMissingLine(['one two', 'sudo apt install x'], shown),
      firstMissingLine(['a.b (c) [d]'], 'a.b (c) [d]'),
      firstMissingLine(['a.b'], 'axb'),
    ]).toEqual([null, 'abcdefghij', 'sudoapt install x', 'sudo apt install x', null, 'a.b']);
  });
});

describe('the problems of the printed guide', () => {
  it('finds nothing wrong with a guide that uses its own fonts only and shows everything it must', () => {
    expect(problemsOf(goodPages())).toEqual([]);
  });

  it('names a font that is not its own, a font of its own it lacks, a Type 3 font and an image', () => {
    const pdf = guidePdfOf({
      pages: goodPages(),
      outline: GOOD_OUTLINE,
      fonts: ['Jost-Medium', 'DejaVuSansMono', 'DejaVuSans'],
      extra: { 98: '<</Type /Font /Subtype /Type3>>', 99: '<</Type /XObject /Subtype /Image>>' },
    });
    expect(guidePdfProblems(pdf, { markdown: MARKDOWN, version: VERSION, date: DATE })).toEqual([
      'The guide uses the font DejaVuSans, which is not one of its own.',
      'The guide does not use its font Jost-Semi.',
      'The guide holds a Type 3 font, so some of its text was printed as drawings.',
      'The guide holds an image, so some of it was printed as a picture.',
    ]);
  });

  it('names a cover without its version or date, or with a footer', () => {
    expect([
      problemsOf(pagesWith(0, 1, 'Tasklace 0.4.0')),
      problemsOf(pagesWith(0, 2, ' · 1 December 2026')),
      problemsOf([[...(goodPages()[0] ?? []), 'Page 1 of 3'], ...goodPages().slice(1)]),
      problemsOf([[...(goodPages()[0] ?? []), FOOTER], ...goodPages().slice(1)]),
    ]).toEqual([
      ['The cover of the printed guide does not show “Tasklace 0.5.0”.'],
      ['The cover of the printed guide does not show “30 November 2026”.'],
      ['The cover of the printed guide has a footer.'],
      ['The cover of the printed guide has a footer.'],
    ]);
  });

  it('names each page after the cover whose foot lacks the guide, or its own number of the whole, or has either twice', () => {
    expect([
      problemsOf(pagesWith(1, 7, 'Working remotely · Tasklace 0.5.0')),
      problemsOf(pagesWith(1, 6, '0')),
      problemsOf(pagesWith(1, 4, '3')),
      problemsOf(pagesWith(1, 7, `${FOOTER}${FOOTER}`)),
      problemsOf(pagesWith(1, 3, 'Page 2 of 3Page ')),
    ]).toEqual([
      [`Page 2 of the printed guide does not end with “${FOOTER}” and “Page 2 of 3”.`],
      [`Page 2 of the printed guide does not end with “${FOOTER}” and “Page 2 of 3”.`],
      [`Page 2 of the printed guide does not end with “${FOOTER}” and “Page 2 of 3”.`],
      [`Page 2 of the printed guide does not end with “${FOOTER}” and “Page 2 of 3”.`],
      [`Page 2 of the printed guide does not end with “${FOOTER}” and “Page 2 of 3”.`],
    ]);
  });

  it('names a line of the contents without its page, or with another page', () => {
    expect([problemsOf(pagesWith(1, 2, '4')), problemsOf(pagesWith(1, 2, '３'))]).toEqual([
      ['The contents of the printed guide lack the line “Part one 3” or have it out of order.'],
      ['The contents of the printed guide lack the line “Part one 3” or have it out of order.'],
    ]);
  });

  it('names a word of the guide missing from its pages, and a line of code shown without one of its spaces', () => {
    expect([
      problemsOf(pagesWith(2, 6, ' (example.org/x), port 44.')),
      problemsOf(pagesWith(2, 9, 'sudoapt ')),
    ]).toEqual([
      ['The printed guide lacks “443.” or has it out of order.'],
      ['The printed guide lacks the line of code “sudo apt install x” or has it out of order.'],
    ]);
  });
});

describe('the parts wider than the page', () => {
  it('are each named, since paper would cut them', () => {
    expect(overflowProblems(['pre: docker compose up', 'table: Name'])).toEqual([
      'The printed guide is wider than its page at “pre: docker compose up”, which paper would cut.',
      'The printed guide is wider than its page at “table: Name”, which paper would cut.',
    ]);
  });
});
