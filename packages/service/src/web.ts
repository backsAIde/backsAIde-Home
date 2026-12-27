import { lookup as resolve, type LookupAddress } from 'node:dns';
import { request as http, type IncomingMessage } from 'node:http';
import { request as https } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { HomeError } from './errors.js';

export interface WebAnswer {
  bytes: Uint8Array;
  type: string;
  /** Where it came from in the end. */
  url: string;
}
export interface WebWish {
  /** Most bytes that are taken. */
  most: number;
  ms: number;
  headers: Record<string, string>;
  /** Computers of the own network may be asked. */
  home: boolean;
  /** Hears how much has arrived. */
  part?: (n: number) => void;
  /** Breaks it off. */
  stop?: AbortSignal;
}
export type WebGet = (url: URL, wish: WebWish) => Promise<WebAnswer>;

const HOPS = 6;

/** Addresses and names of the own network. A page from the web has no business with them. */
export function atHome(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || /\.(?:localhost|local|lan|home|internal|box)$/.test(h) || (!h.includes('.') && isIP(h) === 0)) return true;
  if (isIP(h) === 4) return /^(?:0|10|127|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])|2(?:2[4-9]|[3-5]\d))\./.test(h);
  if (isIP(h) !== 6) return false;
  // An old address in a new coat counts as what it is.
  const old = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(h)?.[1];
  const hex = /^::ffff:([\da-f]{1,4}):([\da-f]{1,4})$/.exec(h);
  if (old) return atHome(old);
  if (hex) return atHome([hex[1], hex[2]].flatMap((x) => [parseInt(x ?? '', 16) >> 8, parseInt(x ?? '', 16) & 255]).join('.'));
  return /^(?:::|f[cd]|fe[89ab]|ff|64:ff9b:|2002:)/.test(h);
}

const refused = (): HomeError => new HomeError('refused', 'Diese Seite verweist auf ein Gerät im eigenen Netz. Das wird nicht geladen.');

/** Looked at after the name was turned into an address and before anything is sent, so no name can lie. */
const outside: LookupFunction = (host, o, done) =>
  resolve(host, { ...o, all: true }, (e, all) => {
    if (e) return done(e, '', 4);
    if (all.some((a) => atHome(a.address))) return done(refused(), '', 4);
    const first = all[0];
    if (o.all) (done as unknown as (e: null, list: LookupAddress[]) => void)(null, all);
    else if (first) done(null, first.address, first.family);
  });

/** Whether a name leads into the own network. */
export const leadsHome = (host: string): Promise<boolean> =>
  atHome(host) ? Promise.resolve(true) : isIP(host.replace(/^\[|\]$/g, '')) ? Promise.resolve(false) : new Promise((ok) => resolve(host, { all: true }, (e, all) => ok(!e && all.some((a) => atHome(a.address)))));

/** Fetches something of the web, going along with redirects, each of them looked at. No cookies, nothing kept. */
export const webGet =
  (agent: string): WebGet =>
  async (url, wish) => {
    const cut = AbortSignal.any([AbortSignal.timeout(wish.ms), ...(wish.stop ? [wish.stop] : [])]);
    let at = url;
    for (let hop = 0; hop < HOPS; hop++) {
      if (!/^https?:$/.test(at.protocol) || (!wish.home && atHome(at.hostname))) throw refused();
      const r = await new Promise<IncomingMessage>((ok, bad) => {
        const q = (at.protocol === 'https:' ? https : http)(at, { signal: cut, agent: false, ...(wish.home ? {} : { lookup: outside }), headers: { 'user-agent': agent, 'accept-encoding': 'gzip, deflate, br', ...wish.headers } }, ok);
        q.once('error', bad);
        q.end();
      });
      const code = r.statusCode ?? 0;
      const to = r.headers.location;
      if (code >= 300 && code < 400 && to) {
        r.destroy();
        const next = URL.parse(to, at.href);
        if (!next) break;
        at = next;
        continue;
      }
      if (code < 200 || code > 299) {
        r.destroy();
        throw new HomeError('offline', `Die Seite antwortet nicht wie erwartet (${code}).`);
      }
      const packed = r.headers['content-encoding'];
      const open = packed === 'gzip' || packed === 'x-gzip' ? createGunzip() : packed === 'br' ? createBrotliDecompress() : packed === 'deflate' ? createInflate() : null;
      const body = open ? r.pipe(open) : r;
      if (open) r.once('error', (e) => open.destroy(e));
      const parts: Buffer[] = [];
      let n = 0;
      try {
        for await (const p of body as AsyncIterable<Buffer>) {
          n += p.length;
          if (n > wish.most) throw new HomeError('too_large', 'Das ist zu groß zum Sammeln.');
          parts.push(p);
          wish.part?.(n);
        }
      } finally {
        r.destroy();
      }
      return { bytes: Buffer.concat(parts), type: r.headers['content-type'] ?? '', url: at.href };
    }
    throw new HomeError('offline', 'Diese Adresse leitet nur immer weiter.');
  };
