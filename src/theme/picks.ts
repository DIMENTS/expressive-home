import { assetName } from '../files/resolve';
import type { ThemeFile, ThemeValues } from './look';
import { SHAPE_NAMES, type Room, type ShapeName } from './shapes';
import { fileFormat } from './theme-file';

// What a theme chose of letters, icons, shapes and movement. Each choice is kept as a value for light and dark alike, under a
// name of its own: a version that does not know the name keeps the value, where it would drop a knob or a field.

/** The letters that come with the app; the first three are those of the knob, the others can only be chosen here. */
export const BUNDLED_LETTERS = ['sans', 'system', 'serif', 'classic', 'mono', 'sleek', 'legible', 'rounded', 'narrow'] as const;
export type BundledLetter = (typeof BUNDLED_LETTERS)[number];
export type NewLetter = Exclude<BundledLetter, 'sans' | 'system' | 'serif'>;
export const NEW_LETTERS: readonly NewLetter[] = ['classic', 'mono', 'sleek', 'legible', 'rounded', 'narrow'];

/** The sets of icons that can be chosen in the place of Material. */
export const ICON_SETS = ['phosphor', 'lucide', 'tabler'] as const;
export type IconSet = (typeof ICON_SETS)[number];

/** One of the shapes there are, or a file of the house, 'asset:name'; `room`: what of the file, in percents from each edge, is free for what stands on it. */
export type ShapePick = { shape: ShapeName } | { file: string; room?: Room };
/** Without one: the springy movement of the dashboard. Bounce and damping run from 0 to 100. */
export type Motion = 'calm' | 'none' | { bounce: number; damping: number };
/** A file, 'asset:name', in the place of an icon: in the colour of the text around it, or in its own colours. */
export interface IconFileRef { file: string; colours: boolean }

/** Every choice of a theme; null where it leaves things as they are. */
export interface Picks {
  /** Goes before the knob of the theme. */
  letter: NewLetter | null;
  /** The letter of headings and large numbers; null: that of the text. */
  display: BundledLetter | null;
  icons: IconSet | null;
  tileShape: ShapePick | null;
  iconShape: { off: ShapePick | null; on: ShapePick | null };
  motion: Motion | null;
  /** Icons that move while their device is on. */
  living: boolean;
  /** By our own name of the icon. */
  iconFiles: Readonly<Record<string, IconFileRef>>;
}

/** A choice to set, or null to take it back; what is left out stays as it is. */
export type PickChange = Partial<Omit<Picks, 'iconFiles' | 'iconShape' | 'living'>> & {
  living?: boolean | null;
  iconOff?: ShapePick | null;
  iconOn?: ShapePick | null;
  iconFile?: { icon: string; ref: IconFileRef | null };
};

export const NO_PICKS: Picks = Object.freeze({
  letter: null, display: null, icons: null, tileShape: null, iconShape: Object.freeze({ off: null, on: null }), motion: null, living: false, iconFiles: Object.freeze({}),
});

/** How a choice is written, and read again: null for what it cannot be. */
interface Way<T> { write(value: T): string; read(text: string): T | null }

const oneOf = <T extends string>(texts: readonly T[]): Way<T> => ({ write: (value) => value, read: (text) => texts.find((one) => one === text) ?? null });

/** A choice that is there or not: off is that nothing is kept of it. */
const onOnly: Way<true> = { write: () => 'on', read: (text) => (text === 'on' ? true : null) };

const WHOLE = /^(?:0|[1-9]\d?|100)$/;
/** Whole numbers from 0 to 100. */
const numbersIn = (texts: readonly string[]): number[] | null => (texts.every((text) => WHOLE.test(text)) ? texts.map(Number) : null);
const wholes = (values: readonly number[]): string => values.map((value) => Math.round(Math.min(100, Math.max(0, value)))).join(' ');

/** A shape, or a file; with `room`, a file can say after its name how much is to stay free on the left, at the top, on the right and at the bottom. */
const shapes = (room: boolean): Way<ShapePick> => ({
  write: (pick) => ('shape' in pick ? pick.shape : [pick.file, ...(room && pick.room ? [wholes(pick.room)] : [])].join(' ')),
  read: (text) => {
    const shape = SHAPE_NAMES.find((name) => name === text);
    if (shape) return { shape };
    const [file, ...rest] = text.split(' ');
    if (assetName(file!) === null) return null;
    if (rest.length === 0) return { file: file! };
    const edges = room && rest.length === 4 ? numbersIn(rest) : null;
    if (!edges) return null;
    const [left, top, right, bottom] = edges as [number, number, number, number];
    return left + right < 100 && top + bottom < 100 ? { file: file!, room: [left, top, right, bottom] } : null;
  },
});

