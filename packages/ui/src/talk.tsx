import { sayable, sending, titleOf, understand, type Spoken, type SpokenWorld } from '@backsaide/core';
import { useEffect, useRef, useState } from 'preact/hooks';
import { agents, screens } from './agent-store.js';
import { call, desk, errorText } from './bridge.js';
import { commands } from './commands.js';
import { Icon } from './icons.js';
import { Pop } from './parts.js';
import { clock, record, refused, samples, type Recording } from './record.js';
import { risky } from './risky.js';
import { store } from './store.js';

/** After a sentence it ends by itself. */
const QUIET_S = 1.1;
/** So long text from a dictation program may still grow. */
const SETTLED_MS = 900;
/** An Enter that comes before its text still counts for so long. */
const EARLY_MS = 2500;

/** Where the words go when they are to be written: what had the cursor when the key was pressed. */
let target: { box: HTMLElement; tab: string } | null = null;
let into = false;
let finish: (() => void) | null = null;

function open(write: boolean): void {
  if (store.overlay?.t === 'talk') return finish?.();
  if (store.home?.locked !== false || !store.home.vault || store.question || store.choice) return;
  const el = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (write && el?.matches('input[type=password]')) return store.say('Passwörter werden nicht diktiert. Bitte tippe es ein.');
  const tab = el?.closest<HTMLElement>('[data-tab]')?.dataset.tab ?? '';
  const field = el?.matches('input, textarea, [contenteditable=true]') === true;
  target = el && (tab || field) ? { box: el, tab } : null;
  into = write;
  store.show({ t: 'talk' });
}
/** Says what this program is to do. */
export async function talk(): Promise<void> {
  open(false);
}
/** Writes what is said where the cursor is. */
export function dictate(tab = ''): void {
  open(true);
  if (tab) target = { box: document.body, tab };
}

const usable = (): ReturnType<typeof commands> => commands().filter((c) => c.name !== 'Mit der Stimme steuern' && c.name !== 'Diktieren');
async function world(): Promise<SpokenWorld> {
  const l = store.listing ?? (await call('list'));
  if (!agents.programs) await agents.look4programs();
  return {
    notes: l.notes.map((n) => n.title),
    areas: store.home?.recent.map((a) => a.name) ?? [],
    agents: agents.programs?.filter((p) => p.startable).map((p) => ({ id: p.id, name: p.name })) ?? [],
    commands: usable().map((c) => ({ name: c.name, words: c.words })),
  };
}

const pathOf = async (title: string): Promise<string | null> => (store.listing ?? (await call('list'))).notes.find((n) => n.title === title)?.path ?? null;

/** Undoes a spoken entry, unless the note was changed since. */
const undo = (r: { path: string; before: string; hash: string }): void =>
  store.run(async () => {
    const n = await call('read', r.path);
    if (n.hash !== r.hash) return store.say('Die Notiz wurde inzwischen geändert. Bitte dort selbst zurücknehmen.');
    await call('write', r.path, r.before, n.hash, store.home?.vault?.path ?? '');
    store.say('Zurückgenommen.');
  });

/** Does what was asked. Gives back a sentence when it could not be done. */
async function act(s: Spoken): Promise<string | null> {
  switch (s.do) {
    case 'notiz': {
      const p = await pathOf(s.name);
      if (!p) return 'Diese Notiz gibt es nicht mehr.';
      await store.open(p);
      return null;
    }
    case 'neu':
      await store.create(s.title, store.folder || null);
      return null;
    case 'suche':
      store.show({ t: 'notes', q: s.q });
      return null;
    case 'eintrag':
    case 'haken': {
      await store.save();
      let path = s.do === 'eintrag' ? await pathOf(s.list) : null;
      if (s.do === 'haken') {
        const all = await call('whereEntry', s.item, store.note?.path ?? null);
        if (all.length > 1) return `„${s.item}“ steht offen in mehreren Notizen. Öffne zuerst die richtige.`;
        path = all[0] ?? null;
      }
      const r = path ? await call('spokenEntry', s.do, path, s.item) : null;
      if (!r) return `„${s.item}“ steht in keiner Liste als offen.`;
      const where = r.path.slice(r.path.lastIndexOf('/') + 1, -3);
      store.say(s.do === 'eintrag' ? `„${r.name}“ steht jetzt auf „${where}“.` : `„${r.name}“ ist abgehakt, in „${where}“.`, { name: 'Rückgängig', run: () => undo(r) });
      return null;
    }
    case 'bereich': {
      const a = store.home?.recent.find((x) => x.name === s.name);
      if (!a) return 'Diesen Bereich gibt es nicht mehr.';
      await store.swap(() => desk('vaultRecent', a.path));
      return null;
    }
    case 'agent': {
      const tab = agents.s?.tabs.find((t) => t.agent === s.id && t.state !== 'beendet' && !t.job);
      store.showAgent();
      if (s.fresh && agents.programs?.some((p) => p.id === s.id && p.found)) await agents.open(s.id);
      else if (tab?.state === 'ruht') await agents.resume(tab.id);
      else if (tab) agents.go(tab.id);
      else if (agents.programs?.some((p) => p.id === s.id && p.found)) await agents.open(s.id);
      else return `${s.name} ist noch nicht auf diesem Rechner. Unter „Agenten“ lässt es sich installieren.`;
      return null;
    }
    case 'befehl':
      usable().find((c) => c.name === s.name)?.run();
      return null;
    case 'zurueck':
    case 'vor':
      await store.go(s.do === 'vor' ? 'forth' : 'back');
      return null;
    case 'zu':
      if (store.covered) store.leave();
      return null;
    default:
      return null;
  }
}

