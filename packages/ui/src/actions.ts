import { desk } from './bridge.js';
import type { ReadActions } from './read.js';
import { store } from './store.js';

/** What a click inside a note does. */
export const actions = (source: string): ReadActions => ({
  source,
  link: (target, sub) => store.run(() => store.follow(target, sub, source)),
  web: (url) => store.run(() => desk('openLink', url)),
  file: (path) => store.run(() => desk('openFile', path)),
  tag: (tag) => store.show({ t: 'notes', q: `tag:#${tag}` }),
});
