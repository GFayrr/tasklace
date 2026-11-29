import { describe, expect, it } from 'vitest';
import {
  CODE_COLUMNS,
  escapeHtml,
  guideBody,
  headingId,
  LIST_INDENT_COLUMNS,
  UnsupportedMarkdown,
  wrapped,
} from './guide-markdown.ts';

/** Gives a page number that names the part it was asked for, so that a test sees which part each link asked about. */
const pageNamed = (anchor: string): string => `of ${anchor}`;

/** Converts a guide whose title is given before the lines of a test. */
function bodyOf(...lines: string[]): string {
  return guideBody(['# Guide', '', ...lines].join('\n'), pageNamed).html;
}

/** Gives the message of the refusal a guide meets, failing the test when it is converted. */
function refusalOf(markdown: string): string {
  try {
    guideBody(markdown, pageNamed);
  } catch (error) {
    if (error instanceof UnsupportedMarkdown) {
      return error.message;
    }
    throw error;
  }
  throw new Error('The guide was converted.');
}

describe('the conversion of the guide', () => {
  it('gives the title, the headings below it and the HTML of every block it uses', () => {
    const body = guideBody(
      [
        '# Working remotely',
        '',
        'A **relay** passes `RELAY_MAX_ROOMS` on,',
        'see [Settings](#settings) and [Docker](https://docs.docker.com/engine/install/).',
        '',
        '## Set up: `relay` & more',
        '',
        '### Settings',
        '',
        '| Name | Default |',
        '| ---- | :-----: |',
        '| `A_B` | 1 & 2 |',
        '',
        '```sh',
        'echo "x" > .env',
        '```',
        '',
      ].join('\n'),
      pageNamed,
    );
    expect(body).toEqual({
      title: 'Working remotely',
      headings: [
        { level: 2, id: 'set-up-relay--more', text: 'Set up: relay & more' },
        { level: 3, id: 'settings', text: 'Settings' },
      ],
      html: [
        '<p>A <strong>relay</strong> passes <code>RELAY_<wbr>MAX_<wbr>ROOMS</code> on, see <a href="#settings">Settings</a> <span class="page-ref">(page of settings)</span> and <a href="https://docs.docker.com/engine/install/">Docker</a> <span class="url">(docs.docker.com/engine/install)</span>.</p>',
        '<h2 id="set-up-relay--more">Set up: <code>relay</code> &amp; more</h2>',
        '<h3 id="settings">Settings</h3>',
        '<table><thead><tr><th>Name</th><th>Default</th></tr></thead><tbody><tr><td><code>A_<wbr>B</code></td><td>1 &amp; 2</td></tr></tbody></table>',
        '<pre>echo &quot;x&quot; &gt; .env</pre>',
      ].join('\n'),
    });
  });

  it('converts numbered and bulleted lists, a list inside an item and the number a list starts from', () => {
    expect(
      bodyOf(
        '3. First step:',
        '',
        '   ```sh',
        '   run it',
        '   ```',
        '',
        '   - inside',
        '   - also',
        '4. Second step',
        '',
        '- alone',
      ),
    ).toBe(
      [
        '<ol start="3"><li><p>First step:</p>',
        '<pre>run it</pre>',
        '<ul><li><p>inside</p></li><li><p>also</p></li></ul></li><li><p>Second step</p></li></ol>',
        '<ul><li><p>alone</p></li></ul>',
      ].join('\n'),
    );
  });

  it('ends a paragraph at a line that opens another block, and a list at a line that is not indented under it', () => {
    expect(bodyOf('Text', '- item', 'Next text', '## Part', 'Last')).toBe(
      [
        '<p>Text</p>',
        '<ul><li><p>item</p></li></ul>',
        '<p>Next text</p>',
        '<h2 id="part">Part</h2>',
        '<p>Last</p>',
      ].join('\n'),
    );
  });

  it('narrows the code of each level of list, so that it wraps within the room the list leaves', () => {
    const long = 'word '.repeat(CODE_COLUMNS);
    const top = wrapped(long, CODE_COLUMNS);
    const inList = wrapped(long, CODE_COLUMNS - LIST_INDENT_COLUMNS);
    expect([
      bodyOf('```', long, '```'),
      bodyOf('1. Step', '', '   ```', `   ${long}`, '   ```'),
      top[0] === inList[0],
    ]).toEqual([
      `<pre>${top.join('\n')}</pre>`,
      `<ol><li><p>Step</p>\n<pre>${inList.join('\n')}</pre></li></ol>`,
      false,
    ]);
  });

  it('reads the items of a numbered list by the width of their own mark, from 9 to 10', () => {
    expect(bodyOf('9. Ninth', '', '   text', '10. Tenth', '', '    more')).toBe(
      '<ol start="9"><li><p>Ninth</p>\n<p>text</p></li><li><p>Tenth</p>\n<p>more</p></li></ol>',
    );
  });

  it('refuses a line of code indented too deep to be cut within the page, naming its line', () => {
    expect(
      refusalOf(['# Guide', '', '```', `${' '.repeat(50)}${'x'.repeat(100)}`, '```'].join('\n')),
    ).toBe(
      'Line 4 of the guide has a line of code indented too deep to be cut within the width of the page.',
    );
  });

  it('narrows the code of a list inside a list twice, and reads a link inside strong text', () => {
    const long = 'word '.repeat(CODE_COLUMNS);
    expect([
      bodyOf('1. Step', '', '   - Inner', '', '     ```', `     ${long}`, '     ```'),
      bodyOf('**See [Part](#part)**', '', '## Part'),
    ]).toEqual([
      `<ol><li><p>Step</p>\n<ul><li><p>Inner</p>\n<pre>${wrapped(long, CODE_COLUMNS - 2 * LIST_INDENT_COLUMNS).join('\n')}</pre></li></ul></li></ol>`,
      '<p><strong>See <a href="#part">Part</a> <span class="page-ref">(page of part)</span></strong></p>\n<h2 id="part">Part</h2>',
    ]);
  });

  it('keeps the page asked for each link to a part of the guide, once per link', () => {
    const asked: string[] = [];
    guideBody('# Guide\n\n## Part\n\n[a](#part) and [b](#part)', (anchor) => {
      asked.push(anchor);
      return '7';
    });
    expect(asked).toEqual(['part', 'part']);
  });

  it('refuses a guide without its one title, or with two', () => {
    expect([refusalOf('## Part'), refusalOf('# One\n\n# Two')]).toEqual([
      'The guide must open with its one title, written “# …”.',
      'The guide must open with its one title, written “# …”.',
    ]);
  });

  it('refuses each form of Markdown it does not know, naming its line', () => {
    expect([
      refusalOf('# Guide\n\n#### Deep'),
      refusalOf('# Guide\n\n```sh\nnever closed'),
      refusalOf('# Guide\n\n| a | b |\n| c | d |'),
      refusalOf('# Guide\n\n| a | b |\n| - | - |\n| c |'),
      refusalOf('# Guide\n\n    indented'),
      refusalOf('# Guide\n\nan *emphasis*'),
      refusalOf('# Guide\n\nsome <b>HTML</b>'),
      refusalOf('# Guide\n\na \\ escape'),
      refusalOf('# Guide\n\na [bracket alone'),
      refusalOf('# Guide\n\na ] bracket'),
      refusalOf('# Guide\n\n[plain](http://example.org)'),
      refusalOf('# Guide\n\n[mail](mailto:a@example.org)'),
      refusalOf('# Guide\n\n## See [Part](#part)'),
      refusalOf('# Guide\n\n## A **strong** part'),
      refusalOf('# Guide\n\n## !!!'),
    ]).toEqual([
      'Line 3 of the guide has a heading deeper than “###”.',
      'Line 3 of the guide opens a block of code that never closes.',
      'Line 3 of the guide has a table without the line under its header.',
      'Line 5 of the guide has a table row of 1 cells instead of 2.',
      'Line 3 of the guide is indented where no list holds it.',
      'Line 3 of the guide has text Tasklace cannot print, from “*”.',
      'Line 3 of the guide has text Tasklace cannot print, from “<”.',
      'Line 3 of the guide has text Tasklace cannot print, from “\\”.',
      'Line 3 of the guide has text Tasklace cannot print, from “[”.',
      'Line 3 of the guide has text Tasklace cannot print, from “]”.',
      'Line 3 of the guide links to “http://example.org”, which is neither a part of the guide nor an https:// page.',
      'Line 3 of the guide links to “mailto:a@example.org”, which is neither a part of the guide nor an https:// page.',
      'Line 3 of the guide has a heading with a link or strong text.',
      'Line 3 of the guide has a heading with a link or strong text.',
      'Line 3 of the guide has a heading with no letter or digit to name it.',
    ]);
  });

  it('names its refusals as such', () => {
    expect(new UnsupportedMarkdown('Refused.').name).toBe('UnsupportedMarkdown');
  });

  it('names the line of a refusal inside a list from the start of the guide', () => {
    expect(refusalOf('# Guide\n\n1. Step\n\n   an *emphasis*')).toBe(
      'Line 5 of the guide has text Tasklace cannot print, from “*”.',
    );
  });

  it('refuses a link to a part no heading has, and two headings of the same name', () => {
    expect([
      refusalOf('# Guide\n\n[Missing](#missing)'),
      refusalOf('# Guide\n\n## Part\n\n## Part'),
    ]).toEqual([
      'A link of the guide leads to “#missing”, which no heading has.',
      'Two headings of the guide are both named “part”.',
    ]);
  });
});

