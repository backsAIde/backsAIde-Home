import { formatDate, isJsonCanvasPath } from '@backsaide/core';
import { useEffect, useRef, useState } from 'preact/hooks';
import { call, errorText } from './bridge.js';
import { embeds } from './editor.js';
import { Icon } from './icons.js';
import { Pop } from './parts.js';
import { clock, record, refused, samples, type Recording } from './record.js';
import { store } from './store.js';

type Stage = 'start' | 'nimmt' | 'schreibt' | 'fertig' | 'fehler';

/** Ends the recording that is running. */
let finish: (() => void) | null = null;

/** Speak, read what was understood, keep it. The microphone is only on while the time runs. */
export function Voice({ close }: { close: () => void }) {
  const [stage, to] = useState<Stage>('start');
  const [time, setTime] = useState(0);
  const [loud, setLoud] = useState(0);
  const [text, setText] = useState('');
  const [keep, setKeep] = useState(false);
  /** The note that has the words already, while the recording could not be put there yet. */
  const [kept, setKept] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const rec = useRef<Recording | null>(null);
  const sound = useRef<Blob | null>(null);
  const gone = useRef(false);
  const note = store.note;

  const understand = async (): Promise<void> => {
    if (!sound.current) return;
    to('schreibt');
    try {
      const t = await call('speech', await samples(sound.current));
      if (gone.current) return;
      setText(t);
      setProblem(t ? '' : 'Es war nichts zu verstehen. War das Mikrofon an und nah genug?');
      to('fertig');
    } catch (e) {
      if (gone.current) return;
      setProblem(errorText(e));
      to('fehler');
    }
  };

  const begin = async (): Promise<void> => {
    setProblem('');
    setTime(0);
    sound.current = null;
    try {
      const r = await record(
        (s, l) => (setTime(s), setLoud(l)),
        (b) => {
          sound.current = b;
          void understand();
        },
      );
      rec.current = r;
      if (gone.current) return r.drop();
      to('nimmt');
    } catch (e) {
      setProblem(refused(e) ?? errorText(e));
      to('fehler');
    }
  };

  useEffect(() => {
    void begin();
    finish = () => rec.current?.stop();
    return () => {
      finish = null;
      gone.current = true;
      rec.current?.drop();
      void call('speechStop').catch(() => undefined);
    };
  }, []);

  /** Asked before spoken words are thrown away. */
  const leave = (): void =>
    store.run(async () => {
      if ((stage === 'nimmt' && time > 3) || stage === 'schreibt' || (stage === 'fertig' && text)) {
        if ((await store.ask({ title: 'Sprachnotiz verwerfen?', text: 'Aufnahme und Text gehen dabei verloren.', ok: 'Verwerfen', cancel: 'Zurück' })) === null) return;
      }
      close();
    });

  /** The dialog closes only once the words are kept: if that fails, they are still here to try again. */
  const save = (where: 'hier' | 'heute' | 'neu'): void =>
    store.run(async () => {
      const now = new Date();
      const file = async (path: string): Promise<string> => {
        if (!keep || !sound.current) return '';
        return embeds([await call('attach', path, `Aufnahme ${formatDate(now, 'YYYY-MM-DD HH-mm-ss')}.webm`, new Uint8Array(await sound.current.arrayBuffer()))], path);
      };
      const clean = text.trim();
      if (where === 'hier' && note) {
        const at = await file(note.path);
        const whole = `${clean}${at ? `\n${at}` : ''}`;
        // Read or seen as a board, there is no cursor: then it goes to the end.
        if (store.editor && (!store.reading || isJsonCanvasPath(note.path))) {
          close();
          return store.editor.insert(whole);
        }
        await store.save();
        await call('appendLine', note.path, whole);
        close();
        return store.say('Steht am Ende der Notiz.');
      }
      if (where === 'heute') {
        const path = kept ?? (await call('quickAdd', clean));
        setKept(path);
        const at = await file(path);
        if (at) await call('appendLine', path, at);
        close();
        return store.say('Steht in der Notiz von heute.', { name: 'Öffnen', run: () => store.run(() => store.open(path)) });
      }
      const title = `Sprachnotiz ${formatDate(now, 'YYYY-MM-DD HH-mm')}`;
      const path = kept ?? (await call('newNote', null, title, `${clean}\n`)).path;
      setKept(path);
      const at = await file(path);
      if (at) await call('appendLine', path, at);
      close();
      await store.open(path);
    });

  return (
    <Pop cls="dlg voice" label="Sprachnotiz" close={leave}>
      <div class="dh3"><h3>Sprachnotiz</h3><button type="button" class="btn ic" aria-label="Schließen" onClick={leave}><Icon n="x" /></button></div>
      <div class="db">
        {stage === 'start' && <p class="lead" role="status">Mikrofon wird eingeschaltet …</p>}
        {stage === 'nimmt' && (
          <>
            <p class="rec" role="timer"><i />{clock(time)}</p>
            <span class="meter wide loud" aria-hidden="true"><i style={{ width: `${Math.round(loud * 100)}%` }} /></span>
            <p class="note-s">Sprich einfach. Der Text entsteht auf diesem Rechner, nichts davon geht ins Internet.</p>
          </>
        )}
        {stage === 'schreibt' && <p class="lead" role="status">Schreibt auf, was du gesagt hast … Das dauert höchstens etwa so lange wie die Aufnahme.</p>}
        {(stage === 'fertig' || stage === 'fehler') && problem && <p class="lead wa" role="alert">{problem}</p>}
        {stage === 'fertig' && (
          <>
            <textarea class="in wide area" rows={8} aria-label="Verstandener Text" value={text} readOnly={kept !== null} onInput={(e) => setText(e.currentTarget.value)} />
            <label class="tick"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.currentTarget.checked)} />Aufnahme zum Anhören behalten</label>
          </>
        )}
      </div>
      <div class="df">
        {stage === 'nimmt' && <button type="button" class="btn pri" data-first onClick={() => rec.current?.stop()}>Fertig</button>}
        {stage === 'fehler' && sound.current && <button type="button" class="btn line" onClick={() => void understand()}>Noch einmal versuchen</button>}
        {(stage === 'fertig' || stage === 'fehler') && kept === null && <button type="button" class="btn line" onClick={() => void begin()}>Neu aufnehmen</button>}
        {stage === 'fertig' && text.trim() && (
          <>
            {kept === null && <button type="button" class="btn line" onClick={() => save('heute')}>In die Notiz von heute</button>}
            <button type="button" class={note && kept === null ? 'btn line' : 'btn pri'} onClick={() => save('neu')}>{kept === null ? 'Als neue Notiz' : 'Noch einmal versuchen'}</button>
            {note && kept === null && <button type="button" class="btn pri" onClick={() => save('hier')}>Hier einfügen</button>}
          </>
        )}
      </div>
    </Pop>
  );
}

/** Opens the recording, or first the place where the module is fetched. */
export async function speak(): Promise<void> {
  // The same button ends what it began.
  if (store.overlay?.t === 'voice') return finish?.();
  const m = (await call('modules')).find((x) => x.id === 'sprache');
  if (m?.state === 'da') return store.show({ t: 'voice' });
  store.show({ t: 'settings', at: 'module' });
  store.say(m?.state === 'lädt' ? 'Die Sprachnotiz wird noch geladen.' : 'Die Sprachnotiz muss einmal geladen werden.');
}
