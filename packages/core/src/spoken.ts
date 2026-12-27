import { LANG } from './lang.js';
import { listItem } from './list-item.js';
import { abroad, SAYABLE_ABROAD } from './spoken-abroad.js';

/** What a spoken sentence asks for. Nothing is guessed: what is not understood stays „unklar“, with offers. */
export type Spoken =
  | { do: 'notiz'; name: string }
  | { do: 'neu'; title: string }
  | { do: 'suche'; q: string }
  | { do: 'eintrag'; item: string; list: string }
  | { do: 'haken'; item: string }
  | { do: 'bereich'; name: string }
  | { do: 'agent'; id: string; name: string; fresh?: true }
  | { do: 'befehl'; name: string }
  | { do: 'zurueck' | 'vor' | 'zu' | 'ja' | 'nein' | 'hilfe' }
  | { do: 'unklar'; offers: string[] };

export interface SpokenWorld {
  notes: readonly string[];
  areas: readonly string[];
  agents: readonly { id: string; name: string }[];
  /** Names of the functions, and words that lead to them. */
  commands: readonly { name: string; words: string }[];
}

/** Words the recogniser writes for names it does not know, seen in tests with real sound. */
const HEARD: [RegExp, string][] = [
  [/\b(?:state|starte?)(?:klaot|klaut|claude)\b/g, 'starte claude'],
  [/\b(?:klaot|klaut|klod|kloot|clut|clude|klaude|cloud|clot)\b/g, 'claude'],
  [/\b(?:state|starter|startet?|stark)\s*(?=(?:claude|codex|gemini|copilot|klaot))/g, 'starte '],
  [/\bclaude\s+(?:kot|kod|kode|coat|cod|cold|cot|kort)\b/g, 'claude code'],
  [/\b(?:dschemini|jemini|gemeni|tschemini)\b/g, 'gemini'],
  [/\b(?:kodex|kodeks)\b/g, 'codex'],
  [/^(?:yeah|jep|jo|jawohl)$/, 'ja'],
  [/^(?:sorok|sorück|zurok|zürück|zurick)$/, 'zurück'],
];
export const bare = (s: string): string =>
  s.normalize('NFC').toLowerCase().replaceAll('ß', 'ss').replace(/[„“”"'’,;:!?…]/g, ' ').replace(/\.(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
const tight = (s: string): string => bare(s).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]/gu, '');

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length] ?? 0;
}
/** From 0 to 1, how alike two names sound when they are written down. */
export function alike(a: string, b: string): number {
  const [x, y] = [tight(a).slice(0, 80), tight(b).slice(0, 80)];
  return x === '' || y === '' ? 0 : 1 - distance(x, y) / Math.max(x.length, y.length);
}

const SURE = 0.74;
/** The one name that is meant. Two that fit about as well are no answer. */
export function meant(said: string, names: readonly string[]): { name: string | null; near: string[] } {
  const all = names.map((n) => ({ n, s: alike(said, n) })).sort((a, b) => b.s - a.s);
  const [first, second] = all;
  const near = all.filter((x) => x.s >= 0.5).slice(0, 5).map((x) => x.n);
  if (!first || first.s < SURE || (second && first.s < 1 && first.s - second.s < 0.08)) return { name: null, near };
  return { name: first.n, near };
}

export const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const ART = '(?:(?:der|die|das|den|dem|ein|eine[nmr]?|meine[nmr]?|unsere[nmr]?|diese[nmrs]?)\\s+)?';
const NOTE = '(?:(?:die|diese|meine)\\s+)?notiz';

/** Words around a wish that say nothing about it. */
const POLITE = /^(?:(?:hey|hallo|okay|ok|bitte|also)\s+|(?:kannst|könntest|würdest|magst)\s+du\s+|ich\s+(?:möchte|will|würde)\s+|(?:mir|mal|einmal|doch|gerne?|bitte)\s+(?=\S))/;
/** „den Kalender öffnen“ is „öffne den Kalender“. */
const LAST = /^(.+?)\s+(?:öffnen|aufmachen|aufrufen|anzeigen|zeigen|sehen|ansehen|anschauen|starten)$/;
const APART = /^(?:mache?|rufe?|schlage?)\s+(.+?)\s+auf$|^zeige?\s+(.+?)\s+an$/;

