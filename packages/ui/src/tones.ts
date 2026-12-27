/** The tones of a colour style, made from one colour. The hue stays; the lightness goes where text can be read. */
export interface Tones {
  /** Buttons, marks and lines. */
  ac: string;
  /** Ground of what is chosen. */
  acs: string;
  acs2: string;
  /** Text on those grounds. */
  act: string;
}

/** Ready colours besides the five that are written out in the style sheet. */
export const MADE = { lila: '#7d4fc4', rot: '#c2413b', rosa: '#c2437f', tuerkis: '#1a8f7a', gelb: '#b58a00', himmel: '#2f8fd0' } as const;

type Three = [number, number, number];

const linear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gamma = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const parts = (hex: string): Three => [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255)) as Three;

/** Relative brightness as the rules for readable text count it. */
const light = (hex: string): number => {
  const [r, g, b] = parts(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string): number => {
  const [x, y] = [light(a), light(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

/** Oklab after Björn Ottosson: equal steps look equally far apart. Returns chroma and hue. */
function hueOf(hex: string): { c: number; h: number } {
  const [r, g, b] = parts(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { c: Math.hypot(x, y), h: Math.atan2(y, x) };
}

function rgb(L: number, c: number, h: number): Three {
  const [x, y] = [c * Math.cos(h), c * Math.sin(h)];
  const l = (L + 0.3963377774 * x + 0.2158037573 * y) ** 3;
  const m = (L - 0.1055613458 * x - 0.0638541728 * y) ** 3;
  const s = (L - 0.0894841775 * x - 1.291485548 * y) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

/** A colour the screen can show: what is too strong for this lightness loses strength, not its hue. */
function hex(L: number, c: number, h: number): string {
  let v = rgb(L, c, h);
  for (let k = c; k > 0.001 && v.some((x) => x < -0.0005 || x > 1.0005); ) v = rgb(L, (k *= 0.94), h);
  return `#${v.map((x) => Math.round(gamma(Math.min(1, Math.max(0, x))) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** Grounds the colour has to stand on: the page, and the lighter one of windows that lie above it. */
const GROUND = { light: ['#ffffff', '#f1f1f3'], dark: ['#1a1a1e', '#33333b'] } as const;
const READ = 4.6;

export function tones(colour: string, dark: boolean): Tones {
  const { c, h } = hueOf(colour);
  const strong = Math.min(c, 0.19);
  // The grounds are as light as those of the ready styles, so that grey text on them stays readable too.
  const acs = dark ? hex(0.27, Math.min(c, 0.035), h) : hex(0.955, Math.min(c, 0.02), h);
  const acs2 = dark ? hex(0.345, Math.min(c, 0.05), h) : hex(0.895, Math.min(c, 0.045), h);
  const step = dark ? 0.005 : -0.005;
  const until = (from: number, grounds: readonly string[]): string => {
    let L = from;
    let out = hex(L, strong, h);
    while (L > 0.05 && L < 0.99 && grounds.some((g) => contrast(out, g) < READ)) out = hex((L += step), strong, h);
    return out;
  };
  const ground = GROUND[dark ? 'dark' : 'light'];
  return { ac: until(dark ? 0.68 : 0.6, [...ground, acs, dark ? '#0e0e12' : '#ffffff']), acs, acs2, act: until(dark ? 0.82 : 0.46, [acs, acs2]) };
}

/** Puts a colour style on the page. The five of the style sheet need nothing but their name. */
export function wear(root: HTMLElement, name: string, own: string, dark: boolean): void {
  root.dataset.c = name;
  const base = name === 'eigen' ? own : (MADE as Record<string, string | undefined>)[name];
  const t = base ? tones(base, dark) : null;
  for (const k of ['ac', 'acs', 'acs2', 'act'] as const) {
    if (t) root.style.setProperty(`--${k}`, t[k]);
    else root.style.removeProperty(`--${k}`);
  }
}

/** The hue of a colour in degrees, for the slider. */
export function hueDegrees(colour: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16)) as Three;
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  if (max === min) return 0;
  const h = max === r ? (g - b) / (max - min) : max === g ? 2 + (b - r) / (max - min) : 4 + (r - g) / (max - min);
  return Math.round(h * 60 + 360) % 360;
}
/** A clear colour of that hue. */
export function fromHue(h: number): string {
  const at = (n: number): string => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (0.5 - 0.3 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${at(0)}${at(8)}${at(4)}`;
}
