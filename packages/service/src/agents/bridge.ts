/**
 * The program inside the extension for Claude Desktop. It runs in the Node of Claude Desktop, reads one message per line,
 * hands it to backsAIde Home on this computer and writes the answer back. It has no parts from elsewhere.
 */
export const BRIDGE = String.raw`'use strict';
const url = process.env.BACKSAIDE_HOME_URL;
const key = process.env.BACKSAIDE_HOME_KEY;
const write = (text) => process.stdout.write(text.replace(/[\r\n]+/g, ' ') + '\n');
const failed = (id, message) => id !== undefined && id !== null && write(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message } }));

async function pass(line) {
  let id;
  try {
    id = JSON.parse(line).id;
  } catch {
    return;
  }
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + key }, body: line });
    const text = await r.text();
    if (r.status === 401) return failed(id, 'Der Schlüssel gilt nicht mehr. Bitte in backsAIde Home unter Einstellungen, Agenten neu verbinden.');
    if ((r.headers.get('content-type') || '').includes('text/event-stream')) {
      for (const l of text.split(/\r?\n/)) if (l.startsWith('data:') && l.slice(5).trim()) write(l.slice(5).trim());
    } else if (text.trim().startsWith('{')) write(text);
    else if (!r.ok) failed(id, 'backsAIde Home antwortet mit ' + r.status + '.');
  } catch {
    failed(id, 'backsAIde Home läuft nicht. Bitte zuerst starten.');
  }
}

let rest = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  rest += d;
  const lines = rest.split('\n');
  rest = lines.pop();
  for (const l of lines) if (l.trim()) void pass(l);
});
process.stdin.on('end', () => setTimeout(() => process.exit(0), 200));
`;
