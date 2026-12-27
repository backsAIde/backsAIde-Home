import { LANG, type Lang } from './lang.js';

// German puts the word last by itself; elsewhere it has to stand apart, as "send" also ends ordinary sentences.
const WORD: Record<Lang, RegExp> = {
  de: /[\s,.]*(?<!\p{L})(?:absenden|abschicken)[.!]?\s*$/iu,
  en: /(?:^|[.!?,;:])\s*send(?: it)?[.!]?\s*$/i,
  fr: /(?:^|[.!?,;:])\s*(?:envoyer|envoie)[.!]?\s*$/i,
  es: /(?:^|[.!?,;:])\s*(?:enviar|env[ií]a(?:lo)?)[.!]?\s*$/i,
};
/** With one of these in the last sentence the word belongs to it: „Bitte noch nicht absenden“, „Ich muss es morgen abschicken“. */
const PART = /(?<!\p{L})(?:nicht|nie|niemals|kein\p{L}*|ohne|statt|erst|bevor|muss\p{L}*|müss\p{L}*|soll\p{L}*|will|woll\p{L}*|kann|könn\p{L}*|darf|werde\p{L}*|wird|würde\p{L}*|möchte\p{L}*|lass\p{L}*)(?!\p{L})/iu;

/** Whether dictated words end with the wish to send them, and the words without it. */
export function sending(said: string, lang: Lang = LANG): { text: string; send: boolean } {
  const m = WORD[lang].exec(said);
  if (!m) return { text: said, send: false };
  const before = said.slice(0, m.index);
  if (lang === 'de' && !/^\s*[.]/.test(m[0]) && PART.test(before.split(/[.!?]/).at(-1) ?? '')) return { text: said, send: false };
  return { text: before + (/^[.!?]/.exec(m[0])?.[0] ?? ''), send: true };
}
