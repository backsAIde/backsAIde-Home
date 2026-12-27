// Signs the list of checksums of a release, so that the program takes its packages for real. The key stays with the maker.
// Usage: node scripts/sign-release.mjs <SHA256SUMS.txt> <private key.pem>   Writes <SHA256SUMS.txt>.sig beside it.
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const [list, keyFile] = process.argv.slice(2);
const key = createPrivateKey(readFileSync(keyFile));
const data = readFileSync(list);
const signature = sign(null, data, key);
// The key in the program has to be the other half of this one.
const inside = /-----BEGIN PUBLIC KEY-----[\s\S]+?-----END PUBLIC KEY-----/.exec(readFileSync(new URL('../packages/service/src/update.ts', import.meta.url), 'utf8'))[0];
if (!verify(null, data, createPublicKey(inside), signature)) throw new Error('This key does not belong to the program.');
writeFileSync(`${list}.sig`, `${signature.toString('base64')}\n`);
console.log(`${list}.sig`);
