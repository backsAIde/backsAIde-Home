import { titleOf } from '@backsaide/core';
import { useState } from 'preact/hooks';
import { actions } from './actions.js';
import { call } from './bridge.js';
import { stamp, when } from './format.js';
import { Icon } from './icons.js';
import { Pop } from './parts.js';
import { Reading } from './read.js';
import { store, useAsk } from './store.js';

/** Earlier states of the open note. Bringing one back keeps the present one in the history too. */
export function HistoryView({ close }: { close: () => void }) {
  const s = store.note;
  const path = s?.path ?? '';
  const list = useAsk(() => call('history', path), [path]);
  const [id, pick] = useState<string | null>(null);
  const at = id ?? list?.[0]?.id ?? null;
  const text = useAsk(() => (at ? call('historyRead', path, at) : Promise.resolve('')), [path, at]);
  if (!s) return null;
  const restore = (): void =>
    store.run(async () => {
      if (text === null || !(await s.flush())) return;
      close();
      await s.put(text);
      store.say('Der frühere Stand ist wieder da. Der bisherige liegt im Verlauf.');
    });
  return (
    <Pop cls="dlg wide" label="Verlauf der Notiz" close={close}>
      <div class="dh3">
        <h3>Verlauf von „{titleOf(path)}“</h3>
        {at && <button type="button" class="btn pri" disabled={text === null || text === s.text} onClick={restore}>Diesen Stand zurückholen</button>}
        <button type="button" class="btn ic" aria-label="Schließen" onClick={close}><Icon n="x" /></button>
      </div>
      {list?.length === 0 && <p class="empty">Noch kein früherer Stand. backsAIde Home hebt beim Schreiben von selbst Zwischenstände auf.</p>}
      {list && list.length > 0 && (
        <>
          <div class="times" role="listbox" aria-label="Zeitpunkte">
            {list.map((h) => <button type="button" role="option" aria-selected={h.id === at} class={h.id === at ? 'fc on' : 'fc'} title={stamp(h.time)} onClick={() => pick(h.id)}>{when(h.time)}</button>)}
          </div>
          <div class="pv">{text !== null && <Reading text={text} on={actions(path)} />}</div>
        </>
      )}
    </Pop>
  );
}
