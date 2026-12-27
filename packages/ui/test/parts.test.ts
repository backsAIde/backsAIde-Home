import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NoteText } from '@backsaide/service';

// The page reaches the service through window.home; here a small stand-in answers.
type Answer = (name: string, args: unknown[]) => unknown;
let answer: Answer = () => null;
Object.assign(globalThis, {
  window: Object.assign(globalThis, {
    home: {
      call: async (name: string, ...rest: unknown[]) => {
        try {
          return { ok: true, value: await answer(name, (Array.isArray(rest[0]) && rest.length === 1 ? rest[0] : rest) as unknown[]) };
        } catch (e) {
          return { ok: false, code: (e as { code?: string }).code ?? 'failed', message: (e as Error).message };
        }
      },
      desk: async () => ({ ok: true, value: null }),
      on: () => () => undefined,
    },
  }),
});

const { tasksOf, tick } = await import('../src/tasks.js');
const { change, lineDiff } = await import('../src/diff.js');
const { when, size, words, plain, ownLine, LINK } = await import('../src/format.js');
const { layout } = await import('../src/layout.js');
const { Session } = await import('../src/session.js');
const { store } = await import('../src/store.js');
const { monthDays } = await import('../src/days.js');
const { around } = await import('../src/graph.js');
const { keyName } = await import('../src/shortcuts.js');
const { findCommands } = await import('../src/commands.js');
const letters = await import('../src/letter.js');

test('tick changes only the mark of the chosen task', () => {
  const t = '---\na: "- [ ] no"\n---\n# T\n- [ ] one\n  - [x] two\n```\n- [ ] code\n```\n> [!note] N\n> - [ ] three\n\n1. [ ] four\n';
  assert.equal(tick(t, 0), t.replace('[ ] one', '[x] one'));
  assert.equal(tick(t, 1), t.replace('[x] two', '[ ] two'));
  assert.equal(tick(t, 2), t.replace('[ ] three', '[x] three'));
  assert.equal(tick(t, 3), t.replace('[ ] four', '[x] four'));
  assert.equal(tick(t, 4), null);
  assert.deepEqual(tasksOf(t)?.map((x) => [x.mark, x.text]), [[' ', 'one'], ['x', 'two'], [' ', 'three'], [' ', 'four']]);
  assert.deepEqual(tasksOf(t)?.map((x) => [x.mark, x.text]), [[' ', 'one'], ['x', 'two'], [' ', 'three'], [' ', 'four']]);
  assert.equal(tick('- [ ] a\r\n- [ ] b\r\n', 1), '- [ ] a\r\n- [x] b\r\n');
});

test('change finds the one stretch that differs', () => {
  for (const [a, b] of [['abc', 'abXc'], ['aaa', 'aa'], ['', 'x'], ['x', ''], ['abab', 'ab'], ['one two', 'one 2 two']] as const) {
    const c = change(a, b);
    assert.ok(c);
    assert.equal(a.slice(0, c.from) + c.insert + a.slice(c.to), b);
  }
  assert.equal(change('a', 'a'), null);
});

test('times, sizes and words read as people say them', () => {
  const now = new Date(2026, 11, 26, 12, 0).getTime();
  assert.equal(when(now - 10_000, now), 'gerade eben');
  assert.equal(when(now - 60_000, now), 'vor 1 Minute');
  assert.equal(when(now - 3 * 3_600_000, now), 'heute, 09:00');
  assert.equal(when(now - 24 * 3_600_000, now), 'gestern, 12:00');
  assert.equal(when(now - 14 * 86_400_000, now), '12.12.2026');
  assert.equal(size(500), '500 B');
  assert.equal(size(1536), '1,5 KB');
  assert.equal(words('# Über **zwei** E-Mails, 3.5 Stück'), 5);
});

test('links in a mail are found, and a text made for it does not freeze the window', () => {
  const found = (s: string): string[] => [...s.matchAll(LINK)].map((m) => m[0]);
  assert.deepEqual(found('Siehe https://a.example/x?y=1). Oder anna.b+c@mail.test.example, danke.'), ['https://a.example/x?y=1', 'anna.b+c@mail.test.example']);
  const start = Date.now();
  for (const s of ['a', 'a.', 'a@', '@a.', 'https://']) found(s.repeat(100_000));
  assert.ok(Date.now() - start < 2000, `${Date.now() - start} ms`);
});

