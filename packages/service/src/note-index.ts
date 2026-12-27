import { dirOf, extractMeta, foldCase, Forms, fuzzyScore, isJsonCanvasPath, isPinnwandPath, jsonCanvasMeta, keywords, linesWith, LinkResolver, mentionsOf, NameBook, namePattern, pinnwandMeta, runQuery, parseQuery, QueryError, wordsIn, type Mention, type Spot, type NoteMeta, type LinkRef, type QueryDoc, type QueryResult, type SortOrder, titleOf } from '@backsaide/core';
import { HomeError } from './errors.js';

export interface IndexedNote extends QueryDoc {
  meta: NoteMeta;
  key: object;
}

export interface Backlink {
  path: string;
  line: number;
  text: string;
}

export interface Keyword {
  word: string;
  places: { path: string; line: number }[];
}

export interface OutLink {
  target: string;
  path: string | null;
}

/** A name in a text that is no link: where it stands, and the line around it. */
export interface Named extends Mention {
  /** The note that is named, or the one in which the name stands. */
  path: string;
  text: string;
}
const MENTIONS = 50;

const ORDER = new Intl.Collator('de');
const isNote = (p: string): boolean => /\.md$/i.test(p);
export { isNote };

const refsOf = (m: NoteMeta): LinkRef[] => [...m.links, ...m.embeds];

const targets = (m: NoteMeta): string => JSON.stringify(refsOf(m).map((r) => r.target));

/** Lines of a query may take this long; then the person is asked to narrow it down. */
const QUERY_MS = 3000;

/**
 * Everything known about the vault, in memory. It is built from the files at start and can be thrown away at any time.
 * Links are resolved when somebody asks and only again after the set of files changed.
 */
export class NoteIndex {
  readonly notes = new Map<string, IndexedNote>();
  private resolver = new LinkResolver();
  private incoming: Map<string, Set<string>> | null = null;

  set(path: string, content: string, mtime: number, ctime: number): void {
    const meta = isPinnwandPath(path) ? pinnwandMeta(content) : isJsonCanvasPath(path) ? jsonCanvasMeta(content) : extractMeta(content);
    const old = this.notes.get(path);
    this.known = null;
    if (!old || String(old.meta.aliases) !== String(meta.aliases)) this.book = null;
    this.notes.set(path, { path, content, mtime, ctime, meta, key: {} });
    // Typing rarely touches a link; then everything known about links still holds.
    if (old && targets(old.meta) === targets(meta)) return;
    this.resolver.add(path);
    this.incoming = null;
  }

  addFile(path: string): void {
    this.resolver.add(path);
    this.incoming = null;
  }

  remove(path: string): void {
    this.notes.delete(path);
    this.known = null;
    this.book = null;
    this.resolver.remove(path);
    this.incoming = null;
  }

  resolve(target: string, source: string): string | null {
    return this.resolver.resolve(target, source);
  }

  linkText(target: string, source: string): string {
    return this.resolver.linkText(target, source);
  }

  private links(): Map<string, Set<string>> {
    if (this.incoming) return this.incoming;
    const map = new Map<string, Set<string>>();
    for (const n of this.notes.values())
      for (const r of refsOf(n.meta)) {
        const to = this.resolver.resolve(r.target, n.path);
        if (to === null || to === n.path) continue;
        const s = map.get(to);
        if (s) s.add(n.path);
        else map.set(to, new Set([n.path]));
      }
    this.incoming = map;
    return map;
  }

  backlinks(path: string): Backlink[] {
    const out: Backlink[] = [];
    for (const from of this.links().get(path) ?? []) {
      const n = this.notes.get(from);
      if (!n) continue;
      const lines = n.content.split('\n');
      const seen = new Set<number>();
      for (const r of refsOf(n.meta))
        if (!seen.has(r.line) && this.resolver.resolve(r.target, from) === path) {
          seen.add(r.line);
          out.push({ path: from, line: r.line, text: isJsonCanvasPath(from) ? 'Liegt auf dieser Pinnwand' : r.kind === 'property' ? `${r.property ?? ''}: ${r.raw}` : (lines[r.line] ?? '').trim().slice(0, 300) });
        }
    }
    return out.sort((a, b) => a.path.localeCompare(b.path, 'de') || a.line - b.line);
  }

