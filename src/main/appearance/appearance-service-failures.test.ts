import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ipcMain as electronIpcMain } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IPC_CHANNELS } from '../../preload/bridge-contract';
import type { FakeIpcMain } from '../testing/fake-electron';
import { themeText } from '../../core/testing/custom-themes';
import { readAppearance, registerAppearanceHandlers } from './appearance-service';

const broken = vi.hoisted(() => ({
  read: null as Error | null,
  write: null as Error | null,
  stored: '',
  chosen: '',
}));

vi.mock('electron', async () => {
  const fakes = await import('../testing/fake-electron');
  return {
    ipcMain: new fakes.FakeIpcMain(),
    BrowserWindow: { fromWebContents: () => null },
    dialog: {
      showOpenDialog: () => Promise.resolve({ canceled: false, filePaths: [broken.chosen] }),
    },
  };
});

vi.mock('../stored-files', async (importOriginal) => {
  const original = await importOriginal<typeof import('../stored-files')>();
  return {
    ...original,
    readStoredText: () =>
      broken.read === null ? Promise.resolve(broken.stored) : Promise.reject(broken.read),
  };
});

vi.mock('../safe-write', () => ({
  writeFileSafely: () => (broken.write === null ? Promise.resolve() : Promise.reject(broken.write)),
}));

const ipcMain = electronIpcMain as unknown as FakeIpcMain;
const STORE = '/store/appearance.json';
const DEFAULT_APPEARANCE = {
  choice: { kind: 'official', theme: 'sand-graphite' },
  customThemes: [],
  refusedThemes: [],
  unreadThemes: 0,
  lostTheme: null,
};
let sources: string[] = [];
let themesFolder = '';

/** Makes an error of the system with a code, as Node gives one. */
function systemError(code: string): Error {
  return Object.assign(new Error(`${code}: refused`), { code });
}

beforeEach(async () => {
  themesFolder = await mkdtemp(join(tmpdir(), 'tasklace-appearance-failures-'));
  broken.stored = '';
  broken.read = null;
  broken.write = null;
  sources = [];
  ipcMain.handlers.clear();
  registerAppearanceHandlers({
    assertTrusted: () => undefined,
    storePath: STORE,
    themesFolder,
    setThemeSource: (source) => {
      sources.push(source);
    },
    otherPages: () => [],
    moveToTrash: () => Promise.resolve(),
    openFolder: () => Promise.resolve(''),
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(themesFolder, { recursive: true, force: true });
});

/** Asks a channel as the page would. */
async function ask(channel: string, ...values: unknown[]): Promise<unknown> {
  return await Promise.resolve(ipcMain.invoke(channel, { sender: {} }, ...values));
}

describe('the theme when the disk fails', () => {
  it('gives Sand & Graphite when the store cannot be read, and logs why', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    broken.read = systemError('EACCES');
    expect(await readAppearance({ storePath: STORE, themesFolder })).toEqual(DEFAULT_APPEARANCE);
    expect(await ask(IPC_CHANNELS.appearance)).toEqual({ ok: true, value: DEFAULT_APPEARANCE });
    expect(error.mock.calls).toEqual([
      ['The appearance settings could not be read:', broken.read],
      ['The appearance settings could not be read:', broken.read],
    ]);
  });

  it('throws again an error that does not come from the system', async () => {
    broken.read = new TypeError('a bug');
    await expect(readAppearance({ storePath: STORE, themesFolder })).rejects.toBe(broken.read);
  });

  it('refuses a theme it cannot keep, without giving it to the system', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    broken.write = systemError('EROFS');
    expect(await ask(IPC_CHANNELS.setThemeChoice, { kind: 'system' })).toEqual({
      ok: false,
      error: { code: 'WRITE_FAILED' },
    });
    expect(error.mock.calls).toEqual([
      ['The appearance settings could not be written:', broken.write],
    ]);
    expect(sources).toEqual([]);
  });

  it('throws again a failure to write that does not come from the system', async () => {
    broken.write = new TypeError('a bug');
    await expect(
      Promise.resolve(
        ipcMain.invoke(IPC_CHANNELS.setThemeChoice, { sender: {} }, { kind: 'system' }),
      ),
    ).rejects.toBe(broken.write);
  });

  it('still tells of a lost theme when the default one cannot be kept in its place', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const file = 'gone.tasklace-theme';
    broken.stored = JSON.stringify({ version: 1, theme: { kind: 'custom', file } });
    broken.write = systemError('EROFS');
    expect(await ask(IPC_CHANNELS.appearance)).toEqual({
      ok: true,
      value: { ...DEFAULT_APPEARANCE, lostTheme: file },
    });
    expect(error.mock.calls).toEqual([
      ['The appearance settings could not be written:', broken.write],
    ]);
  });

  it('tells a theme that could not be copied, and throws again any error of the program', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const outside = await mkdtemp(join(tmpdir(), 'tasklace-appearance-outside-'));
    broken.chosen = join(outside, 'a.tasklace-theme');
    await writeFile(broken.chosen, themeText('A'));
    broken.write = systemError('EROFS');
    expect(await ask(IPC_CHANNELS.addTheme)).toEqual({
      ok: false,
      error: { code: 'WRITE_FAILED' },
    });
    expect(error.mock.calls).toEqual([
      ['The theme could not be copied into the folder of themes:', broken.write],
    ]);
    broken.write = new TypeError('a bug');
    await expect(ask(IPC_CHANNELS.addTheme)).rejects.toBe(broken.write);
    await rm(outside, { recursive: true, force: true });
  });

  it('tells a theme copied that could not be kept as the one chosen', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const outside = await mkdtemp(join(tmpdir(), 'tasklace-appearance-outside-'));
    broken.chosen = join(outside, 'a.tasklace-theme');
    await writeFile(broken.chosen, themeText('A'));
    await writeFile(join(themesFolder, 'a.tasklace-theme'), themeText('A'));
    broken.write = systemError('EROFS');
    expect(await ask(IPC_CHANNELS.addTheme)).toEqual({
      ok: false,
      error: { code: 'WRITE_FAILED' },
    });
    expect(sources).toEqual([]);
    await rm(outside, { recursive: true, force: true });
  });

  it('shows no custom theme while the system cannot read their folder', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const places = { storePath: STORE, themesFolder: join(themesFolder, 'a.txt') };
    await writeFile(places.themesFolder, 'a file in its place');
    expect(await readAppearance(places)).toEqual(DEFAULT_APPEARANCE);
  });
});
