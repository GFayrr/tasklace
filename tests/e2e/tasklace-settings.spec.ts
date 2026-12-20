import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { customTheme, PASTEL_COLORS, themeText } from '../../src/core/testing/custom-themes';
import { GRAPHITE } from '../../src/core/theme/graphite';
import { closeDiscarding, expectStarted, launchApplication } from './application';
import { answerDialogs } from './dialogs';
import { picture } from './pictures';

const NIGHT = { ...GRAPHITE, background: '#101220' };

let userData: string;
let application: ElectronApplication;
let page: Page;

test.beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), 'tasklace-e2e-settings-'));
  await launch();
});

test.afterEach(async () => {
  await closeDiscarding(application, page);
  await rm(userData, { recursive: true, force: true });
});

/** Launches the application on the user data folder of the test and waits until its interface runs. */
async function launch(): Promise<void> {
  application = await launchApplication(userData);
  page = await application.firstWindow();
  await page.setViewportSize({ width: 1440, height: 800 });
  await expectStarted(page);
}

/** Writes the day of a moment in the time zone of this computer, as the main process notes the day of a check. */
function localDay(moment: Date): string {
  const month = String(moment.getMonth() + 1).padStart(2, '0');
  return `${String(moment.getFullYear())}-${month}-${String(moment.getDate()).padStart(2, '0')}`;
}

/** Makes the main process answer the next requests for releases with a body, or fail to reach GitHub, instead of asking GitHub. */
async function answerReleasesWith(body: string | null): Promise<void> {
  await application.evaluate(({ net }, answer) => {
    net.fetch = () =>
      answer === null
        ? Promise.reject(new TypeError('fetch failed'))
        : Promise.resolve(new Response(answer));
  }, body);
}

test('shows the version and keeps the choice about new versions on this computer, across a restart', async () => {
  const version = await application.evaluate(({ app }) => app.getVersion());
  await expect(page.locator('.welcome .footer')).toHaveText(
    new RegExp(`^\\s*Tasklace ${version.replaceAll('.', '\\.')}\\s*Tasklace settings\\s*$`),
  );
  await page.getByRole('button', { name: 'Tasklace settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Tasklace settings' });
  const check = settings.getByRole('switch', { name: 'Check for new versions' });
  await expect(check).toHaveAttribute('aria-checked', 'true');
  await check.click();
  await expect(check).toHaveAttribute('aria-checked', 'false');
  await expect(settings.getByRole('status')).toHaveText(
    'Tasklace does not check for new versions. You can still use “Check now”.',
  );
  expect(JSON.parse(await readFile(join(userData, 'update-check.json'), 'utf8'))).toEqual({
    version: 1,
    settings: { checkForNewVersions: false, lastCheckedOn: null },
  });
  await settings.getByRole('button', { name: 'Done' }).click();
  await expect(settings).toBeHidden();
  await closeDiscarding(application, page);
  await launch();
  await page.getByRole('button', { name: 'Tasklace settings' }).click();
  await expect(
    page
      .getByRole('dialog', { name: 'Tasklace settings' })
      .getByRole('switch', { name: 'Check for new versions' }),
  ).toHaveAttribute('aria-checked', 'false');
});

test('checks now from the menu of the toolbar, telling of a newer version, then of a check that could not run', async () => {
  await page.getByRole('button', { name: /New project/ }).click();
  await page.getByRole('button', { name: 'Tasklace', exact: true }).click();
  await page.getByRole('menuitem', { name: /Tasklace settings…/ }).click();
  const settings = page.getByRole('dialog', { name: 'Tasklace settings' });
  const before = localDay(new Date());
  await answerReleasesWith(
    JSON.stringify([{ tag_name: 'v99.0.0', draft: false, prerelease: false }]),
  );
  await settings.getByRole('button', { name: 'Check now' }).click();
  await expect(settings.getByRole('status')).toHaveText(
    /Tasklace 99\.0\.0 is available\.\s*Open the release page/,
  );
  await answerReleasesWith(null);
  await settings.getByRole('button', { name: 'Check now' }).click();
  await expect(settings.getByRole('status')).toHaveText(
    'Tasklace could not find out which version is the latest. Try again later.',
  );
  const stored: unknown = JSON.parse(await readFile(join(userData, 'update-check.json'), 'utf8'));
  const after = localDay(new Date());
  expect([before, after]).toContain(
    Reflect.get(Object(Reflect.get(Object(stored), 'settings')), 'lastCheckedOn'),
  );
  expect(stored).toEqual({
    version: 1,
    settings: {
      checkForNewVersions: true,
      lastCheckedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    },
  });
});

