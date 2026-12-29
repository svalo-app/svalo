// A folder for the files of one test run. It goes when the run ends: the whole app is built for each test file, about 250 MB for all of them.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function scratch(name = '') {
  const dir = mkdtempSync(join(tmpdir(), `svalo-${name}`));
  process.once('exit', () => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows keeps a file that a server still holds. It is only a leftover.
    }
  });
  return dir;
}
