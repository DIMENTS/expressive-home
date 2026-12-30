import type { Capability } from '../homey/types';
import { formatDuration, formatValue, inPercent, joinValue, type Formatted } from '../i18n/format';
import type { Translate } from '../i18n/index';
import type { ScopeValue } from './scope';

/** How a value can be written, by the word after the colon. */
export const VALUE_FORMATS = ['number', 'unit', 'full', 'age', 'upper', 'lower', '0', '1', '2', '3'] as const;
export type ValueFormat = (typeof VALUE_FORMATS)[number];

/** Which part of a value, how precise it is and in which letters: one of each goes together. */
const GROUPS: Record<ValueFormat, 'part' | 'precision' | 'letters' | 'age'> = {
  number: 'part', unit: 'part', full: 'precision', 0: 'precision', 1: 'precision', 2: 'precision', 3: 'precision', upper: 'letters', lower: 'letters', age: 'age',
};

function together(a: ValueFormat, b: ValueFormat): boolean {
  const [one, other] = [GROUPS[a], GROUPS[b]];
  // how long ago has no number, unit or decimals of its own
  return one !== other && ((one !== 'age' && other !== 'age') || one === 'letters' || other === 'letters');
}

/** The first two formats that cannot go together, also when one stands there twice; null when all of them can. */
export function formatClash(formats: readonly ValueFormat[]): [ValueFormat, ValueFormat] | null {
  for (const [at, second] of formats.entries()) {
    const first = formats.slice(0, at).find((format) => !together(format, second));
    if (first !== undefined) return [first, second];
  }
  return null;
}

const UNITS = [
  '°[CF]?', '[mkMG]?(?:Wh?|VAh?|varh?|Ah?|V|J|Hz|bar|Pa)', 'hPa', 'psi', '[kMGT]?(?:B|bit|bps)', 'dBm?', 'K',
  '[mck]?m[²³]?', '[mcd]?[lL]', '[mkµμ]?g', 'l[xm]', 'pp[mb]', 'min', 'm?s', 'h', 'kn',
].join('|');
/** A number with its unit in the middle of words, such as "1,8 kW" or "20 km/h"; "12 minuten" is none. */
const WITH_UNIT = new RegExp(`\\d\\s?(?:${UNITS})(?:/(?:${UNITS}))?(?![\\p{L}\\p{N}/])`, 'gu');

/** Words in other letters. A unit keeps its own: KW and MW are not what kW and mW are. */
function inLetters(text: string, change: (words: string) => string): string {
  let written = '';
  let from = 0;
  for (const unit of text.matchAll(WITH_UNIT)) {
    written += change(text.slice(from, unit.index)) + unit[0];
    from = unit.index + unit[0].length;
  }
  return written + change(text.slice(from));
}

/** How long ago the value changed, or a dash when that is not known. A clock that runs behind makes it just now. */
function age(value: ScopeValue, t: Translate, now: Date): string {
  const since = value.kind === 'cap' ? value.cap.lastUpdated : value.kind === 'number' || value.kind === 'words' ? value.since : null;
  const minutes = since ? (now.getTime() - Date.parse(since)) / 60_000 : Number.NaN;
  return Number.isFinite(minutes) ? formatDuration(Math.max(0, minutes), t) : t('value.none');
}

const amount = (value: number, units: string | null): Capability => ({
  id: 'amount', baseId: 'amount', title: '', type: 'number', getable: true, setable: false, units, min: null, max: null, step: null, decimals: null,
  options: [], titleTrue: null, titleFalse: null, value, lastUpdated: null,
});

/** The unit in which a number of no single value is counted: kW is what became of watts, unless the hub itself counts in kW. */
function countedIn({ value, shown }: ScopeValue & { kind: 'number' }, t: Translate): string {
  return shown.unit !== '' && formatValue(amount(Math.abs(value), 'W'), 'tile', t).unit === shown.unit ? 'W' : shown.unit;
}

/** A number of no single value again with so many decimals, with the sign and in the unit the dashboard gives it. */
function withPlaces(value: ScopeValue & { kind: 'number' }, places: number, t: Translate): Formatted {
  const written = formatValue(amount(Math.abs(value.value), countedIn(value, t) || null), 'tile', t, places);
  const sign = /[1-9]/.test(written.text) ? /^[+−-]/.exec(value.shown.text)?.[0] ?? '' : '';
  return { ...written, text: `${sign}${written.text}` };
}

/** The unit of the number that a condition compares a value with, which is not always the one it is shown in; empty when it has none. */
export function comparedIn(value: ScopeValue, t: Translate): string {
  return value.kind === 'number' ? countedIn(value, t) : value.kind !== 'cap' ? '' : inPercent(value.cap) ? '%' : value.cap.units ?? '';
}

function shownOf(value: Exclude<ScopeValue, { kind: 'empty' }>, formats: readonly ValueFormat[], t: Translate): Formatted {
  const precision = formats.find((format) => GROUPS[format] === 'precision');
  const places = precision === undefined || precision === 'full' ? undefined : Number(precision);
  switch (value.kind) {
    case 'cap': return formatValue(value.cap, precision === 'full' ? 'full' : 'tile', t, places);
    case 'number': {
      if (places !== undefined) return withPlaces(value, places, t);
      return value.said === undefined || formats.some((format) => GROUPS[format] === 'part') ? value.shown : { text: value.said, unit: '' };
    }
    case 'words': return { text: value.text, unit: '' };
    case 'truth': return { text: t(value.value ? 'value.yes' : 'value.no'), unit: '' };
    case 'unknown': case 'missing': return { text: t('value.none'), unit: '' };
  }
}

/** A value as it stands in a text: as a tile shows it, or as its formats say. */
export function formatted(value: ScopeValue, formats: readonly ValueFormat[], t: Translate, now: Date): string {
  if (value.kind === 'empty') return '';
  const shown = formats.includes('age') ? { text: age(value, t, now), unit: '' } : shownOf(value, formats, t);
  if (formats.includes('unit')) return shown.unit;
  const text = formats.includes('upper') ? inLetters(shown.text, (words) => words.toLocaleUpperCase(t.locale))
    : formats.includes('lower') ? inLetters(shown.text, (words) => words.toLocaleLowerCase(t.locale))
      : shown.text;
  return formats.includes('number') ? text : joinValue({ text, unit: shown.unit });
}
