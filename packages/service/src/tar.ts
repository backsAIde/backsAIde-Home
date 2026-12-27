/** One file of an archive. A link to another file in the archive comes with what that file holds. */
export interface TarFile {
  path: string;
  data: Uint8Array;
}

const text = (b: Uint8Array): string => {
  const end = b.indexOf(0);
  return new TextDecoder().decode(end < 0 ? b : b.subarray(0, end));
};

/** The files of a tar archive as the release pages offer them. Links are followed only inside the folder they lie in. */
export function untar(tar: Uint8Array): TarFile[] {
  const files = new Map<string, Uint8Array>();
  const links = new Map<string, string>();
  let long = '';
  for (let at = 0; at + 512 <= tar.length; ) {
    const head = tar.subarray(at, at + 512);
    if (head.every((b) => b === 0)) break;
    const size = parseInt(text(head.subarray(124, 136)).trim(), 8) || 0;
    const kind = String.fromCharCode(head[156] ?? 0);
    const data = tar.subarray(at + 512, at + 512 + size);
    if (data.length !== size) throw new Error('archive cut off');
    at += 512 + Math.ceil(size / 512) * 512;
    if (kind === 'L') {
      long = text(data);
      continue;
    }
    if (kind === 'x') {
      long = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(new TextDecoder().decode(data))?.[1] ?? '';
      continue;
    }
    const front = text(head.subarray(345, 500));
    const path = (long || (front && text(head.subarray(257, 263)) === 'ustar' ? front + '/' : '') + text(head.subarray(0, 100))).replace(/^\.\//, '');
    long = '';
    if (kind === '0' || kind === '\0') files.set(path, data);
    else if (kind === '2') links.set(path, text(head.subarray(157, 257)));
  }
  for (const [path, first] of links) {
    const dir = path.slice(0, path.lastIndexOf('/') + 1);
    let to = first;
    for (let i = 0; i < 5 && links.has(dir + to); i++) to = links.get(dir + to) ?? '';
    const data = to.includes('/') ? undefined : files.get(dir + to);
    if (data) files.set(path, data);
  }
  return [...files].map(([path, data]) => ({ path, data }));
}
