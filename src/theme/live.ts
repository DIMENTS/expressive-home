import { Hct, argbFromHex, hexFromArgb } from '@material/material-color-utilities';
import type { Device } from '../homey/types';
import { isValidSeed, resolveMode } from './engine';
import { chosenAccent, leegColours } from './leeg';
import { TILE_GROUNDS, coloursOf, dangerStandsOut, distance, legibility, pairsFor, warnStandsOut, type Rgba } from './legible';
import { listOf, type LiveTheme, type LiveValue } from './live-file';
import { blend, mixOklab } from './oklab';
import { ownLayers } from './own-values';
import { rustigExpressive } from './rustig-expressive';
import { clearOfSignals } from './signals';
import { CLEAREST, computeLook, seedShares, type LivePart, type SeedShares, type Style } from './styles';
import type { Mode, ShownSettings } from './types';

// Colours that follow something, worked out: what lies between two of them, what a lamp gives, and the look that comes of
// it, drawn back as far as it takes to be read and to leave an alarm and a warning alone. Everything comes from outside; nothing is kept.

export { mixOklab } from './oklab';
export type { LivePart } from './styles';

const twoDigits = (part: number): string => Math.round(part * 255).toString(16).padStart(2, '0');
const written = ({ r, g, b, a }: Rgba): string => (a === 0 ? 'transparent' : `#${[r, g, b].map(twoDigits).join('')}${a === 1 ? '' : twoDigits(a)}`);

/** Two colours mixed as the eye sees them, each with as much weight as there is of it. */
function mixSeen(from: Rgba, to: Rgba, share: number): string {
  const [a, b] = [from.a * (1 - share), to.a * share];
  if (a + b === 0) return 'transparent';
  const solid = mixOklab(written({ ...from, a: 1 }), written({ ...to, a: 1 }), b / (a + b));
  return a + b > 0.999 ? solid : `${solid}${twoDigits(a + b)}`;
}

/** A value as it lies on the page: one colour everywhere, or a gradient with the place of each of its colours. */
interface Ground { turn: number | null; stops: Stop[] }
/** `colour` is null for a colour nobody knows, or one that is a gradient itself. */
interface Stop { text: string; colour: Rgba | null; at: number }

function groundOf(value: string, tokens: Record<string, string>): Ground {
  const gradient = /^linear-gradient\((\d+)deg,(.*)\)$/.exec(value.trim());
  const parts = (gradient && listOf(gradient[2]!)) ?? [value.trim()];
  const read = parts.map((part) => {
    const [, text, at] = /^(.*?)(?:\s+(\d+)%)?$/.exec(part)!;
    const colours = coloursOf(text!, tokens);
    return { text: text!, colour: colours?.length === 1 ? colours[0]! : null, at: at === undefined ? null : Number(at) };
  });
  // a colour without a place of its own lies evenly between its neighbours that have one
  read[0]!.at ??= 0;
  read.at(-1)!.at ??= 100;
  read.forEach((stop, i) => {
    if (stop.at !== null) return;
    const next = read.findIndex((other, n) => n > i && other.at !== null);
    const before = read[i - 1]!.at!;
    stop.at = before + (read[next]!.at! - before) / (next - i + 1);
  });
  return { turn: gradient ? Number(gradient[1]) : null, stops: read as Stop[] };
}

/**
 * From one value to another: 0 is the first, 1 the second. Two gradients with as many colours mix colour by colour; one
 * colour counts as a gradient of that colour everywhere. What cannot be mixed changes halfway.
 */
export function mixGround(from: string, to: string, share: number, tokens: Record<string, string>): string {
  if (share <= 0 || from === to) return from;
  if (share >= 1) return to;
  const halfway = share < 0.5 ? from : to;
  const [a, b] = [groundOf(from, tokens), groundOf(to, tokens)];
  const count = Math.max(a.stops.length, b.stops.length);
  if ([a, b].some((ground) => ground.turn !== null && ground.stops.length !== count)) return halfway;
  const between = (x: number, y: number): number => Math.round(x + (y - x) * share);
  const stops = Array.from({ length: count }, (_, i) => {
    const [x, y] = [a.stops[a.turn === null ? 0 : i]!, b.stops[b.turn === null ? 0 : i]!];
    // what is the same in both stays as it is written
    const colour = x.text === y.text ? x.text : x.colour && y.colour && mixSeen(x.colour, y.colour, share);
    return { colour, at: between(a.turn === null ? y.at : x.at, b.turn === null ? x.at : y.at) };
  });
  if (stops.some(({ colour }) => colour === null)) return halfway;
  const turn = between(a.turn ?? b.turn ?? 0, b.turn ?? a.turn ?? 0);
  return a.turn === null && b.turn === null ? stops[0]!.colour! : `linear-gradient(${turn}deg, ${stops.map(({ colour, at }) => `${colour} ${at}%`).join(', ')})`;
}

