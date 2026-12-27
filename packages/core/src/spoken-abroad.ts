import type { Lang } from './lang.js';
import { agentOf, alike, bare, meant, upper, type Spoken, type SpokenWorld } from './spoken.js';

/** The names of functions a sentence can lead to. They are exchanged with all other texts when the program is built. */
const F = {
  backup: 'Jetzt sichern', backupSet: 'Sicherung einrichten', tasks: 'Aufgaben', days: 'Kalender', all: 'Alle Notizen', light: 'Hell oder dunkel', tone: 'Farbstil', ask: 'Alle Modelle fragen', mail: 'Neue E-Mail', bin: 'In den Papierkorb',
  rename: 'Umbenennen', move: 'In anderen Ordner verschieben', print: 'Drucken oder als PDF speichern', voice: 'Sprachnotiz', settings: 'Einstellungen',
} as const;

interface Speech {
  polite: RegExp;
  yes: RegExp;
  no: RegExp;
  back: RegExp;
  forth: RegExp;
  close: RegExp;
  help: RegExp;
  /** A new note; the name is the first group that holds something. */
  fresh: RegExp;
  /** An entry and the list it goes to. */
  entry: RegExp;
  tick: RegExp[];
  search: RegExp;
  session: RegExp;
  area: RegExp;
  /** Opening; group 1 when it is said to be a note. */
  open: RegExp;
  /** Nothing is emptied by voice. */
  empty: RegExp;
  /** A mail to somebody: not an entry for a note that has the same name. */
  letter: RegExp;
  ways: [RegExp, keyof typeof F][];
  /** Offers for what was understood in part. */
  write: (item: string, list: string) => string;
  show: (note: string) => string;
}

