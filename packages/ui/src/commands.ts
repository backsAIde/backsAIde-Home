import { LANG } from '@backsaide/core';
import { agents } from './agent-store.js';
import type { IconName } from './icons.js';
import { actionsOnMail } from './mail.js';
import { mail } from './mail-store.js';
import { actionsOnNote, backupNow, newBoardNote, newPinnwand, renameTagAsk } from './note-actions.js';
import { clipAsk } from './clip.js';
import { dictate, talk } from './talk.js';
import { speak } from './voice.js';
import { store, type Section } from './store.js';

export interface Command {
  name: string;
  /** Other words people may type for it. */
  words: string;
  icon: IconName;
  keys?: string;
  run: () => void;
}

const settings = (name: string, at: Section, words: string, icon: IconName = 'sliders'): Command => ({ name, words: `einstellung ${words}`, icon, run: () => store.show({ t: 'settings', at }) });

/** Every function and every setting, for the one search. */
export function commands(): Command[] {
  const h = store.home;
  const note = store.note ? actionsOnNote(store.note.path).map((a): Command => ({ ...a, words: `notiz ${a.words}` })) : [];
  return [
    { name: 'Neue Notiz', words: 'anlegen erstellen schreiben', icon: 'plus', keys: 'Strg N', run: () => store.run(() => store.create('', store.folder || null)) },
    { name: 'Tagesnotiz von heute', words: 'tagebuch datum journal', icon: 'cal', keys: 'Strg D', run: () => store.run(() => store.daily(Date.now())) },
    { name: 'Aufgaben', words: 'todo fällig erledigen datum wiederholung erinnern', icon: 'task', keys: 'Strg T', run: () => store.show({ t: 'tasks' }) },
    { name: 'Sprachnotiz', words: 'diktieren aufnehmen mikrofon sprechen spracheingabe', icon: 'mic', keys: 'Strg Umschalt S', run: () => store.run(speak) },
    { name: 'Webseite sammeln', words: 'internet artikel adresse link url clipper browser speichern', icon: 'link', run: () => store.run(clipAsk) },
    { name: 'Neue Pinnwand', words: 'canvas whiteboard karten fläche zeichnen mindmap brainstorming', icon: 'grid', run: () => store.run(newPinnwand) },
    { name: 'Neue Tafel', words: 'kanban board spalten karten projekt', icon: 'split', run: () => store.run(newBoardNote) },
    { name: 'Kalender', words: 'tagesnotizen tagebuch monat termine termin aufgaben', icon: 'cal', run: () => store.show({ t: 'days' }) },
    { name: 'Alle Notizen', words: 'übersicht liste ordner', icon: 'files', keys: 'Strg O', run: () => store.show({ t: 'notes', q: '' }) },
    ...(store.has('tree') ? [{ name: store.treeShown ? 'Ordnerbaum ausblenden' : 'Ordnerbaum einblenden', words: 'ordner dateien leiste links verzeichnis explorer', icon: 'tree' as const, keys: 'Strg Umschalt E', run: () => store.toggleTree() }] : []),
    { name: 'Graph', words: 'verknüpfungen netz vernetzung', icon: 'graph', keys: 'Strg G', run: () => store.show({ t: 'graph' }) },
    ...note,
    { name: 'Schlagwort umbenennen', words: 'tag ändern zusammenlegen', icon: 'tag', run: () => store.run(() => renameTagAsk()) },
    { name: 'E-Mails', words: 'post postfach posteingang mail lesen', icon: 'mail', keys: 'Strg M', run: () => store.showMail() },
    { name: 'Neue E-Mail', words: 'post mail schreiben senden verfassen', icon: 'send', keys: 'Strg Umschalt M', run: () => store.run(() => mail.write()) },
    ...actionsOnMail(),
    { name: 'Agenten', words: 'claude codex ki cockpit terminal sitzung', icon: 'agent', keys: 'Strg J', run: () => (store.agent && !store.overlay ? store.hideAgent() : store.showAgent()) },
    { name: 'Neue Aufgabe für einen Agenten', words: 'claude codex cowork auftrag ki erledigen', icon: 'task', run: () => store.run(async () => (await agents.know(), store.show({ t: 'job' }))) },
    { name: 'Heute: Briefing, Aufgaben, Verbrauch', words: 'übersicht tag claude tokens limit abo', icon: 'agent', run: () => (store.showAgent(), agents.show('heute')) },
    { name: 'Skills', words: 'fähigkeiten claude plugins befehle', icon: 'agent', run: () => (store.showAgent(), agents.show('skills')) },
    { name: 'Jetzt sichern', words: 'sicherung backup stick nas', icon: 'hdd', run: () => store.run(backupNow) },
    ...(h?.settings.backup.place ? [{ name: 'Aus der Sicherung zurückholen', words: 'wiederherstellen backup restore', icon: 'hist' as const, run: () => store.show({ t: 'backups' as const }) }] : []),
    ...(h?.settings.password ? [{ name: 'Sperren', words: 'passwort abschließen', icon: 'lock' as const, run: () => store.run(() => store.lock()) }] : []),
    { name: 'Tastenkürzel', words: 'hilfe tastatur tasten', icon: 'key', run: () => store.show({ t: 'keys' }) },
    settings('Einstellungen', 'ordner', 'optionen'),
    settings('Notizordner öffnen oder wechseln', 'ordner', 'tresor vault obsidian', 'folder'),
    settings('Notizen übernehmen', 'ordner', 'import obsidian evernote joplin zip', 'open'),
    { name: 'Papierkorb öffnen', words: 'gelöscht wiederherstellen', icon: 'bin', run: () => store.show({ t: 'bin' }) },
    { name: 'Spracheingabe anpassen', words: 'mikrofon diktieren wispr flow hilfe enter kürzel', icon: 'mic', run: () => store.show({ t: 'speech' }) },
    { name: 'Mit der Stimme steuern', words: 'sprechen befehl sprachsteuerung wispr flow', icon: 'talk', keys: 'F8', run: () => store.run(talk) },
    { name: 'Diktieren', words: 'schreiben sprechen spracheingabe', icon: 'mic', keys: 'F9', run: () => dictate() },
    { name: 'Alle Modelle fragen', words: 'claude codex gemini copilot agenten gleichzeitig', icon: 'forward', run: () => store.show({ t: 'ask' }) },
    { name: 'Stichwörter', words: 'schlagwörter begriffe index verzeichnis tags', icon: 'tag', run: () => store.show({ t: 'words', at: '' }) },
    settings('Ordner für Anhänge und neue Notizen', 'notizen', 'bilder dateien', 'folder'),
    settings('Tagesnotizen und Vorlagen einstellen', 'notizen', 'datumsformat', 'cal'),
    settings('Erinnerungen', 'planen', 'aufgaben termine meldung benachrichtigung', 'clock'),
    settings('Schnellnotiz', 'planen', 'tastenkürzel überall fenster festhalten', 'pen'),
    settings('Mit Windows starten', 'planen', 'autostart anmelden', 'hdd'),
    settings('Wiedersehen', 'planen', 'wiedervorlage alte notizen', 'again'),
    settings('Rechtschreibprüfung', 'notizen', 'wörterbuch fehler', 'text'),
    settings('E-Mail-Postfach einrichten', 'email', 'konto imap smtp gmx aol gmail web.de signatur', 'mail'),
    settings('Agenten einrichten und verbinden', 'agenten', 'claude codex chatgpt gemini antigravity copilot cursor ollama lm studio mcp schlüssel rechte zugang', 'agent'),
    settings('Schrift und Farben der Sitzungen', 'agenten', 'terminal größe', 'text'),
    settings('Sicherung einrichten', 'sicherung', 'backup stick nas platte zeitplan uhrzeit', 'hdd'),
    settings('Im Hintergrund weiterlaufen', 'sicherung', 'fenster schließen infobereich uhr symbol', 'hdd'),
    settings('Browser-Erweiterung', 'notizen', 'chrome edge webseite sammeln clipper', 'link'),
    settings('Funktionen ein- oder ausschalten', 'module', 'ordnerbaum vorschau slash menü fußnoten auslagern zusammenführen erwähnungen verweise einklappen falten'),
    settings('Ordner von der Suche ausnehmen', 'notizen', 'ignorieren ausschließen graph verstecken', 'search'),
    settings('Notizen zum Lesen oder Schreiben öffnen', 'notizen', 'ansicht standard', 'eye'),
    settings('Zeilennummern und Einrückungslinien', 'aussehen', 'editor lesebreite breite spalte', 'list'),
    settings('Module', 'module', 'nachladen sprachnotiz whisper erweiterung bedeutung ähnlich', 'plus'),
    settings('Hell oder dunkel', 'aussehen', 'darstellung nachtmodus dark design', 'sun'),
    settings('Farbstil', 'aussehen', 'farbe petrol blau grün bernstein graphit', 'sun'),
    settings('Schriftgröße der Notizen', 'aussehen', 'größer kleiner lesen', 'text'),
    settings('Passwort beim Start', 'sperre', 'sperre sicherheit', 'lock'),
    settings('Nach neuer Version suchen', 'ueber', 'update aktualisieren aktualisierung upgrade', 'down'),
    settings('Über backsAIde Home', 'ueber', 'version lizenz', 'book'),
  ];
}

