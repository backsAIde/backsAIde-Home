import { titleOf } from '@backsaide/core';
import { useMemo, useState } from 'preact/hooks';
import { call, desk } from './bridge.js';
import { byName, comes, folderText, many, num, size, stamp, when } from './format.js';
import { Icon } from './icons.js';
import { backupNow, firstBackup } from './note-actions.js';
import { Pop, Row, Seg, Switch } from './parts.js';
import { store, useAsk } from './store.js';
import { WINDOWS } from './system.js';

const CLOUD = 'Ein Stick, eine zweite Festplatte oder ein freigegebener Ordner auf dem NAS. Er sollte nicht auf der Platte liegen, auf der deine Notizen sind.';

interface Place {
  place: string;
  found: { encrypted: boolean } | null;
}

/** Shown once after a new encrypted backup was set up; it cannot be asked for again. */
export function RecoveryKey() {
  const [sure, set] = useState(false);
  const key = store.recovery;
  if (key === null) return null;
  const print = (): void => {
    document.documentElement.dataset.print = 'key';
    window.print();
    delete document.documentElement.dataset.print;
  };
  const done = (): void => {
    store.recovery = null;
    store.bump();
    store.run(firstBackup);
  };
  return (
    <Pop cls="dlg small keyp" label="Schlüssel der Sicherung" close={() => undefined}>
      <div class="dh3"><h3>Schlüssel deiner Sicherung</h3></div>
      <div class="db">
        <p class="lead">Mit diesem Schlüssel kommst du auch auf einem anderen Rechner an deine Sicherung. Er wird nur jetzt gezeigt. Ohne ihn kann niemand die Sicherung lesen, auch wir nicht.</p>
        <p class="rkey" data-key>{key}</p>
        <p class="note-s">Druck ihn aus oder schreib ihn ab, und leg ihn nicht zum Stick.</p>
        <label class="tick"><input type="checkbox" checked={sure} onChange={(e) => set(e.currentTarget.checked)} />Ich habe den Schlüssel aufgehoben.</label>
      </div>
      <div class="df">
        <button type="button" class="btn line" data-first onClick={print}><Icon n="print" small />Drucken</button>
        <button type="button" class="btn line" onClick={() => store.run(async () => (await navigator.clipboard.writeText(key), store.say('Schlüssel kopiert.')))}><Icon n="copy" small />Kopieren</button>
        <button type="button" class="btn pri" disabled={!sure} onClick={done}>Weiter und sichern</button>
      </div>
    </Pop>
  );
}

const KINDS = { netz: 'Netzwerk', extern: 'Zum Abziehen', platte: 'Zweite Platte im Rechner' } as const;

/** Fit places, found by the program; one click makes the folder there. An address can be typed, and any folder chosen. */
function Places({ take }: { take: (p: Place) => void }) {
  const list = useAsk(() => desk('backupPlaces'), []);
  const [address, setAddress] = useState('');
  const [said, say] = useState('');
  const [busy, setBusy] = useState(false);
  const go = (fn: () => Promise<unknown>): void =>
    store.run(async () => {
      setBusy(true);
      try {
        await fn();
      } finally {
        setBusy(false);
      }
    });
  const check = (): void =>
    go(async () => {
      say('');
      const r = await desk('backupAddress', address);
      if (r === 'freigabe') say('Windows zeigt dir jetzt die Freigaben dieses Geräts. Häng den Namen der richtigen an die Adresse an, dann noch einmal „Prüfen“.');
      else if (r === 'anmelden') say('Melde dich im Fenster von Windows an und setz den Haken „Anmeldedaten speichern“. Danach hier noch einmal „Prüfen“.');
      else take(r);
    });
  return (
    <>
      <div class="rows">
        {list === null && <Row icon="hdd" name="Geeignete Orte werden gesucht …" text="Es wird nur nachgesehen und nichts geschrieben." />}
        {list?.map((p, i) => (
          <Row icon="hdd" name={p.name} text={`${i === 0 ? 'Empfohlen. ' : ''}${KINDS[p.kind]}${p.free === null ? '' : `, ${size(p.free)} frei`}. Der Ordner für die Sicherung wird dort angelegt.`}>
            <button type="button" class={i === 0 ? 'btn pri' : 'btn line'} disabled={busy} onClick={() => go(async () => take(await desk('backupTake', p.path)))}>Hier sichern</button>
          </Row>
        ))}
        {list?.length === 0 && <Row icon="hdd" name="Kein geeigneter Ort gefunden" text="Schließ einen Stick oder eine zweite Platte an, oder gib unten dein NAS ein. Ein anderer Ordner auf derselben Platte schützt nicht, wenn die Platte kaputtgeht." />}
      </div>
      {WINDOWS && <form class="box" onSubmit={(e) => (e.preventDefault(), check())}>
        <b>NAS oder anderer Rechner im Netz</b>
        <input class="in wide" value={address} aria-label="Adresse im Netz" placeholder={'\\\\nas\\sicherung'} spellcheck={false} autocomplete="off" onInput={(e) => setAddress(e.currentTarget.value)} />
        {said && <p role="status">{said}</p>}
        <div class="df"><button type="submit" class="btn line" disabled={busy || !address.trim()}>{busy ? 'Einen Moment …' : 'Prüfen'}</button></div>
      </form>}
    </>
  );
}

