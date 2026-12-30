// @vitest-environment happy-dom
import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { realStateOf, realValueOf } from '../../src/controls/real-state';
import type { DeviceTileSpec, HeroSpec, TileSpec } from '../../src/dashboard/types';
import type { Device } from '../../src/homey/types';
import { tilesFor } from '../../src/dashboard/classify';
import { rustigExpressive } from '../../src/theme/rustig-expressive';
import { NOTHING_FREE } from '../../src/theme/css/free-places';
import type { BoxContext, StyleContext, UiContext } from '../../src/ui/app/context';
import { PLAIN_BOX } from '../../src/ui/own-css';
import { createTile } from '../../src/ui/tiles/registry';
import type { TileElement } from '../../src/ui/tiles/tile-base';
import { cap, device } from '../helpers/build';
import { guards } from '../helpers/devices';
import { everyTile, tileOf } from '../helpers/every-tile';
import { mount } from '../helpers/mount';
import { structure } from '../helpers/structure';
import { fakeContext } from '../helpers/ui-context';
import '../../src/ui/onboarding/onboarding';
import '../../src/ui/panels/plan-editor';
import '../../src/ui/panels/widget-proof';
import '../../src/ui/panels/workbench';
import '../../src/ui/parts/banner';
import '../../src/ui/parts/button';
import '../../src/ui/parts/chip';
import '../../src/ui/parts/choice-group';
import '../../src/ui/parts/code-area';
import '../../src/ui/parts/corner-button';
import '../../src/ui/parts/dialog';
import '../../src/ui/parts/digit-pad';
import '../../src/ui/parts/full-alarm';
import '../../src/ui/parts/hold-button';
import '../../src/ui/parts/kiosk-lock';
import '../../src/ui/parts/menu';
import '../../src/ui/parts/note';
import '../../src/ui/parts/onoff-strip';
import '../../src/ui/parts/point-at';
import '../../src/ui/parts/popup';
import '../../src/ui/parts/sheet';
import '../../src/ui/parts/snackbar';
import '../../src/ui/parts/stepper';
import '../../src/ui/parts/wall-camera';
import '../../src/ui/parts/wall-message';
import '../../src/ui/screens/board-sketch';
import '../../src/ui/screens/connect-screen';
import '../../src/ui/screens/header';
import '../../src/ui/screens/hero';
import '../../src/ui/screens/nav-bar';
import '../../src/ui/screens/pair-screen';
import '../../src/ui/screens/pages-editor';
import '../../src/ui/screens/pages-screen';
import '../../src/ui/screens/rail';
import '../../src/ui/screens/section';
import '../../src/ui/screens/rest-screen';
import '../../src/ui/screens/room-card';
import '../../src/ui/tiles/index';
import { templateControlStyles } from '../../src/ui/tiles/template-styles';

afterEach(() => { document.body.replaceChildren(); });

/** The controls of a template are no component by themselves: they lie in the tile that has them, with this sheet. */
customElements.define('test-laid', class extends HTMLElement { static readonly styles = templateControlStyles; });

const KEPT_LETTER = 'font-family: var(--font-family-control, inherit)';
const DISPLAY_LETTER = 'font-family: var(--font-display, inherit)';
const SAFE_LETTER = 'font-family: var(--font-family-safe) !important';

/**
 * What never shows the letters of a file, where "open" could be drawn as "locked": what is pressed, what asks something,
 * what warns, and the first screen. By file: the tag, and in it the elements that say so. Own CSS has a name for none of them.
 */
