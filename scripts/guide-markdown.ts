export interface GuideHeading {
  readonly level: 1 | 2 | 3;
  readonly id: string;
  readonly text: string;
}

export interface PartHeading extends GuideHeading {
  readonly level: 2 | 3;
}

export interface GuideBody {
  readonly title: string;
  readonly html: string;
  readonly headings: readonly PartHeading[];
}

export type PageOf = (anchor: string) => string;

export const CODE_COLUMNS = 88;
export const LIST_INDENT_COLUMNS = 4;
export const WRAP_MARK = '↩';

const HEADING = /^(#{1,6}) (.+)$/;
const FENCE = /^```([a-z]*)$/;
const ORDERED_ITEM = /^(\d+)\. (.*)$/;
const BULLET_ITEM = /^- (.*)$/;
const TABLE_ROW = /^\|.*\|$/;
const TABLE_SEPARATOR = /^\|(?:\s*:?-+:?\s*\|)+$/;
const CODE_SPAN = /^`([^`]+)`/;
const CODE_SPANS = /`[^`]+`/g;
const STRONG = /^\*\*(.+?)\*\*/;
const LINK = /^\[([^\]]+)\]\(([^)\s]+)\)/;
const PLAIN = /^[^`*[\]<\\]+/;
const EXTERNAL_LINK = /^https:\/\/[^\s"<>]+$/;
const INTERNAL_LINK = /^#([a-z0-9-]+)$/;
const SLUG_DROPPED = /[^a-z0-9 -]/g;
const SPACES = / /g;
const ORDERED_MARK_TAIL = '. ';
const BULLET_MARK_WIDTH = 2;
const DEEPEST_HEADING = 3;
const CONTINUATION_INDENT = '  ';
const SHORTEST_WORD_BREAK = 0.5;
const LEADING_SPACES = /^ */;
const HEADING_LINK_OR_STRONG = /\[|\*\*/;

interface Lines {
  readonly lines: readonly string[];
  readonly firstLine: number;
}

interface Reading {
  readonly headings: GuideHeading[];
  readonly anchors: Set<string>;
  readonly pageOf: PageOf;
}

interface Converted {
  readonly html: string;
  readonly next: number;
}

/** Thrown when the guide holds a form of Markdown that the PDF would lose or print wrongly. */
export class UnsupportedMarkdown extends Error {
  override readonly name = 'UnsupportedMarkdown';
}

/** Converts the Markdown of the guide into the HTML of its pages, refusing any form it does not know, with each link to a part of the guide followed by its page. */
export function guideBody(markdown: string, pageOf: PageOf): GuideBody {
  const reading: Reading = { headings: [], anchors: new Set(), pageOf };
  const html = blocksOf(
    { lines: markdown.replace(/\n$/, '').split('\n'), firstLine: 1 },
    0,
    reading,
  );
  const [title, ...others] = reading.headings;
  const parts = others.flatMap(({ level, id, text }) => (level === 1 ? [] : [{ level, id, text }]));
  if (title?.level !== 1 || parts.length !== others.length) {
    throw new UnsupportedMarkdown('The guide must open with its one title, written “# …”.');
  }
  checkAnchors(reading);
  return { title: title.text, html, headings: parts };
}

/** Gives the identifier GitHub gives a heading, so that links written for the guide online lead to the same part. */
export function headingId(text: string): string {
  return text.toLowerCase().replace(SLUG_DROPPED, '').replace(SPACES, '-');
}

/** Refuses a link to a part of the guide that has no heading of that name, or two headings of the same name. */
function checkAnchors(reading: Reading): void {
  const ids = reading.headings.map(({ id }) => id);
  const repeated = ids.find((id, index) => ids.indexOf(id) !== index);
  if (repeated !== undefined) {
    throw new UnsupportedMarkdown(`Two headings of the guide are both named “${repeated}”.`);
  }
  const missing = [...reading.anchors].find((anchor) => !ids.includes(anchor));
  if (missing !== undefined) {
    throw new UnsupportedMarkdown(
      `A link of the guide leads to “#${missing}”, which no heading has.`,
    );
  }
}

/** Converts a run of lines into HTML blocks, at a depth of lists that narrows its code, the title giving no block of its own. */
function blocksOf(source: Lines, depth: number, reading: Reading): string {
  const blocks: string[] = [];
  let index = 0;
  while (index < source.lines.length) {
    if (lineAt(source, index).trim() === '') {
      index += 1;
      continue;
    }
    const read = blockAt(source, index, depth, reading);
    if (read.html !== '') {
      blocks.push(read.html);
    }
    index = read.next;
  }
  return blocks.join('\n');
}

/** Reads the block that starts on a line, whatever its kind. */
function blockAt(source: Lines, index: number, depth: number, reading: Reading): Converted {
  const line = lineAt(source, index);
  if (FENCE.test(line)) {
    return codeAt(source, index, depth);
  }
  if (HEADING.test(line)) {
    return { html: headingOf(source, index, reading), next: index + 1 };
  }
  if (TABLE_ROW.test(line)) {
    return tableAt(source, index, reading);
  }
  if (ORDERED_ITEM.test(line) || BULLET_ITEM.test(line)) {
    return listAt(source, index, depth, reading);
  }
  return paragraphAt(source, index, reading);
}

/** Gives a line of a run, which must exist. */
function lineAt(source: Lines, index: number): string {
  const line = source.lines[index];
  if (line === undefined) {
    throw new RangeError(`The guide has no line ${String(source.firstLine + index)}.`);
  }
  return line;
}

/** Builds the refusal of a line, naming it in the guide. */
function refusal(source: Lines, index: number, what: string): UnsupportedMarkdown {
  return new UnsupportedMarkdown(`Line ${String(source.firstLine + index)} of the guide ${what}.`);
}

/** Converts a heading of level 1 to 3 made of plain text and code, noting it for the contents and the links. */
function headingOf(source: Lines, index: number, reading: Reading): string {
  const [, marks = '', text = ''] = HEADING.exec(lineAt(source, index)) ?? [];
  const level = marks.length;
  if (level !== 1 && level !== 2 && level !== DEEPEST_HEADING) {
    throw refusal(source, index, 'has a heading deeper than “###”');
  }
  if (HEADING_LINK_OR_STRONG.test(text.replace(CODE_SPANS, ''))) {
    throw refusal(source, index, 'has a heading with a link or strong text');
  }
  const plain = text.replaceAll('`', '');
  const id = headingId(plain);
  if (id === '') {
    throw refusal(source, index, 'has a heading with no letter or digit to name it');
  }
  reading.headings.push({ level, id, text: plain });
  return level === 1
    ? ''
    : `<h${String(level)} id="${id}">${inline(text, source, index, reading)}</h${String(level)}>`;
}

/** Converts a fenced block of code, wrapping each line too long for the page with a mark and refusing a line indented too deep to be cut. */
function codeAt(source: Lines, index: number, depth: number): Converted {
  const end = source.lines.findIndex((line, at) => at > index && line === '```');
  if (end === -1) {
    throw refusal(source, index, 'opens a block of code that never closes');
  }
  const columns = CODE_COLUMNS - depth * LIST_INDENT_COLUMNS;
  const lines = source.lines.slice(index + 1, end);
  const tooDeep = lines.findIndex((line) => !leavesRoom(line, columns));
  if (tooDeep !== -1) {
    throw refusal(
      source,
      index + 1 + tooDeep,
      'has a line of code indented too deep to be cut within the width of the page',
    );
  }
  const code = lines.flatMap((line) => wrapped(line, columns)).join('\n');
  return { html: `<pre>${code}</pre>`, next: end + 1 };
}

/** Cuts a line of code into lines of at most a number of columns, each cut line ending with the wrap mark. */
export function wrapped(line: string, columns: number): string[] {
  if (!leavesRoom(line, columns)) {
    throw new RangeError(
      `A line of code indented by ${String(continuationOf(line).length)} spaces cannot be cut within ${String(columns)} columns.`,
    );
  }
  const room = roomOf(columns);
  const indent = continuationOf(line);
  const lines: string[] = [];
  let rest = line;
  while (rest.length > columns) {
    const cut = cutAt(rest, room);
    lines.push(
      `${escapeHtml(rest.slice(0, cut).trimEnd())} <span class="wrap-mark">${WRAP_MARK}</span>`,
    );
    rest = `${indent}${rest.slice(cut).trimStart()}`;
  }
  return [...lines, escapeHtml(rest)];
}

/** Gives the room a cut line of code has before its wrap mark. */
function roomOf(columns: number): number {
  return columns - WRAP_MARK.length - 1;
}

/** Gives the indent of the lines a line of code is cut into after its first: its own indent and a little more. */
function continuationOf(line: string): string {
  return `${LEADING_SPACES.exec(line)?.[0] ?? ''}${CONTINUATION_INDENT}`;
}

/** Tells whether a line of code can be cut within some columns: it fits, or its indent leaves more than half the room before the wrap mark, so that each cut moves on. */
function leavesRoom(line: string, columns: number): boolean {
  return (
    line.length <= columns || continuationOf(line).length < roomOf(columns) * SHORTEST_WORD_BREAK
  );
}

/** Gives where to cut a line within a room: after its last space there when it leaves at least half the room, otherwise at the room itself. */
function cutAt(line: string, room: number): number {
  const space = line.lastIndexOf(' ', room);
  return space >= room * SHORTEST_WORD_BREAK ? space + 1 : room;
}

/** Converts a table, its first row being the header. */
function tableAt(source: Lines, index: number, reading: Reading): Converted {
  const end = nextIndexWhere(source, index, (line) => !TABLE_ROW.test(line));
  const [header, separator, ...rows] = source.lines.slice(index, end);
  if (header === undefined || separator === undefined || !TABLE_SEPARATOR.test(separator)) {
    throw refusal(source, index, 'has a table without the line under its header');
  }
  const columns = cellsOf(header).length;
  /** Converts a row of the table into cells of a kind, refusing a row with another number of cells than the header. */
  const row = (line: string, at: number, cell: 'th' | 'td'): string => {
    const cells = cellsOf(line);
    if (cells.length !== columns) {
      throw refusal(
        source,
        at,
        `has a table row of ${String(cells.length)} cells instead of ${String(columns)}`,
      );
    }
    return `<tr>${cells.map((text) => `<${cell}>${inline(text, source, at, reading)}</${cell}>`).join('')}</tr>`;
  };
  const body = rows.map((line, at) => row(line, index + 2 + at, 'td')).join('');
  return {
    html: `<table><thead>${row(header, index, 'th')}</thead><tbody>${body}</tbody></table>`,
    next: end,
  };
}

/** Splits a row of a table into its trimmed cells. */
function cellsOf(line: string): string[] {
  return line
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.trim());
}

/** Gives the index of the first line after a given one that meets a condition, or the end of the run. */
function nextIndexWhere(source: Lines, index: number, ends: (line: string) => boolean): number {
  const found = source.lines.findIndex((line, at) => at > index && ends(line));
  return found === -1 ? source.lines.length : found;
}

/** Converts a list, numbered or not, each item holding blocks indented under its mark. */
function listAt(source: Lines, index: number, depth: number, reading: Reading): Converted {
  const ordered = ORDERED_ITEM.exec(lineAt(source, index));
  const items: string[] = [];
  let at = index;
  while (at < source.lines.length && isItemOfKind(lineAt(source, at), ordered !== null)) {
    const width = markWidth(lineAt(source, at));
    const end = itemEnd(source, at, width);
    const lines = source.lines.slice(at, end).map((line) => line.slice(width));
    items.push(
      `<li>${blocksOf({ lines, firstLine: source.firstLine + at }, depth + 1, reading)}</li>`,
    );
    at = end;
  }
  const tag = ordered === null ? 'ul' : 'ol';
  const start = ordered?.[1] === undefined || ordered[1] === '1' ? '' : ` start="${ordered[1]}"`;
  return { html: `<${tag}${start}>${items.join('')}</${tag}>`, next: at };
}

/** Gives the width of the mark that opens an item, its number and the dot and space after it for a numbered list. */
function markWidth(line: string): number {
  const number = ORDERED_ITEM.exec(line)?.[1];
  return number === undefined ? BULLET_MARK_WIDTH : number.length + ORDERED_MARK_TAIL.length;
}

/** Tells whether a line opens an item of a list of the given kind. */
function isItemOfKind(line: string, ordered: boolean): boolean {
  return ordered ? ORDERED_ITEM.test(line) : BULLET_ITEM.test(line);
}

/** Gives the line after an item: the first line past its own first line that is neither blank nor indented under its mark. */
function itemEnd(source: Lines, index: number, width: number): number {
  const indent = ' '.repeat(width);
  return nextIndexWhere(source, index, (line) => line.trim() !== '' && !line.startsWith(indent));
}

/** Converts a paragraph, its lines joined, which ends at a blank line or at a line that opens another block. */
function paragraphAt(source: Lines, index: number, reading: Reading): Converted {
  if (lineAt(source, index).startsWith(' ')) {
    throw refusal(source, index, 'is indented where no list holds it');
  }
  const end = nextIndexWhere(source, index, (line) => line.trim() === '' || opensBlock(line));
  const text = source.lines.slice(index, end).join(' ');
  return { html: `<p>${inline(text, source, index, reading)}</p>`, next: end };
}

/** Tells whether a line opens a block other than a paragraph. */
function opensBlock(line: string): boolean {
  return [FENCE, HEADING, TABLE_ROW, ORDERED_ITEM, BULLET_ITEM].some((pattern) =>
    pattern.test(line),
  );
}

/** Converts the text of a line into HTML: plain text, code, strong text and links, refusing anything else. */
function inline(text: string, source: Lines, index: number, reading: Reading): string {
  let html = '';
  let rest = text;
  while (rest !== '') {
    const read = inlineAt(rest, source, index, reading);
    html += read.html;
    rest = rest.slice(read.next);
  }
  return html;
}

/** Converts the inline form at the start of a text. */
function inlineAt(text: string, source: Lines, index: number, reading: Reading): Converted {
  const plain = PLAIN.exec(text);
  if (plain !== null) {
    return { html: escapeHtml(plain[0]), next: plain[0].length };
  }
  const code = CODE_SPAN.exec(text);
  if (code !== null) {
    return { html: `<code>${breakableCode(code[1] ?? '')}</code>`, next: code[0].length };
  }
  const strong = STRONG.exec(text);
  if (strong !== null) {
    return {
      html: `<strong>${inline(strong[1] ?? '', source, index, reading)}</strong>`,
      next: strong[0].length,
    };
  }
  const link = LINK.exec(text);
  if (link !== null) {
    return {
      html: linkOf(link[1] ?? '', link[2] ?? '', source, index, reading),
      next: link[0].length,
    };
  }
  throw refusal(source, index, `has text Tasklace cannot print, from “${text.slice(0, 1)}”`);
}

/** Converts a link: a link to a part of the guide followed by its page, a link to a web page followed by its address. */
function linkOf(
  text: string,
  target: string,
  source: Lines,
  index: number,
  reading: Reading,
): string {
  const content = inline(text, source, index, reading);
  const anchor = INTERNAL_LINK.exec(target)?.[1];
  if (anchor !== undefined) {
    reading.anchors.add(anchor);
    return `<a href="#${anchor}">${content}</a> <span class="page-ref">(page ${reading.pageOf(anchor)})</span>`;
  }
  if (!EXTERNAL_LINK.test(target)) {
    throw refusal(
      source,
      index,
      `links to “${target}”, which is neither a part of the guide nor an https:// page`,
    );
  }
  const shown = target.replace(/^https:\/\//, '').replace(/\/$/, '');
  return `<a href="${escapeHtml(target)}">${content}</a> <span class="url">(${escapeHtml(shown)})</span>`;
}

/** Escapes a piece of code and lets a line break after each underscore, so that a long name breaks between its words. */
function breakableCode(code: string): string {
  return escapeHtml(code).replaceAll('_', '_<wbr>');
}

/** Escapes the characters that HTML reads as markup, in text and in attributes written between double quotes. */
export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
