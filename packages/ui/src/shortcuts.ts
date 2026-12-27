import { agents } from './agent-store.js';
import { on } from './bridge.js';
import { commands } from './commands.js';
import { mail } from './mail-store.js';
import { MAX_SIZE, MIN_SIZE } from './settings.js';
import { store } from './store.js';
import { MAC } from './system.js';
import { dictate, talk } from './talk.js';
import { speak } from './voice.js';

/** These names stand in the menus and are exchanged with the language, so patterns are made from them. */
const CTRL = 'Strg ';
const [BACK, FORTH] = MAC ? [CTRL + 'Alt ArrowLeft', CTRL + 'Alt ArrowRight'] : ['Alt ArrowLeft', 'Alt ArrowRight'];
const CONVERSATION = new RegExp(`^${CTRL}([1-9])$`);
const OURS = new RegExp(`^(?:${CTRL}|Alt|F\\d|Escape$|Delete$)`);
const EVEN_THERE = (name: string): boolean => name === 'Strg Komma' || name === 'F8' || name === 'F9' || CONVERSATION.test(name);

/** The name of a key press as it stands in the menus, for example „Strg N“. */
export function keyName(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): string {
  const key = e.key === ',' ? 'Komma' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  // Plus needs Shift on some keyboards; there it is part of the sign itself.
  const shift = e.shiftKey && (e.key.length > 1 || /\p{L}/u.test(e.key));
  return `${e.ctrlKey || e.metaKey ? CTRL : ''}${e.altKey ? 'Alt ' : ''}${shift ? 'Umschalt ' : ''}${key}`;
}

/** Opens the search, or puts the cursor there when it is on the screen already. */
export function search(): void {
  if (store.covered && store.overlay?.t !== 'notes') return store.show({ t: 'notes', q: '' });
  if (!store.covered && store.overlay) store.show(null);
  into('.ov.notes input');
}
function into(box: string): void {
  const el = document.querySelector<HTMLInputElement>(box);
  el?.focus();
  el?.select();
}

const size = (step: number): void => {
  const now = store.home?.settings.appearance.noteSize ?? 16;
  store.setAppearance({ noteSize: step === 0 ? 16 : Math.max(MIN_SIZE, Math.min(MAX_SIZE, now + step)) });
};

const always: Record<string, () => void> = {
  'Strg K': search,
  'Strg Umschalt F': search,
  'Strg O': () => (store.covered ? store.show({ t: 'notes', q: '' }) : search()),
  'Strg Komma': () => store.show({ t: 'settings', at: 'ordner' }),
  'Strg +': () => size(1),
  'Strg -': () => size(-1),
  'Strg 0': () => size(0),
  F8: () => store.run(talk),
  F9: () => dictate(),
};
/** From one conversation to the next, in the order of the tabs. */
const turn = (name: string): (() => void) | undefined => {
  const t = store.agent ? agents.s?.tabs[Number(CONVERSATION.exec(name)?.[1] ?? 0) - 1] : undefined;
  return t && (() => agents.go(t.id));
};
const free: Record<string, () => void> = {
  // On a Mac Alt with an arrow goes from word to word.
  [BACK]: () => store.run(() => store.go('back')),
  [FORTH]: () => store.run(() => store.go('forth')),
  'Strg S': () => store.run(async () => (await store.note?.flush()) !== false && store.say('Gespeichert. backsAIde Home macht das auch von selbst.')),
};
/** Work on the open note waits while something lies over it. */
const OVER = new Set(['Strg N', 'Strg D', 'Strg G', 'Strg M', 'Strg Umschalt M', 'Strg J']);

/** Keys of an open mail that would mean something else while text is typed. */
function mailKey(name: string, e: KeyboardEvent): (() => void) | undefined {
  if (mail.writing || !mail.open || (e.target instanceof HTMLElement && e.target.closest('input, textarea, .menu'))) return undefined;
  if (name === 'Escape') return () => mail.back();
  return name === 'Delete' ? () => store.run(() => mail.trash(mail.chosen)) : undefined;
}

function onKey(e: KeyboardEvent): void {
  if (e.isComposing || e.getModifierState('AltGraph')) return;
  const name = keyName(e);
  if (!OURS.test(name)) return;
  const h = store.home;
  if (!h || h.locked || !h.vault || store.question || store.choice || store.recovery !== null) return;
  // Here the keys are being chosen.
  if (e.target instanceof Element && e.target.closest('[data-keys]')) return;
  // Inside a terminal the keys belong to the agent.
  if (e.target instanceof Element && e.target.closest('.term') && !EVEN_THERE(name)) return;
  // In the tree they mean what is chosen there.
  if ((name === 'F2' || name === 'Delete' || name === 'Umschalt F10') && e.target instanceof Element && e.target.closest('.tree')) return;
  let run = always[name] ?? turn(name);
  if (store.mail && !store.overlay) run ??= mailKey(name, e);
  if (!store.overlay || OVER.has(name)) run ??= free[name] ?? commands().find((c) => c.keys === name)?.run;
  if (!run && name === 'Strg F' && !store.note) run = store.mail && !store.overlay ? () => into('.ov.mails input') : search;
  if (!run) return;
  e.preventDefault();
  e.stopPropagation();
  run();
}

export function listen(): void {
  on('voice', () => {
    if (store.home?.locked === false && store.home.vault && !store.question && store.overlay?.t !== 'voice') store.run(speak);
  });
  window.addEventListener('keydown', onKey, true);
  // A file dropped beside the text must not replace the page.
  for (const type of ['dragover', 'drop'] as const)
    window.addEventListener(type, (e) => {
      if (!(e.target instanceof Element && e.target.closest('.cm-editor')) && !e.defaultPrevented) {
        e.preventDefault();
        if (e.dataTransfer && type === 'dragover') e.dataTransfer.dropEffect = 'none';
      }
    });
}
