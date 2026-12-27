import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Forms, keywords, linesWith, sameWord } from '../src/keywords.js';

test('singular and plural are one word', () => {
  for (const [a, b] of ['Tomate Tomaten', 'Apfel Äpfel', 'Nuss Nüsse', 'Nuß Nüsse', 'Gurke Gurken', 'Brot Brote', 'Zwiebel Zwiebeln', 'Banane bananen', 'Buch Bücher', 'Kartoffel Kartoffeln', 'Baum Bäume', 'Hotel Hotels', 'Kind Kindern', 'Termin Termine', 'Haus Häuser', 'Rechnung Rechnungen', 'Ei ei'].map((x) => x.split(' ') as [string, string])) {
    assert.ok(sameWord(a, b), a + ' ' + b);
    assert.ok(sameWord(b, a), b + ' ' + a);
  }
});

test('different words stay apart', () => {
  for (const [a, b] of ['Küche Kuchen', 'Tomate Automat', 'Brot Brötchen', 'Masse Maus', 'Haus Hausaufgabe', 'Mutter Mütze', 'Tee Teer', 'Ei Eis', 'Bar Bär', 'Garten Gärtner', 'Butter Mutter', 'schon schön'].map((x) => x.split(' ') as [string, string])) assert.ok(!sameWord(a, b), a + ' ' + b);
});

test('a note names what it is about', () => {
  const text = '---\nort: x\n---\n# Für die Woche\n\n- *Tomaten*\n- [ ] 2 kg mehl\n- Beim Bauern im Dorf nach Eiern fragen\nKein Eintrag mit Zucker\n```\n- Code\n```\n';
  assert.deepEqual(keywords('Einkauf', text, [{ text: 'Für die Woche', line: 3 }]).map((k) => k.word + k.line), ['Einkauf0', 'Woche3', 'Tomaten5', 'mehl6', 'Bauern7', 'Dorf7', 'Eiern7']);
});

test('lines are found by any form of all words', () => {
  assert.deepEqual(linesWith('Eine Tomate\nAutomat\nrote Tomaten\nÄpfel', ['Tomaten']), [0, 2]);
  assert.deepEqual(linesWith('Eine Tomate\nrote Tomaten', ['tomate', 'rot']), [1]);
  assert.deepEqual(linesWith('Äpfel', ['apfel']), [0]);
});

test('ten thousand entries take no time worth mentioning', () => {
  const text = Array.from({ length: 10_000 }, (_, i) => '- Eintrag Nummer ' + i + ' mit Äpfeln').join('\n');
  const t = Date.now();
  keywords('x', text, []);
  linesWith(text, ['Apfel', 'Eintrag']);
  assert.ok(Date.now() - t < 1500, String(Date.now() - t));
});

test('looking up finds the same groups as comparing', () => {
  const all = 'Tomate Tomaten Apfel Äpfel Nuss Nüsse Küche Kuchen Brot Brote Brötchen Garten Gärten Gärtner Haus Häuser Hausaufgabe Bar Bär Buch Bücher'.split(' ');
  const f = new Forms<string[]>();
  for (const w of all) {
    const g = f.get(w) ?? [];
    g.push(w);
    f.add(w, g);
  }
  for (const a of all) for (const b of all) assert.equal(f.get(a) === f.get(b), sameWord(a, b), a + ' ' + b);
});
