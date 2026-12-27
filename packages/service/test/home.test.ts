import assert from 'node:assert/strict';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { zipFiles } from '@backsaide/core';
import { BACKUP_FOLDER, dispatch, Home, HomeError, RETRY_MS, type SecretBox } from '../src/index.js';
import { put, sums, temp } from './util.js';

const code = (c: string) => (e: unknown): boolean => e instanceof HomeError && e.code === c;
const box: SecretBox = { seal: (s) => Buffer.from(s).reverse().toString('base64'), open: (s) => Buffer.from(s, 'base64').reverse().toString() };
const quiet = { schedule: false };

test('new vault, daily note, overview, reopened next time', async (t) => {
  const dir = await temp(t);
  const parent = await temp(t);
  let h = await Home.start(dir, box, quiet);
  await assert.rejects(dispatch(h, 'list', []), code('no_vault'));
  await h.createVault(parent, 'Meine Notizen');
  await h.setNotes({ dailyFormat: 'YYYY/MM/YYYY-MM-DD' });
  const d = await h.daily(new Date(2026, 11, 26));
  assert.equal(d.path, 'Tagesnotizen/2026/12/2026-12-26.md');
  assert.equal((await h.newNote(null, 'Idee')).path, 'Idee.md');
  assert.equal((await h.newNote(null, 'Idee')).path, 'Idee 2.md');
  const w = h.list().notes.find((n) => n.path === 'Willkommen.md');
  assert.deepEqual([w?.openTasks, w?.tags], [2, ['start']]);
  assert.doesNotMatch(w?.preview ?? '', /[*[\]#]/);
  await h.stop();
  h = await Home.start(dir, box, quiet);
  assert.equal(h.state().vault?.name, 'Meine Notizen');
  assert.equal(h.list().notes.length, 4);
  await h.stop();
});

test('a daily note with a name in it is found again after the language was changed', async (t) => {
  const dir = await temp(t);
  const v = await temp(t);
  await put(v, { '5 March 2026.md': 'made in English', '06-05-2026.md': 'another day' });
  const h = await Home.start(dir, box, quiet);
  await h.openVault(v);
  await h.setNotes({ dailyFormat: 'D MMMM YYYY', dailyFolder: '' });
  assert.equal((await h.daily(new Date(2026, 2, 5))).text, 'made in English');
  assert.equal(h.dailyPath(new Date(2026, 2, 6)), '6 März 2026.md');
  await h.stop();
});

test('the window need not wait for the notes, and the folder asked for last wins', async (t) => {
  const dir = await temp(t);
  const [a, b] = [await temp(t), await temp(t)];
  await put(a, { 'A.md': 'a' });
  await put(b, { 'B.md': 'b' });
  let h = await Home.start(dir, box, quiet);
  assert.deepEqual(await Promise.all([h.openVault(a), h.openVault(b)]), [false, true]);
  assert.deepEqual(h.list().notes.map((n) => n.path), ['B.md']);
  await h.stop();
  h = await Home.start(dir, box, { ...quiet, background: true });
  assert.equal(h.state().vault, null);
  assert.equal(h.state().opening, basename(b));
  while (h.state().opening) await new Promise<void>((r) => h.once('state', r));
  assert.equal(h.state().vault?.name, basename(b));
  await h.stop();
  await rename(b, `${b}-weg`);
  h = await Home.start(dir, box, { ...quiet, background: true });
  while (!h.state().problem) await new Promise<void>((r) => h.once('state', r));
  assert.deepEqual([h.state().opening, h.state().vault], [null, null]);
  await rename(`${b}-weg`, b);
  await h.stop();
});

test('the start password locks every call', async (t) => {
  const dir = await temp(t);
  let h = await Home.start(dir, box, quiet);
  await h.createVault(await temp(t), 'V');
  await h.setPassword('', 'geheim123');
  await h.stop();
  assert.doesNotMatch(await readFile(join(dir, 'einstellungen.json'), 'utf8'), /geheim123/);
  h = await Home.start(dir, box, quiet);
  assert.equal(h.state().locked, true);
  assert.equal(h.state().vault, null);
  assert.equal(h.state().recent.length, 0);
  for (const m of ['list', 'read', 'setPassword', 'backups', 'setNotes', 'lock']) await assert.rejects(dispatch(h, m, ['', null]), code('locked'), m);
  await assert.rejects(dispatch(h, 'unlock', ['falsch']), code('wrong_password'));
  await dispatch(h, 'unlock', ['geheim123']);
  assert.equal(h.list().notes.length, 1);
  await assert.rejects(h.setPassword('falsch', null), code('wrong_password'));
  await h.unlock('geheim123');
  // Many attempts at once wait for each other like single ones.
  const start = Date.now();
  await Promise.all(Array.from({ length: 5 }, () => assert.rejects(h.unlock('falsch'), code('wrong_password'))));
  assert.ok(Date.now() - start > 1400);
  await h.setPassword('geheim123', null);
  assert.equal(h.state().settings.password, false);
  await h.stop();
});

test('only known calls with sound arguments', async (t) => {
  const h = await Home.start(await temp(t), box, quiet);
  for (const [n, a] of [['constructor', []], ['toString', []], ['__proto__', []], ['state', null], ['nix', []]] as const) await assert.rejects(dispatch(h, n, a), code('invalid_input'));
  await h.createVault(await temp(t), 'V');
  await assert.rejects(dispatch(h, 'read', [{}]), code('invalid_input'));
  await assert.rejects(dispatch(h, 'attach', ['a.md', 'b', 'kein Feld']), code('invalid_input'));
  await assert.rejects(dispatch(h, 'setNotes', [{ attachments: '../weg' }]), code('invalid_path'));
  await h.stop();
});

test('backup through the program: secrets stay inside, one note comes back', async (t) => {
  const dir = await temp(t);
  const place = await temp(t);
  const h = await Home.start(dir, box, quiet);
  await h.createVault(await temp(t), 'V');
  const { recoveryKey } = await h.backupSetup(place, true);
  assert.ok(recoveryKey);
  await h.backupRun();
  assert.equal(JSON.stringify(h.state()).includes(recoveryKey), false);
  assert.equal((await readFile(join(dir, 'einstellungen.json'), 'utf8')).includes(recoveryKey), false);
  const n = await h.vault.read('Willkommen');
  await h.vault.write('Willkommen', 'verdorben', n.hash);
  const b = (await h.backups()).list[0];
  assert.ok(b?.own);
  await h.backupRestoreFile(b, 'Willkommen.md');
  assert.equal((await h.vault.read('Willkommen')).text, n.text);
  const texts = await Promise.all((await h.history('Willkommen.md')).map((x) => h.historyRead('Willkommen.md', x.id)));
  assert.ok(texts.includes('verdorben'));
  await assert.rejects(h.backupSetup(join(h.vault.root), true), code('backup_target'));

  // Somebody with the stick in hand turns the encryption off: nothing goes out in plain text.
  const info = join(place, BACKUP_FOLDER, 'ziel.json');
  const real = await readFile(info, 'utf8');
  await writeFile(info, real.replace('"encrypted": true', '"encrypted": false'));
  const lying = await sums(place);
  await assert.rejects(h.backupRun(), code('backup_target'));
  await assert.rejects(h.backups(), code('backup_target'));
  assert.deepEqual(await sums(place), lying);
  await writeFile(info, real);

  // A new computer: only the stick and the printed key.
  const h2 = await Home.start(await temp(t), box, quiet);
  await h2.createVault(await temp(t), 'Neu');
  await assert.rejects(h2.backupConnect(place, null), code('backup_key'));
  await h2.backupConnect(place, recoveryKey);
  const b2 = (await h2.backups()).list[0];
  assert.ok(b2 && !b2.own);
  await h2.backupRestoreAll(b2);
  assert.equal((await h2.vault.read('Willkommen')).text, n.text);
  await h.stop();
  await h2.stop();
});

test('import copies a vault byte for byte and leaves the source alone', async (t) => {
  const src = await temp(t);
  await put(src, { 'A.md': '[[B]]\r\n', 'o/B.md': 'b', 'o/bild.png': new Uint8Array([9]), '.obsidian/app.json': '{}' });
  const before = await sums(src);
  const h = await Home.start(await temp(t), box, quiet);
  await h.createVault(await temp(t), 'V');
  const r = await h.import(src);
  assert.deepEqual([r.notes, r.attachments, r.skipped], [2, 1, []]);
  assert.deepEqual(await sums(src), before);
  const got = await sums(join(h.vault.root, r.folder));
  assert.equal(got['A.md'], before['A.md']);
  assert.equal(got['o/bild.png'], before['o/bild.png']);

  const zip = join(src, 'export.zip');
  await writeFile(zip, zipFiles([{ name: 'LIES-MICH.txt', data: Buffer.from('x') }, { name: 'N.md', data: Buffer.from('![b](<Anhänge/b.png>)') }, { name: 'Anhänge/b.png', data: Buffer.from('p') }]));
  const z = await h.import(zip);
  assert.deepEqual([z.folder, z.notes, z.attachments], ['export', 1, 1]);
  await writeFile(join(src, 'seite.html'), '<h1>Titel</h1><p>Text <b>fett</b></p>');
  const w = await h.import(join(src, 'seite.html'));
  assert.equal(w.notes, 1);
  assert.equal(h.vault.index.search('fett').total, 1);
  await h.stop();
});

test('an export of the backsAIde server comes over as it is, its boards as boards', async (t) => {
  const src = await temp(t);
  const board = JSON.stringify({ format: 'backsaide-pinnwand', version: 1, karten: [{ id: 'k', art: 'datei', datei: 'P/Start.md', x: 0, y: 0, breite: 200, hoehe: 80 }, { id: 'b', art: 'datei', datei: 'turm.png', x: 0, y: 200, breite: 200, hoehe: 80 }, { id: 'f', art: 'datei', datei: 'Fehlt.md', x: 0, y: 400, breite: 200, hoehe: 80 }], verbindungen: [] });
  const files: Record<string, string> = {
    'LIES-MICH.txt': 'backsAIde: Übergabe deiner Notizen\r\n',
    'P/Start.md': '[[Zwei]] [Werte](<../Anhänge/werte.json>) [Seite](../Anh%C3%A4nge/seite.html)\r\n',
    'P/Tief/Zwei.md': 'zwei ![[turm.png]]\n',
    'Brett.pinnwand.md': board,
    'Zweites.pinnwand': board,
    'Kaputt.pinnwand': '{nein',
    'Alle.ansicht.md': '{}',
    'Anhänge/werte.json': '{"a":1}',
    'Anhänge/seite.html': '<p>Seite</p>',
    'Anhänge/turm.png': 'p',
  };
  await put(src, files);
  const before = await sums(src);
  const zip = join(await temp(t), 'aus-dem-server.zip');
  await writeFile(zip, zipFiles(Object.entries(files).map(([name, d]) => ({ name, data: Buffer.from(d) }))));
  const h = await Home.start(await temp(t), box, quiet);
  await h.createVault(await temp(t), 'V');
  for (const from of [src, zip]) {
    const r = await h.import(from);
    assert.deepEqual([r.notes, r.attachments, r.skipped], [2, 7, []]);
    const got = await sums(join(h.vault.root, r.folder));
    assert.deepEqual(Object.keys(got).sort(), ['Alle.ansicht', 'Anhänge/seite.html', 'Anhänge/turm.png', 'Anhänge/werte.json', 'Brett.canvas', 'Kaputt.pinnwand', 'P/Start.md', 'P/Tief/Zwei.md', 'Zweites.canvas']);
    for (const same of ['P/Start.md', 'P/Tief/Zwei.md', 'Anhänge/werte.json', 'Anhänge/seite.html', 'Kaputt.pinnwand']) assert.equal(got[same], before[same], same);
    const nodes = (JSON.parse(await readFile(join(h.vault.root, r.folder, 'Brett.canvas'), 'utf8')) as { nodes: { type: string; file: string }[] }).nodes;
    assert.deepEqual(nodes.map((n) => [n.type, n.file]), [['file', `${r.folder}/P/Start.md`], ['file', `${r.folder}/Anhänge/turm.png`], ['file', 'Fehlt.md']]);
  }
  assert.deepEqual(await sums(src), before);
  await h.stop();
});

test('a damaged settings file is set aside', async (t) => {
  const dir = await temp(t);
  await writeFile(join(dir, 'einstellungen.json'), '{kaputt');
  const h = await Home.start(dir, box, quiet);
  assert.equal(h.state().settings.appearance.colour, 'petrol');
  await h.stop();
  assert.ok(Object.keys(await sums(dir)).some((f) => f.startsWith('einstellungen-defekt-')));
});

test('a failed backup is tried again after the pause, without anybody doing anything', async (t) => {
  assert.equal(RETRY_MS, 30_000);
  const place = await temp(t);
  const h = await Home.start(await temp(t), box, { retryMs: 800 });
  await h.createVault(await temp(t), 'V');
  await h.backupSetup(place, false);
  // The contents folder is gone: the place is there, but every backup fails.
  const dir = join(place, BACKUP_FOLDER, 'inhalt');
  await rename(dir, `${dir}-weg`);
  const until = async (ok: () => boolean): Promise<void> => {
    for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 25));
    assert.ok(ok());
  };
  await until(() => h.state().settings.backup.lastError !== null);
  assert.equal(h.state().settings.backup.lastOk, null);
  await rename(`${dir}-weg`, dir);
  await until(() => h.state().settings.backup.lastOk !== null);
  assert.equal(h.state().settings.backup.lastError, null);
  await h.stop();
});

