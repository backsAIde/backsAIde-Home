import { execFile } from 'node:child_process';
import { copyFile, lstat, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { delimiter, dirname, join } from 'node:path';
import { zipFiles } from '@backsaide/core';
import { errnoOf, HomeError } from '../errors.js';
import { exists, writeAtomic } from '../fsutil.js';
import { KEY_ENV, SERVER, type Connect, type Machine, type Program } from './catalog.js';
import { BRIDGE } from './bridge.js';

/** What may stand in an argument that passes through cmd.exe. Everything that means something there is missing. */
const PLAIN = /^[\p{L}\p{N} ~._:\\/=,@+-]*$/u;

/** A program and its arguments the way the system starts it. `line`: the arguments are one finished command line. */
export interface Start {
  file: string;
  args: string[];
  line: string | null;
}

/** Scripts (.cmd, as npm makes them) only run through cmd.exe, and that reads the line once more in its own way. */
export function startOf(file: string, args: string[], m: Machine): Start {
  if (!/\.(cmd|bat)$/i.test(file)) return { file, args, line: null };
  if (![file, ...args].every((a) => PLAIN.test(a))) throw new HomeError('invalid_input', 'Dieses Programm lässt sich von hier nicht sicher starten, weil Sonderzeichen im Pfad oder in den Angaben stehen.');
  const quote = (a: string): string => (a === '' || a.includes(' ') ? `"${a}"` : a);
  return { file: join(m.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'), args: [], line: `/d /s /c "${[file, ...args].map(quote).join(' ')}"` };
}

/** Folders in which programs are looked for: those of the system first, then where the installers put them. */
export function searchPath(m: Machine, more: readonly string[]): string[] {
  const own = (m.env.PATH ?? m.env.Path ?? '').split(delimiter).filter(Boolean);
  // Started from the desktop, a program there does not get the path of the shell.
  const usual = m.platform === 'win32' ? [] : [join(m.home, '.local', 'bin'), join(m.home, 'bin'), join(m.home, '.npm-global', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'];
  return [...new Set([...own, ...more, ...usual])];
}

/** Programs from the Microsoft Store, winget among them, stand in the search path as links that can be started but not looked into. */
const storeLink = (file: string, m: Machine) => (e: unknown): Promise<Awaited<ReturnType<typeof lstat>> | null> => (m.platform === 'win32' && errnoOf(e) === 'EACCES' ? lstat(file).catch(() => null) : Promise.resolve(null));

export async function findCommand(command: string, folders: readonly string[], m: Machine): Promise<string | null> {
  const ends = m.platform === 'win32' ? ['.exe', '.cmd'] : [''];
  for (const dir of folders)
    for (const end of ends) {
      const file = join(dir, command + end);
      const s = await stat(file).catch(storeLink(file, m));
      if (s?.isFile() || s?.isSymbolicLink()) return file;
    }
  return null;
}

/** Runs a program without a window and gives back what it wrote. */
export function run(file: string, args: string[], m: Machine, ms = 20_000): Promise<{ ok: boolean; out: string }> {
  const s = startOf(file, args, m);
  return new Promise((done) => {
    execFile(s.file, s.line === null ? s.args : [s.line], { timeout: ms, windowsHide: true, maxBuffer: 4 * 1024 * 1024, env: m.env, cwd: m.home, windowsVerbatimArguments: s.line !== null }, (e, out, err) => done({ ok: !e, out: `${out}${err}` }));
  });
}

// ---- entries in the settings of other programs

/** The file as it was before this program touched it for the first time. */
async function keepOriginal(file: string): Promise<void> {
  const copy = `${file}.vor-backsaide-home`;
  if ((await exists(file)) && !(await exists(copy))) await copyFile(file, copy);
}

async function textOf(file: string): Promise<string> {
  return readFile(file, 'utf8').catch((e: unknown) => {
    if (errnoOf(e) === 'ENOENT') return '';
    throw e;
  });
}

const unreadable = (file: string): never => {
  throw new HomeError('invalid_input', `In „${file}“ steht etwas, das backsAIde Home nicht sicher ändern kann, zum Beispiel ein Kommentar. Die Datei bleibt, wie sie ist. Nimm „Anderes Programm“ und trage die Angaben dort selbst ein.`);
};

const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

async function editJson(file: string, root: string, entry: Record<string, unknown> | null): Promise<void> {
  const text = (await textOf(file)).replace(/^\ufeff/, '');
  if (text.trim() === '' && !entry) return;
  let all: unknown;
  try {
    all = text.trim() === '' ? {} : JSON.parse(text);
  } catch {
    return unreadable(file);
  }
  if (!object(all) || (all[root] !== undefined && !object(all[root]))) return unreadable(file);
  const list = { ...(all[root] as Record<string, unknown> | undefined) };
  if (entry) list[SERVER] = entry;
  else delete list[SERVER];
  await keepOriginal(file);
  await mkdir(dirname(file), { recursive: true });
  await writeAtomic(file, `${JSON.stringify({ ...all, [root]: list }, null, 2)}\n`, true);
}

/** The text without the part that begins with our heading, up to the next one. */
export function withoutBlock(text: string): string {
  let on = false;
  return text
    .split('\n')
    .filter((l) => {
      const h = /^\s*\[+\s*([^\]]+?)\s*\]+/.exec(l)?.[1];
      if (h !== undefined) on = h.replaceAll('"', '') === `mcp_servers.${SERVER}` || h.replaceAll('"', '').startsWith(`mcp_servers.${SERVER}.`);
      return !on;
    })
    .join('\n');
}

async function editToml(file: string, block: string | null): Promise<void> {
  const text = await textOf(file);
  if (text === '' && !block) return;
  // Written in one line, a heading of ours below would be an error, and the program would not start any more.
  if (/^\s*mcp_servers\s*=/m.test(text) || /^\s*mcp_servers\.\S+\s*=/m.test(text)) return unreadable(file);
  const rest = withoutBlock(text).trimEnd();
  await keepOriginal(file);
  await mkdir(dirname(file), { recursive: true });
  await writeAtomic(file, `${rest}${rest && block ? '\n\n' : ''}${block ?? ''}\n`, true);
}

/** The extension for Claude Desktop: a small program that hands its questions on to backsAIde Home. */
export async function writeExtension(file: string, url: string, version: string): Promise<void> {
  const manifest = {
    manifest_version: '0.3',
    name: SERVER,
    display_name: 'backsAIde Home',
    version,
    description: 'Deine Notizen aus backsAIde Home auf diesem Rechner. backsAIde Home muss dafür laufen.',
    author: { name: 'Timo Kaepplinger' },
    license: 'AGPL-3.0-or-later',
    server: { type: 'node', entry_point: 'server/index.js', mcp_config: { command: 'node', args: ['${__dirname}/server/index.js'], env: { [KEY_ENV]: '${user_config.key}', BACKSAIDE_HOME_URL: url } } },
    user_config: { key: { type: 'string', title: 'Schlüssel', description: 'Aus backsAIde Home. Er liegt schon in der Zwischenablage: hier einfügen.', sensitive: true, required: true } },
    compatibility: { platforms: ['win32', 'darwin'] },
  };
  const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, zipFiles([{ name: 'manifest.json', data: bytes(JSON.stringify(manifest, null, 2)) }, { name: 'server/index.js', data: bytes(BRIDGE) }]));
}

export async function enter(p: Program, c: Connect, file: string | null, url: string, key: string, m: Machine): Promise<void> {
  if (c.kind === 'json') return editJson(c.file(m), c.root, c.entry(url, key));
  if (c.kind === 'toml') return editToml(c.file(m), [`[mcp_servers.${SERVER}]`, `url = "${url}"`, `http_headers = { Authorization = "Bearer ${key}" }`, 'tool_timeout_sec = 120', ''].join('\n'));
  if (c.kind !== 'command') return;
  if (!file) throw new HomeError('not_found', `${p.name} ist auf diesem Rechner nicht zu finden.`);
  await run(file, c.remove, m);
  const r = await run(file, c.add(url, key), m);
  if (!r.ok) throw new HomeError('invalid_input', `${p.name} hat den Eintrag nicht angenommen: ${r.out.replaceAll(key, '…').trim().slice(0, 300)}`);
}

export async function takeOut(c: Connect, file: string | null, m: Machine): Promise<void> {
  if (c.kind === 'json') await editJson(c.file(m), c.root, null);
  else if (c.kind === 'toml') await editToml(c.file(m), null);
  else if (c.kind === 'command' && file) await run(file, c.remove, m);
}
