import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';

export async function temp(t: TestContext): Promise<string> {
  // The folder for this on a Mac is reached over a link; the program names the real place.
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'bsah-test-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
}

export async function put(root: string, files: Record<string, string | Uint8Array>): Promise<void> {
  for (const [p, c] of Object.entries(files)) {
    const f = join(root, ...p.split('/'));
    await mkdir(dirname(f), { recursive: true });
    await writeFile(f, c);
  }
}

/** Every file below a folder with its checksum. */
export async function sums(root: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const e of await readdir(root, { recursive: true, withFileTypes: true }))
    if (e.isFile()) {
      const f = join(e.parentPath, e.name);
      out[f.slice(root.length + 1).replace(/\\/g, '/')] = createHash('sha256').update(await readFile(f)).digest('hex');
    }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
}
