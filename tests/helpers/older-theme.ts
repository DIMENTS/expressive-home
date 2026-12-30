import type { ThemeFile, ThemeValues } from '../../src/theme/look';

// What version 1.8.1 does with a theme, on a page and on the hub: written out here, so that it stays as it was whatever changes in the app.

const LAYERS = ['both', 'light', 'dark'] as const;
const BASES: readonly unknown[] = ['rustig', 'uitbundig', 'glas', 'helder', 'leeg'];
const KNOBS: Readonly<Record<string, readonly unknown[]>> = {
  roundness: ['square', 'slight', 'round', 'very-round'], strength: ['grey', 'soft', 'normal', 'vivid'], contrast: ['normal', 'high', 'highest'],
  letter: ['sans', 'system', 'serif'], weight: [500, 600, 700, 800], surfaces: ['solid', 'see-through', 'outlined'], background: ['plain', 'gradient'],
};
const NAME = /^[a-z][a-z0-9-]{0,63}$/;
const UNPRINTABLE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const holds = ({ values, base }: ThemeFile): boolean => base === 'leeg' || LAYERS.some((layer) => Object.keys(values?.[layer] ?? {}).length > 0);

function olderValues(raw: unknown): ThemeValues | undefined {
  if (!isRecord(raw)) return undefined;
  const layers = LAYERS.map((layer) => {
    const own = raw[layer];
    const fits = ([name, value]: [string, unknown]): boolean => NAME.test(name) && typeof value === 'string' && value.length <= 200 && !UNPRINTABLE.test(value);
    return [layer, isRecord(own) ? Object.entries(own).filter(fits).slice(0, 600) : []] as const;
  }).filter(([, own]) => own.length > 0);
  return layers.length === 0 ? undefined : Object.fromEntries(layers.map(([layer, own]) => [layer, Object.fromEntries(own)])) as ThemeValues;
}

/** Its `parseThemeFile`: the fields and knobs it knows, and values by the shape of their name and text alone. Null for what it does not take. */
export function olderParse(raw: unknown): ThemeFile | null {
  if (!isRecord(raw) || (raw['format'] !== 1 && raw['format'] !== 2) || !BASES.includes(raw['base'])) return null;
  const knobs = Object.entries(isRecord(raw['knobs']) ? raw['knobs'] : {}).filter(([knob, value]) => Object.hasOwn(KNOBS, knob) && KNOBS[knob]!.includes(value));
  const { format, id, name, maker, base, seed, userSeed, app, css } = raw as unknown as ThemeFile;
  const values = format === 2 ? olderValues(raw['values']) : undefined;
  return { format, id, name, maker, base, seed, userSeed, knobs: Object.fromEntries(knobs), app, ...(values ? { values } : {}), ...(format === 2 && css ? { css } : {}) };
}

/** Its `splitThemes`: a shadow in format 1 for what is older still, and the whole theme of format 2 beside it, without its CSS. */
export function olderSplit(theme: ThemeFile): { shadow: ThemeFile; whole: ThemeFile | null } {
  const { css: _css, ...file } = theme;
  const { values: _values, ...plain } = file;
  return { shadow: { ...plain, format: 1, base: file.base === 'leeg' ? 'rustig' : file.base }, whole: holds(file) ? { ...file, format: 2 } : null };
}

/** Its `joinThemes`: the name, the maker, the colour and the knobs of the shadow over the whole theme. */
export function olderJoin(shadow: ThemeFile, raw: unknown): ThemeFile {
  const whole = olderParse(raw);
  if (!whole || whole.id !== shadow.id || !holds(whole)) return shadow;
  const { name, maker, seed, userSeed, knobs } = shadow;
  return { ...whole, format: 2, name, maker, seed, userSeed, knobs, base: shadow.base === olderSplit(whole).shadow.base ? whole.base : shadow.base };
}

const sent = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** A theme after such a version read it, did something with it, and wrote both its shadow and the whole theme. */
export function olderTheme(theme: ThemeFile, change: (file: ThemeFile) => ThemeFile = (file) => file): ThemeFile {
  const read = olderParse(sent(theme));
  if (!read) throw new Error('A theme that version 1.8.1 does not take.');
  const { shadow, whole } = sent(olderSplit(change(read)));
  return olderJoin(olderParse(shadow)!, whole);
}