/** What follows something in a theme that is light or dark now: what it says of that alone goes before what it says of both, also when that is a fixed value. */
export function followedIn(live: LiveTheme | undefined, { values }: Pick<Style, 'values'>, mode: Mode): Record<string, LiveValue> {
  const both = Object.entries(live?.both ?? {}).filter(([name]) => !Object.hasOwn(values?.[mode] ?? {}, name));
  return { ...Object.fromEntries(both), ...live?.[mode] };
}

/** Which source a value goes by: a lamp by its place, a number by what it is and its limits. */
export const sourceKey = ({ source, slot, prop, from, to }: LiveValue): string =>
  (source === 'lamp' ? `lamp ${slot}` : source === 'value' ? `value ${slot === undefined ? '' : `${slot}.`}${prop} ${from} ${to}` : source);

/** What comes with one moment of a value: the colours for it of all that goes by the same source, so also of that value itself. */
export function withMoment(followed: Readonly<Record<string, LiveValue>>, name: string, moment: string): Record<string, string> {
  const key = sourceKey(followed[name]!);
  return Object.fromEntries(Object.entries(followed).flatMap(([other, value]) => (Object.hasOwn(value.colours, moment) && sourceKey(value) === key ? [[other, value.colours[moment]!]] : [])));
}

/** The base colours of a step between two moments, each with its share; a moment without a colour of its own is left to the fixed one. */
export function seedBetween(value: LiveValue, stand: { from: string; to: string; share: number }): SeedShares {
  const at = ([[stand.from, 1 - stand.share], [stand.to, stand.share]] as const).filter(([, share]) => share > 0);
  return at.flatMap(([moment, share]) => {
    const colours: Record<string, string> = value.colours;
    return Object.hasOwn(colours, moment) ? [[colours[moment]!, share] as const] : [];
  });
}

/** The colour of a lamp in steps: a hue every 15 degrees, and how full it is. */
export interface LampStand { hue: number; strength: 0 | 1 | 2 }

const HUE_STEP = 15;
/** Below the first a lamp is as good as white; from the others on it is fuller. */
const FULLNESS = [0.15, 0.45, 0.75] as const;

/** What a lamp gives now: a colour, `off` (also a white one), `gone` (not there or not reachable) or `plain` (it has no colours). */
export function lampStand(device: Device | undefined): LampStand | 'off' | 'gone' | 'plain' {
  if (!device?.available) return 'gone';
  const valueOf = (id: string): unknown => (Object.hasOwn(device.capabilities, id) ? device.capabilities[id]!.value : undefined);
  const has = (id: string): boolean => Object.hasOwn(device.capabilities, id);
  if (!has('light_hue')) return 'plain';
  const [hue, saturation] = [valueOf('light_hue'), valueOf('light_saturation')];
  // a lamp that never says whether it is on is off when it is dimmed to nothing
  const on = has('onoff') ? valueOf('onoff') === true : valueOf('dim') !== 0;
  if (!on || valueOf('light_mode') === 'temperature' || typeof hue !== 'number' || !Number.isFinite(hue)) return 'off';
  const full = typeof saturation === 'number' ? saturation : 1;
  const strength = FULLNESS.filter((least) => full >= least).length - 1;
  return strength < 0 ? 'off' : { hue: (Math.round((hue * 360) / HUE_STEP) * HUE_STEP) % 360, strength: strength as LampStand['strength'] };
}

const LAMP_SATURATION = [0.45, 0.65, 0.85] as const;

