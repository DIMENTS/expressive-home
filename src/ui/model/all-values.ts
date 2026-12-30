import type { Capability, Device } from '../../homey/types';
import type { MessageKey, Translate } from '../../i18n';
import { inPercent } from '../../i18n/format';
import { followedIn, readsOver, withMoment } from '../../theme/live';
import { LIVE_MOMENTS, liveSlots, type LiveTheme, type LiveValue } from '../../theme/live-file';
import { VALUE_LAYERS, type ThemeFile, type ThemeValues, type ValueLayer } from '../../theme/look';
import { TILE_GROUNDS, betterText, coloursOf, dangerStandsOut, legibility, luminance, pairOf, pairsFor } from '../../theme/legible';
import { ownLayers } from '../../theme/own-values';
import { looksOnPage, photoGrounds } from '../../theme/page-photo';
import { shownVeil } from '../../theme/photo-light';
import { computeLook, styleOf } from '../../theme/styles';
import type { Pictures } from '../../theme/theme-assets';
import { valueCount } from '../../theme/theme-file';
import type { Mode } from '../../theme/types';
import { CATALOGUE, LISTED_NAMES, entryOf, type Entry, type Group } from '../../theme/values/catalogue';
import { checkValue, type Kind } from '../../theme/values/kinds';
import { suggestSlotName } from '../../value-text/fields';
import type { Slots } from '../../value-text/types';
import type { LightOf } from './photo-lights';
import { themePhoto, veilTooWeak } from './theme-photo';

/** "Tegel aan: achtergrond": the words of a listed value; null for the rest, which only has its technical name. */
export function wordsOf(entry: Entry, t: Translate): string | null {
  if (!entry.words) return null;
  const [part, role] = entry.words;
  return `${t(`values.part.${part}` as MessageKey)}: ${t(`values.role.${role}` as MessageKey)}`;
}

const LISTED_ORDER = new Map(LISTED_NAMES.map((name, index) => [name, index]));

/** The rows to show: the list (and the rest when asked, after it), in a group or all, matching what was typed. */
export function shownRows(input: { group: Group | null; query: string; rest: boolean; t: Translate }): Entry[] {
  const wanted = input.query.trim().toLowerCase();
  const rows = CATALOGUE.filter((entry) => {
    if (!entry.listed && !input.rest) return false;
    if (input.group !== null && entry.group !== input.group) return false;
    if (wanted === '') return true;
    return entry.name.includes(wanted) || (wordsOf(entry, input.t)?.toLowerCase().includes(wanted) ?? false);
  });
  const order = (entry: Entry): number => LISTED_ORDER.get(entry.name) ?? LISTED_ORDER.size;
  return rows.sort((a, b) => order(a) - order(b));
}

/** What a theme sets itself for a name in a layer; null when it leaves it to its base. */
export function ownValue(values: ThemeValues | undefined, layer: ValueLayer, name: string): string | null {
  return values?.[layer]?.[name] ?? null;
}

/**
 * The values with one set (written anew by its kind) or taken out (null). A value its kind refuses, or a name that
 * cannot be set, changes nothing: the same object comes back.
 */
export function setValue(values: ThemeValues, layer: ValueLayer, name: string, raw: string | null): ThemeValues {
  const entry = entryOf(name);
  if (!entry || entry.kind.kind === 'fixed') return values;
  const next: ThemeValues = {};
  for (const key of VALUE_LAYERS) if (values[key]) next[key] = { ...values[key] };
  if (raw === null) {
    if (!next[layer] || !Object.hasOwn(next[layer], name)) return values;
    delete next[layer][name];
    if (Object.keys(next[layer]).length === 0) delete next[layer];
    return next;
  }
  const value = checkValue(entry.kind, raw);
  if (value === null) return values;
  next[layer] = { ...next[layer], [name]: value };
  return next;
}

type Ranged = Extract<Kind, { min: number; max: number }>;
const ranged = (kind: Kind): Ranged | null => ('min' in kind ? kind : null);
const unitOf = (kind: Kind): string => (kind.kind === 'size' || kind.kind === 'sizes' ? kind.unit : kind.kind === 'corner' ? 'px' : '');

