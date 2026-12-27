import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export const LANGUAGES = ['de', 'en', 'fr', 'es'] as const;
export type Language = (typeof LANGUAGES)[number];
const known = (v: string): Language | null => LANGUAGES.find((l) => l === v) ?? null;

/** The choice lies in a file of its own: it is needed before anything else is read. */
const fileIn = (dir: string): string => join(dir, 'home', 'sprache.txt');

export function chosen(dir: string): Language | null {
  try {
    return known(readFileSync(fileIn(dir), 'utf8').trim());
  } catch {
    return null;
  }
}

/** What the person chose, else the first language of the system this program speaks, else English. */
export function languageFor(dir: string, system: readonly string[]): Language {
  return chosen(dir) ?? system.map((l) => known(l.slice(0, 2).toLowerCase())).find((l) => l !== null) ?? 'en';
}

/** Kept from the first start on. Whoever had the program before it knew other languages goes on in German. */
export function firstLanguage(dir: string, system: readonly string[]): Language {
  const there = chosen(dir);
  if (there) return there;
  const l = existsSync(join(dir, 'home', 'einstellungen.json')) ? 'de' : languageFor(dir, system);
  try {
    mkdirSync(dirname(fileIn(dir)), { recursive: true });
    writeFileSync(fileIn(dir), l);
  } catch {
    // Asked again at the next start.
  }
  return l;
}

export async function choose(dir: string, l: string): Promise<boolean> {
  if (!known(l)) return false;
  await mkdir(dirname(fileIn(dir)), { recursive: true });
  await writeFile(fileIn(dir), l);
  return true;
}
