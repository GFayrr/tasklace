import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { ipcMain as electronIpcMain } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { customTheme, themeText } from '../../core/testing/custom-themes';
import { GRAPHITE } from '../../core/theme/graphite';
import { SAND_GRAPHITE } from '../../core/theme/sand-graphite';
import { IPC_CHANNELS } from '../../preload/bridge-contract';
import type { FakeIpcMain } from '../testing/fake-electron';
import {
  readAppearance,
  registerAppearanceHandlers,
  themeSourceOf,
  type ThemeSource,
} from './appearance-service';

const system = vi.hoisted(() => ({
  window: null as object | null,
  chosen: { canceled: true, filePaths: [] as string[] },
  answer: null as Promise<unknown> | null,
  asked: [] as unknown[][],
}));

vi.mock('electron', async () => {
  const fakes = await import('../testing/fake-electron');
  return {
    ipcMain: new fakes.FakeIpcMain(),
    BrowserWindow: { fromWebContents: () => system.window },
    dialog: {
      showOpenDialog: (...values: unknown[]) => {
        system.asked.push(values);
        return system.answer ?? Promise.resolve(system.chosen);
      },
    },
  };
});

const ipcMain = electronIpcMain as unknown as FakeIpcMain;
const SENDER = { name: 'asking' };
const DEFAULT = { kind: 'official', theme: 'sand-graphite' };
const HARBOUR_FILE = 'harbour.tasklace-theme';
const HARBOUR = customTheme(HARBOUR_FILE, 'Harbour');
const HARBOUR_CHOICE = { kind: 'custom', file: HARBOUR_FILE };
const DIALOG_OPTIONS = {
  properties: ['openFile'],
  filters: [{ name: 'Tasklace themes', extensions: ['tasklace-theme'] }],
};
const OTHER = {
  name: 'other',
  sent: [] as unknown[][],
  send: (...values: unknown[]) => void OTHER.sent.push(values),
};

let folder = '';
let storePath = '';
let themesFolder = '';
let sources: ThemeSource[] = [];
let asked: unknown[] = [];
let trash: string[] = [];
let trashProblem: Error | null = null;
let opened: string[] = [];
let openProblem = '';

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'tasklace-appearance-service-'));
  storePath = join(folder, 'appearance.json');
  themesFolder = join(folder, 'themes');
  sources = [];
  asked = [];
  trash = [];
  trashProblem = null;
  opened = [];
  openProblem = '';
  OTHER.sent = [];
  system.window = null;
  system.answer = null;
  system.asked = [];
  system.chosen = { canceled: true, filePaths: [] };
  ipcMain.handlers.clear();
  registerAppearanceHandlers({
    assertTrusted: () => undefined,
    storePath,
    themesFolder,
    setThemeSource: (source) => {
      sources.push(source);
    },
    otherPages: (sender) => {
      asked.push(sender);
      return [OTHER as never];
    },
    moveToTrash: async (path) => {
      if (trashProblem !== null) {
        throw trashProblem;
      }
      trash.push(path);
      await rm(path);
    },
    openFolder: (path) => {
      opened.push(path);
      return Promise.resolve(openProblem);
    },
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(folder, { recursive: true, force: true });
});

/** Asks a channel as the page would. */
async function ask(channel: string, ...values: unknown[]): Promise<unknown> {
  return await Promise.resolve(ipcMain.invoke(channel, { sender: SENDER }, ...values));
}

/** Describes the appearance with the fields most tests leave as they are. */
function appearanceWith(changes: object = {}): object {
  return {
    choice: DEFAULT,
    customThemes: [],
    refusedThemes: [],
    unreadThemes: 0,
    lostTheme: null,
    isFolderUnread: false,
    isChoiceUnread: false,
    ...changes,
  };
}

/** Puts a theme straight into the folder of themes, as a user would. */
async function putTheme(name: string, text: string): Promise<void> {
  await mkdir(themesFolder, { recursive: true });
  await writeFile(join(themesFolder, name), text);
}

