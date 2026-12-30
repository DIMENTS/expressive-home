import { expect, test } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import { en } from '../../../src/i18n/en';
import { nl } from '../../../src/i18n/nl';
import { BLOCK_KINDS } from '../../../src/templates/types';
import {
  CONTROL_PARTS, FREE_STATE, KIND_STATES, OUTER_PARTS, PART_NAMES, PART_NAMES_1, PARTS_VERSION, STATE_NAMES, isPart, isRestPart, isState, onlyFree, placeOf,
} from '../../../src/theme/css/parts';
import { sanitizeCss } from '../../../src/theme/css/sanitize';
import { DASHBOARD_PARTS, HERO_PARTS, PLAN_PARTS, POPUP_PARTS, REST_PARTS, SECTION_PARTS, TILE_PARTS, WIDGET_PARTS } from '../../../src/ui/part-names';

/** The parts own CSS of version 1 names: this list never changes. */
const FIRST = [
  'page', 'rail', 'rail-item', 'nav-bar', 'nav-item', 'header', 'greeting', 'date', 'chip', 'section', 'section-title', 'section-count',
  'hero', 'hero-title', 'hero-number', 'hero-unit', 'hero-line', 'hero-stat', 'tile', 'tile-icon', 'tile-name', 'tile-state', 'tile-value',
  'slider', 'slider-fill', 'slider-track', 'flow', 'chart', 'chart-line', 'chart-area', 'mood', 'person', 'variable', 'timeline-item', 'chart-strip',
  'rest', 'rest-clock', 'rest-date', 'rest-weather', 'rest-stat', 'kiosk-lock', 'wall-message', 'camera', 'camera-badge', 'camera-meta',
];
/** What version 2 adds, by the place it draws. */
const ADDED = {
  tile: ['tile-inside', 'tile-backdrop', 'tile-head', 'tile-text', 'tile-controls', 'camera-frame'],
  section: ['section-backdrop', 'section-head', 'section-icon'],
  hero: ['hero-inside', 'hero-backdrop'],
  page: ['page-backdrop'],
  rest: ['rest-backdrop', 'rest-inside'],
  popup: ['popup-backdrop'],
} as const;
const added: string[] = Object.values(ADDED).flat();
/** What version 2 adds to the tiles as they always are, with the place each is inside of. */
const BLOCKS = BLOCK_KINDS.map((kind) => `block-${kind}`);
const TEMPLATE = ['tpl', 'block', ...BLOCKS];
const PLAN = ['plan-drawing', 'plan-room', 'plan-item', 'plan-name', 'plan-value'];
const IN_BOTH: Record<string, 'tile' | null> = { 'tile-picture': 'tile', list: null, 'list-item': null, ...Object.fromEntries(PLAN.map((name) => [name, null] as const)), ...Object.fromEntries(TEMPLATE.map((name) => [name, 'tile'] as const)) };
const both = Object.keys(IN_BOTH);
/** Every kind of tile there is: the type makes this list complete. */
const KINDS: Record<TileSpec['kind'], true> = {
  light: true, switch: true, sensor: true, multi: true, tank: true, button: true, generic: true, flow: true, climate: true, cover: true, media: true, guard: true,
  fan: true, vacuum: true, appliance: true, charger: true, car: true, mower: true, fridge: true, cooking: true, humidity: true, camera: true, widget: true,
};
const listed = (parts: string): string[] => parts.split(',').map((name) => name.trim());

test('the parts of version 1 are what they always were, and version 2 adds to them', () => {
  expect(PARTS_VERSION).toBe(2);
  expect(PART_NAMES_1).toEqual(FIRST);
  expect([...PART_NAMES].sort()).toEqual([...FIRST, ...added, ...both].sort());
  expect(PART_NAMES.slice(0, FIRST.length)).toEqual(FIRST);
});

test('a name of version 2 is a part from version 2 on, and never in version 1', () => {
  for (const name of [...added, ...both]) expect([name, isPart(name), isPart(name, 1), isPart(name, 2), isPart(name, 3)]).toEqual([name, false, false, true, true]);
  for (const name of FIRST) expect([name, isPart(name), isPart(name, 2)]).toEqual([name, true, true]);
  expect([isPart('nope', 2), isPart('constructor', 2)]).toEqual([false, false]);
});

