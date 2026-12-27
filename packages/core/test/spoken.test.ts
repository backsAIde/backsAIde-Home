import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addEntry, sayable, tickEntry, understand, type SpokenWorld } from '../src/spoken.js';

const world: SpokenWorld = {
  notes: ['Reise', 'Einkaufsliste', 'Rezepte Sommer', 'Garten', 'Plan A', 'Plan B'],
  areas: ['Rezepte', 'Privat'],
  agents: [{ id: 'claude', name: 'Claude Code' }, { id: 'codex', name: 'OpenAI Codex' }, { id: 'antigravity', name: 'Gemini (Google Antigravity)' }, { id: 'copilot', name: 'GitHub Copilot CLI' }],
  commands: [{ name: 'Kalender', words: 'termine monat' }, { name: 'Jetzt sichern', words: 'backup' }, { name: 'Module', words: 'sprachnotiz' }, { name: 'Papierkorb öffnen', words: 'gelöscht' }, { name: 'In den Papierkorb', words: 'löschen entfernen' }, { name: 'Aufgaben', words: 'todo' }],
};
const u = (s: string): unknown => understand(s, world);

test('commands as they are spoken', () => {
  assert.deepEqual(u('Öffne den Kalender.'), { do: 'befehl', name: 'Kalender' });
  assert.deepEqual(u('Jetzt sichern'), { do: 'befehl', name: 'Jetzt sichern' });
  assert.deepEqual(u('Suche Tomaten.'), { do: 'suche', q: 'Tomaten' });
  assert.deepEqual(u('Neue Notiz Einkauf.'), { do: 'neu', title: 'Einkauf' });
  assert.deepEqual(u('Öffne Notiz Reise.'), { do: 'notiz', name: 'Reise' });
  assert.deepEqual(u('Schreib Milch auf die Einkaufsliste.'), { do: 'eintrag', item: 'Milch', list: 'Einkaufsliste' });
  assert.deepEqual(u('Hake Brot ab.'), { do: 'haken', item: 'Brot' });
  assert.deepEqual(u('Wechsle zu Rezepte.'), { do: 'bereich', name: 'Rezepte' });
  assert.deepEqual(u('Starte Claude.'), { do: 'agent', id: 'claude', name: 'Claude Code' });
  assert.deepEqual(u('Wechsle zu Gemini'), { do: 'agent', id: 'antigravity', name: 'Gemini (Google Antigravity)' });
  for (const [s, d] of [['Zurück.', 'zurueck'], ['Ja.', 'ja'], ['Bestätigen', 'ja'], ['Abbrechen.', 'nein'], ['Schließen', 'zu']] as const) assert.deepEqual(u(s), { do: d }, s);
});

test('what the recogniser really wrote is understood all the same', () => {
  assert.deepEqual(u('Neue Notizeinkauf'), { do: 'neu', title: 'Einkauf' });
  assert.deepEqual(u('Neuer Notizeinkauf.'), { do: 'neu', title: 'Einkauf' });
  assert.deepEqual(u('Öffne Notizweise.'), { do: 'notiz', name: 'Reise' });
  assert.deepEqual(u('Öffner Notizreise.'), { do: 'notiz', name: 'Reise' });
  assert.deepEqual(u('Schreibt Milch auf die Einkaufsliste.'), { do: 'eintrag', item: 'Milch', list: 'Einkaufsliste' });
  assert.deepEqual(u('Hake Brotab.'), { do: 'haken', item: 'Brot' });
  assert.deepEqual(u('Wechsel zu Rezepten.'), { do: 'bereich', name: 'Rezepte' });
  for (const s of ['Starte Klaot', 'Starter Clut.', 'Stateklaot', 'Starter Claude.']) assert.deepEqual(u(s), { do: 'agent', id: 'claude', name: 'Claude Code' }, s);
  assert.deepEqual(u('Yeah.'), { do: 'ja' });
});

test('what is not clear does nothing', () => {
  for (const s of ['', 'Jetzt zieh ich an.', 'Das Wetter ist heute schön', 'Öffne Notiz Plan', 'Schreib Milch auf die Steuererklärung']) assert.equal((u(s) as { do: string }).do, 'unklar', s);
  assert.ok((u('Öffne Notiz Plan') as { offers: string[] }).offers.includes('Öffne Notiz Plan A'));
  assert.notDeepEqual(u('Papierkorb'), { do: 'befehl', name: 'In den Papierkorb' });
});