test('hits are shown without marks, and the places stay right', () => {
  const show = (text: string, word: string): string => {
    const i = text.indexOf(word);
    const r = plain(text, [[i, i + word.length]]);
    assert.equal(r.text.slice(...(r.ranges[0] ?? [0, 0])), word);
    return r.text;
  };
  assert.equal(show('# Hochbeet', 'Hochbeet'), 'Hochbeet');
  assert.equal(show('Ein **fetter** und *kursiver* Satz mit [[Projekte/Hochbeet]] und [Verweis](https://example.org).', 'Hochbeet'), 'Ein fetter und kursiver Satz mit Projekte/Hochbeet und Verweis.');
  assert.equal(show('- [ ] [[Pfad/Zu|Name]] 2 * 3 * 4', 'Name'), 'Name 2 * 3 * 4');
  assert.equal(show('> [!note] Titel', 'Titel'), 'Titel');
  assert.equal(show('siehe [a](https://b.de/hit)', 'hit'), 'siehe a](https://b.de/hit)');
});

test('the calendar begins on a Monday and holds the whole month', () => {
  for (let m = 0; m < 24; m++) {
    const d = monthDays(new Date(2026, m, 1));
    assert.equal(d[0]?.getDay(), 1);
    assert.equal(d.filter((x) => x.getMonth() === m % 12).length, new Date(2026, m + 1, 0).getDate());
  }
});

test('keys carry the names of the menus', () => {
  const k = (key: string, o = {}): string => keyName({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...o });
  assert.equal(k('n', { ctrlKey: true }), 'Strg N');
  assert.equal(k(',', { ctrlKey: true }), 'Strg Komma');
  assert.equal(k('F', { ctrlKey: true, shiftKey: true }), 'Strg Umschalt F');
  assert.equal(k('+', { ctrlKey: true, shiftKey: true }), 'Strg +');
  assert.equal(k('ArrowLeft', { altKey: true }), 'Alt ArrowLeft');
});

test('functions are found by name and by other words', () => {
  assert.equal(findCommands('')[0], undefined);
  assert.equal(findCommands('graph')[0]?.name, 'Graph');
  assert.ok(findCommands('backup').some((c) => c.name === 'Jetzt sichern'));
  assert.ok(findCommands('schriftgrosse').length === 0 && findCommands('schriftgrö')[0]?.name === 'Schriftgröße der Notizen');
  assert.equal(findCommands('xyzzy').length, 0);
});

test('the graph around one note goes two steps', () => {
  const r = around({ nodes: ['a', 'b', 'c', 'd', 'e'], edges: [[0, 1], [1, 2], [2, 3]] }, 'a');
  assert.deepEqual(r.nodes, ['a', 'b', 'c']);
  assert.deepEqual(r.edges, [[0, 1], [1, 2]]);
});

test('the graph comes to rest, stays finite and is quick', () => {
  const n = 5000;
  const l = layout(n, Array.from({ length: n - 1 }, (_, i) => [i + 1, Math.floor(i / 3)] as const));
  const t = performance.now();
  for (let i = 0; i < 20; i++) l.step();
  assert.ok((performance.now() - t) / 20 < 100, `${(performance.now() - t) / 20} ms a round`);
  assert.ok(l.x.every(Number.isFinite) && l.y.every(Number.isFinite));
  const s = layout(3, [[0, 1]]);
  let left = 1;
  for (let i = 0; i < 400 && left > 0; i++) left = s.step();
  assert.equal(left, 0);
});

const note = (text: string, hash: string): NoteText => ({ path: 'A/n.md', text, hash, mtime: 1, ctime: 1 }) as NoteText;
const fail = (code: string): never => {
  throw Object.assign(new Error(code), { code });
};

test('what is typed while saving is saved as well', async () => {
  const s = new Session(note('a', '1'), 'C:/V', () => undefined);
  const sent: unknown[] = [];
  answer = (_n, [, text]) => {
    sent.push(text);
    if (sent.length === 1) s.type('abc');
    return note(String(text), String(sent.length + 1));
  };
  s.type('ab');
  assert.equal(await s.flush(), true);
  assert.deepEqual(sent, ['ab', 'abc']);
  assert.equal(s.state, 'saved');
});

