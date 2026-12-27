import { embedKindOf, inlineText, parseNote, wikiLabel, type Block, type Inline } from '@backsaide/core';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { call, fileUrl } from './bridge.js';
import { Icon } from './icons.js';

/** What a rendered note can do. Without `tick` its tasks only show their state. */
export interface ReadActions {
  source: string;
  link: (target: string, subpath: string) => void;
  web: (url: string) => void;
  file: (path: string) => void;
  tag?: ((tag: string) => void) | undefined;
  tick?: ((index: number) => void) | undefined;
}

const CALLOUTS: Record<string, string> = { note: 'Hinweis', info: 'Info', tip: 'Tipp', warning: 'Achtung', danger: 'Gefahr', question: 'Frage', todo: 'Zu tun', success: 'Erledigt', example: 'Beispiel', quote: 'Zitat', abstract: 'Kurzfassung', bug: 'Fehler', failure: 'Fehlgeschlagen' };
export const calloutName = (kind: string): string => CALLOUTS[kind.toLowerCase()] ?? kind.charAt(0).toUpperCase() + kind.slice(1);
export const isWeb = (url: string): boolean => /^(https?:|mailto:)/i.test(url);

const TAGS = /(^|[\s(])(#[\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;

function Text({ s, on }: { s: string; on: ReadActions }) {
  const out: ComponentChildren[] = [];
  let at = 0;
  for (const m of s.matchAll(TAGS)) {
    const from = m.index + (m[1]?.length ?? 0);
    const tag = m[2] ?? '';
    out.push(s.slice(at, from), <button type="button" class="tg" onClick={() => on.tag?.(tag.slice(1))}>{tag}</button>);
    at = from + tag.length;
  }
  return <>{out}{s.slice(at)}</>;
}

export const embedTarget = (target: string, subpath: string): string => (/\.pdf$/i.test(target) && subpath ? `${target}#${subpath.replace(/^#/, '')}` : target);

/** A picture, recording or other file of the vault. Pictures from the internet are not loaded: that would tell a stranger when the note is read. */
/** A link inside the notes has no address of its own; so that Tab finds it and it is read out as one, it says what it is. */
const Go = ({ run, title, children }: { run: () => void; title?: string; children: ComponentChildren }) => (
  <a class="wl" role="link" tabIndex={0} {...(title ? { title } : {})} onClick={run} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), run())}>{children}</a>
);

export function Embed({ target: given, alt, on }: { target: string; alt: string; on: ReadActions }) {
  // Only a PDF has pages: `Bericht.pdf#page=3`.
  const [target = given, place = ''] = /\.pdf#/i.test(given) ? given.split('#') : [given];
  const [path, setPath] = useState<string | null | undefined>(undefined);
  const web = isWeb(target);
  useEffect(() => {
    let here = true;
    if (!web) void call('resolve', target, on.source).then((p) => here && setPath(p), () => here && setPath(null));
    return () => {
      here = false;
    };
  }, [target, on.source, web]);
  if (web) return <Go title={target} run={() => on.web(target)}>{alt || 'Bild im Internet, zum Öffnen anklicken'}</Go>;
  if (path === undefined) return <span data-wait />;
  if (path === null) return <span class="lost"><Icon n="clip" small />{target} fehlt</span>;
  const width = /^\d{1,4}(x\d{1,4})?$/.test(alt) ? parseInt(alt, 10) : undefined;
  switch (embedKindOf(path)) {
    case 'image':
      return <img src={fileUrl(path)} alt={width ? path : alt || path} {...(width ? { width } : {})} onClick={() => on.file(path)} />;
    case 'audio':
      return <audio controls preload="metadata" src={fileUrl(path)} />;
    case 'video':
      return <video controls preload="metadata" src={fileUrl(path)} />;
    case 'pdf': {
      const page = /page=(\d{1,5})/.exec(place)?.[1];
      return (
        <span class="pdf">
          <iframe src={`${fileUrl(path)}#navpanes=0${page ? `&page=${page}` : ''}`} title={path} loading="lazy" />
          <button type="button" class="filechip" title="Im eigenen Programm öffnen" onClick={() => on.file(path)}><Icon n="open" small />{path.slice(path.lastIndexOf('/') + 1)}</button>
        </span>
      );
    }
    case 'note':
      return <Go run={() => on.link(target, '')}>{alt || target}</Go>;
    default:
      return <button type="button" class="filechip" onClick={() => on.file(path)}><Icon n="clip" small />{path.slice(path.lastIndexOf('/') + 1)}</button>;
  }
}