test('every kind of tile has one state, from version 2 on', () => {
  expect([...KIND_STATES].sort()).toEqual(Object.keys(KINDS).map((kind) => `kind-${kind}`).sort());
  for (const name of KIND_STATES) expect([name, isState(name), isState(name, 2), isPart(name, 2)]).toEqual([name, false, true, false]);
  for (const name of STATE_NAMES) expect([name, isState(name), isState(name, 2)]).toEqual([name, true, true]);
  for (const kind of Object.keys(KINDS)) expect([kind, `css.kind.${kind}` in nl, `css.kind.${kind}` in en]).toEqual([kind, true, true]);
});

test('the dashboard alone says what is free: own CSS cannot name it as a state', () => {
  expect(FREE_STATE).toBe('free');
  expect(STATE_NAMES).not.toContain(FREE_STATE);
  expect([isState(FREE_STATE), isState(FREE_STATE, 2)]).toEqual([false, false]);
});

test('every new part is explained in both languages', () => {
  for (const name of [...added, ...both]) expect([name, `css.part.${name}` in nl, `css.part.${name}` in en]).toEqual([name, true, true]);
});

test('a part belongs to one place, or to none and keeps the lists it has', () => {
  for (const [place, names] of Object.entries(ADDED)) for (const name of names) expect([name, placeOf(name)]).toEqual([name, place]);
  for (const name of ['tile-icon', 'tile-name', 'tile-state', 'tile-value']) expect([name, placeOf(name)]).toEqual([name, 'tile']);
  for (const name of ['section-title', 'section-count']) expect([name, placeOf(name)]).toEqual([name, 'section']);
  for (const name of ['hero-title', 'hero-number', 'hero-unit', 'hero-line', 'hero-stat']) expect([name, placeOf(name)]).toEqual([name, 'hero']);
  for (const name of ['rest-clock', 'rest-date', 'rest-weather', 'rest-stat']) expect([name, placeOf(name)]).toEqual([name, 'rest']);
  for (const name of ['page', 'section', 'tile', 'hero', 'rest', 'rail', 'rail-item', 'nav-bar', 'nav-item', 'header', 'greeting', 'date', 'chip', 'slider', 'slider-fill', 'slider-track',
    'flow', 'chart', 'chart-line', 'chart-area', 'mood', 'person', 'variable', 'timeline-item', 'chart-strip', 'kiosk-lock', 'wall-message', 'camera', 'camera-badge', 'camera-meta', 'nope']) {
    expect([name, placeOf(name)]).toEqual([name, null]);
  }
});

test('the new parts are only in the free drawing, those of before are in both', () => {
  expect(PART_NAMES.filter(onlyFree)).toEqual(added.sort((a, b) => PART_NAMES.indexOf(a) - PART_NAMES.indexOf(b)));
});

/** What a rule does with this in it: on the page, where a part is free, and what is said of it. */
const reads = (part: string, declaration: string) => {
  const { dashboard, rest, free, messages } = sanitizeCss(`::part(${part}) { ${declaration} }`, { list: 'wide', keyframes: 'k', version: 2 });
  return { css: `${dashboard}${rest}`.replaceAll(part, 'it'), free, kinds: messages.map((message) => message.kind) };
};

test('the photo of a device is inside a tile, and own CSS can do with it what it can do with the icon, but lay a picture on it', () => {
  expect(placeOf('tile-picture')).toBe('tile');
  for (const declaration of ['color: red', 'border: 2px solid red; border-radius: 8px', 'box-shadow: 0 0 4px red', 'padding: 4px', 'opacity: .5', 'filter: blur(2px)', 'transform: rotate(4deg)', 'position: absolute; inset: 0', 'width: 100%', 'mask-image: none', 'display: none', 'position: fixed']) {
    expect([declaration, reads('tile-picture', declaration)]).toEqual([declaration, reads('tile-icon', declaration)]);
  }
  expect(reads('tile-picture', 'background-image: url(data:image/png;base64,AAAA)')).toMatchObject({ css: '', kinds: ['value'] });
  // a rule that every tile can follow as it is makes no tile free
  expect([reads('tile-picture', 'border-radius: 8px').free.tile, reads('tile-picture', 'position: absolute').free.tile]).toEqual([[], 'all']);
});

