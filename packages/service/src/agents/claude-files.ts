import { open, readdir, readFile, stat, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import { parseFrontMatter } from '@backsaide/core';
import { Queue } from '../fsutil.js';
import type { Machine } from './catalog.js';
import { record } from './access.js';

/** Something the person can call in Claude Code. */
export interface Callable {
  name: string;
  text: string;
  /** 'eigene' or the plugin it comes from. */
  from: string;
}

export interface Plugin {
  name: string;
  market: string;
  version: string;
  skills: number;
  agents: number;
  commands: number;
}

export interface ClaudeFiles {
  skills: Callable[];
  agents: Callable[];
  commands: Callable[];
  plugins: Plugin[];
}

export const claudeDir = (m: Machine): string => m.env.CLAUDE_CONFIG_DIR || join(m.home, '.claude');

/** A name that can stand after a slash. Anything else in a file name could be a second command. */
const NAME = /^[\p{L}\p{N}][\p{L}\p{N}_.:-]{0,80}$/u;
const HEAD_BYTES = 16_384;
/** Longest line of a record that is still read. A longer one is no answer with its use. */
const MAX_LINE = 32 * 1024 * 1024;

async function head(file: string): Promise<string | null> {
  let h: FileHandle | null = null;
  try {
    h = await open(file, 'r');
    const b = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await h.read(b, 0, HEAD_BYTES, 0);
    return b.toString('utf8', 0, bytesRead).replace(/^\ufeff/, '').replaceAll('\r\n', '\n');
  } catch {
    return null;
  } finally {
    await h?.close();
  }
}

/** The one line that says what it does. Long descriptions are written for Claude, so the first sentence has to do. */
function about(text: string): string {
  const fm = parseFrontMatter(text);
  const d = fm.properties.description;
  const plain = typeof d === 'string' ? d : (text.split('\n').slice(fm.present ? fm.lines : 0).find((l) => l.trim() && !l.startsWith('#')) ?? '');
  const one = plain.replace(/\s+/g, ' ').trim();
  const end = one.search(/[.!?](\s|$)/);
  return (end > 20 ? one.slice(0, end + 1) : one).slice(0, 240);
}

async function files(dir: string, from: string, kind: 'skills' | 'files', prefix = ''): Promise<Callable[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const all = await Promise.all(
    entries.map(async (e): Promise<Callable[]> => {
      // Skills may be links to a folder elsewhere, so a link counts as one too.
      const name = kind === 'skills' ? e.name : e.name.replace(/\.md$/i, '');
      if (kind === 'files' && (!/\.md$/i.test(e.name) || e.isDirectory())) return [];
      if (!NAME.test(name)) return [];
      const text = await head(kind === 'skills' ? join(dir, e.name, 'SKILL.md') : join(dir, e.name));
      return text === null ? [] : [{ name: prefix + name, text: about(text), from }];
    }),
  );
  return all.flat();
}

const byName = (a: Callable, b: Callable): number => a.name.localeCompare(b.name, 'de');

/** Skills, agents and commands on this computer, those of the plugins too. Only read, never changed. */
export async function readClaude(m: Machine, vault: string | null): Promise<ClaudeFiles> {
  const dir = claudeDir(m);
  const own = 'eigene';
  const dirs = [dir, ...(vault ? [join(vault, '.claude')] : [])];
  const out: ClaudeFiles = { skills: [], agents: [], commands: [], plugins: [] };
  for (const d of dirs) {
    const [s, a, c] = await Promise.all([files(join(d, 'skills'), own, 'skills'), files(join(d, 'agents'), own, 'files'), files(join(d, 'commands'), own, 'files')]);
    out.skills.push(...s);
    out.agents.push(...a);
    out.commands.push(...c);
  }
  const raw: unknown = await readFile(join(dir, 'plugins', 'installed_plugins.json'), 'utf8').then(JSON.parse).catch(() => null);
  const plugins = (raw as { plugins?: Record<string, { installPath?: unknown; version?: unknown }[]> } | null)?.plugins ?? {};
  await Promise.all(
    Object.entries(plugins).map(async ([full, installs]) => {
      const p = Array.isArray(installs) ? installs[0] : undefined;
      if (typeof p?.installPath !== 'string') return;
      const [name = full, market = ''] = full.split('@');
      const pre = `${name}:`;
      const [s, a, c] = await Promise.all([files(join(p.installPath, 'skills'), name, 'skills', pre), files(join(p.installPath, 'agents'), name, 'files', pre), files(join(p.installPath, 'commands'), name, 'files', pre)]);
      out.skills.push(...s);
      out.agents.push(...a);
      out.commands.push(...c);
      out.plugins.push({ name, market, version: typeof p.version === 'string' ? p.version : '', skills: s.length, agents: a.length, commands: c.length });
    }),
  );
  const unique = (l: Callable[]): Callable[] => [...new Map(l.map((x) => [x.name, x])).values()].sort(byName);
  return { skills: unique(out.skills), agents: unique(out.agents), commands: unique(out.commands), plugins: out.plugins.sort((a, b) => a.name.localeCompare(b.name, 'de')) };
}

// ---- use

export interface Use {
  /** Since when it is counted. */
  since: number;
  input: number;
  cached: number;
  output: number;
  answers: number;
  models: { name: string; tokens: number }[];
}

interface Answer {
  time: number;
  model: string;
  input: number;
  cached: number;
  output: number;
}

/** Counts from the records Claude Code itself keeps. Each file is read once and then only what was added. */
export class UseReader {
  private readonly seen = new Map<string, { size: number; answers: Map<string, Answer>; rest: string; skip: boolean }>();
  private readonly queue = new Queue();

  read(m: Machine, since: number): Promise<Use> {
    return this.queue.run(() => this.count(m, since));
  }

  private async count(m: Machine, since: number): Promise<Use> {
    const root = join(claudeDir(m), 'projects');
    const all = new Map<string, Answer>();
    const names = await readdir(root, { recursive: true }).catch(() => []);
    const files = names.filter((n) => n.endsWith('.jsonl')).map((n) => join(root, n));
    const stats = await Promise.all(files.map((f) => stat(f).catch(() => null)));
    for (const [i, file] of files.entries()) {
      const s = stats[i];
      if (!s?.isFile() || s.mtimeMs < since) {
        this.seen.delete(file);
        continue;
      }
      // The same answer stands in several lines, and in a continued conversation in several files.
      for (const [id, a] of await this.file(file, s.size, since)) if (a.time >= since) all.set(id, a);
    }
    const out: Use = { since, input: 0, cached: 0, output: 0, answers: all.size, models: [] };
    const models = new Map<string, number>();
    for (const a of all.values()) {
      out.input += a.input;
      out.cached += a.cached;
      out.output += a.output;
      models.set(a.model, (models.get(a.model) ?? 0) + a.input + a.cached + a.output);
    }
    out.models = [...models].map(([name, tokens]) => ({ name, tokens })).sort((a, b) => b.tokens - a.tokens);
    return out;
  }

  private async file(file: string, size: number, since: number): Promise<Map<string, Answer>> {
    let k = this.seen.get(file);
    if (!k || k.size > size) this.seen.set(file, (k = { size: 0, answers: new Map(), rest: '', skip: false }));
    if (k.size === size) return k.answers;
    const h = await open(file, 'r').catch(() => null);
    if (!h) return k.answers;
    try {
      const chunk = Buffer.alloc(1024 * 1024);
      const decoder = new TextDecoder();
      for (;;) {
        const { bytesRead } = await h.read(chunk, 0, chunk.length, k.size);
        if (bytesRead === 0) break;
        k.size += bytesRead;
        const lines = (k.rest + decoder.decode(chunk.subarray(0, bytesRead), { stream: true })).split('\n');
        k.rest = lines.pop() ?? '';
        // The end of a line whose beginning was thrown away.
        if (k.skip && lines.length > 0) {
          lines.shift();
          k.skip = false;
        }
        for (const l of lines) this.line(l, k.answers, since);
        if (k.rest.length > MAX_LINE) k.skip = true;
        if (k.skip) k.rest = '';
      }
    } finally {
      await h.close();
    }
    return k.answers;
  }

  private line(l: string, to: Map<string, Answer>, since: number): void {
    // Most lines are something else; reading them all as JSON would take many times as long.
    if (!l.includes('"usage"') || !l.includes('"assistant"')) return;
    try {
      const j = JSON.parse(l) as { type?: unknown; timestamp?: unknown; message?: { id?: unknown; model?: unknown; usage?: Record<string, unknown> } };
      const u = j.message?.usage;
      const time = typeof j.timestamp === 'string' ? Date.parse(j.timestamp) : NaN;
      if (j.type !== 'assistant' || !u || typeof j.message?.id !== 'string' || !(time >= since)) return;
      const n = (k: string): number => (typeof u[k] === 'number' ? u[k] : 0);
      to.set(j.message.id, { time, model: typeof j.message.model === 'string' ? j.message.model : '', input: n('input_tokens') + n('cache_creation_input_tokens'), cached: n('cache_read_input_tokens'), output: n('output_tokens') });
    } catch {
      // Half a line of a file that is being written.
    }
  }
}

const TAIL = 4 * 1024 * 1024;
/** What Claude said last in a conversation: the text of its last answer, without what it did in between. */
export async function lastAnswer(m: Machine, talk: string): Promise<string | null> {
  const root = join(claudeDir(m), 'projects');
  for (const dir of await readdir(root).catch(() => [])) {
    const h = await open(join(root, dir, `${talk}.jsonl`), 'r').catch(() => null);
    if (!h) continue;
    try {
      const { size } = await h.stat();
      const from = Math.max(0, size - TAIL);
      const chunk = Buffer.alloc(size - from);
      await h.read(chunk, 0, chunk.length, from);
      const texts: string[] = [];
      for (const line of chunk.toString('utf8').split('\n').reverse()) {
        let j: Record<string, unknown>;
        try {
          j = record(JSON.parse(line));
        } catch {
          continue;
        }
        const content = record(j.message).content;
        // The answer begins after the last thing the person said; results of tools are written down as theirs, too.
        if (j.type === 'user' && !(Array.isArray(content) && content.every((c) => record(c).type === 'tool_result'))) break;
        if (j.type !== 'assistant' || j.isSidechain === true || !Array.isArray(content)) continue;
        const t = content.flatMap((c) => (record(c).type === 'text' && typeof record(c).text === 'string' ? [record(c).text as string] : [])).join('\n').trim();
        if (t) texts.unshift(t);
      }
      return texts.at(-1) ?? null;
    } finally {
      await h.close();
    }
  }
  return null;
}