/** Says when the backup would go down together with the notes. */
const Same = ({ of }: { of: string }) => (useAsk(() => desk('backupSame'), [of]) ? <p class="wa" role="alert">Dieser Ort liegt auf derselben Platte wie deine Notizen. Geht sie kaputt, ist beides weg. Nimm besser ein NAS, einen Stick oder eine zweite Platte.</p> : null);

/** A place was chosen: set it up, or connect with the backups that lie there. */
function Connect({ p, done }: { p: Place; done: () => void }) {
  const [enc, setEnc] = useState<'ja' | 'nein'>('ja');
  const [when_, setWhen] = useState<'tag' | 'zeit'>('tag');
  const [time, setTime] = useState(store.home?.settings.backup.at ?? '20:00');
  const [shut, setShut] = useState(true);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const work = (fn: () => Promise<unknown>): void =>
    store.run(async () => {
      setBusy(true);
      try {
        await fn();
        setKey('');
        done();
      } finally {
        setBusy(false);
      }
    });
  /** The time belongs to setting it up: afterwards nothing has to be looked for. */
  const times = async (): Promise<void> => {
    if (when_ === 'tag') return call('backupEvery', 'tag');
    await call('backupTime', time, store.home?.settings.backup.days ?? [1, 2, 3, 4, 5, 6, 7]);
    await call('backupEvery', 'zeit');
    if (shut && WINDOWS) await call('backupClosed', true);
  };
  const setup = (): void =>
    work(async () => {
      const r = await desk('backupSetup', enc === 'ja');
      await times();
      store.recovery = r.recoveryKey;
      store.bump();
      if (r.recoveryKey === null) store.run(firstBackup);
    });
  const connect = (k: string | null): void =>
    work(async () => {
      await desk('backupConnect', k);
      store.say('Mit der vorhandenen Sicherung verbunden.');
    });
  return (
    <form class="box" onSubmit={(e) => (e.preventDefault(), p.found ? connect(p.found.encrypted ? key.trim() : null) : setup())}>
      <b>{p.place}</b>
      <Same of={p.place} />
      {!p.found && (
        <>
          <p>Soll die Sicherung verschlüsselt werden? Dann kann niemand deine Notizen lesen, der den Stick findet. Du bekommst dafür einen Schlüssel zum Aufheben.</p>
          <Seg label="Verschlüsselung" value={enc} items={[{ id: 'ja', name: 'Verschlüsselt' }, { id: 'nein', name: 'Ohne Verschlüsselung' }]} set={setEnc} />
          <p>Wann soll gesichert werden?</p>
          <Seg label="Wann sichern" value={when_} items={[{ id: 'tag', name: 'Jeden Tag, wenn das Programm läuft' }, { id: 'zeit', name: 'Zu fester Uhrzeit' }]} set={setWhen} />
          {when_ === 'zeit' && (
            <>
              <input class="in" type="time" required value={time} aria-label="Uhrzeit" onInput={(e) => setTime(e.currentTarget.value)} />
              {WINDOWS && <label class="tick"><input type="checkbox" checked={shut} onChange={(e) => setShut(e.currentTarget.checked)} />Auch wenn backsAIde Home geschlossen ist. Du musst angemeldet sein.</label>}
            </>
          )}
          {(store.home?.recent.length ?? 0) > 1 && <p class="note-s">Gesichert werden alle deine Bereiche: {store.home?.recent.map((a) => a.name).join(', ')}.</p>}
        </>
      )}
      {p.found?.encrypted === false && <p>Dort liegt schon eine Sicherung von backsAIde Home. Sie wird weiter benutzt, nichts geht verloren.</p>}
      {p.found?.encrypted && (
        <>
          <p>Dort liegt schon eine verschlüsselte Sicherung. Gib den Schlüssel ein, den du beim Einrichten bekommen hast.</p>
          <input class="in wide" value={key} aria-label="Schlüssel der Sicherung" placeholder="Schlüssel" spellcheck={false} autocomplete="off" onInput={(e) => setKey(e.currentTarget.value)} />
        </>
      )}
      <div class="df">
        <button type="button" class="btn line" onClick={done}>Abbrechen</button>
        <button type="submit" class="btn pri" disabled={busy || (!!p.found?.encrypted && !key.trim())}>{busy ? 'Einen Moment …' : p.found ? 'Verbinden' : 'Einrichten'}</button>
      </div>
    </form>
  );
}

