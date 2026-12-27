import { LANG, titleOf, periodicPath, type Lang } from '@backsaide/core';
import type { Appearance } from '@backsaide/service';
import { useEffect, useRef, useState } from 'preact/hooks';
import { AgentSettings } from './agent-settings.js';
import { BackupSettings } from './backup.js';
import { call, desk } from './bridge.js';
import { clipAsk } from './clip.js';
import { many } from './format.js';
import { Icon } from './icons.js';
import { MailSettings } from './mail-settings.js';
import { ModuleSettings } from './module-settings.js';
import { PlanSettings } from './plan-settings.js';
import { Field, Pop, Row, Seg, Switch } from './parts.js';
import { store, useAsk, type Section } from './store.js';
import { fromHue, hueDegrees, MADE } from './tones.js';

const TABS: { id: Section; name: string }[] = [
  { id: 'ordner', name: 'Notizordner' },
  { id: 'notizen', name: 'Notizen' },
  { id: 'planen', name: 'Planen' },
  { id: 'email', name: 'E-Mail' },
  { id: 'agenten', name: 'Agenten' },
  { id: 'sicherung', name: 'Sicherung' },
  { id: 'module', name: 'Module' },
  { id: 'aussehen', name: 'Aussehen' },
  { id: 'sperre', name: 'Sperre' },
  { id: 'ueber', name: 'Über' },
];
export const COLOUR_NAMES: Record<Appearance['colour'], string> = { petrol: 'Petrol', blau: 'Blau', gruen: 'Grün', bernstein: 'Bernstein', graphit: 'Graphit', lila: 'Lila', rot: 'Rot', rosa: 'Rosa', tuerkis: 'Türkis', gelb: 'Gelb', himmel: 'Himmelblau', eigen: 'Eigene Farbe' };
/** Each in its own language, so that everybody finds theirs. */
const TONGUES: { id: Lang; name: string }[] = [{ id: 'de', name: 'Deutsch' }, { id: 'en', name: 'English' }, { id: 'fr', name: 'Français' }, { id: 'es', name: 'Español' }];
export const MIN_SIZE = 12;
export const MAX_SIZE = 28;

export const openVault = (): void => store.run(() => store.swap(() => desk('vaultOpen')));
export const newVault = (): void =>
  store.run(async () => {
    const name = await store.ask({ title: 'Neuer Notizordner', text: 'Danach wählst du, wo der Ordner liegen soll.', label: 'Name', value: 'Notizen', ok: 'Weiter' });
    if (name !== null) await store.swap(() => desk('vaultCreate', name.trim()));
  });

function importFrom(kind: 'ordner' | 'datei'): void {
  store.run(async () => {
    const r = await desk('importFrom', kind);
    if (!r) return;
    const left = r.skipped.length;
    const skipped = left ? `\n\nNicht übernommen: ${r.skipped.slice(0, 12).map((s) => `${s.path} (${s.reason})`).join(', ')}${left > 12 ? ` und ${left - 12} weitere` : ''}` : '';
    const go = await store.ask({
      title: 'Übernommen',
      text: `${many(r.notes, 'Notiz', 'Notizen')} und ${many(r.attachments, 'andere Datei', 'andere Dateien')} liegen jetzt im Ordner „${r.folder}“. Die Vorlage blieb unverändert.${skipped}`,
      ok: 'Ansehen',
      cancel: 'Schließen',
    });
    if (go === null) return;
    store.folder = r.folder;
    store.show({ t: 'notes', q: '' });
  });
}

