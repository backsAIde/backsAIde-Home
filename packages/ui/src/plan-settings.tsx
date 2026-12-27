import { useEffect, useState } from 'preact/hooks';
import { call, desk } from './bridge.js';
import { Field, Row, Seg, Switch } from './parts.js';
import { store } from './store.js';
import { MAC, WINDOWS } from './system.js';

const shown = (keys: string): string => keys.split('+').map((k) => ({ Control: 'Strg', Shift: 'Umschalt', Super: MAC ? '⌘' : WINDOWS ? 'Windows' : 'Super', Space: 'Leertaste' })[k] ?? k).join(' ');

/** Keys for the whole computer: the next ones that are pressed are taken. */
function Keys({ keys, works, set }: { keys: string; works: boolean; set: (k: string) => void }) {
  const [waits, wait] = useState(false);
  const take = (e: KeyboardEvent): void => {
    if (!waits || e.key === 'Tab') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') return wait(false);
    // The place on the keyboard, so that Alt Gr and Shift do not make another sign of it.
    const sign = /^Key([A-Z])$/.exec(e.code)?.[1] ?? /^Digit(\d)$/.exec(e.code)?.[1] ?? (/^F\d{1,2}$/.test(e.code) ? e.code : e.code === 'Space' ? 'Space' : null);
    if (!sign) return;
    wait(false);
    set([...(e.ctrlKey ? ['Control'] : []), ...(e.metaKey ? ['Super'] : []), ...(e.altKey ? ['Alt'] : []), ...(e.shiftKey ? ['Shift'] : []), sign].join('+'));
  };
  return (
    <>
      {keys && !works && <small class="wa">Gerade belegt</small>}
      <button type="button" class={waits ? 'btn line on' : 'btn line'} data-keys aria-label="Tasten für die Schnellnotiz" onClick={() => wait(!waits)} onKeyDown={take} onBlur={() => wait(false)}>{waits ? 'Jetzt Tasten drücken …' : keys ? shown(keys) : 'Tasten festlegen'}</button>
      {keys && <button type="button" class="btn line" onClick={() => set('')}>Aus</button>}
    </>
  );
}

export function PlanSettings() {
  const h = store.home;
  const [works, setWorks] = useState(true);
  const [login, setLogin] = useState<boolean | null>(null);
  useEffect(() => store.run(async () => (setWorks(await desk('quickWorks')), setLogin(await desk('atLogin', null)))), []);
  if (!h) return null;
  const { remind: r, quick: q, background } = h.settings;
  const keys = (k: string): void =>
    store.run(async () => {
      if (!(await desk('quickKeys', k))) return store.say(`${shown(k)} benutzt schon ein anderes Programm. Bitte andere Tasten wählen.`);
      setWorks(await desk('quickWorks'));
    });
  return (
    <>
      <div class="rows">
        <Row icon="clock" name="Erinnern" text="Windows zeigt eine Meldung zur Uhrzeit der Aufgabe und vor Terminen. Dafür muss backsAIde Home laufen, auch neben der Uhr. Verpasstes vom letzten Tag kommt beim Start."><Switch label="Erinnern" on={r.on} set={(on) => store.run(() => call('setRemind', { on }))} /></Row>
        {r.on && <Row icon="cal" name="Minuten vor einem Termin"><Field label="Minuten vor einem Termin" width={70} value={String(r.before)} save={(v) => call('setRemind', { before: Number(v) })} /></Row>}
        {r.on && (
          <Row icon="task" name="Jeden Tag eine Übersicht" text="Termine und fällige Aufgaben des Tages in einer Meldung.">
            {r.daily && <input class="in" type="time" value={r.at} aria-label="Uhrzeit der Übersicht" onChange={(e) => { const at = e.currentTarget.value; if (at) store.run(() => call('setRemind', { at })); }} />}
            <Switch label="Jeden Tag eine Übersicht" on={r.daily} set={(daily) => store.run(() => call('setRemind', { daily }))} />
          </Row>
        )}
      </div>
      <h4>Schnellnotiz</h4>
      <div class="rows">
        <Row icon="pen" name="Tasten für überall" text="Öffnet ein kleines Fenster zum Festhalten, auch wenn du gerade in einem anderen Programm bist. Zum Beispiel Strg Alt N."><Keys keys={q.keys} works={works} set={keys} /></Row>
        <Row icon="files" name="Wohin"><Seg label="Wohin die Schnellnotiz kommt" value={q.to} items={[{ id: 'tag', name: 'Notiz von heute' }, { id: 'neu', name: 'Eigene Notiz' }]} set={(to) => store.run(() => call('quickTo', to))} /></Row>
      </div>
      <h4>Start und Home-Bildschirm</h4>
      <div class="rows">
        <Row icon="hdd" name="Mit Windows starten" text={`Startet beim Anmelden ohne Fenster, als Symbol neben der Uhr. So klappen Erinnerungen und Schnellnotiz immer.${background ? '' : ' „Im Hintergrund weiterlaufen“ wird dabei mit eingeschaltet.'}`}>{login !== null && <Switch label="Mit Windows starten" on={login} set={(on) => store.run(async () => setLogin(await desk('atLogin', on)))} />}</Row>
        <Row icon="again" name="Wiedersehen auf dem Home-Bildschirm" text="Notizen mit Wiedervorlage, vom selben Tag früherer Jahre und lange nicht gesehene."><Switch label="Wiedersehen auf dem Home-Bildschirm" on={h.settings.appearance.again} set={(again) => store.setAppearance({ again })} /></Row>
      </div>
    </>
  );
}
