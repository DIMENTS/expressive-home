import type { FileInfo } from '../../files/types';
import { isLiveLamp } from '../bases';
import { coloursOf, over, type Rgba } from '../legible';
import { lampsOnPage } from '../live';
import { photoGrounds } from '../page-photo';
import { assetsIn, type Pictures } from '../theme-assets';
import { CLEAR, bentBy, coloursIn as coloursOfValue, type Known } from './own-colours';
import { BLOCK_PARTS, HOLDING_PARTS, PLAN_PARTS, placeOf } from './parts';
import { NAMED_ASSETS, sanitizeCss, type SanitizedCss, type ScopeNames } from './sanitize';

const NEAR = 0.04;
const distance = (a: Rgba, b: Rgba): number => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b) / Math.sqrt(3);
/** What paints the face of a tile: its background in every form, and a shadow inside it. */
const PAINTING = new Set(['background', 'background-color', 'background-image', 'box-shadow']);

function hexColour(hex: string): Rgba {
  const full = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex;
  return { r: parseInt(full.slice(0, 2), 16) / 255, g: parseInt(full.slice(2, 4), 16) / 255, b: parseInt(full.slice(4, 6), 16) / 255, a: 1 };
}

/** A colour as a file has it: `#rrggbb`. */
const colourOf = (hex: string): Rgba => hexColour(hex.slice(1));