test('a failed save keeps the text and says so', async () => {
  const s = new Session(note('a', '1'), 'C:/V', () => undefined);
  answer = () => fail('failed');
  s.type('ab');
  assert.equal(await s.flush(), false);
  assert.equal(s.state, 'error');
  assert.equal(s.text, 'ab');
  answer = (_n, [, text]) => note(String(text), '2');
  assert.equal(await s.flush(), true);
});

test('a note of a folder that was closed writes nothing any more', async () => {
  const s = new Session(note('a', '1'), 'C:/V', () => undefined);
  const sent: unknown[] = [];
  answer = (_n, args) => {
    sent.push(args);
    return fail('failed');
  };
  s.type('ab');
  await s.flush();
  assert.deepEqual(sent, [['A/n.md', 'ab', '1', 'C:/V']]);
  s.close();
  s.type('abc');
  await s.flush();
  await s.outside();
  assert.equal(sent.length, 1);
});

test('locking keeps the open note, the way back and text that is not on disk; another folder keeps nothing', async () => {
  let state = { locked: false, vault: { path: 'C:/V', name: 'V' } as { path: string; name: string } | null };
  let writes = true;
  answer = (name, args) => {
    if (name === 'state') return { ...state, settings: { appearance: {} } };
    if (name === 'agents') return { tabs: [], approvals: [], jobs: [], access: [] };
    if (name === 'mailAccounts') return { accounts: [], unread: {} };
    if (name === 'read') return { ...note('alt', '1'), path: String(args[0]) };
    if (name === 'write') return writes ? { ...note(String(args[1]), '2'), path: String(args[0]) } : fail('failed');
    return null;
  };
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 20));
  await store.refresh();
  await store.open('A.md');
  await store.open('B.md');
  const typed = store.note;
  writes = false;
  typed?.type('getippt');
  await typed?.flush();
  const open = state;
  state = { locked: true, vault: null };
  await store.refresh();
  assert.equal(store.note, null);
  await store.refresh();
  state = open;
  await store.refresh();
  await settle();
  assert.equal(store.note, typed);
  assert.equal(typed?.text, 'getippt');
  assert.equal(store.can('back'), true);
  writes = true;
  assert.deepEqual(await store.save(), []);

  // A slow answer of the old folder is not shown in the new one.
  const before = answer;
  let late = (): void => undefined;
  answer = (name, args) => (name === 'read' ? new Promise((r) => (late = () => r({ ...note('fremd', '1'), path: String(args[0]) }))) : before(name, args));
  const slow = store.open('C.md');
  state = { locked: false, vault: { path: 'C:/W', name: 'W' } };
  await store.refresh();
  late();
  await slow;
  assert.equal(store.note, null);
  assert.equal(store.can('back'), false);
  answer = before;
});

test('two versions: both survive, whichever is chosen', async () => {
  for (const keep of ['mine', 'theirs'] as const) {
    const s = new Session(note('a', '1'), 'C:/V', () => undefined);
    const disk = { text: 'theirs', hash: '9' };
    const copies: unknown[] = [];
    answer = (name, args) => {
      if (name === 'read') return note(disk.text, disk.hash);
      if (name === 'newNote') return copies.push(args[2]), { ...note(String(args[2]), 'c'), path: 'A/copy.md' };
      if (args[2] !== disk.hash) return fail('conflict');
      disk.text = String(args[1]);
      disk.hash = '10';
      return note(disk.text, disk.hash);
    };
    s.type('mine');
    await s.flush();
    assert.equal(s.state, 'conflict');
    assert.equal(await s.resolve(keep), 'A/copy.md');
    assert.equal(s.state, 'saved');
    assert.equal(disk.text, keep);
    assert.deepEqual(copies, [keep === 'mine' ? 'theirs' : 'mine']);
  }
});

const anna = { id: 'a', label: 'Privat', address: 'anna@test.example', sender: 'Anna', user: '', signature: 'Anna Test', imap: { host: 'h', port: 993, security: 'tls' as const }, smtp: { host: 'h', port: 465, security: 'tls' as const } };
const person = (name: string, address: string) => ({ name, address });
const got = (m: object) => ({
  folder: 'INBOX', uid: 7, from: [person('Bert', 'bert@x.example')], replyTo: [], to: [person('Anna', 'Anna@test.example'), person('Dora', 'dora@x.example')], cc: [person('', 'bert@x.example'), person('Emil', 'emil@x.example')], bcc: [],
  subject: 'Garten', date: Date.UTC(2026, 10, 23, 9), text: 'Hallo\n> alt\n', messageId: '<2@x>', inReplyTo: '<1@x>', references: ['<1@x>', '<2@x>'], files: [], view: null, remote: false, ...m,
}) as unknown as Parameters<typeof letters.answer>[0];

