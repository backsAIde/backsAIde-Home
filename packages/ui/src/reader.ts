import type { ReaderBridge } from '@backsaide/desktop';
import Defuddle from 'defuddle/full';
import * as pdfjs from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api.js';
import start, { type Tess, type TessApi } from './tesseract.js';

/**
 * The page of a hidden window. It gets the bytes of one picture or PDF and gives back its text. Files from strangers
 * are taken apart here and nowhere else: this page has no access to notes, files or the internet.
 */
declare global {
  interface Window {
    reader: ReaderBridge;
  }
}

pdfjs.GlobalWorkerOptions.workerSrc = 'pdf.worker.js';

/** More pages are not looked at. Pages without text of their own are pictures, which take a second or two each. */
const MAX_PAGES = 500;
const MAX_SCANS = 60;
/** Below this a page of a PDF counts as a picture. */
const FEW = 24;
const MAX_PIXELS = 12_000_000;
/** Words the recognition is less sure of are mostly patterns in photos. */
const SURE = 45;

let engine: Promise<{ m: Tess; api: TessApi }> | null = null;
const bytesOf = async (name: string): Promise<Uint8Array> => new Uint8Array(await (await fetch(name)).arrayBuffer());

function recogniser(): Promise<{ m: Tess; api: TessApi }> {
  engine ??= (async () => {
    const m = await start({ wasmBinary: await bytesOf('tesseract.wasm'), print: () => undefined, printErr: () => undefined });
    for (const l of ['deu', 'eng']) m.FS.writeFile(`./${l}.traineddata`, await bytesOf(`${l}.traineddata`));
    const api = new m.TessBaseAPI();
    if (api.Init(null, 'deu+eng', 1) !== 0) throw new Error('recognition did not start');
    return { m, api };
  })();
  return engine;
}

/** A screenshot or a drawn page has one ground of the same grey; a photo has none. */
function clean(g: Uint8Array): boolean {
  const count = new Uint32Array(256);
  for (const v of g) count[v] = (count[v] ?? 0) + 1;
  return Math.max(...count) > g.length * 0.3;
}

/** Mean of the square around each point, by sums over the rows and columns before it. */
function blurred(g: Uint8Array, w: number, h: number, r: number): Float32Array {
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++)
    for (let x = 0, row = 0; x < w; x++) {
      row += g[y * w + x] ?? 0;
      sum[(y + 1) * (w + 1) + x + 1] = (sum[y * (w + 1) + x + 1] ?? 0) + row;
    }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const [t, b] = [Math.max(0, y - r) * (w + 1), Math.min(h, y + r + 1) * (w + 1)];
    for (let x = 0; x < w; x++) {
      const [a, z] = [Math.max(0, x - r), Math.min(w, x + r + 1)];
      out[y * w + x] = ((sum[b + z] ?? 0) - (sum[t + z] ?? 0) - (sum[b + a] ?? 0) + (sum[t + a] ?? 0)) / (((b - t) / (w + 1)) * (z - a));
    }
  }
  return out;
}

/** Takes shadows and grain out of a photo: what is about as bright as what lies around it becomes white. */
function even(g: Uint8Array, w: number, h: number): void {
  const ground = blurred(g, w, h, Math.round(Math.max(w, h) / 50));
  const soft = blurred(g, w, h, 1);
  for (let i = 0; i < g.length; i++) g[i] = Math.max(0, Math.min(255, (((soft[i] ?? 0) / Math.max(1, ground[i] ?? 1) - 0.5) / 0.4) * 255));
}

