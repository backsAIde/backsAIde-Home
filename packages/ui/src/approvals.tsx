import type { Approval, ApprovalLine } from '@backsaide/service';
import { dirOf, titleOf } from '@backsaide/core';
import { useMemo, useState } from 'preact/hooks';
import { agents } from './agent-store.js';
import { call } from './bridge.js';
import { lineDiff } from './diff.js';
import { folderText, many } from './format.js';
import { Icon } from './icons.js';
import { Pop } from './parts.js';
import { store, useAsk } from './store.js';

const decide = async (a: ApprovalLine, yes: boolean): Promise<void> => {
  await call('agentDecide', a.id, yes);
  store.say(yes ? 'Erlaubt.' : 'Abgelehnt. Der Agent erfährt es.');
};
const about = (a: ApprovalLine): string => (a.note ? `„${titleOf(a.note)}“` : (a.facts?.map(([, v]) => v).join(', ') ?? ''));

/** One line above the status bar: an agent wants something. It is there wherever the person is. */
export function ApprovalBar() {
  const all = agents.s?.approvals ?? [];
  const a = all[0];
  // The details are open: the same question is not asked twice.
  if (!a || agents.look) return null;
  const look = (): void => ((agents.look = a.id), store.bump());
  return (
    <div class="bar appr" role="alert">
      <Icon n="lock" small />
      <span><b>{a.agent}: {a.title}</b> {about(a)}{all.length > 1 && <small> und {many(all.length - 1, 'weitere Freigabe', 'weitere Freigaben')}</small>}</span>
      <button type="button" class="btn line" onClick={() => store.run(() => decide(a, false))}>Ablehnen</button>
      {/* What leaves the notes is looked at first. */}
      {a.note ? <><button type="button" class="btn line" onClick={look}>Ansehen</button><button type="button" class="btn pri" onClick={() => store.run(() => decide(a, true))}>Erlauben</button></> : <button type="button" class="btn pri" onClick={look}>Ansehen</button>}
    </div>
  );
}

function Changes({ note }: { note: NonNullable<Approval['note']> }) {
  const lines = useMemo(() => lineDiff(note.before ?? '', note.after), [note.path, note.before, note.after]);
  return (
    <>
      <p class="lead">{note.before === null ? 'Neue Notiz' : 'Notiz'} „{titleOf(note.path)}“{dirOf(note.path) ? ` im Ordner ${folderText(dirOf(note.path))}` : ''}</p>
      <div class="dif">
        {lines.map((l) => (l.t === 'gap' ? <div class="gap">{many(l.n, 'Zeile', 'Zeilen')} unverändert</div> : <div class={`l-${l.t}`}><i>{l.t === 'add' ? '+' : l.t === 'del' ? '−' : ''}</i><span>{l.text || ' '}</span></div>))}
        {lines.length === 0 && <p class="muted">Der Text bleibt, wie er ist.</p>}
      </div>
    </>
  );
}

export function ApprovalLook() {
  const [busy, set] = useState(false);
  const a = agents.s?.approvals.find((x) => x.id === agents.look);
  const all = useAsk(() => (a ? call('agentApproval', a.id) : Promise.resolve(null)), [a?.id]);
  // Nothing can be allowed before it is there to be read.
  if (!a || all?.id !== a.id) return null;
  const close = (): void => ((agents.look = ''), store.bump());
  const go = (yes: boolean): void => {
    set(true);
    store.run(() => decide(a, yes).finally(() => set(false)));
  };
  return (
    <Pop cls="dlg appl" label={a.title} close={close}>
      <div class="dh3"><h3>{a.agent}: {a.title}</h3><button type="button" class="btn ic" aria-label="Später entscheiden" title="Später entscheiden" onClick={close}><Icon n="x" /></button></div>
      <div class="db">
        {all.note && <Changes note={all.note} />}
        {a.facts && <dl class="facts">{a.facts.map(([k, v]) => <div><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
        {all.text !== undefined && <div class="box raw">{all.text}</div>}
      </div>
      <div class="df">
        <button type="button" class="btn line" data-first disabled={busy} onClick={() => go(false)}>Ablehnen</button>
        <button type="button" class="btn pri" disabled={busy} onClick={() => go(true)}>{a.yes ?? 'Erlauben'}</button>
      </div>
    </Pop>
  );
}
