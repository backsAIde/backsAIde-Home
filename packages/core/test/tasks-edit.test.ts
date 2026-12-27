import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addCard, addLane, changeTask, editCard, isDay, newBoard, nextDate, parseBoard, reminderOf, repeatOf, tickTask } from '../src/index.js';

test('the next day of a rule, as the Tasks plugin documents it', () => {
  for (const [rule, from, to] of [
    ['every day', '2026-12-31', '2027-01-01'], ['every 3 days', '2026-02-27', '2026-03-02'],
    ['every weekday', '2026-12-25', '2026-12-28'], ['every 2 weeks', '2026-12-26', '2027-01-09'],
    ['every week on Tuesday, Friday', '2026-12-22', '2026-12-25'], ['every week on Tuesday, Friday', '2026-12-25', '2026-12-29'],
    // The second week from the one it stands in, counted from Monday.
    ['every 2 weeks on Monday', '2026-12-21', '2027-01-04'],
    ['every month', '2021-10-31', '2021-11-30'], ['every 3 months', '2022-01-31', '2022-04-30'],
    ['every month on the 31st', '2026-01-31', '2026-03-31'], ['every month on the 1st', '2026-12-01', '2027-01-01'], ['every month on the last', '2028-01-31', '2028-02-29'],
    ['every year', '2028-02-29', '2029-02-28'], ['every week when done', '2026-12-26', '2027-01-02'],
    // The day the clock goes forward is still one day.
    ['every day', '2026-03-28', '2026-03-29'], ['every day', '2026-03-29', '2026-03-30'],
  ] as const) assert.equal(nextDate(rule, from), to, `${rule} from ${from}`);
  for (const rule of ['every month on the last Friday', 'every January on the 15th', 'manchmal', 'every 0 days', 'every month on the 40th', 'every day on Monday']) assert.equal(nextDate(rule, '2026-12-26'), null, rule);
  assert.equal(nextDate('every day', '2026-02-30'), null);
  assert.deepEqual([isDay('2026-02-28'), isDay('2026-02-29'), isDay('x')], [true, false, false]);
});

const NOW = new Date(2026, 11, 26, 15);
test('ticking a recurring task leaves the next one above it', () => {
  const l = '- [ ] Müll 🔁 every week 🛫 2026-12-20 📅 2026-12-22';
  const r = tickTask(`# T\r\n${l}\r\n  - Kind\r\n`, 1, l, true, NOW);
  assert.equal(r?.text, `# T\r\n- [ ] Müll 🔁 every week 🛫 2026-12-27 📅 2026-12-29\r\n- [x] Müll 🔁 every week 🛫 2026-12-20 📅 2026-12-22 ✅ 2026-12-26\r\n  - Kind\r\n`);
  const done = '- [ ] a ⏰ 2026-12-21 09:00 🔁 every 10 days when done 📅 2026-12-22 🆔 x1 ^id';
  assert.equal(tickTask(done, 0, done, true, NOW)?.text.split('\n')[0], '- [ ] a ⏰ 2027-01-04 09:00 🔁 every 10 days when done 📅 2027-01-05');
  const mixed = `eins\r\nzwei\n${l}\nvier\r\n`;
  assert.ok(tickTask(mixed, 2, l, true, NOW)?.text.startsWith('eins\r\nzwei\n- [ ] Müll') && tickTask(mixed, 2, l, true, NOW)?.text.endsWith('✅ 2026-12-26\nvier\r\n'), 'other lines keep their endings');
  const plain = '- [ ] ohne alles';
  assert.deepEqual(tickTask(plain, 0, plain, true, NOW), { text: '- [x] ohne alles', next: null, unknown: false });
  const odd = '- [ ] a 🔁 every blue moon 📅 2026-12-22';
  assert.deepEqual(tickTask(odd, 0, odd, true, NOW), { text: '- [x] a 🔁 every blue moon 📅 2026-12-22 ✅ 2026-12-26', next: null, unknown: true });
  assert.equal(tickTask('- [ ] anders', 0, plain, true, NOW), null, 'the line changed meanwhile');
});