test('an answer goes to the sender, to all without oneself, and to the old recipients of an own mail', () => {
  const one = letters.answer(got({}), anna, false);
  assert.equal(one.to, 'Bert <bert@x.example>');
  assert.equal(one.cc, '');
  assert.equal(one.subject, 'Re: Garten');
  assert.match(one.text, /^\n\n-- \nAnna Test\n\nAm .+ schrieb Bert:\n> Hallo\n>> alt\n$/);
  assert.deepEqual(one.answers, { folder: 'INBOX', uid: 7 });
  assert.equal(letters.answer(got({}), anna, true).cc, 'Dora <dora@x.example>, Emil <emil@x.example>');
  assert.equal(letters.answer(got({ subject: 'AW: Garten' }), anna, false).subject, 'AW: Garten');
  assert.equal(letters.answer(got({ replyTo: [person('', 'liste@x.example')] }), anna, false).to, 'liste@x.example');
  assert.equal(letters.answer(got({ from: [person('Anna', 'anna@test.example')], to: [person('Dora', 'dora@x.example')] }), anna, false).to, 'Dora <dora@x.example>');
});

test('names with commas are quoted, address links fill only the visible fields', () => {
  assert.equal(letters.peopleLine([person('Muster, Eva', 'eva@x.example'), person('', 'b@x.example')]), '"Muster, Eva" <eva@x.example>, b@x.example');
  assert.deepEqual(letters.fromMailto('mailto:a@x.example?subject=Gr%C3%BC%C3%9Fe%0D%0ABcc:%20b@x.example&body=eins%0D%0Azwei&attach=C:/geheim.txt&bcc=c@x.example'), { to: 'a@x.example', subject: 'Grüße Bcc: b@x.example', text: 'eins\nzwei' });
  assert.equal(letters.fromMailto('mailto:%zz').to, '%zz');
});

test('the text speaks of an attachment only above the quote; suggestions finish the last recipient', () => {
  assert.equal(letters.speaksOfFile('Die Liste ist im Anhang.'), true);
  assert.equal(letters.speaksOfFile('Hi Tom,\nAs I wrote yesterday, the report is attached.'), true);
  assert.equal(letters.speaksOfFile('Hallo,\nwie ich gestern schrieb und sagte: die Liste ist im Anhang.'), true);
  assert.equal(letters.speaksOfFile('Thanks!\n\nOn Mon, 3 March 2026, Anna wrote:\n> see attached'), false);
  assert.equal(letters.speaksOfFile(letters.answer(got({ text: 'siehe Anhang' }), anna, false).text), false);
  const seen = [person('Eva Muster', 'eva@x.example'), person('Bert', 'bert@x.example')];
  assert.deepEqual(letters.suggestions('bert@x.example, mus', seen), ['bert@x.example, Eva Muster <eva@x.example>']);
  assert.deepEqual(letters.suggestions('b', seen), []);
});

test('an attached picture gets a line of its own, but stays behind a list mark', () => {
  assert.equal(ownLine('', '', 'X'), 'X');
  assert.equal(ownLine('Butter', '', 'X'), '\nX');
  assert.equal(ownLine('a ', ' b', 'X'), '\nX\n');
  for (const mark of ['- ', '  * ', '1. ', '- [ ] ', '> ', '> - ']) assert.equal(ownLine(mark, '', 'X'), 'X', mark);
});

test('a change is shown line by line with a little around it', () => {
  const t = (a: string, b: string): string => lineDiff(a, b).map((l) => (l.t === 'gap' ? `~${l.n}` : `${{ same: ' ', add: '+', del: '-' }[l.t]}${l.text}`)).join('|');
  assert.equal(t('a\nb\nc\nd\ne\nf', 'a\nb\nc\nd\nX\nf'), '~2| c| d|-e|+X| f');
  assert.equal(t('a\nb', 'a\nb'), '');
  assert.equal(t('', 'neu'), '+neu');
  assert.equal(t('1\n2\n3', '1\n3\n4'), ' 1|-2| 3|+4');
});