/** Where a value lies on its slider, 0 to 1; null for a value without one (a colour, a choice, a reference). */
export function fractionOf(kind: Kind, value: string): number | null {
  if (kind.kind === 'weight') {
    const weight = Number(value);
    return Number.isFinite(weight) ? (weight - 100) / 800 : null;
  }
  const range = ranged(kind);
  if (!range) return null;
  const match = /^(-?[\d.]+)/.exec(value.split(' ')[0]!);
  if (!match) return null;
  return Math.min(1, Math.max(0, (Number(match[1]) - range.min) / (range.max - range.min)));
}

/** The value at a place on the slider, written as its kind writes it. */
export function valueAt(kind: Kind, fraction: number): string | null {
  const at = Math.min(1, Math.max(0, fraction));
  if (kind.kind === 'weight') return String(100 + Math.round(at * 8) * 100);
  const range = ranged(kind);
  if (!range) return null;
  const raw = range.min + at * (range.max - range.min);
  const step = range.max - range.min > 20 ? 1 : 0.01;
  const value = Math.round(raw / step) * step;
  return checkValue(kind, `${Math.round(value * 100) / 100}${unitOf(kind)}`);
}

/** Undo and redo for the editor, step by step. */
export function createSteps<T>(first: T) {
  const done: T[] = [first];
  const undone: T[] = [];
  return {
    push(state: T): void {
      done.push(state);
      undone.length = 0;
    },
    undo(): T | null {
      if (done.length < 2) return null;
      undone.push(done.pop()!);
      return done.at(-1)!;
    },
    redo(): T | null {
      const state = undone.pop();
      if (state === undefined) return null;
      done.push(state);
      return state;
    },
    /** The last step again, changed: typing in one field is one step, not one per key. */
    replace(state: T): void {
      if (done.length < 2) { this.push(state); return; }
      done[done.length - 1] = state;
      undone.length = 0;
    },
    get canUndo(): boolean { return done.length > 1; },
    get canRedo(): boolean { return undone.length > 0; },
  };
}

export interface PoorPlace { mode: Mode; id: string }

/** Every value of a theme, for each look that it gives the page: with a photo of its own that can be one more (`looksOnPage`), which is the last. */
const looksOf = (file: ThemeFile, seed: string, mode: Mode): Record<string, string>[] =>
  looksOnPage(styleOf(file), mode).map((style) => computeLook(style, { seed, mode, density: 'comfortable' }, false));

/** What all texts on the photo behind the page are together: one place, called after the value that mends it. */
export const VEIL = 'page-veil';
const MODES = ['light', 'dark'] as const;
/** Without knowing how light the photos are: then they do not count. */
const NO_LIGHT: LightOf = () => null;

/** The texts, and what the theme itself says of blocks, that are hard to read in light or in dark. */
function hardToRead(file: ThemeFile, seed: string, mode: Mode): PoorPlace[] {
  const own = Object.keys(ownLayers(file.values, mode).components);
  const poor = looksOf(file, seed, mode).flatMap((tokens) => legibility(tokens, pairsFor(tokens, own)).filter(({ ok }) => !ok).map(({ id }) => id));
  return [...new Set(poor)].map((id) => ({ mode, id }));
}

/** The veil that somebody chose over the photo of the theme itself; null where that is measured, or where it has no photo. */
const veilChosen = (file: ThemeFile, mode: Mode): number | null => themePhoto(styleOf(file), mode)?.veil ?? null;

/** The places that are hard to read with this theme, in light and in dark; the photo behind the page counts once for both, where that can be mended if it can. */
export function poorList(file: ThemeFile, seed: string, light: LightOf = NO_LIGHT): PoorPlace[] {
  const weak = MODES.filter((mode) => veilTooWeak(file, seed, mode, light));
  const veiled = weak.find((mode) => veilChosen(file, mode) !== null) ?? weak[0];
  return [
    ...MODES.flatMap((mode) => hardToRead(file, seed, mode)),
    ...(veiled ? [{ mode: veiled, id: VEIL }] : []),
  ];
}

/**
 * What to say where only the photo makes texts hard to read: that its veil is too weak, that none is enough, or that it is the
 * CSS that puts it there, which has no veil. Null where there are other places as well.
 */
export function poorVeil(file: ThemeFile, poor: readonly PoorPlace[], t: Translate): string | null {
  const [only, ...others] = poor;
  if (only?.id !== VEIL || others.length > 0) return null;
  if (veilChosen(file, only.mode) !== null) return t('values.poorVeil');
  return themePhoto(styleOf(file), only.mode) ? t('veil.never', { n: shownVeil(undefined, null) }) : t('values.poorCssPhoto');
}

