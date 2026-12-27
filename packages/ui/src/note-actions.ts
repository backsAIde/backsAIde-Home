import { dirOf, isJsonCanvasPath, newBoard, titleOf } from '@backsaide/core';
import { againAsk } from './agenda.js';
import { call, CallError, desk } from './bridge.js';
import type { Command } from './commands.js';
import { embeds } from './editor.js';
import { many, num } from './format.js';
import { mail } from './mail-store.js';
import { store } from './store.js';

/** Longest wait for the pictures of a note before it is printed without them. */
const PRINT_WAIT_MS = 5000;

export function toggleReading(): void {
  store.reading = !store.reading;
  store.bump();
}

/** Needs the editor: switches to writing first. */
function writing(fn: () => Promise<unknown>): void {
  if (store.reading) toggleReading();
  store.run(fn);
}

export const attachFiles = (path: string): void =>
  writing(async () => {
    const paths = await desk('pickFiles', path);
    if (paths) store.editor?.insert(await embeds(paths, path));
  });

export const useTemplate = (path: string): void =>
  writing(async () => {
    const all = await call('templates');
    if (all.length === 0) {
      const folder = store.home?.settings.notes.templates;
      return store.say(folder ? `Im Ordner „${folder}“ liegt noch keine Vorlage. Jede Notiz dort ist eine.` : 'Es ist kein Ordner für Vorlagen eingestellt.', { name: 'Einstellen', run: () => store.show({ t: 'settings', at: 'notizen' }) });
    }
    const t = await store.pick({ title: 'Vorlage einfügen', hint: 'Vorlage suchen', items: all.map((p) => ({ id: p, name: titleOf(p) })) });
    if (t) store.editor?.insert(await call('template', t, path));
  });

export async function renameAsk(path: string): Promise<void> {
  const file = path.slice(path.lastIndexOf('/') + 1);
  const ext = /\.(?:md|canvas)$/i.exec(file)?.[0] ?? '';
  const name = await store.ask({ title: 'Umbenennen', label: 'Neuer Name', value: ext ? file.slice(0, -ext.length) : file, ok: 'Umbenennen' });
  const clean = name?.trim();
  if (clean && clean + ext !== file) await store.moveTo(path, `${dirOf(path) ? `${dirOf(path)}/` : ''}${clean}${ext}`);
}

export async function newBoardNote(): Promise<void> {
  const name = await store.ask({ title: 'Neue Tafel', text: 'Eine Tafel ist eine Notiz mit Spalten und Karten. Auch Obsidian kann sie öffnen.', label: 'Name', value: 'Tafel', ok: 'Anlegen' });
  if (name === null) return;
  store.asText = false;
  await store.create(name.trim() || 'Tafel', store.folder || null, newBoard(['Offen', 'In Arbeit', 'Fertig']));
}

export async function newPinnwand(): Promise<void> {
  const name = await store.ask({ title: 'Neue Pinnwand', text: 'Eine freie Fläche für Karten, Notizen, Bilder und Zeichnungen. Auch Obsidian kann sie öffnen.', label: 'Name', value: 'Pinnwand', ok: 'Anlegen' });
  if (name === null) return;
  const n = await call('newBoard', store.folder || null, name.trim() || 'Pinnwand');
  await store.open(n.path);
}

/** A new drawing at the cursor of the note. */
export const drawInto = (note: string): void =>
  writing(async () => store.show({ t: 'draw', wish: { note, path: null, done: (path) => store.run(async () => store.editor?.insert(await embeds([path], note))) } }));

export const pin = (path: string): void => store.run(() => call('pin', path, !store.isPinned(path)));

const SHOWN = 6;

