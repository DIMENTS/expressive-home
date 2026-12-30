import { assetName } from '../../files/resolve';
import { mix, type Rgba } from '../legible';
import { ANGLE_UNITS } from './pieces';

// The colours in a value of own CSS, as the check writes it: in every way it may name one, worked out without a page.

export const CLEAR: Rgba = { r: 0, g: 0, b: 0, a: 0 };

/** Every name own CSS may use, but for the two that are no colour of their own. */
export const NAMED: Readonly<Record<string, string>> = Object.freeze({
  black: '000000', white: 'ffffff', red: 'ff0000', green: '008000', blue: '0000ff', yellow: 'ffff00', orange: 'ffa500', purple: '800080', pink: 'ffc0cb', brown: 'a52a2a',
  gray: '808080', grey: '808080', silver: 'c0c0c0', gold: 'ffd700', navy: '000080', teal: '008080', olive: '808000', maroon: '800000', lime: '00ff00', aqua: '00ffff', cyan: '00ffff',
  magenta: 'ff00ff', fuchsia: 'ff00ff', indigo: '4b0082', violet: 'ee82ee', coral: 'ff7f50', salmon: 'fa8072', tomato: 'ff6347', crimson: 'dc143c', khaki: 'f0e68c',
  beige: 'f5f5dc', ivory: 'fffff0', linen: 'faf0e6', lavender: 'e6e6fa', plum: 'dda0dd', orchid: 'da70d6', tan: 'd2b48c', chocolate: 'd2691e', sienna: 'a0522d', peru: 'cd853f',
  wheat: 'f5deb3', snow: 'fffafa', honeydew: 'f0fff0', mintcream: 'f5fffa', azure: 'f0ffff', aliceblue: 'f0f8ff', ghostwhite: 'f8f8ff', whitesmoke: 'f5f5f5', seashell: 'fff5ee',
  oldlace: 'fdf5e6', floralwhite: 'fffaf0', cornsilk: 'fff8dc', lemonchiffon: 'fffacd', darkgreen: '006400', darkblue: '00008b', darkred: '8b0000', darkgray: 'a9a9a9', darkgrey: 'a9a9a9',
  lightgray: 'd3d3d3', lightgrey: 'd3d3d3', dimgray: '696969', dimgrey: '696969', slategray: '708090', slategrey: '708090', steelblue: '4682b4', skyblue: '87ceeb', royalblue: '4169e1',
  midnightblue: '191970', forestgreen: '228b22', seagreen: '2e8b57', limegreen: '32cd32', springgreen: '00ff7f', turquoise: '40e0d0', firebrick: 'b22222', darkorange: 'ff8c00',
  goldenrod: 'daa520', rebeccapurple: '663399', hotpink: 'ff69b4', deeppink: 'ff1493',
});

function hexOf(digits: string): Rgba {
  const full = digits.length <= 4 ? [...digits].map((digit) => digit + digit).join('') : digits;
  const [r = 0, g = 0, b = 0, a = 1] = [0, 2, 4, 6].slice(0, full.length / 2).map((at) => parseInt(full.slice(at, at + 2), 16) / 255);
  return { r, g, b, a };
}

// ----- the spaces a colour can be written in -----

type Three = [number, number, number];
const within = (value: number): number => Math.min(1, Math.max(0, value));
/** Light as it is, to and from what a screen is told. */
const toScreen = (light: number): number => within(light <= 0.0031308 ? 12.92 * light : 1.055 * light ** (1 / 2.4) - 0.055);
const toLight = (screen: number): number => (screen <= 0.04045 ? screen / 12.92 : ((screen + 0.055) / 1.055) ** 2.4);

