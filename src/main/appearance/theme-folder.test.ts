import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PASTEL_COLORS, themeText } from '../../core/testing/custom-themes';
import { GRAPHITE } from '../../core/theme/graphite';
import { requireThemeFileName } from '../../core/theme/theme-file';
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
    expect(await readThemeFolder(folder, null)).toEqual({
      customThemes: [],
      refusedThemes: [],
      unreadThemes: 0,
    });
  });

  it('reads the themes by the order of their files, telling what is wrong with the others and leaving out what is no theme', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await mkdir(folder);
    await mkdir(join(folder, 'folder.tasklace-theme'));
    await writeFile(join(folder, 'b.tasklace-theme'), `\uFEFF${themeText('Second')}`);
    await writeFile(join(folder, 'a.TASKLACE-THEME'), themeText('First', PASTEL_COLORS));
    await writeFile(join(folder, 'big.tasklace-theme'), ' '.repeat(65_537));
    await writeFile(join(folder, 'latin.tasklace-theme'), Buffer.from(themeText('Été'), 'latin1'));
    await writeFile(join(folder, '.hidden.tasklace-theme'), 'nothing');
    await writeFile(join(folder, 'notes.txt'), 'nothing');
    expect(await readThemeFolder(folder, null)).toEqual({
      customThemes: [
        { fileName: 'a.TASKLACE-THEME', name: 'First', colors: PASTEL_COLORS },
        { fileName: 'b.tasklace-theme', name: 'Second', colors: GRAPHITE },
      ],
      refusedThemes: [
        { fileName: 'big.tasklace-theme', issue: { code: 'TOO_LARGE' } },
        { fileName: 'folder.tasklace-theme', issue: { code: 'UNREADABLE' } },
        { fileName: 'latin.tasklace-theme', issue: { code: 'NOT_UTF8' } },
      ],
      unreadThemes: 0,
    });
    expect(error.mock.calls).toEqual([
      [`${join(folder, 'folder.tasklace-theme')} is not a regular file, so it cannot be read.`],
    ]);
  });

  it('still reads the other themes beside a file nested as deep as a file can be', async () => {
    await mkdir(folder);
    const deep = `${'['.repeat(30_000)}${']'.repeat(30_000)}`;
    const text = themeText('A', { ...GRAPHITE, background: 'deep' }).replace('"deep"', deep);
    await writeFile(join(folder, 'a.tasklace-theme'), text);
    await writeFile(join(folder, 'b.tasklace-theme'), themeText('B'));
    const reading = await readThemeFolder(folder, null);
    expect(reading?.customThemes.map((theme) => theme.name)).toEqual(['B']);
    expect(reading?.refusedThemes.map(({ issue }) => issue)).toEqual([
      { code: 'INVALID_COLOR', color: 'background', written: '[…]' },
    ]);
  });

  it.skipIf(process.platform === 'win32')(
    'never waits for a pipe named as a theme file',
    async () => {
      await mkdir(folder);
      execFileSync('mkfifo', [join(folder, 'a.tasklace-theme')]);
      expect((await readThemeFolder(folder, null))?.refusedThemes).toEqual([
        { fileName: 'a.tasklace-theme', issue: { code: 'UNREADABLE' } },
      ]);
    },
  );

  it('reads a theme that weighs exactly the limit', async () => {
    await mkdir(folder);
    await writeFile(join(folder, 'a.tasklace-theme'), themeText('A').padEnd(65_536));
    expect((await readThemeFolder(folder, null))?.customThemes).toHaveLength(1);
  });

  it.skipIf(process.platform === 'win32')('refuses a file whose name is not safe', async () => {
    await mkdir(folder);
    await writeFile(join(folder, 'a:b.tasklace-theme'), themeText('A'));
    expect((await readThemeFolder(folder, null))?.refusedThemes).toEqual([
      { fileName: 'a:b.tasklace-theme', issue: { code: 'UNSAFE_FILE_NAME' } },
    ]);
  });

  it('reads at most 64 files, counting the others', async () => {
    await mkdir(folder);
    for (let number = 10; number < 76; number += 1) {
      await writeFile(join(folder, `${String(number)}.tasklace-theme`), themeText('A'));
    }
    const reading = await readThemeFolder(folder, null);
    expect([reading?.customThemes.length, reading?.unreadThemes]).toEqual([64, 2]);
    expect(reading?.customThemes.at(-1)?.fileName).toBe('73.tasklace-theme');
    const last = await readThemeFolder(folder, requireThemeFileName('75.tasklace-theme'));
    expect([last?.customThemes.length, last?.unreadThemes]).toEqual([64, 2]);
    expect(last?.customThemes.slice(-2).map((theme) => theme.fileName)).toEqual([
      '72.tasklace-theme',
      '75.tasklace-theme',
    ]);
    const gone = await readThemeFolder(folder, requireThemeFileName('99.tasklace-theme'));
    expect(gone).toEqual(reading);
  });

  it('logs a folder the system cannot read, and throws again any other error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    broken.readdir = Object.assign(new Error('refused'), { code: 'EACCES' });
    expect(await readThemeFolder(folder, null)).toBeNull();
    expect(error.mock.calls).toEqual([['The folder of themes could not be read:', broken.readdir]]);
    broken.readdir = new TypeError('a bug');
    await expect(readThemeFolder(folder, null)).rejects.toBe(broken.readdir);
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
    expect(await copyThemeInto(folder, second)).toEqual({
      kind: 'added',
      file: 'harbour 2.tasklace-theme',
    });
    expect(await readdir(folder)).toHaveLength(2);
  });

  it.each([
    ['harbour.json', 'harbour.tasklace-theme'],
    ['..night.tasklace-theme', 'night.tasklace-theme'],
    ['.tasklace-theme', 'tasklace-theme.tasklace-theme'],
  ])('keeps %s as %s', async (name, file) => {
    expect(await copyThemeInto(folder, await given(name, themeText('A')))).toEqual({
      kind: 'added',
      file,
    });
    expect(await readdir(folder)).toEqual([file]);
  });

  it.skipIf(process.platform === 'win32').each([
    ['con.tasklace-theme', 'con_.tasklace-theme'],
    [':.night.tasklace-theme', 'night.tasklace-theme'],
    ['?.*.tasklace-theme', 'theme.tasklace-theme'],
  ])('keeps %s, which Windows cannot name, as %s', async (name, file) => {
    expect(await copyThemeInto(folder, await given(name, themeText('A')))).toEqual({
      kind: 'added',
      file,
    });
    expect(await readdir(folder)).toEqual([file]);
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
      await writeFile(join(folder, `${String(number)}.tasklace-theme`), themeText(String(number)));
    }
    expect(await copyThemeInto(folder, await given('7.tasklace-theme', themeText('7')))).toEqual({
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
