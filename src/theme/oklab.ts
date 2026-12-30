// Colours mixed as the eye sees them: in OKLab a step of the same size looks the same everywhere, and halfway between
// blue and yellow lies no grey.

/** Lightness, green to red, and blue to yellow. */
export type Lab = readonly [number, number, number];

const toLinear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const channels = (hex: string): number[] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);

/** A hex colour in OKLab. */
export function labOf(hex: string): Lab {
  const [r, g, b] = channels(hex).map(toLinear) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** The hex colour of a place in OKLab; what a screen cannot show is cut off at what it can. */
function hexOf([light, a, b]: Lab): string {
  const l = (light + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (light - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (light - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return `#${linear.map((v) => Math.round(fromLinear(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** One colour of several hex colours, each with its share; the shares together are 1. */
export function blend(parts: readonly (readonly [hex: string, share: number])[]): string {
  const some = parts.filter(([, share]) => share > 1e-9);
  // the same colours stay what they are, to the letter
  if (some.every(([hex]) => hex.toLowerCase() === some[0]![0].toLowerCase())) return some[0]![0].toLowerCase();
  const labs = some.map(([hex, share]) => labOf(hex).map((v) => v * share));
  return hexOf([0, 1, 2].map((i) => labs.reduce((sum, lab) => sum + lab[i]!, 0)) as unknown as Lab);
}

/** From one hex colour to another: 0 is the first, 1 the second. */
export const mixOklab = (from: string, to: string, share: number): string => blend([[from, 1 - share], [to, share]]);

/** A hex colour with less colour in it, in the same hue: 0 leaves it, 1 makes it grey. That grey is as light as the colour was, or `lightness` times that. */
export function faded(hex: string, share: number, lightness = 1): string {
  if (share <= 0) return hex.toLowerCase();
  const [light, a, b] = labOf(hex);
  return hexOf([light * (1 - share + share * lightness), a * (1 - share), b * (1 - share)]);
}