const KEPT: Readonly<Record<string, readonly [tag: string, ...selectors: string[]]>> = {
  'onboarding/onboarding.ts': ['mh-onboarding', ':host'],
  'parts/banner.ts': ['mh-banner', '.banner'],
  'parts/button.ts': ['mh-button', 'button'],
  // the buttons of a camera, such as one that opens a gate
  'parts/camera-view.ts': ['mh-camera-view', ':host'],
  'parts/chip.ts': ['mh-chip', '.chip'],
  'parts/choice-group.ts': ['mh-choice-group', '.group'],
  'parts/code-area.ts': ['mh-code-area', '.tools button'],
  'parts/corner-button.ts': ['mh-corner-button', '.menu'],
  'parts/dialog.ts': ['mh-dialog', '.box'],
  'parts/digit-pad.ts': ['mh-digit-pad', '.keys'],
  'parts/full-alarm.ts': ['mh-full-alarm', '.bar'],
  'parts/hold-button.ts': ['mh-hold-button', 'button'],
  'parts/kiosk-lock.ts': ['mh-kiosk-lock', '.name'],
  'parts/menu.ts': ['mh-menu', '.menu'],
  'parts/note.ts': ['mh-note', ':host'],
  'parts/onoff-strip.ts': ['mh-onoff-strip', ':host'],
  'parts/point-at.ts': ['mh-point-at', '.label'],
  'parts/popup.ts': ['mh-popup', '.top'],
  'parts/sheet.ts': ['mh-sheet', '.panel'],
  'parts/snackbar.ts': ['mh-snackbar', '.bar'],
  'parts/stepper.ts': ['mh-stepper', '.row'],
  // the buttons under a camera, such as one that opens a gate
  'parts/wall-camera.ts': ['mh-wall-camera', '.card'],
  'parts/wall-message.ts': ['mh-wall-message', '.body', '.left'],
  // a window of its own, not one of those above
  'panels/workbench.ts': ['mh-workbench', '.window'],
  // the trial in that window; the dashboard it draws has the letter of the theme
  'panels/widget-proof.ts': ['mh-widget-proof', ':host'],
  // it stands on the page. The plan in it is drawn as it is there, but for what a point says of a lock or a door
  'panels/plan-editor.ts': ['mh-plan-editor', '.tools', '.offer', '.under', '.again', '.panel', '.real', '.bubble', '.lifted'],
  'screens/connect-screen.ts': ['mh-connect-screen', ':host'],
  'screens/pair-screen.ts': ['mh-pair-screen', ':host'],
  'screens/nav-bar.ts': ['mh-nav-bar', 'button.kept'],
  'screens/page.ts': ['mh-page', 'button'],
  'screens/pages-editor.ts': ['mh-pages-editor', 'button'],
  'screens/pages-screen.ts': ['mh-pages-screen', 'button'],
  'screens/rail.ts': ['mh-rail', 'button.kept'],
  // how many alarms a floor has
  'screens/plan-section.ts': ['mh-plan-tabs', '.tabs'],
  // what needs attention on a tablet that rests, by day and by night
  'screens/rest-screen.ts': ['mh-rest-screen', '.pill', '.faint'],
  // whether a room is locked, something in it open, and an alarm
  'screens/room-card.ts': ['mh-room-card', '.fact'],
  // what is pressed on a tile and says in words what it does; and what happened at home, such as a door that was opened
  'tiles/camera-tile.ts': ['mh-camera-tile', '.retry'],
  'tiles/list-face.ts': ['mh-list-face', '.more', '.fold', '.clear', '.revive'],
  'tiles/template-controls.ts': ['test-laid', '.laid .pick'],
  'tiles/timeline-face.ts': ['mh-timeline-face', '.item .text'],
};