function Folder() {
  const h = store.home;
  if (!h?.vault) return null;
  const others = h.recent.filter((r) => r.path !== h.vault?.path);
  return (
    <>
      <p>Deine Notizen sind ganz normale Textdateien (Markdown) in diesem Ordner. Du kannst sie auch mit anderen Programmen wie Obsidian öffnen.</p>
      <div class="rows">
        <Row icon="folder" name={h.vault.name} text={h.vault.path} on><button type="button" class="btn line" onClick={() => store.run(() => desk('reveal', ''))}>Im Explorer zeigen</button></Row>
        <Row icon="open" name="Anderen Notizordner öffnen" text="Zum Beispiel deinen Ordner aus Obsidian. Er wird benutzt, wie er ist."><button type="button" class="btn line" onClick={openVault}>Öffnen</button></Row>
        <Row icon="plus" name="Neuen Notizordner anlegen" text="Leer, mit einer ersten Notiz."><button type="button" class="btn line" onClick={newVault}>Anlegen</button></Row>
        {others.map((r) => <Row icon="clock" name={r.name} text={r.path}><button type="button" class="btn line" onClick={() => store.run(() => store.swap(() => desk('vaultRecent', r.path)))}>Wechseln</button></Row>)}
        <Row icon="down" name="Notizen übernehmen" text="Aus einem Ordner, einer ZIP-Datei, Evernote (enex), Joplin (jex), Google Notizen oder HTML. Es wird kopiert, die Vorlage bleibt, wie sie ist.">
          <button type="button" class="btn line" onClick={() => importFrom('ordner')}>Ordner</button>
          <button type="button" class="btn line" onClick={() => importFrom('datei')}>Datei</button>
        </Row>
        <Row icon="bin" name="Papierkorb" text="Gelöschtes bleibt hier liegen, bis du es selbst entfernst."><button type="button" class="btn line" onClick={() => store.show({ t: 'bin' })}>Ansehen</button></Row>
      </div>
    </>
  );
}