/** Whether `fixPoor` can mend a place: a photo that no veil is enough for, or that only the CSS draws, asks for another one. */
const mends = (file: ThemeFile) => ({ mode, id }: PoorPlace): boolean => id !== VEIL || veilChosen(file, mode) !== null;
/** Whether there is anything for a button that mends. */
export const canFix = (file: ThemeFile, poor: readonly PoorPlace[]): boolean => poor.some(mends(file));

/**
 * Whether danger still stands out from a plain tile, in light and in dark, also where a tile lets the photo of the theme
 * through, and from every other kind of ordinary tile that the theme itself gives a colour. `pictures`: the colours of the
 * files of the house.
 */
export const dangerClear = (file: ThemeFile, seed: string, pictures: Pictures = () => []): boolean => (['light', 'dark'] as const).every((mode) => {
  const looks = looksOf(file, seed, mode);
  const { components } = ownLayers(file.values, mode);
  const own = TILE_GROUNDS.filter((tile) => components[tile] !== undefined);
  return looks.every((tokens, at) => dangerStandsOut(tokens, at === looks.length - 1 ? photoGrounds(tokens, pictures) : [])
    && own.every((tile) => dangerStandsOut({ ...tokens, '--tile-bg': tokens[tile]! })));
});

/**
 * "Kleur aanpassen": the text of each place that is hard to read becomes black or white, in the mode it is hard in. Of a
 * photo no colour changes: its veil is measured again, instead of the number somebody chose.
 */
export function fixPoor(file: ThemeFile, seed: string, poor: readonly PoorPlace[]): ThemeValues {
  let values: ThemeValues = file.values ?? {};
  for (const { mode, id } of poor.filter(mends(file))) {
    if (id === VEIL) values = VALUE_LAYERS.reduce((all, layer) => setValue(all, layer, VEIL, null), values);
    const pair = pairOf(id);
    if (!pair) continue;
    const looks = looksOf({ ...file, values }, seed, mode);
    // for the look that it is hard to read in
    const better = betterText(looks.find((tokens) => legibility(tokens, [pair]).some(({ ok }) => !ok)) ?? looks[0]!, id);
    if (better) values = setValue(values, mode, pair.fg.slice(2), better);
  }
  return values;
}

// ----- what follows the house -----

/** What a theme that is being made follows, with the device in each of its places; `first` are those it had when it was opened. */
export interface Following { live: LiveTheme | undefined; slots: Slots; first: Slots }

const ownOf = <T>(record: Readonly<Record<string, T>> | undefined, name: string): T | null => (record !== undefined && Object.hasOwn(record, name) ? record[name]! : null);

/** What a value follows in a layer, and in which it is said: light and dark go along with both until they say something themselves. */
export function followedAt(live: LiveTheme | undefined, values: ThemeValues | undefined, layer: ValueLayer, name: string): { value: LiveValue; at: ValueLayer } | null {
  const own = ownOf(live?.[layer], name);
  if (own) return { value: own, at: layer };
  const both = layer === 'both' || ownOf(values?.[layer], name) !== null ? null : ownOf(live?.both, name);
  return both && { value: both, at: 'both' };
}

/** With what one value follows from now on, null being nothing. A place that nothing asks for any more goes, unless it was there from the first. */
export function withFollowed(now: Following, layer: ValueLayer, name: string, value: LiveValue | null, slots: Slots = now.slots): Following {
  const { live, first } = now;
  if (value === null && ownOf(live?.[layer], name) === null) return now;
  const { [name]: _old, ...others } = live?.[layer] ?? {};
  const { [layer]: _before, ...rest } = live ?? {};
  const values = value ? { ...live?.[layer], [name]: value } : others;
  const next: LiveTheme = { ...rest, ...(Object.keys(values).length > 0 ? { [layer]: values } : {}) };
  const asked = new Set(liveSlots(next).map((place) => place.name));
  return {
    live: Object.keys(next).length > 0 ? next : undefined, first,
    slots: Object.fromEntries(Object.entries(slots).filter(([place]) => asked.has(place) || Object.hasOwn(first, place))),
  };
}

/**
 * The place for a device in a theme: the one it has already, so that all that goes by it goes along; `old`, while that waits
 * for a device; or a new one by its name. `taken`: names that something else of the theme has.
 */