/** What has a button or is a window, and may show any letter; and why. */
const MAY: Readonly<Record<string, string>> = {
  'parts/plan-point.ts': 'icons alone, and the words of a real state, which are in a letter of the app themselves',
  'parts/plan-zoom.ts': 'icons alone',
  'parts/swatch-group.ts': 'colours alone',
  'parts/float-menu.ts': 'its menu is mh-menu',
  'screens/section.ts': 'its buttons add and move tiles, and it says how it is called',
  'screens/dashboard-screen.ts': 'its buttons add sections',
  'screens/section-menu.ts': 'an icon, and its menu is mh-menu',
  'screens/next-card.ts': 'what can be tried next',
  'screens/hero.ts': 'its numbers are what a theme gives letters to; one that says a real state keeps them itself',
  'tiles/tile-base.ts': 'icons alone; what a tile says shows the letters of the theme, but for what the attribute on a tile below keeps',
  'tiles/control-styles.ts': 'icons alone',
  'tiles/flow-tile.ts': 'all of it is the button: it is a tile',
  'tiles/widget-tile.ts': 'all of it is the button: it is a tile',
  'tiles/app-widget.ts': 'nothing on it: it lies over a widget while that is arranged',
  'tiles/own-widget.ts': 'nothing on it: it lies over a widget while that is arranged',
  'tiles/chart-face.ts': 'nothing on it: it lies over a chart',
  'tiles/mood-face.ts': 'a number alone',
  'tiles/logic-face.ts': 'an icon, and a row among the values that says how many more there are',
};
/** A panel stands in a window of the app, which gives all that is in it its letters. */
const PANELS = 'panels/';
const WINDOW = /<mh-(?:sheet|dialog)\b/;
/** Says of itself that it is a window; not where such a one is looked for. */
const DIALOG = /(?<!\[)role="(?:alert)?dialog"/;

interface Rule { selectors: string[]; body: string }
/** The rules of a component, also those within an at-rule. */
function rulesOf(tag: string): Rule[] {
  const css = [(customElements.get(tag) as unknown as { styles: unknown }).styles].flat(Infinity as 1).map((sheet) => (sheet as { cssText: string }).cssText).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
    selectors: selector!.replace(/\s+/g, ' ').trim().split(/, (?![^(]*\))/), body: body!.replace(/\s+/g, ' '),
  }));
}
const lettersOf = (tag: string): [selector: string, letter: string][] => rulesOf(tag).flatMap(({ selectors, body }) => (
  [...body.matchAll(/font-family: ([^;]+?) ?(?:;|$)/g)].flatMap(([, letter]) => selectors.map((selector) => [selector, letter!.trim()] as [string, string]))));
const says = (tag: string, selector: string, wanted: string): boolean => rulesOf(tag).some(({ selectors, body }) => selectors.includes(selector) && body.includes(wanted));

