import type { TileSpec } from '../../dashboard/types';
import type { FreePlace } from './free-places';

/**
 * The newest version of own CSS this app reads. A name keeps its meaning in every version; a later version only adds
 * names, and only CSS of that version can use them. States are part names too, on the same element (`tile on`).
 * Nothing else of the page has a part name.
 */
export const PARTS_VERSION = 2;

/** The parts own CSS of version 1 reaches: this list never changes. */
export const PART_NAMES_1: readonly string[] = Object.freeze([
  'page', 'rail', 'rail-item', 'nav-bar', 'nav-item', 'header', 'greeting', 'date', 'chip',
  'section', 'section-title', 'section-count',
  'hero', 'hero-title', 'hero-number', 'hero-unit', 'hero-line', 'hero-stat',
  'tile', 'tile-icon', 'tile-name', 'tile-state', 'tile-value',
  'slider', 'slider-fill', 'slider-track', 'flow',
  'chart', 'chart-line', 'chart-area',
  'mood', 'person', 'variable', 'timeline-item', 'chart-strip',
  'rest', 'rest-clock', 'rest-date', 'rest-weather', 'rest-stat',
  'kiosk-lock', 'wall-message',
  'camera', 'camera-badge', 'camera-meta',
]);

/** The blocks a template on a tile is made of, each kind by its name. */
export const BLOCK_PARTS: readonly string[] = Object.freeze([
  'block-stack', 'block-row', 'block-grid', 'block-layer', 'block-spacer', 'block-icon', 'block-name', 'block-state', 'block-value', 'block-text',
  'block-image', 'block-chart', 'block-bar', 'block-ring', 'block-chip', 'block-slider', 'block-dial', 'block-toggle', 'block-buttons',
]);
/** The face a template draws on a tile, any block in it, and each kind of block. */
const TEMPLATE_PARTS: readonly string[] = ['tpl', 'block', ...BLOCK_PARTS];
/**
 * What version 2 adds, by the place it is in: the parts of an inside that own CSS draws itself. They are in the page only
 * where a place is free, but for those of `IN_BOTH`. Kept for later, never to be used for something else: `block-` with
 * another name.
 */
const ADDED: Readonly<Record<FreePlace, readonly string[]>> = {
  tile: ['tile-inside', 'tile-backdrop', 'tile-head', 'tile-text', 'tile-controls', 'tile-picture', 'camera-frame', ...TEMPLATE_PARTS],
  section: ['section-backdrop', 'section-head', 'section-icon'],
  hero: ['hero-inside', 'hero-backdrop'],
  page: ['page-backdrop'],
  rest: ['rest-backdrop', 'rest-inside'],
  popup: ['popup-backdrop'],
};
/**
 * The drawing of a floor plan, with a room, a piece of furniture, a name and a value on it. What lies over it has no name:
 * the points, the real state of a lock or a door, alarms and buttons.
 */
export const PLAN_PARTS: readonly string[] = Object.freeze(['plan-drawing', 'plan-room', 'plan-item', 'plan-name', 'plan-value']);
/** What version 2 adds that is inside no place: a list, with a line of it, and a floor plan. */
const ADDED_PLAIN: readonly string[] = ['list', 'list-item', ...PLAN_PARTS];
/** What version 2 adds that is on a tile as it always is as well: a rule for one of these makes no tile free. */
const IN_BOTH = new Set([...ADDED_PLAIN, 'tile-picture', ...TEMPLATE_PARTS]);
/** The parts of version 1 that are inside a place as well, when it is free. */
const INSIDE_TOO: Readonly<Partial<Record<FreePlace, readonly string[]>>> = {
  tile: ['tile-icon', 'tile-name', 'tile-state', 'tile-value'],
  section: ['section-title', 'section-count'],
  hero: ['hero-title', 'hero-number', 'hero-unit', 'hero-line', 'hero-stat'],
  rest: ['rest-clock', 'rest-date', 'rest-weather', 'rest-stat'],
};

/** Every part own CSS of the newest version reaches. */
export const PART_NAMES: readonly string[] = Object.freeze([...PART_NAMES_1, ...Object.values(ADDED).flat(), ...ADDED_PLAIN]);

export const STATE_NAMES: readonly string[] = Object.freeze(['on', 'off', 'alert', 'warn', 'unavailable', 'wide', 'active', 'own-colour', 'night', 'frameless', 'panel']);