/** The base colour of a stand of a lamp. */
export function lampSeed({ hue, strength }: LampStand): string {
  const reach = LAMP_SATURATION[strength] / 2;
  // each channel of a hue in the middle of light and dark
  const channel = (offset: number): number => {
    const k = (offset + hue / 30) % 12;
    return 0.5 - reach * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return `#${[0, 8, 4].map((offset) => twoDigits(channel(offset))).join('')}`;
}

/** A value in the hue of a lamp, no fuller than the lamp (and `most`) and as light as it was; a colour nobody knows leaves it as it is. `turned`: so many degrees further. */
export function inLampColour(value: string, lamp: LampStand, tokens: Record<string, string>, most = Infinity, turned = 0): string {
  const own = Hct.fromInt(argbFromHex(lampSeed(lamp)));
  const [hue, chroma] = [(own.hue + turned + 360) % 360, Math.min(own.chroma, most)];
  const { turn, stops } = groundOf(value, tokens);
  const tinted = stops.map(({ colour }) => {
    if (!colour || colour.a === 0) return colour && 'transparent';
    const { tone } = Hct.fromInt(argbFromHex(written({ ...colour, a: 1 })));
    return `${hexFromArgb(Hct.from(hue, chroma, tone).toInt()).toLowerCase()}${colour.a === 1 ? '' : twoDigits(colour.a)}`;
  });
  if (tinted.includes(null)) return value;
  return turn === null ? tinted[0]! : `linear-gradient(${turn}deg, ${tinted.map((colour, i) => `${colour} ${Math.round(stops[i]!.at)}%`).join(', ')})`;
}

/** The grounds that tiles have, or lie on. */
const GROUNDS: ReadonlySet<string> = new Set(['--tile-bg', '--section-bg', ...TILE_GROUNDS]);
/** As full as the containers of the calm base are: a whole tile in the full colour of a lamp glares. */
const CALM = 36;
/** So far the hue of a ground goes out of the way of an alarm or a warning, in degrees: until it is a little more than clear of both. */
const WELL_CLEAR = 1.2;
const TURN = 3;
const TURNS = Array.from({ length: 20 }, (_, i) => (i + 1) * TURN);
/** The hue of an alarm: what is on its red side goes to pink first, and what is on the other to peach and yellow. */
const ALARM_HUE = 30;

/** A value of a look, by its name without dashes, in the colour of a lamp: a ground of a tile stays calm, and clear of an alarm. */
export function lampValue(name: string, lamp: LampStand, tokens: Record<string, string>): string {
  const [ground, still] = [`--${name}`, tokens[`--${name}`]!];
  if (!GROUNDS.has(ground)) return inLampColour(still, lamp, tokens);
  const [container] = coloursOf('var(--c-primary-container)', tokens) ?? [];
  const most = Math.max(CALM, container ? Hct.fromInt(argbFromHex(written({ ...container, a: 1 }))).chroma : 0);
  const tile = ground === '--section-bg' ? '--tile-frameless-bg' : ground;
  const { hue } = Hct.fromInt(argbFromHex(lampSeed(lamp)));
  const way = hue >= ALARM_HUE && hue < ALARM_HUE + 180 ? 1 : -1;
  for (const turn of [0, ...TURNS.map((by) => by * way), ...TURNS.map((by) => -by * way)]) {
    const colour = inLampColour(still, lamp, tokens, most, turn);
    if (clearOfSignals({ ...tokens, [ground]: colour }, [tile]).every((far) => far >= WELL_CLEAR)) return colour;
  }
  return inLampColour(still, lamp, tokens, most);
}

const SIGNALS = ['--tile-alert-bg', '--tile-icon-alert-bg', '--tile-warn-bg', '--tile-icon-warn-bg'];
/** So far from those the colour of a lamp stays: further than a tile has to, for nobody chose it and a red light is no danger. */
const CLEAR_BY = 0.1;
const TOWARDS = 8;

/** What own CSS reads as the colour of a lamp: as light as the main colour, and that colour when the lamp has none or is too near an alarm or a warning. */
export function lampOnPage(lamp: LampStand | null, tokens: Record<string, string>): string {
  const own = tokens['--c-primary']!;
  const main = coloursOf(own, tokens)?.[0];
  if (!lamp || !main) return own;
  const plain = written({ ...main, a: 1 });
  const asked = inLampColour(plain, lamp, tokens);
  const signals = SIGNALS.flatMap((name) => coloursOf(`var(${name})`, tokens) ?? []);
  const shown = Array.from({ length: TOWARDS }, (_, i) => mixOklab(asked, plain, i / TOWARDS));
  return shown.find((colour) => signals.every((signal) => distance(coloursOf(colour, tokens)![0]!, signal) >= CLEAR_BY)) ?? own;
}

/** Every colour that own CSS can read there one day, whatever the lamp gives then: with these it is judged beforehand. */
export function lampsOnPage(tokens: Record<string, string>): string[] {
  const lamps = Array.from({ length: 360 / HUE_STEP }, (_, i) => i * HUE_STEP).flatMap((hue) => ([0, 1, 2] as const).map((strength): LampStand => ({ hue, strength })));
  return [...new Set([null, ...lamps].map((lamp) => lampOnPage(lamp, tokens)))];
}

export type ColourWord = 'red' | 'orange' | 'yellow' | 'green' | 'turquoise' | 'blue' | 'purple' | 'pink';
/** Up to which hue each word goes, in degrees. */
const WORDS: readonly (readonly [below: number, word: ColourWord])[] = [
  [8, 'red'], [53, 'orange'], [68, 'yellow'], [158, 'green'], [188, 'turquoise'], [248, 'blue'], [293, 'purple'], [338, 'pink'], [361, 'red'],
];

/** The word for a colour, for everybody who does not see it. */
export function colourWord(seed: string): ColourWord {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(seed.slice(at, at + 2), 16)) as [number, number, number];
  const [most, span] = [Math.max(r, g, b), Math.max(r, g, b) - Math.min(r, g, b)];
  const sixth = span === 0 ? 0 : most === r ? (g - b) / span + 6 : most === g ? (b - r) / span + 2 : (r - g) / span + 4;
  const hue = (sixth * 60) % 360;
  return WORDS.find(([below]) => hue < below)![1];
}