/** Reads the background the page shows, the scheme of the fields the system draws and the source of the theme of the main process. */
async function shownTheme(): Promise<readonly [string, string, string]> {
  const [background, scheme] = await page.evaluate(() => {
    const style = getComputedStyle(document.body);
    return [style.backgroundColor, document.documentElement.style.colorScheme];
  });
  const source = await application.evaluate(({ nativeTheme }) => nativeTheme.themeSource);
  return [background, scheme, source];
}

test('shows the dark theme as soon as it is chosen, the window included, and keeps it across a restart', async () => {
  expect(await shownTheme()).toEqual(['rgb(247, 246, 243)', 'light', 'light']);
  await page.getByRole('button', { name: 'Tasklace settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Tasklace settings' });
  const themes = settings.getByRole('radiogroup', { name: 'Appearance' });
  await expect(themes.getByRole('radio', { name: /Sand & Graphite/ })).toBeChecked();
  await themes.getByRole('radio', { name: /^Graphite/ }).check();
  await expect.poll(shownTheme).toEqual(['rgb(27, 26, 24)', 'dark', 'dark']);
  expect(JSON.parse(await readFile(join(userData, 'appearance.json'), 'utf8'))).toEqual({
    version: 1,
    theme: { kind: 'official', theme: 'graphite' },
  });
  await settings.getByRole('button', { name: 'Done' }).click();
  await closeDiscarding(application, page);
  await launch();
  expect(await shownTheme()).toEqual(['rgb(27, 26, 24)', 'dark', 'dark']);
  expect(
    await application.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().map((window) => window.getBackgroundColor()),
    ),
  ).toEqual(['#1B1A18']);
  await page.getByRole('button', { name: 'Tasklace settings' }).click();
  await page
    .getByRole('dialog', { name: 'Tasklace settings' })
    .getByRole('radio', { name: /Same as the system/ })
    .check();
  await expect.poll(async () => (await shownTheme())[2]).toBe('system');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect
    .poll(async () => (await shownTheme()).slice(0, 2))
    .toEqual(['rgb(27, 26, 24)', 'dark']);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect
    .poll(async () => (await shownTheme()).slice(0, 2))
    .toEqual(['rgb(247, 246, 243)', 'light']);
});