test('the frame around the picture of a camera is a part from version 2 on, inside a tile that is free; the picture itself has no name', () => {
  expect([isPart('camera-frame', 1), isPart('camera-frame', 2), placeOf('camera-frame'), onlyFree('camera-frame')]).toEqual([false, true, 'tile', true]);
  expect(sanitizeCss('::part(camera-frame) { background: #123456 }', { list: 'wide', keyframes: 'k', version: 1 }).dashboard).toBe('');
  const { dashboard, free, messages } = sanitizeCss('::part(camera-frame kind-camera) { background: #123456; padding: 12px }', { list: 'wide', keyframes: 'k', version: 2 });
  expect([dashboard, free.tile, messages]).toEqual(['mh-app::part(camera-frame kind-camera){background:#123456;padding:12px}', ['camera'], []]);
  expect(reads('camera-frame', 'position: absolute').css).toBe('mh-app::part(it free){position:absolute}');
  // only a camera has it: a rule for it leaves the other tiles as they are, also one that names another kind
  expect([reads('camera-frame', 'padding: 12px').free.tile, reads('camera-frame', 'position: absolute').free.tile]).toEqual([['camera'], ['camera']]);
  for (const states of ['kind-light', 'kind-light kind-camera']) expect([states, reads(`camera-frame ${states}`, 'padding: 12px').free.tile]).toEqual([states, []]);
  expect(reads('camera-frame), ::part(tile-inside kind-light', 'color: red').free.tile).toEqual(['light', 'camera']);
  expect(reads('camera-frame), ::part(tile-inside', 'color: red').free.tile).toBe('all');
  for (const name of ['camera-picture', 'camera-image', 'camera-img', 'picture']) expect([name, isPart(name, 2)]).toEqual([name, false]);
  // it is passed up from a tile to the page like every other part
  for (const parts of [TILE_PARTS, SECTION_PARTS, DASHBOARD_PARTS]) expect(listed(parts)).toContain('camera-frame');
});

test('the face of a template and its blocks are parts from version 2 on: one name for all blocks and one for each kind', () => {
  for (const name of TEMPLATE) expect([name, isPart(name, 1), isPart(name, 2), isState(name, 2), placeOf(name), onlyFree(name)]).toEqual([name, false, true, false, 'tile', false]);
  expect(listed(TILE_PARTS).filter((name) => name === 'tpl' || name === 'block' || name.startsWith('block-'))).toEqual(TEMPLATE);
  // a name that only one template knows is no part of the page
  for (const name of ['kop', 'block-', 'block-kop', 'block-dimmer']) expect([name, isPart(name, 2)]).toEqual([name, false]);
  expect(sanitizeCss('::part(block-dial) { color: red }', { list: 'wide', keyframes: 'k', version: 1 }).dashboard).toBe('');
});

test('own CSS dresses the blocks of a template, and hides or moves them only on a tile that is free: one with an alarm never is, and every other one with a template is', () => {
  for (const name of TEMPLATE) {
    expect([name, reads(name, 'color: red; border-radius: 8px')]).toEqual([name, { css: 'mh-app::part(it){color:red;border-radius:8px}', free: expect.objectContaining({ tile: [] }), kinds: [] }]);
    for (const hiding of ['display: none', 'visibility: hidden', 'opacity: 0', 'transform: scale(0)', 'width: 0', 'position: absolute', 'inset: 100%', 'clip-path: inset(50%)', 'max-height: 0']) {
      const { css, free, kinds } = reads(name, hiding);
      // a tile without a template has none of them, and stays as it is
      expect([name, hiding, kinds, free.tile, css.startsWith('mh-app::part(it free){'), css.split('mh-app').length]).toEqual([name, hiding, [], [], true, 2]);
    }
    // what blurs is with the effects, and waits for a free tile there as well
    const { dashboard, effects, free } = sanitizeCss(`::part(${name}) { filter: blur(40px) }`, { list: 'wide', keyframes: 'k', version: 2 });
    expect([name, dashboard, effects.dashboard, free.tile]).toEqual([name, '', `mh-app::part(${name} free){filter:blur(40px)}`, []]);
    expect([name, reads(`${name} kind-light`, 'color: red').free.tile, reads(`${name}), ::part(tile-icon kind-light`, 'opacity: .5').free.tile]).toEqual([name, [], ['light']]);
  }
  const moved = sanitizeCss('@keyframes away { to { opacity: 0 } } ::part(block) { animation: away 3s }', { list: 'wide', keyframes: 'k', version: 2 });
  expect([moved.dashboard.includes('mh-app::part(block free)'), moved.free.tile]).toEqual([true, []]);
  // asked for by name it still waits for a tile that is free
  expect(sanitizeCss('::part(block alert) { display: none }', { list: 'wide', keyframes: 'k', version: 2 }).dashboard).toBe('mh-app::part(block alert free){display:none}');
  expect(reads('block', 'background-image: url(data:image/png;base64,AAAA)')).toMatchObject({ css: '', kinds: ['value'] });
});

