import { constants } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import { UNITS_PER_MEBI } from '../core/limits';
import { failure, success, type Result } from '../core/result';
import type { FileFailure } from '../preload/bridge-contract';
import { isSystemError } from './stored-files';

const READ_CHUNK_BYTES = 16 * UNITS_PER_MEBI;
const READ_WITHOUT_WAITING = constants.O_RDONLY | constants.O_NONBLOCK;

/** Reads the bytes of a regular file through a single handle, checking its size on that same handle and reading at most one byte past the limit, so that a file growing or replaced meanwhile, a device or a pipe is never read without bound or waited for. */
export async function readBytes(
  path: string,
  limit: number,
): Promise<Result<Uint8Array, FileFailure>> {
  let handle: FileHandle | null = null;
  try {
    handle = await open(path, READ_WITHOUT_WAITING);
    const details = await handle.stat();
    if (!details.isFile()) {
      console.error(`${path} is not a regular file, so it cannot be read.`);
      return failure({ code: 'READ_FAILED' });
    }
    if (details.size > limit) {
      return failure({ code: 'TOO_LARGE' });
    }
    return await readAtMost(handle, limit);
  } catch (error) {
    if (isSystemError(error)) {
      console.error('The file could not be read:', error);
      return failure({ code: 'READ_FAILED' });
    }
    throw error;
  } finally {
    await handle?.close().catch((error: unknown) => {
      console.error('The file read could not be closed:', error);
    });
  }
}

/** Reads a file handle up to one byte past a limit, refusing a file that turns out larger than the limit. */
async function readAtMost(
  handle: FileHandle,
  limit: number,
): Promise<Result<Uint8Array, FileFailure>> {
  const buffer = Buffer.alloc(Math.min(limit + 1, READ_CHUNK_BYTES));
  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, total);
    if (bytesRead === 0) {
      return success(Buffer.concat(chunks, total));
    }
    total += bytesRead;
    if (total > limit) {
      return failure({ code: 'TOO_LARGE' });
    }
    chunks.push(Buffer.from(buffer.subarray(0, bytesRead)));
  }
}
