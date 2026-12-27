import { useEffect, useState } from 'preact/hooks';
import { agents } from './agent-store.js';
import { call } from './bridge.js';
import { Icon } from './icons.js';
import { many } from './format.js';
import { Pop } from './parts.js';
import { store, useStore } from './store.js';

/** One question for several models at once. Each answers in its own conversation. */
export function AskAll({ close }: { close: () => void }) {
  useStore();
  const tabs = agents.s?.tabs.filter((t) => t.state !== 'beendet' && t.state !== 'ruht' && !t.job && t.agent !== 'install') ?? [];
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState<{ id: string; problem: string }[]>([]);
  useEffect(() => store.run(() => agents.know()), []);
  const chosen = tabs.filter((t) => !off.has(t.id));
  const others = agents.programs?.filter((p) => p.found && p.startable && !tabs.some((t) => t.agent === p.id)) ?? [];
  const go = (): void =>
    store.run(async () => {
      setBusy(true);
      try {
        const r = await call('askAll', chosen.map((t) => t.id), text.trim());
        const bad = r.flatMap((x) => (x.problem === null ? [] : [{ id: x.id, problem: x.problem }]));
        const good = r.filter((x) => x.problem === null).map((x) => x.id);
        if (good.length > 0) {
          agents.go(good[0] ?? '');
          if (good[1]) agents.beside = good[1];
          store.bump();
        }
        if (bad.length === 0) {
          close();
          return store.say(`Gefragt: ${many(good.length, 'Modell', 'Modelle')}. Die Antworten kommen in den Reitern.`);
        }
        setLeft(bad);
        // Those that have the question already are not asked twice.
        setOff(new Set([...off, ...good]));
      } finally {
        setBusy(false);
      }
    });
  return (
    <Pop cls="dlg small" label="Alle fragen" close={close}>
      <div class="dh3"><h3>Alle fragen</h3><button type="button" class="btn ic" aria-label="Schließen" onClick={close}><Icon n="x" /></button></div>
      <div class="db">
        <textarea class="in wide area" rows={5} data-first aria-label="Frage an alle" placeholder="Deine Frage" value={text} onInput={(e) => setText(e.currentTarget.value)} />
        {tabs.length === 0 && <p class="muted">Es läuft noch kein Modell. Starte unten eines oder mehrere.</p>}
        {tabs.map((t) => {
          const p = left.find((x) => x.id === t.id);
          return (
            <label class="tick"><input type="checkbox" checked={!off.has(t.id)} onChange={(e) => { const n = new Set(off); if (e.currentTarget.checked) n.delete(t.id); else n.add(t.id); setOff(n); }} /><Who agent={t.agent} />{t.title}{p && <span class="wa"> {p.problem}</span>}</label>
          );
        })}
        {others.length > 0 && <div class="fs">{others.map((p) => <button type="button" class="fc" onClick={() => store.run(async () => { await call('agentStart', { agent: p.id, place: { at: 'agenten' }, sub: '', call: '' }); await agents.refresh(); })}><Icon n="plus" small />{p.name} starten</button>)}</div>}
        <p class="note-s">Die Frage geht an jeden angehakten Anbieter und verbraucht dort Kontingent. Ein neu gestartetes Modell fragt zuerst selbst etwas: Sieh dort nach, bevor du es mitfragst.</p>
      </div>
      <div class="df">
        <button type="button" class="btn line" onClick={close}>Abbrechen</button>
        <button type="button" class="btn pri" disabled={busy || !text.trim() || chosen.length === 0} onClick={go}>{busy ? 'Einen Moment …' : `${many(chosen.length, 'Modell', 'Modelle')} fragen`}</button>
      </div>
    </Pop>
  );
}

const LETTER: Record<string, string> = { claude: 'C', codex: 'O', antigravity: 'G', copilot: 'P', ollama: 'L' };
/** The letter of a maker, to tell the conversations apart. */
export const Who = ({ agent }: { agent: string }) => (LETTER[agent] ? <i class="who" aria-hidden="true">{LETTER[agent]}</i> : null);