export interface StepInput {
  style: Style;
  settings: ShownSettings;
  /** Whether the device asks for dark. */
  dark: boolean;
  live: LivePart;
  /** Whether a lamp has a part in it: a colour that nobody chose for a page, and that may stay for hours. */
  lamp?: boolean;
  /** What else has to read beside the letters of the dashboard itself, such as letters on a photo. */
  reads?(tokens: Record<string, string>): boolean;
}

export interface LiveStep {
  tokens: Record<string, string>;
  /** The base colour as one colour, for whoever needs a single one. */
  seed: string;
  /** What is shown of what was asked for. */
  live: LivePart;
  /** How many more tries it took; 0: everything that was asked for. */
  pulled: number;
}

/** How often a way back is halved: that of what is shown of values, and that of how clear the grounds in a base colour are. */
const HALVINGS = 6;
const CLEAR_HALVINGS = 5;

/** A step that may be left halfway: the same one goes along each time. */
export interface StepBegun {
  /** Whether it has been enough for now; asked after each try. */
  enough(): boolean;
  /** What is still to be done. */
  rest?: Iterator<undefined, LiveStep | null>;
}

/** Whether an alarm, or a warning, stands out beside a tile with this background, as it has to beside one that is off. */
const BESIDE = [dangerStandsOut, warnStandsOut].map((standsOut) =>
  (tile: string, tokens: Record<string, string>): boolean => standsOut({ ...tokens, '--tile-bg': tokens[tile]! }));

/** What a colour written in whole numbers may differ from itself. */
const ROUNDING = 0.005;

/** The value that a background takes over as it is. */
const TAKEN = /^var\(--([a-z0-9-]+)\)$/;

/** The base colour a look has of itself; the empty base has its own as long as nobody chose one. */
function fixedSeed({ style, settings, dark }: Omit<StepInput, 'live'>): string {
  const seed = isValidSeed(settings.seed) ? settings.seed : rustigExpressive.color.defaultSeed;
  return style.base === 'leeg' ? leegColours(resolveMode(settings.mode, dark), chosenAccent(seed)).roles['--c-primary']! : seed;
}

/** The look with nothing that follows. */
export const fixedStep = (input: Omit<StepInput, 'live'>): LiveStep =>
  ({ tokens: computeLook(input.style, input.settings, input.dark), seed: fixedSeed(input), live: {}, pulled: 0 });