const sources = readdirSync('src/ui', { recursive: true }).map((path) => String(path).replaceAll('\\', '/')).filter((path) => path.endsWith('.ts'));
const source = (path: string): string => readFileSync(`src/ui/${path}`, 'utf8');
/** Whether it has a button, or is a window. */
const isPressed = (path: string): boolean => source(path).includes('<button') || DIALOG.test(source(path));
/** What draws this: whoever has its tag, or takes what draws it from the file when it is no component. */
function drawnBy(path: string): string[] {
  const tags = [...source(path).matchAll(/customElements\.define\('(mh-[a-z-]+)'/g)].map(([, tag]) => new RegExp(`<${tag}\\b(?!-)`));
  const takes = (other: string): boolean => [...source(other).matchAll(/^import (?!type\b)[^';]* from '(\.[^']+)'/gm)].some(([, from]) => `${posix.join(posix.dirname(other), from!)}.ts` === path);
  return sources.filter((other) => other !== path && (tags.length > 0 ? tags.some((tag) => tag.test(source(other))) : takes(other)));
}
/** Where a panel is drawn in nothing that keeps the letters, as the way to it. One that nothing draws yet is nowhere. */
function loose(path: string, seen: readonly string[] = []): string[] {
  if (path in KEPT || seen.includes(path)) return [];
  if (!path.startsWith(PANELS) || DIALOG.test(source(path))) return [path];
  return WINDOW.test(source(path)) ? [] : drawnBy(path).flatMap((other) => loose(other, [...seen, path]).map((way) => `${way} > ${path}`));
}

test('what is pressed, asks something or warns keeps to a letter of the app, on an element that own CSS has no name for', () => {
  for (const [path, [tag, ...selectors]] of Object.entries(KEPT)) {
    for (const selector of selectors) {
      // the first screen had the letter of the theme on itself already
      const wanted = path.startsWith('onboarding/') ? 'font-family: var(--font-family-control, var(--font-family))' : KEPT_LETTER;
      expect([path, selector, says(tag, selector, wanted)]).toEqual([path, selector, true]);
    }
  }
});

test('a new part with a button, or a new window, has to be on one of the lists', () => {
  const listed = new Set([...Object.keys(KEPT), ...Object.keys(MAY)]);
  const pressed = sources.filter(isPressed);
  expect(pressed.filter((path) => !path.startsWith(PANELS) && !listed.has(path))).toEqual([]);
  // and none is on it for nothing
  for (const path of listed) expect([path, sources.includes(path)]).toEqual([path, true]);
  expect(Object.keys(MAY).filter((path) => path in KEPT || !pressed.includes(path))).toEqual([]);
});

test('a panel stands in a window of the app; one that is a window itself, or stands outside one, keeps its letters itself', () => {
  expect(sources.filter((path) => path.startsWith(PANELS) && isPressed(path)).flatMap((path) => loose(path))).toEqual([]);
});

test('the parts that own CSS can give a letter say it further in, where that does not reach', async () => {
  const fake = fakeContext([]);
  const chip = await mount('mh-chip', { tone: 'alert', interactive: true });
  const lock = await mount('mh-kiosk-lock', { t: fake.ctx.t });
  const message = await mount('mh-wall-message', { t: fake.ctx.t, look: 'over', message: { id: 'a', text: 'Eten!', from: null, at: Date.now(), seconds: 60 } });
  for (const [element, tag] of [[chip, 'parts/chip.ts'], [lock, 'parts/kiosk-lock.ts'], [message, 'parts/wall-message.ts']] as const) {
    for (const selector of KEPT[tag]!.slice(1)) {
      const found = [...element.shadowRoot!.querySelectorAll(selector)];
      expect([tag, selector, found.length, found.filter((one) => one.hasAttribute('part')).length]).toEqual([tag, selector, 1, 0]);
    }
  }
});

test('what a room says of itself keeps them in its head as well, and own CSS has no name for that nor for what is pressed on a tile', async () => {
  expect(says('mh-room-head', '.fact', KEPT_LETTER)).toBe(true);
  const { ctx } = fakeContext([guards.lock]);
  const room = { id: 'hal', name: 'Hal', icon: 'home', deviceIds: [guards.lock.id] };
  for (const tag of ['mh-room-card', 'mh-room-head']) {
    const facts = [...(await mount(tag, { ctx, room })).shadowRoot!.querySelectorAll('.fact')];
    expect([tag, facts.map((fact) => [fact.textContent!.trim(), fact.closest('[part]')])]).toEqual([tag, [['Op slot', null]]]);
  }
  for (const [path, [, ...selectors]] of Object.entries(KEPT).filter(([path]) => path.startsWith('tiles/'))) {
    for (const name of selectors.map((selector) => selector.split('.').at(-1)!)) {
      const tags = [...source(path).matchAll(new RegExp(`<\\w+ (?:type="button" )?class=(?:"[^"]*\\b${name}\\b[^"]*"|\\$\\{[^}]*\\b${name}\\b[^}]*\\})[^>]*`, 'g'))].map(([tag]) => tag);
      expect([path, name, tags.length > 0, tags.filter((tag) => /\bpart=/.test(tag))]).toEqual([path, name, true, []]);
    }
  }
});

test('a label of an alarm in the head of a pop-up is that same label', () => {
  expect(source('screens/popup-alarms.ts')).toMatch(/<mh-chip icon="warning" tone="alert"/);
});

test('the text in what is pressed takes the letter of what holds it', () => {
  // `all: unset` gives back the letter of what is around it, so none of these may set another
  const own = Object.entries(KEPT).filter(([path]) => !path.startsWith('tiles/')).flatMap(([, [tag, ...selectors]]) => lettersOf(tag).filter(([selector]) => !selectors.includes(selector)).map(([selector, letter]) => `${tag} ${selector}: ${letter}`));
  expect(own.sort()).toEqual([
    // code has the letters of code, whatever the theme has
    'mh-code-area .code: var(--share-code-font)',
    'mh-code-area .option code: var(--share-code-font)',
    'mh-hold-button :host([safe]) button: var(--font-family-safe)',
    'mh-rest-screen .clock: var(--font-display, inherit)',
    'mh-rest-screen .number: var(--font-display, inherit)',
    'mh-rest-screen :host([kept-letter]) :is(.number, .line, .title, .stat b): var(--font-family-safe) !important',
    // the dashboard that is drawn in a trial
    'mh-widget-proof .screen: var(--font-family)',
  ]);
});

// ----- a tile -----

const style = (ownLetters: boolean): StyleContext => ({ iconFiles: {}, shape: null, ownLetters });
const FREE: BoxContext = { ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, tile: 'all' } };
interface How { style?: StyleContext; box?: BoxContext }
async function drawn(own: Device | null, spec: TileSpec, { style: chosen, box }: How = {}): Promise<{ tile: TileElement; ctx: UiContext }> {
  const { ctx } = fakeContext(own ? [own] : [], {}, [{ id: 'flow', name: 'Alles uit', kind: 'flow', startable: true }]);
  if (chosen) ctx.style = chosen;
  if (box) ctx.box = box;
  const tile = createTile(spec, ctx, 'comfortable') as TileElement;
  document.body.append(tile);
  await tile.updateComplete;
  return { tile, ctx };
}

test('a tile says that it keeps its letters only while the theme has letters out of a file, and with which it says a real state', async () => {
  for (const { kind, device: own, spec } of everyTile()) {
    for (const chosen of [undefined, style(false)]) expect([kind, (await drawn(own, spec, { style: chosen! })).tile.getAttribute('kept-letter')]).toEqual([kind, null]);
    const { tile } = await drawn(own, spec, { style: style(true) });
    const real = own !== null && realStateOf(spec as DeviceTileSpec, own) !== null;
    expect([kind, tile.getAttribute('kept-letter')]).toEqual([kind, own === null ? null : real ? 'real' : '']);
  }
});

test('nothing else of a tile is drawn in another way', async () => {
  for (const box of [undefined, FREE]) {
    for (const { kind, device: own, spec } of everyTile().filter((one) => one.kind !== 'widget')) {
      const how = box ? { box } : {};
      expect([kind, structure((await drawn(own, spec, { ...how, style: style(true) })).tile)]).toEqual([kind, structure((await drawn(own, spec, how)).tile)]);
    }
  }
});

test('it follows the theme, and a value that becomes a real state', async () => {
  const { device: own, spec } = tileOf('guard');
  const { tile, ctx } = await drawn(own, spec);
  tile.ctx = { ...ctx, style: style(true) };
  await tile.updateComplete;
  expect(tile.getAttribute('kept-letter')).toBe('real');
  tile.ctx = { ...ctx, style: style(false) };
  await tile.updateComplete;
  expect(tile.hasAttribute('kept-letter')).toBe(false);
});

test('of a tile with several values each one that is a real state keeps its letters, and so does the line of its state', async () => {
  const own = device({ id: 'door', name: 'Achterdeur', deviceClass: 'sensor', caps: [
    cap('alarm_contact', { type: 'boolean', value: true }), cap('measure_temperature', { value: 21, units: '°C' }), cap('locked', { type: 'boolean', value: false }),
  ] });
  const spec = { kind: 'multi', id: 't', size: 'wide', deviceId: 'door', capabilityIds: ['alarm_contact', 'measure_temperature', 'locked'] } as TileSpec;
  const kept = (tile: Element): boolean[] => [...tile.shadowRoot!.querySelectorAll('.cell')].map((cell) => cell.hasAttribute('data-kept'));
  expect(kept((await drawn(own, spec, { style: style(true) })).tile)).toEqual(['alarm_contact', 'measure_temperature', 'locked'].map((id) => realValueOf(own, id) !== null));
  expect(kept((await drawn(own, spec, { style: style(true) })).tile)).toEqual([true, false, true]);
  for (const chosen of [undefined, style(false)]) expect(kept((await drawn(own, spec, { style: chosen! })).tile)).toEqual([false, false, false]);
  expect(says('mh-multi-tile', '.cell[data-kept] b', SAFE_LETTER)).toBe(true);
  // the line under its name, when that is the state of a lock
  const lock = device({ id: 'lock', name: 'Slot', caps: [cap('lock_mode', { type: 'enum', value: 'open', options: [{ id: 'open', title: 'Open' }] }), cap('measure_battery', { value: 80, units: '%' })] });
  const told = await drawn(lock, { ...spec, deviceId: 'lock', capabilityIds: ['measure_battery'] } as TileSpec, { style: style(true) });
  expect([realValueOf(lock, 'lock_mode') !== null, told.tile.getAttribute('kept-letter')]).toEqual([true, 'real']);
});

test('in alarm the whole tile keeps them, with a real state that state and its large value, and with attention the state; stronger than any own CSS', () => {
  const tags = ['mh-guard-tile', 'mh-sensor-tile', 'mh-multi-tile', 'mh-light-tile', 'mh-camera-tile'];
  for (const tag of tags) {
    for (const selector of [
      ':host([kept-letter][state="danger"]) :is(.tile, .tile *)', ':host([kept-letter="real"]) :is(.state, .value)', ':host([kept-letter][state="warn"]) .state', ':host([kept-letter]) .badge',
    ]) expect([tag, selector, says(tag, selector, SAFE_LETTER)]).toEqual([tag, selector, true]);
  }
});

test('without letters out of a file own CSS of the first version gives a letter to all that it did', () => {
  // what stands on the plain tile and on the header itself is the letter around it, for nothing gives another a value
  expect([rustigExpressive.system['font-display'], rustigExpressive.system['font-family-control']]).toEqual(['initial', 'initial']);
  const plain = (tag: string): string[] => lettersOf(tag).filter(([selector]) => !/kept-letter|data-kept|\.free|\.nameless|\.inside|\.stands/.test(selector)).map(([selector, letter]) => `${selector}: ${letter}`);
  expect(plain('mh-guard-tile')).toEqual([]);
  expect(plain('mh-multi-tile')).toEqual([]);
  for (const tag of ['mh-sensor-tile', 'mh-tank-tile']) expect(plain(tag)).toEqual(['.value: var(--font-display, inherit)']);
});

// ----- headings and large numbers -----

/** What has the letter of headings and large numbers. */
const DISPLAY: Readonly<Record<string, readonly [tag: string, ...selectors: string[]]>> = {
  // the name of a dashboard that comes, where the greeting will stand, and the titles of its sections
  'screens/board-sketch.ts': ['mh-board-sketch', '.name', '.title'],
  'screens/header.ts': ['mh-header', 'h1'],
  'screens/hero.ts': ['mh-hero', '.number'],
  'screens/rest-screen.ts': ['mh-rest-screen', '.clock', '.number'],
  'screens/section.ts': ['mh-section', '.title'],
  'tiles/value-styles.ts': ['mh-sensor-tile', '.value'],
};

test('the greeting, the title of a section, the number of the hero, the large value of a tile and the clock of the rest screen have the letter of headings, and nothing else has', () => {
  for (const [path, [tag, ...selectors]] of Object.entries(DISPLAY)) {
    for (const selector of selectors) expect([path, selector, says(tag, selector, DISPLAY_LETTER)]).toEqual([path, selector, true]);
  }
  expect(sources.filter((path) => source(path).includes('var(--font-display')).sort()).toEqual(Object.keys(DISPLAY));
  for (const path of Object.keys(DISPLAY)) expect([path, source(path).match(/var\(--font-display(?!, inherit\))/g)]).toEqual([path, null]);
});

const hero = (deviceId: string, capabilityId: string): HeroSpec => ({ kind: 'own', deviceIds: [deviceId], primary: { deviceId, capabilityId }, timeToGo: null, stats: [] });
const LOCK = hero('lock', 'locked');
const POWER = hero('sun', 'measure_power');

test('a hero and a greeting that say a real state keep them too', async () => {
  const devices = [guards.lock, device({ id: 'sun', name: 'Zon', caps: [cap('measure_power', { value: 400, units: 'W' })] })];
  const { ctx } = fakeContext(devices);
  const kept = async (tag: string, props: Record<string, unknown>, chosen: boolean): Promise<boolean> => (await mount(tag, { ctx: { ...ctx, style: style(chosen) }, ...props })).hasAttribute('kept-letter');
  const slots = { deur: { deviceId: 'lock', capabilityId: 'locked' }, zon: { deviceId: 'sun', capabilityId: 'measure_power' } };
  for (const [tag, real, other] of [
    ['mh-hero', { hero: LOCK }, { hero: POWER }],
    ['mh-rest-screen', { hero: LOCK }, { hero: POWER }],
    ['mh-header', { greeting: { text: 'De deur is {deur}', slots } }, { greeting: { text: 'De zon geeft {zon}', slots } }],
  ] as const) {
    expect([tag, await kept(tag, real, true), await kept(tag, real, false), await kept(tag, other, true)]).toEqual([tag, true, false, false]);
  }
  expect(says('mh-hero', ':host([kept-letter]) :is(.number, .line, .title, .stat b)', SAFE_LETTER)).toBe(true);
  expect(says('mh-rest-screen', ':host([kept-letter]) :is(.number, .line, .title, .stat b)', SAFE_LETTER)).toBe(true);
  expect(says('mh-header', ':host([kept-letter]) h1', SAFE_LETTER)).toBe(true);
});

test('the title of a section that says a real state keeps them too, and so does the count beside it when it says how many are open', async () => {
  const lamp = device({ id: 'lamp', name: 'Lamp', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: true })] });
  const { ctx } = fakeContext([guards.lock, lamp]);
  const [lockTile, lampTile] = [guards.lock, lamp].map((own) => tilesFor(own)[0]!);
  const section = { id: 'own:a', kind: 'own', titleKey: 'section.own', name: 'Hal' } as const;
  const kept = async (title: string | null, tiles: TileSpec[], props: Record<string, unknown> = {}, chosen = true): Promise<string | null> => (
    await mount('mh-section', { ctx: { ...ctx, style: style(chosen) }, section: { ...section, tiles, ...(title ? { title: { text: title, slots: { deur: { deviceId: 'lock', capabilityId: 'locked' }, licht: { deviceId: 'lamp', capabilityId: 'onoff' } } } } : {}) }, ...props })
  ).getAttribute('kept-letter');
  for (const props of [{}, { folded: true }]) {
    expect(await kept('De deur is {deur}', [lampTile!], props)).toBe('title');
    expect(await kept('Het licht is {licht}', [lampTile!], props)).toBeNull();
    // a lock that is open is one of those that are on
    expect(await kept('{on} open', [lockTile!], props)).toBe('title count');
    expect(await kept(null, [lockTile!], props)).toBe('count');
    expect(await kept(null, [lampTile!], props)).toBeNull();
    expect(await kept('De deur is {deur}', [lockTile!], props, false)).toBeNull();
  }
  expect(says('mh-section', ':host([kept-letter~="title"]) .title', SAFE_LETTER)).toBe(true);
  expect(says('mh-section', ':host([kept-letter~="count"]) .count', SAFE_LETTER)).toBe(true);
  // and in the sketch of a dashboard that comes while a finger swipes
  expect(says('mh-board-sketch', '.title[kept-letter]', SAFE_LETTER)).toBe(true);
  // where the name of a room is no heading, as on its card
  expect(says('mh-board-sketch', '.rooms .title', 'font-family: inherit')).toBe(true);
});