/** Reads the choice kept on this computer. */
async function storedChoice(): Promise<unknown> {
  return JSON.parse(await readFile(storePath, 'utf8'));
}

describe('themeSourceOf', () => {
  it('asks the system for light, dark or its own preference, a custom theme by its background', () => {
    const light = customTheme('light.tasklace-theme', 'Light', SAND_GRAPHITE);
    const themes = [HARBOUR, light];
    expect(themeSourceOf({ kind: 'official', theme: 'sand-graphite' }, [])).toBe('light');
    expect(themeSourceOf({ kind: 'official', theme: 'graphite' }, [])).toBe('dark');
    expect(themeSourceOf({ kind: 'system' }, [])).toBe('system');
    expect(themeSourceOf({ kind: 'custom', file: HARBOUR.fileName }, themes)).toBe('dark');
    expect(themeSourceOf({ kind: 'custom', file: light.fileName }, themes)).toBe('light');
  });
});

describe('the theme chosen', () => {
  it('is Sand & Graphite until one is chosen', async () => {
    expect(await ask(IPC_CHANNELS.appearance)).toEqual({ ok: true, value: appearanceWith() });
    expect(sources).toEqual(['light']);
  });

  it('is kept, given to the system and told to the other windows', async () => {
    const dark = { kind: 'official', theme: 'graphite' };
    const shown = appearanceWith({ choice: dark });
    expect(await ask(IPC_CHANNELS.setThemeChoice, dark)).toEqual({ ok: true, value: shown });
    expect(await storedChoice()).toEqual({ version: 1, theme: dark });
    expect(sources).toEqual(['dark']);
    expect(asked).toEqual([SENDER]);
    expect(OTHER.sent).toEqual([[IPC_CHANNELS.appearanceChanged, shown]]);
    expect(await ask(IPC_CHANNELS.appearance)).toEqual({ ok: true, value: shown });
  });

  it('is never a value that is not a choice of a theme', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const wrong = { kind: 'official', theme: 'night' };
    expect(await ask(IPC_CHANNELS.setThemeChoice, wrong)).toEqual({
      ok: false,
      error: { code: 'TASK_FAILED' },
    });
    expect(error.mock.calls).toEqual([
      ['The page asked for a theme that is not a choice of a theme:', wrong],
    ]);
    expect([sources, OTHER.sent]).toEqual([[], []]);
  });

  it('may be a theme put into the folder, read again each time', async () => {
    await putTheme(HARBOUR_FILE, themeText('Harbour'));
    const shown = appearanceWith({ choice: HARBOUR_CHOICE, customThemes: [HARBOUR] });
    expect(await ask(IPC_CHANNELS.setThemeChoice, HARBOUR_CHOICE)).toEqual({
      ok: true,
      value: shown,
    });
    await putTheme(HARBOUR_FILE, themeText('Harbour', SAND_GRAPHITE));
    expect(await ask(IPC_CHANNELS.appearance)).toEqual({
      ok: true,
      value: { ...shown, customThemes: [{ ...HARBOUR, colors: SAND_GRAPHITE }] },
    });
    expect(sources).toEqual(['dark', 'light']);
  });

  it('is never a custom theme that cannot be used', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await putTheme(HARBOUR_FILE, '{}');
    expect(await ask(IPC_CHANNELS.setThemeChoice, HARBOUR_CHOICE)).toEqual({
      ok: false,
      error: { code: 'READ_FAILED' },
    });
    expect(error.mock.calls).toEqual([
      ['The theme harbour.tasklace-theme cannot be used (NOT_A_THEME), so it was not chosen.'],
    ]);
    await expect(storedChoice()).rejects.toThrow('ENOENT');
  });

  it('gives way to Sand & Graphite once its file is gone, which is told to the page only once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await putTheme(HARBOUR_FILE, themeText('Harbour'));
    await ask(IPC_CHANNELS.setThemeChoice, HARBOUR_CHOICE);
    await rm(join(themesFolder, HARBOUR_FILE));
    const places = { storePath, themesFolder };
    expect(await readAppearance(places)).toEqual(
      appearanceWith({ lostTheme: { file: HARBOUR_FILE, isChoiceKept: false } }),
    );
    expect(await ask(IPC_CHANNELS.appearance)).toEqual({
      ok: true,
      value: appearanceWith({ lostTheme: { file: HARBOUR_FILE, isChoiceKept: false } }),
    });
    expect(await storedChoice()).toEqual({ version: 1, theme: DEFAULT });
    expect(await ask(IPC_CHANNELS.appearance)).toEqual({ ok: true, value: appearanceWith() });
    expect(sources).toEqual(['dark', 'light', 'light']);
    expect(warn.mock.calls).toEqual([
      [
        'The theme harbour.tasklace-theme cannot be shown (MISSING), so Tasklace shows its default theme.',
      ],
    ]);
  });
});

