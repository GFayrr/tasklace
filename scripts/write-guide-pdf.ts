import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { app, BrowserWindow } from 'electron';
import { guideBody } from './guide-markdown.ts';
import { guidePageHtml, pageReferences, TEXT_WIDTH_POINTS } from './guide-page.ts';
import {
  guidePdfProblems,
  overflowProblems,
  printWithPages,
  readPrintedGuide,
} from './guide-pdf-check.ts';
import { relayGuideName, releaseVersionOf } from './release-files.ts';

const ROOT = join(import.meta.dirname, '..');
const GUIDE = join(ROOT, 'docs', 'working-remotely.md');
const ICON = join(ROOT, 'build', 'icons', 'tasklace.svg');
const FONTS = join(ROOT, 'src', 'renderer', 'public', 'fonts');
const FONT_FILES = ['jost-print-400.ttf', 'jost-print-500.ttf', 'jost-print-600.ttf'];
const OUTPUT_FOLDER = join(ROOT, 'dist');
const XML_DECLARATION = /^<\?xml[^>]*>\s*/;
const MEASURING_WINDOW_WIDTH = 1200;
const MEASURE_TOLERANCE_PIXELS = 0.5;
const SHOWN_TEXT_LENGTH = 60;
const MEASURE_OVERFLOW = `(async () => {
  await document.fonts.ready;
  document.body.style.width = '${String(TEXT_WIDTH_POINTS)}pt';
  const limit = document.body.getBoundingClientRect().right + ${String(MEASURE_TOLERANCE_PIXELS)};
  return [...document.body.querySelectorAll('*')]
    .filter((element) => element.getBoundingClientRect().right > limit || element.scrollWidth > element.clientWidth + ${String(MEASURE_TOLERANCE_PIXELS)})
    .map((element) => element.tagName.toLowerCase() + ': ' + (element.textContent ?? '').trim().slice(0, ${String(SHOWN_TEXT_LENGTH)}));
})()`;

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

/** Lays the printed guide out at the width of its text in a second hidden window, the only one that runs a script, and lists the parts wider than that width. */
async function partsWiderThanPage(window: BrowserWindow, folder: string): Promise<string[]> {
  await window.loadFile(join(folder, 'guide.html'));
  const found: unknown = await window.webContents.executeJavaScript(MEASURE_OVERFLOW);
  if (!Array.isArray(found) || !found.every((part) => typeof part === 'string')) {
    throw new Error('Measuring the width of the printed guide gave no list of parts.');
  }
  return found;
}

/** Gives the date of the last commit as year, month and day, so that the same commit always prints the same guide. */
async function commitDate(): Promise<string> {
  const { stdout } = await promisify(execFile)('git', ['log', '-1', '--format=%cs'], { cwd: ROOT });
  return stdout.trim();
}

/** Gives the version of Tasklace written in package.json. */
async function packageVersion(): Promise<string> {
  const packageFile: unknown = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
  const release = releaseVersionOf(`v${String(Reflect.get(Object(packageFile), 'version'))}`);
  if (release === null) {
    throw new Error('The version in package.json cannot be read.');
  }
  return release.version;
}

/** Prints the guide twice in hidden windows left open until the application quits, checks that no part moved, that nothing is wider than the page and that the PDF holds the whole guide, then writes it. */
async function writeGuidePdf(folder: string): Promise<void> {
  const markdown = await readFile(GUIDE, 'utf8');
  const version = await packageVersion();
  const date = await commitDate();
  const icon = (await readFile(ICON, 'utf8')).replace(XML_DECLARATION, '');
  const printing = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, javascript: false },
  });
  const measuring = new BrowserWindow({
    show: false,
    width: MEASURING_WINDOW_WIDTH,
    webPreferences: { sandbox: true, contextIsolation: true },
  });
  await Promise.all(FONT_FILES.map((font) => copyFile(join(FONTS, font), join(folder, font))));
  const headings = guideBody(markdown, pageReferences(null)).headings;
  const pdf = await printWithPages(
    (pages) => print(printing, folder, guidePageHtml({ markdown, version, date, icon, pages })),
    headings,
  );
  const problems = [
    ...overflowProblems(await partsWiderThanPage(measuring, folder)),
    ...guidePdfProblems(pdf, { markdown, version, date }),
  ];
  if (problems.length > 0) {
    throw new Error(problems.join('\n'));
  }
  await mkdir(OUTPUT_FOLDER, { recursive: true });
  const output = join(OUTPUT_FOLDER, relayGuideName(version));
  await writeFile(output, pdf);
  console.log(`Wrote ${output}: ${String(readPrintedGuide(pdf).pageCount)} pages.`);
}

/** Writes the guide in a temporary folder removed afterwards, a failure to remove it being reported without hiding a failure of the writing. */
async function writeInTemporaryFolder(): Promise<void> {
  const folder = await mkdtemp(join(tmpdir(), 'tasklace-guide-'));
  try {
    await writeGuidePdf(folder);
  } catch (error) {
    await rm(folder, { recursive: true, force: true }).catch((removal: unknown) => {
      console.error(`The temporary folder ${folder} could not be removed:`, removal);
    });
    throw error;
  }
  await rm(folder, { recursive: true, force: true });
}

app
  .whenReady()
  .then(writeInTemporaryFolder)
  .then(() => {
    app.quit();
  })
  .catch((error: unknown) => {
    console.error(error);
    app.exit(1);
  });