/** Gives a tag another name in every note, after showing which ones that are. */
export async function renameTagAsk(tag?: string): Promise<string | null> {
  const from = tag ?? (await pickTag('Schlagwort umbenennen'));
  if (from === null) return null;
  const paths = await call('tagged', from);
  if (paths.length === 0) throw new CallError('not_found', `Das Schlagwort #${from} steht in keiner Notiz.`);
  const names = paths.slice(0, SHOWN).map((p) => `„${titleOf(p)}“`).join(', ');
  const rest = paths.length - SHOWN;
  const to = await store.ask({
    title: `#${from} umbenennen`,
    text: `Geändert ${paths.length === 1 ? 'wird' : 'werden'} ${names}${rest > 0 ? ` und ${many(rest, 'weitere Notiz', 'weitere Notizen')}` : ''}. Schlagwörter darunter, wie #${from}/mehr, gehen mit. Gibt es den neuen Namen schon, werden beide zusammengelegt. Der jetzige Stand bleibt im Verlauf jeder Notiz.`,
    label: 'Neuer Name',
    value: from,
    ok: 'In allen umbenennen',
  });
  const clean = to?.trim().replace(/^#/, '');
  if (!clean || clean === from) return null;
  if ((await store.save()).length > 0) throw new CallError('busy', 'Eine offene Notiz ist noch nicht gespeichert.');
  const r = await call('renameTag', from, clean);
  store.say(r.failed.length > 0 ? `In ${many(r.changed, 'Notiz', 'Notizen')} umbenannt, ${many(r.failed.length, 'Notiz ließ', 'Notizen ließen')} sich nicht ändern.` : `In ${many(r.changed, 'Notiz', 'Notizen')} umbenannt.`);
  return clean;
}

export async function pickTag(title: string): Promise<string | null> {
  const tags = await call('tags');
  return store.pick({ title, hint: 'Schlagwort suchen', items: tags.map((x) => ({ id: x.tag, name: `#${x.tag}  (${num(x.count)})` })) });
}

export async function backupNow(): Promise<void> {
  if (!store.home?.settings.backup.place) return store.show({ t: 'settings', at: 'sicherung' });
  await firstBackup();
}

/** Right after a place was set up: the window may not have heard of it yet. */
export async function firstBackup(): Promise<void> {
  store.say('Sicherung läuft …');
  const r = await call('backupRun');
  store.say(r.skipped.length > 0 ? `Gesichert, aber ${many(r.skipped.length, 'Datei war', 'Dateien waren')} nicht lesbar.` : `Gesichert: ${many(r.files, 'Datei', 'Dateien')}, davon ${num(r.copied)} neu.`);
}

function print(): void {
  const was = store.reading;
  store.reading = true;
  store.overlay = null;
  store.bump();
  const late = Date.now() + PRINT_WAIT_MS;
  const look = (): void => {
    const page = document.querySelector('.read');
    const ready = page && !page.querySelector('[data-wait]') && [...page.querySelectorAll('img')].every((i) => i.complete);
    if (!ready && Date.now() < late) return void setTimeout(look, 50);
    window.print();
    store.reading = was;
    store.bump();
  };
  setTimeout(look, 100);
}

/** The note becomes the text of a new mail; nothing goes out before the person sends it. */
async function sendNote(path: string): Promise<void> {
  const text = store.note?.path === path ? store.note.text : (await call('read', path)).text;
  await mail.write({ subject: titleOf(path), text: text.replace(/^---\n[\s\S]*?\n---\n+/, '').trimEnd() });
}

/** What works on a board too: it has no text to write, read or print. */
const ON_BOARD = new Set(['Oben anheften', 'Nicht mehr anheften', 'Verlauf der Notiz', 'Umbenennen', 'In anderen Ordner verschieben', 'Im Ordner zeigen', 'In den Papierkorb']);

export function actionsOnNote(path: string): Command[] {
  const all = onText(path);
  return isJsonCanvasPath(path) ? all.filter((a) => ON_BOARD.has(a.name)) : all;
}

function onText(path: string): Command[] {
  return [
    { name: store.reading ? 'Schreiben' : 'Lesen', words: 'ansicht vorschau bearbeiten', icon: store.reading ? 'pen' : 'eye', keys: 'Strg E', run: toggleReading },
    { name: 'In der Notiz suchen', words: 'finden ersetzen', icon: 'search', keys: 'Strg F', run: () => writing(async () => store.editor?.find()) },
    { name: 'Gliederung', words: 'überschriften inhalt springen', icon: 'outline', keys: 'Strg Umschalt O', run: () => store.show({ t: 'outline' }) },
    { name: store.isPinned(path) ? 'Nicht mehr anheften' : 'Oben anheften', words: 'favorit merken pin', icon: 'pin', run: () => pin(path) },
    { name: 'Wiedervorlage', words: 'erinnern später wiedersehen vorlegen', icon: 'again', run: () => store.run(() => againAsk(path)) },
    { name: 'Datei oder Bild anhängen', words: 'einfügen foto pdf', icon: 'clip', run: () => attachFiles(path) },
    { name: 'Zeichnung einfügen', words: 'malen skizze stift zeichnen', icon: 'image', run: () => drawInto(path) },
    { name: 'Vorlage einfügen', words: 'muster', icon: 'copy', run: () => useTemplate(path) },
    { name: 'Verlauf der Notiz', words: 'versionen früher stand zurück', icon: 'hist', run: () => store.show({ t: 'history' }) },
    { name: 'Umbenennen', words: 'titel name', icon: 'pen', keys: 'F2', run: () => store.run(() => renameAsk(path)) },
    { name: 'In anderen Ordner verschieben', words: 'umziehen', icon: 'folder', run: () => store.run(() => store.moveAsk(path)) },
    { name: 'Drucken oder als PDF speichern', words: 'papier export', icon: 'print', keys: 'Strg P', run: print },
    { name: 'Als E-Mail senden', words: 'mail schicken teilen verschicken', icon: 'mail', run: () => store.run(() => sendNote(path)) },
    { name: 'Im Ordner zeigen', words: 'explorer datei', icon: 'open', run: () => store.run(() => desk('reveal', path)) },
    { name: 'In den Papierkorb', words: 'löschen entfernen', icon: 'bin', run: () => store.run(() => store.trash(path)) },
  ];
}
