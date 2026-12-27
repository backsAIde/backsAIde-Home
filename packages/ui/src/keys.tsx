import { Icon } from './icons.js';
import { Pop } from './parts.js';

const KEYS: [string, [string, string][]][] = [
  ['Überall', [['Strg K', 'Suchen, Funktion finden'], ['Strg O', 'Alle Notizen'], ['Strg N', 'Neue Notiz'], ['Strg D', 'Tagesnotiz von heute'], ['Strg T', 'Aufgaben'], ['Strg Umschalt E', 'Ordnerbaum ein- oder ausblenden'], ['Strg Umschalt S', 'Sprachnotiz'], ['F8', 'Mit der Stimme steuern'], ['F9', 'Diktieren, wo der Cursor steht'], ['Strg G', 'Graph'], ['Strg M', 'E-Mails'], ['Strg Umschalt M', 'Neue E-Mail'], ['Strg J', 'Agenten'], ['Strg Komma', 'Einstellungen'], ['Alt ←  Alt →', 'Zurück und vor'], ['Esc', 'Schließen']]],
  ['In der Notiz', [['Strg E', 'Schreiben oder Lesen'], ['Strg F', 'In der Notiz suchen und ersetzen'], ['Strg Umschalt O', 'Gliederung'], ['Strg B', 'Fett'], ['Strg I', 'Kursiv'], ['Strg L', 'Aufgabe'], ['/', 'Menü zum Einfügen'], ['Strg Umschalt X', 'Abschnitt ein- oder ausklappen'], ['Strg Z', 'Rückgängig'], ['F2', 'Umbenennen'], ['Strg P', 'Drucken oder als PDF speichern'], ['Strg +  Strg −', 'Schrift größer oder kleiner'], ['[[', 'Notiz verknüpfen'], ['#', 'Schlagwort setzen']]],
  ['In einer Sitzung', [['Strg 1 bis 9', 'Zu einer anderen Sitzung wechseln'], ['Strg V', 'Einfügen'], ['Strg C', 'Kopieren, ohne Markierung abbrechen'], ['Esc', 'Agenten anhalten'], ['Umschalt Tab', 'Rechte weiterschalten']]],
  ['In den E-Mails', [['Strg R', 'Antworten'], ['Strg Umschalt R', 'Allen antworten'], ['Strg F', 'E-Mails suchen'], ['Strg Enter', 'Senden'], ['Entf', 'In den Papierkorb']]],
];

export function Keys({ close }: { close: () => void }) {
  return (
    <Pop cls="dlg" label="Tastenkürzel" close={close}>
      <div class="dh3"><h3>Tastenkürzel</h3><button type="button" class="btn ic" aria-label="Schließen" onClick={close}><Icon n="x" /></button></div>
      <div class="db">
        {KEYS.map(([t, rows]) => (
          <>
            <h4>{t}</h4>
            <dl class="ks">{rows.map(([k, v]) => <div><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>)}</dl>
          </>
        ))}
        <p class="note-s">Gespeichert wird von selbst, kurz nach jedem Tippen.</p>
      </div>
    </Pop>
  );
}