/** Part of what was asked for; the rest is the fixed look. */
function partOf(live: LivePart, share: number, fixed: Record<string, string>): LivePart {
  if (share === 1) return live;
  return {
    ...(live.seed === undefined ? {} : { seed: seedShares(live).map(([seed, of]) => [seed, of * share] as const) }),
    ...(live.values === undefined ? {} : {
      values: Object.fromEntries(Object.entries(live.values).map(([name, value]) => [name, mixGround(fixed[`--${name}`] ?? value, value, share, fixed)])),
    }),
  };
}

/** A look, and what every step of it has to keep. */
interface Judge {
  /** The fixed look, which every step is held against. */
  fixed: Record<string, string>;
  /** Whether a step reads that has something of this; `shown`: what of it is in these. */
  good(tokens: Record<string, string>, live: LivePart, shown?: LivePart): boolean;
}

function judgeOf({ style, settings, dark, lamp, reads }: Omit<StepInput, 'live'>, asked: LivePart = {}): Judge {
  const fixed = computeLook(style, settings, dark);
  const own = Object.keys(ownLayers(style.values, resolveMode(settings.mode, dark)).components);
  const tiles = ['--tile-on-bg', ...(lamp ? ['--flow-bg'] : [])];
  // what a base colour of its own makes look like an alarm is no reason to let a lamp do that, where its colours can do without
  let clearest: Record<string, string> | null = null;
  const could = (): Record<string, string> => (clearest ??= computeLook(style, settings, dark, { ...asked, clear: CLEAREST }));
  const has = lamp === true && seedShares(asked).length > 0;
  const apart = BESIDE.flatMap((standsOut) =>
    tiles.filter((tile) => standsOut(tile, fixed) || (has && standsOut(tile, could()))).map((tile) => (tokens: Record<string, string>) => standsOut(tile, tokens)));
  /** Nor does any other kind of ordinary tile get such a colour of its own, unless the theme itself gives it one; a tile without a frame takes that of its section. */
  const ownGround = (values: Readonly<Record<string, string>>, tokens: Record<string, string>, tile: string): boolean =>
    [tile.slice(2), TAKEN.exec(tokens[tile]!)?.[1]].some((name) => name !== undefined && Object.hasOwn(values, name));
  const ownApart = (values: Readonly<Record<string, string>>, tokens: Record<string, string>): boolean =>
    TILE_GROUNDS.every((tile) => !ownGround(values, tokens, tile) || BESIDE.every((standsOut) => standsOut(tile, tokens) || !standsOut(tile, fixed)));
  /** Whatever lives keeps as clear of an alarm and a warning as the eye asks, or as the fixed look does where that is less. */
  const least = new Map<string, readonly number[]>();
  const leastOf = (tile: string): readonly number[] => {
    if (!least.has(tile)) {
      const looks = [fixed, ...(has ? [could()] : [])].map((look) => clearOfSignals(look, [tile]));
      least.set(tile, looks[0]!.map((_, i) => Math.min(1, Math.max(...looks.map((far) => far[i]!))) - ROUNDING));
    }
    return least.get(tile)!;
  };
  const clearOf = (live: LivePart, values: Readonly<Record<string, string>>, tokens: Record<string, string>): boolean => {
    const all = seedShares(live).length > 0;
    const living = ['--tile-bg', ...TILE_GROUNDS.filter((tile) => all || tiles.includes(tile) || ownGround(values, tokens, tile))];
    return clearOfSignals(tokens, living).every((far, i) => far >= leastOf(living[i >> 1]!)[i % 2]!);
  };
  /** The places to look at and how each reads in the fixed look: the same in every step, though what follows can be the first to say something of a block. */
  const places = new Map<string, { pairs: ReturnType<typeof pairsFor>; before: Map<string, number> }>();
  const placesOf = ({ values = {} }: LivePart) => {
    const names = Object.keys(values).map((name) => `--${name}`);
    const key = names.join(' ');
    const known = places.get(key);
    if (known) return known;
    const pairs = pairsFor(fixed, [...own, ...names]);
    const found = { pairs, before: new Map(legibility(fixed, pairs).map(({ id, ratio }) => [id, ratio])) };
    places.set(key, found);
    return found;
  };
  return {
    fixed,
    good(tokens, live, { values = {} } = live) {
      const { pairs, before } = placesOf(live);
      return legibility(tokens, pairs).every(({ id, ratio, ok }) => ok || ratio >= before.get(id)!) && dangerStandsOut(tokens) && warnStandsOut(tokens)
        && apart.every((still) => still(tokens)) && ownApart(values, tokens) && clearOf(live, values, tokens) && reads?.(tokens) !== false;
    },
  };
}