/** One for every kind of tile; the type keeps the list whole. */
const KINDS: Readonly<Record<TileSpec['kind'], true>> = {
  light: true, switch: true, sensor: true, multi: true, tank: true, button: true, generic: true, flow: true, climate: true, cover: true, media: true, guard: true,
  fan: true, vacuum: true, appliance: true, charger: true, car: true, mower: true, fridge: true, cooking: true, humidity: true, camera: true, widget: true,
};
/** The kind of a tile as a state, from version 2 on: `kind-light`. A tile has one. */
export const KIND_STATES: readonly string[] = Object.freeze(Object.keys(KINDS).map((kind) => `kind-${kind}`));

/** The parts that not every tile has, with the kinds a rule for one asks to be free: a tile with a template is free by itself. */
const ONLY_ON: ReadonlyMap<string, readonly string[]> = new Map<string, readonly string[]>([['camera-frame', ['kind-camera']], ...TEMPLATE_PARTS.map((name) => [name, []] as const)]);
/** These kinds, as states; null for a part of every tile. */
export const kindsFor = (part: string): readonly string[] | null => ONLY_ON.get(part) ?? null;

/** On every part of an inside that is drawn freely. The dashboard alone says it: own CSS cannot name it. */
export const FREE_STATE = 'free';

/** The outer layer of every inside: the dashboard holds its place, its size and its layer. */
export const OUTER_PARTS: readonly string[] = Object.freeze(['tile-inside', 'section-head', 'section-backdrop', 'hero-inside', 'page-backdrop', 'rest-inside', 'rest-backdrop', 'popup-backdrop']);

/** The parts of an inside that hold others with letters: no letter sizes, which would add up to less, or more, than each of them may have. */
export const HOLDING_PARTS: readonly string[] = Object.freeze([
  'tile-inside', 'tile-head', 'tile-text', 'section-head', 'hero-inside', 'rest-inside',
  'tpl', 'block', 'block-stack', 'block-row', 'block-grid', 'block-layer', 'block-ring', 'block-dial',
]);

/** The boxes themselves: the dashboard's, with an inside that can be free. */
export const BOX_PARTS: readonly string[] = Object.freeze(['tile', 'section', 'hero', 'page', 'rest']);

/** What is touched: it can be given another place, and nothing that hides or bends it. */
export const CONTROL_PARTS: readonly string[] = Object.freeze(['tile-controls', 'hero-stat']);

/**
 * The parts that hold other parts: no letter sizes and no decoration with ::before/::after, which would add up over or
 * push away what they hold. Space and a border only on a tile and on a list: on the others it would press on what they hold.
 */
export const CONTAINER_PARTS: readonly string[] = Object.freeze(['page', 'rail', 'nav-bar', 'header', 'section', 'hero', 'tile', 'slider', 'chart', 'rest', 'camera', 'list', 'plan-drawing']);

/** The parts a picture (`url(data:…)`) may lie on: large surfaces, never a tile, so a picture cannot pass for a state. */
export const PICTURE_PARTS: readonly string[] = Object.freeze(['page', 'section', 'hero', 'rest']);

const PARTS_1 = new Set(PART_NAMES_1);
const PARTS = new Set(PART_NAMES);
const STATES_1 = new Set(STATE_NAMES);
const STATES = new Set([...STATE_NAMES, ...KIND_STATES]);
const PLACES = new Map([ADDED, INSIDE_TOO].flatMap((table) => (Object.entries(table) as [FreePlace, readonly string[]][]).flatMap(([place, names]) => names.map((name) => [name, place] as const))));

/** Whether own CSS of this version can name a part or a state; without a version, the first. */
export const isPart = (name: string, version = 1): boolean => (version >= 2 ? PARTS : PARTS_1).has(name);
export const isState = (name: string, version = 1): boolean => (version >= 2 ? STATES : STATES_1).has(name);
/** The place a part is inside of, where it can be drawn freely; null for a part that keeps the lists of version 1. */
export const placeOf = (part: string): FreePlace | null => PLACES.get(part) ?? null;
/** A part that is only there where its place is free. */
export const onlyFree = (part: string): boolean => PARTS.has(part) && !PARTS_1.has(part) && !IN_BOTH.has(part);
/** A part of the rest screen: its CSS comes from the device and the house, never from a dashboard. */
export const isRestPart = (name: string): boolean => name === 'rest' || name.startsWith('rest-');