/** Every colour a written value names: hex colours, rgb() and references to the theme. */
function coloursIn(value: string, tokens: Record<string, string>): Rgba[] {
  const found: Rgba[] = [];
  for (const match of value.matchAll(/#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})\b/gi)) found.push(hexColour(match[1]!.toLowerCase()));
  for (const match of value.matchAll(/rgba?\(([^)]*)\)/gi)) {
    const parts = match[1]!.split(/[\s,/]+/).filter(Boolean).slice(0, 3);
    const channel = (part: string): number => (part.endsWith('%') ? Number(part.slice(0, -1)) / 100 : Number(part) / 255);
    if (parts.length === 3 && parts.every((part) => Number.isFinite(channel(part)))) found.push({ r: channel(parts[0]!), g: channel(parts[1]!), b: channel(parts[2]!), a: 1 });
  }
  for (const match of value.matchAll(/var\((--[a-z0-9-]+)\)/gi)) found.push(...(coloursOf(`var(${match[1]})`, tokens) ?? []));
  return found;
}

// ----- from version 2 on: also what own CSS draws inside a tile, and what is seen through it -----

/** What paints there: a filter can lay a shadow under what is drawn. */
const PAINTING_INSIDE = new Set([...PAINTING, 'filter']);
/**
 * And so do lines, on what can be made larger: a line around nothing is then as large as the tile, and so is one under its
 * letters or the shadow of those. On the box itself, and on a list, it stays a line. On a floor plan nothing is made larger,
 * but what is there is small, and an alarm has a ring and a line of its own.
 */
const LINES = /^(border(-(top|right|bottom|left))?(-color)?|border-style|outline(-color|-style)?|text-decoration(-color|-line)?|text-shadow)$/;
const lined = (part: string): boolean => placeOf(part) !== null || (PLAN_PARTS.includes(part) && part !== 'plan-drawing');
/** What is drawn in the colour of the letters when it names none: a line that has a style, one with the letters, and a shadow. */
const IN_LETTERS = /^(border|outline).*\b(solid|dashed|dotted|double|groove|ridge|inset|outset)\b|^text-decoration(-line)?:.*\b(underline|overline|line-through)\b|^(box|text)-shadow:(?!none)|^filter:.*drop-shadow\(/;

/**
 * Parts that lie in the same place: what own CSS paints there, and the values of the theme. `open`: it need not be there;
 * `times`: how often it can be there, each time over the one before.
 */
interface Layer { parts: readonly string[]; tokens: readonly string[]; open: boolean; tile: boolean; times?: number }
/** From the bottom up. What is in a list of its own lies on what is before that list, and beside what comes after it. */
type Layers = readonly (Layer | Layers)[];

/** How many blocks of a template can be in each other, and the parts of those that hold others. */
export const MOST_IN_EACH_OTHER = 6;
const HOLDING_BLOCKS: readonly string[] = HOLDING_PARTS.filter((part) => part === 'block' || BLOCK_PARTS.includes(part));

/**
 * A template draws the whole face of its tile: blocks lie in each other, the last of them holds nothing. Of those that hold
 * nothing as many can lie on each other as well, where a block lays what it holds over each other.
 */
const TEMPLATE: Layers = [
  { parts: ['tpl'], tokens: [], open: true, tile: true },
  { parts: HOLDING_BLOCKS, tokens: [], open: true, tile: true, times: MOST_IN_EACH_OTHER - 1 },
  { parts: ['block', ...BLOCK_PARTS], tokens: [], open: true, tile: true, times: MOST_IN_EACH_OTHER - 1 },
];

/**
 * A floor plan, in the place of the tiles of its section: the floor under the drawing, a room on it, what stands there, and
 * the plate of a name or the pill of a value. An alarm on it is a small label, so that each of these can look like one.
 */
const PLAN: Layers = [
  { parts: ['plan-drawing'], tokens: ['--plan-floor'], open: false, tile: true },
  { parts: [], tokens: ['--plan-room'], open: true, tile: true },
  { parts: ['plan-room'], tokens: [], open: true, tile: true },
  { parts: ['plan-item'], tokens: ['--plan-item'], open: true, tile: true },
  { parts: ['plan-name', 'plan-value'], tokens: ['--plan-plate', '--plan-pill-bg'], open: true, tile: true },
];
/** What holds no letters: a colour for those is one to draw with. */
const DRAWN: readonly string[] = ['plan-room', 'plan-item'];
/** What the dashboard draws in the colour of its letters: a bar, the line of a ring or a chart, and an icon, of which the drawing can be solid. */
const FILLED: readonly string[] = ['block-bar', 'block-ring', 'block-icon', 'block-chip', 'block-image', 'block-chart'];
/** Those that can have that colour from whatever they are in, until something says it of themselves: of a photo what stands for one that is shown whole. */
const HANDED: readonly string[] = ['block-bar', 'block-ring', 'block-icon', 'block-image', 'block-chart'];
/** Where a template has its first colour from: the letters of its tile. That counts once own CSS says something of the blocks; until then all of these are small. */
const LETTERED: readonly string[] = ['tile', 'tile-inside', 'flow'];

/**
 * What a tile is drawn on and with: a section without a frame has no surface, and of the parts without a value of the theme
 * own CSS may leave any alone.
 */
const LAYERS: Layers = [
  { parts: ['page'], tokens: ['--page-bg'], open: false, tile: false },
  { parts: ['page-backdrop'], tokens: [], open: true, tile: false },
  // a pop-up lies over the page, in a colour of its own
  { parts: [], tokens: ['--c-surface-container-low'], open: true, tile: false },
  { parts: ['popup-backdrop'], tokens: [], open: true, tile: false },
  { parts: ['section'], tokens: ['--section-bg'], open: true, tile: false },
  { parts: ['section-backdrop'], tokens: [], open: true, tile: false },
  PLAN,
  // two kinds of tiles have a name and a colour of their own; one that starts a flow has an icon and a name on it, or a template, and a camera a frame around its picture
  [
    { parts: ['flow'], tokens: ['--flow-bg'], open: false, tile: true },
    { parts: ['tile-inside'], tokens: [], open: true, tile: true },
    { parts: ['tile-backdrop'], tokens: [], open: true, tile: true },
    { parts: ['tile-head'], tokens: [], open: true, tile: true },
    { parts: ['tile-text'], tokens: [], open: true, tile: true },
    { parts: ['tile-icon', 'tile-name'], tokens: [], open: true, tile: true },
    ...TEMPLATE,
  ],
  [
    { parts: ['camera'], tokens: ['--camera-bg'], open: false, tile: true },
    { parts: ['tile-inside'], tokens: [], open: true, tile: true },
    { parts: ['tile-backdrop'], tokens: [], open: true, tile: true },
    { parts: ['camera-frame'], tokens: [], open: true, tile: true },
    // what its picture stands in has that colour once more, and its words lie over that
    { parts: [], tokens: ['--camera-bg'], open: true, tile: true },
    { parts: ['tile-head'], tokens: [], open: true, tile: true },
    { parts: ['tile-text'], tokens: [], open: true, tile: true },
    { parts: ['tile-icon', 'tile-name', 'tile-state'], tokens: [], open: true, tile: true },
  ],
  { parts: ['tile'], tokens: ['--tile-bg', '--tile-on-bg', '--tile-frameless-bg'], open: false, tile: true },
  { parts: ['tile-inside'], tokens: [], open: true, tile: true },
  { parts: ['tile-backdrop'], tokens: [], open: true, tile: true },
  // what a tile shows beside its words
  [{ parts: ['slider', 'mood', 'person', 'variable', 'timeline-item'], tokens: [], open: true, tile: true }],
  // a chart can be in a strip
  [{ parts: ['chart-strip'], tokens: [], open: true, tile: true }, { parts: ['chart'], tokens: [], open: true, tile: true }],
  TEMPLATE,
  // a list stands beside the head of its tile, and a line of it lies on the list
  { parts: ['tile-head', 'list'], tokens: [], open: true, tile: true },
  { parts: ['tile-text', 'list-item'], tokens: [], open: true, tile: true },
  { parts: ['tile-icon', 'tile-name', 'tile-state', 'tile-value'], tokens: [], open: true, tile: true },
  { parts: ['tile-picture'], tokens: [], open: true, tile: true },
];
/** The layers of these that the theme paints. */
const plainOf = (layers: Layers): readonly Layer[] => layers.filter((layer): layer is Layer => 'parts' in layer && layer.tokens.length > 0);
/** Those of an ordinary tile, and those of a floor plan that something of it lies on. */
const PLAIN_TILE = plainOf(LAYERS);
const PLAIN_PLAN = [...PLAIN_TILE.filter(({ tile }) => !tile), ...plainOf(PLAN.slice(0, 2))];
/** What a part inside a tile is in, from the inside out: what is done to that as a whole is done to the part as well. */
const HELD_IN: Readonly<Record<string, readonly (string | readonly string[])[]>> = {
  'tile-icon': ['tile-head'], 'tile-picture': ['tile-icon', 'tile-head'], 'tile-text': ['tile-head'], 'tile-name': ['tile-text', 'tile-head'], 'tile-state': ['tile-text', 'tile-head'], 'tile-value': ['tile-text', 'tile-head'],
  // any of the blocks that hold others, whichever it is in
  ...Object.fromEntries(['block', ...BLOCK_PARTS].map((part) => [part, [HOLDING_BLOCKS, 'tpl']])),
};

interface Declaration { property: string; value: string }
interface Rule { selectors: string[][]; declarations: Declaration[] }

const declarationsOf = (block: string): Declaration[] => block.split(';').flatMap((declaration) => {
  const at = declaration.indexOf(':');
  return at < 0 ? [] : [{ property: declaration.slice(0, at).trim(), value: declaration.slice(at + 1).trim() }];
});

/** The rules for parts and the keyframes of checked CSS, whatever they are in. */
function rulesOf(css: string): { rules: Rule[]; keyframes: Map<string, Declaration[]> } {
  // a picture that is written out says nothing here, and what is in it is no CSS; a file of the house has its name
  const text = css.replace(/url\("(?!asset:)[^"]*"\)/g, 'url()');
  return {
    rules: [...text.matchAll(/((?:mh-app::part\([^)]*\)[^,{]*,?)+)\{([^}]*)\}/g)].map(([, names, block]) => ({
      selectors: [...names!.matchAll(/::part\(([^)]*)\)/g)].map((match) => match[1]!.split(' ')), declarations: declarationsOf(block!),
    })),
    keyframes: new Map([...text.matchAll(/@keyframes ([\w-]+)\{((?:[^{}]*\{[^{}]*\})*)\}/g)].map(([, name, stops]) => [name!, [...stops!.matchAll(/\{([^{}]*)\}/g)].flatMap(([, block]) => declarationsOf(block!))])),
  };
}

// A panel waits for this, on CSS of someone else that nobody allowed yet: past so many colours of one part, and so many that can lie
// beneath the next, only what comes nearest to an alarm is followed; of the ways to fade or to bend them some from all over.
const MOST_COLOURS = 64;
const MOST_GROUNDS = 400;
/** The same for what lies beside the head of a tile: there are more of those, each with little on it. */
const MOST_BESIDE = 80;
const MOST_CHANGES = 16;
const MOST_PLAIN = 16;

/** Every colour these declarations can give a part, with what they draw around it where that counts. */
const paintedBy = (part: string, declarations: readonly Declaration[], known: Known): Rgba[] => (
  [...new Set(declarations.filter(({ property }) => PAINTING_INSIDE.has(property) || (lined(part) && LINES.test(property)) || (property === 'color' && (DRAWN.includes(part) || FILLED.includes(part)))).map(({ property, value }) => `${property}:${value}`))].flatMap((painting) => {
    const own = coloursOfValue(painting.slice(painting.indexOf(':') + 1), known);
    if (own.length === 0 && IN_LETTERS.test(painting)) return known.letters;
    return own.length === 0 && painting.startsWith('background:') && !painting.includes('url(') ? [CLEAR] : own;
  }));

type Change = (colour: Rgba) => Rgba;
/** Of a great many that differ little no more than so many, from the first to the last. */
const spread = <T>(all: readonly T[], most: number): readonly T[] => (all.length <= most ? all : Array.from({ length: most }, (_, at) => all[Math.round((at * (all.length - 1)) / (most - 1))]!));
const valuesOf = (declarations: readonly Declaration[], name: string): string[] => [...new Set(declarations.filter(({ property }) => property === name).map(({ value }) => value))];
/** What these filters make of other colours than are written. */
const bendsOf = (filters: readonly string[]): readonly Change[] => spread([...filters].sort().map(bentBy).filter((bend) => bend !== null), MOST_CHANGES);

/** What these declarations do to all that is drawn in a part: how far it fades, and what a filter then makes of its colours. */
function changesOf(declarations: readonly Declaration[]): (readonly Change[])[] {
  const faded = [...new Set(valuesOf(declarations, 'opacity').map((value) => parseFloat(value) / (value.endsWith('%') ? 100 : 1)))].sort((one, other) => one - other);
  return [spread(faded, MOST_CHANGES).map((by): Change => (colour) => ({ ...colour, a: colour.a * by })), bendsOf(valuesOf(declarations, 'filter'))];
}

/** One number for every colour that is the same in so many steps. */
const cellOf = ({ r, g, b, a }: Rgba, steps: number): number => ((Math.round(r * steps) * (steps + 1) + Math.round(g * steps)) * (steps + 1) + Math.round(b * steps)) * (steps + 1) + Math.round(a * steps);

/** Each colour once. */
const unlike = (colours: readonly Rgba[]): readonly Rgba[] => [...new Map(colours.map((colour) => [cellOf(colour, 255), colour])).values()];

/** No more than so many, the nearest first. */
const nearest = <T>(all: readonly T[], most: number, far: (own: T) => number): readonly T[] => (
  all.length <= most ? all : all.map((own) => ({ own, far: far(own) })).sort((one, other) => one.far - other.far).slice(0, most).map(({ own }) => own));

/** Works out what a part has once, however many times it is asked. */
function once<T>(read: (part: string) => T): (part: string) => T {
  const before = new Map<string, T>();
  return (part) => {
    if (!before.has(part)) before.set(part, read(part));
    return before.get(part)!;
  };
}

/** What checked CSS says, whatever look it is held against. */
interface Said {
  every: readonly Declaration[];
  /** The values of the theme that it sets anywhere. */
  set: ReadonlyMap<string, ReadonlySet<string>>;
  /** Of one part all rules together: what only a free part may set stands in a rule of its own. */
  of: (part: string) => readonly Declaration[];
}

function saidIn(css: string): Said {
  const { rules, keyframes } = rulesOf(css);
  const every = [...rules.flatMap(({ declarations }) => declarations), ...[...keyframes.values()].flat()];
  const set = new Map<string, Set<string>>();
  for (const { property, value } of every) if (property.startsWith('--')) set.set(property, (set.get(property) ?? new Set()).add(value));
  const of = once((part): Declaration[] => {
    const own = rules.filter(({ selectors }) => selectors.some((names) => names.includes(part) && !names.includes('alert'))).flatMap(({ declarations }) => declarations);
    const moves = [...valuesOf(own, 'animation'), ...valuesOf(own, 'animation-name')].flatMap((value) => value.split(/[\s,]+/));
    return [...own, ...[...new Set(moves)].flatMap((name) => keyframes.get(name) ?? [])];
  });
  return { every, set, of };
}

/** What can be seen somewhere; `own`: something of own CSS is seen in it. */
interface Ground { colour: Rgba; own: boolean }

/**
 * What a tile can look like with own CSS, and whether that comes near an alarm: every layer in every colour, over all that can
 * lie beneath. `there`: whether a block of a template can be on it.
 */
function insideFakes({ every, set, of: saidOf }: Said, tokens: Record<string, string>, alarm: Rgba, pictures: Pictures, there: (part: string) => boolean): boolean {
  let lamps: readonly string[] | null = null;
  const given = (name: string): readonly string[] => {
    // what a light has now says nothing of later: clear of an alarm by itself, it can be one in what own CSS makes of it
    if (isLiveLamp(name)) return (lamps ??= lampsOnPage(tokens));
    const value = tokens[name];
    return value === undefined ? [] : [value];
  };
  const far = (colour: Rgba): number => distance(colour, alarm);
  const near = (colour: Rgba): boolean => far(colour) < NEAR;

  // the theme by itself, also for what a value of own CSS says of one it is itself
  const theme: Known = { valuesOf: given, letters: [], read: new Map() };
  const white: readonly Ground[] = [{ colour: { r: 1, g: 1, b: 1, a: 1 }, own: false }];
  const plainOn = (layers: readonly Layer[]): readonly Rgba[] => layers.reduce<readonly Rgba[]>((under, { tokens: names, open }) => (
    unlike([...(open ? [CLEAR] : []), ...names.flatMap((name) => coloursOfValue(`var(${name})`, theme))].flatMap((top) => under.map((colour) => over(top, colour)))).slice(0, MOST_PLAIN)), [white[0]!.colour]);
  /** How far from an alarm a colour is at its best, on a tile or on a floor plan as the theme has it. */
  const seenOn = (layers: readonly Layer[]): (colour: Rgba) => number => {
    const [plain, before] = [plainOn(layers), new Map<number, number>()];
    return (colour) => {
      if (colour.a === 1) return far(colour);
      const cell = cellOf(colour, 255);
      if (!before.has(cell)) before.set(cell, Math.min(...plain.map((under) => far(over(colour, under)))));
      return before.get(cell)!;
    };
  };
  const [onTile, onPlan] = [seenOn(PLAIN_TILE), seenOn(PLAIN_PLAN)];
  const few = (colours: readonly Rgba[], most = MOST_COLOURS, seen = onTile): readonly Rgba[] => (
    colours.length <= most ? colours : nearest(unlike(colours), most, seen));
  const letters = few([...new Set(['var(--tile-fg)', 'var(--tile-on-fg)', ...valuesOf(every, 'color')])].flatMap((value) => coloursOfValue(value, theme)));
  const known: Known = { valuesOf: (name) => [...given(name), ...set.get(name) ?? []], letters, few, pictures: (name) => pictures(name).map(colourOf), read: new Map() };
  if ([...set.values()].some((values) => [...values].some((value) => coloursOfValue(value, known).some(near)))) return true;

  const painted = once((part): readonly Rgba[] => {
    const seen = PLAN_PARTS.includes(part) ? onPlan : onTile;
    const heldIn = HELD_IN[part] ?? [];
    const around = HANDED.includes(part) && there(part) ? heldIn.flat() : [];
    const handed = [...around, ...(around.length > 0 && [part, ...around].some((own) => saidOf(own).length > 0) ? LETTERED : [])].flatMap(saidOf).filter(({ property }) => property === 'color');
    return [part, ...heldIn].flatMap((own) => changesOf([own].flat().flatMap(saidOf)))
      .reduce((colours, changes) => few([...colours, ...changes.flatMap((change) => colours.map(change))], MOST_COLOURS, seen), few(paintedBy(part, [...saidOf(part), ...handed], known), MOST_COLOURS, seen));
  });

  const fewGrounds = (grounds: readonly Ground[], most: number): readonly Ground[] => nearest(grounds, most, ({ colour, own }) => (own ? far(colour) : -1));
  // the photo of the theme lies where own CSS can draw behind the page, and own CSS decides what it is seen through
  const photo = photoGrounds(tokens, pictures);
  const fakes = (layers: Layers, beneath: readonly Ground[], most: number): boolean => {
    let grounds = fewGrounds(beneath, most);
    for (const layer of layers) {
      if (!('parts' in layer)) {
        if (fakes(layer, grounds, MOST_BESIDE)) return true;
        continue;
      }
      const { parts: names, tokens: surfaces, open, tile, times = 1 } = layer;
      const glass = bendsOf(names.flatMap((part) => valuesOf(saidOf(part), 'backdrop-filter')));
      const [before, after] = [theme, known].map((from) => surfaces.flatMap((name) => coloursOfValue(`var(${name})`, from))) as [Rgba[], Rgba[]];
      const own = [...few([...after.filter((colour) => !before.some((other) => other.a === colour.a && distance(other, colour) === 0)), ...names.flatMap(painted)], MOST_COLOURS, layers === PLAN ? onPlan : onTile), ...(names.includes('page-backdrop') ? photo : [])];
      const tops: Ground[] = [...[...(open ? [CLEAR] : []), ...before].map((colour) => ({ colour, own: false })), ...own.map((colour) => ({ colour, own: true }))];
      // once more it says nothing new of what it lay on already: only of what it made of that
      let fresh = grounds;
      for (let time = 0; time < times && fresh.length > 0; time += 1) {
        // glass changes what lies beneath it
        const under = glass.length === 0 ? fresh : fewGrounds([...fresh, ...glass.flatMap((bend) => fresh.map(({ colour }) => ({ colour: bend(colour), own: true })))], most);
        const all = new Map<number, Ground>();
        const see = (ground: Ground): void => {
          const cell = cellOf(ground.colour, 100) * 2 + Number(ground.own);
          if (!all.has(cell)) all.set(cell, ground);
        };
        if (time > 0) grounds.forEach(see);
        for (const top of tops) {
          const { a } = top.colour;
          // through what is not to be seen it stays as it was, and under what is solid nothing is left of it
          (a === 0 ? under : a === 1 ? [top] : under.map((ground) => ({ colour: over(top.colour, ground.colour), own: top.own || ground.own }))).forEach(see);
        }
        if (tile && [...all.values()].some(({ colour, own: shows }) => shows && near(colour))) return true;
        const there = new Set(grounds);
        grounds = fewGrounds([...all.values()], most);
        fresh = grounds.filter((ground) => !there.has(ground));
      }
    }
    return false;
  };
  return fakes(LAYERS, white, MOST_GROUNDS);
}

/** What was judged lately: a panel asks the same again every time it is drawn. */
const judged = new Map<string, boolean>();
const MOST_JUDGED = 8;
/** The values of a look as text, written once: every piece of own CSS is held against the same looks. */
const written = new WeakMap<Record<string, string>, string>();
function textOf(tokens: Record<string, string>): string {
  const text = written.get(tokens) ?? JSON.stringify(tokens);
  written.set(tokens, text);
  return text;
}

/**
 * Whether own CSS gives plain tiles the colour of an alarm: then a real alarm no longer stands out. Read from what the
 * page would use of it: the rules for tiles that are not an alarm, in any form that paints them, and values of the
 * theme that it sets anywhere (they reach the tiles below). From version 2 on every part inside a tile counts as its
 * face, with what is seen through it: also the photo of the theme behind the page. `pictures`: the colours of the files
 * of the house; without it, and of a picture that is written out in the CSS, nothing is known. `scope`: it is the CSS of
 * one template, with the names there are in that.
 */
export function cssFakesAlarm(text: string, tokens: Record<string, string>, version = 1, pictures: Pictures = () => [], scope?: ScopeNames): boolean {
  if (text.trim() === '') return false;
  const named = version >= 2 ? [...assetsIn(text), ...assetsIn(tokens['--page-photo'] ?? '')] : [];
  const what = [JSON.stringify([version, named.map(pictures), ...(scope ? [[...scope]] : [])]), textOf(tokens), text].join('\n');
  const before = judged.get(what);
  if (before !== undefined) return before;
  const fakes = judge(text, tokens, version, pictures, scope);
  judged.set(what, fakes);
  if (judged.size > MOST_JUDGED) judged.delete(judged.keys().next().value!);
  return fakes;
}

/** The colours of an alarm on a tile: that of the tile, and that of its icon. */
const ALARMS = ['--tile-alert-bg', '--tile-icon-alert-bg'];

/** Whether a picture is mostly the red of an alarm: by what it has most of, or by all its colours together. Some red in it says nothing. */
export function looksLikeAlarm({ colours = [], average }: Pick<FileInfo, 'colours' | 'average'>, tokens: Record<string, string>): boolean {
  const alarms = ALARMS.flatMap((name) => coloursOf(tokens[name] ?? '', tokens) ?? []);
  return [colours[0], average].some((own) => own !== undefined && alarms.some((alarm) => distance(colourOf(own), alarm) < NEAR));
}

/** The same rules for the parts of the page that the names in a template stand for. */
const onParts = (css: string, scope: ScopeNames): string => css.replace(/\[part~="([^"]*)"\]/g, (_, name: string) => (scope.get(name) ?? []).map((part) => `mh-app::part(${part})`).join(','));

/** What the page uses of the CSS that was read last, and from version 2 on what that says: the same is held against every look, right after each other. */
let lastRead: { text: string; version: number; scope: ScopeNames | undefined; css: SanitizedCss; inside: Said | null } | null = null;
function usedOf(text: string, version: number, scope: ScopeNames | undefined): { css: SanitizedCss; inside: Said | null } {
  if (lastRead?.text !== text || lastRead.version !== version || lastRead.scope !== scope) {
    const css = sanitizeCss(text, { list: 'wide', keyframes: 'k', version, assets: NAMED_ASSETS, ...(scope ? { scope } : {}) });
    const sheets = [css.dashboard, css.effects.dashboard, css.plain.dashboard].join('');
    lastRead = { text, version, scope, css, inside: version >= 2 ? saidIn(scope ? onParts(sheets, scope) : sheets) : null };
  }
  return lastRead;
}

function judge(text: string, tokens: Record<string, string>, version: number, pictures: Pictures, scope?: ScopeNames): boolean {
  const alarm = coloursOf(tokens['--tile-alert-bg'] ?? '', tokens)?.[0];
  if (!alarm) return false;
  const { css: { dashboard }, inside } = usedOf(text, version, scope);
  if (inside) {
    const inIt = scope && new Set([...scope.values()].flat());
    return insideFakes(inside, tokens, alarm, pictures, (part) => inIt?.has(part) ?? true);
  }
  const near = (value: string): boolean => coloursIn(value, tokens).some((colour) => distance(colour, alarm) < NEAR);
  for (const rule of dashboard.matchAll(/((?:mh-app::part\([^)]*\)[^,{]*,?)+)\{([^}]*)\}/g)) {
    const selectors = [...rule[1]!.matchAll(/::part\(([^)]*)\)/g)].map((match) => match[1]!.split(' '));
    const plainTile = selectors.some((names) => (names.includes('tile') || names.includes('tile-icon')) && !names.includes('alert'));
    for (const declaration of rule[2]!.split(';')) {
      const at = declaration.indexOf(':');
      if (at < 0) continue;
      const property = declaration.slice(0, at);
      const value = declaration.slice(at + 1);
      if (property.startsWith('--') && near(value)) return true;
      if (plainTile && PAINTING.has(property) && near(value)) return true;
    }
  }
  return false;
}
