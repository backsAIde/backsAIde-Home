import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { RISKY } from '../src/risky.js';

const read = (p: string): string => readFileSync(new URL(p, import.meta.url), 'utf8');
const names = [...(read('../src/commands.ts') + read('../src/note-actions.ts') + (read('../src/mail.tsx').split('export function MailView')[0] ?? '')).matchAll(/name: '([^']+)'|settings\('([^']+)'/g)].map((m) => m[1] ?? m[2] ?? '');

test('every function that takes away or sends asks first when it is spoken', () => {
  const takes = names.filter((n) => /papierkorb$|senden|beenden|abschalten|löschen|entfernen|sperren|umbenennen|weiterleiten|antworten|verschieben|ablegen|drucken|leeren/i.test(n));
  assert.ok(takes.length > 5);
  for (const n of takes) assert.ok(RISKY.has(n), n);
  for (const n of RISKY) assert.ok(names.includes(n), `${n} is a function`);
});
test('in every language these names are there and differ from all others', () => {
  for (const l of ['en', 'fr', 'es']) {
    const d = JSON.parse(read(`../../i18n/${l}.json`)) as Record<string, string | null>;
    const own = new Map<string, string>();
    for (const n of new Set(names)) {
      const x = d[n] ?? n;
      assert.ok(!own.has(x), `${l}: „${x}“ stands for ${own.get(x)} and ${n}`);
      own.set(x, n);
    }
    for (const n of RISKY) assert.ok(d[n], `${l}: ${n}`);
  }
});
