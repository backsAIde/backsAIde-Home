import { HomeError } from '../errors.js';

export interface Repo {
  name: string;
  text: string;
  stars: number;
  updated: number;
  url: string;
}
export interface News {
  time: number;
  groups: { title: string; repos: Repo[] }[];
}

const FRESH_MS = 2 * 60 * 60_000;
const SEARCHES: { title: string; q: string; sort: string }[] = [
  { title: 'Rund um Claude Code, gerade aktualisiert', q: 'claude-code in:name,description stars:>50', sort: 'updated' },
  { title: 'Skills und Agenten', q: 'claude skills in:name,description stars:>100', sort: 'stars' },
  { title: 'MCP-Server', q: 'mcp-server in:name,description stars:>200', sort: 'updated' },
];

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');

function repo(v: unknown): Repo[] {
  const r = v as Record<string, unknown> | null;
  const url = str(r?.html_url, 300);
  if (!r || !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(url)) return [];
  return [{ name: str(r.full_name, 140), text: str(r.description, 240), stars: typeof r.stargazers_count === 'number' ? r.stargazers_count : 0, updated: Date.parse(str(r.pushed_at, 40)) || 0, url }];
}

/** Asks GitHub, without signing in and only when the person switched it on. An old answer is better than none. */
export class NewsReader {
  private last: News | null = null;

  constructor(private readonly ask: typeof fetch = fetch) {}

  async read(again: boolean): Promise<News> {
    if (this.last && !again && Date.now() - this.last.time < FRESH_MS) return this.last;
    try {
      const groups = await Promise.all(
        SEARCHES.map(async (s) => {
          const r = await this.ask(`https://api.github.com/search/repositories?q=${encodeURIComponent(s.q)}&sort=${s.sort}&order=desc&per_page=8`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'backsAIde-Home' }, signal: AbortSignal.timeout(15_000) });
          if (!r.ok) throw new Error(`GitHub: ${r.status}`);
          const j = (await r.json()) as { items?: unknown };
          return { title: s.title, repos: Array.isArray(j.items) ? j.items.flatMap(repo) : [] };
        }),
      );
      this.last = { time: Date.now(), groups };
    } catch {
      if (!this.last) throw new HomeError('offline', 'GitHub ist gerade nicht erreichbar oder nimmt keine Anfragen mehr an. Bitte später noch einmal.');
    }
    return this.last;
  }
}
