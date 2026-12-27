// @ts-expect-error The package has no types; what is used of it is written down below.
import core from 'tesseract.js-core/tesseract-core-simd-lstm.js';

export interface TessApi {
  /** 0 when it went well. 1 as mode: only the newer way of recognition, the only one in this build. */
  Init: (path: null, languages: string, mode: number) => number;
  /** Takes /input. 1 when it could not be read. */
  SetImageFile: (exif: number, angle: number) => number;
  FindLines: () => void;
  /** How much the lines lean, after FindLines. */
  GetGradient: () => number;
  Recognize: (monitor: null) => number;
  /** One row for each word: level, page, block, paragraph, line, word, left, top, width, height, sureness, text. */
  GetTSVText: (page: number) => string;
}
export interface Tess {
  FS: { writeFile: (name: string, data: Uint8Array) => void };
  TessBaseAPI: new () => TessApi;
}

export default core as (o: { wasmBinary: Uint8Array; print: (s: string) => void; printErr: (s: string) => void }) => Promise<Tess>;