/** Ways to say a function that are not in its name. The first that fits counts. */
const WAYS: [RegExp, string][] = [
  [/^(?:(?:mache?|starte|erstelle?)\s+(?:(?:eine|die|neue|jetzt)\s+)*(?:daten)?(?:sicherung|backup)|(?:(?:eine|die|neue)\s+)*(?:daten)?(?:sicherung|backup)\s+(?:starten|machen|anlegen|erstellen)|sicher[en]?(?:\s+(?:jetzt|alles|(?:meine|die|alle)\s+notizen))*|(?:(?:meine|die|alle)\s+)?notizen\s+sichern)$/, 'Jetzt sichern'],
  [/^(?:öffne\s+)?(?:die\s+)?(?:einstellungen\s+(?:(?:für|zur|zu|der|von)\s+)?(?:(?:der|die)\s+)?)?(?:sicherung|backup)(?:\s+einstellen)?$/, 'Sicherung einrichten'],
  [/^(?:neue|erstelle?\s+(?:eine\s+)?(?:neue\s+)?|lege?\s+(?:eine\s+)?(?:neue\s+)?)\s*aufgabe(?:\s+an|\s+anlegen|\s+erstellen)?$|^aufgabe\s+(?:anlegen|erstellen)$/, 'Aufgaben'],
  [/^(?:neuer|erstelle?\s+einen(?:\s+neuen)?|lege?\s+einen(?:\s+neuen)?)\s+termin(?:\s+an|\s+anlegen|\s+eintragen)?$|^termin\s+(?:anlegen|erstellen|eintragen)$/, 'Kalender'],
  [/^(?:öffne\s+)?(?:die\s+)?(?:startseite|start|home|notizen|meine\s+notizen)$|^(?:zurück|geh|gehe)\s+(?:zur|auf\s+die)\s+startseite$|^(?:geh|gehe)\s+nach\s+hause$/, 'Alle Notizen'],
  [/^(?:mach\s+(?:es|das|alles)\s+)?(?:hell|heller|dunkel|dunkler)$|^(?:öffne\s+)?(?:der\s+|den\s+)?(?:hell|heller|dunkel|dunkler|dark)\s*(?:modus|mode)$/, 'Hell oder dunkel'],
  [/^(?:öffne\s+)?(?:die\s+)?(?:andere\s+)?(?:farben?|farbe\s+ändern)$/, 'Farbstil'],
  [/^(?:mache?\s+)?(?:die\s+)?schrift(?:größe)?(?:\s+(?:größer|kleiner|ändern))?$|^(?:größere|kleinere)\s+schrift$/, 'Schriftgröße der Notizen'],
  [/^(?:frage?\s+)?alle(?:\s+(?:modelle|agenten))?(?:\s+fragen)?$/, 'Alle Modelle fragen'],
  [/^(?:schreibe?|verfasse?|neue)\s+(?:eine\s+)?(?:neue\s+)?(?:e-mail|email|mail)$|^(?:eine\s+)?(?:e-mail|email|mail)\s+(?:schreiben|verfassen)$/, 'Neue E-Mail'],
  [new RegExp('^(?:lösche?|entferne?)\\s+' + NOTE + '$|^' + NOTE + '\\s+(?:löschen|entfernen|wegwerfen)$|^(?:lege?|wirf|verschiebe?)\\s+' + NOTE + '\\s+in\\s+den\\s+papierkorb$'), 'In den Papierkorb'],
  [new RegExp('^(?:benenne?|nenne?)\\s+' + NOTE + '\\s+um$|^' + NOTE + '\\s+umbenennen$'), 'Umbenennen'],
  [new RegExp('^verschiebe?\\s+' + NOTE + '(?:\\s+in\\s+einen\\s+anderen\\s+ordner)?$|^' + NOTE + '\\s+verschieben$'), 'In anderen Ordner verschieben'],
  [/^(?:startpasswort|passwort|kennwort)(?:\s+(?:ändern|setzen|einrichten))?$/, 'Passwort beim Start'],
  [new RegExp('^drucke?\\s+' + NOTE + '(?:\\s+aus)?$|^' + NOTE + '\\s+(?:aus)?drucken$'), 'Drucken oder als PDF speichern'],
  [new RegExp('^(?:nimm|nehme?)\\s+(?:eine\\s+)?sprachnotiz\\s+auf$|^(?:eine\\s+)?sprachnotiz\\s+(?:aufnehmen|machen)$|^(?:neue|mache?\\s+eine)\\s+sprachnotiz$'), 'Sprachnotiz'],
];