  outgoing(path: string): OutLink[] {
    const n = this.notes.get(path);
    if (!n) return [];
    const seen = new Map<string, OutLink>();
    for (const r of refsOf(n.meta)) if (r.target && !seen.has(r.target)) seen.set(r.target, { target: r.target, path: this.resolver.resolve(r.target, path) });
    return [...seen.values()];
  }

  /** Files that no other note uses. One whose name stands anywhere else, even without a link, counts as used. */
  onlyIn(path: string): string[] {
    const mine = new Set(this.outgoing(path).flatMap((o) => (o.path && !isNote(o.path) && !isJsonCanvasPath(o.path) ? [o.path] : [])));
    return [...mine].filter((f) => {
      const by = this.links().get(f);
      if (by?.size !== 1 || !by.has(path)) return false;
      const name = f.slice(f.lastIndexOf('/') + 1);
      const coded = encodeURI(name);
      return ![...this.notes.values()].some((n) => n.path !== path && (n.content.includes(name) || n.content.includes(coded)));
    });
  }

  private book: NameBook | null = null;
  private names(): NameBook {
    return (this.book ??= new NameBook([...this.notes.values()].filter((n) => isNote(n.path)).flatMap((n) => [titleOf(n.path), ...n.meta.aliases].map((name) => ({ name, path: n.path })))));
  }

  /** Names of other notes that stand in this one without a link, and places in others that name this one. */
  mentions(path: string, among: (path: string) => boolean = () => true): { here: Named[]; there: Named[] } {
    const n = this.notes.get(path);
    if (!n || !isNote(path)) return { here: [], there: [] };
    const linked = new Set([path, ...this.outgoing(path).flatMap((o) => (o.path ? [o.path] : []))]);
    const lineOf = (text: string, line: number): string => (text.split('\n')[line] ?? '').trim().slice(0, 300);
    const here = this.names().find(n.content, linked).filter((m) => among(m.path)).slice(0, MENTIONS).map((m) => ({ ...m, text: lineOf(n.content, m.line) }));
    const there: Named[] = [];
    const names = namePattern([titleOf(path), ...n.meta.aliases]);
    if (names)
      for (const o of this.notes.values()) {
        if (there.length >= MENTIONS) break;
        if (o.path === path || !isNote(o.path) || !among(o.path)) continue;
        for (const m of mentionsOf(o.content, names, 3)) there.push({ ...m, path: o.path, text: lineOf(o.content, m.line) });
      }
    // The nearest first: what lies in the same folder is most likely meant.
    const near = (x: Named): number => Number(dirOf(x.path) !== dirOf(path));
    return { here, there: there.sort((a, b) => near(a) - near(b) || ORDER.compare(a.path, b.path) || a.line - b.line) };
  }

  /** Where every link of every note leads right now; `follow` maps files that are about to move to their new path. */
  resolutions(follow: Map<string, string>): Map<string, Map<string, string>> {
    const out = new Map<string, Map<string, string>>();
    for (const n of this.notes.values()) {
      const m = new Map<string, string>();
      for (const r of refsOf(n.meta)) {
        if (r.target === '') continue;
        const to = this.resolver.resolve(r.target, n.path);
        if (to !== null) m.set(r.target, follow.get(to) ?? to);
      }
      if (m.size > 0) out.set(follow.get(n.path) ?? n.path, m);
    }
    return out;
  }