describe('a chosen theme that cannot be used for now', () => {
  const KEPT = { file: HARBOUR_FILE, isChoiceKept: true };

  it('gives way to Sand & Graphite while its file is wrong, and comes back once it is put right', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await putTheme(HARBOUR_FILE, themeText('Harbour'));
    await ask(IPC_CHANNELS.setThemeChoice, HARBOUR_CHOICE);
    await putTheme(HARBOUR_FILE, '{');
    const lost = {
      ok: true,
      value: appearanceWith({
        choice: HARBOUR_CHOICE,
        refusedThemes: [{ fileName: HARBOUR_FILE, issue: { code: 'NOT_JSON' } }],
        lostTheme: KEPT,
      }),
    };
    expect(await ask(IPC_CHANNELS.appearance)).toEqual(lost);
    expect(await ask(IPC_CHANNELS.appearance)).toEqual(lost);
    expect(await storedChoice()).toEqual({ version: 1, theme: HARBOUR_CHOICE });
    await putTheme(HARBOUR_FILE, themeText('Harbour'));
    expect(await ask(IPC_CHANNELS.appearance)).toEqual({
      ok: true,
      value: appearanceWith({ choice: HARBOUR_CHOICE, customThemes: [HARBOUR] }),
    });
    expect(sources).toEqual(['dark', 'light', 'light', 'dark']);
    const message =
      'The theme harbour.tasklace-theme cannot be shown (NOT_JSON), so Tasklace shows its default theme.';
    expect(warn.mock.calls).toEqual([[message], [message]]);
  });

  it('comes back too once the folder of themes can be read again', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await putTheme(HARBOUR_FILE, themeText('Harbour'));
    await ask(IPC_CHANNELS.setThemeChoice, HARBOUR_CHOICE);
    const aside = join(folder, 'aside');
    await rename(themesFolder, aside);
    await writeFile(themesFolder, 'a file in its place');
    expect(await ask(IPC_CHANNELS.appearance)).toEqual({
      ok: true,
      value: appearanceWith({ choice: HARBOUR_CHOICE, lostTheme: KEPT, isFolderUnread: true }),
    });
    await rm(themesFolder);
    await rename(aside, themesFolder);
    expect(await ask(IPC_CHANNELS.appearance)).toEqual({
      ok: true,
      value: appearanceWith({ choice: HARBOUR_CHOICE, customThemes: [HARBOUR] }),
    });
    expect(warn.mock.calls).toEqual([
      [
        'The theme harbour.tasklace-theme cannot be shown (FOLDER_UNREAD), so Tasklace shows its default theme.',
      ],
    ]);
    expect(error.mock.calls).toEqual([
      ['The folder of themes could not be read:', expect.objectContaining({ code: 'ENOTDIR' })],
    ]);
  });

  it('stays the choice when another theme is removed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await putTheme(HARBOUR_FILE, themeText('Harbour'));
    await putTheme('other.tasklace-theme', themeText('Other'));
    await ask(IPC_CHANNELS.setThemeChoice, HARBOUR_CHOICE);
    await putTheme(HARBOUR_FILE, '{');
    const refusedThemes = [{ fileName: HARBOUR_FILE, issue: { code: 'NOT_JSON' } }];
    const shown = appearanceWith({ choice: HARBOUR_CHOICE, refusedThemes, lostTheme: KEPT });
    expect(await ask(IPC_CHANNELS.removeTheme, 'other.tasklace-theme')).toEqual({
      ok: true,
      value: shown,
    });
    expect(await storedChoice()).toEqual({ version: 1, theme: HARBOUR_CHOICE });
    expect(OTHER.sent.at(-1)).toEqual([IPC_CHANNELS.appearanceChanged, shown]);
  });
});