const SPEECH: Record<Exclude<Lang, 'de'>, Speech> = {
  en: {
    polite: /^(?:(?:hey|hello|okay|ok|please|now|just)\s+|(?:can|could|would|will)\s+you\s+|i\s+(?:want|would like|need)\s+(?:to\s+)?|i d like\s+(?:to\s+)?|let s\s+)|\s+(?:please|now|for me)$/,
    yes: /^(?:yes|yeah|yep|confirm|do it|exactly|go ahead)$/,
    no: /^(?:no|nope|cancel|stop|never ?mind|forget it)$/,
    back: /^(?:go\s+)?back$/,
    forth: /^(?:go\s+)?forwards?$/,
    close: /^close(?:\s+(?:it|this|that|(?:the\s+|this\s+)?(?:window|note|page|view|calendar|e-?mails?)))?$/,
    help: /^(?:help|commands|voice commands|what can i say(?: here)?|what do you understand|(?:show|open)\s+(?:me\s+)?(?:the\s+|all\s+)?(?:voice\s+)?commands)$/,
    fresh: /^(?:(?:create|make|start|write|open|add)\s+)?(?:(?:a|an|the)\s+)?new\s+note(?:\s+(?:called|named|titled|about|on))?(?:\s+(.+))?$|^(?:create|make|write|add)\s+(?:a\s+)?note(?:\s+(?:called|named|titled|about|on))?(?:\s+(.+))?$/,
    entry: /^(?:put|add|write|note|set)\s+(.+?)\s+(?:on|onto|to|in|into)\s+(?:(?:the|my|a|our)\s+)?(.+)$/,
    tick: [/^(?:tick|check|cross|mark)\s+(?:off\s+)?(?:the\s+)?(.+?)(?:\s+(?:off|as done|done))?$/, /^(?:the\s+)?(.+?)\s+(?:is|are)\s+(?:done|bought)$/],
    search: /^(?:search|look)\s+(?:for\s+)?(.+)$|^(?:find|where is)\s+(.+)$/,
    session: /^(?:(?:start|open|begin)\s+)?(?:a\s+)?(?:new\s+)?(?:session|chat|conversation)\s+with\s+(.+)$/,
    area: /^(?:switch|change|go)\s+(?:over\s+)?to\s+(?:(?:the|my)\s+)?(?:(?:area|space)\s+)?(.+?)(?:\s+(?:area|space))?$/,
    open: /^(?:open|show|start|launch|go to|ask|talk to)\s+(?:me\s+)?(?:(?:the|my|a)\s+)?(note\s+)?(.+)$/,
    letter: /^(?:write|compose|send|add|put|new|create)\s+(?:(?:an?|the|this|my)\s+)?(?:new\s+)?(?:e-?mails?|mails?)\b/,
    empty: /\bempty\b.*\b(?:bin|trash)\b/,
    ways: [
      [/^(?:back ?up(?:\s+(?:now|everything|(?:my|the|all)\s+notes))*|(?:make|start|create|run)\s+(?:a\s+)?(?:new\s+)?back ?up|save\s+(?:my|the|all)\s+notes)$/, 'backup'],
      [/^(?:set up|open|change)\s+(?:the\s+)?back ?up(?:\s+settings)?$/, 'backupSet'],
      [/^(?:(?:create|add|make)\s+)?(?:a\s+)?new\s+task$/, 'tasks'],
      [/^(?:(?:create|add|make)\s+)?(?:a\s+)?new\s+(?:appointment|event)$/, 'days'],
      [/^(?:(?:go|open)\s+)?(?:to\s+)?(?:the\s+)?(?:home|home page|start page|notes|my notes)$/, 'all'],
      [/^(?:(?:make it|switch to|turn on|open)\s+)?(?:light|dark)(?:er)?(?:\s+mode)?$/, 'light'],
      [/^(?:(?:change|open)\s+)?(?:the\s+)?colou?rs?$/, 'tone'],
      [/^ask\s+(?:all|every)(?:\s+(?:the\s+)?(?:models?|agents?))?$/, 'ask'],
      [/^(?:write|compose|new|create)\s+(?:an?\s+)?(?:new\s+)?e-?mail$/, 'mail'],
      [/^(?:delete|remove)\s+(?:the\s+|this\s+)?note$|^(?:move|put)\s+(?:the\s+|this\s+)?note\s+(?:in|into|to)\s+the\s+(?:bin|trash)$/, 'bin'],
      [/^rename(?:\s+(?:the\s+|this\s+)?note)?$/, 'rename'],
      [/^move\s+(?:the\s+|this\s+)?note(?:\s+to\s+another\s+folder)?$/, 'move'],
      [/^print(?:\s+(?:the\s+|this\s+)?note)?$/, 'print'],
      [/^(?:record|take|make|new)\s+(?:a\s+)?(?:new\s+)?voice\s+note$/, 'voice'],
    ],
    write: (i, l) => `Put ${i} on ${l}`,
    show: (n) => `Open note ${n}`,
  },
  fr: {
    polite: /^(?:(?:salut|bonjour|ok|okay|alors|maintenant)\s+|(?:peux tu|pourrais tu|tu peux|est-ce que tu peux|veux tu)\s+|je\s+(?:veux|voudrais|souhaite)\s+)|\s+(?:s il te plaît|s il vous plaît|maintenant|stp)$/,
    yes: /^(?:oui|ouais|confirme|confirmer|vas y|exactement|fais le|d accord)$/,
    no: /^(?:non|annule|annuler|stop|arrête|laisse tomber|oublie)$/,
    back: /^(?:retour|reviens|revenir|(?:va\s+)?en arrière|précédent)$/,
    forth: /^(?:(?:va\s+)?en avant|avance|suivant)$/,
    close: /^ferme[rz]?(?:\s+(?:ça|(?:la|le|les|cette|l)\s*(?:fenêtre|note|page|vue|calendrier|e-?mails?)))?$/,
    help: /^(?:aide|commandes|commandes vocales|qu est-ce que je peux dire(?: ici)?|que puis-je dire(?: ici)?|(?:montre|affiche|ouvre)(?:-moi)?\s+(?:les\s+)?commandes(?:\s+vocales)?)$/,
    fresh: /^(?:(?:crée|créer|fais|ajoute|ouvre|écris)\s+)?(?:une\s+)?nouvelle\s+note(?:\s+(?:appelée|nommée|intitulée|sur))?(?:\s+(.+))?$|^(?:crée|créer|fais|ajoute|écris)\s+une\s+note(?:\s+(?:appelée|nommée|intitulée|sur))?(?:\s+(.+))?$/,
    entry: /^(?:mets|mettre|ajoute|ajouter|écris|écrire|note|noter)\s+(?:(?:du|de la|de l|des|le|la|les|l|un|une)\s+)?(.+?)\s+(?:sur|dans|à|au)\s+(?:(?:la|le|les|l|ma|mon|mes|notre)\s+)?(.+)$/,
    tick: [/^(?:coche|cocher|raye|barre)\s+(?:(?:le|la|les|l|du|de la)\s+)?(.+)$/, /^(?:(?:le|la|les|l)\s+)?(.+?)\s+(?:est|sont)\s+(?:fait|faite|faits|faites|acheté|achetée|achetés|achetées)$/],
    search: /^(?:cherche|chercher|recherche|rechercher|trouve|trouver)\s+(.+)$|^où\s+(?:est|sont|se trouve)\s+(.+)$/,
    session: /^(?:(?:ouvre|démarre|commence|lance)\s+)?(?:une\s+)?(?:nouvelle\s+)?(?:session|conversation|discussion)\s+avec\s+(.+)$/,
    area: /^(?:passe|va|aller|change)\s+(?:à|au|aux|vers|dans|pour)\s+(?:(?:la|le|les|l|mon|ma|mes)\s+)?(?:espace\s+)?(.+)$/,
    open: /^(?:ouvre|ouvrir|montre|montrer|affiche|afficher|démarre|lance|demande à|parle à)(?:-moi)?\s+(?:(?:la|le|les|l|ma|mon|mes|une|un)\s+)?(note\s+)?(.+)$/,
    letter: /^(?:écri[st]|écrire|rédige[rz]?|envoie|envoyer|ajoute[rz]?|mets|crée[rz]?|nouve(?:l|au))\s+(?:(?:une?|le|la|l|cet|ce)\s+)?(?:nouve(?:l|au)\s+)?(?:e-?mails?|mails?|courriels?)(?!\p{L})/u,
    empty: /\bvide[rz]?\b.*\bcorbeille\b/,
    ways: [
      [/^(?:sauvegarde[rz]?(?:\s+(?:tout|(?:mes|les|toutes les)\s+notes))*|(?:fais|lance|crée|démarre)\s+une\s+(?:nouvelle\s+)?sauvegarde|enregistre\s+(?:mes|toutes les)\s+notes)$/, 'backup'],
      [/^(?:configure[rz]?|ouvre|règle)\s+(?:la\s+|les\s+réglages\s+de\s+(?:la\s+)?)?sauvegarde$/, 'backupSet'],
      [/^(?:(?:crée|ajoute|fais)\s+)?(?:une\s+)?nouvelle\s+tâche$/, 'tasks'],
      [/^(?:(?:crée|ajoute|fais)\s+)?(?:un\s+)?(?:nouveau\s+rendez-vous|nouvel\s+événement)$/, 'days'],
      [/^(?:(?:va|ouvre|retourne)\s+)?(?:à\s+)?(?:l\s+|la\s+|mes\s+)?(?:accueil|page d accueil|notes)$/, 'all'],
      [/^(?:(?:mets|passe|active)\s+)?(?:en\s+)?(?:le\s+)?(?:mode\s+)?(?:clair|sombre)$/, 'light'],
      [/^(?:(?:change|ouvre)\s+)?(?:la\s+|les\s+)?couleurs?$/, 'tone'],
      [/^demande[rz]?\s+à\s+tous(?:\s+les\s+(?:modèles|agents))?$/, 'ask'],
      [/^(?:écris|écrire|rédige|crée|nouveau|nouvel)\s+(?:un\s+)?(?:nouvel\s+|nouveau\s+)?(?:e-?mail|mail|courriel)$/, 'mail'],
      [/^supprime[rz]?\s+(?:la\s+|cette\s+)?note$|^mets\s+(?:la\s+|cette\s+)?note\s+(?:à|dans)\s+la\s+corbeille$/, 'bin'],
      [/^renomme[rz]?(?:\s+(?:la\s+|cette\s+)?note)?$/, 'rename'],
      [/^déplace[rz]?\s+(?:la\s+|cette\s+)?note(?:\s+dans\s+un\s+autre\s+dossier)?$/, 'move'],
      [/^imprime[rz]?(?:\s+(?:la\s+|cette\s+)?note)?$/, 'print'],
      [/^(?:enregistre|fais|prends|nouvelle)\s+(?:une\s+)?(?:nouvelle\s+)?note\s+vocale$/, 'voice'],
    ],
    write: (i, l) => `Mets ${i} sur ${l}`,
    show: (n) => `Ouvre la note ${n}`,
  },
  es: {
    polite: /^(?:(?:hola|oye|vale|ok|okay|ahora)\s+|(?:puedes|podrías|me puedes)\s+|(?:quiero|quisiera|necesito)\s+)|\s+(?:por favor|ahora)$/,
    yes: /^(?:sí|si|confirmar?|confirma|exacto|hazlo|adelante|de acuerdo)$/,
    no: /^(?:no|cancela|cancelar|para|detente|olvídalo|déjalo)$/,
    back: /^(?:atrás|volver|vuelve|(?:ir|ve|volver|vuelve)\s+(?:hacia\s+)?atrás)$/,
    forth: /^(?:(?:ir|ve)\s+(?:hacia\s+)?)?adelante\s*$|^siguiente$/,
    close: /^(?:cierra|cerrar)(?:\s+(?:eso|esto|(?:la|el|los|esta)\s+(?:ventana|nota|página|vista|calendario|correos?|e-?mails?)))?$/,
    help: /^(?:ayuda|comandos|comandos de voz|qué puedo decir(?: aquí)?|qué entiendes|(?:muestra|muéstrame|abre)\s+(?:los\s+)?comandos(?:\s+de\s+voz)?)$/,
    fresh: /^(?:(?:crea|crear|haz|añade|abre|escribe)\s+)?(?:una\s+)?nueva\s+nota(?:\s+(?:llamada|titulada|sobre))?(?:\s+(.+))?$|^(?:crea|crear|haz|añade|escribe)\s+una\s+nota(?:\s+(?:llamada|titulada|sobre))?(?:\s+(.+))?$/,
    entry: /^(?:pon|poner|añade|añadir|agrega|agregar|escribe|escribir|apunta|apuntar|anota)\s+(?:(?:el|la|los|las|un|una)\s+)?(.+?)\s+(?:en|a|al)\s+(?:(?:la|el|los|las|mi|mis|nuestra)\s+)?(.+)$/,
    tick: [/^(?:marca|marcar|tacha|tachar)\s+(?:(?:el|la|los|las)\s+)?(.+?)(?:\s+como\s+(?:hecho|hecha|comprado|comprada))?$/, /^(?:(?:el|la|los|las)\s+)?(.+?)\s+(?:está|están)\s+(?:hech[oa]s?|comprad[oa]s?|list[oa]s?)$/],
    search: /^(?:busca|buscar|encuentra|encontrar)\s+(.+)$|^dónde\s+está(?:n)?\s+(.+)$/,
    session: /^(?:(?:abre|inicia|empieza|comienza)\s+)?(?:una\s+)?(?:nueva\s+)?(?:sesión|conversación|charla)\s+con\s+(.+)$/,
    area: /^(?:cambia|cambiar|ve|ir|pasa)\s+(?:a|al)\s+(?:(?:la|el|los|las|mi|mis)\s+)?(?:área\s+|espacio\s+)?(.+)$/,
    open: /^(?:abre|abrir|muestra|muéstrame|mostrar|enséñame|inicia|lanza|pregunta a|habla con)\s+(?:(?:la|el|los|las|mi|mis|una|un)\s+)?(nota\s+)?(.+)$/,
    letter: /^(?:escrib[ei]r?|redacta[r]?|env[ií]ar?|añad[ei]r?|pon|crear?|nuevo)\s+(?:(?:un|el|este|mi)\s+)?(?:nuevo\s+)?(?:e-?mails?|mails?|correos?)(?!\p{L})/u,
    empty: /\bvac[ií]ar?\b.*\bpapelera\b/,
    ways: [
      [/^(?:(?:haz|crea|inicia|hacer)\s+una\s+(?:nueva\s+)?copia(?:\s+de\s+seguridad)?|(?:guarda|respalda)\s+(?:todo|(?:mis|las|todas las)\s+notas)|copia\s+de\s+seguridad\s+ahora)$/, 'backup'],
      [/^(?:configura|configurar|abre)\s+(?:la\s+)?copia\s+de\s+seguridad$/, 'backupSet'],
      [/^(?:(?:crea|añade|haz)\s+)?(?:una\s+)?nueva\s+tarea$/, 'tasks'],
      [/^(?:(?:crea|añade|haz)\s+)?(?:una\s+|un\s+)?(?:nueva\s+cita|nuevo\s+evento)$/, 'days'],
      [/^(?:(?:ve|ir|abre|volver)\s+)?(?:a\s+|al\s+)?(?:la\s+|mis\s+)?(?:inicio|página\s+de\s+inicio|notas)$/, 'all'],
      [/^(?:(?:pon|activa|cambia\s+a)\s+)?(?:el\s+)?(?:modo\s+)?(?:claro|oscuro)$/, 'light'],
      [/^(?:(?:cambia|abre)\s+)?(?:el\s+|los\s+)?color(?:es)?$/, 'tone'],
      [/^pregunta[r]?\s+a\s+todos(?:\s+los\s+(?:modelos|agentes))?$/, 'ask'],
      [/^(?:escribe|escribir|redacta|crea|nuevo)\s+(?:un\s+)?(?:nuevo\s+)?(?:correo|e-?mail)$/, 'mail'],
      [/^(?:borra|borrar|elimina|eliminar)\s+(?:la\s+|esta\s+)?nota$|^(?:mueve|pon)\s+(?:la\s+|esta\s+)?nota\s+(?:a|en)\s+la\s+papelera$/, 'bin'],
      [/^(?:renombra|renombrar)(?:\s+(?:la\s+|esta\s+)?nota)?$/, 'rename'],
      [/^(?:mueve|mover)\s+(?:la\s+|esta\s+)?nota(?:\s+a\s+otra\s+carpeta)?$/, 'move'],
      [/^(?:imprime|imprimir)(?:\s+(?:la\s+|esta\s+)?nota)?$/, 'print'],
      [/^(?:graba|grabar|haz|nueva)\s+(?:una\s+)?(?:nueva\s+)?nota\s+de\s+voz$/, 'voice'],
    ],
    write: (i, l) => `Pon ${i} en ${l}`,
    show: (n) => `Abre la nota ${n}`,
  },
};