const fold = (s: string): string => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

/** What was spoken comes as a sentence: „Öffne Module.“ means Module. */
export const spoken = (q: string): string => q.trim().replace(/^[¿¡]|[.!?…]+$/g, '').replace(OPEN[LANG], '').replace(SMALL[LANG], '').trim();
const OPEN = {
  de: /^(?:bitte\s+)?(?:öffne|öffnen|zeige?|zeig mir|starte|geh(?:e)? zu|suche?(?: nach)?|finde)\s+(?=\S)/i,
  en: /^(?:please\s+)?(?:open|show(?: me)?|start|go to|search(?: for)?|find)\s+(?=\S)/i,
  fr: /^(?:ouvre|ouvrir|montre(?:-moi)?|affiche|lance|va à|cherche|trouve)\s+(?=\S)/i,
  es: /^(?:abre|abrir|muestra|muéstrame|inicia|ve a|busca|encuentra)\s+(?=\S)/i,
};
const SMALL = { de: /^(?:mir|bitte|die|den|das|mal)\s+(?=\S)/i, en: /^(?:the|my)\s+(?=\S)/i, fr: /^(?:(?:le|la|les|mes)\s+|l[’'])(?=\S)/i, es: /^(?:el|la|los|las|mis)\s+(?=\S)/i };

export function findCommands(q: string, all = commands()): Command[] {
  const parts = fold(spoken(q)).split(/\s+/).filter(Boolean);
  if (parts.length === 0) return [];
  const score = (c: Command): number => {
    const name = fold(c.name);
    const words = `${name} ${fold(c.words)}`.split(/[\s,]+/);
    if (!parts.every((p) => words.some((w) => w.startsWith(p)))) return 0;
    return name.startsWith(parts[0] ?? '') ? 3 : parts.every((p) => name.includes(p)) ? 2 : 1;
  };
  return all
    .map((c) => ({ c, s: score(c) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 5)
    .map((x) => x.c);
}