const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const DAY_NAMES = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

/** Time of day and days of the week for the backup at a fixed time. */
function FixedTime({ at, days, next }: { at: string; days: number[]; next: number | null }) {
  const [v, set] = useState(at);
  const save = (time: string, on: number[]): void => store.run(() => call('backupTime', time, on));
  // Taken over when the field is left: half a time that is being typed would otherwise count.
  const done = (): void => (v === '' ? set(at) : v !== at ? save(v, days) : undefined);
  return (
    <Row icon="clock" name="Uhrzeit und Tage" text={next === null ? undefined : `Nächste Sicherung ${comes(next)}. Was verpasst wurde, wird nachgeholt.`}>
      <input class="in" type="time" value={v} aria-label="Uhrzeit der Sicherung" onInput={(e) => set(e.currentTarget.value)} onBlur={done} onKeyDown={(e) => e.key === 'Enter' && done()} />
      <span class="wdays" role="group" aria-label="Tage der Sicherung">
        {DAYS.map((d, i) => {
          const on = days.includes(i + 1);
          return <button type="button" class={on ? 'fc on' : 'fc'} aria-pressed={on} aria-label={DAY_NAMES[i]} disabled={on && days.length === 1} onClick={() => save(at, on ? days.filter((x) => x !== i + 1) : [...days, i + 1])}>{d}</button>;
        })}
      </span>
    </Row>
  );
}

const Background = () => (
  <Row icon="hdd" name="Im Hintergrund weiterlaufen" text="Beim Schließen des Fensters bleibt backsAIde Home als Symbol neben der Uhr und sichert weiter. Ganz beenden geht dort mit der rechten Maustaste.">
    <Switch label="Im Hintergrund weiterlaufen" on={store.home?.settings.background === true} set={(v) => store.run(() => call('setBackground', v))} />
  </Row>
);

