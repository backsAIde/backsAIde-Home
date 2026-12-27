import { isJsonCanvasPath, merge3, titleOf } from '@backsaide/core';
import type { NoteText } from '@backsaide/service';
import { call, CallError, errorText } from './bridge.js';

export type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict' | 'gone';

const WAIT_MS = 600;
const AGAIN_MS = 5000;

/** One open note: what stands in the editor, what is on disk, and the way between them. Nothing typed is ever dropped. */
export class Session {
  path: string;
  text: string;
  hash: string;
  mtime: number;
  ctime: number;
  state: SaveState = 'saved';
  problem = '';
  /** Set by the editor to take over text that came from outside. */
  show: ((text: string) => void) | null = null;
  private saved: string;
  private timer = 0;
  private closed = false;
  private tail: Promise<void> = Promise.resolve();

  constructor(
    n: NoteText,
    /** The folder this note belongs to: it is never written into another one. */
    private readonly vault: string,
    private readonly changed: () => void,
  ) {
    this.path = n.path;
    this.text = this.saved = n.text;
    this.hash = n.hash;
    this.mtime = n.mtime;
    this.ctime = n.ctime;
  }

  type(text: string): void {
    if (text === this.text) return;
    this.text = text;
    if (this.state === 'conflict' || this.state === 'gone') return;
    this.to('dirty');
    this.later(WAIT_MS);
  }

  /** Whether text stands here that is not on disk. */
  get edited(): boolean {
    return this.text !== this.saved;
  }

  /** Changes made by the program itself (a tick in the reading view, a restored state). */
  put(text: string): Promise<boolean> {
    this.set(text);
    return this.flush();
  }

  /** Saves now. True when everything is on disk. */
  async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    await this.queue(() => this.push());
    return this.text === this.saved;
  }

  /** The note is out of reach (another folder, deleted): from now on nothing is written or read for it. */
  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
  }

  /** The file may have changed on disk. */
  outside(): Promise<void> {
    return this.queue(async () => {
      if (this.state === 'conflict') return;
      if (this.text !== this.saved && this.state !== 'gone') return this.push();
      try {
        const r = await call('read', this.path);
        if (r.hash === this.hash && this.state === 'saved') return;
        if (this.text === this.saved) this.set(r.text);
        this.adopt(r);
        this.to(this.text === this.saved ? 'saved' : 'dirty');
      } catch (e) {
        if (e instanceof CallError && e.code === 'not_found') this.to('gone');
      }
    });
  }

  /** Both versions survive: the one that is not chosen becomes a note of its own. Returns its path. */
  async resolve(keep: 'mine' | 'theirs'): Promise<string> {
    let other = '';
    await this.queue(async () => {
      const r = await call('read', this.path);
      const folder = this.path.includes('/') ? this.path.slice(0, this.path.lastIndexOf('/')) : '';
      const copy = await call(isJsonCanvasPath(this.path) ? 'newBoard' : 'newNote', folder, `${titleOf(this.path)} (andere Fassung)`, keep === 'mine' ? r.text : this.text);
      other = copy.path;
      this.adopt(r);
      if (keep === 'theirs') this.set(r.text);
      this.to('dirty');
      await this.push();
    });
    return other;
  }

  /** Writes a note that was deleted elsewhere once more. */
  revive(): Promise<void> {
    return this.queue(async () => {
      this.adopt(await call('write', this.path, this.text, null, this.vault));
      this.to('saved');
    });
  }

  private queue(fn: () => Promise<void>): Promise<void> {
    const next = this.tail.then(() => (this.closed ? undefined : fn()));
    this.tail = next.catch(() => undefined);
    return next;
  }

  private later(ms: number): void {
    clearTimeout(this.timer);
    if (this.closed) return;
    this.timer = window.setTimeout(() => void this.flush(), ms);
  }

  private to(s: SaveState, problem = ''): void {
    this.state = s;
    this.problem = problem;
    this.changed();
  }

  private set(text: string): void {
    this.text = text;
    this.show?.(text);
  }

  private adopt(r: NoteText): void {
    this.hash = r.hash;
    this.mtime = r.mtime;
    this.ctime = r.ctime;
    this.saved = r.text;
  }

  private async push(): Promise<void> {
    if (this.state === 'conflict' || this.state === 'gone') return;
    while (this.text !== this.saved && !this.closed) {
      const sent = this.text;
      this.to('saving');
      try {
        const r = await call('write', this.path, sent, this.hash, this.vault);
        this.adopt(r);
        if (r.text === sent) continue;
        // Changes from elsewhere came back with the answer; typing went on meanwhile.
        const m = isJsonCanvasPath(this.path) ? ({ ok: false } as const) : merge3(sent, this.text, r.text);
        if (!m.ok) return this.to('conflict');
        this.set(m.text);
      } catch (e) {
        const code = e instanceof CallError ? e.code : '';
        if (code === 'conflict') return this.to('conflict');
        if (code === 'not_found') return this.to('gone');
        this.to('error', errorText(e));
        return this.later(AGAIN_MS);
      }
    }
    this.to('saved');
  }
}