describe('the identifier of a heading', () => {
  it('is the one GitHub gives it', () => {
    expect([
      headingId('What the relay sees, and what it does not'),
      headingId('Alone, without a web server'),
      headingId('Set up: relay & more'),
    ]).toEqual([
      'what-the-relay-sees-and-what-it-does-not',
      'alone-without-a-web-server',
      'set-up-relay--more',
    ]);
  });
});

describe('a line of code too long for the page', () => {
  it('is left whole when it fits', () => {
    expect(wrapped('a'.repeat(10), 10)).toEqual(['a'.repeat(10)]);
  });

  it('breaks after its last space within the room, its next line indented a little more', () => {
    expect(wrapped('  one two three four', 14)).toEqual([
      '  one two <span class="wrap-mark">↩</span>',
      '    three four',
    ]);
  });

  it('breaks inside a word when no space leaves half the room, as often as needed', () => {
    expect(wrapped('abcdefghijklmnop', 8)).toEqual([
      'abcdef <span class="wrap-mark">↩</span>',
      '  ghij <span class="wrap-mark">↩</span>',
      '  klmnop',
    ]);
  });

  it('cuts a line indented by almost half the room, each cut moving on', () => {
    const line = `${' '.repeat(40)}${'x'.repeat(60)}`;
    expect(wrapped(line, 88)).toEqual([
      `${' '.repeat(40)}${'x'.repeat(46)} <span class="wrap-mark">↩</span>`,
      `${' '.repeat(42)}${'x'.repeat(14)}`,
    ]);
  });

  it('refuses a line whose indent leaves half the room or less, which no cut would shorten', () => {
    expect(
      [() => wrapped(`${' '.repeat(50)}${'x'.repeat(100)}`, 88), () => wrapped('aaa', 2)].map(
        (cut) => {
          try {
            return cut();
          } catch (error) {
            return error;
          }
        },
      ),
    ).toEqual([
      new RangeError('A line of code indented by 52 spaces cannot be cut within 88 columns.'),
      new RangeError('A line of code indented by 2 spaces cannot be cut within 2 columns.'),
    ]);
  });

  it('escapes the markup of each piece', () => {
    expect(wrapped('<a> <b> <c>', 8)).toEqual([
      '&lt;a&gt; <span class="wrap-mark">↩</span>',
      '  &lt;b&gt; <span class="wrap-mark">↩</span>',
      '  &lt;c&gt;',
    ]);
  });
});

describe('escaping', () => {
  it('escapes every character HTML reads as markup', () => {
    expect(escapeHtml('a & b < c > d "e"')).toBe('a &amp; b &lt; c &gt; d &quot;e&quot;');
  });
});