export function placeFor({ live, slots }: Following, device: Device, old: string | undefined, taken: readonly string[], fallback: string): { slot: string; slots: Slots } {
  const has = Object.entries(slots).find(([, { deviceId }]) => deviceId === device.id)?.[0];
  if (has !== undefined) return { slot: has, slots };
  const waits = old !== undefined && !Object.hasOwn(slots, old);
  const slot = waits ? old : suggestSlotName(device.name, [...Object.keys(slots), ...liveSlots(live).map(({ name }) => name), ...taken], fallback);
  return { slot, slots: { ...slots, [slot]: { deviceId: device.id } } };
}

/** The first of 1, 2, 5, 10, 20… above a number. */
function roundAbove(value: number): number {
  const ten = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 5, 10].map((times) => times * ten).find((round) => round > value)!;
}

/** The limits a value begins with, in the unit in which it is compared: all of its range, or from nothing to a round number beyond what it is now. */
export function limitsFor(cap: Pick<Capability, 'min' | 'max' | 'units' | 'value'>): [from: number, to: number] {
  const { min, max, units, value } = cap;
  if (inPercent(cap)) return [0, 100];
  if (min !== null && max !== null && min < max) return [min, max];
  if (units === '%') return [0, 100];
  const now = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  if (now === 0) return [0, units === 'W' ? 1000 : 10];
  return now > 0 ? [0, roundAbove(now)] : [-roundAbove(-now), 0];
}

/** A moment in which something is hard to read, in light or in dark, and whether its colour is too dark or too light for that. */
export interface PoorMoment { moment: string; mode: Mode; how: 'tooDark' | 'tooLight' }

/** Whether a moment is never there in light, or in dark, once those go with the sun: then no night is light and no day dark. */
export const goneBySun = ({ source }: Pick<LiveValue, 'source'>, moment: string, mode: Mode): boolean => source === 'sky' && moment === (mode === 'light' ? 'night' : 'day');

const judged = new WeakMap<ThemeFile, Map<string, ReturnType<typeof readsOver>>>();
/** What reads over a theme in light or in dark. It is kept as long as its fixed values are the same: another colour for one moment then asks for that moment alone. */
function readsIn(file: ThemeFile, seed: string, mode: Mode): ReturnType<typeof readsOver> {
  const known = judged.get(file) ?? new Map<string, ReturnType<typeof readsOver>>();
  judged.set(file, known);
  const key = `${mode} ${seed}`;
  const found = known.get(key) ?? readsOver({ style: styleOf(file), settings: { seed, mode, density: 'comfortable' }, dark: mode === 'dark' });
  known.set(key, found);
  return found;
}

/**
 * The moments of a value that would be drawn back, for something is hard to read with them or danger does not stand out. What
 * goes by the same source has its own colour of that moment with it; a value is named when it is at fault. `bySun`: light and
 * dark go with the sun.
 */
export function poorMoments({ file, live, layer, name, seed, bySun }: { file: ThemeFile; live: LiveTheme | undefined; layer: ValueLayer; name: string; seed: string; bySun: boolean }): PoorMoment[] {
  const at = followedAt(live, file.values, layer, name);
  if (!at) return [];
  const { value } = at;
  const style = styleOf(file);
  return MODES.filter((mode) => layer === 'both' || layer === mode).flatMap((mode) => {
    const all = followedIn(live, style, mode);
    // light or dark has a value of its own
    if (ownOf(all, name) !== value) return [];
    const { fixed: tokens, reads } = readsIn(file, seed, mode);
    const light = (text: string): number => Math.max(0, ...(coloursOf(text, tokens) ?? []).map(luminance));
    return LIVE_MOMENTS[value.source].filter((moment) => !(bySun && goneBySun(value, moment, mode)) && Object.hasOwn(value.colours, moment)).flatMap((moment): PoorMoment[] => {
      const colour = value.colours[moment]!;
      const together = withMoment(all, name, moment);
      const { [name]: _own, ...others } = together;
      if (reads(together) || (!reads(others) && reads({ [name]: colour }))) return [];
      return [{ moment, mode, how: light(colour) < light(tokens[`--${name}`]!) ? 'tooDark' : 'tooLight' }];
    });
  });
}

/** What somebody changed in a theme: every value once per layer, fixed or following, and its own CSS. */
export const changedCount = (file: ThemeFile, live: LiveTheme | undefined): number =>
  valueCount({ ...file, seed: null, knobs: {} }) + VALUE_LAYERS.reduce((sum, layer) => sum + Object.keys(live?.[layer] ?? {}).filter((name) => ownValue(file.values, layer, name) === null).length, 0);
