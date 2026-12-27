import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { formatDate } from '@backsaide/core';
import { errnoOf, HomeError } from './errors.js';
import { atHome, leadsHome, type WebGet } from './web.js';

/** A web page the way the hidden window gives it back. */
export interface PageText {
  title: string;
  author: string;
  site: string;
  published: string;
  markdown: string;
}
/** Takes a page of strangers apart. */
export type ReadPage = (page: { url: string; html: string }) => Promise<PageText>;
export interface ClipOptions {
  read: ReadPage;
  get: WebGet;
}

export const CLIP_FOLDER = 'Webseiten';
/**
 * The port and the name of our own extension; both stand in its files too. Below 32768: from there on Windows and a Linux
 * beside it hand ports out, and a wide range may be taken.
 */
export const CLIP_PORT = 27615;
export const CLIP_EXTENSION = 'chrome-extension://laphljaeajgiadpaahncekmpmkeifimb';

const MAX_PAGE = 20 * 1024 * 1024;
const MAX_PICTURE = 15 * 1024 * 1024;
const MAX_PICTURES = 40;
const PAGE_MS = 30_000;
const PICTURE_MS = 20_000;

/** An address of the web, made whole. Null: it is none. */
export function webAddress(text: string): URL | null {
  const t = text.trim();
  if (!t || /\s/.test(t)) return null;
  const u = URL.parse(/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^[^/]*:\d+(\/|$)/.test(t) ? t : `https://${t}`);
  return u && (u.protocol === 'https:' || u.protocol === 'http:') && (u.hostname.includes('.') || u.hostname === 'localhost' || u.hostname.startsWith('[')) && !u.username && !u.password ? u : null;
}