function describe(s: Spoken): string {
  if (s.do === 'befehl') return `„${s.name}“ ausführen`;
  return 'Ausführen';
}

/** Words for a conversation. An agent that asks for permission never gets its answer by voice. */
async function tellAgent(id: string, text: string, send: boolean): Promise<void> {
  const t = agents.s?.tabs.find((x) => x.id === id);
  const keep = async (why: string): Promise<void> => {
    if (text) await navigator.clipboard.writeText(text);
    store.say(text ? `${why} Der Text liegt in der Zwischenablage.` : why);
  };
  if (!t || t.state === 'ruht' || t.state === 'beendet') return keep('Diese Sitzung läuft nicht.');
  if (t.state === 'wartet') return keep('Der Agent hat eine Frage. Die beantwortest du bitte selbst.');
  if (!send) return screens.say(id, text);
  // Only what stands in its line is sent: the service looks for it there before it presses Enter.
  if (!text) return keep('Zum Absenden drück hier bitte selbst die Eingabetaste.');
  const [r] = await call('askAll', [id], text);
  if (r?.problem) await keep(`${t.title} ${r.problem}.`);
}

/** Puts words into the field that had the cursor. „Absenden“ at the end presses Enter there. */
function writeInto(raw: string, t: NonNullable<typeof target> | null): boolean {
  const { text, send } = sending(raw);
  if (t?.tab) {
    store.run(() => tellAgent(t.tab, text, send));
    return true;
  }
  const el = t?.box;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (!el.isConnected) return false;
    el.focus();
    const [a, b] = [el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length];
    const gap = a > 0 && !/\s$/.test(el.value.slice(0, a)) ? ' ' : '';
    el.setRangeText(gap + text, a, b, 'end');
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    if (send) {
      if (el.form) el.form.requestSubmit();
      else el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    }
    return true;
  }
  if (!store.editor || store.reading) return false;
  store.editor.insert(`${text} `);
  return true;
}

type Stage = 'start' | 'hoert' | 'versteht' | 'fertig';