test('entries are written as the list is, and the rest stays', () => {
  assert.equal(addEntry('# Liste\n\n- [x] Brot\n  vom Bäcker\n\nEnde\n', 'Milch'), '# Liste\n\n- [x] Brot\n  vom Bäcker\n- [ ] Milch\n\nEnde\n');
  assert.equal(addEntry('1. a\r\n2. b\r\n', 'c'), '1. a\r\n2. b\r\n3. c\r\n');
  assert.equal(addEntry('', 'Milch'), '- Milch\n');
  assert.equal(addEntry('Text', 'Milch'), 'Text\n\n- Milch\n');
  assert.deepEqual(tickEntry('- [ ] Brot\r\n- Milch\n', 'brot'), { text: '- [x] Brot\r\n- Milch\n', name: 'Brot' });
  assert.deepEqual(tickEntry('- *Milch*\n', 'Milch'), { text: '- [x] *Milch*\n', name: 'Milch' });
  assert.equal(tickEntry('- [x] Brot\n', 'Brot'), null);
  assert.equal(tickEntry('- Brot\n- Brot\n', 'Brot'), null);
});

// ---- everyday sentences, against the functions the program really has

const full: SpokenWorld = {
  notes: ['Einkaufsliste', 'Reise'],
  areas: ['Notizen', 'Rezepte'],
  agents: world.agents,
  commands: [
    { name: 'Neue Notiz', words: 'anlegen erstellen schreiben' },
    { name: 'Tagesnotiz von heute', words: 'tagebuch datum journal' },
    { name: 'Aufgaben', words: 'todo fällig erledigen datum wiederholung erinnern' },
    { name: 'Sprachnotiz', words: 'diktieren aufnehmen mikrofon sprechen spracheingabe' },
    { name: 'Webseite sammeln', words: 'internet artikel adresse link url clipper browser speichern' },
    { name: 'Neue Pinnwand', words: 'canvas whiteboard karten fläche zeichnen mindmap brainstorming' },
    { name: 'Neue Tafel', words: 'kanban board spalten karten projekt' },
    { name: 'Kalender', words: 'tagesnotizen tagebuch monat termine termin aufgaben' },
    { name: 'Alle Notizen', words: 'übersicht liste ordner' },
    { name: 'Graph', words: 'verknüpfungen netz vernetzung' },
    { name: 'Schlagwort umbenennen', words: 'tag ändern zusammenlegen' },
    { name: 'E-Mails', words: 'post postfach posteingang mail lesen' },
    { name: 'Neue E-Mail', words: 'post mail schreiben senden verfassen' },
    { name: 'Agenten', words: 'claude codex ki cockpit terminal sitzung' },
    { name: 'Neue Aufgabe für einen Agenten', words: 'claude codex cowork auftrag ki erledigen' },
    { name: 'Heute: Briefing, Aufgaben, Verbrauch', words: 'übersicht tag claude tokens limit abo' },
    { name: 'Skills', words: 'fähigkeiten claude plugins befehle' },
    { name: 'Jetzt sichern', words: 'sicherung backup stick nas' },
    { name: 'Aus der Sicherung zurückholen', words: 'wiederherstellen backup restore' },
    { name: 'Sperren', words: 'passwort abschließen' },
    { name: 'Tastenkürzel', words: 'hilfe tastatur tasten' },
    { name: 'Einstellungen', words: 'einstellung optionen' },
    { name: 'Notizordner öffnen oder wechseln', words: 'einstellung tresor vault obsidian' },
    { name: 'Notizen übernehmen', words: 'einstellung import obsidian evernote joplin zip' },
    { name: 'Papierkorb öffnen', words: 'gelöscht wiederherstellen' },
    { name: 'Spracheingabe anpassen', words: 'mikrofon diktieren wispr flow hilfe enter kürzel' },
    { name: 'Mit der Stimme steuern', words: 'sprechen befehl sprachsteuerung wispr flow' },
    { name: 'Diktieren', words: 'schreiben sprechen spracheingabe' },
    { name: 'Alle Modelle fragen', words: 'claude codex gemini copilot agenten gleichzeitig' },
    { name: 'Stichwörter', words: 'schlagwörter begriffe index verzeichnis tags' },
    { name: 'Ordner für Anhänge und neue Notizen', words: 'einstellung bilder dateien' },
    { name: 'Tagesnotizen und Vorlagen einstellen', words: 'einstellung datumsformat' },
    { name: 'Erinnerungen', words: 'einstellung aufgaben termine meldung benachrichtigung' },
    { name: 'Schnellnotiz', words: 'einstellung tastenkürzel überall fenster festhalten' },
    { name: 'Mit Windows starten', words: 'einstellung autostart anmelden' },
    { name: 'Wiedersehen', words: 'einstellung wiedervorlage alte notizen' },
    { name: 'Rechtschreibprüfung', words: 'einstellung wörterbuch fehler' },
    { name: 'E-Mail-Postfach einrichten', words: 'einstellung konto imap smtp gmx aol gmail web.de signatur' },
    { name: 'Agenten einrichten und verbinden', words: 'einstellung claude codex chatgpt gemini antigravity copilot cursor ollama lm studio mcp schlüssel rechte zugang' },
    { name: 'Schrift und Farben der Sitzungen', words: 'einstellung terminal größe' },
    { name: 'Sicherung einrichten', words: 'einstellung backup stick nas platte zeitplan uhrzeit' },
    { name: 'Im Hintergrund weiterlaufen', words: 'einstellung fenster schließen infobereich uhr symbol' },
    { name: 'Browser-Erweiterung', words: 'einstellung chrome edge webseite sammeln clipper' },
    { name: 'Module', words: 'einstellung nachladen sprachnotiz whisper erweiterung bedeutung ähnlich' },
    { name: 'Hell oder dunkel', words: 'einstellung darstellung nachtmodus dark design' },
    { name: 'Farbstil', words: 'einstellung farbe petrol blau grün bernstein graphit' },
    { name: 'Schriftgröße der Notizen', words: 'einstellung größer kleiner lesen' },
    { name: 'Passwort beim Start', words: 'einstellung sperre sicherheit' },
    { name: 'Über backsAIde Home', words: 'einstellung version lizenz' },
    { name: 'In der Notiz suchen', words: 'finden ersetzen' },
    { name: 'Gliederung', words: 'überschriften inhalt springen' },
    { name: 'Wiedervorlage', words: 'erinnern später wiedersehen vorlegen' },
    { name: 'Datei oder Bild anhängen', words: 'einfügen foto pdf' },
    { name: 'Zeichnung einfügen', words: 'malen skizze stift zeichnen' },
    { name: 'Vorlage einfügen', words: 'muster' },
    { name: 'Verlauf der Notiz', words: 'versionen früher stand zurück' },
    { name: 'Umbenennen', words: 'titel name' },
    { name: 'In anderen Ordner verschieben', words: 'umziehen' },
    { name: 'Drucken oder als PDF speichern', words: 'papier export' },
    { name: 'Als E-Mail senden', words: 'mail schicken teilen verschicken' },
    { name: 'Im Ordner zeigen', words: 'explorer datei' },
    { name: 'In den Papierkorb', words: 'löschen entfernen' },
    { name: 'Antworten', words: 'mail zurückschreiben' },
    { name: 'Allen antworten', words: 'mail' },
    { name: 'E-Mail weiterleiten', words: 'schicken' },
    { name: 'E-Mail als Notiz ablegen', words: 'speichern übernehmen' },
    { name: 'E-Mail drucken oder als PDF speichern', words: 'papier' },
  ],
};
const short = (s: string): string => {
  const r = understand(s, full) as Record<string, string | boolean>;
  return r.do === 'unklar' ? 'unklar' : [r.do, r.name ?? r.title ?? r.q ?? r.item, r.list].filter((x) => x !== undefined).join(': ') + (r.fresh ? ' neu' : '');
};