/** The text of a page in the letters it says it is written in. */
export function decodePage(bytes: Uint8Array, type: string): string {
  const said = /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(Buffer.from(bytes.subarray(0, 4096)).toString('latin1'))?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(said).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

export async function fetchPage(get: WebGet, address: string): Promise<{ url: string; html: string }> {
  const url = webAddress(address);
  if (!url) throw new HomeError('invalid_input', 'Das ist keine Adresse einer Webseite.');
  // A device at home is asked when the person names it, but not because a page of the web leads there.
  const home = await leadsHome(url.hostname);
  const r = await get(url, { most: MAX_PAGE, ms: PAGE_MS, home, headers: { accept: 'text/html,application/xhtml+xml', 'accept-language': 'de,en;q=0.7' } }).catch((e: unknown) => {
    throw e instanceof HomeError ? e : new HomeError('offline', 'Die Seite ist nicht erreichbar. Stimmt die Adresse, und ist das Internet da?');
  });
  if (!/html|^$/i.test(r.type.split(';')[0] ?? '')) throw new HomeError('invalid_input', 'Unter dieser Adresse liegt keine Webseite, sondern eine Datei.');
  return { url: r.url, html: decodePage(r.bytes, r.type) };
}

/** Told by its first bytes, not by what the server says. */
function pictureType(b: Uint8Array): string | null {
  const s = Buffer.from(b.subarray(0, 16)).toString('latin1');
  if (s.startsWith('\x89PNG')) return 'png';
  if (s.startsWith('\xff\xd8\xff')) return 'jpg';
  if (s.startsWith('GIF8')) return 'gif';
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'webp';
  return s.slice(4, 12) === 'ftypavif' ? 'avif' : null;
}

const PICTURE = /!\[((?:[^\]\\]|\\.)*)\]\(<?([^\s()<>]*(?:\([^\s()<>]*\)[^\s()<>]*)*)>?(?:\s+"[^"]*")?\)/g;

/** A picture is not a link any more once it lies here, and a link is one line. */
export const smooth = (md: string): string =>
  md
    .replace(/\[\s*(!\[(?:[^\]\\]|\\.)*\]\([^()\s]*(?:\([^()\s]*\)[^()\s]*)*(?:\s+"[^"]*")?\))\s*\]\([^()\s]*(?:\([^()\s]*\)[^()\s]*)*(?:\s+"[^"]*")?\)/g, '$1')
    // The break is looked for in what was found: as a part of the pattern, a page full of blank lines would hold it up for minutes.
    .replace(/(?<!!)\[([^[\]]*)\]\(/g, (a: string, t: string) => (/^\s*\n/.test(t) ? `[${t.trim().split(/\s+/).join(' ')}](` : a));

/** Brings the pictures of a page into the vault. What does not come stays as a link. */
export async function withPictures(get: WebGet, page: { url: string; markdown: string }, keep: (name: string, data: Uint8Array) => Promise<string>): Promise<string> {
  const text = smooth(page.markdown);
  const wanted = [...new Set([...text.matchAll(PICTURE)].map((m) => m[2] ?? ''))].slice(0, MAX_PICTURES);
  const got = new Map<string, string>();
  const todo = [...wanted.entries()];
  // By its name, not by where the name leads just now: that can change between two looks.
  const own = new URL(page.url).hostname;
  const home = atHome(own);
  const one = async (): Promise<void> => {
    for (let next = todo.shift(); next; next = todo.shift()) {
      const [i, src] = next;
      const u = URL.parse(src, page.url);
      if (!u || !/^https?:$/.test(u.protocol)) continue;
      try {
        const { bytes } = await get(u, { most: MAX_PICTURE, ms: PICTURE_MS, home: home && u.hostname === own, headers: { accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif', referer: `${new URL(page.url).origin}/` } });
        const type = pictureType(bytes);
        if (!type) continue;
        const name = decodeURIComponentSafe(u.pathname.slice(u.pathname.lastIndexOf('/') + 1)).replace(/\.\w{2,5}$/, '').slice(0, 60);
        got.set(src, await keep(`${name || `Bild ${i + 1}`}.${type}`, bytes));
      } catch {
        // One picture less.
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, one));
  return text.replace(PICTURE, (_all, alt: string, src: string) => {
    const path = got.get(src);
    if (path) return `![[${path}]]`;
    const u = URL.parse(src, page.url);
    return u && /^https?:$/.test(u.protocol) ? `[${alt || 'Bild'}](${u.href})` : '';
  });
}

const decodeURIComponentSafe = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** The note a page becomes. */
export function clipNote(p: PageText & { url: string }, now: Date): string {
  const line = (k: string, v: string): string => (v.trim() ? `${k}: ${JSON.stringify(v.replace(/\s+/g, ' ').trim().slice(0, 300))}\n` : '');
  const day = /^\d{4}-\d{2}-\d{2}/.exec(p.published)?.[0];
  return `---\n${line('quelle', p.url)}${line('seite', p.site)}${line('autor', p.author)}${day ? `erschienen: ${day}\n` : ''}gesammelt: ${formatDate(now, 'YYYY-MM-DD')}\n---\n\n${p.markdown.trim()}\n`;
}

/**
 * Listens for our extension in the browser. No key is needed, and none lies in the browser: a web page cannot take the
 * name of an extension, and other programs of this person could write notes anyway. All it can do is add a note.
 */
export class ClipServer {
  private server: Server | null = null;

  constructor(
    private readonly clip: (page: { url: string; html: string }) => Promise<string>,
    private readonly port = CLIP_PORT,
  ) {}

  async start(): Promise<void> {
    if (this.server) return;
    const s = createServer((q, r) => void this.serve(q, r).catch(() => r.destroy()));
    s.headersTimeout = 10_000;
    s.requestTimeout = 60_000;
    s.maxConnections = 20;
    await new Promise<void>((ok, bad) => {
      s.once('error', (e) => bad(errnoOf(e) === 'EADDRINUSE' ? new HomeError('busy', `Der Anschluss ${this.port} für die Browser-Erweiterung ist schon von einem anderen Programm belegt.`) : e));
      s.listen(this.port, '127.0.0.1', ok);
    });
    s.on('error', (e) => console.error(e));
    this.server = s;
  }

  async stop(): Promise<void> {
    const s = this.server;
    this.server = null;
    if (!s) return;
    const closed = new Promise((r) => s.close(r));
    s.closeAllConnections();
    await closed;
  }

  private async serve(q: IncomingMessage, r: ServerResponse): Promise<void> {
    const a = this.server?.address();
    const port = typeof a === 'object' && a ? a.port : this.port;
    const say = (code: number, body: object): void => void r.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': CLIP_EXTENSION, 'access-control-allow-headers': 'content-type', vary: 'origin' }).end(JSON.stringify(body));
    if (q.headers.host !== `127.0.0.1:${port}` || q.headers.origin !== CLIP_EXTENSION || q.url !== '/sammeln') return void r.writeHead(403).end();
    if (q.method === 'OPTIONS') return say(204, {});
    if (q.method !== 'POST' || !/^application\/json\b/.test(q.headers['content-type'] ?? '')) return say(400, {});
    const parts: Buffer[] = [];
    let n = 0;
    for await (const p of q as AsyncIterable<Buffer>) {
      n += p.length;
      if (n > MAX_PAGE * 2) return say(413, { message: 'Diese Seite ist zu groß zum Sammeln.' });
      parts.push(p);
    }
    let page: unknown;
    try {
      page = JSON.parse(Buffer.concat(parts).toString('utf8'));
    } catch {
      return say(400, {});
    }
    const { url, html } = (page ?? {}) as { url?: unknown; html?: unknown };
    if (typeof url !== 'string' || typeof html !== 'string' || !webAddress(url)) return say(400, { message: 'Diese Seite lässt sich nicht sammeln.' });
    try {
      say(200, { title: await this.clip({ url, html }) });
    } catch (e) {
      if (!(e instanceof HomeError)) console.error(e);
      say(409, { message: e instanceof HomeError ? e.message : 'Das hat nicht geklappt.' });
    }
  }
}
