import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ipcMain as electronIpcMain } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IPC_CHANNELS } from '../../preload/bridge-contract';
import type { FakeIpcMain } from '../testing/fake-electron';
import { registerAppearanceHandlers, themeSourceOf, type ThemeSource } from './appearance-service';

vi.mock('electron', async () => {
  const fakes = await import('../testing/fake-electron');
  return { ipcMain: new fakes.FakeIpcMain() };
});

const ipcMain = electronIpcMain as unknown as FakeIpcMain;
const SENDER = { name: 'asking' };
const OTHER = {
  name: 'other',
  sent: [] as unknown[][],
  send: (...values: unknown[]) => void OTHER.sent.push(values),
};

let folder = '';
let storePath = '';
let sources: ThemeSource[] = [];
let asked: unknown[] = [];

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'tasklace-appearance-service-'));
  storePath = join(folder, 'appearance.json');
  sources = [];
  asked = [];
  OTHER.sent = [];
  ipcMain.handlers.clear();
  registerAppearanceHandlers({
    assertTrusted: () => undefined,
    storePath,
    setThemeSource: (source) => {
      sources.push(source);
    },
    otherPages: (sender) => {
      asked.push(sender);
      return [OTHER as never];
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

describe('themeSourceOf', () => {
  it('asks the system for light, dark or its own preference', () => {
    expect(themeSourceOf({ kind: 'official', theme: 'sand-graphite' })).toBe('light');
    expect(themeSourceOf({ kind: 'official', theme: 'graphite' })).toBe('dark');
    expect(themeSourceOf({ kind: 'system' })).toBe('system');
  });
});

describe('registerAppearanceHandlers', () => {
  it('gives Sand & Graphite until a theme is chosen', async () => {
    expect(await ask(IPC_CHANNELS.themeChoice)).toEqual({
      ok: true,
      value: { kind: 'official', theme: 'sand-graphite' },
    });
  });

  it('keeps the theme chosen, gives it to the system and tells the other windows', async () => {
    const dark = { kind: 'official', theme: 'graphite' };
    expect(await ask(IPC_CHANNELS.setThemeChoice, dark)).toEqual({ ok: true, value: null });
    expect(await ask(IPC_CHANNELS.themeChoice)).toEqual({ ok: true, value: dark });
    expect(JSON.parse(await readFile(storePath, 'utf8'))).toEqual({ version: 1, theme: dark });
    expect(sources).toEqual(['dark']);
    expect(asked).toEqual([SENDER]);
    expect(OTHER.sent).toEqual([[IPC_CHANNELS.themeChanged, dark]]);
  });

  it('refuses a value that is not a choice of a theme, changing nothing', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await ask(IPC_CHANNELS.setThemeChoice, { kind: 'official', theme: 'night' })).toEqual({
      ok: false,
      error: { code: 'TASK_FAILED' },
    });
    expect(error.mock.calls).toEqual([
      [
        'The page asked for a theme that is not a choice of a theme:',
        { kind: 'official', theme: 'night' },
      ],
    ]);
    expect([sources, OTHER.sent]).toEqual([[], []]);
    expect(await ask(IPC_CHANNELS.themeChoice)).toEqual({
      ok: true,
      value: { kind: 'official', theme: 'sand-graphite' },
    });
  });
});
