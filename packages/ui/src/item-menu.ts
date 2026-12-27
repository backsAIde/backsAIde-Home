import { dirOf, linkItem, reminderOf, withoutReminder } from '@backsaide/core';
import { call } from './bridge.js';
import { store, type ItemHandle } from './store.js';

/** The entry the menu was opened for. The menu itself belongs to the system and only gives back a name. */
let held: ItemHandle | null = null;

export function underMouse(x: number, y: number): { id: string; name: string }[] {
  held = store.overlay || store.question || store.choice || store.home?.locked ? null : (store.editor?.itemAt(x, y) ?? null);
  if (!held) return [];
  const { item } = held;
  const linked = linkItem(`${item.lead}${item.words}`, 'x') === null;
  return [
    ...(linked || !item.name ? [] : [{ id: 'notiz', name: 'Notiz dazu anlegen …' }]),
    { id: 'bemerkung', name: 'Kurze Bemerkung …' },
    { id: 'erinnern', name: 'Daran erinnern …' },
    item.box === null || item.box === ' ' ? { id: 'haken', name: 'Abhaken' } : { id: 'haken', name: 'Haken wegnehmen' },
    { id: 'hoch', name: 'Nach oben' },
    { id: 'runter', name: 'Nach unten' },
    { id: 'weg', name: 'Eintrag löschen' },
  ];
}

const pad = (n: number): string => String(n).padStart(2, '0');
const at = (days: number, time: string): string => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${time}`;
};
const changed = (ok: boolean): void => {
  if (!ok) store.say('An dieser Stelle hat sich die Notiz gerade geändert. Bitte noch einmal.');
};

export async function itemDo(id: string): Promise<void> {
  const h = held;
  const note = store.note;
  held = null;
  if (!h || !note) return;
  switch (id) {
    case 'notiz': {
      const name = await store.ask({ title: 'Notiz dazu anlegen', text: 'Der Eintrag führt danach zu dieser Notiz. Gibt es sie schon, wird sie nur verknüpft.', label: 'Name', value: h.item.name, ok: 'Anlegen' });
      if (!name?.trim() || store.note !== note) return;
      const { path, made } = await call('noteFor', name.trim(), dirOf(note.path));
      const link = await call('linkText', path, note.path);
      if (!h.line((l) => linkItem(l, link))) return changed(false);
      return store.say(made ? `„${name.trim()}“ ist angelegt.` : `„${name.trim()}“ gab es schon und ist jetzt verknüpft.`, { name: 'Öffnen', run: () => store.run(() => store.open(path)) });
    }
    case 'bemerkung': {
      const text = await store.ask({ title: 'Kurze Bemerkung', text: `Steht als Zeile unter „${h.item.name}“.`, label: 'Bemerkung', ok: 'Eintragen' });
      if (text?.trim()) changed(h.below(text));
      return;
    }
    case 'erinnern': {
      const now = reminderOf(`${h.item.lead}${h.item.words}`);
      const when = await store.pick({
        title: 'Wann erinnern?',
        hint: 'Zeitpunkt suchen',
        items: [
          ...(new Date().getHours() < 18 ? [{ id: at(0, '18:00'), name: 'Heute, 18:00 Uhr' }] : []),
          { id: at(1, '09:00'), name: 'Morgen, 9:00 Uhr' },
          { id: at(1, '18:00'), name: 'Morgen, 18:00 Uhr' },
          { id: at(7, '09:00'), name: 'In einer Woche, 9:00 Uhr' },
          ...(now ? [{ id: '-', name: 'Nicht mehr erinnern' }] : []),
        ],
      });
      if (!when) return;
      // Only a task can remind: a plain entry becomes one.
      return changed(h.line((l) => {
        const task = /^\s*(?:[-*+]|\d+[.)])\s+\[.\]/.test(l) ? l : l.replace(/^(\s*(?:[-*+]|\d+[.)])\s+)/, '$1[ ] ');
        return when === '-' ? withoutReminder(l) : `${withoutReminder(task).trimEnd()} ⏰ ${when}`;
      }));
    }
    case 'haken':
      return changed(h.line((l) => (h.item.box === null ? l.replace(/^(\s*(?:[-*+]|\d+[.)])\s+)/, '$1[x] ') : l.replace(/\[.\]/, h.item.box === ' ' ? '[x]' : '[ ]'))));
    case 'hoch':
    case 'runter':
      if (!h.move(id === 'hoch')) store.say(id === 'hoch' ? 'Das ist schon der erste Eintrag.' : 'Das ist schon der letzte Eintrag.');
      return;
    case 'weg':
      return changed(h.remove());
  }
}
