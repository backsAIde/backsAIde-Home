export const LANGS = ['de', 'en', 'fr', 'es'] as const;
export type Lang = (typeof LANGS)[number];
/** Exchanged when the program is built for another language, like every text. See scripts/i18n.mjs. */
export const REGION: string = 'de-DE';
export const LANG = REGION.slice(0, 2) as Lang;
