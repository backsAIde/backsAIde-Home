import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';
import { Readable } from 'node:stream';
import { LANG } from '@backsaide/core';
import { mailPage, type Home } from '@backsaide/service';

const UI_TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.traineddata': 'application/octet-stream' };
const PDF = 'application/pdf';
const SHOWN: Record<string, string> = {
  '.pdf': PDF,
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.bmp': 'image/bmp', '.avif': 'image/avif',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.webm': 'video/webm', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.ogv': 'video/ogg',
};

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  // CodeMirror writes its rules into a style element; no note content ever becomes HTML.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' home-datei:",
  'media-src home-datei:',
  'frame-src home-datei:',
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

const none = (): Response => new Response(null, { status: 404 });

/** The window's own pages: only what lies in the program's folder. */
/** The hidden page: its own scripts and nothing else. */
const READER_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; img-src blob: data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

export async function uiFile(all: string, url: URL): Promise<Response> {
  const reads = url.host === 'leser';
  const dir = join(all, reads ? 'leser' : 'ui');
  const asked = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
  // The pages and what they run exist once for each language.
  const name = reads ? asked : asked.replace(/^(index|schnell|app)\.(html|js)$/, `$1.${LANG}.$2`);
  const file = join(dir, name);
  const type = UI_TYPES[extname(file)];
  if ((!reads && url.host !== 'app') || !type || !file.startsWith(dir + sep)) return none();
  const body = await readFile(file).catch(() => null);
  return body ? new Response(new Uint8Array(body), { headers: { 'content-type': type, 'content-security-policy': reads ? READER_CSP : CSP, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } }) : none();
}

/** The page of an opened mail. Its name is known only to the program, and only until the mail is forgotten. */
export function mailFrame(home: Home, url: URL): Response {
  const html = home.locked ? null : home.mailboxes.mail.view(url.pathname.slice(1));
  return html === null ? none() : mailPage(html, withPictures(url));
}
export const withPictures = (url: URL): boolean => url.host === 'mail' && url.searchParams.get('bilder') === '1';

/** Pictures, sound and film of the open vault, with ranges so that players can jump. */
export async function vaultFile(home: Home, req: Request, url: URL): Promise<Response> {
  const path = decodeURIComponent(url.pathname.slice(1));
  const type = SHOWN[extname(path).toLowerCase()];
  if (home.locked || url.host !== 'tresor' || !type || !home.vault.has(path)) return none();
  const file = await home.vault.locate(path);
  const { size } = await stat(file);
  const headers: Record<string, string> = { 'content-type': type, 'x-content-type-options': 'nosniff', // The viewer of Chromium does not start in a sandboxed frame; it has one of its own.
    'content-security-policy': type === PDF ? "default-src 'none'; object-src 'self'; style-src 'unsafe-inline'" : "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'accept-ranges': 'bytes', 'cache-control': 'no-store' };
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('range') ?? '');
  const from = m ? Number(m[1]) : 0;
  const to = m?.[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (m && (from >= size || to < from)) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
  headers['content-length'] = String(to - from + 1);
  if (m) headers['content-range'] = `bytes ${from}-${to}/${size}`;
  const body = size === 0 ? null : (Readable.toWeb(createReadStream(file, { start: from, end: to })) as ReadableStream<Uint8Array>);
  return new Response(body, { status: m ? 206 : 200, headers });
}
