import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sending } from '../src/sending.js';

test('the wish to send at the end of dictated words', () => {
  for (const [l, said, text] of [
    ['de', 'Guten Morgen absenden.', 'Guten Morgen'], ['de', 'frage absenden', 'frage'], ['de', 'absenden', ''], ['de', 'Das ist nicht gut. Absenden.', 'Das ist nicht gut.'],
    ['en', 'Summarise this note. Send.', 'Summarise this note.'], ['en', 'Good morning, send it.', 'Good morning'], ['en', 'Send', ''],
    ['fr', 'Résume cette note. Envoyer.', 'Résume cette note.'], ['es', 'Resume esta nota, enviar.', 'Resume esta nota'], ['es', 'Envíalo', ''],
  ] as const) assert.deepEqual(sending(said, l), { text, send: true }, said);
});
test('a sentence that only ends with the word is not sent', () => {
  for (const [l, said] of [
    ['de', 'Schreib einen Entwurf, aber noch nicht absenden.'], ['de', 'Ich muss morgen den Brief abschicken.'], ['de', 'Den Text absendend'],
    ['en', 'Draft a reply to Anna but do not send it.'], ['en', 'What should I send?'], ['fr', "Écris-le mais je ne veux pas encore l'envoyer."], ['es', 'Escríbelo, pero no lo quiero enviar.'], ['en', 'Good morning'],
  ] as const) assert.deepEqual(sending(said, l), { text: said, send: false }, said);
});
