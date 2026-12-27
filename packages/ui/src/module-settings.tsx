import type { ModuleState } from '@backsaide/service';
import { useEffect, useState } from 'preact/hooks';
import { call, desk, on } from './bridge.js';
import { size } from './format.js';
import { Row } from './parts.js';
import { store } from './store.js';

/** Official address of the runtime at Microsoft. */
const RUNTIME = 'https://aka.ms/vs/17/release/vc_redist.x64.exe';

const wanted = new Set<() => void>();
let heard = false;

/** How many notes the search for meaning knows. */
function Learned() {
  const [s, set] = useState<{ done: number; all: number; battery: boolean } | null>(null);
  useEffect(() => {
    const ask = (): void => void call('meaningState').then(set, () => undefined);
    ask();
    const t = window.setInterval(ask, 1500);
    return () => clearInterval(t);
  }, []);
  if (!s || s.all === 0) return null;
  return <> {s.done === s.all ? 'Alle Notizen sind gelesen.' : `${s.done} von ${s.all} Notizen gelesen${s.battery ? ', im Akkubetrieb ist Pause' : ''}.`}</>;
}

/** What can be fetched on top of the program. Nothing here loads by itself. */
export function ModuleSettings() {
  const [list, set] = useState<ModuleState[] | null>(null);
  useEffect(() => {
    let here = true;
    const ask = (): void => store.run(async () => {
      const l = await call('modules');
      if (here) set(l);
    });
    if (!heard) on('modules', () => wanted.forEach((f) => f()));
    heard = true;
    wanted.add(ask);
    ask();
    return () => {
      here = false;
      wanted.delete(ask);
    };
  }, []);
  const fetch = async (m: ModuleState): Promise<void> => {
    const yes = await store.ask({ title: `${m.name} laden?`, text: `Geladen werden ${size(m.size)} von GitHub und Hugging Face. Beide sehen dabei deine IP-Adresse, aber nichts aus deinen Notizen. Jede Datei wird geprüft, bevor sie benutzt wird. Danach läuft alles ohne Internet.`, ok: 'Laden' });
    if (yes !== null) await call('moduleFetch', m.id);
  };
  const remove = async (m: ModuleState): Promise<void> => {
    if ((await store.ask({ title: `${m.name} entfernen?`, text: 'Deine Notizen bleiben. Du kannst das Modul jederzeit wieder laden.', ok: 'Entfernen' })) !== null) await call('moduleRemove', m.id);
  };
  return (
    <>
      <p>Module bringen backsAIde Home etwas Neues bei. Sie werden erst geladen, wenn du es willst, und laufen dann auf diesem Rechner.</p>
      <div class="rows">
        {list?.map((m) => (
          <Row
            icon={m.id === 'sprache' ? 'mic' : 'search'}
            name={m.name}
            on={m.state === 'da'}
            text={<>{m.what} {m.state === 'da' ? <>Geladen.{m.id === 'bedeutung' && <Learned />}</> : `${size(m.size)}.`}{!m.fits && ' Für dieses System gibt es das noch nicht.'}{m.problem && <span class="wa"> {m.problem}</span>}<br />{m.by}</>}
          >
            {m.runtime && <button type="button" class="btn line" onClick={() => store.run(() => desk('openLink', RUNTIME))}>Baustein bei Microsoft holen</button>}
            {m.state === 'lädt' && (
              <>
                <span class="meter wide mdl" role="progressbar" aria-label={`${m.name} wird geladen`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor((100 * m.done) / m.size)}><i style={{ width: `${(100 * m.done) / m.size}%` }} /></span>
                <button type="button" class="btn line" onClick={() => store.run(() => call('moduleStop', m.id))}>Abbrechen</button>
              </>
            )}
            {m.state === 'fehlt' && m.fits && <button type="button" class="btn line" onClick={() => store.run(() => fetch(m))}>Laden</button>}
            {m.state === 'da' && <>{m.id === 'sprache' && <button type="button" class="btn line" onClick={() => store.show({ t: 'voice' })}>Aufnehmen</button>}<button type="button" class="btn line" onClick={() => store.run(() => remove(m))}>Entfernen</button></>}
          </Row>
        ))}
        <Row icon="mic" name="Spracheingabe anpassen" text="Mikrofon, Rechte, Tastenkürzel und die Pause vor dem Senden sind auf jedem Rechner anders."><button type="button" class="btn line" onClick={() => store.show({ t: 'speech' })}>Anleitung</button></Row>
      </div>
    </>
  );
}
