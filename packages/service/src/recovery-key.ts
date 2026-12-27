import { createHash, randomBytes } from 'node:crypto';
import { HomeError } from './errors.js';

/** Letters and digits that cannot be mistaken for each other on paper (no I, L, O, U). */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 160 bits of chance, 20 bits check: nine groups of four characters. */
const BYTES = 20;

const check = (raw: Uint8Array): number => createHash('sha256').update('backsaide-home:recovery:').update(raw).digest().readUIntBE(0, 3) >>> 4;

export function newRecoveryKey(): string {
  const raw = randomBytes(BYTES);
  let bits = (BigInt(`0x${raw.toString('hex')}`) << 20n) | BigInt(check(raw));
  let s = '';
  for (let i = 0; i < 36; i++) {
    s = (ALPHABET[Number(bits & 31n)] as string) + s;
    bits >>= 5n;
  }
  return s.replace(/(.{4})(?=.)/g, '$1-');
}

/** The key's bytes; a typing error is noticed at once. */
export function readRecoveryKey(typed: string): Buffer {
  const s = typed.toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
  const bad = (): never => {
    throw new HomeError('backup_key', 'Der Wiederherstellungsschlüssel stimmt nicht. Bitte noch einmal genau abtippen.');
  };
  if (s.length !== 36) bad();
  let bits = 0n;
  for (const c of s) {
    const v = ALPHABET.indexOf(c);
    if (v < 0) bad();
    bits = (bits << 5n) | BigInt(v);
  }
  const raw = Buffer.from((bits >> 20n).toString(16).padStart(BYTES * 2, '0'), 'hex');
  if (check(raw) !== Number(bits & 0xfffffn)) bad();
  return raw;
}