  tags(among: (path: string) => boolean = () => true): { tag: string; count: number }[] {
    const map = new Map<string, { tag: string; count: number }>();
    for (const n of this.notes.values())
      if (among(n.path)) for (const t of new Map(n.meta.tags.map((x) => [x.tag.toLowerCase(), x.tag]))) {
        const e = map.get(t[0]);
        if (e) e.count++;
        else map.set(t[0], { tag: t[1], count: 1 });
      }
    return [...map.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'de'));
  }

  private readonly spots = new WeakMap<object, Spot[]>();
  private spotsOf(n: IndexedNote): Spot[] {
    let s = this.spots.get(n.key);
    if (!s) this.spots.set(n.key, (s = keywords(titleOf(n.path), n.content, n.meta.headings)));
    return s;
  }

  private known: Keyword[] | null = null;

  /** The words of all notes with the places they stand at, the most frequent first. Forms of one word count together. */
  words(): Keyword[] {
    if (this.known) return this.known;
    const groups: { places: Keyword['places']; forms: Map<string, number> }[] = [];
    const seen = new Map<string, (typeof groups)[number]>();
    const forms = new Forms<(typeof groups)[number]>();
    for (const n of this.notes.values()) {
      if (!isNote(n.path)) continue;
      for (const s of this.spotsOf(n)) {
        let g = seen.get(s.word);
        if (!g) {
          g = forms.get(s.word);
          if (!g) groups.push((g = { places: [], forms: new Map() }));
          forms.add(s.word, g);
          seen.set(s.word, g);
        }
        // The places come note by note and line by line: a second one of the same line is right behind the first.
        const last = g.places[g.places.length - 1];
        if (last?.path !== n.path || last.line !== s.line) g.places.push({ path: n.path, line: s.line });
        g.forms.set(s.word, (g.forms.get(s.word) ?? 0) + 1);
      }
    }
    const large = (w: string): number => Number(/^\p{Lu}/u.test(w));
    this.known = groups
      .map(({ places, forms: f }) => ({ word: [...f].sort((x, y) => y[1] - x[1] || large(y[0]) - large(x[0]))[0]?.[0] ?? '', places }))
      .sort((x, y) => y.places.length - x.places.length || ORDER.compare(x.word, y.word));
    return this.known;
  }

  /** Notes in which the words stand in another form than they were typed. */
  forms(text: string, limit: number): { path: string; line: number; text: string }[] {
    if (/[:"()/*#-]/.test(text)) return [];
    const want = wordsIn(text);
    if (want.length === 0 || want.some((w) => w.length < 3)) return [];
    const out: { path: string; line: number; text: string }[] = [];
    for (const n of this.notes.values()) {
      if (out.length >= limit) break;
      if (!isNote(n.path)) continue;
      const line = linesWith(n.content, want)[0];
      if (line !== undefined) out.push({ path: n.path, line, text: (n.content.split('\n')[line] ?? '').trim().slice(0, 300) });
    }
    return out;
  }

  search(text: string, opts: { sort?: SortOrder; limit?: number; among?: (path: string) => boolean } = {}): QueryResult {
    const until = Date.now() + QUERY_MS;
    try {
      return runQuery(parseQuery(text), [...this.notes.values()].filter((n) => opts.among?.(n.path) ?? true), {
        sort: opts.sort ?? 'relevance',
        limit: opts.limit ?? 100,
        snippets: 3,
        check: () => {
          if (Date.now() > until) throw new HomeError('invalid_input', 'Die Suche dauert zu lange. Bitte genauer eingrenzen.');
        },
      });
    } catch (e) {
      if (e instanceof QueryError) throw new HomeError('invalid_input', `Die Suche ist nicht vollständig: ${e.message}`);
      throw e;
    }
  }

  /** Notes by name, tolerant of typing errors; aliases count too. */
  byName(text: string, limit = 20): string[] {
    const q = foldCase(text).trim();
    if (!q) return [];
    const hits: { path: string; score: number }[] = [];
    for (const n of this.notes.values()) {
      const score = Math.max(fuzzyScore(q, titleOf(n.path)), fuzzyScore(q, n.path) - 200, ...n.meta.aliases.map((a) => fuzzyScore(q, a) - 1));
      if (score > 0) hits.push({ path: n.path, score });
    }
    return hits.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path, 'de')).slice(0, limit).map((h) => h.path);
  }

  graph(): { nodes: string[]; edges: [number, number][] } {
    const nodes = [...this.notes.keys()];
    const at = new Map(nodes.map((p, i) => [p, i]));
    const edges: [number, number][] = [];
    for (const [to, froms] of this.links()) {
      const t = at.get(to);
      if (t === undefined) continue;
      for (const f of froms) {
        const s = at.get(f);
        if (s !== undefined) edges.push([s, t]);
      }
    }
    return { nodes, edges };
  }
}
