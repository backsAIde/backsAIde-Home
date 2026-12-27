import { call } from './bridge.js';
import { store } from './store.js';

/** Asks for the address of a page and keeps the page as a note. */
export async function clipAsk(): Promise<void> {
  const address = await store.ask({ title: 'Webseite sammeln', text: 'Die Seite und ihre Bilder werden einmal geladen und als Notiz abgelegt.', label: 'Adresse', ok: 'Sammeln' });
  if (!address?.trim()) return;
  store.say('Die Seite wird geladen …');
  const path = await call('clip', address);
  await store.open(path);
  store.say('Gesammelt.');
}
