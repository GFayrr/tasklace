import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { isMissingFile, isSystemError } from './stored-files';

const NAME_ATTEMPTS = 64;

/** Finds a path in a folder for a file name that no file uses yet, trying the name itself, then “name 2”, “name 3” and so on up to a limit, then a random identifier. */
export async function freePathIn(folder: string, fileName: string): Promise<string> {
  const extension = extname(fileName);
  const stem = fileName.slice(0, fileName.length - extension.length);
  for (let number = 1; number <= NAME_ATTEMPTS; number += 1) {
    const path = join(folder, number === 1 ? fileName : `${stem} ${String(number)}${extension}`);
    if (!(await fileExists(path))) {
      return path;
    }
  }
  return join(folder, `${randomUUID()}${extension}`);
}

/** Tells whether a file can be found, a file that cannot be examined counting as missing so that the writing that follows reports the problem. */
export async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isMissingFile(error)) {
      return false;
    }
    if (isSystemError(error)) {
      console.warn('A file could not be examined, so it counts as absent:', error);
      return false;
    }
    throw error;
  }
}