/** Says of one look which values can be shown over it as they are, so that a step would draw nothing of them back. Nothing is worked out twice. */
export function readsOver(look: Omit<StepInput, 'live'>): { fixed: Record<string, string>; reads(values: Readonly<Record<string, string>>): boolean } {
  const { fixed, good } = judgeOf(look);
  const known = new Map<string, boolean>();
  return {
    fixed,
    reads(values) {
      const key = JSON.stringify(values);
      if (!known.has(key)) {
        const live = { values };
        known.set(key, good(Object.keys(values).length === 0 ? fixed : computeLook(look.style, look.settings, look.dark, live), live));
      }
      return known.get(key)!;
    },
  };
}

/**
 * One step of a look that follows something. A base colour keeps its hue: where it would hide an alarm or a warning only its
 * grounds go out of their way (`clear` of a live part), no further than they have to. A value that does not read is drawn
 * towards the fixed one, and so is a base colour that nothing else helps; null: the fixed colours are what is shown. A place that is hard to read in the fixed look too gets no worse, and
 * danger and attention always stand out. Nor does a tile that is on come to look like either of them, or with a lamp a flow,
 * when it does not in the fixed look: a red lamp is no danger. In the chosen colours of a sky a flow may come a little nearer for
 * a few steps: drawing those back would make the sky jump. With `begun` it stops when that has had enough and
 * gives undefined; asked again it goes on from there.
 */
export function liveStep(input: StepInput): LiveStep | null;
export function liveStep(input: StepInput, begun: StepBegun): LiveStep | null | undefined;
export function liveStep(input: StepInput, begun?: StepBegun): LiveStep | null | undefined {
  const rest = begun?.rest ?? workOf(input);
  if (begun) begun.rest = rest;
  for (;;) {
    const { done, value } = rest.next();
    if (done) return value;
    if (begun?.enough()) return undefined;
  }
}

/** The least of a way from `least`, which is not enough, to `most`, which is: tried a few times, each time halfway. */
function* closest(least: number, most: number, halvings: number, enough: (at: number) => LiveStep | null): Generator<undefined, LiveStep | null, undefined> {
  let found: LiveStep | null = null;
  for (let [no, yes, left] = [least, most, halvings]; left > 0; left -= 1) {
    yield;
    const middle = (no + yes) / 2;
    const step = enough(middle);
    if (step) [found, yes] = [step, middle];
    else no = middle;
  }
  return found;
}

function* workOf(input: StepInput): Generator<undefined, LiveStep | null, undefined> {
  const { style, settings, dark, live } = input;
  const { fixed, good } = judgeOf(input, live);
  let pulled = -1;
  const at = (part: LivePart): LiveStep | null => {
    pulled += 1;
    const tokens = computeLook(style, settings, dark, part);
    if (!good(tokens, live, part)) return null;
    const seeds = seedShares(part);
    return { tokens, seed: blend([[fixedSeed(input), 1 - seeds.reduce((sum, [, of]) => sum + of, 0)], ...seeds]), live: part, pulled };
  };
  const whole = at(live);
  if (whole) return whole;
  const { values, ...colour } = live;
  // the base colour first, by itself: it keeps its hue, and only its grounds go out of the way of an alarm
  let base: LiveStep | null = null;
  if (seedShares(live).length > 0) {
    if (values) { yield; base = at(colour); }
    for (let clear = 1; !base && clear <= CLEAREST; clear += 1) {
      yield;
      const step = at({ ...colour, clear });
      if (step) base = (yield* closest(clear - 1, clear, CLEAR_HALVINGS, (middle) => at({ ...colour, clear: middle }))) ?? step;
    }
  }
  const followed: LivePart = base?.live ?? {};
  if (base) {
    if (!values) return { ...base, pulled };
    if (base.live.clear) {
      yield;
      const step = at({ ...followed, values });
      if (step) return step;
    }
  }
  // then what is left: the values towards the fixed ones, and a base colour that cannot be shown in any way as well
  const back = yield* closest(1, 0, HALVINGS, (away) => at(base ? { ...followed, ...partOf({ values: values! }, away, fixed) } : partOf(live, away, fixed)));
  const shown = back ?? base;
  return shown && { ...shown, pulled };
}