test('the corner button, an alarm over the whole screen and the workbench have no name in own CSS: nothing can hide or dress them', () => {
  const parts = [...PART_NAMES, ...STATE_NAMES, ...listed(DASHBOARD_PARTS), ...listed(REST_PARTS)];
  expect(parts.filter((name) => /corner|full-alarm|point-at|workbench/.test(name))).toEqual([]);
  for (const name of ['corner', 'corner-button', 'corner-menu', 'full-alarm', 'full-alarm-bar', 'workbench']) expect([name, isPart(name, PARTS_VERSION), isState(name, PARTS_VERSION)]).toEqual([name, false, false]);
});

test('letters are sized on the blocks that have them, not on what holds other blocks: together it would add up', () => {
  const holding = ['tpl', 'block', 'block-stack', 'block-row', 'block-grid', 'block-layer', 'block-ring', 'block-dial'];
  expect(TEMPLATE.filter((name) => reads(name, 'font-size: 1.2em').css === '')).toEqual(TEMPLATE.filter((name) => holding.includes(name)));
  expect(reads('block-row', 'font-size: 1.2em').kinds).toEqual(reads('tile-head', 'font-size: 1.2em').kinds);
});

test('a list and its lines keep the lists of version 1: they are inside no place, and make no tile free', () => {
  for (const [name, place] of Object.entries(IN_BOTH)) expect([name, onlyFree(name), placeOf(name)]).toEqual([name, false, place]);
  for (const name of ['list', 'list-item']) {
    expect([name, reads(name, 'background: red; border-radius: 8px')]).toEqual([name, { ...reads('timeline-item', 'background: red; border-radius: 8px'), kinds: [] }]);
    for (const declaration of ['position: absolute', 'opacity: .5', 'filter: brightness(1.5)']) expect([name, reads(name, declaration).css]).toEqual([name, '']);
    expect([name, OUTER_PARTS.includes(name) || CONTROL_PARTS.includes(name)]).toEqual([name, false]);
  }
});

test('a list holds no tiles: it takes the space and the border that a line of it takes', () => {
  for (const declaration of ['padding: 8px', 'gap: 4px', 'row-gap: 4px', 'border: 1px solid red', 'border-width: 2px', 'border-style: dashed', 'border-left: 2px solid red']) {
    expect([declaration, reads('list', declaration).kinds]).toEqual([declaration, []]);
    expect([declaration, reads('list', declaration)]).toEqual([declaration, reads('list-item', declaration)]);
    expect([declaration, reads('list', declaration)]).toEqual([declaration, reads('timeline-item', declaration)]);
  }
  // no more than a line of it
  expect(reads('list', 'padding: 400px')).toMatchObject({ css: '', kinds: ['value'] });
});

