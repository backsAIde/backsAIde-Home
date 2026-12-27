import { constants } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, stat, utimes } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { cleanPath, convertExport, detectFormat, readZipAsync, DEFAULT_ZIP_LIMITS, type SourceFile } from '@backsaide/importer';
import { HomeError } from './errors.js';
import { checkPath, exists, isInside, realTarget, writeAtomic } from './fsutil.js';
import { relativePath } from './relink.js';
import { baseOf, dirOf, exportJsonCanvas, importJsonCanvas, parsePinnwand } from '@backsaide/core';

export interface ImportReport {
  folder: string;
  notes: number;
  attachments: number;
  skipped: { path: string; reason: string }[];
}

/** Files that belong to the other program and not to the notes. */
const LEAVE_OUT = /(^|\/)(\.[^/]*|node_modules|__MACOSX|Thumbs\.db|desktop\.ini)(\/|$)/i;
const NEEDS_CONVERTING = /\.(enex|jex|json|html?)$/i;
const MAX_MEMORY = 1024 * 1024 * 1024;

async function listAll(root: string): Promise<string[]> {
  const out: string[] = [];
  const visit = async (dir: string): Promise<void> => {
    for (const e of await readdir(join(root, dir), { withFileTypes: true })) {
      const path = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) await visit(path);
      else if (e.isFile()) out.push(path);
    }
  };
  await visit('');
  return out;
}

/** Obsidian and Markdown folders are taken over byte for byte; formats of other programs are converted. */
const isPlain = (paths: string[]): boolean => {
  const f = detectFormat(paths.map((path) => ({ path, data: new Uint8Array() })));
  return f === 'obsidian' || (f === 'markdown' && !paths.some((p) => NEEDS_CONVERTING.test(p)));
};

const README = 'LIES-MICH.txt';
/**
 * An export of the backsAIde server names itself in its first line. Its notes are Markdown as they are, whatever kinds of
 * files are attached to them: nothing is converted but the boards, which this program keeps as `.canvas`. Their cards
 * name files from the top of the vault, so they get the folder in front that everything is put into.
 */
const isOwn = (readme: Uint8Array | null): boolean => readme !== null && Buffer.from(readme).toString('utf8', 0, 40).startsWith('backsAIde: ');
const OWN_KINDS = /\.(?:canvas|(?:pinnwand|ansicht)(?:\.md)?)$/i;
function ownFile(path: string, data: Uint8Array, folder: string, all: ReadonlySet<string>): { path: string; data: Uint8Array } | null {
  const board = /^(.+)\.(?:canvas|pinnwand(?:\.md)?)$/i.exec(path);
  if (board)
    try {
      const text = Buffer.from(data).toString('utf8');
      const doc = JSON.parse(/\.canvas$/i.test(path) ? text : exportJsonCanvas(parsePinnwand(text))) as { nodes?: { file?: unknown }[] };
      for (const n of doc.nodes ?? []) {
        if (typeof n.file !== 'string') continue;
        const there = [n.file, `Anhänge/${baseOf(n.file)}`].find((f) => all.has(f));
        if (there) n.file = `${folder}/${there}`;
      }
      return { path: `${board[1]}.canvas`, data: Buffer.from(exportJsonCanvas(importJsonCanvas(JSON.stringify(doc)))) };
    } catch {
      return null; // unreadable: it comes along as it is
    }
  const view = /^(.+\.ansicht)\.md$/i.exec(path);
  return view?.[1] ? { path: view[1], data } : null;
}