export function Inlines({ c, on }: { c: Inline[]; on: ReadActions }): preact.JSX.Element {
  return (
    <>
      {c.map((x) => {
        switch (x.t) {
          case 'text':
            return <Text s={x.s} on={on} />;
          case 'strong':
            return <strong><Inlines c={x.c} on={on} /></strong>;
          case 'em':
            return <em><Inlines c={x.c} on={on} /></em>;
          case 'del':
            return <del><Inlines c={x.c} on={on} /></del>;
          case 'mark':
            return <mark><Inlines c={x.c} on={on} /></mark>;
          case 'code':
          case 'math':
            return <code>{x.s}</code>;
          case 'link':
            return <Go title={x.href} run={() => (isWeb(x.href) ? on.web(x.href) : on.link(decode(x.href), ''))}>{x.c.length ? <Inlines c={x.c} on={on} /> : x.href}</Go>;
          case 'wiki':
            return <Go run={() => on.link(x.target, x.subpath)}>{wikiLabel(x)}</Go>;
          case 'embed':
            return <Embed target={embedTarget(x.target, x.subpath)} alt={x.display ?? ''} on={on} />;
          case 'image':
            return <Embed target={isWeb(x.src) ? x.src : decode(x.src)} alt={x.alt} on={on} />;
          case 'br':
            return <br />;
        }
      })}
    </>
  );
}

export function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export function Table({ head, rows, on }: { head: Inline[][]; rows: Inline[][][]; on: ReadActions }) {
  const number = head.map((_, i) => rows.length > 0 && rows.every((r) => /^[-+]?[\d.,]+\s*(€|%|\$)?$/.test(inlineText(r[i] ?? []).trim() || '0')));
  const cls = (i: number): string | undefined => (number[i] ? 'n' : undefined);
  return (
    <div class="tw">
      <table class="t">
        <thead><tr>{head.map((h, i) => <th class={cls(i)}><Inlines c={h} on={on} /></th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr>{head.map((_, i) => <td class={cls(i)}><Inlines c={r[i] ?? []} on={on} /></td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function Blocks({ blocks, on, next }: { blocks: Block[]; on: ReadActions; next: () => number }): preact.JSX.Element {
  return (
    <>
      {blocks.map((b) => {
        switch (b.t) {
          case 'heading': {
            const H = `h${Math.min(6, b.level)}` as 'h1';
            return <H data-h={inlineText(b.c)}><Inlines c={b.c} on={on} /></H>;
          }
          case 'para':
            return <p><Inlines c={b.c} on={on} /></p>;
          case 'list': {
            const items = b.items.map((it) => {
              const i = it.task === null ? -1 : next();
              const done = it.task !== null && it.task !== ' ';
              return (
                <li class={it.task === null ? undefined : done ? 'task done' : 'task'}>
                  {it.task !== null && <button type="button" role="checkbox" aria-checked={done} aria-label={inlineText(it.c)} disabled={!on.tick} class={done ? 'cb on' : 'cb'} onClick={() => on.tick?.(i)}>{done && <Icon n="check" />}</button>}
                  <div><span><Inlines c={it.c} on={on} /></span><Blocks blocks={it.children} on={on} next={next} /></div>
                </li>
              );
            });
            return b.ordered ? <ol start={b.start}>{items}</ol> : <ul>{items}</ul>;
          }
          case 'quote':
            return b.callout === null ? (
              <blockquote><Blocks blocks={b.blocks} on={on} next={next} /></blockquote>
            ) : (
              <div class={`callout k-${b.callout.toLowerCase().replace(/[^a-z-]/g, '')}`}>
                <div class="h">{b.title.length ? <Inlines c={b.title} on={on} /> : calloutName(b.callout)}</div>
                <Blocks blocks={b.blocks} on={on} next={next} />
              </div>
            );
          case 'code':
          case 'math':
            return <pre><code>{b.text}</code></pre>;
          case 'table':
            return <Table head={b.head} rows={b.rows} on={on} />;
          case 'hr':
            return <hr />;
        }
      })}
    </>
  );
}

export function Reading({ text, on }: { text: string; on: ReadActions }) {
  const note = useMemo(() => parseNote(text), [text]);
  let n = 0;
  return <div class="read">{note.blocks.length ? <Blocks blocks={note.blocks} on={on} next={() => n++} /> : <p class="muted">Diese Notiz ist leer.</p>}</div>;
}