test('dates of a task change nothing else in its line', () => {
  assert.equal(changeTask('- [ ] a #tag', { due: '2026-12-30' }), '- [ ] a #tag 📅 2026-12-30');
  assert.equal(changeTask('- [ ] a 📅 2026-12-30 ^x-1', { due: '2027-01-01' }), '- [ ] a 📅 2027-01-01 ^x-1');
  assert.equal(changeTask('- [ ] a ⏫ 📅 2026-12-30', { due: null }), '- [ ] a ⏫');
  assert.equal(changeTask('  1. [ ] a [due:: 2026-12-30] b', { due: '2027-01-01' }), '  1. [ ] a [due:: 2027-01-01] b');
  assert.equal(changeTask('- [ ] a', { remind: '2026-12-30 08:15' }), '- [ ] a ⏰ 2026-12-30 08:15 📅 2026-12-30');
  assert.equal(changeTask('- [ ] a 📅 2026-12-31', { remind: '2026-12-30 08:15', repeat: 'every week' }), '- [ ] a ⏰ 2026-12-30 08:15 🔁 every week 📅 2026-12-31');
  assert.equal(changeTask('- [ ] a ⏰ 2026-12-30 08:15 🔁 every week 📅 2026-12-31', { remind: null, repeat: null, due: null }), '- [ ] a');
  assert.deepEqual([reminderOf('- [ ] a ⏰ 2026-12-30 8:15 📅 2026-12-31'), reminderOf('⏰ 2026-12-30'), reminderOf('⏰ 2026-02-30 08:00'), reminderOf('a')], ['2026-12-30 08:15', '2026-12-30', null, null]);
});

test('words behind the rule belong to the person', () => {
  const l = '- [ ] Anrufen 🔁 every week before lunch 📅 2026-12-22';
  assert.equal(repeatOf(l), 'every week');
  assert.equal(changeTask(l, { repeat: null }), '- [ ] Anrufen before lunch 📅 2026-12-22');
  assert.equal(changeTask(l, { repeat: 'every day' }), '- [ ] Anrufen before lunch 🔁 every day 📅 2026-12-22');
  assert.equal(tickTask(l, 0, l, true, NOW)?.text.split('\n')[0], '- [ ] Anrufen 🔁 every week before lunch 📅 2026-12-29');
  assert.deepEqual(['🔁 every 2 weeks on Monday, Friday 📅 x', '🔁 every month on the last Friday 📅 x', '🔁 every month on the last', '🔁 every weekday when done ⏰ x', '[repeat:: every day]', '🔁 alle Jubeljahre ⏰ 2026-01-01', 'a'].map(repeatOf), ['every 2 weeks on Monday, Friday', 'every month on the last Friday', 'every month on the last', 'every weekday when done', 'every day', 'alle Jubeljahre', null]);
  const long = `- [ ] ${'🔁 every '.repeat(20_000)}`;
  const t = Date.now();
  repeatOf(long);
  changeTask(long, { repeat: null, remind: null, due: null });
  assert.ok(Date.now() - t < 1500, 'a long line is no trap');
});

test('a board grows card by card and lane by lane, its settings stay at the end', () => {
  let b = newBoard(['Offen', 'Fertig']);
  assert.deepEqual(parseBoard(b)?.map((l) => [l.title, l.cards.length]), [['Offen', 0], ['Fertig', 0]]);
  b = addCard(b, 0, 'Eins\n## Falle') ?? '';
  b = addCard(b, 0, 'Zwei') ?? '';
  b = addCard(b, 1, 'Drei') ?? '';
  b = addLane(`${b}\n%% kanban:settings\n\`\`\`\n{}\n\`\`\`\n%%\n`, 'Später') ?? '';
  assert.deepEqual(parseBoard(b)?.map((l) => [l.title, l.cards.map((c) => c.text)]), [['Offen', ['Eins ## Falle', 'Zwei']], ['Fertig', ['Drei']], ['Später', []]]);
  assert.ok(b.endsWith('%% kanban:settings\n```\n{}\n```\n%%\n'));
  b = editCard(b, 0, 0, 'Eins neu') ?? '';
  b = editCard(b, 0, 1, null) ?? '';
  assert.deepEqual(parseBoard(b)?.[0]?.cards.map((c) => c.text), ['Eins neu']);
  assert.equal(addCard(b, 9, 'x'), null);
  assert.equal(addCard(b, 0, ' \n '), null);
  assert.equal(addLane('# keine Tafel', 'x'), null);
});