/** A new folder in the vault for this import; nothing that exists is ever touched. */
async function newFolder(root: string, name: string): Promise<string> {
  const clean = (cleanPath(name)?.replace(/\//g, ' ') ?? '').replace(/^\.+|[. ]+$/g, '') || 'Import';
  for (let i = 1; ; i++) {
    const folder = checkPath(i === 1 ? clean : `${clean} ${i}`);
    if (!(await exists(join(root, folder)))) {
      await mkdir(join(root, folder));
      return folder;
    }
  }
}

/**
 * Takes over a folder, a ZIP or an export file of another program into a new folder of the vault. The source is only
 * read.
 */
export async function importInto(root: string, source: string): Promise<ImportReport> {
  const s = await stat(source).catch(() => {
    throw new HomeError('not_found', 'Die Quelle ist nicht da.');
  });
  const isZip = !s.isDirectory() && /\.zip$/i.test(source);
  if (s.isDirectory()) {
    const [a, b] = [await realTarget(root), await realTarget(source)];
    if (isInside(a, b) || isInside(b, a)) throw new HomeError('invalid_input', 'Dieser Ordner gehört schon zu deinen Notizen.');
  }
  const name = basename(source, s.isDirectory() ? '' : extname(source));
  const skipped: ImportReport['skipped'] = [];
  const count = { notes: 0, attachments: 0 };
  const seen = (p: string): void => void (/\.md$/i.test(p) ? count.notes++ : count.attachments++);

  const place = async (folder: string, path: string, write: (file: string) => Promise<void>): Promise<void> => {
    let clean: string;
    try {
      clean = checkPath(path);
    } catch {
      const alt = cleanPath(path);
      if (alt === null) return void skipped.push({ path, reason: 'unbrauchbarer Name' });
      try {
        clean = checkPath(alt);
      } catch {
        return void skipped.push({ path, reason: 'unbrauchbarer Name' });
      }
    }
    const file = join(root, folder, ...clean.split('/'));
    if (await exists(file)) return void skipped.push({ path, reason: 'Name kommt doppelt vor' });
    await mkdir(dirname(file), { recursive: true });
    await write(file);
    seen(clean);
  };

  if (s.isDirectory()) {
    const paths = await listAll(source);
    const own = isOwn(paths.includes(README) ? await readFile(join(source, README)) : null);
    if (own || isPlain(paths)) {
      const folder = await newFolder(root, name);
      const all = new Set(paths);
      for (const p of paths.filter((x) => !LEAVE_OUT.test(x) && !(own && x === README))) {
        const from = join(source, ...p.split('/'));
        const other = own && OWN_KINDS.test(p) ? ownFile(p, await readFile(from), folder, all) : null;
        await place(folder, other?.path ?? p, async (file) => {
          if (other) await writeAtomic(file, other.data);
          else await copyFile(from, file, constants.COPYFILE_EXCL);
          const t = await stat(from);
          await utimes(file, t.atime, t.mtime);
        });
      }
      return { folder, ...count, skipped };
    }
    let total = 0;
    const files: SourceFile[] = [];
    for (const p of paths.filter((x) => !LEAVE_OUT.test(x) || /logseq\/config\.edn$/.test(x))) {
      const file = join(source, ...p.split('/'));
      const t = await stat(file);
      if ((total += t.size) > MAX_MEMORY) throw new HomeError('too_large', 'Dieser Export ist größer als 1 GB. Bitte in Teilen übernehmen.');
      files.push({ path: p, data: await readFile(file), mtime: t.mtimeMs });
    }
    return convert(files);
  }
  if (s.size > MAX_MEMORY) throw new HomeError('too_large', 'Diese Datei ist größer als 1 GB. Bitte entpacken und den Ordner wählen.');
  const data = await readFile(source);
  const files = isZip ? await readZipAsync(data, DEFAULT_ZIP_LIMITS) : [{ path: basename(source), data, mtime: s.mtimeMs }];
  const own = isOwn(files.find((f) => f.path === README)?.data ?? null);
  if (own || isPlain(files.map((f) => f.path))) {
    const folder = await newFolder(root, name);
    const all = new Set(files.map((f) => f.path));
    for (const f of files.filter((x) => !LEAVE_OUT.test(x.path) && x.path !== README)) {
      const other = own ? ownFile(f.path, f.data, folder, all) : null;
      await place(folder, other?.path ?? f.path, async (file) => {
        await writeAtomic(file, other?.data ?? f.data);
        if (f.mtime) await utimes(file, new Date(f.mtime), new Date(f.mtime));
      });
    }
    return { folder, ...count, skipped };
  }
  return convert(files);

  async function convert(from: SourceFile[]): Promise<ImportReport> {
    const r = convertExport(from, { maxAttachmentBytes: 500 * 1024 * 1024 });
    const folder = await newFolder(root, name);
    const names = new Map<string, string>();
    const taken = new Set<string>();
    for (const a of r.attachments) {
      if (names.has(a.hash)) continue;
      const base = (cleanPath(a.name) ?? a.hash.slice(0, 12)).split('/').pop() ?? a.hash.slice(0, 12);
      const dot = base.lastIndexOf('.');
      const [stem, ext] = dot > 0 ? [base.slice(0, dot), base.slice(dot)] : [base, ''];
      let n = `Anhänge/${base}`;
      for (let i = 2; taken.has(n.toLowerCase()); i++) n = `Anhänge/${stem} ${i}${ext}`;
      taken.add(n.toLowerCase());
      names.set(a.hash, n);
      await place(folder, n, (file) => writeAtomic(file, a.data));
    }
    for (const n of r.notes) {
      const text = n.content.replace(/\]\(bsa:([0-9a-f]{64})\)/g, (all, h: string) => {
        const to = names.get(h);
        return to ? `](<${relativePath(dirOf(n.path), to)}>)` : all;
      });
      await place(folder, n.path, (file) => writeAtomic(file, text));
    }
    for (const e of r.report) if (e.fate === 'skipped') skipped.push({ path: e.source, reason: e.note ?? 'nicht übernommen' });
    return { folder, ...count, skipped };
  }
}
