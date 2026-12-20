import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { join } from 'node:path';
import { fileExists, freePathIn } from './free-path';

const files = vi.hoisted(() => ({ examine: null as unknown as (path: string) => Error | null }));

vi.mock('node:fs/promises', () => ({
  stat: (path: string) => {
    const problem = files.examine(path);
    return problem === null ? Promise.resolve({}) : Promise.reject(problem);
  },
}));

const MISSING = Object.assign(new Error('missing'), { code: 'ENOENT' });

beforeEach(() => {
  files.examine = () => MISSING;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('freePathIn', () => {
  it('keeps the name itself when it is free, and numbers it otherwise', async () => {
    expect(await freePathIn('folder', 'Thesis.tasklace')).toBe(join('folder', 'Thesis.tasklace'));
    const taken = [join('folder', 'Thesis.tasklace'), join('folder', 'Thesis 2.tasklace')];
    files.examine = (path) => (taken.includes(path) ? null : MISSING);
    expect(await freePathIn('folder', 'Thesis.tasklace')).toBe(join('folder', 'Thesis 3.tasklace'));
  });

  it('takes a random name once 64 names are taken', async () => {
    const examined: string[] = [];
    files.examine = (path) => {
      examined.push(path);
      return null;
    };
    expect(await freePathIn('folder', 'a.tasklace')).toMatch(
      /^folder[\\/][0-9a-f-]{36}\.tasklace$/,
    );
    expect(examined).toHaveLength(64);
    expect(examined.at(-1)).toBe(join('folder', 'a 64.tasklace'));
  });
});

describe('fileExists', () => {
  it('counts a file the system cannot examine as absent, logging it, and throws again any other error', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const refused = Object.assign(new Error('refused'), { code: 'EACCES' });
    files.examine = () => refused;
    expect(await fileExists('a')).toBe(false);
    expect(warn.mock.calls).toEqual([
      ['A file could not be examined, so it counts as absent:', refused],
    ]);
    const bug = new TypeError('a bug');
    files.examine = () => bug;
    await expect(fileExists('a')).rejects.toBe(bug);
  });
});