export function BackupSettings() {
  const [p, setP] = useState<Place | null>(null);
  const [other, setOther] = useState(false);
  const h = store.home;
  if (!h) return null;
  const b = h.settings.backup;
  const choose = (): void =>
    store.run(async () => {
      const r = await desk('backupChoose');
      if (r) setP(r);
    });
  const forget = (): void =>
    store.run(async () => {
      const yes = await store.ask({ title: 'Sicherung abschalten?', text: `Es wird nicht mehr gesichert. Was in „${b.place}“ liegt, bleibt dort.${b.encrypted ? ' Um es wieder zu benutzen, brauchst du den Schlüssel.' : ''}`, ok: 'Abschalten' });
      if (yes !== null) await call('backupForget');
    });
  if (!b.place)
    return (
      <>
        <p>Eine Kopie aller Notizen an einem zweiten Ort. Geht der Rechner kaputt oder wird etwas gelöscht, holst du sie von dort zurück.</p>
        {p ? <Connect p={p} done={() => setP(null)} /> : <><Places take={setP} /><div class="rows"><Row icon="folder" name="Selbst einen Ordner wählen" text={CLOUD}><button type="button" class="btn line" onClick={choose}>Ort wählen</button></Row></div></>}
        <div class="rows"><Background /></div>
      </>
    );
  const here = h.backup.present;
  return (
    <>
      <div class="rows">
        <Row
          icon="hdd"
          name={b.place}
          on={here}
          text={h.backup.keyMissing ? 'Der Schlüssel fehlt auf diesem Rechner. Wähl den Ort noch einmal und gib den Schlüssel ein.' : here ? (b.encrypted ? 'Angeschlossen, verschlüsselt' : 'Angeschlossen, nicht verschlüsselt') : 'Gerade nicht angeschlossen. Sobald der Ort wieder da ist, geht es von selbst weiter.'}
        >
          <button type="button" class="btn line" aria-expanded={other} onClick={() => setOther(!other)}>{h.backup.keyMissing ? 'Ort wählen' : 'Anderer Ort'}</button>
          <button type="button" class="btn pri" disabled={h.backup.running || h.backup.keyMissing} onClick={() => store.run(backupNow)}>{h.backup.running ? 'Sichert …' : 'Jetzt sichern'}</button>
        </Row>
        <Same of={b.place} />
        {p ? <Connect p={p} done={() => (setP(null), setOther(false))} /> : other && <><Places take={setP} /><Row icon="folder" name="Selbst einen Ordner wählen" text={CLOUD}><button type="button" class="btn line" onClick={choose}>Ordner wählen</button></Row></>}
        <Row icon="clock" name={b.lastOk ? `Zuletzt gesichert: ${when(b.lastOk)}` : 'Noch nie gesichert'} text={b.lastError && <span class="wa">{b.lastError}</span>} />
        <Row icon="cal" name="Von selbst sichern" text={b.every === 'zeit' && b.closed ? 'Zur Uhrzeit unten, auch bei geschlossenem Programm.' : 'Solange backsAIde Home läuft und der Ort erreichbar ist.'}>
          <Seg label="Von selbst sichern" value={b.every} items={[{ id: 'stunde', name: 'Jede Stunde' }, { id: 'tag', name: 'Jeden Tag' }, { id: 'zeit', name: 'Feste Uhrzeit' }, { id: 'aus', name: 'Aus' }]} set={(v) => store.run(() => call('backupEvery', v))} />
        </Row>
        {b.every === 'zeit' && <FixedTime key={b.at} at={b.at} days={b.days} next={h.backup.next} />}
        {b.every === 'zeit' && WINDOWS && (
          <Row icon="clock" name="Auch bei geschlossenem Programm" text="Windows startet die Sicherung zur Uhrzeit, ohne Fenster. Du musst angemeldet sein. War der Rechner aus oder im Ruhezustand, wird sie nachgeholt. Klappt sie nicht, meldet Windows es dir.">
            <Switch label="Auch bei geschlossenem Programm" on={b.closed} set={(v) => store.run(() => call('backupClosed', v))} />
          </Row>
        )}
        <Background />
        <Row icon="hist" name="Zurückholen" text="Einzelne Notizen oder alles von einem früheren Tag.">
          <button type="button" class="btn line" onClick={() => store.show({ t: 'backups' })}>Sicherungen ansehen</button>
        </Row>
        <Row icon="x" name="Sicherung abschalten" text="Vorhandene Sicherungen bleiben liegen.">
          <button type="button" class="btn line" onClick={forget}>Abschalten</button>
        </Row>
      </div>
    </>
  );
}

/** Says once in a while that nothing is backed up yet. */
export function NoBackup() {
  const b = store.home?.settings.backup;
  if (!b || b.place || b.later > Date.now() || (store.listing?.notes.length ?? 0) < 3) return null;
  return (
    <div class="bar">
      <Icon n="hdd" />
      <span>Deine Notizen werden noch nirgends gesichert.</span>
      <span class="sp" />
      <button type="button" class="btn line" onClick={() => store.run(() => call('backupLater'))}>Später</button>
      <button type="button" class="btn pri" onClick={() => store.show({ t: 'settings', at: 'sicherung' })}>Sicherung einrichten</button>
    </div>
  );
}

// ---- bringing something back

type Backup = Awaited<ReturnType<typeof loadBackups>>[number];
const loadBackups = async () => (await call('backups')).list;
const SHOWN = 200;

