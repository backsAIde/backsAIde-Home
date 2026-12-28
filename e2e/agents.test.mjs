// Agents: a conversation in a terminal, changes that wait for a click, a job, the day at a glance, skills and rights.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { app, btn, card, esc, fakeClaude, finish, launch, openVault, page, picture, put, quit, settings, step, styles, until, vault, work } from './program.mjs';

const user = join(work, 'user');
const bin = join(user, '.local', 'bin');
const today = new Date();
const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
fakeClaude(bin);
put({ '.claude/skills/meiner/SKILL.md': '---\nname: meiner\ndescription: Macht etwas Eigenes.\n---\nText\n', '.cursor/mcp.json': '{"mcpServers":{}}' }, user);
put({ 'Garten/Beet.md': 'Tomaten\n', 'Neu.md': 'zuletzt\n', [`Tagesnotizen/${day}.md`]: '- [ ] gießen\n- [x] düngen\n', [`Briefings/${day}.md`]: '# Heute wichtig\n\nRegen am Abend\n', 'Briefings/2026-01-02.md': 'Altes Briefing\n' });
const read = (p) => readFileSync(join(vault, p), 'utf8');
for (const d of ['Local', 'Roaming']) mkdirSync(join(user, d), { recursive: true });
const env = { USERPROFILE: user, HOME: user, LOCALAPPDATA: join(user, 'Local'), APPDATA: join(user, 'Roaming'), PATH: [bin, dirname(process.execPath), ...(process.platform === 'win32' ? [join(process.env.SystemRoot ?? '', 'System32')] : ['/usr/bin', '/bin'])].join(delimiter), Path: undefined, CLAUDE_CONFIG_DIR: undefined };
const screen = () => page.locator('.one').first().locator('.xterm-rows').innerText();
const shows = (text) => until(async () => (await screen()).includes(text), `terminal shows ${text}`);
const state = async () => (await page.evaluate(() => window.home.call('agents'))).value;
const type = async (text) => {
  await page.locator('.xterm').first().click();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
};

