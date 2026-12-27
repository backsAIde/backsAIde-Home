import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, type McpServer } from '@modelcontextprotocol/server';
import { errnoOf, HomeError } from '../errors.js';
import type { Caller } from './tools.js';

const MAX_BODY = 12 * 1024 * 1024;
const MAX_REPORT = 1024 * 1024;

export interface Doors {
  /** Whom a key belongs to, or null. */
  caller: (key: string) => Caller | null;
  make: (who: Caller) => McpServer;
  /** What a running Claude Code tells about itself: its status line and its hooks. False: nobody knows this token. */
  report: (token: string, kind: 'stand' | 'hook', body: Record<string, unknown>) => boolean;
}

const answer = (res: ServerResponse, status: number, text = ''): void => {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
  res.end(text);
};

/** Null when it is longer than allowed. */
async function body(req: IncomingMessage, max: number): Promise<string | null> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const p of req as AsyncIterable<Buffer>) {
    size += p.length;
    if (size > max) return null;
    parts.push(p);
  }
  return Buffer.concat(parts).toString('utf8');
}

/** The way for agents on this computer. It listens on 127.0.0.1 only and opens to nobody without a key. */
export class AgentServer {
  private server: Server | null = null;

  constructor(private readonly doors: Doors) {}

  get port(): number | null {
    const a = this.server?.address();
    return typeof a === 'object' && a !== null ? a.port : null;
  }

  async start(port: number): Promise<void> {
    await this.stop();
    const s = createServer({ connectionsCheckingInterval: 5000 }, (req, res) => {
      this.serve(req, res).catch((e: unknown) => {
        console.error(e);
        if (!res.headersSent) answer(res, 500);
        else res.end();
      });
    });
    s.maxConnections = 200;
    // Whoever sends slowly on purpose must not keep the others out.
    s.headersTimeout = 10_000;
    s.requestTimeout = 30_000;
    await new Promise<void>((ok, bad) => {
      s.once('error', (e) => bad(errnoOf(e) === 'EADDRINUSE' ? new HomeError('busy', `Der Anschluss ${port} ist schon von einem anderen Programm belegt. Wähle unter Einstellungen, Agenten einen anderen.`) : e));
      s.listen(port, '127.0.0.1', ok);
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

  private async serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const port = req.socket.localPort;
    // A page in a browser that points its own name at this computer still sends that name; and only browsers send an origin.
    if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) return answer(res, 403);
    if (req.headers.origin !== undefined || req.headers['sec-fetch-site'] !== undefined) return answer(res, 403);
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/mcp') return this.mcp(req, res);
    const m = /^\/(stand|hook)\/([A-Za-z0-9_-]{20,80})$/.exec(url.pathname);
    if (!m || req.method !== 'POST') return answer(res, 404);
    const text = await body(req, MAX_REPORT);
    if (text === null) return answer(res, 413);
    let given: unknown;
    try {
      given = JSON.parse(text);
    } catch {
      return answer(res, 400);
    }
    if (typeof given !== 'object' || given === null) return answer(res, 400);
    answer(res, this.doors.report(m[2] ?? '', m[1] === 'stand' ? 'stand' : 'hook', given as Record<string, unknown>) ? 200 : 404);
  }

  private async mcp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const key = /^Bearer ([\x21-\x7e]{10,200})$/i.exec(req.headers.authorization ?? '')?.[1];
    const known = (): Caller | null => (key === undefined ? null : this.doors.caller(key));
    const refuse = (): void => {
      res.setHeader('www-authenticate', 'Bearer');
      return answer(res, 401, 'Dieser Zugang gilt nicht. Bitte in backsAIde Home unter Einstellungen, Agenten neu verbinden.');
    };
    if (!known()) return refuse();
    if (req.method !== 'POST') {
      res.setHeader('allow', 'POST');
      return answer(res, 405);
    }
    const text = await body(req, MAX_BODY);
    if (text === null) return answer(res, 413);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return answer(res, 400);
    }
    // Asked again: the rights may have been taken back while the request was still coming in.
    const who = known();
    if (!who) return refuse();
    const handler = createMcpHandler(() => this.doors.make(who), { onerror: () => undefined });
    // Node names the parts of a request that may be missing; the handler takes them as they come.
    await toNodeHandler(handler)(req as IncomingMessage & { method: string; url: string }, res, parsed);
  }
}