test('adds a custom theme, warns when its colors are too close, keeps it across a restart and gives way once its file is gone', async () => {
  const given = join(userData, 'pastel.tasklace-theme');
  const harbour = customTheme('harbour.tasklace-theme', 'Harbour', NIGHT);
  const themesFolder = join(userData, 'themes');
  await writeFile(given, themeText('Pastel', PASTEL_COLORS));
  await page.getByRole('button', { name: 'Tasklace settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Tasklace settings' });
  await answerDialogs(application, { open: given });
  await settings.getByRole('button', { name: 'Add a theme…' }).click();
  const question = page.getByRole('dialog', { name: '“Pastel” was added' });
  await expect(question.getByRole('listitem').first()).toHaveText(
    'Secondary text on background: 3:1, at least 4.5:1',
  );
  await picture(page, 'theme-warning');
  await expect.poll(async () => (await shownTheme())[0]).toBe('rgb(255, 248, 242)');
  await question.getByRole('button', { name: 'Go back to the previous theme' }).click();
  await expect.poll(async () => (await shownTheme())[0]).toBe('rgb(247, 246, 243)');
  await writeFile(given, 'not a theme');
  await settings.getByRole('button', { name: 'Add a theme…' }).click();
  await expect(settings.getByRole('alert')).toHaveText(
    '“pastel.tasklace-theme” cannot be used. It is not valid JSON. Look for a missing or extra comma or quotation mark.',
  );
  expect(await readdir(themesFolder)).toEqual(['pastel.tasklace-theme']);

  await writeFile(join(themesFolder, harbour.fileName), themeText(harbour.name, NIGHT));
  await settings.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Tasklace settings' }).click();
  await settings.getByRole('radio', { name: /Harbour/ }).check();
  await expect.poll(shownTheme).toEqual(['rgb(16, 18, 32)', 'dark', 'dark']);
  await picture(page, 'theme-cards');
  await settings.getByRole('radio', { name: /Pastel/ }).check();
  const hardToRead = page.getByRole('dialog', { name: '“Pastel” is hard to read' });
  await expect(hardToRead).toBeVisible();
  await hardToRead.getByRole('button', { name: 'Keep this theme' }).click();
  await expect(hardToRead).toBeHidden();
  await picture(page, 'theme-hard-to-read');
  await settings.getByRole('radio', { name: /Harbour/ }).check();
  await expect.poll(shownTheme).toEqual(['rgb(16, 18, 32)', 'dark', 'dark']);
  await settings.getByRole('button', { name: 'Done' }).click();
  await closeDiscarding(application, page);
  await launch();
  expect(await shownTheme()).toEqual(['rgb(16, 18, 32)', 'dark', 'dark']);
  expect(
    await application.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().map((window) => window.getBackgroundColor()),
    ),
  ).toEqual([NIGHT.background]);

  await closeDiscarding(application, page);
  await writeFile(join(themesFolder, harbour.fileName), '{');
  await launch();
  expect(await shownTheme()).toEqual(['rgb(247, 246, 243)', 'light', 'light']);
  await expect(page.getByText(/cannot be used for now.*Your choice is kept\./)).toBeVisible();
  await closeDiscarding(application, page);
  await writeFile(join(themesFolder, harbour.fileName), themeText(harbour.name, NIGHT));
  await launch();
  expect(await shownTheme()).toEqual(['rgb(16, 18, 32)', 'dark', 'dark']);

  await closeDiscarding(application, page);
  await rm(join(themesFolder, harbour.fileName));
  await launch();
  expect(await shownTheme()).toEqual(['rgb(247, 246, 243)', 'light', 'light']);
  await expect(page.getByText(/“harbour\.tasklace-theme” of your theme is gone/)).toBeVisible();
});

test('removes a custom theme to the trash of the system and opens the themes folder', async () => {
  const themesFolder = join(userData, 'themes');
  await application.evaluate(({ shell }) => {
    const asked: string[][] = [];
    Object.assign(globalThis, { askedOfSystem: asked });
    shell.trashItem = (path) => {
      asked.push(['trash', path]);
      return Promise.resolve();
    };
    shell.openPath = (path) => {
      asked.push(['open', path]);
      return Promise.resolve('');
    };
  });
  await page.getByRole('button', { name: 'Tasklace settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Tasklace settings' });
  await settings.getByRole('button', { name: 'Open the themes folder' }).click();
  await expect.poll(() => readdir(userData)).toContain('themes');
  await writeFile(join(themesFolder, 'harbour.tasklace-theme'), themeText('Harbour'));
  await settings.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Tasklace settings' }).click();
  await settings
    .getByRole('button', { name: 'Remove the theme “Harbour” of harbour.tasklace-theme' })
    .click();
  await expect
    .poll(() => application.evaluate(() => Reflect.get(globalThis, 'askedOfSystem') as unknown))
    .toEqual([
      ['open', themesFolder],
      ['trash', join(themesFolder, 'harbour.tasklace-theme')],
    ]);
});