function Notes() {
  const n = store.home?.settings.notes;
  if (!n) return null;
  let example: string;
  try {
    example = periodicPath(new Date(), { format: n.dailyFormat, folder: n.dailyFolder, template: '' }, LANG) ?? 'nicht gültig';
  } catch {
    example = 'nicht gültig';
  }
  const template = async (): Promise<void> => {
    const l = await call('list');
    const p = await store.pick({ title: 'Vorlage für Tagesnotizen', hint: 'Notiz suchen', items: [{ id: '', name: 'Keine Vorlage' }, ...l.notes.map((x) => ({ id: x.path, name: x.path.replace(/\.md$/i, '') }))] });
    if (p !== null) await store.setNotes({ dailyTemplate: p });
  };
  return (
    <div class="rows">
      <Row icon="files" name="Ordner für neue Notizen" text="Leer heißt: im Hauptordner."><Field label="Ordner für neue Notizen" value={n.newNotes} hint="Hauptordner" save={(v) => store.setNotes({ newNotes: v.trim() })} /></Row>
      <Row icon="clip" name="Ordner für Anhänge" text="Bilder und Dateien, die du in eine Notiz einfügst."><Field label="Ordner für Anhänge" value={n.attachments} hint="Hauptordner" save={(v) => store.setNotes({ attachments: v.trim() })} /></Row>
      <Row icon="copy" name="Ordner für Vorlagen" text="Jede Notiz darin lässt sich als Vorlage einfügen."><Field label="Ordner für Vorlagen" value={n.templates} save={(v) => store.setNotes({ templates: v.trim() })} /></Row>
      <Row icon="cal" name="Ordner für Tagesnotizen"><Field label="Ordner für Tagesnotizen" value={n.dailyFolder} hint="Hauptordner" save={(v) => store.setNotes({ dailyFolder: v.trim() })} /></Row>
      <Row icon="cal" name="Name der Tagesnotizen" text={`Heute wäre das: ${example}`}><Field label="Name der Tagesnotizen" value={n.dailyFormat} hint="YYYY-MM-DD" save={(v) => store.setNotes({ dailyFormat: v.trim() })} /></Row>
      <Row icon="copy" name="Vorlage für Tagesnotizen" text="Wird beim Anlegen eingefügt."><button type="button" class="btn line" onClick={() => store.run(template)}>{n.dailyTemplate ? titleOf(n.dailyTemplate) : 'Keine'}</button></Row>
      <Row icon="link" name="Verweise anpassen" text="Wird eine Notiz umbenannt oder verschoben, zeigen die Verweise in anderen Notizen weiter auf sie."><Switch label="Verweise anpassen" on={n.relink} set={(v) => store.run(() => store.setNotes({ relink: v }))} /></Row>
      <Row icon="text" name="Rechtschreibprüfung" text="Beim ersten Einschalten wird ein Wörterbuch von einem Server von Google geladen. Deine Texte bleiben auf diesem Rechner."><Switch label="Rechtschreibprüfung" on={n.spellcheck} set={(v) => store.run(() => store.setNotes({ spellcheck: v }))} /></Row>
      <Row icon="search" name="Text in Bildern und PDFs finden" text={<ReadState on={n.readFiles} />}><Switch label="Text in Bildern und PDFs finden" on={n.readFiles} set={(v) => store.run(() => store.setNotes({ readFiles: v }))} /></Row>
      <Row icon="link" name="Webseite sammeln" text="Legt eine Seite aus dem Internet mit ihren Bildern als Notiz ab, im Ordner „Webseiten“."><button type="button" class="btn line" onClick={() => store.run(clipAsk)}>Adresse eingeben</button></Row>
      <Row icon="link" name="Browser-Erweiterung" text={n.clipper ? <>Einmal einrichten: „Ordner zeigen“ klicken. In Chrome oder Edge die Seite der Erweiterungen öffnen (chrome://extensions oder edge://extensions), den Entwicklermodus einschalten und den Ordner „browser-erweiterung“ in das Fenster ziehen. Danach sammelt ein Klick auf das Symbol die offene Seite.</> : 'Sammelt mit einem Klick die Seite, die du gerade liest, auch wenn du dort angemeldet bist. Für Chrome und Edge.'}>{n.clipper && <button type="button" class="btn line" onClick={() => store.run(() => desk('clipFolder'))}>Ordner zeigen</button>}<Switch label="Browser-Erweiterung" on={n.clipper} set={(v) => store.run(() => store.setNotes({ clipper: v }))} /></Row>
    </div>
  );
}

/** How far the reading of pictures and PDFs is. */
function ReadState({ on }: { on: boolean }) {
  const [s, set] = useState<{ done: number; all: number; battery: boolean } | null>(null);
  useEffect(() => {
    if (!on) return set(null);
    const ask = (): void => void call('textState').then(set, () => undefined);
    ask();
    const t = window.setInterval(ask, 1500);
    return () => clearInterval(t);
  }, [on]);
  const how = !s || s.all === 0 ? '' : s.done === s.all ? ` ${s.all === 1 ? 'Eine Datei ist' : `Alle ${s.all} Dateien sind`} gelesen.` : ` ${s.done} von ${s.all} Dateien gelesen${s.battery ? ', im Akkubetrieb ist Pause' : ''}.`;
  return <>Liest gedruckten Text auf diesem Rechner, nebenbei und ohne Internet. Handschrift klappt nicht.{how}</>;
}

function Look() {
  const a = store.home?.settings.appearance;
  if (!a) return null;
  const size = (v: number): void => store.setAppearance({ noteSize: Math.max(MIN_SIZE, Math.min(MAX_SIZE, v)) });
  return (
    <div class="rows">
      <Row icon="text" name="Sprache des Programms" text="backsAIde Home startet dafür kurz neu. Deine Notizen bleiben, wie sie sind.">
        <Seg label="Sprache des Programms" value={LANG} items={TONGUES} set={(l) => l !== LANG && store.run(() => desk('language', l))} />
      </Row>
      <Row icon="sun" name="Hell oder dunkel" text="„Wie Windows“ richtet sich nach der Einstellung deines Rechners.">
        <Seg label="Hell oder dunkel" value={a.theme} items={[{ id: 'system', name: 'Wie Windows' }, { id: 'hell', name: 'Hell' }, { id: 'dunkel', name: 'Dunkel' }]} set={(theme) => store.setAppearance({ theme })} />
      </Row>
      <Row icon="pen" name="Farbstil">
        <span class="cols" role="radiogroup" aria-label="Farbstil">
          {(Object.keys(COLOUR_NAMES) as Appearance['colour'][]).map((c) => <button type="button" role="radio" aria-checked={c === a.colour} class={c === a.colour ? 'on' : ''} onClick={() => store.setAppearance({ colour: c })}><i data-dot={c} style={{ background: c === 'eigen' ? a.own : (MADE as Record<string, string | undefined>)[c] }} />{COLOUR_NAMES[c]}</button>)}
        </span>
      </Row>
      {a.colour === 'eigen' && (
        <Row icon="pen" name="Deine Farbe" text="Zieh am Regler oder wähle rechts genau. Wie hell sie ist, passt sich an, damit alles lesbar bleibt.">
          <input class="hue" type="range" min={0} max={359} aria-label="Farbton" value={hueDegrees(a.own)} onInput={(e) => store.tryColour(fromHue(Number(e.currentTarget.value)))} onChange={(e) => store.setAppearance({ own: fromHue(Number(e.currentTarget.value)) })} />
          <input class="swatch" type="color" aria-label="Farbe genau wählen" title="Farbe genau wählen" value={a.own} onInput={(e) => store.tryColour(e.currentTarget.value)} onChange={(e) => store.setAppearance({ own: e.currentTarget.value })} />
        </Row>
      )}
      <Row icon="text" name="Schriftgröße der Notizen" text="Auch mit Strg + und Strg −.">
        <button type="button" class="btn line ic" aria-label="Kleiner" disabled={a.noteSize <= MIN_SIZE} onClick={() => size(a.noteSize - 1)}>−</button>
        <span class="numv" role="status">{a.noteSize}</span>
        <button type="button" class="btn line ic" aria-label="Größer" disabled={a.noteSize >= MAX_SIZE} onClick={() => size(a.noteSize + 1)}>+</button>
      </Row>
      <Row icon="up" name="Kopf der Notiz einklappen" text="Mehr Platz für den Text. Titel und Werkzeuge kommen mit einem Klick zurück."><Switch label="Kopf der Notiz einklappen" on={a.smallHead} set={(v) => store.setAppearance({ smallHead: v })} /></Row>
    </div>
  );
}

function Lock() {
  const has = store.home?.settings.password === true;
  const [old, setOld] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => (setOld(''), setNext(''), setAgain(''), setOpen(false)), [has]);
  const save = (value: string | null): void =>
    store.run(async () => {
      if (value !== null && value !== again) return store.say('Die beiden neuen Passwörter sind nicht gleich.');
      await call('setPassword', old, value);
      setOld('');
      setNext('');
      setAgain('');
      setOpen(false);
      store.say(value === null ? 'Das Passwort ist weg.' : 'Das Passwort gilt ab jetzt.');
    });
  const pw = (label: string, v: string, set: (v: string) => void, kind: 'current-password' | 'new-password') => (
    <label class="fld"><span>{label}</span><input class="in wide" type="password" autocomplete={kind} value={v} onInput={(e) => set(e.currentTarget.value)} /></label>
  );
  return (
    <>
      <p>Mit einem Passwort zeigt backsAIde Home beim Start und nach „Sperren“ erst etwas, wenn du es eingibst.</p>
      <p class="box">Das Passwort schützt vor neugierigen Blicken in dieses Programm. Die Dateien im Notizordner werden dadurch nicht verschlüsselt. Wer an deinem Windows-Konto angemeldet ist, kann sie im Explorer weiter öffnen. Dagegen hilft die Laufwerksverschlüsselung von Windows (BitLocker).</p>
      <div class="rows">
        <Row icon="lock" name={has ? 'Passwort ist gesetzt' : 'Kein Passwort'} on={has} text={has ? 'Wenn du es vergisst, bleiben deine Notizen im Ordner erhalten.' : 'backsAIde Home öffnet sich ohne Nachfrage.'}>
          {has && <button type="button" class="btn line" onClick={() => store.run(() => store.lock())}>Jetzt sperren</button>}
          <button type="button" class="btn line" aria-expanded={open} onClick={() => setOpen(!open)}>{has ? 'Ändern oder entfernen' : 'Passwort setzen'}</button>
        </Row>
      </div>
      {open && (
        <form class="box" onSubmit={(e) => (e.preventDefault(), save(next))}>
          {has && pw('Bisheriges Passwort', old, setOld, 'current-password')}
          {pw('Neues Passwort (mindestens 4 Zeichen)', next, setNext, 'new-password')}
          {pw('Neues Passwort wiederholen', again, setAgain, 'new-password')}
          <div class="df">
            {has && <button type="button" class="btn line" disabled={!old} onClick={() => save(null)}>Passwort entfernen</button>}
            <button type="submit" class="btn pri" disabled={next.length < 4 || !again || (has && !old)}>Übernehmen</button>
          </div>
        </form>
      )}
    </>
  );
}

function About() {
  const v = useAsk(() => desk('about'), []);
  return (
    <div class="rows">
      <Row icon="book" name={`backsAIde Home ${v?.version ?? ''} Beta`} text={`Freie Software unter der AGPL 3.0. © 2026 Timo Kaepplinger. Technik: Electron ${v?.electron ?? ''}`} />
      <Row icon="warn" name="Das ist eine Beta" text="Vieles ist geprüft, aber noch nicht alles auf jedem Rechner. Sichere deine Notizen. Fehler und Wünsche nimmt die Seite des Projekts an."><button type="button" class="btn line" onClick={() => store.run(() => desk('openLink', 'https://github.com/backsAIde/backsAIde-Home/issues'))}>Fehler melden</button></Row>
      <Row icon="lock" name="Alles bleibt bei dir" text="Kein Konto, keine Anmeldung, keine Auswertung. backsAIde Home schickt nichts ins Internet, außer du schaltest etwas ein, das es braucht. Dann steht es dabei. E-Mails gehen nur zwischen diesem Rechner und deinem Anbieter hin und her." />
      <Row icon="copy" name="Lizenzen der Bausteine" text="backsAIde Home benutzt freie Programmteile anderer. Hier stehen sie mit ihren Lizenzen."><button type="button" class="btn line" onClick={() => store.run(() => desk('licences'))}>Ansehen</button></Row>
      <Row icon="key" name="Tastenkürzel"><button type="button" class="btn line" onClick={() => store.show({ t: 'keys' })}>Ansehen</button></Row>
    </div>
  );
}

const BODY: Record<Section, () => preact.JSX.Element | null> = { ordner: Folder, notizen: Notes, planen: PlanSettings, module: ModuleSettings, email: MailSettings, agenten: AgentSettings, sicherung: BackupSettings, aussehen: Look, sperre: Lock, ueber: About };

export function Settings({ at, close }: { at: Section; close: () => void }) {
  const Body = BODY[at];
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => void page.current?.scrollTo(0, 0), [at]);
  const go = (id: Section): void => store.show({ t: 'settings', at: id });
  const key = (e: KeyboardEvent): void => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = (TABS.findIndex((t) => t.id === at) + step + TABS.length) % TABS.length;
    const next = TABS[i];
    if (!next) return;
    go(next.id);
    (e.currentTarget as HTMLElement).querySelectorAll('button')[i]?.focus();
  };
  return (
    <Pop cls="set2" label="Einstellungen" close={close}>
      <div class="ph">
        <h2>Einstellungen</h2>
        <button type="button" class="btn ic" aria-label="Schließen" onClick={close}><Icon n="x" /></button>
      </div>
      <div class="tabs" role="tablist" onKeyDown={key}>
        {TABS.map((t) => <button type="button" role="tab" aria-selected={t.id === at} tabIndex={t.id === at ? 0 : -1} class={t.id === at ? 'on' : ''} {...(t.id === at ? { 'data-first': true } : {})} onClick={() => go(t.id)}>{t.name}</button>)}
      </div>
      <div class="pc" role="tabpanel" ref={page}><Body /></div>
    </Pop>
  );
}
