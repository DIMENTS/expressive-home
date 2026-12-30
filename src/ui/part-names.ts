import { BLOCK_PARTS, FREE_STATE, KIND_STATES, PLAN_PARTS as PLAN_NAMES } from '../theme/css/parts';

/**
 * What each layer passes up of the parts own CSS can reach (`exportparts`), from a tile to the app. The names are the
 * list of `src/theme/css/parts.ts`; a test walks the whole app and checks that every part arrives there.
 */
const join = (...lists: string[]): string => [...new Set(lists.join(',').split(',').map((name) => name.trim()).filter(Boolean))].join(', ');

const TILE_STATES = 'on, off, alert, warn, unavailable, wide';
/** The kinds of tiles, which a tile says of itself. */
const TILE_KINDS = KIND_STATES.join(', ');
/** What is inside a place that own CSS draws itself, with the state it then has. */
const TILE_INSIDE = join('tile-inside, tile-backdrop, tile-head, tile-text, tile-controls, camera-frame, tpl, block', ...BLOCK_PARTS, FREE_STATE);
/** What own CSS draws of a widget that has a shadow tree of its own, with the states that go with it. */
export const FACE_INSIDE = join('tile-head, tile-icon, tile-name, tile-state', TILE_STATES, FREE_STATE, 'kind-widget');
const SECTION_INSIDE = join('section-backdrop, section-head, section-icon', FREE_STATE);
const HERO_INSIDE = join('hero-inside, hero-backdrop', FREE_STATE);
const REST_INSIDE = join('rest-backdrop, rest-inside', FREE_STATE);
export const SLIDER_PARTS = 'slider, slider-fill, slider-track, on, off';
export const CHART_PARTS = 'chart, chart-line, chart-area';
/** What widgets of the app hold: a mood, a person, a variable, a line of the timeline, a strip of a chart, a list and a line of it. */
export const WIDGET_PARTS = 'mood, person, variable, timeline-item, chart-strip, list, list-item';
export const CAMERA_PARTS = 'camera, camera-badge, camera-meta';
export const TILE_PARTS = join('tile, tile-icon, tile-picture, tile-name, tile-state, tile-value, flow', TILE_STATES, SLIDER_PARTS, CHART_PARTS, WIDGET_PARTS, CAMERA_PARTS, TILE_INSIDE, TILE_KINDS);
/** What the drawing of a floor plan passes up, with the state of what a name or a value belongs to. */
export const PLAN_PARTS = join(...PLAN_NAMES, 'on, off, warn, unavailable');
export const SECTION_PARTS = join('section, section-title, section-count, own-colour, frameless', SECTION_INSIDE, PLAN_PARTS, TILE_PARTS);
export const HERO_PARTS = join('hero, hero-title, hero-number, hero-unit, hero-line, hero-stat, own-colour', CHART_PARTS, HERO_INSIDE);
/** What lies behind the content of a window over the page. */
export const WINDOW_PARTS = join('popup-backdrop', FREE_STATE);
/** What such a window shows; its own head has no names, so nothing can hide or move its alarms and its close button. */
export const POPUP_PARTS = join(WINDOW_PARTS, HERO_PARTS, SECTION_PARTS);
export const HEADER_PARTS = 'header, greeting, date, chip, alert';
export const RAIL_PARTS = 'rail, rail-item, active, kiosk-lock';
export const NAV_PARTS = 'nav-bar, nav-item, active, kiosk-lock';
/** What lies under the whole page. */
export const BACKDROP_PARTS = join('page-backdrop', FREE_STATE);
export const DASHBOARD_PARTS = join('page, panel, popup-backdrop', BACKDROP_PARTS, RAIL_PARTS, NAV_PARTS, HEADER_PARTS, HERO_PARTS, SECTION_PARTS);
export const REST_PARTS = join('rest, rest-clock, rest-date, rest-weather, rest-stat, night, alert', REST_INSIDE);

/** A list of parts with these as well. */
export const alsoParts = (list: string, more: string): string => join(list, more);

/** The state of a tile as a part name. */
export const tileStatePart = (state: string): string => ({ on: 'on', neutral: 'off', danger: 'alert', warn: 'warn', unavailable: 'unavailable' } as Record<string, string>)[state] ?? 'off';