describe('several requests at once', () => {
  it('add two themes of the same file name one after the other, losing none', async () => {
    const paths = ['first', 'second'].map((name) => join(folder, name, HARBOUR_FILE));
    for (const path of paths) {
      await mkdir(dirname(path));
      await writeFile(path, themeText(basename(dirname(path))));
    }
    const adding = paths.map((path) => {
      system.chosen = { canceled: false, filePaths: [path] };
      return ask(IPC_CHANNELS.addTheme);
    });
    await Promise.all(adding);
    expect(await readdir(themesFolder)).toEqual(['harbour 2.tasklace-theme', HARBOUR_FILE]);
  });

  it('still answer while the user has not chosen a file', async () => {
    const answer = Promise.withResolvers<unknown>();
    system.answer = answer.promise;
    const adding = ask(IPC_CHANNELS.addTheme);
    expect(await ask(IPC_CHANNELS.appearance)).toEqual({ ok: true, value: appearanceWith() });
    answer.resolve({ canceled: true, filePaths: [] });
    expect(await adding).toEqual({ ok: false, error: { code: 'CANCELLED' } });
  });
});

describe('adding a theme', () => {
  it('does nothing when the user chooses no file', async () => {
    expect(await ask(IPC_CHANNELS.addTheme)).toEqual({ ok: false, error: { code: 'CANCELLED' } });
    system.chosen = { canceled: false, filePaths: [] };
    expect(await ask(IPC_CHANNELS.addTheme)).toEqual({ ok: false, error: { code: 'CANCELLED' } });
    expect(system.asked).toEqual([[DIALOG_OPTIONS], [DIALOG_OPTIONS]]);
  });

  it('copies the file chosen over the window and shows it at once', async () => {
    const path = join(folder, HARBOUR_FILE);
    await writeFile(path, themeText('Harbour'));
    system.window = { name: 'window' };
    system.chosen = { canceled: false, filePaths: [path] };
    const shown = appearanceWith({ choice: HARBOUR_CHOICE, customThemes: [HARBOUR] });
    expect(await ask(IPC_CHANNELS.addTheme)).toEqual({
      ok: true,
      value: { kind: 'added', file: HARBOUR_FILE, appearance: shown },
    });
    expect(system.asked).toEqual([[system.window, DIALOG_OPTIONS]]);
    expect(await readdir(themesFolder)).toEqual([HARBOUR_FILE]);
    expect(await storedChoice()).toEqual({ version: 1, theme: HARBOUR_CHOICE });
    expect(OTHER.sent).toEqual([[IPC_CHANNELS.appearanceChanged, shown]]);
    expect(sources).toEqual(['dark']);
  });

  it('refuses a file that is no theme, changing nothing', async () => {
    const path = join(folder, 'a.tasklace-theme');
    await writeFile(path, themeText('A', { ...GRAPHITE, shadow: '#000000' }));
    system.chosen = { canceled: false, filePaths: [path] };
    expect(await ask(IPC_CHANNELS.addTheme)).toEqual({
      ok: true,
      value: {
        kind: 'refused',
        refused: { fileName: 'a.tasklace-theme', issue: { code: 'UNKNOWN_KEY', key: 'shadow' } },
      },
    });
    expect([sources, OTHER.sent]).toEqual([[], []]);
  });
});

