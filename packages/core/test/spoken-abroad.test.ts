import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDate, parseDate } from '../src/datefmt.js';
import { abroad, SAYABLE_ABROAD } from '../src/spoken-abroad.js';
import type { SpokenWorld } from '../src/spoken.js';

const agents = [{ id: 'claude', name: 'Claude Code' }, { id: 'codex', name: 'OpenAI Codex' }];
const NAMES = {
  en: { backup: 'Back up now', days: 'Calendar', tasks: 'Tasks', all: 'All notes', ask: 'Ask all models', voice: 'Voice note', bin: 'Move to bin', mail: 'New e-mail', light: 'Light or dark' },
  fr: { backup: 'Sauvegarder maintenant', days: 'Calendrier', tasks: 'Tâches', all: 'Toutes les notes', ask: 'Interroger tous les modèles', voice: 'Note vocale', bin: 'Mettre à la corbeille', mail: 'Nouvel e-mail', light: 'Clair ou sombre' },
  es: { backup: 'Hacer copia ahora', days: 'Calendario', tasks: 'Tareas', all: 'Todas las notas', ask: 'Preguntar a todos los modelos', voice: 'Nota de voz', bin: 'Mover a la papelera', mail: 'Nuevo correo', light: 'Claro u oscuro' },
};
const WORLD = {
  en: { notes: ['Travel', 'Shopping list'], areas: ['Private', 'Recipes'] },
  fr: { notes: ['Voyage', 'Liste de courses'], areas: ['Privé', 'Recettes'] },
  es: { notes: ['Viaje', 'Lista de la compra'], areas: ['Privado', 'Recetas'] },
};
const ask = (l: 'en' | 'fr' | 'es') => {
  const w: SpokenWorld = { ...WORLD[l], agents, commands: Object.values(NAMES[l]).map((name) => ({ name, words: '' })) };
  return (s: string) => abroad(s, w, l, NAMES[l]);
};

test('what the program shows as examples is understood, each for what it means', () => {
  const meant = ['befehl', 'befehl', 'notiz', 'neu', 'eintrag', 'haken', 'suche', 'agent', 'agent', 'befehl', 'bereich', 'befehl', 'befehl', 'zurueck', 'zu'];
  for (const l of ['en', 'fr', 'es'] as const) assert.deepEqual(SAYABLE_ABROAD[l].map((s) => ask(l)(s).do), meant, l);
});
test('names and entries keep their capitals and signs', () => {
  assert.deepEqual(ask('en')('Please put Oat Milk on my shopping list.'), { do: 'eintrag', item: 'Oat Milk', list: 'Shopping list' });
  assert.deepEqual(ask('en')('New note called Meeting with Anna'), { do: 'neu', title: 'Meeting with Anna' });
  assert.deepEqual(ask('fr')('Nouvelle note Réunion avec Zoé'), { do: 'neu', title: 'Réunion avec Zoé' });
  assert.deepEqual(ask('fr')('Ajoute du pain à la liste de courses'), { do: 'eintrag', item: 'Pain', list: 'Liste de courses' });
  assert.deepEqual(ask('es')('Añade aceite a la lista de la compra, por favor'), { do: 'eintrag', item: 'Aceite', list: 'Lista de la compra' });
  assert.deepEqual(ask('es')('¿Qué puedo decir?'), { do: 'hilfe' });
});
test('functions said in other words, and one agent told from another', () => {
  for (const [l, s, name] of [['en', 'Could you make a backup', 'Back up now'], ['en', 'dark mode', 'Light or dark'], ['en', 'Delete this note', 'Move to bin'], ['en', 'Write an email', 'New e-mail'], ['fr', 'Va à l’accueil', 'Toutes les notes'], ['fr', 'Supprime la note', 'Mettre à la corbeille'], ['es', 'Escribe un correo', 'Nuevo correo'], ['es', 'Nueva tarea', 'Tareas']] as const) assert.deepEqual(ask(l)(s), { do: 'befehl', name }, s);
  for (const [l, s] of [['en', 'Write an email to Travel'], ['fr', 'Écris un e-mail à Voyage'], ['es', 'Escribe un correo a Viaje']] as const) assert.equal(ask(l)(s).do, 'unklar', s);
  assert.deepEqual(ask('en')('Open Codex'), { do: 'agent', id: 'codex', name: 'OpenAI Codex' });
});
test('nothing is guessed, and the bin is not emptied by voice', () => {
  for (const [l, s] of [['en', 'Empty the trash'], ['fr', 'Vide la corbeille'], ['es', 'Vacía la papelera'], ['en', 'The weather is nice'], ['fr', 'Il fait beau'], ['es', 'Hace buen tiempo'], ['en', '']] as const) assert.equal(ask(l)(s).do, 'unklar', s);
});
test('dates in French and Spanish, there and back', () => {
  const d = new Date(2026, 11, 1);
  assert.equal(formatDate(d, 'dddd Do MMMM YYYY', 'fr'), 'mardi 1er décembre 2026');
  assert.equal(formatDate(d, 'LL', 'es'), '1 de diciembre de 2026');
  assert.equal(parseDate('1 août 2026', 'D MMMM YYYY', 'fr')?.getMonth(), 7);
  assert.equal(parseDate('3 de marzo de 2026', 'D [de] MMMM [de] YYYY', 'es')?.getDate(), 3);
});