/** The words of a picture, line by line. */
async function recognise(c: OffscreenCanvas): Promise<string> {
  const { m, api } = await recogniser();
  const { width, height } = c;
  const { data } = pen(c).getImageData(0, 0, width, height);
  // Grey in the plainest format there is: nothing of the original file reaches the recognition.
  const head = new TextEncoder().encode(`P5\n${width} ${height}\n255\n`);
  const pgm = new Uint8Array(head.length + width * height);
  pgm.set(head);
  const grey = pgm.subarray(head.length);
  for (let i = 0, o = 0; i < data.length; i += 4, o++) grey[o] = ((data[i] ?? 0) * 77 + (data[i + 1] ?? 0) * 150 + (data[i + 2] ?? 0) * 29) >> 8;
  if (!clean(grey)) even(grey, width, height);
  m.FS.writeFile('/input', pgm);
  if (api.SetImageFile(1, 0) === 1) return '';
  api.FindLines();
  const lean = api.GetGradient();
  if (Math.abs(lean) > 0.005) api.SetImageFile(1, lean);
  api.Recognize(null);
  const lines: string[] = [];
  let last = '';
  for (const row of api.GetTSVText(0).split('\n')) {
    const f = row.split('\t');
    const word = f[11]?.trim();
    if (f[0] !== '5' || !word || Number(f[10]) < SURE) continue;
    const line = f.slice(1, 5).join();
    if (line === last) lines.push(`${lines.pop() ?? ''} ${word}`);
    else lines.push(word);
    last = line;
  }
  return lines.join('\n');
}

const pen = (c: OffscreenCanvas): OffscreenCanvasRenderingContext2D => {
  const p = c.getContext('2d', { willReadFrequently: true });
  if (!p) throw new Error('no canvas');
  return p;
};
/** White paper of this size, for something of w by h that is drawn in a size at which letters are readable. */
function paper(w: number, h: number, scale: number): { c: OffscreenCanvas; k: number } {
  const k = Math.min(scale, Math.sqrt(MAX_PIXELS / (w * h)));
  const c = new OffscreenCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
  const p = pen(c);
  p.fillStyle = '#fff';
  p.fillRect(0, 0, c.width, c.height);
  return { c, k };
}

async function picture(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const b = await createImageBitmap(new Blob([bytes]));
  try {
    if (b.width < 40 || b.height < 16) return '';
    // Letters of a screenshot are small.
    const { c } = paper(b.width, b.height, Math.max(b.width, b.height) < 1800 ? 2 : 1);
    const p = pen(c);
    p.imageSmoothingQuality = 'high';
    p.drawImage(b, 0, 0, c.width, c.height);
    return await recognise(c);
  } finally {
    b.close();
  }
}

/** Page by page, parted by form feeds. */
async function pdf(bytes: Uint8Array): Promise<string> {
  const task = pdfjs.getDocument({ data: bytes, stopAtErrors: false, useSystemFonts: true, wasmUrl: new URL('wasm/', location.href).href });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    let scans = 0;
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
      const page = await doc.getPage(n);
      const items = (await page.getTextContent()).items.filter((i): i is TextItem => 'str' in i);
      let text = items.map((i) => i.str + (i.hasEOL ? '\n' : '')).join('');
      if (text.trim().length < FEW && scans < MAX_SCANS) {
        scans++;
        const v = page.getViewport({ scale: 1 });
        const { c, k } = paper(v.width, v.height, 2200 / Math.max(v.width, v.height));
        await page.render({ canvas: null, canvasContext: pen(c) as unknown as CanvasRenderingContext2D, viewport: page.getViewport({ scale: k }) }).promise;
        const seen = await recognise(c);
        if (seen.length > text.trim().length) text = seen;
      }
      pages.push(text.replaceAll('\f', ' ').trimEnd());
      page.cleanup();
    }
    return pages.join('\f');
  } finally {
    await task.destroy();
  }
}

/** A web page as Markdown. It is only taken apart: nothing of it runs, and nothing is loaded. */
function site(bytes: Uint8Array): string {
  const { url, html } = JSON.parse(new TextDecoder().decode(bytes)) as { url: string; html: string };
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // Without it links would be counted from this page.
  const base = doc.createElement('base');
  base.href = url;
  doc.head.prepend(base);
  const r = new Defuddle(doc, { url, markdown: true, useAsync: false }).parse();
  return JSON.stringify({ title: r.title, author: r.author, site: r.site, published: r.published, markdown: r.contentMarkdown ?? r.content });
}

window.reader.work(async (bytes, kind) => {
  if (kind === 'seite') return site(bytes);
  const text = await (kind === 'pdf' ? pdf(bytes) : picture(bytes as Uint8Array<ArrayBuffer>));
  // A word that was parted at the end of a line is one word again.
  return text.normalize('NFC').replace(/(\p{L})[-\u00ad]\n(?=\p{Ll})/gu, '$1');
});
