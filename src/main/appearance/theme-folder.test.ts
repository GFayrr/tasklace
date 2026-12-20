import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PASTEL_COLORS, themeText } from '../../core/testing/custom-themes';
import { GRAPHITE } from '../../core/theme/graphite';
import { copyThemeInto, readThemeFolder } from './theme-folder';

const broken = vi.hoisted(() => ({ readdir: null as Error | null }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...original,
    readdir: (path: string) =>
      broken.readdir === null ? original.readdir(path) : Promise.reject(broken.readdir),
  };
});

let root = '';
let folder = '';

beforeEach(async () => {
  broken.readdir = null;
  root = await mkdtemp(join(tmpdir(), 'tasklace-themes-'));
  folder = join(root, 'themes');
});

afterEach(async () => {
  broken.readdir = null;
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

/** Writes a file outside the folder of themes, as one the user was given, and gives its path. */
async function given(name: string, content: string | Uint8Array): Promise<string> {
  const path = join(root, name);
  await writeFile(path, content);
  return path;
}

describe('readThemeFolder', () => {
  it('holds no theme while the folder does not exist', async () => {
    expect(await readThemeFolder(folder)).toEqual({
      customThemes: [],
      refusedThemes: [],
      unreadThemes: 0,
    });
  });

  it('reads the themes by the order of their files, telling what is wrong with the others and leaving out what is no theme', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await mkdir(folder);
    await mkdir(join(folder, 'folder.tasklace-theme'));
    await writeFile(join(folder, 'b.tasklace-theme'), `\uFEFF${themeText('Second')}`);
    await writeFile(join(folder, 'a.TASKLACE-THEME'), themeText('First', PASTEL_COLORS));
    await writeFile(join(folder, 'big.tasklace-theme'), ' '.repeat(65_537));
    await writeFile(join(folder, 'latin.tasklace-theme'), Buffer.from(themeText('Été'), 'latin1'));
    await writeFile(join(folder, '.hidden.tasklace-theme'), 'nothing');
    await writeFile(join(folder, 'notes.txt'), 'nothing');
    expect(await readThemeFolder(folder)).toEqual({
      customThemes: [
        { fileName: 'a.TASKLACE-THEME', name: 'First', colors: PASTEL_COLORS },
        { fileName: 'b.tasklace-theme', name: 'Second', colors: GRAPHITE },
      ],
      refusedThemes: [
        { fileName: 'big.tasklace-theme', issue: { code: 'TOO_LARGE' } },
        { fileName: 'folder.tasklace-theme', issue: { code: 'UNREADABLE' } },
        { fileName: 'latin.tasklace-theme', issue: { code: 'NOT_A_THEME' } },
      ],
      unreadThemes: 0,
    });
  });

  it('reads a theme that weighs exactly the limit', async () => {
    await mkdir(folder);
    await writeFile(join(folder, 'a.tasklace-theme'), themeText('A').padEnd(65_536));
    expect((await readThemeFolder(folder))?.customThemes).toHaveLength(1);
  });

  it.skipIf(process.platform === 'win32')('refuses a file whose name is not safe', async () => {
    await mkdir(folder);
    await writeFile(join(folder, 'a:b.tasklace-theme'), themeText('A'));
    expect((await readThemeFolder(folder))?.refusedThemes).toEqual([
      { fileName: 'a:b.tasklace-theme', issue: { code: 'UNSAFE_FILE_NAME' } },
    ]);
  });

  it('reads at most 64 files, counting the others', async () => {
    await mkdir(folder);
    for (let number = 10; number < 76; number += 1) {
      await writeFile(join(folder, `${String(number)}.tasklace-theme`), themeText('A'));
    }
    const reading = await readThemeFolder(folder);
    expect([reading?.customThemes.length, reading?.unreadThemes]).toEqual([64, 2]);
    expect(reading?.customThemes.at(-1)?.fileName).toBe('73.tasklace-theme');
  });

  it('logs a folder the system cannot read, and throws again any other error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    broken.readdir = Object.assign(new Error('refused'), { code: 'EACCES' });
    expect(await readThemeFolder(folder)).toBeNull();
    expect(error.mock.calls).toEqual([['The folder of themes could not be read:', broken.readdir]]);
    broken.readdir = new TypeError('a bug');
    await expect(readThemeFolder(folder)).rejects.toBe(broken.readdir);
  });
});

describe('copyThemeInto', () => {
  it('copies a theme as it is, creating the folder, and uses the same file again', async () => {
    const text = `${themeText('Harbour')}\n`;
    const path = await given('harbour.tasklace-theme', text);
    const added = { kind: 'added', file: 'harbour.tasklace-theme' };
    expect(await copyThemeInto(folder, path)).toEqual(added);
    expect(await copyThemeInto(folder, path)).toEqual(added);
    expect(await readdir(folder)).toEqual(['harbour.tasklace-theme']);
    expect(await readFile(join(folder, 'harbour.tasklace-theme'), 'utf8')).toBe(text);
    expect(await copyThemeInto(folder, join(folder, 'harbour.tasklace-theme'))).toEqual(added);
  });

  it('never writes over another theme of the same file name', async () => {
    const first = themeText('First');
    await copyThemeInto(folder, await given('harbour.tasklace-theme', first));
    const second = await given('harbour.tasklace-theme', themeText('Second'));
    expect(await copyThemeInto(folder, second)).toEqual({
      kind: 'added',
      file: 'harbour 2.tasklace-theme',
    });
    expect(await readFile(join(folder, 'harbour.tasklace-theme'), 'utf8')).toBe(first);
  });

  it.each([
    ['harbour.json', 'harbour.tasklace-theme'],
    ['..night.tasklace-theme', 'night.tasklace-theme'],
    ['.tasklace-theme', 'tasklace-theme.tasklace-theme'],
    ['con.tasklace-theme', 'con_.tasklace-theme'],
  ])('keeps %s as %s', async (name, file) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    if (name.startsWith('con') && process.platform === 'win32') {
      return;
    }
    expect(await copyThemeInto(folder, await given(name, themeText('A')))).toEqual({
      kind: 'added',
      file,
    });
  });

  it('refuses a file that is no theme, copying nothing', async () => {
    expect(await copyThemeInto(folder, await given('a.tasklace-theme', '{}'))).toEqual({
      kind: 'refused',
      refused: { fileName: 'a.tasklace-theme', issue: { code: 'NOT_A_THEME' } },
    });
    await expect(readdir(folder)).rejects.toThrow('ENOENT');
  });

  it('refuses a theme more than the 64 the folder holds, while one already there can be used again', async () => {
    await mkdir(folder);
    for (let number = 0; number < 64; number += 1) {
      await writeFile(join(folder, `${String(number)}.tasklace-theme`), themeText('A'));
    }
    expect(await copyThemeInto(folder, await given('7.tasklace-theme', themeText('A')))).toEqual({
      kind: 'added',
      file: '7.tasklace-theme',
    });
    expect(await copyThemeInto(folder, await given('x.tasklace-theme', themeText('A')))).toEqual({
      kind: 'refused',
      refused: { fileName: 'x.tasklace-theme', issue: { code: 'TOO_MANY_THEMES' } },
    });
    expect(await readdir(folder)).toHaveLength(64);
  });

  it('throws again an error that does not come from the bytes of the file', async () => {
    const path = await given('a.tasklace-theme', themeText('A'));
    const bug = new RangeError('a bug');
    vi.spyOn(TextDecoder.prototype, 'decode').mockImplementationOnce(() => {
      throw bug;
    });
    await expect(copyThemeInto(folder, path)).rejects.toBe(bug);
  });
});