test('the drawing of a floor plan is a part from version 2 on: own CSS dresses it as it is, and hides, moves or bends nothing of it', () => {
  for (const name of PLAN) {
    expect([name, isPart(name, 1), isPart(name, 2), isState(name, 2), onlyFree(name), placeOf(name)]).toEqual([name, false, true, false, false, null]);
    expect([name, reads(name, 'color: red; background: #123456; border-radius: 8px')]).toEqual([name, { css: 'mh-app::part(it){color:red;background:#123456;border-radius:8px}', free: expect.objectContaining({ tile: [], section: false }), kinds: [] }]);
    for (const declaration of ['display: none', 'visibility: hidden', 'opacity: 0', 'transform: scale(0)', 'position: absolute', 'clip-path: inset(50%)', 'filter: brightness(1.5)']) expect([name, declaration, reads(name, declaration).css]).toEqual([name, declaration, '']);
    expect([name, OUTER_PARTS.includes(name) || CONTROL_PARTS.includes(name)]).toEqual([name, false]);
    expect(sanitizeCss(`::part(${name}) { color: red }`, { list: 'wide', keyframes: 'k', version: 1 }).dashboard).toBe('');
    for (const state of ['on', 'off', 'warn', 'unavailable']) expect([name, state, reads(`${name} ${state}`, 'color: red').kinds]).toEqual([name, state, []]);
  }
  // the drawing holds the rest: no letter sizes that add up, and no space that presses on it
  for (const declaration of ['font-size: 1.2em', 'padding: 8px', 'border: 1px solid red']) expect([declaration, reads('plan-drawing', declaration), reads('plan-drawing', declaration).css]).toEqual([declaration, reads('chart', declaration), '']);
  expect(reads('plan-name', 'font-size: 1.2em').kinds).toEqual([]);
  // points, what a lock really does, alarms and buttons have no name: nothing of a theme can reach them
  for (const name of ['plan', 'plan-point', 'plan-dot', 'plan-real', 'plan-alarm', 'plan-more', 'plan-glow', 'plan-floor']) expect([name, isPart(name, 2)]).toEqual([name, false]);
  expect(listed(PLAN_PARTS)).toEqual([...PLAN, 'on', 'off', 'warn', 'unavailable']);
  for (const parts of [SECTION_PARTS, POPUP_PARTS, DASHBOARD_PARTS]) expect(listed(parts)).toEqual(expect.arrayContaining(PLAN));
  expect(listed(TILE_PARTS).filter((name) => name.startsWith('plan'))).toEqual([]);
});

test('letters are sized on the lines of a list, not on the list as well: together it would add up', () => {
  expect(reads('list-item', 'font-size: 1.2em').kinds).toEqual([]);
  expect(reads('list', 'font-size: 1.2em')).toMatchObject({ css: '', kinds: ['never'] });
  // as on every part that holds others, and as no line of a list
  expect(reads('list', 'font-size: 1.2em')).toEqual(reads('chart', 'font-size: 1.2em'));
  expect([reads('list)::before { content: "" } ::part(chip', 'color: red').kinds, reads('list-item)::before { content: "" } ::part(chip', 'color: red').kinds]).toEqual([['selector'], []]);
});

test('the outer layers and the controls are parts of a place', () => {
  expect([...OUTER_PARTS].sort()).toEqual(['hero-inside', 'page-backdrop', 'popup-backdrop', 'rest-backdrop', 'rest-inside', 'section-backdrop', 'section-head', 'tile-inside']);
  expect([...CONTROL_PARTS].sort()).toEqual(['hero-stat', 'tile-controls']);
  for (const name of [...OUTER_PARTS, ...CONTROL_PARTS]) expect([name, isPart(name, 2), placeOf(name) !== null]).toEqual([name, true, true]);
});

test('the parts of the rest screen go with the rest screen', () => {
  expect(PART_NAMES.filter(isRestPart).sort()).toEqual(['rest', 'rest-backdrop', 'rest-clock', 'rest-date', 'rest-inside', 'rest-stat', 'rest-weather']);
});

test('every layer passes the new parts up, with what is free and the kind of a tile', () => {
  const kinds = [...KIND_STATES];
  expect(listed(WIDGET_PARTS)).toEqual(expect.arrayContaining(['list', 'list-item']));
  expect(listed(TILE_PARTS)).toEqual(expect.arrayContaining([...ADDED.tile, ...both.filter((name) => !PLAN.includes(name)), 'free', ...kinds]));
  expect(listed(SECTION_PARTS)).toEqual(expect.arrayContaining([...ADDED.section, ...ADDED.tile, ...both, 'free', ...kinds]));
  expect(listed(HERO_PARTS)).toEqual(expect.arrayContaining([...ADDED.hero, 'free']));
  expect(listed(REST_PARTS)).toEqual(expect.arrayContaining([...ADDED.rest, 'free']));
  expect(listed(DASHBOARD_PARTS)).toEqual(expect.arrayContaining([...added.filter((name) => !isRestPart(name)), ...both, 'free', ...kinds]));
  for (const parts of [TILE_PARTS, SECTION_PARTS, HERO_PARTS, REST_PARTS, DASHBOARD_PARTS]) expect(new Set(listed(parts)).size).toBe(listed(parts).length);
});
