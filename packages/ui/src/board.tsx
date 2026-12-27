import { addCard, addLane, editCard, moveCard, parseBoard, tickTask, type BoardCard } from '@backsaide/core';
import { useMemo, useState } from 'preact/hooks';
import { actions } from './actions.js';
import { Icon } from './icons.js';
import { Menu } from './parts.js';
import { Reading } from './read.js';
import type { Session } from './session.js';
import { store } from './store.js';

interface Spot {
  lane: number;
  index: number;
}

/** A note of the Kanban plugin as a board. Every step changes the lines of the note, nothing else. */
export function Board({ s }: { s: Session }) {
  const lanes = useMemo(() => parseBoard(s.text), [s.text]);
  const [from, drag] = useState<Spot | null>(null);
  const [over, hover] = useState<Spot | null>(null);
  const on = useMemo(() => actions(s.path), [s.path]);
  if (!lanes) return null;
  const put = (next: string | null): void => {
    if (next === null) store.say('Die Tafel hat sich inzwischen geändert. Bitte noch einmal.');
    else store.run(() => s.put(next));
  };
  const drop = (to: Spot): void => {
    if (from) {
      // Within one lane the card itself leaves its place first.
      const index = from.lane === to.lane && to.index > from.index ? to.index - 1 : to.index;
      if (from.lane !== to.lane || index !== from.index) put(moveCard(s.text, from, { lane: to.lane, index }));
    }
    drag(null);
    hover(null);
  };
  const tick = (c: BoardCard): void => {
    put(tickTask(s.text, c.line, c.raw, !c.done)?.text ?? null);
  };
  const edit = async (at: Spot, c: BoardCard): Promise<void> => {
    const text = await store.ask({ title: 'Karte ändern', label: 'Text', value: c.text.split('\n')[0] ?? '', ok: 'Ändern' });
    if (text !== null) put(editCard(s.text, at.lane, at.index, text));
  };
  const remove = async (at: Spot): Promise<void> => {
    if ((await store.ask({ title: 'Karte entfernen?', text: 'Der jetzige Stand der Tafel bleibt im Verlauf der Notiz.', ok: 'Entfernen' })) !== null) put(editCard(s.text, at.lane, at.index, null));
  };
  const card = async (lane: number, title: string): Promise<void> => {
    const text = await store.ask({ title: `Neue Karte in „${title}“`, label: 'Text', ok: 'Anlegen' });
    if (text?.trim()) put(addCard(s.text, lane, text));
  };
  const lane = async (): Promise<void> => {
    const title = await store.ask({ title: 'Neue Spalte', label: 'Name', ok: 'Anlegen' });
    if (title?.trim()) put(addLane(s.text, title));
  };
  const allow = (e: DragEvent, to: Spot): void => {
    if (!from) return;
    e.preventDefault();
    e.stopPropagation();
    if (over?.lane !== to.lane || over.index !== to.index) hover(to);
  };
  return (
    <div class="bd">
      {lanes.map((l, i) => (
        <section class="bdl" aria-label={l.title} onDragOver={(e) => allow(e, { lane: i, index: l.cards.length })} onDrop={(e) => (e.preventDefault(), drop(over ?? { lane: i, index: l.cards.length }))}>
          <h3>{l.title || 'Ohne Namen'} <small>{l.cards.length}</small></h3>
          {l.cards.map((c, k) => (
            <div class={`bdc${c.done ? ' done' : ''}${from?.lane === i && from.index === k ? ' drag' : ''}${from && over?.lane === i && over.index === k ? ' here' : ''}`} draggable onDragStart={(e) => (e.dataTransfer?.setData('text/plain', ''), drag({ lane: i, index: k }))} onDragEnd={() => (drag(null), hover(null))} onDragOver={(e) => allow(e, { lane: i, index: k })}>
              {c.boxed && <button type="button" role="checkbox" aria-checked={c.done} aria-label={`${c.text.split('\n')[0]} erledigt`} class={c.done ? 'cb on' : 'cb'} onClick={() => tick(c)}>{c.done && <Icon n="check" />}</button>}
              <Reading text={c.text || ' '} on={on} />
              <Menu
                right
                cls="btn ic"
                label={`Karte „${c.text.split('\n')[0]}“`}
                items={[
                  { name: 'Ändern', icon: 'pen', run: () => store.run(() => edit({ lane: i, index: k }, c)) },
                  ...(k > 0 ? [{ name: 'Nach oben', icon: 'up' as const, run: () => put(moveCard(s.text, { lane: i, index: k }, { lane: i, index: k - 1 })) }] : []),
                  ...(k < l.cards.length - 1 ? [{ name: 'Nach unten', icon: 'down' as const, run: () => put(moveCard(s.text, { lane: i, index: k }, { lane: i, index: k + 1 })) }] : []),
                  ...lanes.flatMap((x, n) => (n === i ? [] : [{ name: `Nach „${x.title}“`, icon: 'right' as const, run: () => put(moveCard(s.text, { lane: i, index: k }, { lane: n, index: x.cards.length })) }])),
                  null,
                  { name: 'Entfernen', icon: 'bin', run: () => store.run(() => remove({ lane: i, index: k })) },
                ]}
              >
                <Icon n="more" />
              </Menu>
            </div>
          ))}
          <button type="button" class={from && over?.lane === i && over.index === l.cards.length ? 'btn bdn here' : 'btn bdn'} onClick={() => store.run(() => card(i, l.title))}><Icon n="plus" small />Neue Karte</button>
        </section>
      ))}
      <button type="button" class="btn line bdp" onClick={() => store.run(lane)}><Icon n="plus" small />Neue Spalte</button>
    </div>
  );
}