const motions: Way<Motion> = {
  write: (motion) => (typeof motion === 'string' ? motion : `spring ${wholes([motion.bounce, motion.damping])}`),
  read: (text) => {
    if (text === 'calm' || text === 'none') return text;
    const [word, ...rest] = text.split(' ');
    const steps = word === 'spring' && rest.length === 2 ? numbersIn(rest) : null;
    return steps && { bounce: steps[0]!, damping: steps[1]! };
  },
};

const iconFiles: Way<IconFileRef> = {
  write: ({ file, colours }) => (colours ? `${file} colours` : file),
  read: (text) => {
    const [file, ...rest] = text.split(' ');
    const colours = rest.length === 1 && rest[0] === 'colours';
    return assetName(file!) !== null && (colours || rest.length === 0) ? { file: file!, colours } : null;
  },
};

/** Under which name each choice is kept, and how. */
const KEPT = {
  letter: ['pick-letter', oneOf(NEW_LETTERS)], display: ['pick-display', oneOf(BUNDLED_LETTERS)], icons: ['pick-icons', oneOf(ICON_SETS)],
  tileShape: ['pick-tile-shape', shapes(true)], iconOff: ['pick-icon-off', shapes(false)], iconOn: ['pick-icon-on', shapes(false)],
  motion: ['pick-motion', motions], living: ['pick-living', onOnly],
} as const;

const ICON_FILE = 'icon-file-';
/** One of our icons, as such a name can hold it. */
const ICON = /^[a-z0-9_]{1,54}$/;
const nameOf = (icon: string): string => `${ICON_FILE}${icon.replace(/_/g, '-')}`;

/** The parts of a list to choose from have sizes that begin in the same way. */
const PICK_NAME = /^(?:icon-file|pick(?!-(?:row-height|icon-box|badge-fg)$))-./;
/** Whether a value of this name is a choice, also one that only a later version knows, and not a value of the dashboard. */
export const isPickName = (name: string): boolean => PICK_NAME.test(name);

const tidy = (text: string): string => text.trim().replace(/\s+/g, ' ');

/** The choices of a theme. What cannot be read does not count; what is set for light or dark alone does not either. */
export function picksOf(file: ThemeFile): Picks {
  const both = file.values?.both ?? {};
  const read = <T>([name, way]: readonly [string, Way<T>]): T | null => (Object.hasOwn(both, name) ? way.read(tidy(both[name]!)) : null);
  const own = Object.entries(both).flatMap(([name, text]) => {
    const icon = name.startsWith(ICON_FILE) ? name.slice(ICON_FILE.length).replace(/-/g, '_') : '';
    const ref = ICON.test(icon) ? iconFiles.read(tidy(text)) : null;
    return ref ? [[icon, ref] as const] : [];
  });
  return {
    letter: read(KEPT.letter), display: read(KEPT.display), icons: read(KEPT.icons), tileShape: read(KEPT.tileShape),
    iconShape: { off: read(KEPT.iconOff), on: read(KEPT.iconOn) }, motion: read(KEPT.motion), living: read(KEPT.living) ?? false, iconFiles: Object.fromEntries(own),
  };
}

/** A theme with other choices, for the rest as it was; the same object when nothing changes. What a choice cannot be changes nothing. */
export function withPicks(file: ThemeFile, change: PickChange): ThemeFile {
  const both = { ...file.values?.both };
  let changed = false;
  const keep = <T>([name, way]: readonly [string, Way<T>], value: T | null | undefined): void => {
    if (value === undefined) return;
    const text = value === null ? undefined : way.write(value);
    if ((text !== undefined && way.read(text) === null) || both[name] === text) return;
    if (text === undefined) delete both[name];
    else both[name] = text;
    changed = true;
  };
  for (const key of Object.keys(KEPT) as (keyof typeof KEPT)[]) keep(KEPT[key] as readonly [string, Way<unknown>], change[key] === false ? null : change[key]);
  if (change.iconFile && ICON.test(change.iconFile.icon)) keep([nameOf(change.iconFile.icon), iconFiles], change.iconFile.ref);
  if (!changed) return file;
  const { values: before, ...rest } = file;
  const { both: _both, ...layers } = before ?? {};
  const values: ThemeValues = Object.keys(both).length > 0 ? { both, ...layers } : layers;
  const next: ThemeFile = Object.keys(values).length > 0 ? { ...rest, values } : rest;
  return { ...next, format: fileFormat(next) };
}
