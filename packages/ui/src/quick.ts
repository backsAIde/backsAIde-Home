import type { QuickBridge, QuickLook } from '@backsaide/desktop';
import { clock, record, refused, samples, type Recording } from './record.js';
import { wear } from './tones.js';

/** The page of the small window. No framework: it has one field and is there at once. */
declare global {
  interface Window {
    quick: QuickBridge;
  }
}

const get = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const [form, text, task, said, voice] = [get<HTMLFormElement>('f'), get<HTMLTextAreaElement>('t'), get<HTMLInputElement>('a'), get('m'), get<HTMLButtonElement>('v')];

const say = (s: string, bad = false): void => {
  said.textContent = s;
  said.className = bad ? 'wa' : '';
};
let place = '';

function look(l: QuickLook): void {
  seen = true;
  document.documentElement.dataset.t = l.t;
  wear(document.documentElement, l.c, l.o, l.t === 'dark');
  place = l.z === 'neu' ? 'Wird eine eigene Notiz.' : 'Kommt in die Notiz von heute.';
  say(place);
  voice.hidden = !l.v;
  text.focus();
}

async function save(): Promise<void> {
  const r = await window.quick.save(text.value, task.checked);
  if (r.ok) {
    text.value = '';
    task.checked = false;
    return;
  }
  say(r.message, true);
}

let rec: Recording | null = null;
let seen = true;
function rest(): void {
  rec = null;
  voice.textContent = 'Sprechen';
  voice.disabled = false;
}

/** What was said goes where the cursor is; saved is only what the person then saves. */
async function speak(): Promise<void> {
  if (rec) return rec.stop();
  voice.disabled = true;
  try {
    const r = await record(
      (s) => (voice.textContent = `Fertig ${clock(s)}`),
      (b) => void understand(b),
    );
    if (!seen) return (r.drop(), rest());
    rec = r;
    voice.disabled = false;
    say('Sprich einfach.');
  } catch (e) {
    rest();
    say(refused(e) ?? 'Das Mikrofon ging nicht an.', true);
  }
}
async function understand(b: Blob): Promise<void> {
  voice.disabled = true;
  voice.textContent = 'Schreibt …';
  const r = await samples(b).then(window.quick.speech, () => null);
  rest();
  if (!r?.ok) return say(r?.message ?? 'Die Aufnahme ließ sich nicht lesen.', true);
  if (!r.value) return say('Es war nichts zu verstehen.', true);
  const at = text.selectionStart;
  const gap = at > 0 && !/\s/.test(text.value.charAt(at - 1)) ? ' ' : '';
  text.setRangeText(gap + r.value, at, text.selectionEnd, 'end');
  say(place);
  text.focus();
}
voice.addEventListener('click', () => void speak());
// Out of sight the microphone is off. The program tells it: the page itself does not always notice that it is hidden.
window.quick.hidden(() => {
  seen = false;
  if (!rec) return;
  rec.drop();
  rest();
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  void save();
});
get('x').addEventListener('click', () => window.quick.close());
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.quick.close();
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    void save();
  }
});
window.quick.shown(look);
const q = new URLSearchParams(location.search);
look({ t: q.get('t') === 'dark' ? 'dark' : 'light', c: q.get('c') ?? 'petrol', o: q.get('o') ?? '', z: q.get('z') ?? 'tag', v: q.has('v') });