test('the same wish in many words', () => {
  const table: [string, string][] = [
    ['Öffne Claude Code.', 'agent: Claude Code'],
    ['Starte Claude Code.', 'agent: Claude Code'],
    ['Claude Code', 'agent: Claude Code'],
    ['Claude', 'agent: Claude Code'],
    ['Öffne Codex', 'agent: OpenAI Codex'],
    ['Öffne OpenAI Codex', 'agent: OpenAI Codex'],
    ['Starte GitHub Copilot', 'agent: GitHub Copilot CLI'],
    ['Öffne Gemini', 'agent: Gemini (Google Antigravity)'],
    ['Öffne Google Gemini', 'agent: Gemini (Google Antigravity)'],
    ['Neue Sitzung mit Claude', 'agent: Claude Code neu'],
    ['Öffne die Agenten', 'befehl: Agenten'],
    ['Öffne Agent', 'befehl: Agenten'],
    ['Agent öffnen', 'befehl: Agenten'],
    ['Claude öffnen', 'agent: Claude Code'],
    ['Kalender öffnen', 'befehl: Kalender'],
    ['Mach den Kalender auf', 'befehl: Kalender'],
    ['Kannst du den Kalender öffnen', 'befehl: Kalender'],
    ['Ich möchte den Kalender sehen', 'befehl: Kalender'],
    ['Zeig mir meine Aufgaben', 'befehl: Aufgaben'],
    ['Öffne E-Mails', 'befehl: E-Mails'],
    ['Öffne meine Mails', 'befehl: E-Mails'],
    ['Öffne E-Mail', 'befehl: E-Mails'],
    ['Öffne die Post', 'befehl: E-Mails'],
    ['Neue Mail', 'befehl: Neue E-Mail'],
    ['Schreibe eine E-Mail', 'befehl: Neue E-Mail'],
    ['Öffne Einstellungen', 'befehl: Einstellungen'],
    ['Einstellungen öffnen', 'befehl: Einstellungen'],
    ['Öffne die Einstellungen für die Sicherung', 'befehl: Sicherung einrichten'],
    ['Öffne Sicherung', 'befehl: Sicherung einrichten'],
    ['Sicherung starten', 'befehl: Jetzt sichern'],
    ['Mach eine Sicherung', 'befehl: Jetzt sichern'],
    ['Erstelle eine neue Notiz', 'neu: '],
    ['Neue Notiz', 'neu: '],
    ['Notiz erstellen', 'neu: '],
    ['Leg eine neue Notiz an', 'neu: '],
    ['Erstelle Notiz Urlaub', 'neu: Urlaub'],
    ['Mach eine Notiz Urlaub', 'neu: Urlaub'],
    ['Schreib eine Notiz', 'neu: '],
    ['Sprachnotiz', 'befehl: Sprachnotiz'],
    ['Starte Sprachnotiz', 'befehl: Sprachnotiz'],
    ['Sprachnotiz aufnehmen', 'befehl: Sprachnotiz'],
    ['Öffne die Einkaufsliste', 'notiz: Einkaufsliste'],
    ['Einkaufsliste öffnen', 'notiz: Einkaufsliste'],
    ['Einkaufsliste', 'notiz: Einkaufsliste'],
    ['Setz Butter auf die Einkaufsliste', 'eintrag: Butter: Einkaufsliste'],
    ['Füge Butter zur Einkaufsliste hinzu', 'eintrag: Butter: Einkaufsliste'],
    ['Butter auf die Einkaufsliste', 'eintrag: Butter: Einkaufsliste'],
    ['Butter erledigt', 'haken: Butter'],
    ['Streich Butter', 'haken: Butter'],
    ['Such nach Tomaten', 'suche: Tomaten'],
    ['Such Tomaten', 'suche: Tomaten'],
    ['Finde Tomaten', 'suche: Tomaten'],
    ['Öffne den Graph', 'befehl: Graph'],
    ['Öffne Graphen', 'befehl: Graph'],
    ['Öffne den Papierkorb', 'befehl: Papierkorb öffnen'],
    ['Papierkorb leeren', 'unklar'],
    ['Öffne die Übersicht', 'befehl: Alle Notizen'],
    ['Öffne alle Notizen', 'befehl: Alle Notizen'],
    ['Zeige alle Notizen', 'befehl: Alle Notizen'],
    ['Startseite', 'befehl: Alle Notizen'],
    ['Zurück zur Startseite', 'befehl: Alle Notizen'],
    ['Geh zurück', 'zurueck'],
    ['Fenster schließen', 'zu'],
    ['Schließe das Fenster', 'zu'],
    ['Schließ die Notiz', 'zu'],
    ['Mach zu', 'zu'],
    ['Lösche die Notiz', 'befehl: In den Papierkorb'],
    ['Notiz löschen', 'befehl: In den Papierkorb'],
    ['Umbenennen', 'befehl: Umbenennen'],
    ['Benenne die Notiz um', 'befehl: Umbenennen'],
    ['Drucken', 'befehl: Drucken oder als PDF speichern'],
    ['Drucke die Notiz', 'befehl: Drucken oder als PDF speichern'],
    ['Frag alle Modelle', 'befehl: Alle Modelle fragen'],
    ['Alle fragen', 'befehl: Alle Modelle fragen'],
    ['Heller Modus', 'befehl: Hell oder dunkel'],
    ['Mach es dunkel', 'befehl: Hell oder dunkel'],
    ['Dunkel', 'befehl: Hell oder dunkel'],
    ['Öffne Farben', 'befehl: Farbstil'],
    ['Schrift größer', 'befehl: Schriftgröße der Notizen'],
    ['Neue Tafel', 'befehl: Neue Tafel'],
    ['Neue Pinnwand', 'befehl: Neue Pinnwand'],
    ['Öffne Pinnwand', 'unklar'],
    ['Neue Aufgabe', 'befehl: Aufgaben'],
    ['Neuer Termin', 'befehl: Kalender'],
    ['Tagesnotiz', 'befehl: Tagesnotiz von heute'],
    ['Öffne die Tagesnotiz', 'befehl: Tagesnotiz von heute'],
    ['Hilfe', 'hilfe'],
    ['Was kann ich sagen', 'hilfe'],
    ['Wechsle in den Bereich Rezepte', 'bereich: Rezepte'],
    ['Öffne Bereich Rezepte', 'bereich: Rezepte'],
    ['Öffne Rezepte', 'bereich: Rezepte'],
    ['Sperren', 'befehl: Sperren'],
    ['Home beenden', 'unklar'],
    ['Stichwörter', 'befehl: Stichwörter'],
    ['Öffne die Stichwörter', 'befehl: Stichwörter'],
    ['Module', 'befehl: Module'],
    ['Öffne Module', 'befehl: Module'],
    ['Öffne Skills', 'befehl: Skills'],
    ['Öffne Pinnwand', 'unklar'],
    ['Zeig mir den Kalender', 'befehl: Kalender'],
    ['Ruf den Kalender auf', 'befehl: Kalender'],
    ['Könntest du bitte die Aufgaben öffnen', 'befehl: Aufgaben'],
    ['Geh zum Kalender', 'befehl: Kalender'],
    ['Bitte Claude starten', 'agent: Claude Code'],
    ['Starte eine Sitzung mit Gemini', 'agent: Gemini (Google Antigravity) neu'],
    ['Wechsle zu Claude Code', 'agent: Claude Code'],
    ['Sprich mit Codex', 'agent: OpenAI Codex'],
    ['ChatGPT öffnen', 'agent: OpenAI Codex'],
    ['Geh zu den E-Mails', 'befehl: E-Mails'],
    ['Posteingang', 'befehl: E-Mails'],
    ['Zeig mir den Posteingang', 'befehl: E-Mails'],
    ['E-Mail schreiben', 'befehl: Neue E-Mail'],
    ['Ich möchte eine E-Mail schreiben', 'befehl: Neue E-Mail'],
    ['Trag Mehl in die Einkaufsliste ein', 'eintrag: Mehl: Einkaufsliste'],
    ['Schreib bitte Eier auf die Einkaufsliste', 'eintrag: Eier: Einkaufsliste'],
    ['Milch ist gekauft', 'haken: Milch'],
    ['Hake die Milch ab', 'haken: Milch'],
    ['Suche nach dem Rezept', 'suche: dem Rezept'],
    ['Nach Tomaten suchen', 'suche: Tomaten'],
    ['Reise öffnen', 'notiz: Reise'],
    ['Öffne die Notiz Reise', 'notiz: Reise'],
    ['Zeig mir die Notiz Reise', 'notiz: Reise'],
    ['Lege eine Notiz Garten an', 'neu: Garten'],
    ['Neue Notiz mit dem Titel Wartung', 'neu: Wartung'],
    ['Verlauf der Notiz', 'befehl: Verlauf der Notiz'],
    ['Zeig mir den Verlauf', 'befehl: Verlauf der Notiz'],
    ['Vorlage einfügen', 'befehl: Vorlage einfügen'],
    ['Bild anhängen', 'befehl: Datei oder Bild anhängen'],
    ['Notiz drucken', 'befehl: Drucken oder als PDF speichern'],
    ['Notiz verschieben', 'befehl: In anderen Ordner verschieben'],
    ['Sicherung einrichten', 'befehl: Sicherung einrichten'],
    ['Sichere alles', 'befehl: Jetzt sichern'],
    ['Passwort ändern', 'befehl: Passwort beim Start'],
    ['Einstellungen für E-Mail', 'befehl: E-Mail-Postfach einrichten'],
    ['Aufgaben', 'befehl: Aufgaben'],
    ['Zeig die Stichwörter an', 'befehl: Stichwörter'],
    ['Graph anzeigen', 'befehl: Graph'],
    ['Schließen', 'zu'],
    ['Kalender schließen', 'zu'],
    ['Schnellnotiz', 'befehl: Schnellnotiz'],
    ['Webseite sammeln', 'befehl: Webseite sammeln'],
    ['Gliederung zeigen', 'befehl: Gliederung'],
    ['Mach mal den Kalender auf', 'befehl: Kalender'],
    ['Öffne bitte mal die Aufgaben', 'befehl: Aufgaben'],
    ['Tastenkürzel anzeigen', 'befehl: Tastenkürzel'],
    ['Welche Befehle gibt es', 'hilfe'],
  ];
  for (const [s, want] of table) assert.equal(short(s), want, s);
});