/** What can be said, for the person to read. Every line is tested to be understood. */
export const SAYABLE_ABROAD: Record<Exclude<Lang, 'de'>, readonly string[]> = {
  en: ['Open the calendar', 'Show my tasks', 'Open note Travel', 'New note Shopping', 'Put milk on the shopping list', 'Tick off bread', 'Search for tomatoes', 'Open Claude Code', 'New session with Codex', 'Ask all models', 'Switch to Recipes', 'Back up my notes', 'Record a voice note', 'Go back', 'Close'],
  fr: ['Ouvre le calendrier', 'Montre les tâches', 'Ouvre la note Voyage', 'Nouvelle note Courses', 'Mets du lait sur la liste de courses', 'Coche le pain', 'Cherche tomates', 'Ouvre Claude Code', 'Nouvelle session avec Codex', 'Demande à tous les modèles', 'Passe à Recettes', 'Fais une sauvegarde', 'Enregistre une note vocale', 'Retour', 'Ferme'],
  es: ['Abre el calendario', 'Muestra las tareas', 'Abre la nota Viaje', 'Nueva nota Compras', 'Pon leche en la lista de la compra', 'Marca el pan', 'Busca tomates', 'Abre Claude Code', 'Nueva sesión con Codex', 'Pregunta a todos los modelos', 'Cambia a Recetas', 'Haz una copia de seguridad', 'Graba una nota de voz', 'Atrás', 'Cierra'],
};