/** Speak or type what is to happen. The words of a dictation program are taken from the field like typed ones. */
export function Talk({ close }: { close: () => void }) {
  const write = into;
  const foreign = store.home?.settings.appearance.foreignEar === true;
  const [stage, to] = useState<Stage>('start');
  const [time, setTime] = useState(0);
  const [loud, setLoud] = useState(0);
  const [text, setText] = useState('');
  const [said, say] = useState('');
  const [offers, setOffers] = useState<string[]>([]);
  const [ask, setAsk] = useState<Spoken | null>(null);
  const [ready, setReady] = useState<boolean | null>(null);
  const rec = useRef<Recording | null>(null);
  const gone = useRef(false);
  const waits = useRef<Spoken | null>(null);
  waits.current = ask;
  const goal = useRef(target);
  const field = useRef<HTMLInputElement>(null);
  const timer = useRef(0);
  /** When Enter was pressed with nothing to send yet. */
  const early = useRef(0);
  /** Words came from another program: this one stops listening. */
  const deaf = useRef(false);
  const [help, setHelp] = useState(false);

  const use = async (raw: string): Promise<void> => {
    clearTimeout(timer.current);
    const line = raw.trim();
    if (!line || gone.current) return;
    say('');
    setOffers([]);
    setHelp(false);
    if (write) {
      close();
      // The window gives the cursor back first.
      setTimeout(() => {
        if (!writeInto(line, goal.current)) {
          void navigator.clipboard.writeText(line).then(() => store.say('Hier war kein Feld zum Schreiben. Der Text liegt in der Zwischenablage.'));
        }
      }, 30);
      return;
    }
    const s = understand(line, await world());
    if (gone.current) return;
    if (waits.current) {
      if (s.do === 'ja') return run(waits.current);
      setAsk(null);
      if (s.do === 'nein') return say('Nichts getan.');
    }
    if (s.do === 'nein') return close();
    // What is said or pasted next takes the place of what stands there.
    field.current?.select();
    if (s.do === 'hilfe') return setHelp(true);
    if (s.do === 'unklar' || s.do === 'ja') {
      say(`„${line}“ habe ich nicht verstanden. Es wurde nichts getan.`);
      setOffers(s.do === 'unklar' ? s.offers : []);
      return;
    }
    if (s.do === 'befehl' && risky(s.name)) {
      setAsk(s);
      setText('');
      return say(`„${s.name}“${store.note && !store.mail ? `, offen ist „${titleOf(store.note.path)}“` : ''}. Wirklich? Sag „Bestätigen“ oder drück den Knopf.`);
    }
    await run(s);
  };
  const run = async (s: Spoken): Promise<void> => {
    close();
    // Closing comes first, so that what opens now is not closed with it.
    await new Promise((r) => setTimeout(r, 0));
    store.run(async () => {
      const problem = await act(s);
      if (problem) store.say(problem);
    });
  };

  const hear = async (): Promise<void> => {
    if (rec.current || gone.current) return;
    deaf.current = false;
    field.current?.focus();
    say('');
    setHelp(false);
    setText('');
    setTime(0);
    let voice = 0;
    let quiet = 0;
    let floor = 1;
    try {
      void call('speechReady').catch(() => undefined);
      rec.current = await record(
        (s, l) => {
          setTime(s);
          setLoud(l);
          // Louder than the room is speech; the room itself is what was quietest so far.
          floor = Math.min(floor, Math.max(0.005, l));
          if (l > Math.max(0.05, floor * 4)) {
            voice++;
            quiet = s;
          }
          if (!write && voice >= 3 && s - quiet > QUIET_S) rec.current?.stop();
          else if (s > (write ? 28 : 12)) rec.current?.stop();
        },
        (b) => {
          rec.current = null;
          to('versteht');
          void samples(b)
            .then((x) => call('speech', x, true))
            .then(
              (t) => {
                if (gone.current || deaf.current) return;
                to('fertig');
                setText(t);
                if (t) void use(t).catch((e: unknown) => say(errorText(e)));
                else say('Es war nichts zu verstehen. War das Mikrofon an und nah genug?');
              },
              (e: unknown) => !gone.current && !deaf.current && (to('fertig'), say(errorText(e))),
            );
        },
      );
      if (gone.current || deaf.current) {
        rec.current.drop();
        rec.current = null;
        return;
      }
      to('hoert');
    } catch (e) {
      void call('speechStop').catch(() => undefined);
      to('fertig');
      say(refused(e) ?? errorText(e));
    }
  };

  useEffect(() => {
    finish = () => (rec.current ? rec.current.stop() : void hear());
    store.run(async () => {
      const has = (await call('modules')).some((m) => m.id === 'sprache' && m.state === 'da');
      if (gone.current) return;
      setReady(has);
      if (has && !foreign) await hear();
      else to('fertig');
    });
    return () => {
      finish = null;
      gone.current = true;
      clearTimeout(timer.current);
      rec.current?.drop();
      void call('speechStop').catch(() => undefined);
    };
  }, []);
  const stopListening = (): void => {
    deaf.current = true;
    rec.current?.drop();
    rec.current = null;
    void call('speechStop').catch(() => undefined);
    to('fertig');
  };
  // A button that had the keyboard may be gone: Enter then went nowhere.
  useEffect(() => {
    if (document.activeElement === null || document.activeElement === document.body) field.current?.focus();
  });
  const enter = (): void => {
    clearTimeout(timer.current);
    if (rec.current && !text.trim()) return rec.current.stop();
    if (stage === 'versteht') return;
    if (!text.trim()) {
      early.current = Date.now();
      return;
    }
    if (stage !== 'fertig') stopListening();
    store.run(() => use(text));
  };
  const switchEar = (on: boolean): void => {
    store.setAppearance({ foreignEar: on });
    stopListening();
    field.current?.focus();
    if (!on && ready) void hear();
  };

  return (
    <Pop cls="dlg small talk" label={write ? 'Diktieren' : 'Mit der Stimme steuern'} close={close}>
      <div class="dh3"><h3>{write ? 'Diktieren' : 'Was soll ich tun?'}</h3><button type="button" class="btn ic" aria-label="Schließen" onClick={close}><Icon n="x" /></button></div>
      <form class="db" onSubmit={(e) => (e.preventDefault(), store.run(() => use(text)))}>
        <input
          ref={field} class="in wide" data-first value={text} aria-label={write ? 'Text zum Schreiben' : 'Befehl'} spellcheck={false}
          placeholder={foreign ? 'Jetzt in dein Diktierprogramm sprechen' : write ? 'Sprich, oder tippe hier' : 'Sprich, oder tippe zum Beispiel: Öffne den Kalender'}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.isComposing) return;
            e.preventDefault();
            if (!e.repeat) enter();
          }}
          onInput={(e) => {
            const v = e.currentTarget.value;
            const { inputType: typed, data } = e as unknown as InputEvent;
            setText(v);
            clearTimeout(timer.current);
            // A dictation program puts the whole sentence in at once; then it needs no Enter.
            const atOnce = v.trim() !== '' && (typed === 'insertFromPaste' || Math.max(v.length - text.length, data?.length ?? 0) > 3);
            const waited = Date.now() - early.current < EARLY_MS;
            const listening = stage !== 'fertig';
            if (v.trim() && listening) stopListening();
            if (atOnce && (foreign || waited || listening)) timer.current = window.setTimeout(() => store.run(() => use(v)), waited ? 250 : SETTLED_MS);
            if (v.trim()) early.current = 0;
          }}
        />
        {stage === 'hoert' && (
          <>
            <p class="rec" role="timer"><i />{clock(time)}</p>
            <span class="meter wide loud" aria-hidden="true"><i style={{ width: `${Math.round(loud * 100)}%` }} /></span>
          </>
        )}
        {stage === 'versteht' && <p class="note-s" role="status">Einen Moment …</p>}
        {said && <p class="lead" role="status">{said}</p>}
        {offers.length > 0 && <div class="fs">{offers.map((o) => <button type="button" class="fc" onClick={() => store.run(() => use(o))}>{o}</button>)}</div>}
        {help && <div><p class="note-s">Das kannst du zum Beispiel sagen, auch mit eigenen Worten. Jede Funktion der Suche geht beim Namen.</p><ul class="says">{sayable().map((x) => <li>{x}</li>)}</ul></div>}
        {stage === 'fertig' && !said && !help && !write && <p class="note-s">Zum Beispiel: „Neue Notiz Einkauf“, „Suche Tomaten“, „Schreib Milch auf die Einkaufsliste“, „Hake Brot ab“, „Wechsle zu Claude“.</p>}
        {write && stage !== 'fertig' && <p class="note-s">Drück noch einmal F9, wenn du fertig bist. „Absenden“ am Ende drückt die Eingabetaste.</p>}
        {ready === false && !foreign && <p class="note-s">Für die eigene Spracherkennung fehlt noch das Modul Sprachnotiz. Tippen geht schon.</p>}
        <label class="tick"><input type="checkbox" checked={foreign} onChange={(e) => switchEar(e.currentTarget.checked)} />Ich spreche in mein eigenes Diktierprogramm, zum Beispiel Wispr Flow</label>
        <div class="df">
          {!write && !help && stage === 'fertig' && <button type="button" class="btn line" onClick={() => (setHelp(true), field.current?.focus())}>Was kann ich sagen?</button>}
          {ready === false && !foreign && <button type="button" class="btn line" onClick={() => store.show({ t: 'settings', at: 'module' })}>Modul laden</button>}
          {ready && !foreign && stage === 'fertig' && <button type="button" class="btn line" onClick={() => void hear()}>Noch einmal sprechen</button>}
          {stage === 'hoert' && <button type="button" class="btn line" onClick={() => rec.current?.stop()}>Fertig gesprochen</button>}
          {ask ? <button type="button" class="btn pri" onClick={() => store.run(() => run(ask))}>{describe(ask)}</button> : <button type="submit" class="btn pri" disabled={!text.trim()}>{write ? 'Schreiben' : 'Ausführen'}</button>}
        </div>
      </form>
    </Pop>
  );
}