test('the folder is changed while something is on its way: it still lands where it was meant for', async (t) => {
  const [a, b] = [await temp(t), await temp(t)];
  await put(a, { 'Vorlage.md': 'aus A' });
  await put(b, { 'Vorlage.md': 'aus B', 'Notiz.md': 'gehört zu B' });
  const h = await Home.start(await temp(t), box, quiet);
  await h.openVault(a);
  const root = h.vault.root;
  const old = await h.vault.write('Notiz.md', 'gehört zu A', null);
  await h.setNotes({ dailyTemplate: 'Vorlage.md', dailyFolder: '' });
  const mail = h.mailboxes.mail;
  mail.read = async (_id, folder, uid) => {
    await h.openVault(b);
    return { uid, folder, from: [], to: [], cc: [], bcc: [], replyTo: [], subject: 'Post', date: null, text: 'x', view: null, remote: false, messageId: '', inReplyTo: '', references: [], files: [{ n: 0, name: 'a.txt', type: '', size: 1 }] };
  };
  mail.file = async () => ({ name: 'a.txt', type: '', content: Buffer.from('a') });
  assert.equal(await h.mailToNote('x', 'INBOX', 1), 'E-Mails/Post.md');
  if (process.platform === 'win32') {
    const kept = Object.keys(await sums(a)).find((p) => p.endsWith('a.txt')) ?? '';
    assert.match(await readFile(`${join(a, kept)}:Zone.Identifier`, 'utf8'), /ZoneId=3/);
  }
  const [inA, inB] = [Object.keys(await sums(a)), Object.keys(await sums(b))];
  assert.ok(inA.includes('E-Mails/Post.md') && inA.some((p) => p.endsWith('a.txt')));
  assert.deepEqual(inB, ['Notiz.md', 'Vorlage.md']);

  // Text of a note that was open before never goes into the note of the same name.
  await assert.rejects(dispatch(h, 'write', ['Notiz.md', 'von A', old.hash, root]), code('no_vault'));
  await assert.rejects(dispatch(h, 'write', ['Notiz.md', 'von A', old.hash]), code('invalid_input'));
  assert.equal((await h.vault.read('Notiz.md')).text, 'gehört zu B');
  await h.stop();
});