export function Backups({ close }: { close: () => void }) {
  const list = useAsk(loadBackups, []);
  const [b, pick] = useState<Backup | null>(null);
  return (
    <Pop cls="dlg wide" label="Sicherungen" close={close}>
      <div class="dh3">
        {b && <button type="button" class="btn ic" aria-label="Zurück zur Liste" onClick={() => pick(null)}><Icon n="left" /></button>}
        <h3>{b ? `Sicherung vom ${stamp(b.time)}` : 'Aus der Sicherung zurückholen'}</h3>
        <button type="button" class="btn ic" aria-label="Schließen" onClick={close}><Icon n="x" /></button>
      </div>
      <div class="db">
        {b ? <One b={b} close={close} /> : (
          <>
            {!list && <p class="empty">Sicherungen werden gelesen …</p>}
            {list?.length === 0 && <p class="empty">Hier liegt noch keine Sicherung.</p>}
            <div class="chl tall">{list?.map((x) => <button type="button" onClick={() => pick(x)}><span>{stamp(x.time)}</span>{!x.own && <small>{x.area}</small>}<Icon n="right" small /></button>)}</div>
          </>
        )}
      </div>
    </Pop>
  );
}

function One({ b, close }: { b: Backup; close: () => void }) {
  const ref = useMemo(() => ({ id: b.id, vault: b.vault, time: b.time }), [b]);
  const all = useAsk(() => call('backupContents', ref), [ref]);
  const plan = useAsk(() => call('backupPlan', ref), [ref]);
  const [q, setQ] = useState('');
  const [at, setAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isNote = at !== null && /\.md$/i.test(at);
  const text = useAsk(() => (at && isNote ? call('backupText', ref, at) : Promise.resolve('')), [ref, at]);
  const low = q.trim().toLowerCase();
  const files = useMemo(() => (all?.files ?? []).filter((f) => f.path.toLowerCase().includes(low)).sort((a, b) => byName(a.path, b.path)), [all, low]);
  const restoreAll = (): void =>
    store.run(async () => {
      if (!plan) return;
      const yes = await store.ask({
        title: 'Alles zurückholen?',
        text: `${many(plan.added.length, 'fehlende Datei kommt', 'fehlende Dateien kommen')} zurück, ${many(plan.changed.length, 'geänderte wird', 'geänderte werden')} durch den Stand vom ${stamp(b.time)} ersetzt. Der jetzige Stand der Notizen bleibt im Verlauf. Neuere Notizen bleiben unberührt.`,
        ok: 'Zurückholen',
      });
      if (yes === null) return;
      setBusy(true);
      try {
        await store.swap(async () => {
          const n = await call('backupRestoreAll', ref);
          close();
          store.say(`${many(n, 'Datei', 'Dateien')} zurückgeholt.`);
        });
      } finally {
        setBusy(false);
      }
    });
  const one = (path: string): void =>
    store.run(async () => {
      const p = await call('backupRestoreFile', ref, path);
      store.say(`„${titleOf(p)}“ ist zurück.`, /\.md$/i.test(p) ? { name: 'Öffnen', run: () => store.run(() => store.open(p)) } : undefined);
    });
  const nothing = plan !== null && plan.added.length + plan.changed.length === 0;
  return (
    <>
      <div class="box row">
        <p>{!plan ? 'Wird mit deinen Notizen verglichen …' : nothing ? 'Alles aus dieser Sicherung ist unverändert vorhanden.' : `${num(plan.added.length)} fehlen heute, ${num(plan.changed.length)} sind anders, ${num(plan.same)} sind gleich.`}</p>
        <button type="button" class="btn pri" disabled={!plan || nothing || busy} onClick={restoreAll}>{busy ? 'Wird zurückgeholt …' : 'Alles zurückholen'}</button>
      </div>
      <input class="in wide" value={q} placeholder="Notiz oder Datei suchen" aria-label="Notiz oder Datei suchen" spellcheck={false} onInput={(e) => setQ(e.currentTarget.value)} />
      <div class="chl tall">
        {files.slice(0, SHOWN).map((f) => (
          <>
            <button type="button" class={f.path === at ? 'on' : ''} aria-expanded={f.path === at} onClick={() => setAt(f.path === at ? null : f.path)}><span>{folderText(f.path)}</span><small>{size(f.size)}, {when(f.mtime)}</small></button>
            {f.path === at && (
              <div class="box">
                {isNote && <pre class="raw">{text === null ? 'Wird gelesen …' : text.slice(0, 20_000)}</pre>}
                <div class="df"><button type="button" class="btn line" onClick={() => one(f.path)}>Diese {isNote ? 'Notiz' : 'Datei'} zurückholen</button></div>
              </div>
            )}
          </>
        ))}
        {files.length > SHOWN && <p class="muted">Und {num(files.length - SHOWN)} weitere. Die Suche grenzt sie ein.</p>}
        {all && files.length === 0 && <p class="muted">Nichts gefunden.</p>}
      </div>
    </>
  );
}