test('talk that means nothing does nothing', () => {
  const table: [string, string][] = [
    ['Das Wetter ist heute schön', 'unklar'],
    ['Ich gehe gleich einkaufen', 'unklar'],
    ['Steuer jetzt mal Geld', 'unklar'],
    ['Hast du die Katze gefüttert', 'unklar'],
    ['Kommst du heute Abend vorbei', 'unklar'],
    ['Ja genau das meinte ich', 'unklar'],
    ['Im Fernsehen läuft nichts', 'unklar'],
    ['Der Kaffee ist fertig', 'unklar'],
    ['Mach mal die Tür zu', 'unklar'],
    ['Mach das Licht aus', 'unklar'],
    ['Leg das Handy auf den Tisch', 'unklar'],
    ['Was gibt es zu essen', 'unklar'],
    ['Ich habe die Post geholt', 'unklar'],
    ['Wir müssen noch Milch kaufen', 'unklar'],
    ['Lösche alles', 'unklar'],
    ['Alles löschen', 'unklar'],
    ['Lösche die Einkaufsliste', 'unklar'],
    ['Schick das an Peter', 'unklar'],
    ['Sende die Mail', 'befehl: Als E-Mail senden'],
    ['Antworte ihm', 'unklar'],
    ['Vielen Dank', 'unklar'],
    ['Hallo', 'unklar'],
    ['Test', 'unklar'],
    ['Eins zwei drei', 'unklar'],
    ['Ach so', 'unklar'],
    ['Moment mal', 'unklar'],
    ['Gib mir mal das Glas', 'unklar'],
    ['Die Notiz ist gut', 'unklar'],
    ['Wo ist mein Schlüssel', 'unklar'],
    ['Ich muss die Sicherung im Keller tauschen', 'unklar'],
    ['Die Reise war schön', 'unklar'],
    ['Das ist erledigt', 'haken: Das'],
    ['Alle fragen sich warum', 'unklar'],
  ];
  for (const [s, want] of table) assert.equal(short(s), want, s);
  assert.ok(!(understand('Lösche die Einkaufsliste', full) as { offers: string[] }).offers.includes('In den Papierkorb'), 'it would take the open note');
});

test('every function answers to its name, and all that is offered to say is understood', () => {
  for (const c of full.commands.filter((x) => x.name !== 'Neue Notiz')) for (const s of [c.name, `Öffne ${c.name}.`, `${c.name} öffnen`]) assert.equal(short(s), `befehl: ${c.name}`, s);
  for (const s of sayable()) assert.notEqual(short(s), 'unklar', s);
});