/** The same as `understand`, for the other languages: fewer ways to say a thing, and nothing is guessed here either. */
export function abroad(said: string, w: SpokenWorld, lang: Exclude<Lang, 'de'>, names: Record<string, string> = F): Spoken {
  const s = SPEECH[lang];
  // „¿Qué puedo decir?“ and „l’accueil“ lose their signs like all others.
  const plain = (x: string): string => bare(x.replace(/[¿¡«»]/g, ' '));
  let t = plain(said);
  for (let i = 0; i < 8 && s.polite.test(t); i++) t = t.replace(s.polite, '').trim();
  /** The words as they were spoken, with their capitals. */
  const own = (part: string): string => {
    const clean = said.normalize('NFC').replace(/[„“”"'’,;:!?…¿¡«»]/g, ' ').replace(/\.(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
    const at = clean.toLowerCase().indexOf(part);
    return at >= 0 ? clean.slice(at, at + part.length) : part;
  };
  const some = (m: RegExpExecArray | null): string => (m?.slice(1).find((x) => x !== undefined) ?? '').trim();
  const commands = w.commands.map((c) => c.name);
  const command = (name: string): Spoken => (commands.includes(name) ? { do: 'befehl', name } : { do: 'unklar', offers: [] });
  if (!t) return { do: 'unklar', offers: [] };
  if (s.yes.test(t)) return { do: 'ja' };
  if (s.no.test(t)) return { do: 'nein' };
  if (s.back.test(t)) return { do: 'zurueck' };
  if (s.forth.test(t)) return { do: 'vor' };
  if (s.help.test(t)) return { do: 'hilfe' };
  if (s.close.test(t)) return { do: 'zu' };
  if (s.empty.test(t)) return { do: 'unklar', offers: [] };
  for (const [way, f] of s.ways) if (way.test(t)) return command(names[f] ?? '');
  let m = s.fresh.exec(t);
  if (m) return { do: 'neu', title: upper(own(some(m))) };
  const session = agentOf(some(s.session.exec(t)), w);
  if (session) return { do: 'agent', ...session, fresh: true };
  if (s.letter.test(t)) return { do: 'unklar', offers: commands.includes(names.mail ?? '') ? [names.mail ?? ''] : [] };
  m = s.entry.exec(t);
  if (m) {
    const list = meant(m[2] ?? '', w.notes);
    if (list.name) return { do: 'eintrag', item: upper(own(m[1] ?? '')), list: list.name };
    return { do: 'unklar', offers: list.near.map((n) => s.write(own(m?.[1] ?? ''), n)) };
  }
  for (const way of s.tick) {
    m = way.exec(t);
    if (m) return { do: 'haken', item: own(some(m)) };
  }
  m = s.search.exec(t);
  if (m) return { do: 'suche', q: own(some(m)) };
  const open = s.open.exec(t);
  const area = s.area.exec(t);
  const what = (open?.[2] ?? some(area)) || t;
  if (!open?.[1]) {
    const agent = agentOf(what, w);
    if (agent) return { do: 'agent', ...agent };
  }
  if (area) {
    const to = meant(what, w.areas);
    if (to.name) return { do: 'bereich', name: to.name };
  }
  if (!open?.[1]) {
    const c = meant(what, commands).name ?? w.commands.find((x) => x.words.split(/[\s,]+/).some((y) => y.length > 3 && alike(y, what) === 1))?.name;
    if (c) return { do: 'befehl', name: c };
  }
  const note = meant(what, w.notes);
  if (note.name && (open || alike(what, note.name) >= 0.85)) return { do: 'notiz', name: note.name };
  const place = open ? meant(what, w.areas).name : null;
  if (place) return { do: 'bereich', name: place };
  return { do: 'unklar', offers: [...new Set([...(open?.[1] ? [] : meant(what, commands).near), ...note.near.map(s.show)])].slice(0, 5) };
}
