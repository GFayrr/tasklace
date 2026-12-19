import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_THEME_CHOICE } from '../../core/theme/theme-choice';
import { loadThemeChoice, storeThemeChoice } from './appearance-settings';

let folder = '';
let storePath = '';

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'tasklace-appearance-'));
  storePath = join(folder, 'appearance.json');
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(folder, { recursive: true, force: true });
});

describe('loadThemeChoice', () => {
  it('gives Sand & Graphite when nothing is stored yet', async () => {
    expect(await loadThemeChoice(storePath)).toEqual(DEFAULT_THEME_CHOICE);
    expect(DEFAULT_THEME_CHOICE).toEqual({ kind: 'official', theme: 'sand-graphite' });
  });

  it('reads back what was stored', async () => {
    await storeThemeChoice(storePath, { kind: 'official', theme: 'graphite' });
    expect(JSON.parse(await readFile(storePath, 'utf8'))).toEqual({
      version: 1,
      theme: { kind: 'official', theme: 'graphite' },
    });
    expect(await loadThemeChoice(storePath)).toEqual({ kind: 'official', theme: 'graphite' });
    await storeThemeChoice(storePath, { kind: 'system' });
    expect(await loadThemeChoice(storePath)).toEqual({ kind: 'system' });
  });

  it('sets a damaged store aside and gives Sand & Graphite', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const damagedStores = [
      '{broken',
      JSON.stringify({ version: 2, theme: { kind: 'system' } }),
      JSON.stringify({ version: 1, theme: { kind: 'official', theme: 'night' } }),
    ];
    for (const damaged of damagedStores) {
      await writeFile(storePath, damaged);
      expect(await loadThemeChoice(storePath)).toEqual(DEFAULT_THEME_CHOICE);
      const [asideName = ''] = (await readdir(folder)).filter((name) =>
        name.startsWith('appearance.json.damaged-'),
      );
      expect(await readFile(join(folder, asideName), 'utf8')).toBe(damaged);
      await rm(join(folder, asideName));
    }
    expect(error.mock.calls.map(([text]) => String(text).replace(/\d+\.$/, '<ms>.'))).toEqual(
      damagedStores.map(
        () =>
          `The file of the appearance settings was damaged and was kept as ${storePath}.damaged-<ms>.`,
      ),
    );
  });
});