await launch(undefined, env);
await openVault();
await step('nothing of the first page of the agents lies under its bar', async () => {
  await page.keyboard.press('ControlOrMeta+j');
  await page.locator('.big button', { hasText: 'Claude Code' }).waitFor();
  const free = async (what) => {
    const [bar, head] = [await page.locator('.agh').boundingBox(), await page.locator('.ag h2').boundingBox()];
    assert.ok(head.y >= bar.y + bar.height, `${what}: ${head.y} below ${bar.y + bar.height}`);
  };
  await free('alone');
  await page.keyboard.press('ControlOrMeta+j');
  await card('Neu').locator('.go').click();
  await page.keyboard.press('ControlOrMeta+j');
  await page.locator('.upper .nh').waitFor();
  await free('under a note');
});
await step('the line between note and agents can be drawn, and stays where it was put', async () => {
  const line = page.getByRole('separator', { name: 'Höhe der Notiz und der Agenten' });
  const high = async () => (await page.locator('.upper').boundingBox()).height;
  const share = async () => (await page.evaluate(() => window.home.call('state'))).value.settings.appearance.split;
  const [before, b] = [await high(), await line.boundingBox()];
  await page.mouse.move(b.x + 200, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + 200, b.y + b.height / 2 + 60, { steps: 4 });
  await page.mouse.move(b.x + 200, b.y + b.height / 2 + 120, { steps: 4 });
  await page.mouse.up();
  await until(async () => (await share()) > 50, 'the new share is kept');
  assert.ok(Math.abs((await high()) - before - 120) < 4, `${before} to ${await high()}`);
  await line.focus();
  await page.keyboard.press('ArrowUp');
  await until(async () => (await high()) < before + 110, 'arrow keys');
  await line.dblclick();
  await until(async () => (await share()) === 42, 'a double click brings it back');
  await btn('Notiz ausblenden').click();
  assert.equal(await line.count(), 0);
  await btn('Notiz darüber zeigen').click();
  await btn('Zum Home-Bildschirm').click();
  await page.locator('.ag').waitFor({ state: 'detached' });
});
await step('a conversation starts with one click', async () => {
  await page.keyboard.press('ControlOrMeta+j');
  await page.locator('.big button', { hasText: 'Claude Code' }).click();
  await shows('BEREIT NEU');
  await page.getByText('Probe 1').waitFor();
  await page.getByText('Kontext 37 %').waitFor();
});
await step('keys in the terminal belong to the agent', async () => {
  await page.locator('.xterm').first().click();
  await page.keyboard.press('ControlOrMeta+n');
  await page.keyboard.press('ControlOrMeta+k');
  assert.equal(await page.locator('.pop').count(), 0);
  assert.equal(await page.locator('.nh').count(), 0, 'no new note');
  await page.keyboard.press('Enter');
  await type('hallo');
  await shows('<hallo>');
});
await step('what is pasted is there before the Enter right behind it', async () => {
  await page.locator('.xterm').first().click();
  for (const word of ['eins', 'zwei', 'drei']) {
    await app.evaluate(({ clipboard }, w) => clipboard.writeText(w), `diktat ${word}`);
    await page.keyboard.press('ControlOrMeta+v');
    await page.keyboard.press('Enter');
    await shows(`<diktat ${word}>`);
  }
});
await step('an Enter before the text sends it only for those who dictate with a program of their own', async () => {
  const early = async (words) => {
    await app.evaluate(({ clipboard }, w) => clipboard.writeText(w), words);
    await page.locator('.xterm').first().click();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ControlOrMeta+v');
  };
  // Claude is back at rest before the next Enter.
  const rests = () => until(async () => (await state()).tabs[0].state === 'läuft', 'the agent rests');
  await rests();
  await early('nur ein Entwurf');
  await shows('nur ein Entwurf');
  await page.waitForTimeout(900);
  assert.ok(!(await screen()).includes('<nur ein Entwurf>'), 'a draft waits');
  await page.keyboard.press('Enter');
  await shows('<nur ein Entwurf>');
  await page.keyboard.press('F8');
  await page.getByText('Ich spreche in mein eigenes').click();
  await esc();
  await rests();
  await page.waitForTimeout(150);
  await early('zu früh gesendet');
  await shows('<zu früh gesendet>');
});
await step('buttons send commands', async () => {
  await btn('Modell').click();
  await page.getByRole('menuitem', { name: 'Sonnet' }).click();
  await shows('</model sonnet>');
  await btn('Befehle').click();
  await page.getByLabel('Befehl suchen').fill('verbrauch');
  await page.locator('.cmdl .chl button', { hasText: '/usage' }).click();
  await shows('</usage>');
});
await step('a change waits for the click, wherever the person is', async () => {
  const before = read('Garten/Beet.md');
  await type('schreib');
  await page.locator('.appr').waitFor();
  assert.equal(read('Garten/Beet.md'), before);
  await btn('Alle Notizen').click();
  await card('Neu').locator('.go').click();
  await page.locator('.nh').waitFor();
  await page.locator('.appr', { hasText: 'Beet' }).waitFor();
  assert.equal(await page.locator('.st', { hasText: 'Gespeichert' }).count(), 0);
  await page.locator('.st', { hasText: '1 Freigabe offen: Beet' }).waitFor();
  await page.locator('.appr').getByRole('button', { name: 'Ansehen' }).click();
  await page.locator('.dif .l-add', { hasText: 'Möhren' }).waitFor();
  assert.equal(await page.locator('.appr').count(), 0, 'asked once, not twice');
  await page.locator('.appl').getByRole('button', { name: 'Erlauben' }).click();
  await until(() => read('Garten/Beet.md') === 'Tomaten\nMöhren', 'written after the click');
  await page.locator('.appr').waitFor({ state: 'detached' });
});
await step('the agents lie below the open note, and nothing stands in columns', async () => {
  assert.ok(await page.locator('.upper .nh').isVisible());
  const [a, b] = [await page.locator('.upper').boundingBox(), await page.locator('.ag').boundingBox()];
  assert.ok(b.y >= a.y + a.height - 1 && Math.abs(a.width - b.width) < 2);
  await shows('Gespeichert: Garten/Beet.md');
  await btn('Notiz ausblenden').click();
  await page.locator('.upper').waitFor({ state: 'detached' });
});
await step('an agent that asks is seen, and answered with a click', async () => {
  await type('frage');
  await page.getByText('Der Agent wartet auf deine Antwort.').waitFor();
  await page.getByRole('button', { name: 'Agent, wartet auf dich' }).waitFor();
  await btn('Befehle').click();
  await page.locator('.cmdl .chl button', { hasText: '/usage' }).click();
  await page.getByText('Beantworte sie bitte zuerst').waitFor();
  assert.ok(await page.getByText('Der Agent wartet auf deine Antwort.').isVisible(), 'the button did not answer');
  await btn('Bestätigen').click();
  await page.getByText('Der Agent wartet auf deine Antwort.').waitFor({ state: 'detached' });
});
await step('pasting goes past the page', async () => {
  await app.evaluate(({ clipboard }) => clipboard.writeText('aus der Ablage'));
  await page.locator('.xterm').first().click();
  await page.keyboard.press('ControlOrMeta+v');
  await page.keyboard.press('Enter');
  await shows('<aus der Ablage>');
});
await step('closing asks while an agent works', async () => {
  await type('frage');
  await page.getByText('Der Agent wartet auf deine Antwort.').waitFor();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await page.getByText('Ein Agent arbeitet noch').waitFor();
  await btn('Weiterarbeiten lassen').click();
  await btn('Bestätigen').click();
  await page.getByText('Der Agent wartet auf deine Antwort.').waitFor({ state: 'detached' });
});
await step('the button in the top bar puts the agents away and brings them back', async () => {
  const b = page.locator('.tb .agb');
  await b.click();
  await page.locator('.ag').waitFor({ state: 'detached' });
  await b.click();
  await page.locator('.ag .xterm').waitFor();
  assert.equal(await b.getAttribute('aria-pressed'), 'true');
});
await step('two conversations beside each other, only when asked', async () => {
  await btn('Neue Sitzung').click();
  await page.getByRole('menuitem', { name: 'Claude im Notizordner' }).click();
  await until(async () => (await state()).tabs.length === 2, 'two');
  await shows('Meine Notizen');
  assert.equal(await page.locator('.one').count(), 1);
  await btn('Zweite Sitzung daneben').click();
  await page.getByRole('menuitem').first().click();
  assert.equal(await page.locator('.one').count(), 2);
  await btn('Nur eine zeigen').click();
  assert.equal(await page.locator('.one').count(), 1);
});
await step('an ended program says so and closing a tab leaves nothing running', async () => {
  await type('ende');
  await page.getByText('Beendet (Meldung 3).').waitFor();
  await page.locator('.tab.on').getByRole('button', { name: /schließen/ }).click();
  await until(async () => (await state()).tabs.length === 1, 'closed');
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
});
await step('a job is worked on while the person does something else', async () => {
  await page.getByRole('radio', { name: 'Aufgaben' }).click();
  await btn('Neue Aufgabe').click();
  await page.getByLabel('Was soll der Agent tun?').fill('Mach einen "Plan" & mehr');
  assert.equal(await page.getByRole('radio', { name: 'Nur lesen' }).getAttribute('aria-checked'), 'true');
  assert.equal(await page.getByRole('radio', { name: 'Frei schreiben' }).count(), 0);
  await page.getByRole('radio', { name: 'Mit Freigabe' }).click();
  await btn('Los').click();
  await page.locator('.steps li', { hasText: 'gelesen: Mach einen "Plan" & mehr' }).waitFor();
  assert.ok(!existsSync(join(vault, 'Garten/Plan.md')));
  await page.locator('.appr').getByRole('button', { name: 'Erlauben' }).click();
  await page.locator('.job', { hasText: 'fertig' }).locator('.steps li', { hasText: 'Plan geschrieben' }).waitFor();
  await page.getByRole('button', { name: 'Ergebnis: Plan' }).click();
  await page.locator('.upper .nh').waitFor();
  assert.ok(read('Garten/Plan.md').startsWith('# Plan'));
});
await step('the day: briefing, tasks to tick, limits', async () => {
  await page.getByRole('radio', { name: 'Heute' }).click();
  await page.locator('.today', { hasText: 'Regen am Abend' }).waitFor();
  await page.getByText('1 von 2').waitFor();
  await page.getByRole('checkbox', { name: 'gießen' }).click();
  await until(() => read(`Tagesnotizen/${day}.md`) === '- [x] gießen\n- [x] düngen\n', 'ticked in the note');
  await page.locator('.lim', { hasText: '23 %' }).waitFor();
  await btn('Ältere').click();
  await page.locator('.chl button', { hasText: '2026-01-02' }).click();
  await page.locator('.today', { hasText: 'Altes Briefing' }).waitFor();
});
await step('skills are listed, added without touching own ones, and run with a click', async () => {
  await page.getByRole('radio', { name: 'Skills' }).click();
  await page.locator('.skl', { hasText: 'meiner' }).waitFor();
  await btn('Mitgelieferte einrichten').click();
  await page.locator('.skl', { hasText: 'council' }).waitFor();
  await page.locator('.skl', { hasText: 'meiner' }).click();
  await shows('</meiner>');
});
await step('coming back to a long conversation shows its end, on a busy computer too', async () => {
  for (let i = 0; i < 6; i++) {
    await page.getByRole('radio', { name: 'Skills' }).click();
    await page.locator('.skl', { hasText: 'meiner' }).waitFor();
    // Busy right after the click: timers are due before anything has been drawn.
    await page.getByRole('radio', { name: 'Sitzungen' }).evaluate((b, ms) => {
      b.click();
      setTimeout(() => {
        const end = performance.now() + ms;
        while (performance.now() < end);
      }, 0);
    }, 100 + i * 60);
    await page.waitForTimeout(900);
    assert.ok((await screen()).includes('</meiner>'), `round ${i + 1} shows the end`);
  }
});
await step('somebody who looks in and leaves at once still finds the end afterwards', async () => {
  for (const ms of [0, 5, 20, 40, 90]) {
    await page.evaluate(async (wait) => {
      const go = (name) => [...document.querySelectorAll('[role=radio]')].find((b) => b.textContent.trim() === name).click();
      for (const name of ['Skills', 'Sitzungen', 'Skills', 'Sitzungen']) {
        go(name);
        await new Promise((r) => setTimeout(r, wait));
      }
    }, ms);
    await page.waitForTimeout(900);
    assert.ok((await screen()).includes('</meiner>'), `after ${ms} ms the end is in sight`);
  }
});
await step('who scrolls up stays there while more arrives, and follows again from the end', async () => {
  const say = (text) => page.evaluate(async (x) => window.home.call('tabWrite', (await window.home.call('agents')).value.tabs[0].id, `${x}\r`), text);
  const middle = async () => {
    const b = await page.locator('.xterm').first().boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  };
  // One after the other: the agent of this test answers several at once in any order.
  for (let i = 0; i < 12; i++) {
    await say(`lang ${i}`);
    await shows(`GEHÖRT <lang ${i}>`);
  }
  await middle();
  await page.mouse.wheel(0, -400);
  await until(async () => !(await screen()).includes('GEHÖRT <lang 11>'), 'scrolled up');
  await page.waitForTimeout(200);
  const there = await screen();
  await say('kommt dazu');
  await page.waitForTimeout(600);
  assert.equal(await screen(), there, 'it stays where the person looks');
  await page.getByRole('radio', { name: 'Skills' }).click();
  await page.locator('.skl', { hasText: 'meiner' }).waitFor();
  await page.getByRole('radio', { name: 'Sitzungen' }).click();
  await page.waitForTimeout(700);
  assert.ok(!(await screen()).includes('GEHÖRT <kommt dazu>'), 'also after coming back');
  await middle();
  // The terminal learns of its new length with the first turn of the wheel.
  await page.mouse.wheel(0, 4000);
  await page.waitForTimeout(200);
  await page.mouse.wheel(0, 4000);
  await shows('GEHÖRT <kommt dazu>');
  await page.waitForTimeout(200);
  await say('und weiter');
  await shows('GEHÖRT <und weiter>');
  // Later steps look for this one.
  await say('</meiner>');
  await shows('GEHÖRT <</meiner>>');
});
await step('rights and other programs', async () => {
  await settings('Agenten');
  await page.locator('.rw', { hasText: 'Claude Code' }).getByRole('button', { name: 'Was er darf' }).click();
  await page.locator('.rights').getByRole('radio', { name: 'Nur lesen' }).click();
  await until(async () => (await state()).access.find((a) => a.id === 'claude').write === 'nie', 'read only');
  await page.locator('.rw', { hasText: 'Cursor' }).getByRole('button', { name: 'Verbinden' }).click();
  await btn('Gut').click();
  assert.ok(JSON.parse(readFileSync(join(user, '.cursor/mcp.json'), 'utf8')).mcpServers['backsaide-home'].headers.Authorization.startsWith('Bearer bsh_'));
  await btn('Zugang anlegen').click();
  await page.locator('.dlg.small input').fill('Mein Programm');
  await page.locator('.dlg.small').getByRole('button', { name: 'Zugang anlegen' }).click();
  await btn('Gut').click();
  const clip = await app.evaluate(({ clipboard }) => clipboard.readText());
  assert.match(clip, /Bearer bsh_/);
  const key = /bsh_[\w-]+/.exec(clip)[0];
  const seen = await page.evaluate(() => [document.documentElement.outerHTML, JSON.stringify(localStorage), JSON.stringify(sessionStorage), document.cookie].join('\n'));
  assert.ok(!seen.includes(key), 'the page never had the key');
  await esc();
});
await step('every page of the agents can be read in every style, and nothing runs over the edge', async () => {
  const bad = [];
  const look = async (name) => {
    await picture(name);
    bad.push(...(await styles()));
    await picture(`${name}-dunkel`);
    await page.evaluate(() => window.home.call('setAppearance', { theme: 'hell', colour: 'petrol' }));
    // Below the pages stand the approvals and the status bar: nothing may lie over them.
    bad.push(...(await page.evaluate((n) => {
      const ag = document.querySelector('.ag');
      const wide = [...document.querySelectorAll('.ag, .ag > .res, .pop, .pc, .db')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${n}: ${e.className} is too wide`);
      return ag && ag.scrollHeight > ag.clientHeight + 1 ? [`${n}: runs over the edge`, ...wide] : wide;
    }, name)));
  };
  for (const name of ['Aufgaben', 'Heute', 'Skills', 'Sitzungen']) {
    await page.getByRole('radio', { name, exact: true }).click();
    await page.waitForTimeout(300);
    await look(name.toLowerCase());
  }
  await page.evaluate(() => window.home.call('agentAccess', 'claude', { write: 'klick' }));
  await type('schreib');
  await page.locator('.appr').getByRole('button', { name: 'Ansehen' }).click();
  await page.locator('.dif').waitFor();
  await look('freigabe');
  await page.locator('.appl').getByRole('button', { name: 'Ablehnen' }).click();
  await settings('Agenten');
  await page.locator('.rw', { hasText: 'Claude Code' }).getByRole('button', { name: 'Was er darf' }).click();
  await look('einstellungen');
  await esc();
  await page.getByRole('radio', { name: 'Aufgaben' }).click();
  await page.getByRole('button', { name: 'Neue Aufgabe' }).click();
  await look('neue-aufgabe');
  await esc();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(700, 520));
  await page.getByRole('radio', { name: 'Sitzungen' }).click();
  await page.waitForTimeout(300);
  await picture('schmal');
  assert.ok((await page.locator('.term').first().boundingBox()).height > 60, 'the terminal keeps some room');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1360, 860));
  assert.deepEqual([...new Set(bad)], []);
});
await step('locked, nothing of the agents is on the screen', async () => {
  await page.evaluate(() => window.home.call('setPassword', '', 'geheim'));
  await btn('Sperren').click();
  await page.locator('input[type=password]').waitFor();
  assert.equal(await page.locator('.xterm').count(), 0);
  assert.equal((await page.evaluate(() => window.home.call('agents'))).code, 'locked');
  await page.locator('input[type=password]').fill('geheim');
  await page.keyboard.press('Enter');
  await page.locator('.app').waitFor();
  await page.getByRole('radio', { name: 'Sitzungen' }).click();
  await shows('</meiner>');
});
await step('after a new start the conversation can go on', async () => {
  await page.evaluate(() => window.home.call('setPassword', 'geheim', null));
  await quit();
  await launch(undefined, env);
  await page.locator('.nc').first().waitFor();
  await page.keyboard.press('ControlOrMeta+j');
  await page.getByText('Dieses Gespräch ist von letztem Mal.').waitFor();
  await btn('Fortsetzen').click();
  await shows('WIEDER DA');
});
await finish();
