import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { sleep } from './background.js';
import { programFile, systemEnv } from './modules.js';

/** After this without a question the program goes: it holds some four hundred megabytes. */
const IDLE_MS = 3 * 60_000;
const START_MS = 60_000;
const ASK_MS = 120_000;
const RUNNING = 'laeuft.txt';
const PROGRAM = programFile('llama-server');

interface Running {
  child: ChildProcess;
  port: number;
  key: string;
}

const freePort = (): Promise<number> =>
  new Promise((ok, bad) => {
    const s = createServer().once('error', bad);
    s.listen(0, '127.0.0.1', () => {
      const a = s.address();
      s.close(() => (a && typeof a === 'object' ? ok(a.port) : bad(new Error('no port'))));
    });
  });

/** Turns texts into numbers that say what they are about. The program for it hears only this computer, and only with a key made anew each time. */
export class Embedder {
  private now: Promise<Running> | null = null;
  private child: ChildProcess | null = null;
  private end = new AbortController();
  private asking = 0;
  private idle: NodeJS.Timeout | null = null;

  constructor(private readonly dir: string) {}

  /** One vector for each text. */
  async embed(input: string[], signal?: AbortSignal): Promise<number[][]> {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    this.asking++;
    try {
      if (!this.now) {
        const mine = (this.now = this.start(this.end.signal));
        // A start that failed is tried again with the next question.
        mine.catch(() => {
          if (this.now === mine) this.now = null;
        });
      }
      // Whoever does not want the answer any more does not wait for the start either.
      const { port, key } = await Promise.race([this.now, ...(signal ? [new Promise<never>((_ok, bad) => (signal.aborted ? bad(signal.reason) : signal.addEventListener('abort', () => bad(signal.reason), { once: true })))] : [])]);
      const r = await fetch(`http://127.0.0.1:${port}/v1/embeddings`, {
        method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ input }),
        signal: AbortSignal.any([AbortSignal.timeout(ASK_MS), ...(signal ? [signal] : [])]),
      });
      const j = (await r.json()) as { data?: { index: number; embedding: number[] }[] };
      if (!r.ok || j.data?.length !== input.length) throw new Error(`no answer (${r.status})`);
      return j.data.sort((a, b) => a.index - b.index).map((x) => x.embedding);
    } finally {
      // Only when nobody waits for an answer any more.
      if (--this.asking === 0 && this.now) this.idle = setTimeout(() => void this.stop(), IDLE_MS);
    }
  }

  async stop(): Promise<void> {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    const was = this.now;
    this.now = null;
    // Also while it still starts: then nothing is started any more, or it goes at once.
    this.end.abort(new Error('stopped'));
    this.end = new AbortController();
    if (!was) return;
    const c = this.child;
    this.child = null;
    if (c && c.exitCode === null && c.signalCode === null) {
      const gone = new Promise<void>((ok) => c.once('exit', () => ok()));
      c.kill();
      await Promise.race([gone, sleep(5000)]);
    }
    await was.catch(() => undefined);
    await rm(join(this.dir, RUNNING), { force: true }).catch(() => undefined);
  }

  /** If this program was killed, its helper may have gone on. The number is only believed when it belongs to such a program. */
  private async sweep(): Promise<void> {
    const file = join(this.dir, RUNNING);
    const pid = Number(await readFile(file, 'utf8').catch(() => ''));
    if (!pid) return;
    const [tool, args]: [string, string[]] = process.platform === 'win32' ? [join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'tasklist.exe'), ['/fi', `PID eq ${pid}`, '/fo', 'csv', '/nh']] : ['ps', ['-ww', '-p', String(pid), '-o', 'args=']];
    const list = await new Promise<string>((ok) => execFile(tool, args, { windowsHide: true, timeout: 10_000 }, (_e, out) => ok(out)));
    if (list.includes(process.platform === 'win32' ? `"${PROGRAM}","${pid}"` : join(this.dir, PROGRAM)))
      try {
        process.kill(pid);
      } catch {
        // Gone in the meantime.
      }
    await rm(file, { force: true }).catch(() => undefined);
  }

  private async start(end: AbortSignal): Promise<Running> {
    await this.sweep();
    const [port, key] = [await freePort(), randomBytes(24).toString('hex')];
    end.throwIfAborted();
    const threads = String(Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2))));
    const child = spawn(
      join(this.dir, PROGRAM),
      ['-m', join(this.dir, 'modell.gguf'), '--embeddings', '--host', '127.0.0.1', '--port', String(port), '-t', threads, '-tb', threads, '-c', '2048', '-b', '2048', '-ub', '2048', '-np', '1', '--no-ui', '--no-slots', '--offline', '--log-disable'],
      { cwd: this.dir, env: { ...systemEnv(), LLAMA_API_KEY: key }, windowsHide: true, stdio: 'ignore' },
    );
    this.child = child;
    let failed: Error | null = null;
    child.once('error', (e) => (failed = e));
    child.once('exit', () => {
      failed ??= new Error('ended');
      // Ended by itself: the next question starts it anew.
      void this.now?.then((r) => r.child === child && (this.now = null)).catch(() => undefined);
    });
    try {
      if (child.pid) await writeFile(join(this.dir, RUNNING), String(child.pid));
      for (const until = Date.now() + START_MS; ; await sleep(80)) {
        if (failed) throw failed;
        end.throwIfAborted();
        if (await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false)) return { child, port, key };
        if (Date.now() > until) throw new Error('did not start');
      }
    } catch (e) {
      child.kill();
      throw e;
    }
  }
}
