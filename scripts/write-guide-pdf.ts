import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { app, BrowserWindow } from 'electron';
import { guideBody, type PageOf } from './guide-markdown.ts';
import { guidePageHtml, pageOf, UNKNOWN_PAGE } from './guide-page.ts';
import { guidePdfProblems, pagesOfHeadings, readPrintedGuide } from './guide-pdf-check.ts';
import { relayGuideName, releaseVersionOf } from './release-files.ts';

const ROOT = join(import.meta.dirname, '..');
const GUIDE = join(ROOT, 'docs', 'working-remotely.md');
const ICON = join(ROOT, 'build', 'icons', 'tasklace.svg');
const FONTS = join(ROOT, 'src', 'renderer', 'public', 'fonts');
const FONT_FILES = ['jost-print-400.ttf', 'jost-print-500.ttf', 'jost-print-600.ttf'];
const OUTPUT_FOLDER = join(ROOT, 'dist');
const XML_DECLARATION = /^<\?xml[^>]*>\s*/;

/** Prints a page of HTML kept in a folder to a PDF in a hidden window, with the outline of its headings. */
async function print(window: BrowserWindow, folder: string, html: string): Promise<Buffer> {
  await writeFile(join(folder, 'guide.html'), html);
  await window.loadFile(join(folder, 'guide.html'));
  return window.webContents.printToPDF({
    preferCSSPageSize: true,
    printBackground: true,
    generateDocumentOutline: true,
    generateTaggedPDF: true,
  });
}

/** Gives the date of the last commit as year, month and day, so that the same commit always prints the same guide. */
async function commitDate(): Promise<string> {
  const { stdout } = await promisify(execFile)('git', ['log', '-1', '--format=%cs'], { cwd: ROOT });
  return stdout.trim();
}

/** Prints the guide twice in one hidden window left open until the application quits, the second time with the pages of its parts found in the first, then checks the PDF and writes it. */
async function writeGuidePdf(): Promise<void> {
  const markdown = await readFile(GUIDE, 'utf8');
  const packageFile: unknown = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
  const release = releaseVersionOf(`v${String(Reflect.get(Object(packageFile), 'version'))}`);
  if (release === null) {
    throw new Error('The version in package.json cannot be read.');
  }
  const { version } = release;
  const date = await commitDate();
  const icon = (await readFile(ICON, 'utf8')).replace(XML_DECLARATION, '');
  const folder = await mkdtemp(join(tmpdir(), 'tasklace-guide-'));
  const window = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, javascript: false },
  });
  try {
    await Promise.all(FONT_FILES.map((font) => copyFile(join(FONTS, font), join(folder, font))));
    /** Prints the guide with the page of each part given by a function. */
    const printWith = async (
      pages: ReadonlyMap<string, number> | null,
      pageOfPart: PageOf,
    ): Promise<Buffer> => {
      const body = guideBody(markdown, pageOfPart);
      return print(window, folder, guidePageHtml({ body, version: version, date, icon, pages }));
    };
    const draft = await printWith(null, () => UNKNOWN_PAGE);
    const headings = guideBody(markdown, () => UNKNOWN_PAGE).headings;
    const pages = pagesOfHeadings(headings, readPrintedGuide(draft));
    const pdf = await printWith(pages, (id) => String(pageOf(pages, id)));
    const final = pagesOfHeadings(headings, readPrintedGuide(pdf));
    if ([...final].some(([id, page]) => pages.get(id) !== page)) {
      throw new Error(
        'Writing the page numbers of the guide moved some of its parts to another page.',
      );
    }
    const problems = guidePdfProblems(pdf, markdown, version);
    if (problems.length > 0) {
      throw new Error(problems.join('\n'));
    }
    await mkdir(OUTPUT_FOLDER, { recursive: true });
    const output = join(OUTPUT_FOLDER, relayGuideName(version));
    await writeFile(output, pdf);
    console.log(`Wrote ${output}: ${String(readPrintedGuide(pdf).pageCount)} pages.`);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

app
  .whenReady()
  .then(writeGuidePdf)
  .then(() => {
    app.quit();
  })
  .catch((error: unknown) => {
    console.error(error);
    app.exit(1);
  });
