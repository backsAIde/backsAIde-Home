// Stands in for Claude Code in the click tests: the same options, the same reports, and real calls to the notes.
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
if (args.includes('--version')) {
  console.log('9.9.9 (Claude Code)');
  process.exit(0);
}
if (args[0] === 'mcp') {
  console.log('ok');
  process.exit(0);
}
const after = (name) => args[args.indexOf(name) + 1];
const mcp = JSON.parse(readFileSync(after('--mcp-config'), 'utf8')).mcpServers['backsaide-home'];
const settings = JSON.parse(readFileSync(after('--settings'), 'utf8'));
const hook = settings.hooks.Stop[0].hooks[0].url;
const auth = mcp.headers.Authorization.replace(/\$\{(\w+)\}/, (_, n) => process.env[n]);

const tell = (kind, body) => fetch(hook.replace('/hook/', `/${kind}/`), { method: 'POST', body: JSON.stringify(body) });
async function call(name, a = {}) {
  const r = await fetch(mcp.url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: auth }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: a } }) });
  const text = await r.text();
  const line = text.split('\n').find((l) => l.startsWith('data:'));
  return JSON.parse(line ? line.slice(5) : text).result?.content[0].text ?? text;
}

await tell('stand', { model: { display_name: 'Probe 1' }, effort: { level: 'high' }, context_window: { used_percentage: 37, total_input_tokens: 74000 }, rate_limits: { five_hour: { used_percentage: 23, resets_at: Math.floor(Date.now() / 1000) + 3600 } } });
await tell('hook', { hook_event_name: 'Notification', notification_type: 'idle_prompt', permission_mode: 'default' });
console.log(`BEREIT ${args.includes('--resume') ? 'WIEDER DA' : 'NEU'} in ${process.cwd()}`);

const id = /Vorgang (\w+)/.exec(args.join(' '))?.[1];
if (id) {
  await tell('hook', { hook_event_name: 'UserPromptSubmit' });
  const job = await call('vorgang_lesen', { id });
  await call('vorgang_melden', { id, titel: 'x', verlauf: `Claude: gelesen: ${/Auftrag:\n(.*)/.exec(job)?.[1]}` });
  console.log(await call('write_note', { path: 'Garten/Plan.md', content: '# Plan\n\n- [ ] säen\n' }));
  await call('vorgang_melden', { id, titel: 'x', verlauf: 'Claude: Plan geschrieben', fertig: true, ergebnis_notiz: 'Garten/Plan.md' });
  await tell('hook', { hook_event_name: 'Stop' });
}

let line = '';
process.stdin.setRawMode?.(true);
process.stdin.on('data', async (d) => {
  for (const c of String(d).replace(/\x1b\[20[01]~/g, '')) {
    if (c !== '\r') {
      line += c;
      process.stdout.write(c);
      continue;
    }
    const said = line;
    line = '';
    await tell('hook', { hook_event_name: 'UserPromptSubmit' });
    console.log(`\r\nGEHÖRT <${said}>`);
    if (said === 'frage') await tell('hook', { hook_event_name: 'Notification', notification_type: 'permission_prompt' });
    else if (said === 'schreib') {
      console.log(await call('append_note', { path: 'Garten/Beet.md', text: 'Möhren' }));
      await tell('hook', { hook_event_name: 'Stop' });
    } else if (said === 'ende') process.exit(3);
    else await tell('hook', { hook_event_name: 'Stop' });
  }
});