describe('removing a theme', () => {
  it('moves the theme chosen to the trash, Sand & Graphite taking its place', async () => {
    await putTheme(HARBOUR_FILE, themeText('Harbour'));
    await ask(IPC_CHANNELS.setThemeChoice, HARBOUR_CHOICE);
    expect(await ask(IPC_CHANNELS.removeTheme, HARBOUR_FILE)).toEqual({
      ok: true,
      value: appearanceWith(),
    });
    expect(trash).toEqual([join(themesFolder, HARBOUR_FILE)]);
    expect(await storedChoice()).toEqual({ version: 1, theme: DEFAULT });
  });

  it('keeps the theme chosen when another is removed', async () => {
    await putTheme(HARBOUR_FILE, themeText('Harbour'));
    await putTheme('other.tasklace-theme', themeText('Other'));
    await ask(IPC_CHANNELS.setThemeChoice, HARBOUR_CHOICE);
    expect(await ask(IPC_CHANNELS.removeTheme, 'other.tasklace-theme')).toEqual({
      ok: true,
      value: appearanceWith({ choice: HARBOUR_CHOICE, customThemes: [HARBOUR] }),
    });
  });

  it('tells that the file of the theme chosen is gone when another is removed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await putTheme(HARBOUR_FILE, themeText('Harbour'));
    await putTheme('other.tasklace-theme', themeText('Other'));
    await ask(IPC_CHANNELS.setThemeChoice, HARBOUR_CHOICE);
    await rm(join(themesFolder, HARBOUR_FILE));
    expect(await ask(IPC_CHANNELS.removeTheme, 'other.tasklace-theme')).toEqual({
      ok: true,
      value: appearanceWith({ lostTheme: { file: HARBOUR_FILE, isChoiceKept: false } }),
    });
  });

  it('never leaves the folder of themes', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await ask(IPC_CHANNELS.removeTheme, '../appearance.json')).toEqual({
      ok: false,
      error: { code: 'TASK_FAILED' },
    });
    expect(trash).toEqual([]);
    expect(error.mock.calls).toEqual([
      [
        'The page asked to remove a theme that is not the name of a theme file:',
        '../appearance.json',
      ],
    ]);
  });

  it('tells when the system has no trash for the file', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await putTheme(HARBOUR_FILE, themeText('Harbour'));
    trashProblem = new Error('Failed to move item to trash');
    expect(await ask(IPC_CHANNELS.removeTheme, HARBOUR_FILE)).toEqual({
      ok: false,
      error: { code: 'WRITE_FAILED' },
    });
    expect(error.mock.calls).toEqual([
      ['The theme harbour.tasklace-theme could not be moved to the trash:', trashProblem],
    ]);
    expect(await readdir(themesFolder)).toEqual([HARBOUR_FILE]);
  });
});

describe('the folder of themes', () => {
  it('opens, created first', async () => {
    expect(await ask(IPC_CHANNELS.openThemesFolder)).toEqual({ ok: true, value: null });
    expect(opened).toEqual([themesFolder]);
    expect(await readdir(themesFolder)).toEqual([]);
  });

  it('tells when it cannot open or be created', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    openProblem = 'No application';
    expect(await ask(IPC_CHANNELS.openThemesFolder)).toEqual({
      ok: false,
      error: { code: 'READ_FAILED' },
    });
    await rm(themesFolder, { recursive: true });
    await writeFile(themesFolder, 'a file in its place');
    expect(await ask(IPC_CHANNELS.openThemesFolder)).toEqual({
      ok: false,
      error: { code: 'WRITE_FAILED' },
    });
    expect(error.mock.calls).toEqual([
      ['The folder of themes could not be opened:', 'No application'],
      [
        'The folder of themes could not be created:',
        expect.objectContaining({ code: 'EEXIST' }) as unknown,
      ],
    ]);
    expect(opened).toEqual([themesFolder]);
  });
});
