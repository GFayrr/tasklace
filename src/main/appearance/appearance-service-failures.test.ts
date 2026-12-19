import { ipcMain as electronIpcMain } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IPC_CHANNELS } from '../../preload/bridge-contract';
import type { FakeIpcMain } from '../testing/fake-electron';
import { readStoredThemeChoice, registerAppearanceHandlers } from './appearance-service';

const broken = vi.hoisted(() => ({
  read: null as Error | null,
  write: null as Error | null,
}));

vi.mock('electron', async () => {
  const fakes = await import('../testing/fake-electron');
  return { ipcMain: new fakes.FakeIpcMain() };
});

vi.mock('../stored-files', async (importOriginal) => {
  const original = await importOriginal<typeof import('../stored-files')>();
  return {
    ...original,
    readStoredText: () =>
      broken.read === null ? Promise.resolve('') : Promise.reject(broken.read),
  };
});

vi.mock('../safe-write', () => ({
  writeFileSafely: () => (broken.write === null ? Promise.resolve() : Promise.reject(broken.write)),
}));

const ipcMain = electronIpcMain as unknown as FakeIpcMain;
const STORE = '/store/appearance.json';
let sources: string[] = [];

/** Makes an error of the system with a code, as Node gives one. */
function systemError(code: string): Error {
  return Object.assign(new Error(`${code}: refused`), { code });
}

beforeEach(() => {
  broken.read = null;
  broken.write = null;
  sources = [];
  ipcMain.handlers.clear();
  registerAppearanceHandlers({
    assertTrusted: () => undefined,
    storePath: STORE,
    setThemeSource: (source) => {
      sources.push(source);
    },
    otherPages: () => [],
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Asks a channel as the page would. */
async function ask(channel: string, ...values: unknown[]): Promise<unknown> {
  return await Promise.resolve(ipcMain.invoke(channel, { sender: {} }, ...values));
}

describe('the theme when the disk fails', () => {
  it('gives Sand & Graphite when the store cannot be read, and logs why', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    broken.read = systemError('EACCES');
    expect(await readStoredThemeChoice(STORE)).toEqual({
      kind: 'official',
      theme: 'sand-graphite',
    });
    expect(await ask(IPC_CHANNELS.themeChoice)).toEqual({
      ok: true,
      value: { kind: 'official', theme: 'sand-graphite' },
    });
    expect(error.mock.calls).toEqual([
      ['The appearance settings could not be read:', broken.read],
      ['The appearance settings could not be read:', broken.read],
    ]);
  });

  it('throws again an error that does not come from the system', async () => {
    broken.read = new TypeError('a bug');
    await expect(readStoredThemeChoice(STORE)).rejects.toBe(broken.read);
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
});
