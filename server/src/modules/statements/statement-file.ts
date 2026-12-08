import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATEMENT_PDF_BASENAME } from '../../constants.ts';

const STATEMENTS_ROOT = fileURLToPath(new URL('../../../assets/statements/', import.meta.url));

export async function readStatementFile(
  basename: string,
  directory = STATEMENTS_ROOT,
): Promise<Buffer | null> {
  if (!STATEMENT_PDF_BASENAME.test(basename)) return null;

  try {
    const root = await realpath(directory);
    const candidate = path.join(root, basename);
    const entry = await lstat(candidate, { bigint: true });
    // lstat checks the entry itself, rejecting even links to files inside the root.
    if (!entry.isFile()) return null;
    const target = await realpath(candidate);
    if (path.dirname(target) !== root) return null;

    // Keep the basename as the final component: no-follow rejects a substituted link.
    const file = await open(
      candidate,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const opened = await file.stat({ bigint: true });
      if (!opened.isFile() || opened.dev !== entry.dev || opened.ino !== entry.ino) return null;
      return await file.readFile();
    } finally {
      await file.close();
    }
  } catch {
    // Private storage errors all look like a missing statement to the caller.
    return null;
  }
}