/** What can be said, for the person to read. Every line is tested to be understood. */
const GERMAN: readonly string[] = [
  'Öffne den Kalender', 'Aufgaben öffnen', 'Zeig mir die E-Mails', 'Öffne Notiz Reise', 'Neue Notiz Einkauf', 'Schreib Milch auf die Einkaufsliste', 'Hake Brot ab', 'Suche Tomaten',
  'Öffne Claude Code', 'Neue Sitzung mit Codex', 'Alle Modelle fragen', 'Wechsle zu Rezepte', 'Mach eine Sicherung', 'Sprachnotiz aufnehmen', 'Zurück', 'Schließen',
];
export const sayable = (): readonly string[] => (LANG === 'de' ? GERMAN : SAYABLE_ABROAD[LANG]);

const EMPTY = new Set(['der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einer', 'mein', 'meine', 'meinen', 'für', 'mit', 'in', 'im', 'zu', 'zur', 'zum', 'von', 'auf', 'und', 'oder', 'als', 'mir', 'bitte', 'mal', 'öffne', 'starte', 'zeig', 'zeige']);

export function understand(said: string, w: SpokenWorld): Spoken {
  if (LANG !== 'de') return abroad(said, w, LANG);
  let t = bare(said);
  for (const [from, to] of HEARD) t = t.replace(from, to);
  t = t.replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 8 && POLITE.test(t); i++) t = t.replace(POLITE, '');
  t = t.replace(/\s+(?:bitte|mal)$/, '').replace(/^(öffner?|zeige?|starte|suche?|finde?|mache?|schreibe?|setze?|hake?)\s+(?:(?:mir|mal|einmal|bitte|doch|jetzt)\s+)+/, '$1 ');
  /** The words as they were spoken, with their capitals, for what is written into notes. */
  const own = (part: string): string => {
    const at = bare(said).indexOf(part);
    const clean = said.normalize('NFC').replace(/[„“”"'’,;:!?…]/g, ' ').replace(/\.(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
    return at >= 0 && bare(said).length === clean.length ? clean.slice(at, at + part.length) : part;
  };
  if (!t) return { do: 'unklar', offers: [] };
  if (/^(?:ja|bestatigen|bestätigen|ausfuhren|ausführen|genau|mach das)$/.test(t)) return { do: 'ja' };
  if (/^(?:nein|abbrechen|stopp|halt|vergiss es)$/.test(t)) return { do: 'nein' };
  if (/^(?:geh |gehe )?zurück$/.test(t)) return { do: 'zurueck' };
  if (/^(?:geh |gehe )?(?:vor|vorwärts)$/.test(t)) return { do: 'vor' };
  if (/^(?:hilfe|befehle|sprachbefehle|was verstehst du|was kann (?:ich|man)(?: hier| alles| dir)* (?:sagen|machen|tun)|welche (?:sprach)?befehle (?:gibt es|kennst du|gehen)|(?:zeige?|öffne) (?:die |alle )?(?:sprach)?befehle)$/.test(t)) return { do: 'hilfe' };
  const THING = '(?:fenster|notiz|seite|ansicht|kalender|e-mails?|mails?)';
  if (new RegExp('^(?:schliesse?n?|zumachen|zu|mach zu|schliesse?\\s+' + ART + THING + '|mache?\\s+' + ART + THING + '\\s+zu|' + ART + THING + '\\s+(?:schliessen|zumachen))$').test(t)) return { do: 'zu' };

  const names = w.commands.map((c) => c.name);
  const named = (what: string): string | undefined => names.find((n) => tight(n) === tight(what));
  const isNew = /^(?:(?:neue[rs]?|erstelle?|lege?|mache?)\s+(?:eine\s+)?(?:neue\s+)?|schreibe?\s+eine\s+(?:neue\s+)?)notiz\s*(.*)$/.exec(t) ?? /^(?:(?:eine|neue)\s+)*notiz\s+((?:.*?\s+)?(?:erstellen|anlegen|schreiben))$/.exec(t);
  const exact = isNew ? undefined : named(t.replace(/^öffne\s+/, ''));
  if (exact) return { do: 'befehl', name: exact };
  for (const [way, name] of WAYS) if (way.test(t)) return names.includes(name) ? { do: 'befehl', name } : { do: 'unklar', offers: [] };
  // Nothing is emptied by voice.
  if (/papierkorb\s+(?:aus)?leeren|^(?:leere?|lösche?)\s+(?:den\s+)?papierkorb/.test(t)) return { do: 'unklar', offers: names.filter((n) => n === 'Papierkorb öffnen') };

  let m = isNew ? null : new RegExp('^(?:schreibt?e?|setze?|lege?|packe?|tue?|notiere?|ergänze?|trage?|füge?)\\s+(.+?)\\s+(?:auf|in|zu|zur|zum)\\s+' + ART + '(.+?)(?:\\s+(?:hinzu|ein|dazu|drauf))?$').exec(t);
  if (m) {
    const list = meant(m[2] ?? '', w.notes);
    return list.name ? { do: 'eintrag', item: upper(own(m[1] ?? '')), list: list.name } : { do: 'unklar', offers: list.near.map((n) => 'Schreib ' + own(m?.[1] ?? '') + ' auf ' + n) };
  }
  if (isNew) {
    const title = (isNew[1] ?? '').replace(/(?:^|\s+)(?:anlegen|erstellen)$/, '').replace(/^(?:öffnen|machen|schreiben|an)$/, '').replace(/^lege?\b/.test(t) ? /\s+an$/ : /$^/, '');
    return { do: 'neu', title: upper(own(title.replace(/^(?:mit dem (?:namen|titel)|namens|über|zum thema)\s+/, ''))) };
  }
  m = /^hake?n?\s+(.+?)\s*ab$/.exec(t) ?? /^(.+?)\s+(?:ist\s+)?(?:erledigt|gekauft|abhaken|abgehakt)$/.exec(t) ?? /^streiche?\s+(.+?)(?:\s+(?:von|aus)\s+(?:der|dem|meiner)\s+.+|\s+durch)?$/.exec(t);
  if (m) return { do: 'haken', item: own((m[1] ?? '').replace(/^(?:das|den|die)\s+/, '')) };
  m = /^(?:suche?|finde?|wo steht)\s+(?:nach\s+)?(.+)$/.exec(t) ?? /^(?:nach\s+)?(.+?)\s+(?:suchen|finden)$/.exec(t);
  if (m) return { do: 'suche', q: own(m[1] ?? '') };

  m = new RegExp('^(?:öffne\\s+)?(?:die\\s+)?einstellungen\\s+(?:für|zu|zur|zum|der|von|bei)\\s+' + ART + '(.+?)(?:\\s+öffnen)?$').exec(t);
  const part = m ? byWords(m[1] ?? '', w.commands.filter((c) => c.words.startsWith('einstellung'))) : undefined;
  if (part) return { do: 'befehl', name: part };

  // From here on it is about opening something, however it was said.
  const turned = APART.exec(t);
  if (turned) t = 'öffne ' + (turned[1] ?? turned[2] ?? '');
  else if (!/^(?:öffne|starte|zeige?)\s/.test(t)) t = t.replace(LAST, 'öffne $1');
  m = /^(?:öffne\s+)?(?:(?:neues?|starte|beginne?|eine?)\s+)*(?:sitzung|gespräch|chat)\s+(?:mit|für|bei)\s+(.+)$/.exec(t);
  const fresh = m ? agentOf(m[1] ?? '', w) : null;
  if (fresh) return { do: 'agent', ...fresh, fresh: true };
  m = new RegExp('^(?:(?:wechs(?:el|le|eln)|geh|gehe)\\s+(?:zu|zum|zur|in|nach)|sprich\\s+mit|rede\\s+mit|starte|öffne|zeige?|frage?)\\s+' + ART + '(.+)$').exec(t);
  const agent = agentOf(m?.[1] ?? t, w);
  if (agent) return { do: 'agent', ...agent };
  m = new RegExp('^(?:(?:wechs(?:el|le|eln)|geh|gehe)\\s+(?:zu|zum|zur|in|nach)\\s+' + ART + '(?:bereich\\s+)?|(?:öffne\\s+)?' + ART + 'bereich\\s+)(.+)$').exec(t);
  if (m) {
    const area = meant(m[1] ?? '', w.areas);
    if (area.name) return { do: 'bereich', name: area.name };
  }
  const open = new RegExp('^(?:öffner?|starte|zeige?|geh zu|gehe zu|geh zum|gehe zum|geh zur|gehe zur|wechsle zu|wechsle zum|wechsle zur)\\s+' + ART + '(notiz)?\\s*(.+)$').exec(t);
  const what = open?.[2] ?? t;
  if (open?.[1]) {
    const c = named('notiz' + what);
    if (c) return { do: 'befehl', name: c };
    const n = meant(what, w.notes);
    return n.name ? { do: 'notiz', name: n.name } : { do: 'unklar', offers: n.near.map((x) => 'Öffne Notiz ' + x) };
  }
  // A function by its name, by one of its words, or a note of that name. A note never hides a function.
  const command = meant(what, names).name ?? w.commands.find((c) => c.words.split(/[\s,]+/).some((x) => x.length > 3 && tight(x) === tight(what)))?.name ?? w.commands.find((c) => tight(c.name).startsWith(tight(what)) && tight(what).length > 3)?.name ?? byWords(what, w.commands);
  if (command) return { do: 'befehl', name: command };
  const note = meant(what, w.notes);
  if (note.name && (open || alike(what, note.name) >= 0.85)) return { do: 'notiz', name: note.name };
  const area = open ? meant(what, w.areas).name : null;
  if (area) return { do: 'bereich', name: area };
  // „Butter auf die Einkaufsliste“, without a verb: only when the list is beyond doubt.
  m = new RegExp('^(.+?)\\s+auf\\s+' + ART + '(.+?)(?:\\s+(?:setzen|schreiben))?$').exec(t);
  const list = m ? meant(m[2] ?? '', w.notes).name : null;
  if (m && list && alike(m[2] ?? '', list) >= 0.85) return { do: 'eintrag', item: upper(own(m[1] ?? '')), list };
  const offers = [...new Set([...meant(what, names).near, ...note.near.map((x) => 'Öffne Notiz ' + x), ...some(what, w.commands)])].slice(0, 5);
  return { do: 'unklar', offers };
}

const parts = (s: string): string[] => bare(s).split(/[\s-]+/).filter((x) => x.length > 2 && !EMPTY.has(x));
const fits = (said: string, x: string): boolean => said === x || (Math.min(said.length, x.length) > 3 && (x.startsWith(said) || said.startsWith(x))) || (said.length > 4 && alike(said, x) >= 0.8);
/** The one function whose name and words hold everything that was said, and at least one word of its name. */
function byWords(what: string, all: SpokenWorld['commands']): string | undefined {
  const said = parts(what);
  if (said.length === 0) return undefined;
  const hits = all.flatMap((c) => {
    const name = parts(c.name);
    // „Öffne Pinnwand“ makes no new one.
    if (name[0] === 'neue' && !said.some((x) => /^(?:neu|erstell|anleg)/.test(x))) return [];
    const inName = said.filter((s) => name.some((x) => fits(s, x))).length;
    return inName > 0 && said.every((s) => [...name, ...parts(c.words.replaceAll(',', ' '))].some((x) => fits(s, x))) ? [{ name: c.name, s: inName / Math.max(name.length, said.length) }] : [];
  }).sort((a, b) => b.s - a.s);
  return hits[0] && hits[0].s > (hits[1]?.s ?? 0) ? hits[0].name : undefined;
}
/** Functions that share a word with what was said, as offers. */
function some(what: string, all: SpokenWorld['commands']): string[] {
  const said = parts(what);
  // It would take the note that is open, whatever was named.
  return all.filter((c) => c.name !== 'In den Papierkorb' && said.some((s) => [...parts(c.name), ...parts(c.words.replaceAll(',', ' '))].some((x) => fits(s, x)))).slice(0, 4).map((c) => c.name);
}

const ALSO: Readonly<Record<string, readonly string[]>> = {
  claude: ['Claude', 'Claude Code', 'Claude Agent'],
  codex: ['Codex', 'OpenAI Codex', 'Open AI Codex', 'ChatGPT', 'Chat GPT'],
  antigravity: ['Gemini', 'Google Gemini', 'Antigravity', 'Google Antigravity', 'Gemini CLI'],
  copilot: ['Copilot', 'GitHub Copilot', 'Copilot CLI'],
  ollama: ['Ollama'],
};
export function agentOf(said: string, w: SpokenWorld): { id: string; name: string } | null {
  const best = w.agents.map((a) => ({ a, s: Math.max(...[a.name, ...(ALSO[a.id] ?? [])].map((n) => alike(said, n))) })).sort((x, y) => y.s - x.s);
  const first = best[0];
  return first && first.s >= SURE && first.s - (best[1]?.s ?? 0) >= 0.08 ? first.a : null;
}

// ---- entries of a list, spoken

/** Puts an entry at the end of the list of a note, written as the others are. */
export function addEntry(text: string, item: string): string {
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  let last = -1;
  lines.forEach((l, i) => {
    if (listItem(l) && !/^\s/.test(l)) last = i;
  });
  if (last < 0) return text.replace(/\s*$/, '') + (text.trim() ? nl + nl : '') + '- ' + item + nl;
  const lead = (listItem(lines[last] ?? '')?.lead ?? '- ').replace(/\[.\]/, '[ ]').replace(/^\d+/, (n) => String(Number(n) + 1));
  let end = last + 1;
  while (end < lines.length && /^\s+\S/.test(lines[end] ?? '')) end++;
  return [...lines.slice(0, end), lead + item, ...lines.slice(end)].join(nl);
}

/** Ticks the one open entry that is meant. Null when none or more than one fits. */
export function tickEntry(text: string, item: string): { text: string; name: string } | null {
  const lines = text.split('\n');
  const open = lines.flatMap((l, i) => {
    const e = listItem(l.replace(/\r$/, ''));
    return e && (e.box === null || e.box === ' ') ? [{ i, name: e.name }] : [];
  });
  const hit = meant(item, open.map((o) => o.name)).name;
  const same = open.filter((o) => o.name === hit);
  const at = same[0];
  if (hit === null || same.length !== 1 || !at) return null;
  lines[at.i] = (lines[at.i] ?? '').replace(/^(\s*(?:[-*+]|\d+[.)])\s+)(?:\[ \]\s+)?/, '$1[x] ');
  return { text: lines.join('\n'), name: hit };
}