function fromHsl(hue: number, saturation: number, lightness: number): Three {
  const own = (n: number): number => {
    const k = (n + hue / 30) % 12;
    return lightness - saturation * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [own(0), own(8), own(4)];
}

function fromHwb(hue: number, white: number, black: number): Three {
  if (white + black >= 1) return Array(3).fill(white / (white + black)) as Three;
  return fromHsl(hue, 1, 0.5).map((channel) => channel * (1 - white - black) + white) as Three;
}

function fromLab(lightness: number, a: number, b: number): Three {
  const y = (lightness + 16) / 116;
  const own = (t: number): number => (t > 6 / 29 ? t ** 3 : 3 * (6 / 29) ** 2 * (t - 4 / 29));
  const [X, Y, Z] = [0.9642956 * own(y + a / 500), own(y), 0.8251046 * own(y - b / 200)] as const;
  return [3.1338561 * X - 1.6168667 * Y - 0.4906146 * Z, -0.9787684 * X + 1.9161415 * Y + 0.033454 * Z, 0.0719453 * X - 0.2289914 * Y + 1.4052427 * Z].map(toScreen) as Three;
}

function fromOklab(lightness: number, a: number, b: number): Three {
  const [l, m, s] = [lightness + 0.3963377774 * a + 0.2158037573 * b, lightness - 0.1055613458 * a - 0.0638541728 * b, lightness - 0.0894841775 * a - 1.291485548 * b].map((own) => own ** 3) as Three;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(toScreen) as Three;
}

function toOklab({ r, g, b }: Rgba): Three {
  const [R, G, B] = [r, g, b].map(toLight) as Three;
  const [l, m, s] = [0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B, 0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B, 0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B].map(Math.cbrt) as Three;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

const around = (chroma: number, hue: number): [number, number] => [chroma * Math.cos((hue * Math.PI) / 180), chroma * Math.sin((hue * Math.PI) / 180)];

/** Per way of writing: what a percentage is of in each of its three, `hue` for an angle, and how it comes on the screen. */
const WAYS: Readonly<Record<string, { of: readonly (number | 'hue')[]; read(...own: Three): Three }>> = {
  rgb: { of: [255, 255, 255], read: (r, g, b) => [r / 255, g / 255, b / 255] },
  hsl: { of: ['hue', 100, 100], read: (h, s, l) => fromHsl(h, within(s / 100), within(l / 100)) },
  hwb: { of: ['hue', 100, 100], read: (h, w, b) => fromHwb(h, within(w / 100), within(b / 100)) },
  lab: { of: [100, 125, 125], read: fromLab },
  lch: { of: [100, 150, 'hue'], read: (l, c, h) => fromLab(l, ...around(c, h)) },
  oklab: { of: [1, 0.4, 0.4], read: fromOklab },
  oklch: { of: [1, 0.4, 'hue'], read: (l, c, h) => fromOklab(l, ...around(c, h)) },
};

const wayOf = (name: string): string => name.replace(/^(rgb|hsl)a$/, '$1');

/** A colour that is written with a function; null for what cannot be read. */
function written(name: string, args: string): Rgba | null {
  const way = WAYS[wayOf(name)];
  const parts = args.split(/[\s,/]+/).filter(Boolean);
  if (!way || parts.length < 3) return null;
  const read = (part: string, of: number | 'hue'): number => {
    const [, number, unit] = /^([-+]?[\d.]+(?:e[-+]?\d+)?)(%|[a-z]*)$/i.exec(part) ?? [];
    if (number === undefined) return part === 'none' ? 0 : NaN;
    if (of === 'hue') return ((Number(number) * (ANGLE_UNITS[unit || 'deg'] ?? NaN)) % 360 + 360) % 360;
    return unit === '%' ? (Number(number) / 100) * of : Number(number);
  };
  const [r, g, b] = way.read(...way.of.map((of, at) => read(parts[at]!, of)) as Three).map(within) as Three;
  const a = parts[3] === undefined ? 1 : within(read(parts[3], 1));
  return [r, g, b, a].every(Number.isFinite) ? { r, g, b, a } : null;
}

// ----- a value -----

/** Where a bracket that opened before `start` closes, past what is between quotes. */
function closeOf(text: string, start: number): number {
  let depth = 1;
  for (let at = start; at < text.length; at += 1) {
    if (text[at] === '"') at = Math.max(at, text.indexOf('"', at + 1));
    else if (text[at] === '(') depth += 1;
    else if (text[at] === ')' && (depth -= 1) === 0) return at;
  }
  return text.length;
}

function commas(text: string): string[] {
  const out = [''];
  for (let at = 0; at < text.length; at += 1) {
    const end = text[at] === '(' ? closeOf(text, at + 1) + 1 : at + 1;
    if (text[at] === ',') out.push('');
    else out[out.length - 1] += text.slice(at, end);
    at = end - 1;
  }
  return out.map((part) => part.trim());
}

/** What names stand for: a value of the theme can be more than one colour, and so can that of the letters. It stays the same while it is used. */
export interface Known {
  valuesOf(name: string): readonly string[];
  letters: readonly Rgba[];
  /** No more than so many of these colours: own CSS can set a value over and over, and mix all that with each other. Without it all are kept. */
  few?(colours: readonly Rgba[], most?: number): readonly Rgba[];
  /** What a file of the house is painted in, by its name; absent when nobody knows. */
  pictures?(name: string): readonly Rgba[];
  /** What was read already, which is then not read again. */
  read?: Map<string, readonly Rgba[]>;
}

const DEPTH = 12;
/** So many colours of each side are mixed with those of the other, and more of the one where the other has few. */
const MOST_MIXED = 12;
const mostBeside = (others: number): number => Math.max(MOST_MIXED, Math.floor(MOST_MIXED ** 2 / Math.max(1, others)));

const fewOf = (colours: readonly Rgba[], known: Known, most?: number): readonly Rgba[] => known.few?.(colours, most) ?? colours;

/** Reads this once. What leads back to itself says nothing. */
function once(what: string, known: Known, read: () => readonly Rgba[]): readonly Rgba[] {
  const before = known.read?.get(what);
  if (before) return before;
  known.read?.set(what, []);
  const colours = fewOf(read(), known);
  known.read?.set(what, colours);
  return colours;
}

/** Two colours mixed: as light is on a screen, or as the eye sees it for every other space, which differ little from each other. */
function mixed(args: string, known: Known, depth: number): readonly Rgba[] {
  const [space = '', ...sides] = commas(args);
  const [one, other] = sides.map((side) => {
    const [, colour = '', percent] = /^(.*?)(?:\s+([\d.]+)%)?$/.exec(side)!;
    return { all: coloursIn(colour, known, depth + 1), percent: percent === undefined ? null : Number(percent) };
  });
  if (!one || !other) return [];
  const p = one.percent ?? (other.percent === null ? 50 : 100 - other.percent);
  const q = other.percent ?? 100 - p;
  if (p + q === 0) return [];
  const eye = !/^in (srgb|hsl|hwb)\b/.test(space);
  const bent = (own: Rgba): Rgba => {
    const [r, g, b] = toOklab(own);
    return eye ? { r, g, b, a: own.a } : own;
  };
  const others = fewOf(other.all, known, mostBeside(one.all.length)).map(bent);
  return fewOf(one.all, known, mostBeside(other.all.length)).map(bent).flatMap((a) => others.map((b) => {
    const own = mix(a, p / 100, b, q / 100);
    if (!eye || own.a === 0) return own;
    const [r, g, bl] = fromOklab(own.r, own.g, own.b);
    return { r, g, b: bl, a: own.a };
  }));
}

/** Every colour in a value, with how far it can be seen through: a plain one, those a gradient runs through, that of a shadow, those of a file of the house. A picture that is written out has none. */
export function coloursIn(value: string, known: Known, depth = 0): readonly Rgba[] {
  return depth > DEPTH ? [] : once(value, known, () => readIn(value, known, depth));
}

function readIn(value: string, known: Known, depth: number): Rgba[] {
  const found: Rgba[] = [];
  const piece = /#([0-9a-f]{3,8})\b|([a-z][a-z-]*)(\()?/gi;
  for (let match = piece.exec(value); match; match = piece.exec(value)) {
    const name = match[2]?.toLowerCase();
    if (match[1] !== undefined) { found.push(hexOf(match[1])); continue; }
    if (name === undefined) continue;
    if (!match[3]) {
      if (Object.hasOwn(NAMED, name)) found.push(hexOf(NAMED[name]!));
      else if (name === 'transparent') found.push(CLEAR);
      else if (name === 'currentcolor') found.push(...known.letters);
      continue;
    }
    const end = closeOf(value, piece.lastIndex);
    const args = value.slice(piece.lastIndex, end);
    piece.lastIndex = end + 1;
    if (name === 'url') {
      const file = assetName(args.slice(1, -1));
      if (file !== null) found.push(...known.pictures?.(file) ?? []);
      continue;
    }
    if (name === 'var') {
      const [reference = '', ...instead] = commas(args);
      found.push(...once(args, known, () => {
        const values = known.valuesOf(reference);
        return (values.length > 0 ? values : [instead.join(',')]).flatMap((own) => coloursIn(own, known, depth + 1));
      }));
    } else if (name === 'color-mix') found.push(...mixed(args, known, depth));
    else if (Object.hasOwn(WAYS, wayOf(name))) found.push(...[written(name, args)].filter((own) => own !== null));
    else found.push(...coloursIn(args, known, depth + 1));
  }
  return found;
}

// ----- a filter -----

/** What each makes of a channel, given how light the whole is; the others leave a colour as it is, or are not allowed. */
const BENDS: Readonly<Record<string, (channel: number, by: number, light: number) => number>> = {
  brightness: (channel, by) => channel * by,
  contrast: (channel, by) => (channel - 0.5) * by + 0.5,
  saturate: (channel, by, light) => light + (channel - light) * by,
  grayscale: (channel, by, light) => channel + (light - channel) * by,
};

/** What a filter makes of the colours that are drawn through it, one after the other as it says; null when it leaves them as they are. */
export function bentBy(filter: string): ((colour: Rgba) => Rgba) | null {
  const bends = [...filter.matchAll(/\b(brightness|contrast|saturate|grayscale)\(([-+\d.e]+)(%?)\)/g)].map(([, name, number, percent]) => ({ bend: BENDS[name!]!, by: Number(number) / (percent ? 100 : 1) }));
  if (bends.length === 0) return null;
  return (colour) => bends.reduce(({ r, g, b, a }, { bend, by }) => {
    const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return { r: within(bend(r, by, light)), g: within(bend(g, by, light)), b: within(bend(b, by, light)), a };
  }, colour);
}
