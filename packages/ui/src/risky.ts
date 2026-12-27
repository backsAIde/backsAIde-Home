/**
 * Functions that take something away or send it out: spoken, they wait for a second word. They stand here by their names,
 * which are exchanged with the language like all others. A test looks that no such function is missing.
 */
export const RISKY = new Set(['In den Papierkorb', 'Umbenennen', 'Schlagwort umbenennen', 'In anderen Ordner verschieben', 'Drucken oder als PDF speichern', 'Als E-Mail senden', 'Antworten', 'Allen antworten', 'E-Mail weiterleiten', 'E-Mail als Notiz ablegen', 'E-Mail drucken oder als PDF speichern', 'Sperren']);
export const risky = (name: string): boolean => RISKY.has(name);
