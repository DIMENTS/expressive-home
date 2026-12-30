// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import '../../../src/ui/screens/section';
import { MhDashboard } from '../../../src/ui/screens/dashboard-screen';
import { MhSection } from '../../../src/ui/screens/section';
import type { DeviceTileSpec } from '../../../src/dashboard/types';
import { inside, mount, record, settle } from '../../helpers/mount';
import { createTranslate } from '../../../src/i18n';
import { tilesFor } from '../../../src/dashboard/classify';
import type { Section, TileSpec } from '../../../src/dashboard/types';
import { cap, device } from '../../helpers/build';
import { camper } from '../../helpers/camper';
import { TILE_PARTS } from '../../../src/ui/part-names';
import { createSmartClock, HOLD_MS } from '../../../src/smart/clock';
import type { ScreenKind } from '../../../src/smart/screens';
import { structure } from '../../helpers/structure';
import { fakeContext } from '../../helpers/ui-context';
import { NOTHING_FREE, type FreePlaces } from '../../../src/theme/css/free-places';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import { watchConditions } from '../../../src/ui/parts/own-conditions';
import { guards } from '../../helpers/devices';
import type { Device } from '../../../src/homey/types';
import { createFileLookup } from '../../../src/files/resolve';
import type { SeenFile } from '../../../src/files/types';
import { BUILT_IN } from '../../../src/theme/look';
import { lightMapOf, lightText, shownVeil, type LightMap } from '../../../src/theme/photo-light';
import { overPhoto, overPhotoTokens, styleOf } from '../../../src/theme/styles';
import type { UiContext } from '../../../src/ui/app/context';
import type { MhBackdrop } from '../../../src/ui/backdrop';
import { coloursOn, veilUnder } from '../../../src/ui/model/backdrop-view';
import { dropIndex } from '../../../src/ui/model/drop';
import { photoGround } from '../../../src/ui/model/photo-ground';
import { fakeFiles, filesContext } from '../../helpers/files';
import { drawn, eveningLake, whiteBeach, type Picture } from '../../helpers/light-photos';
import { backdrop } from '../../helpers/photos';
import type { PlanView } from '../../../src/plan/types';
import type { MhPlanSection } from '../../../src/ui/screens/plan-section';
import { DOWN, UP } from '../../helpers/plan-section';
import { aFloor, aSpot } from '../../helpers/plans';

afterEach(() => { document.body.replaceChildren(); });

async function lightsSection() {
  const fake = camper();
  const section = fake.dashboard.sections.find((s) => s.kind === 'lights')!;
  const element = await mount<MhSection>('mh-section', { section, ctx: fake.ctx, density: 'comfortable', note: '' });
  return { ...fake, section, element };
}

test('a section shows its title, its count and its tiles in the order of the dashboard', async () => {
  const { section, element } = await lightsSection();
  const heading = inside(element, 'h2');
  expect(heading.textContent).toContain('Verlichting');
  expect(inside(element, 'section').getAttribute('aria-labelledby')).toBe(heading.id);
  expect(inside(element, '.count').textContent).toBe('7 aan');
  const tiles = [...element.shadowRoot!.querySelectorAll('.tiles > *')] as (HTMLElement & { spec: { id: string } })[];
  expect(tiles.map((t) => t.spec.id)).toEqual(section.tiles.map((t) => t.id));
});

test('the count follows live changes', async () => {
  const { section, element, store, flush } = await lightsSection();
  const first = section.tiles[0] as DeviceTileSpec;
  store.apply({ type: 'capability', deviceId: first.deviceId, capabilityId: 'onoff', value: false, at: null });
  flush();
  await settle(element);
  expect(inside(element, '.count').textContent).toBe('6 aan');
});

test('tiles keep their element when the section draws again', async () => {
  const { element } = await lightsSection();
  const before = element.shadowRoot!.querySelector('.tiles > *');
  element.density = 'compact';
  await settle(element);
  const after = element.shadowRoot!.querySelector('.tiles > *') as HTMLElement & { density: string };
  expect(after).toBe(before);
  expect(after.density).toBe('compact');
});

test('the flows section explains itself when flows cannot be started', async () => {
  const fake = camper({ canStartFlows: false });
  const section = fake.dashboard.sections.find((s) => s.kind === 'flows')!;
  const element = await mount<MhSection>('mh-section', { section, ctx: fake.ctx, density: 'comfortable', note: 'Deze sleutel mag geen flows starten.' });
  expect(inside(element, '.note').textContent).toContain('Deze sleutel mag geen flows starten.');
  expect(element.shadowRoot!.querySelectorAll('.tiles > mh-flow-tile')).toHaveLength(2);
  expect(element.shadowRoot!.querySelector('.count')).toBeNull();
});

const trigger = (host: HTMLElement) => host.shadowRoot!.querySelector('mh-section-menu')!.shadowRoot!.querySelector<HTMLButtonElement>('button.trigger')!;
const menuOf = (host: HTMLElement) => host.shadowRoot!.querySelector('mh-section-menu')!.shadowRoot!.querySelector('mh-menu') as HTMLElement & { open: boolean; groups: { kind: string; items?: { checked: boolean }[]; value?: string | null }[] };
/** The element that really has focus, through shadow roots. */
function focused(): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

test('every section has a menu button named after it, after the count', async () => {
  const { element } = await lightsSection();
  const button = trigger(element);
  expect(button.getAttribute('aria-label')).toBe('Menu van Verlichting');
  expect(button.getAttribute('aria-haspopup')).toBe('menu');
  expect(button.getAttribute('aria-expanded')).toBe('false');
  const heading = inside(element, '.head');
  expect([...heading.children].map((c) => c.tagName.toLowerCase()).slice(-2)).toEqual(['span', 'mh-section-menu']);
});

test('the menu offers the dashboard colour and the own colours, and choosing reports the section', async () => {
  const { element, section } = await lightsSection();
  element.baseSeed = '#3b6939';
  trigger(element).click();
  await settle(element);
  const menu = menuOf(element);
  expect(menu.open).toBe(true);
  expect(trigger(element).getAttribute('aria-expanded')).toBe('true');
  expect(menu.groups[0]!.items![0]!.checked).toBe(true);
  const seeds: { sectionId: string; seed: string | null }[] = [];
  element.addEventListener('section-seed', (e) => seeds.push((e as CustomEvent).detail));
  menu.dispatchEvent(new CustomEvent('select', { detail: { group: 'seed', id: '#3a5ba9' }, bubbles: true, composed: true }));
  menu.dispatchEvent(new CustomEvent('select', { detail: { group: 'colour', id: 'follow' }, bubbles: true, composed: true }));
  expect(seeds).toEqual([{ sectionId: section.id, seed: '#3a5ba9' }, { sectionId: section.id, seed: null }]);
  // the menu stays open to compare
  expect(menuOf(element).open).toBe(true);
});

test('Escape closes the menu and puts the focus back on its button', async () => {
  const { element } = await lightsSection();
  trigger(element).click();
  await settle(element);
  menuOf(element).dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  await settle(element);
  expect(menuOf(element).open).toBe(false);
  expect(focused()).toBe(trigger(element));
});

test('a section with its own colour gets its palette and shows its title icon in its own primary colour', async () => {
  const { colorTokens } = await import('../../../src/theme/engine');
  const { element } = await lightsSection();
  element.seed = '#3a5ba9';
  element.mode = 'light';
  await settle(element);
  expect(element.hasAttribute('data-own-seed')).toBe(true);
  expect(element.style.getPropertyValue('--c-primary')).toBe(colorTokens('#3a5ba9', 'light', 0)['--c-primary']);
  const css = (element.constructor as unknown as { styles: { cssText?: string }[] }).styles.map((s) => s.cssText ?? '').join('\n');
  expect(css).toMatch(/:host\(\[data-own-seed\]\) \.head > mh-icon\s*\{\s*color:\s*var\(--section-own-title-icon-fg\)/);
  expect(menuOf(element).groups[1]!.value).toBe('#3a5ba9');
});

test('switching to dark keeps the own colour, in the dark palette', async () => {
  const { colorTokens } = await import('../../../src/theme/engine');
  const { element } = await lightsSection();
  element.seed = '#3a5ba9';
  element.mode = 'light';
  await settle(element);
  element.mode = 'dark';
  await settle(element);
  expect(element.style.getPropertyValue('--c-surface')).toBe(colorTokens('#3a5ba9', 'dark', 0)['--c-surface']);
});

test('a section without its own colour follows the dashboard', async () => {
  const { element } = await lightsSection();
  element.seed = '#3a5ba9';
  await settle(element);
  element.seed = null;
  await settle(element);
  expect(element.hasAttribute('data-own-seed')).toBe(false);
  expect(element.style.getPropertyValue('--c-primary')).toBe('');
});

test('the menu button shows it is open while its menu is', async () => {
  const { MhSectionMenu } = await import('../../../src/ui/screens/section-menu');
  const css = MhSectionMenu.styles.map((s) => ('cssText' in s ? s.cssText : '')).join('\n');
  expect(css).toMatch(/\.trigger\[aria-expanded="true"\]\s*\{[^}]*background:\s*color-mix\(in srgb, currentColor var\(--state-pressed\), transparent\)/);
});

// ----- own sections and the edit mode -----

const own = (partial: Partial<Section> = {}): Section => ({ id: 'own:a', kind: 'own', titleKey: 'section.own', tiles: [], name: null, icon: null, ...partial });
async function ownSection(partial: Partial<Section> = {}, props: Record<string, unknown> = {}) {
  const fake = camper();
  const element = await mount<MhSection>('mh-section', { section: own(partial), ctx: fake.ctx, density: 'comfortable', note: '', ...props });
  return { ...fake, element };
}
const iconOf = (element: HTMLElement) => inside(element, '.head > mh-icon').getAttribute('name');
const titleOf = (element: HTMLElement) => inside(element, '.title').textContent;

test('an own name and icon show on a section; an unknown icon falls back', async () => {
  const { element } = await ownSection({ name: 'Buiten', icon: 'park' });
  expect([titleOf(element), iconOf(element)]).toEqual(['Buiten', 'park']);
  element.section = own({ name: '<b>x</b>', icon: 'icon_of_later' });
  await settle(element);
  expect([titleOf(element), iconOf(element)]).toEqual(['<b>x</b>', 'view_agenda']);
  element.section = own({ id: 'type:lights', kind: 'lights', titleKey: 'section.lights', icon: 'close' });
  await settle(element);
  expect([titleOf(element), iconOf(element)]).toEqual(['Verlichting', 'lightbulb']);
});

test('an own section without a name follows the language', async () => {
  const { element, ctx } = await ownSection();
  expect(titleOf(element)).toBe('Nieuwe sectie');
  element.ctx = { ...ctx, t: createTranslate('en') };
  await settle(element);
  expect(titleOf(element)).toBe('New section');
});

test('an own section with a light counts what is on, and follows it live', async () => {
  const { dashboard } = camper();
  const light = dashboard.sections[0]!.tiles[0] as DeviceTileSpec;
  const sensor: TileSpec = { kind: 'sensor', id: 't-2', deviceId: 'device-13', size: 'single', capabilityId: 'measure_temperature', showCapabilityTitle: false };
  const { element, store, flush } = await ownSection({ tiles: [light, sensor] });
  expect(inside(element, '.count').textContent).toBe('1 aan');
  store.apply({ type: 'capability', deviceId: light.deviceId, capabilityId: 'onoff', value: false, at: null });
  flush();
  await settle(element);
  expect(inside(element, '.count').textContent).toBe('Alles uit');
  element.section = own({ tiles: [sensor] });
  await settle(element);
  expect(element.shadowRoot!.querySelector('.count')).toBeNull();
});

test('while editing a section has a grip before its title and ends with Tegel toevoegen', async () => {
  const { element } = await ownSection({ name: 'Buiten' }, { editing: true });
  const grip = inside(element, '.head .grip');
  expect(grip.getAttribute('aria-label')).toBe('Verplaats Buiten');
  expect(inside(element, '.head').firstElementChild).toBe(grip);
  const opens = record(element, 'open-add');
  const slot = inside(element, '.add-slot');
  expect(slot.textContent!.trim()).toBe('Tegel toevoegen');
  slot.click();
  expect(opens).toEqual([{ sectionId: 'own:a' }]);
  element.editing = false;
  await settle(element);
  expect(element.shadowRoot!.querySelector('.grip')).toBeNull();
  expect(element.shadowRoot!.querySelector('.add-slot')).toBeNull();
});

test('a tap on the grip opens the menu of the section', async () => {
  const { element } = await ownSection({}, { editing: true });
  inside(element, '.head .grip').click();
  await settle(element);
  expect((inside(element, 'mh-section-menu') as HTMLElement & { open: boolean }).open).toBe(true);
});

test('an empty section says so, differently while editing', async () => {
  const { element } = await ownSection();
  expect(inside(element, '.empty').textContent).toBe('Nog leeg.');
  element.editing = true;
  await settle(element);
  expect(inside(element, '.empty').textContent).toBe('Nog leeg. Voeg een tegel toe, of sleep er een heen.');
});

test('the edit mode reaches the tiles of a section', async () => {
  const { element } = await ownSection({ tiles: camper().dashboard.sections[0]!.tiles }, { editing: true });
  const tiles = [...element.shadowRoot!.querySelectorAll('mh-light-tile')] as (HTMLElement & { editing: boolean })[];
  expect(tiles.length).toBeGreaterThan(3);
  expect(tiles.every((tile) => tile.editing)).toBe(true);
});

test('a flow stands half as wide as the section, also next to other tiles', () => {
  const css = (customElements.get('mh-section') as unknown as { styles: { cssText?: string }[] }).styles.map((part) => part.cssText ?? '').join('\n');
  expect(css).toMatch(/\.tiles > mh-flow-tile\s*\{[^}]*grid-column:\s*span 2/);
});

test('a section measures its tiles and shows where a dragged one would land', async () => {
  const tiles = camper().dashboard.sections[0]!.tiles.slice(0, 3);
  const { element } = await ownSection({ tiles }, { editing: true });
  const shownTiles = [...element.shadowRoot!.querySelectorAll<HTMLElement & { spec: TileSpec }>('mh-light-tile')];
  shownTiles.forEach((tile, i) => { tile.getBoundingClientRect = () => ({ left: i * 10, top: 5, width: 8, height: 6, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) }); });
  expect(element.tileSlots()).toEqual(tiles.map((spec, i) => ({ id: spec.id, left: i * 10, top: 5, width: 8, height: 6 })));
  element.dragged = tiles[0]!.id;
  element.dropAt = { index: 1, wide: true, height: 120 };
  await settle(element);
  const children = [...element.shadowRoot!.querySelectorAll('.tiles > *')];
  const place = inside(element, '.placeholder');
  // the dragged tile stays in the page (a finger keeps reporting to it) but is not shown
  expect(shownTiles[0]!.hasAttribute('data-dragged')).toBe(true);
  expect(children.indexOf(place)).toBe(children.indexOf(shownTiles[1]!) + 1);
  expect(place.classList.contains('wide')).toBe(true);
  expect(place.style.getPropertyValue('--_height')).toBe('120px');
  element.dropAt = { index: 2, wide: false, height: 80 };
  await settle(element);
  expect([...element.shadowRoot!.querySelectorAll('.tiles > *')].indexOf(inside(element, '.placeholder'))).toBe(children.length - 2);
  element.dragged = null;
  element.dropAt = null;
  await settle(element);
  expect(element.shadowRoot!.querySelector('.placeholder')).toBeNull();
  expect(shownTiles[0]!.hasAttribute('data-dragged')).toBe(false);
});

test('the empty place also shows in an empty section, instead of the text', async () => {
  const { element } = await ownSection({}, { editing: true, dropAt: { index: 0, wide: false, height: 80 } });
  expect(element.shadowRoot!.querySelector('.empty')).toBeNull();
  expect(element.shadowRoot!.querySelectorAll('.placeholder')).toHaveLength(1);
});

// ----- on a phone -----

/** Until the section and its tiles have heard each other. */
async function calm(element: MhSection): Promise<void> {
  for (let round = 0; round < 4; round += 1) {
    await element.updateComplete;
    await new Promise((done) => setTimeout(done, 0));
  }
}
type ShownTile = HTMLElement & { spec: TileSpec; wide: boolean; alone: boolean };
const shownTiles = (element: MhSection) => [...element.shadowRoot!.querySelectorAll<ShownTile>('.tiles > *')];

async function phoneSection(tiles: TileSpec[], density: 'phone' | 'comfortable' = 'phone') {
  const fake = camper();
  const section: Section = { id: 'own:a', kind: 'own', titleKey: 'section.own', tiles };
  const element = await mount<MhSection>('mh-section', { section, ctx: fake.ctx, density, note: '' });
  await calm(element);
  return { element, ids: () => shownTiles(element).map((tile) => tile.spec.id) };
}
const lamps = (widths: ('single' | 'wide')[]): TileSpec[] => {
  const all = camper().dashboard.sections.find((s) => s.kind === 'lights')!.tiles;
  return widths.map((phoneSize, index) => ({ ...all[index]!, phoneSize }));
};

test('on a phone a single tile further on moves up into the gap before a wide one, also for the keyboard', async () => {
  const tiles = lamps(['single', 'wide', 'single', 'single']);
  const [a, b, c, d] = tiles.map((tile) => tile.id);
  const phone = await phoneSection(tiles);
  // the order on the page is the order that is seen, so Tab and a screen reader follow it
  expect(phone.ids()).toEqual([a, c, b, d]);
  const laptop = await phoneSection(tiles, 'comfortable');
  expect(laptop.ids()).toEqual([a, b, c, d]);
});

test('on a phone the tiles stand in their order from the first time they are drawn: none moves, so a widget does not load again', async () => {
  const weather: TileSpec = { kind: 'widget', id: 'weather', size: 'wide', widget: 'weather', settings: { days: true } };
  const [first, second] = lamps(['single', 'single']).map((tile) => ({ ...tile, id: `${tile.id}-2` }));
  const tiles = [...lamps(['single', 'wide', 'single']), first!, weather, second!];
  const fake = camper();
  const element = document.createElement('mh-section') as MhSection;
  Object.assign(element, { section: { id: 'own:a', kind: 'own', titleKey: 'section.own', tiles } satisfies Section, ctx: fake.ctx, density: 'phone', note: '' });
  document.body.append(element);
  const moved: string[] = [];
  new MutationObserver((records) => {
    for (const r of records) for (const node of r.removedNodes) if (node instanceof HTMLElement && node.dataset['tileId']) moved.push(node.dataset['tileId']);
  }).observe(element.shadowRoot!, { childList: true, subtree: true });
  await calm(element);
  const [a, b, c, d, , f] = tiles.map((tile) => tile.id);
  // the weather with its days is wide as well: the lamp after it moves up into the gap before it
  expect(shownTiles(element).map((tile) => tile.spec.id)).toEqual([a, c, b, d, f, 'weather']);
  expect(moved).toEqual([]);
});

test('on a phone a tile that keeps the focus keeps it when the tiles move to fill a gap', async () => {
  const tiles = lamps(['single', 'single', 'single', 'single']);
  const fake = camper();
  const element = await mount<MhSection>('mh-section', { section: { id: 'own:a', kind: 'own', titleKey: 'section.own', tiles } satisfies Section, ctx: fake.ctx, density: 'phone', note: '', sizing: true });
  await calm(element);
  const second = shownTiles(element)[1]!;
  second.focus();
  expect(element.shadowRoot!.activeElement).toBe(second);
  // made wide: the third tile moves up before it
  element.section = { ...element.section, tiles: tiles.map((tile, index) => (index === 1 ? { ...tile, phoneSize: 'wide' } : tile)) };
  await calm(element);
  expect(shownTiles(element).map((tile) => tile.spec.id)).toEqual([0, 2, 1, 3].map((index) => tiles[index]!.id));
  expect(element.shadowRoot!.activeElement).toBe(second);
});

test('on a phone the only tile of a section is wide; a hidden one does not count', async () => {
  const [lamp] = lamps(['single']);
  const one = await phoneSection([lamp!]);
  expect(shownTiles(one.element).map((tile) => [tile.alone, tile.wide])).toEqual([[true, true]]);
  const link: TileSpec = { kind: 'widget', id: 'w', size: 'single', widget: 'board', settings: { board: 'gone' } };
  const hidden = await phoneSection([link, lamp!]);
  expect(shownTiles(hidden.element).map((tile) => [tile.spec.id, tile.alone, tile.wide])).toEqual([['w', false, false], [lamp!.id, true, true]]);
  const two = await phoneSection(lamps(['single', 'single']));
  expect(shownTiles(two.element).map((tile) => tile.wide)).toEqual([false, false]);
});

test('while tiles are made wider or narrower they are that only: no grip, no menu, no place to add', async () => {
  const fake = camper();
  const section = fake.dashboard.sections.find((s) => s.kind === 'lights')!;
  const element = await mount<MhSection>('mh-section', { section, ctx: fake.ctx, density: 'phone', note: '', sizing: true });
  await calm(element);
  const tiles = shownTiles(element) as (ShownTile & { sizing: boolean; editing: boolean })[];
  expect(new Set(tiles.map((tile) => `${tile.sizing} ${tile.editing}`))).toEqual(new Set(['true true']));
  expect([element.shadowRoot!.querySelector('mh-section-menu'), element.shadowRoot!.querySelector('.grip'), element.shadowRoot!.querySelector('.add-slot')]).toEqual([null, null, null]);
});

/** A kitchen with three lamps, a smoke detector and a temperature sensor, with a title of its own. */
async function kitchen(partial: Partial<Section> = {}, props: Record<string, unknown> = {}) {
  const lampOf = (id: string, on: boolean) => device({ id, name: id, deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: on }), cap('dim', { setable: true, min: 0, max: 1, value: 0.5 })] });
  const devices = [
    lampOf('a', true), lampOf('b', true), lampOf('c', false),
    device({ id: 'smoke', name: 'Rook', deviceClass: 'sensor', caps: [cap('alarm_smoke', { type: 'boolean', value: false })] }),
    device({ id: 'temp', name: 'Warmte', deviceClass: 'sensor', caps: [cap('measure_temperature', { units: '°C', value: 20.4 })] }),
    device({ id: 'yard', name: 'Buiten', deviceClass: 'sensor', caps: [cap('measure_temperature', { units: '°C', value: 11.4 })] }),
  ];
  const fake = fakeContext(devices);
  const tiles = (...ids: string[]): TileSpec[] => ids.map((id) => ({ ...tilesFor(devices.find((one) => one.id === id)!)[0]!, id }));
  const section: Section = { ...own({ name: 'Keuken' }), tiles: tiles('a', 'b', 'c', 'smoke', 'temp'), ...partial };
  fake.smart.watch({ tiles: section.tiles.map((spec) => ({ spec, sectionId: section.id })), sections: [] });
  const element = await mount<MhSection>('mh-section', { section, ctx: fake.ctx, density: 'comfortable', note: '', ...props });
  const report = async (deviceId: string, capabilityId: string, value: number | boolean) => {
    fake.store.apply({ type: 'capability', deviceId, capabilityId, value, at: null });
    fake.flush();
    await settle(element);
  };
  const count = () => element.shadowRoot!.querySelector('.count')?.textContent ?? null;
  return { ...fake, element, section, tiles, report, count };
}

test('a title with values is filled in, and everything named after the section keeps its plain name', async () => {
  const s = await kitchen({ title: { text: 'Licht: {on} van {count}, buiten {out}', slots: { out: { deviceId: 'yard' } } } }, { editing: true });
  const heading = inside(s.element, 'h2');
  expect(heading.textContent).toBe('Licht: 2 van 3, buiten 11,4 °C');
  expect(inside(s.element, 'section').getAttribute('aria-labelledby')).toBe(heading.id);
  expect(inside(s.element, '.grip').getAttribute('aria-label')).toBe('Verplaats Keuken');
  expect(trigger(s.element).getAttribute('aria-label')).toBe('Menu van Keuken');
  expect(menuOf(s.element).groups.map((group) => (group as { title?: string }).title).join('|')).not.toContain('Licht');
});

test('only a title with values has a most of lines, for a value can be of any length: whole, collapsed and in own CSS', async () => {
  const title = { text: 'Licht: {on}' };
  const filled = async (partial: Partial<Section>) => (await kitchen(partial)).element.hasAttribute('filled');
  expect([await filled({}), await filled({ title }), await filled({ title, folded: true })]).toEqual([false, true, true]);
  const { element } = await kitchen({ title });
  element.section = { ...element.section, title: undefined };
  await settle(element);
  expect(element.hasAttribute('filled')).toBe(false);
  expect(cssOf(element)).toMatch(/:host\(\[filled\]\) :is\(h2, \.outer\) \.title\s*\{[^}]*-webkit-line-clamp: var\(--section-title-lines\)/);
});

test('a title follows its tiles and its own devices', async () => {
  const s = await kitchen({ title: { text: '{on} van {count}, buiten {out}', slots: { out: { deviceId: 'yard' } } } });
  await s.report('c', 'onoff', true);
  expect([titleOf(s.element), s.count()]).toEqual(['3 van 3, buiten 11,4 °C', '3 aan']);
  await s.report('yard', 'measure_temperature', -2);
  expect(titleOf(s.element)).toBe('3 van 3, buiten -2 °C');
});

test('a title follows its tiles too where nothing stands beside it, also when it only asks', async () => {
  const s = await kitchen();
  s.element.section = { ...s.section, tiles: s.tiles('smoke', 'temp'), title: { text: '{if alarm}Alarm!{else}Alles rustig{end}' } };
  await settle(s.element);
  expect([titleOf(s.element), s.count()]).toEqual(['Alles rustig', null]);
  await s.report('smoke', 'alarm_smoke', true);
  expect(titleOf(s.element)).toBe('Alarm!');
});

test('a tile that is hidden by its conditions does not count in the title, one past its limit counts as an alarm', async () => {
  const s = await kitchen();
  const [a, b, c, smoke, temp] = s.tiles('a', 'b', 'c', 'smoke', 'temp');
  const tiles: TileSpec[] = [a!, { ...b!, id: 'b-2', show: [{ value: { deviceId: 'b', capabilityId: 'onoff' }, is: false }] }, c!, smoke!, { ...temp!, limits: { measure_temperature: { alarm: { above: 25 } } } } as DeviceTileSpec];
  s.smart.watch({ tiles: tiles.map((spec) => ({ spec, sectionId: 'own:a' })), sections: [] });
  s.element.section = { ...s.section, tiles, title: { text: '{on} van {count}, {alarm} alarm' } };
  await settle(s.element);
  expect(titleOf(s.element)).toBe('1 van 2, 0 alarm');
  await s.report('temp', 'measure_temperature', 26);
  await settle(s.element);
  expect(titleOf(s.element)).toBe('1 van 2, 1 alarm');
});

test('the count beside a title can be left out, also the temperature of a room', async () => {
  const s = await kitchen();
  expect(s.count()).toBe('2 aan');
  s.element.section = { ...s.section, counter: false };
  await settle(s.element);
  expect(s.count()).toBeNull();
  const room = await kitchen({ zone: 'none', tiles: [] });
  expect(room.count()).toMatch(/°$/);
  room.element.section = { ...room.section, counter: false };
  await settle(room.element);
  expect(room.count()).toBeNull();
});

test('a title that says nothing now, or cannot be read, is the plain name', async () => {
  for (const text of ['{if on > 5}Druk{end}', '{on van']) expect([text, titleOf((await kitchen({ title: { text } })).element)]).toEqual([text, 'Keuken']);
});

test('a section without its heading keeps its plain name, and follows nothing for a title that is not there', async () => {
  const s = await kitchen();
  const listen = vi.spyOn(s.store, 'subscribeDevice');
  s.element.section = { ...s.section, tiles: s.tiles('temp'), heading: false, title: { text: 'Buiten {out}', slots: { out: { deviceId: 'yard' } } } };
  await settle(s.element);
  expect(inside(s.element, 'section').getAttribute('aria-label')).toBe('Keuken');
  expect(listen.mock.calls.map(([id]) => id)).not.toContain('yard');
});

test('a title that tells the time goes on with the minute', async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(2026, 10, 24, 11, 8, 30));
    const s = await kitchen({ title: { text: 'Keuken om {time}' } });
    expect(titleOf(s.element)).toBe('Keuken om 11:08');
    vi.advanceTimersByTime(30_000);
    await settle(s.element);
    expect(titleOf(s.element)).toBe('Keuken om 11:09');
  } finally { vi.useRealTimers(); }
});

test('a section that is always there stands whatever its own conditions say; its tiles follow theirs', async () => {
  const never = [{ value: { deviceId: 'temp', capabilityId: 'measure_temperature' }, above: 90 }];
  const s = await kitchen();
  const [a, b] = s.tiles('a', 'b');
  const tiles: TileSpec[] = [a!, { ...b!, id: 'b-2', show: never }];
  s.smart.watch({ tiles: tiles.map((spec) => ({ spec, sectionId: 'own:a' })), sections: [{ id: 'own:a', show: never, tileIds: ['a', 'b-2'] }] });
  s.element.section = { ...s.section, tiles, show: never };
  await settle(s.element);
  expect(s.element.hidden).toBe(true);
  s.element.always = true;
  await settle(s.element);
  expect(s.element.hidden).toBe(false);
  await Promise.all([...s.element.shadowRoot!.querySelectorAll('.tiles > *')].map((tile) => (tile as unknown as { updateComplete: Promise<unknown> }).updateComplete));
  expect([...s.element.shadowRoot!.querySelectorAll<HTMLElement & { spec: TileSpec }>('.tiles > *')].filter((tile) => !tile.hidden).map((tile) => tile.spec.id)).toEqual(['a']);
});

// ----- collapsed to one row -----

const drawnTiles = (element: MhSection) => [...element.shadowRoot!.querySelectorAll<ShownTile & { state: string }>('[data-tile-id]')];
const row = (element: MhSection) => inside<HTMLButtonElement>(element, 'button.row');
/** What stands in the row, and what a screen reader hears of it. */
const rowSays = (element: MhSection) => [row(element).textContent!.replace(/\s+/g, ' ').trim(), row(element).getAttribute('aria-label')];
const cssOf = (element: MhSection) => (element.constructor as unknown as { styles: { cssText?: string }[] }).styles.map((s) => s.cssText ?? '').join('\n');

test('collapsed a section is one row: a button with its icon, its name, its count and an arrow, and none of its tiles is made', async () => {
  const s = await kitchen({ folded: true }, { folded: true, note: 'Deze sleutel mag geen flows starten.' });
  expect(rowSays(s.element)).toEqual(['Keuken2 aan', 'Keuken, 2 aan, openen']);
  expect([...row(s.element).children].map((child) => [child.localName, child.getAttribute('part') ?? child.getAttribute('name')])).toEqual([
    ['mh-icon', 'view_agenda'], ['span', 'section-title'], ['span', 'section-count'], ['mh-icon', 'chevron_right'],
  ]);
  const heading = inside(s.element, 'h2');
  expect([heading.contains(row(s.element)), inside(s.element, 'section').getAttribute('aria-labelledby')]).toEqual([true, inside(s.element, '.title').id]);
  expect([...s.element.shadowRoot!.querySelectorAll('button, mh-section-menu, .note, .tiles')]).toEqual([row(s.element)]);
  expect(drawnTiles(s.element)).toEqual([]);
  s.element.density = 'phone';
  await calm(s.element);
  expect(drawnTiles(s.element)).toEqual([]);
});

test('the whole of the row is what is tapped, large enough for a finger, with a frame and without', async () => {
  const s = await kitchen({ folded: true }, { folded: true });
  expect(inside(s.element, 'section').getAttribute('part')).toBe('section');
  const css = cssOf(s.element);
  expect(css).toMatch(/:host\(\[folded\]\) section\s*\{[^}]*position: relative;[^}]*min-height: var\(--target-min\)/);
  expect(css).toMatch(/\.row::after\s*\{[^}]*position: absolute; inset: 0;/);
  s.element.section = { ...s.section, frame: false };
  await settle(s.element);
  expect([s.element.hasAttribute('frameless'), inside(s.element, 'section').getAttribute('part')]).toEqual([true, 'section frameless']);
  expect(rowSays(s.element)).toEqual(['Keuken2 aan', 'Keuken, 2 aan, openen']);
});

test('a tap on the row gives no blue square of the browser: the row has its own shade for what is pressed', async () => {
  const css = cssOf((await kitchen({ folded: true }, { folded: true })).element);
  expect(css).toMatch(/\n\s*\.row\s*\{[^}]*-webkit-tap-highlight-color: transparent/);
  expect(css).toMatch(/\.row:active::after\s*\{[^}]*var\(--state-pressed\)/);
});

test('a tap on the row asks to open the section', async () => {
  const s = await kitchen({ folded: true }, { folded: true });
  const asked = record(s.element, 'open-section');
  row(s.element).click();
  expect(asked).toEqual([{ sectionId: 'own:a' }]);
  // the page gives the focus back to it once the window is closed
  expect(focused()).toBe(row(s.element));
});

test('a row without a count says only its name; its heading is there also when it was hidden', async () => {
  const s = await kitchen();
  s.element.section = { ...s.section, tiles: s.tiles('smoke', 'temp'), heading: false, folded: true };
  s.element.folded = true;
  await settle(s.element);
  expect(rowSays(s.element)).toEqual(['Keuken', 'Keuken, openen']);
  s.element.section = { ...s.section, counter: false, folded: true };
  await settle(s.element);
  expect(rowSays(s.element)).toEqual(['Keuken', 'Keuken, openen']);
});

test('a title with values is filled in in the row, also for a screen reader, and follows its devices', async () => {
  const s = await kitchen({ folded: true, title: { text: 'Licht {on} van {count}, buiten {out}', slots: { out: { deviceId: 'yard' } } } }, { folded: true });
  expect(rowSays(s.element)).toEqual(['Licht 2 van 3, buiten 11,4 °C2 aan', 'Licht 2 van 3, buiten 11,4 °C, 2 aan, openen']);
  await s.report('yard', 'measure_temperature', -2);
  await s.report('c', 'onoff', true);
  expect(rowSays(s.element)[1]).toBe('Licht 3 van 3, buiten -2 °C, 3 aan, openen');
});

test('the count of a collapsed section follows every device in it, also where nothing is counted', async () => {
  const s = await kitchen({ folded: true }, { folded: true });
  for (const [id, text] of [['a', '1 aan'], ['b', 'Alles uit']] as const) {
    await s.report(id, 'onoff', false);
    expect(s.count()).toBe(text);
  }
  const listen = vi.spyOn(s.store, 'subscribeDevice');
  s.element.section = { ...s.section, folded: true, tiles: s.tiles('smoke', 'temp') };
  await settle(s.element);
  expect(new Set(listen.mock.calls.map(([id]) => id))).toEqual(new Set(['smoke', 'temp']));
});

test('an alarm stands under the row, wide and outside the button, until it is over', async () => {
  for (const [density, wide] of [['comfortable', true], ['phone', true]] as const) {
    const s = await kitchen({ folded: true }, { folded: true, density });
    await s.report('smoke', 'alarm_smoke', true);
    await calm(s.element);
    expect(drawnTiles(s.element).map((tile) => [tile.spec.id, tile.state, tile.wide])).toEqual([['smoke', 'danger', wide]]);
    expect(row(s.element).contains(drawnTiles(s.element)[0]!)).toBe(false);
    expect(drawnTiles(s.element)[0]!.getAttribute('exportparts')).toBe(TILE_PARTS);
    await s.report('smoke', 'alarm_smoke', false);
    expect([drawnTiles(s.element), s.element.shadowRoot!.querySelector('.tiles')]).toEqual([[], null]);
    document.body.replaceChildren();
  }
});

test('an alarm of a tile that its own conditions hide otherwise is under the row too, but not a moment longer', async () => {
  const never = [{ value: { deviceId: 'temp', capabilityId: 'measure_temperature' }, above: 90 }];
  const s = await kitchen({ folded: true }, { folded: true });
  const tiles = s.section.tiles.map((spec) => (spec.id === 'smoke' ? { ...spec, show: never } : spec));
  s.smart.watch({ tiles: tiles.map((spec) => ({ spec, sectionId: 'own:a' })), sections: [] });
  s.element.section = { ...s.section, tiles, folded: true };
  await s.report('smoke', 'alarm_smoke', true);
  await calm(s.element);
  expect(drawnTiles(s.element).map((tile) => [tile.spec.id, tile.hidden])).toEqual([['smoke', false]]);
  await s.report('smoke', 'alarm_smoke', false);
  expect(drawnTiles(s.element)).toEqual([]);
});

test('opened out again the tile of an alarm has its own size back', async () => {
  const s = await kitchen({ folded: true }, { folded: true });
  await s.report('smoke', 'alarm_smoke', true);
  s.element.folded = false;
  await calm(s.element);
  const smoke = drawnTiles(s.element).find((tile) => tile.spec.id === 'smoke')!;
  expect([smoke.spec, smoke.wide, smoke.alone]).toEqual([s.section.tiles[3], false, false]);
});

test('what changed while a tile was not on the page is seen when it comes back: a second alarm, and all of them opened out again', async () => {
  const s = await kitchen({ folded: true }, { folded: true });
  for (const on of [true, false, true]) {
    await s.report('smoke', 'alarm_smoke', on);
    await calm(s.element);
  }
  expect(drawnTiles(s.element).map((tile) => [tile.state, tile.shadowRoot!.textContent!.includes('Geen rook')])).toEqual([['danger', false]]);
  s.element.folded = false;
  await calm(s.element);
  const lampA = () => drawnTiles(s.element).find((tile) => tile.spec.id === 'a')!;
  expect(lampA().state).toBe('on');
  s.element.folded = true;
  await calm(s.element);
  await s.report('a', 'onoff', false);
  s.element.folded = false;
  await calm(s.element);
  expect(lampA().state).toBe('off');
});

test('a limit of the owner that is an alarm counts as one under the row; attention stays inside', async () => {
  const s = await kitchen();
  const limited = (id: string, limits: DeviceTileSpec['limits']): TileSpec => ({ ...s.tiles('temp')[0]!, id, limits } as DeviceTileSpec);
  const tiles: TileSpec[] = [...s.tiles('a', 'b'), limited('red', { measure_temperature: { alarm: { above: 25 } } }), limited('amber', { measure_temperature: { warn: { above: 22 } } })];
  s.smart.watch({ tiles: tiles.map((spec) => ({ spec, sectionId: 'own:a' })), sections: [] });
  Object.assign(s.element, { section: { ...s.section, folded: true, tiles }, folded: true });
  await settle(s.element);
  await s.report('temp', 'measure_temperature', 23);
  await settle(s.element);
  expect(drawnTiles(s.element)).toEqual([]);
  await s.report('temp', 'measure_temperature', 26);
  await calm(s.element);
  expect(drawnTiles(s.element).map((tile) => [tile.spec.id, tile.state])).toEqual([['red', 'danger']]);
});

test('a limit that is passed no longer is under the row for its minute, and then goes though no device says anything', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], shouldAdvanceTime: true });
  try {
    const s = await kitchen();
    const tiles: TileSpec[] = [...s.tiles('a'), { ...s.tiles('temp')[0]!, limits: { measure_temperature: { alarm: { above: 25 } } } } as DeviceTileSpec];
    s.smart.watch({ tiles: tiles.map((spec) => ({ spec, sectionId: 'own:a' })), sections: [] });
    Object.assign(s.element, { section: { ...s.section, folded: true, tiles }, folded: true });
    const shown = async () => { await calm(s.element); return drawnTiles(s.element).map((tile) => tile.spec.id); };
    await s.report('temp', 'measure_temperature', 26);
    expect(await shown()).toEqual(['temp']);
    await s.report('temp', 'measure_temperature', 20);
    expect(await shown()).toEqual(['temp']);
    vi.advanceTimersByTime(HOLD_MS);
    expect(await shown()).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

test('an alarm that is over keeps its tile while the focus is in it; the row waits likewise when its section has to go', async () => {
  const s = await kitchen({ folded: true }, { folded: true });
  await s.report('smoke', 'alarm_smoke', true);
  await calm(s.element);
  const [smoke] = drawnTiles(s.element);
  smoke!.focus();
  await s.report('smoke', 'alarm_smoke', false);
  expect(drawnTiles(s.element)).toEqual([smoke]);
  row(s.element).focus();
  await calm(s.element);
  expect(drawnTiles(s.element)).toEqual([]);

  const never = [{ value: { deviceId: 'temp', capabilityId: 'measure_temperature' }, above: 90 }];
  s.smart.watch({ tiles: s.section.tiles.map((spec) => ({ spec, sectionId: 'own:a' })), sections: [{ id: 'own:a', show: never, tileIds: s.section.tiles.map((spec) => spec.id) }] });
  s.element.section = { ...s.section, folded: true, show: never };
  await settle(s.element);
  expect(s.element.hidden).toBe(false);
  row(s.element).blur();
  await calm(s.element);
  expect(s.element.hidden).toBe(true);
});

test('collapsed while a flow or a widget in it has the focus, the focus goes to the row; opened out from the row, to where the section starts', async () => {
  const flow: TileSpec = { kind: 'flow', id: 'start', flowId: 'f-1', flowKind: 'flow', name: 'Koffie', size: 'single' } as TileSpec;
  const clock: TileSpec = { kind: 'widget', id: 'clock', widget: 'clock', settings: {}, size: 'single' };
  for (const spec of [flow, clock]) {
    const s = await kitchen({}, { sizing: true, density: 'phone' });
    s.element.section = { ...s.section, folded: true, tiles: [...s.tiles('a'), spec] };
    await calm(s.element);
    drawnTiles(s.element)[1]!.focus();
    expect(drawnTiles(s.element)[1]!.contains((focused()!.getRootNode() as ShadowRoot).host)).toBe(true);
    Object.assign(s.element, { sizing: false, folded: true });
    await calm(s.element);
    expect([drawnTiles(s.element), focused()]).toEqual([[], row(s.element)]);
    s.element.folded = false;
    await calm(s.element);
    expect(focused()).toBe(trigger(s.element));
    document.body.replaceChildren();
  }
});

test('while arranging a collapsed section stands whole in a dashed frame, with a label that says so', async () => {
  const s = await kitchen({ folded: true, heading: false }, { editing: true });
  expect(drawnTiles(s.element)).toHaveLength(5);
  const labelsOf = () => [...s.element.shadowRoot!.querySelectorAll('.head .count')].map((label) => label.textContent);
  // the label stands where the count is otherwise, so there is as much room for the name
  expect([labelsOf(), s.element.hasAttribute('unfolded')]).toEqual([['Ingeklapt'], true]);
  // and where the two do not fit beside each other the label goes under the name, which is not broken for it
  expect([...inside(s.element, '.head > .fits').children].map((part) => part.localName)).toEqual(['h2', 'span']);
  expect(cssOf(s.element)).toMatch(/\.fits\s*\{[^}]*flex-wrap: wrap;[^}]*justify-content: space-between;/);
  expect(inside(s.element, '.head').hasAttribute('data-heading-hidden')).toBe(false);
  expect(cssOf(s.element)).toMatch(/:host\(\[frameless\]\[editing\]\) section, :host\(\[unfolded\]\) section\s*\{\s*border: var\(--edit-ring-width\) dashed var\(--drop-border\)/);
  const display = menuOf(s.element).groups.find((group) => (group as unknown as { id: string }).id === 'display')!;
  expect(display.items!.map((item) => item.checked)).toEqual([true, true, true]);
  // on a phone, while its tiles are made wider or narrower
  Object.assign(s.element, { editing: false, sizing: true, density: 'phone' });
  await calm(s.element);
  expect([labelsOf(), s.element.hasAttribute('unfolded'), drawnTiles(s.element).length]).toEqual([['Ingeklapt'], true, 5]);
  // where it stands whole for another reason there is nothing to say, but its heading stays
  Object.assign(s.element, { sizing: false });
  await calm(s.element);
  expect([labelsOf(), s.element.hasAttribute('unfolded'), drawnTiles(s.element).length]).toEqual([['2 aan'], false, 5]);
  expect(s.element.shadowRoot!.querySelector('.fits')).toBeNull();
});

test('a section that was off the page comes back as things are now: its tiles, its count and its row', async () => {
  for (const folded of [false, true]) {
    const s = await kitchen(folded ? { folded } : {}, { folded });
    s.element.remove();
    await s.report('a', 'onoff', false);
    await s.report('smoke', 'alarm_smoke', true);
    document.body.append(s.element);
    await calm(s.element);
    expect(s.count()).toBe('1 aan');
    expect(drawnTiles(s.element).map((tile) => [tile.spec.id, tile.state]).filter(([id]) => id === 'a' || id === 'smoke')).toEqual([...(folded ? [] : [['a', 'off']]), ['smoke', 'danger']]);
    document.body.replaceChildren();
  }
});

/** Every way a section can stand on the page, by name: what of it differs, and what it is given. */
const STANDS: readonly (readonly [name: string, partial: Partial<Section>, props?: Record<string, unknown>])[] = [
  ['by itself', {}],
  ['with values in its title', { title: { text: 'Licht {on} van {count}, buiten {out}', slots: { out: { deviceId: 'yard' } } } }],
  ['without its count', { counter: false }],
  ['with a colour of its own and a reason', {}, { seed: '#3a5ba9', note: 'Deze sleutel mag geen flows starten.' }],
  ['without its frame', { frame: false }],
  ['without its heading', { heading: false }],
  ['without its heading, with a reason', { heading: false }, { note: 'Deze sleutel mag geen flows starten.' }],
  ['without its frame and its heading', { frame: false, heading: false }],
  ['empty', { tiles: [] }],
  ['in a window', {}, { fixed: true }],
  ['on a phone', {}, { density: 'phone' }],
  ['on a phone, its tiles made wider', {}, { density: 'phone', sizing: true }],
  ['editing', {}, { editing: true }],
  ['editing, without its frame and its heading', { frame: false, heading: false }, { editing: true }],
  ['editing, with a tile over it', {}, { editing: true, dropAt: { index: 1, wide: true, height: 112 }, dragged: 'b' }],
  ['editing, collapsed', { folded: true }, { editing: true }],
  ['collapsed', { folded: true }, { folded: true }],
  ['collapsed, without its frame', { folded: true, frame: false }, { folded: true, seed: '#3a5ba9' }],
];
/** Without the number of its heading, which only counts how many there were, and the names its tiles pass up. */
const builtAs = (element: Element): string => structure(element).replace(/section-\d+/g, 'section-n').replaceAll(TILE_PARTS, 'of tiles');

test('without own CSS a section is built as it always was', async () => {
  const lines: string[] = [];
  for (const [name, partial, props] of STANDS) lines.push(`${name}: ${builtAs((await kitchen(partial, props)).element)}`);
  // the file beside this test holds what stands on every dashboard now: when it differs, the code changed that; do not write it anew
  await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('fixtures/plain-section.snap.txt');
});

// ----- only on some screens -----

const TILE_IDS = ['a', 'b', 'c', 'smoke', 'temp'];

/** The kitchen, on a screen of a kind that can become another one, with a clock that knows it. */
async function kitchenOn(kind: ScreenKind, partial: Partial<Section> | ((of: Awaited<ReturnType<typeof kitchen>>) => Partial<Section>) = {}, props: Record<string, unknown> = {}) {
  const s = await kitchen();
  const section: Section = { ...s.section, ...(typeof partial === 'function' ? partial(s) : partial) };
  const { id: sectionId, show, screens, tiles } = section;
  let [screen, at] = [kind, Date.now()];
  const smart = createSmartClock({ store: s.store, t: () => s.ctx.t, now: () => at, screen: () => screen });
  onTestFinished(() => { smart.dispose(); });
  smart.watch({ tiles: tiles.map((spec) => ({ spec, sectionId })), sections: [{ id: sectionId, ...(show ? { show } : {}), ...(screens ? { screens } : {}), tileIds: tiles.map((spec) => spec.id) }] });
  Object.assign(s.element, { ctx: { ...s.ctx, smart }, section, ...props });
  await calm(s.element);
  return {
    ...s, section, smart,
    become: async (next: ScreenKind) => { screen = next; smart.refresh(); await calm(s.element); },
    /** Until what an alarm kept is let go. */
    later: async () => { at += HOLD_MS; smart.refresh(); await calm(s.element); },
    report: async (...told: Parameters<typeof s.report>) => { await s.report(...told); await calm(s.element); },
    seen: () => (s.element.hidden ? null : drawnTiles(s.element).filter((tile) => !tile.hidden).map((tile) => tile.spec.id)),
  };
}
const forPhones: Partial<Section> = { screens: ['phone'] };
/** The kitchen in which one tile is for phones. */
const oneForPhones = (id: string) => (s: Awaited<ReturnType<typeof kitchen>>): Partial<Section> => ({ tiles: s.tiles(...TILE_IDS).map((spec) => (spec.id === id ? { ...spec, screens: ['phone' as const] } : spec)) });

test('a tile that does not belong on this screen leaves no gap and is not counted, however close the tiles stand', async () => {
  for (const density of ['comfortable', 'compact', 'phone'] as const) {
    const s = await kitchenOn('laptop', oneForPhones('b'), { density });
    expect([density, s.seen(), s.count()]).toEqual([density, ['a', 'c', 'smoke', 'temp'], '1 aan']);
    // and it comes when this becomes a screen it belongs on, though no device says anything
    await s.become('phone');
    expect([density, s.seen(), s.count()]).toEqual([density, TILE_IDS, '2 aan']);
    document.body.replaceChildren();
  }
  // the one that is left on a phone takes the whole width
  const two = await kitchenOn('tablet', (s) => ({ tiles: [s.tiles('a')[0]!, { ...s.tiles('b')[0]!, screens: ['phone'] }] }), { density: 'phone' });
  expect(drawnTiles(two.element).filter((tile) => !tile.hidden).map((tile) => [tile.spec.id, tile.alone, tile.wide])).toEqual([['a', true, true]]);
});

test('a section that does not belong on this screen is gone with its heading, and there at once when it does', async () => {
  const s = await kitchenOn('laptop', forPhones);
  expect(s.seen()).toBeNull();
  await s.become('phone');
  expect([s.seen(), titleOf(s.element), s.count()]).toEqual([TILE_IDS, 'Keuken', '2 aan']);
  await s.become('tablet');
  expect(s.seen()).toBeNull();
});

test('with a tile in alarm that tile alone is there, until the alarm has been over for its minute', async () => {
  for (const density of ['comfortable', 'phone'] as const) {
    const s = await kitchenOn('laptop', { ...forPhones, title: { text: 'Keuken {on}/{count}, {alarm}' } }, { density, note: 'Deze sleutel mag geen flows starten.' });
    await s.report('smoke', 'alarm_smoke', true);
    // what is not there is not counted, and nothing is said of it
    expect([s.seen(), titleOf(s.element), s.count(), s.element.shadowRoot!.querySelector('.note, .empty')]).toEqual([['smoke'], 'Keuken 0/1, 1', null, null]);
    expect(drawnTiles(s.element).map((tile) => [tile.state, tile.alone, tile.wide])).toEqual([['danger', true, density === 'phone']]);
    await s.report('a', 'onoff', false);
    expect(s.seen()).toEqual(['smoke']);
    await s.report('smoke', 'alarm_smoke', false);
    expect(s.seen()).toEqual(['smoke']);
    await s.later();
    expect(s.seen()).toBeNull();
    // where it belongs an alarm changes nothing of what is there
    await s.become('phone');
    await s.report('smoke', 'alarm_smoke', true);
    expect(s.seen()).toEqual(TILE_IDS);
    document.body.replaceChildren();
  }
});

test('a tile of a limit in alarm brings only itself as well', async () => {
  const s = await kitchenOn('laptop', (house) => ({ ...forPhones, tiles: house.tiles(...TILE_IDS).map((spec) => (spec.id === 'temp' ? { ...spec, limits: { measure_temperature: { alarm: { above: 25 } } } } as DeviceTileSpec : spec)) }));
  await s.report('temp', 'measure_temperature', 26);
  expect(s.seen()).toEqual(['temp']);
});

test('while arranging, and while its tiles are made wider, all of it is there with its heading faded, and says it is not for this device', async () => {
  const said = (element: MhSection) => [inside(element, '.head').hasAttribute('data-concealed'), inside(element, '.head .concealed').textContent, inside(element, '.head .concealed mh-icon').getAttribute('name')];
  const never = [{ value: { deviceId: 'temp', capabilityId: 'measure_temperature' }, above: 90 }];
  for (const props of [{ editing: true }, { sizing: true, density: 'phone' }]) {
    // hidden by its conditions too: that it is not for this device goes before that
    for (const partial of [forPhones, { ...forPhones, show: never }]) {
      const s = await kitchenOn('laptop', partial, props);
      expect([s.seen(), ...said(s.element)]).toEqual([TILE_IDS, true, 'Niet op dit apparaat', 'visibility_off']);
      // all of it stays with an alarm in it, and it is still not for this device
      await s.report('smoke', 'alarm_smoke', true);
      expect([s.seen(), ...said(s.element)]).toEqual([TILE_IDS, true, 'Niet op dit apparaat', 'visibility_off']);
      document.body.replaceChildren();
    }
  }
  // so does one of which every tile is for other screens
  const none = await kitchenOn('laptop', (s) => ({ tiles: s.tiles('a', 'b').map((spec) => ({ ...spec, screens: ['phone'] })) }), { editing: true });
  expect([none.seen(), said(none.element)[1]]).toEqual([['a', 'b'], 'Niet op dit apparaat']);
  // one that is hidden by its conditions alone says that, as it did
  const own = await kitchenOn('phone', { ...forPhones, show: never }, { editing: true });
  expect(said(own.element)[1]).toContain('Nu verborgen');
});

test('a tile that has to go with its section waits while the focus is in it', async () => {
  const s = await kitchenOn('laptop', forPhones);
  const button = document.createElement('button');
  document.body.append(button);
  await s.report('smoke', 'alarm_smoke', true);
  const [smoke] = drawnTiles(s.element);
  smoke!.focus();
  await s.report('smoke', 'alarm_smoke', false);
  await s.later();
  expect([s.smart.sectionHidden('own:a'), s.seen(), drawnTiles(s.element)]).toEqual([true, ['smoke'], [smoke]]);
  button.focus();
  await calm(s.element);
  expect(s.seen()).toBeNull();
  // so does one that has to make way for an alarm
  await s.become('phone');
  drawnTiles(s.element)[1]!.focus();
  await s.report('smoke', 'alarm_smoke', true);
  await s.become('laptop');
  expect(s.seen()).toEqual(['b', 'smoke']);
  button.focus();
  await calm(s.element);
  expect(s.seen()).toEqual(['smoke']);
});

test('a section that was asked for by itself is there on every screen, with every tile that belongs here', async () => {
  const s = await kitchenOn('laptop', (house) => ({ ...forPhones, ...oneForPhones('b')(house) }), { always: true, fixed: true });
  expect(s.seen()).toEqual(['a', 'c', 'smoke', 'temp']);
  await s.report('smoke', 'alarm_smoke', true);
  expect(s.seen()).toEqual(['a', 'c', 'smoke', 'temp']);
});

test('a collapsed section does not count a tile that does not belong here, unless it is in alarm', async () => {
  const lamp = await kitchenOn('laptop', (s) => ({ folded: true, ...oneForPhones('b')(s) }), { folded: true });
  expect(rowSays(lamp.element)).toEqual(['Keuken1 aan', 'Keuken, 1 aan, openen']);
  await lamp.become('phone');
  expect(rowSays(lamp.element)[0]).toBe('Keuken2 aan');
  const s = await kitchenOn('laptop', (house) => ({ folded: true, title: { text: '{count} lampen, {alarm} alarm' }, tiles: oneForPhones('warm')({ ...house, tiles: () => [...house.tiles('a', 'b'), { ...house.tiles('temp')[0]!, id: 'warm', limits: { measure_temperature: { alarm: { above: 25 } } } } as DeviceTileSpec] }).tiles! }), { folded: true });
  expect(rowSays(s.element)[0]).toBe('2 lampen, 0 alarm2 aan');
  await s.report('temp', 'measure_temperature', 26);
  expect([rowSays(s.element)[0], drawnTiles(s.element).map((tile) => tile.spec.id)]).toEqual(['2 lampen, 1 alarm2 aan', ['warm']]);
});

test('a collapsed section that does not belong here is its row with what is in alarm, and that row counts nothing else', async () => {
  const s = await kitchenOn('laptop', { ...forPhones, folded: true }, { folded: true });
  expect(s.seen()).toBeNull();
  await s.report('smoke', 'alarm_smoke', true);
  expect([rowSays(s.element), s.seen()]).toEqual([['Keuken', 'Keuken, openen'], ['smoke']]);
  await s.report('smoke', 'alarm_smoke', false);
  await s.later();
  expect(s.seen()).toBeNull();
});

test('without a choice of screens a section and its tiles are built as they always were, whatever screen this is', async () => {
  for (const props of [{}, { density: 'phone' }, { editing: true }, { density: 'phone', sizing: true }]) {
    const before = await kitchen({}, props);
    await calm(before.element);
    const s = await kitchenOn('laptop', {}, props);
    expect(builtAs(s.element)).toBe(builtAs(before.element));
    const tiles = (element: MhSection) => drawnTiles(element).map((tile) => builtAs(tile));
    expect(tiles(s.element)).toEqual(tiles(before.element));
    document.body.replaceChildren();
  }
});

// ----- what own CSS draws -----

/** What own CSS of version 2 frees; by itself the inside of a section. */
const freeing = (places: Partial<FreePlaces> = { section: true }) => ({ ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, ...places } });
/** The same section twice: as own CSS draws it, and as it always was. */
async function bothKitchens(partial: Partial<Section> = {}, props: Record<string, unknown> = {}) {
  const [free, plain] = [await kitchen(partial, props), await kitchen(partial, props)];
  free.element.ctx = { ...free.ctx, box: freeing() };
  await settle(free.element);
  return { ...free, plain: plain.element };
}
const partsOf = (element: Element): string[] => (element.getAttribute('part') ?? '').split(' ').filter(Boolean);
/** The parts in a layer that own CSS draws, with their words. */
const drawnIn = (layer: Element): (readonly [string, string])[] => [...layer.querySelectorAll('[part]')].map((part) => [partsOf(part)[0]!, part.textContent!.trim()] as const);

test('a free section: under everything its backdrop, and over its heading a strip with its icon, its name and its count', async () => {
  const { element, plain } = await bothKitchens({ title: { text: '{on} van {count} aan' } }, { note: 'Deze sleutel mag geen flows starten.' });
  const [first, ...rest] = inside(element, 'section').children;
  expect([first!.className, first!.childElementCount, first!.getAttribute('aria-hidden')]).toEqual(['outer', 0, 'true']);
  expect(partsOf(first!)).toEqual(['section-backdrop', 'free']);
  expect(rest.map((child) => child.classList[0])).toEqual(['head', 'note', 'tiles']);
  const strip = rest[0]!.lastElementChild!;
  expect([strip.className, strip.getAttribute('aria-hidden'), partsOf(strip)]).toEqual(['outer', 'true', ['section-head', 'free']]);
  expect(drawnIn(strip)).toEqual([['section-icon', ''], ['section-title', '2 van 3 aan'], ['section-count', '2 aan']]);
  for (const part of strip.querySelectorAll('[part]')) expect(partsOf(part).slice(1)).toEqual(['free']);
  expect(strip.querySelector('[part~="section-icon"] mh-icon')!.getAttribute('name')).toBe(inside(plain, '.head > mh-icon').getAttribute('name'));
  // nothing that is touched is in it
  expect(strip.querySelector('button, mh-section-menu')).toBeNull();
});

test('what own CSS draws is all that is new: the heading, its button and the tiles are those of the plain section', async () => {
  for (const [name, partial, props] of STANDS) {
    const { element, plain } = await bothKitchens(partial, props);
    const drawn = [...element.shadowRoot!.querySelectorAll('.outer')];
    expect(drawn.length > 0, name).toBe(!name.startsWith('collapsed') && name !== 'without its frame and its heading' && name !== 'editing, without its frame and its heading');
    for (const layer of drawn) layer.remove();
    for (const marked of element.shadowRoot!.querySelectorAll('.free')) marked.classList.remove('free');
    expect(builtAs(element).replaceAll(' class=""', ''), name).toBe(builtAs(plain));
  }
});

test('a screen reader hears of a free section what it hears of a plain one', async () => {
  const { element } = await bothKitchens();
  const heading = inside(element, 'h2');
  expect([heading.textContent, heading.closest('[aria-hidden], [inert]'), inside(element, 'section').getAttribute('aria-labelledby')]).toEqual(['Keuken', null, heading.id]);
  expect(inside(element, '.head > .count').closest('[aria-hidden], [inert]')).toBeNull();
  // unseen, and not gone: what is not visible has no heading for anybody
  expect(cssOf(element)).toMatch(/\.head\.free > :is\(mh-icon, h2, \.count\)\s*\{\s*opacity: 0;/);
});

test('its parts say whose colours it has; without its frame it has no backdrop, without its heading only that', async () => {
  const layers = (element: Element): string[][] => [...element.shadowRoot!.querySelectorAll('.outer')].map(partsOf);
  const { element } = await bothKitchens({}, { seed: '#3a5ba9' });
  expect(layers(element)).toEqual([['section-backdrop', 'own-colour', 'free'], ['section-head', 'own-colour', 'free']]);
  expect(partsOf(inside(element, '.outer [part~="section-title"]'))).toEqual(['section-title', 'own-colour', 'free']);
  expect(partsOf(inside(element, 'section'))).toEqual(['section', 'own-colour']);
  expect(layers((await bothKitchens({ frame: false })).element)).toEqual([['section-head', 'frameless', 'free']]);
  expect(layers((await bothKitchens({ heading: false })).element)).toEqual([['section-backdrop', 'free']]);
});

test('a title that says whether something is locked is drawn the plain way, on the backdrop', async () => {
  const fake = fakeContext([guards.lock]);
  fake.ctx.box = freeing();
  const section: Section = { ...own({ name: 'Hal' }), tiles: [], title: { text: '{if lock.locked}Op slot{else}Open{end}', slots: { lock: { deviceId: guards.lock.id } } } };
  const element = await mount<MhSection>('mh-section', { section, ctx: fake.ctx, density: 'comfortable', note: '' });
  const layers = () => [...element.shadowRoot!.querySelectorAll('.outer')].map((layer) => partsOf(layer)[0]);
  expect([layers(), inside(element, '.head').className, titleOf(element)]).toEqual([['section-backdrop'], 'head', 'Op slot']);
  element.section = { ...section, title: { text: '{lock.name}', slots: { lock: { deviceId: guards.lock.id } } } };
  await settle(element);
  expect(layers()).toEqual(['section-backdrop', 'section-head']);
});

test('a title that says whether something is in alarm is drawn the plain way too', async () => {
  for (const [text, said] of [['{if alarm}ALARM{else}Alles rustig{end}', 'Alles rustig'], ['{alarm} alarm', '0 alarm']] as const) {
    const { element } = await bothKitchens({ title: { text } });
    expect([[...element.shadowRoot!.querySelectorAll('.outer')].map((layer) => partsOf(layer)[0]), inside(element, '.head').className, titleOf(element)]).toEqual([['section-backdrop'], 'head', said]);
  }
});

test('a title that says how many are open or unlocked is drawn the plain way, and one of lamps that are on is not', async () => {
  const windowOpen = device({ id: 'window', deviceClass: 'sensor', caps: [cap('alarm_contact', { type: 'boolean', value: true })] });
  const windowShut = device({ id: 'shut', deviceClass: 'sensor', caps: [cap('alarm_contact', { type: 'boolean', value: false })] });
  const light = device({ id: 'light', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: true })] });
  const tiles = (...devices: Device[]): TileSpec[] => devices.map((one) => tilesFor(one)[0]!);
  const yard = device({ id: 'yard', deviceClass: 'sensor', caps: [cap('measure_temperature', { units: '°C', value: 11.4 })] });
  const fake = fakeContext([windowOpen, windowShut, guards.lock, light, yard]);
  fake.ctx.box = freeing();
  const title = { text: '{if on}{on} open{else}Alles dicht{end}' };
  const element = await mount<MhSection>('mh-section', { section: { ...own({ name: 'Hal' }), tiles: tiles(windowOpen, windowShut), title }, ctx: fake.ctx, density: 'comfortable', note: '' });
  const drawn = () => [[...element.shadowRoot!.querySelectorAll('.outer')].map((layer) => partsOf(layer)[0]), titleOf(element)];
  expect(drawn()).toEqual([['section-backdrop'], '1 open']);
  element.section = { ...element.section, tiles: tiles(guards.lock) };
  await settle(element);
  expect(drawn()).toEqual([['section-backdrop'], 'Alles dicht']);
  // with a lamp in it only the lamps are counted, for as long as one of those is shown
  const lit = tiles(light, guards.lock);
  element.section = { ...element.section, tiles: lit };
  await settle(element);
  expect(drawn()).toEqual([['section-backdrop', 'section-head'], '1 open']);
  const never = [{ value: { deviceId: 'yard', capabilityId: 'measure_temperature' }, above: 90 }];
  const hiding: TileSpec[] = [{ ...lit[0]!, show: never }, lit[1]!];
  fake.smart.watch({ tiles: hiding.map((spec) => ({ spec, sectionId: 'own:a' })), sections: [] });
  element.section = { ...element.section, tiles: hiding };
  await settle(element);
  expect([fake.smart.tile(lit[0]!.id)?.hidden, drawn()]).toEqual([true, [['section-backdrop'], 'Alles dicht']]);
});

test('where something is said beside the name while arranging, the head is the plain one', async () => {
  const layers = (element: Element) => [...element.shadowRoot!.querySelectorAll('.outer')].map((layer) => partsOf(layer)[0]);
  for (const partial of [{ folded: true }, { heading: false }] as Partial<Section>[]) expect(layers((await bothKitchens(partial, { editing: true })).element)).toEqual(['section-backdrop']);
  const never = [{ value: { deviceId: 'temp', capabilityId: 'measure_temperature' }, above: 90 }];
  const s = await bothKitchens({ show: never }, { editing: true });
  s.smart.watch({ tiles: s.section.tiles.map((spec) => ({ spec, sectionId: 'own:a' })), sections: [{ id: 'own:a', show: never, tileIds: ['a'] }] });
  s.element.requestUpdate();
  await settle(s.element);
  expect(inside(s.element, '.head').hasAttribute('data-concealed')).toBe(true);
  expect(layers(s.element)).toEqual(['section-backdrop']);
});

test('own CSS that draws only tiles or the hero leaves a section as it is', async () => {
  const s = await kitchen();
  const before = builtAs(s.element);
  s.element.ctx = { ...s.ctx, box: freeing({ hero: true, page: true, rest: true, popup: true }) };
  await settle(s.element);
  expect(builtAs(s.element)).toBe(before);
});

test('its heading, its button and its tiles stay what they were when own CSS starts to draw it, so the focus stays', async () => {
  const s = await kitchen();
  const kept = () => [inside(s.element, 'h2'), inside(s.element, 'mh-section-menu'), ...drawnTiles(s.element)];
  const before = kept();
  trigger(s.element).focus();
  s.element.ctx = { ...s.ctx, box: freeing() };
  await calm(s.element);
  expect(kept()).toEqual(before);
  expect(focused()).toBe(trigger(s.element));
});

test('the tiles lie over what own CSS draws, and the button and the grip over the tiles; the open menu goes over the next section', async () => {
  const s = await bothKitchens();
  const css = cssOf(s.element);
  expect(css).toMatch(/section\.free\s*\{[^}]*position: relative;[^}]*isolation: isolate;/);
  expect(css).toMatch(/section\.free > :is\(\.note, \.tiles\)\s*\{[^}]*position: relative;[^}]*z-index: var\(--layer-box-hit\)/);
  expect(css).toMatch(/\.head\.free > :is\(\.grip, mh-section-menu\)\s*\{[^}]*z-index: var\(--layer-box-controls\)/);
  expect(css).toMatch(/:host\(\[menu-open\]\)\s*\{[^}]*z-index: var\(--layer-menu\)/);
  // a heading that is drawn the plain way lies over the backdrop as well, with its menu over the tiles
  expect(css).toMatch(/section\.free > \.head:not\(\.free\)\s*\{[^}]*position: relative;[^}]*z-index: var\(--layer-box-controls\)/);
  // the box itself cuts nothing off, or the menu would be
  expect(/section\.free\s*\{([^}]*)\}/.exec(css)![1]).not.toMatch(/overflow|contain/);
});

test('the count takes the width it has in the plain head: beside a name that is too long it gives way there', async () => {
  const observers: { tell: ResizeObserverCallback; targets: Set<Element> }[] = [];
  vi.stubGlobal('ResizeObserver', class {
    private readonly own: (typeof observers)[number];
    constructor(tell: ResizeObserverCallback) { observers.push(this.own = { tell, targets: new Set() }); }
    observe(target: Element) { this.own.targets.add(target); }
    disconnect() { this.own.targets.clear(); }
  });
  try {
    const s = await bothKitchens();
    const [head, count] = [inside(s.element, '.head'), inside(s.element, '.head > .count')];
    const watching = () => observers.filter(({ targets }) => targets.has(count));
    for (const { tell } of watching()) tell([{ target: count, borderBoxSize: [{ inlineSize: 41.5, blockSize: 36 }] } as unknown as ResizeObserverEntry], {} as ResizeObserver);
    expect(head.style.getPropertyValue('--_count')).toBe('41.5px');
    expect(cssOf(s.element)).toMatch(/\.head:has\(> \.count\) > \.outer\s*\{\s*grid-template-columns: auto minmax\(0, 1fr\) var\(--_count, auto\)/);
    // off the page nothing is watched, and on it again it is
    s.element.remove();
    expect(watching()).toEqual([]);
    document.body.append(s.element);
    await calm(s.element);
    expect(watching()).toHaveLength(1);
    s.element.ctx = { ...s.ctx, box: PLAIN_BOX };
    await calm(s.element);
    expect([watching(), head.getAttribute('style') ?? '']).toEqual([[], '']);
    expect(observers.some(({ targets }) => targets.has(inside(s.plain, '.count')))).toBe(false);
  } finally { vi.unstubAllGlobals(); }
});

test('among what own CSS draws a section without a ground of its own says so, for what the dashboard puts on it itself', async () => {
  const s = await kitchen();
  const box = inside(s.element, 'section');
  const bare = async (ground: string, version: number): Promise<boolean> => {
    box.style.setProperty('background-color', ground);
    s.element.ctx = { ...s.ctx, box: { ...freeing(), version } };
    await settle(s.element);
    return s.element.hasAttribute('bare');
  };
  expect([await bare('rgba(0, 0, 0, 0)', 2), await bare('rgb(250, 240, 230)', 2), await bare('rgba(250, 240, 230, 0.5)', 2)]).toEqual([true, false, true]);
  // of version 1 nothing is new, nor without own CSS
  expect([await bare('rgba(0, 0, 0, 0)', 1), await bare('rgba(0, 0, 0, 0)', 0)]).toEqual([false, false]);
  // a colour on its way to another is looked at once it is there
  expect(await bare('rgb(250, 240, 230)', 2)).toBe(false);
  box.style.setProperty('background-color', 'rgba(0, 0, 0, 0)');
  box.dispatchEvent(new Event('transitionend', { bubbles: true }));
  expect(s.element.hasAttribute('bare')).toBe(true);
  const css = cssOf(s.element);
  expect(css).toMatch(/:host\(\[bare\]\) :is\(\.grip > mh-icon, \.row > mh-icon\)\s*\{[^}]*background: var\(--box-state-bg\);[^}]*color: var\(--box-state-fg\)/);
  expect(css).toMatch(/:host\(\[bare\]\) \.add-slot\s*\{[^}]*background-color: var\(--box-state-bg\); color: var\(--box-state-fg\)/);
  expect(css).toMatch(/:host\(\[bare\]\) mh-section-menu\s*\{[^}]*--_ground: var\(--box-state-bg\); --_round: var\(--shape-full\); --section-menu-trigger-fg: var\(--box-state-fg\)/);
  // collapsed to a row as well
  s.element.folded = true;
  await settle(s.element);
  expect(s.element.hasAttribute('bare')).toBe(true);
});

test('sections that are drawn together all look at their ground before one of them is changed by it', async () => {
  const both = [await kitchen(), await kitchen()];
  for (const { element } of both) document.body.append(element);
  for (const { element } of both) inside(element, 'section').style.setProperty('background-color', 'rgba(0, 0, 0, 0)');
  const boxes = both.map(({ element }) => inside(element, 'section'));
  const looked: [at: number, changed: number][] = [];
  const real = window.getComputedStyle.bind(window);
  vi.stubGlobal('getComputedStyle', (of: Element, ...more: []) => {
    if (boxes.includes(of as HTMLElement)) looked.push([boxes.indexOf(of as HTMLElement), both.filter(({ element }) => element.hasAttribute('bare')).length]);
    return real(of, ...more);
  });
  onTestFinished(() => { vi.unstubAllGlobals(); });
  for (const { element, ctx } of both) element.ctx = { ...ctx, box: freeing() };
  for (const { element } of both) await settle(element);
  expect(both.map(({ element }) => element.hasAttribute('bare'))).toEqual([true, true]);
  expect(looked).toEqual([[0, 0], [1, 0]]);
});

test('a condition of own CSS that turns has a section look at its ground again, as long as it is on the page', async () => {
  const heard: (() => void)[] = [];
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: (_: string, again: () => void) => heard.push(again), removeEventListener: () => {} }));
  watchConditions(['@media (max-width: 700px) { a { color: red } }']);
  onTestFinished(() => watchConditions([]));
  const s = await kitchen();
  s.element.ctx = { ...s.ctx, box: freeing() };
  const box = inside(s.element, 'section');
  box.style.setProperty('background-color', 'rgb(250, 240, 230)');
  await settle(s.element);
  const turned = (ground: string): boolean => {
    box.style.setProperty('background-color', ground);
    for (const again of heard) again();
    return s.element.hasAttribute('bare');
  };
  expect([turned('rgba(0, 0, 0, 0)'), turned('rgb(250, 240, 230)')]).toEqual([true, false]);
  s.element.remove();
  expect(turned('rgba(0, 0, 0, 0)')).toBe(false);
});

test('the line around the box of a section is only there when it is asked for, also without its background', async () => {
  for (const partial of [{}, { frame: false }] as Partial<Section>[]) {
    const { element, ctx } = await kitchen(partial);
    const shown = async (box: typeof PLAIN_BOX) => { element.ctx = { ...ctx, box }; await settle(element); return element.hasAttribute('boxes'); };
    expect([element.hasAttribute('boxes'), await shown({ ...PLAIN_BOX, boxes: true }), await shown({ ...freeing(), boxes: true }), await shown(freeing())]).toEqual([false, true, true, false]);
    expect(cssOf(element)).toMatch(/:host\(\[boxes\]\) section \{ outline: var\(--box-outline-width\) dashed var\(--box-outline-color\) !important; \}/);
    element.remove();
  }
});

// ----- a photo behind its tiles -----

describe('a photo behind the tiles', () => {
  const mapOf = (picture: Picture): LightMap => { const { pixels, width, height } = drawn(picture); return lightMapOf(pixels, width, height); };
  const [LAKE, BEACH] = [mapOf(eveningLake), mapOf(whiteBeach)];
  const LIGHT = { avondmeer: lightText(LAKE), strand: lightText(BEACH) };
  const [RUSTIG, , GLAS] = BUILT_IN.map(styleOf);
  const SEED = '#3b6939';
  const PHOTO = backdrop('avondmeer');
  /** The widths that are looked at now, with what hears of them. */
  let watching: { tell: ResizeObserverCallback; targets: Set<Element> }[];

  beforeEach(() => {
    watching = [];
    vi.stubGlobal('ResizeObserver', class {
      private readonly own: (typeof watching)[number];
      constructor(tell: ResizeObserverCallback) { watching.push(this.own = { tell, targets: new Set() }); }
      observe(target: Element) { this.own.targets.add(target); }
      disconnect() { this.own.targets.clear(); }
    });
    vi.stubGlobal('devicePixelRatio', 1);
    // a photo is on its way until the test says what came of it
    vi.spyOn(HTMLImageElement.prototype, 'decode').mockReturnValue(new Promise(() => {}));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  const layer = (element: MhSection): MhBackdrop | null => element.shadowRoot!.querySelector('mh-backdrop');
  const seen = (element: MhSection): number => watching.filter(({ targets }) => targets.has(element)).length;
  /** What came in meanwhile is heard, and drawn. */
  const settled = async (element: MhSection): Promise<void> => { await new Promise((next) => setTimeout(next)); await calm(element); await layer(element)?.updateComplete; };
  /** The browser says how wide it stands. */
  async function stands(element: MhSection, wide: number): Promise<void> {
    for (const { tell, targets } of watching) if (targets.has(element)) tell([{ target: element, borderBoxSize: [{ inlineSize: wide, blockSize: 300 }] } as unknown as ResizeObserverEntry], {} as ResizeObserver);
    await settled(element);
  }
  async function pictured(partial: Partial<Section> = {}, props: Record<string, unknown> = {}, more: Partial<UiContext> = {}, list: Partial<SeenFile>[] = [{ name: 'avondmeer' }, { name: 'strand' }]) {
    const files = fakeFiles(list, {}, LIGHT);
    const s = await kitchen({ backdrop: PHOTO, ...partial }, { look: RUSTIG, mode: 'dark', baseSeed: SEED, ...props });
    s.element.ctx = { ...s.ctx, files: filesContext(files), ...more };
    await settled(s.element);
    await stands(s.element, 900);
    const address = (name: string, size: 'whole' | 'small' = 'whole') => createFileLookup(files)(`asset:${name}`, 'photo')!.address(size);
    return { ...s, files, address };
  }
  const veilOn = (map: LightMap, { look, baseSeed, mode, seed }: MhSection): number => shownVeil(undefined, veilUnder(map, coloursOn(overPhoto(look), baseSeed, mode, seed), 'section'));

  test('is one layer, the first thing in the section, that nobody hears; its heading, its button and its tiles are those of a section without one', async () => {
    for (const [name, partial, props] of STANDS.filter(([, own, given]) => own.frame !== false && !given?.['folded'])) {
      const { element, address } = await pictured(partial, props);
      const photo = layer(element)!;
      expect([name, inside(element, 'section').firstElementChild === photo, element.shadowRoot!.querySelectorAll('mh-backdrop').length, photo.getAttribute('aria-hidden')]).toEqual([name, true, 1, 'true']);
      expect([photo.section, photo.free, photo.photo, photo.hasAttribute('part'), photo.hasAttribute('exportparts')]).toEqual(['own:a', false, { src: address('avondmeer'), focus: [50, 50], from: 'layout' }, false, false]);
      photo.remove();
      inside(element, 'section').classList.remove('pictured');
      expect(builtAs(element).replaceAll(' class=""', ''), name).toBe(builtAs((await kitchen(partial, props)).element));
    }
  });

  test('lies under all of the section and within its line; it cuts itself off, and the section cuts nothing off, or its menu would be', async () => {
    const css = cssOf((await pictured()).element).replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = (selector: string): string => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((found) => found[1]!.trim() === selector).map((found) => found[2]!.trim()).join('\n');
    expect(rule('section.pictured')).toBe('position: relative; isolation: isolate;');
    expect(rule('section > mh-backdrop')).toBe('position: absolute; inset: var(--section-outline-width); border-radius: inherit;');
  });

  test('is not there without a frame, on the row of a collapsed section, or when the house does not have it or may not show it: then the section is built as it always was', async () => {
    for (const [partial, props] of [[{ frame: false }, {}], [{ folded: true }, { folded: true }]] as const) {
      const { element, files } = await pictured(partial, props);
      expect(builtAs(element)).toBe(builtAs((await kitchen(partial, props)).element));
      // nor is anything asked for, or looked at
      expect([files.light.mock.calls.length, seen(element)]).toEqual([0, 0]);
    }
    const plain = builtAs((await kitchen()).element);
    for (const list of [[], [{ name: 'avondmeer', lost: 'missing' as const }], [{ name: 'avondmeer', kind: 'icon' as const }]]) expect(builtAs((await pictured({}, {}, {}, list)).element)).toBe(plain);
    expect(builtAs((await pictured({}, {}, { files: filesContext(fakeFiles([{ name: 'avondmeer' }]), () => true) })).element)).toBe(plain);
    expect(builtAs((await pictured({}, {}, { files: undefined })).element)).toBe(plain);
  });

  test('is there again as soon as the section stands whole or gets its frame back', async () => {
    const { element, section: { frame: _none, ...framed } } = await pictured({ folded: true, frame: false }, { folded: true });
    expect(layer(element)).toBeNull();
    Object.assign(element, { folded: false, editing: true });
    await settled(element);
    expect(layer(element)).toBeNull();
    element.section = framed;
    await settled(element);
    await stands(element, 900);
    expect(layer(element)!.photo!.src).not.toBeNull();
  });

  test('goes before what own CSS draws under the section: that is not there then, and its heading is drawn as before', async () => {
    const { element, section, address } = await pictured({}, {}, { box: freeing() });
    const layers = (): (string | undefined)[] => [...element.shadowRoot!.querySelectorAll('.outer')].map((own) => partsOf(own)[0]);
    expect([layers(), inside(element, 'section').className, layer(element)!.photo!.src]).toEqual([['section-head'], 'free pictured', address('avondmeer')]);
    const { backdrop: _photo, ...plain } = section;
    element.section = plain;
    await settled(element);
    expect([layers(), inside(element, 'section').className, layer(element)]).toEqual([['section-backdrop', 'section-head'], 'free', null]);
  });

  test('is as large as the section asks: small where that is sharp enough, on a tablet on the wall, and where the device has little memory', async () => {
    const at = async (wide: number, ratio: number, more: Partial<UiContext> = {}, memory?: number): Promise<string | null> => {
      vi.stubGlobal('devicePixelRatio', ratio);
      vi.stubGlobal('navigator', memory === undefined ? {} : { deviceMemory: memory });
      const { element, address } = await pictured({}, {}, more);
      await stands(element, wide);
      const { src } = layer(element)!.photo!;
      return src === address('avondmeer') ? 'whole' : src === address('avondmeer', 'small') ? 'small' : src;
    };
    expect([await at(400, 1), await at(400, 2), await at(480, 1), await at(481, 1), await at(240, 2)]).toEqual(['small', 'whole', 'small', 'whole', 'small']);
    expect([await at(900, 2, { screen: { wall: true, phone: false } }), await at(900, 2, { screen: { wall: false, phone: false } })]).toEqual(['small', 'whole']);
    // most browsers say it only on a page that is secure, and then no more than 8
    expect([await at(900, 1, {}, 2), await at(900, 1, {}, 4), await at(900, 1, {}, 8)]).toEqual(['small', 'whole', 'whole']);
  });

  test('waits until it is known how wide the section stands, and keeps its size while that is hidden', async () => {
    const files = fakeFiles([{ name: 'avondmeer' }], {}, LIGHT);
    const s = await kitchen({ backdrop: PHOTO }, { look: RUSTIG, mode: 'dark', baseSeed: SEED });
    s.element.ctx = { ...s.ctx, files: filesContext(files) };
    await settled(s.element);
    expect([layer(s.element)!.photo!.src, files.address.mock.calls.length, seen(s.element)]).toEqual([null, 0, 1]);
    await stands(s.element, 0);
    expect(layer(s.element)!.photo!.src).toBeNull();
    await stands(s.element, 900);
    const whole = layer(s.element)!.photo!.src;
    expect(whole).not.toBeNull();
    let renders = 0;
    const { render } = s.element as unknown as { render(): unknown };
    Object.assign(s.element, { render() { renders += 1; return render.call(s.element); } });
    for (const wide of [0, 901, 700]) await stands(s.element, wide);
    expect([layer(s.element)!.photo!.src, renders]).toEqual([whole, 0]);
    // without a photo there is nothing to look at, nor off the page
    s.element.remove();
    expect(seen(s.element)).toBe(0);
    document.body.append(s.element);
    await settled(s.element);
    expect([seen(s.element), layer(s.element)!.photo!.src]).toEqual([1, whole]);
    s.element.section = own({ tiles: [] });
    await settled(s.element);
    expect(seen(s.element)).toBe(0);
  });

  test('in Glass it is drawn as glass over its photo, also on a page without one, and as before once the photo is gone', async () => {
    const valuesOf = (element: MhSection) => Object.fromEntries(Array.from(element.style).filter((name) => !name.startsWith('--c-')).map((name) => [name, element.style.getPropertyValue(name)]));
    for (const seed of [null, '#a6422a']) {
      const { element } = await pictured({}, { look: GLAS, seed });
      const own = overPhotoTokens(overPhoto(GLAS!), 'dark');
      expect([seed, element.hasAttribute('over-photo'), layer(element)!.veil, layer(element)!.veil < 50]).toEqual([seed, true, veilOn(LAKE, element), true]);
      if (seed === null) expect(valuesOf(element)).toEqual(own);
      else expect(valuesOf(element)).toMatchObject(own);
      element.section = { ...element.section, backdrop: undefined };
      await settled(element);
      expect([seed, element.hasAttribute('over-photo')]).toEqual([seed, false]);
      expect(valuesOf(element)['--tile-bg']).toBe(seed === null ? undefined : coloursOn(GLAS!, SEED, 'dark', seed)['--tile-bg']);
    }
    const { element } = await pictured({}, { look: RUSTIG });
    expect([element.hasAttribute('over-photo'), valuesOf(element)]).toEqual([false, {}]);
  });

  test('on a page that is drawn over a photo already, a section says nothing of that again: what own CSS says on the page would be lost; with a colour of its own it says all, as always', async () => {
    const own = (element: MhSection) => Array.from(element.style).filter((name) => !name.startsWith('--c-'));
    const { element } = await pictured({}, { look: overPhoto(GLAS!) });
    expect([element.hasAttribute('over-photo'), own(element)]).toEqual([true, []]);
    element.seed = '#a6422a';
    await settled(element);
    expect(own(element)).toContain('--tile-bg');
    element.seed = null;
    await settled(element);
    expect(own(element)).toEqual([]);
    // the page has no photo any more, and the section still has
    element.look = GLAS!;
    await settled(element);
    expect(own(element)).toContain('--tile-bg');
    element.look = overPhoto(GLAS!);
    await settled(element);
    expect([element.hasAttribute('over-photo'), own(element)]).toEqual([true, []]);
  });

  test('its veil is as strong as was measured for what lies on a section, in the colours of this one, and the photo waits for that', async () => {
    let give = (_text: string | null): void => {};
    const files = fakeFiles([{ name: 'avondmeer' }], {}, LIGHT);
    files.light.mockImplementationOnce(() => new Promise((resolve) => { give = resolve; }));
    const { element } = await pictured({}, {}, { files: filesContext(files) });
    expect(layer(element)!.photo!.src).toBeNull();
    give(LIGHT.avondmeer);
    await settled(element);
    expect([layer(element)!.photo!.src === null, layer(element)!.veil]).toEqual([false, veilOn(LAKE, element)]);
    const veils = [layer(element)!.veil];
    for (const next of [{ mode: 'light' }, { look: GLAS }, { seed: '#a6422a' }, { baseSeed: '#1d4ed8', seed: null }] as const) {
      Object.assign(element, next);
      await settled(element);
      expect(layer(element)!.veil).toBe(veilOn(LAKE, element));
      veils.push(layer(element)!.veil);
    }
    expect(new Set(veils).size).toBeGreaterThan(2);
    // the photo was read once for all of them
    expect(files.light).toHaveBeenCalledTimes(1);
  });

  test('a colour of its own counts for the veil of a section', async () => {
    const seeds = ['#a6422a', '#1d4ed8', '#e8c840'];
    const at = async (seed: string | null, map: 'avondmeer' | 'strand', mode: 'light' | 'dark'): Promise<number> => layer((await pictured({ backdrop: backdrop(map) }, { seed, mode, look: GLAS })).element)!.veil;
    const all: (readonly [map: string, mode: 'light' | 'dark', seed: string | null, veil: number])[] = [];
    for (const map of ['avondmeer', 'strand'] as const) for (const mode of ['light', 'dark'] as const) for (const seed of [null, ...seeds]) all.push([map, mode, seed, await at(seed, map, mode)] as const);
    for (const [map, mode, seed, veil] of all) expect([map, mode, seed, veil]).toEqual([map, mode, seed, shownVeil(undefined, veilUnder(map === 'strand' ? BEACH : LAKE, coloursOn(overPhoto(GLAS!), SEED, mode, seed), 'section'))]);
    expect(['avondmeer', 'strand'].some((map) => ['light', 'dark'].some((mode) => new Set(all.filter((one) => one[0] === map && one[1] === mode).map((one) => one[3])).size > 1))).toBe(true);
  });

  test('a veil that somebody chose is drawn as it is and waits for nothing; without one nobody can measure it is the strongest', async () => {
    const files = fakeFiles([{ name: 'avondmeer' }], {}, LIGHT);
    files.light.mockImplementation(() => new Promise(() => {}));
    const { element, section } = await pictured({ backdrop: backdrop('avondmeer', { veil: 12, focus: [20, 80] }) }, {}, { files: filesContext(files) });
    expect([layer(element)!.photo!.src === null, layer(element)!.photo!.focus, layer(element)!.veil]).toEqual([false, [20, 80], 12]);
    element.section = { ...section, backdrop: backdrop('avondmeer', { veil: 0 }) };
    await settled(element);
    expect(layer(element)!.veil).toBe(0);
    expect(layer((await pictured({}, {}, {}, [{ name: 'avondmeer', light: false }])).element)!.veil).toBe(90);
  });

  test('one that is not for a phone is not on that page, and on every other it is', async () => {
    const there = async (phone: boolean, screen?: UiContext['screen']): Promise<boolean> => layer((await pictured({ backdrop: backdrop('avondmeer', { phone }) }, {}, screen ? { screen } : {})).element) !== null;
    expect([await there(false, { wall: false, phone: true }), await there(false, { wall: false, phone: false }), await there(false), await there(true, { wall: false, phone: true })]).toEqual([false, true, true, true]);
  });

  test('says which photo the texts of the section lie on: from when it is wanted, with its veil and how light it is, until the photo or the section is gone', async () => {
    const { element, section, files } = await pictured({ backdrop: backdrop('avondmeer', { veil: 40 }) });
    const names = [photoGround()];
    expect([names[0] === '', layer(element)!.known]).toEqual([false, { id: files.view().files[0]!.id, light: LAKE }]);
    for (const next of [backdrop('avondmeer', { veil: 50 }), backdrop('strand', { veil: 50 })]) {
      element.section = { ...section, backdrop: next };
      await settled(element);
      names.push(photoGround());
    }
    expect([new Set(names).size, names.includes('')]).toEqual([3, false]);
    element.remove();
    expect(photoGround()).toBe('');
    document.body.append(element);
    await settled(element);
    expect(photoGround()).toBe(names[2]);
    element.section = own();
    await settled(element);
    expect(photoGround()).toBe('');
  });

  test('one that did not come is asked for again once the hub is there anew or has other files, and for nothing else', async () => {
    const s = await pictured();
    const again = vi.spyOn(layer(s.element)!, 'askAgain');
    s.element.note = 'Deze sleutel mag geen flows starten.';
    await settled(s.element);
    s.element.ctx = { ...s.element.ctx, box: freeing() };
    await settled(s.element);
    await s.report('a', 'onoff', false);
    expect(again).not.toHaveBeenCalled();
    s.element.ctx = { ...s.element.ctx, files: { ...s.element.ctx.files! } };
    await settled(s.element);
    expect(again).toHaveBeenCalledTimes(1);
    s.store.load(s.store.getSnapshot()!);
    s.flush();
    await settled(s.element);
    expect(again).toHaveBeenCalledTimes(2);
  });
});

test('over a photo its name, its count and its button each get a small ground, and it has none of its own: its tiles are the panes', () => {
  const css = MhSection.styles.flat().map((sheet) => (sheet as { cssText: string }).cssText).join('\n').replace(/\s+/g, ' ');
  const rule = (selector: string): string => new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{ ([^}]*) \\}`).exec(css)?.[1] ?? '';
  expect(rule(':host([over-photo]:not([folded])) section:not(.pictured)')).toBe('background: transparent; box-shadow: none;');
  expect(rule(':host([over-photo]:not([folded])) :is(h2, .count, .note, .empty)')).toBe('background: var(--photo-text-bg); box-shadow: inset 0 0 0 var(--photo-edge-width) var(--photo-edge);');
  expect(rule(':host([over-photo]) mh-section-menu')).toContain('--_ground: var(--photo-text-bg);');
});

test('a place to add something keeps its ground under the pointer: over a photo its words never lie straight on that', () => {
  for (const own of [MhSection, MhDashboard]) {
    const css = own.styles.flat(Infinity as 1).map((sheet) => (sheet as { cssText: string }).cssText).join('\n').replace(/\/\*.*?\*\//gs, '').replace(/\s+/g, ' ');
    const grounds = css.split('}').map((rule) => rule.split('{')).filter(([names, body]) => names!.includes('.add-slot') && !names!.includes('[bare]') && body!.includes('background')).map(([names, body]) => [names!.trim(), /background: (.*?);/.exec(body!)?.[1]]);
    expect(grounds).toEqual([['.add-slot', 'var(--photo-text-bg)'], ['.add-slot:hover', 'color-mix(in srgb, currentColor var(--state-hover), var(--photo-text-bg))']]);
  }
});

test('over a photo the button that shows a plan as a list has the ground that the menu beside it has', () => {
  const css = MhSection.styles.flat(Infinity as 1).map((sheet) => (sheet as { cssText: string }).cssText).join('\n').replace(/\/\*.*?\*\//gs, '').replace(/\s+/g, ' ');
  expect(css).toContain(':host([over-photo]) .grip > mh-icon, :host([over-photo]:not([bare])) .as > mh-icon { border-radius: var(--shape-full); background: var(--photo-text-bg); box-shadow: 0 0 0 var(--space-4) var(--photo-text-bg); }');
});

test('over a photo its count stays on one line however long the name beside it is, but a sentence there while arranging can go to a second one', async () => {
  const css = MhSection.styles.flat().map((sheet) => (sheet as { cssText: string }).cssText).join('\n').replace(/\s+/g, ' ');
  const [, kept] = /:host\(\[over-photo\]\) (\.head > \.count[^{]*) \{ flex: none; white-space: nowrap; \}/.exec(css)!;
  const held = ({ element }: { element: MhSection }) => [...element.shadowRoot!.querySelectorAll('.head > .count')].map((label) => [label.textContent, label.matches(kept!)]);
  const never = [{ value: { deviceId: 'temp', capabilityId: 'measure_temperature' }, above: 90 }];
  expect(held(await kitchen())).toEqual([['2 aan', true]]);
  expect(held(await kitchenOn('laptop', { show: never }, { editing: true }))).toEqual([[expect.stringMatching(/^Nu verborgen · alleen als /), false]]);
  expect(held(await kitchenOn('laptop', forPhones, { editing: true }))).toEqual([['Niet op dit apparaat', false]]);
  expect(held(await kitchen({ heading: false }, { editing: true }))).toEqual([['Kop verborgen', false]]);
});

test('collapsed over a photo it is one strip with a ground, also without a frame: its name never lies straight on the photo', () => {
  const css = MhSection.styles.flat().map((sheet) => (sheet as { cssText: string }).cssText).join('\n').replace(/\s+/g, ' ');
  const strip = ':host([over-photo][folded]) section { background: var(--section-bg); box-shadow: inset 0 0 0 var(--section-outline-width) var(--section-outline); padding: var(--section-pad); }';
  // it comes after what one without a frame has elsewhere, and weighs as much
  expect(css.indexOf(strip)).toBeGreaterThan(css.indexOf(':host([folded][frameless]) section {'));
  // the strip is as high as one with a frame, and what a tap reaches stays within it
  expect(css).toContain(':host([frameless]:not([over-photo])) .fold { min-height: var(--target-min); }');
  expect(css).toContain(':host([frameless]:not([over-photo])) .row::after { inset-inline: calc(var(--space-8) * -1); }');
});

test('over a photo an open section stands as wide as one without a frame, for there is none to see; not while editing, nor where own CSS can draw one', async () => {
  const css = MhSection.styles.flat().map((sheet) => (sheet as { cssText: string }).cssText).join('\n').replace(/\s+/g, ' ');
  expect(css).toContain(':host([over-photo]:not([folded], [editing], [unfolded], [own-css])) section:not(.pictured) { padding: var(--section-frameless-pad); }');
  const { element, ctx } = await kitchen();
  expect(element.hasAttribute('own-css')).toBe(false);
  element.ctx = { ...ctx, box: { ...PLAIN_BOX, version: 2 } };
  await settle(element);
  expect(element.hasAttribute('own-css')).toBe(true);
});

test('while editing over a photo each section shows how far it reaches, as one without a frame does, for its ground is not there; one with a photo of its own does already', () => {
  const css = MhSection.styles.flat().map((sheet) => (sheet as { cssText: string }).cssText).join('\n').replace(/\s+/g, ' ');
  const edge = 'border: var(--edit-ring-width) dashed var(--drop-border);';
  expect(css).toContain(`:host([frameless][editing]) section, :host([unfolded]) section { ${edge}`);
  expect(css).toContain(`:host([over-photo][editing]) section:not(.pictured) { ${edge} }`);
});

// ----- with a floor plan -----

/** The kitchen with a lamp on each of two floors, and what remembers which plan is seen as a list. */
async function plannedKitchen(partial: Partial<Section> = {}, props: Record<string, unknown> = {}, more: { view?: PlanView; status?: Partial<ReturnType<UiContext['status']>>; plans?: boolean } = {}) {
  const lists = new Set<string>();
  const spots = { a: [aSpot({ x: 100, y: 100 })], b: [aSpot({ x: 500, y: 100, floor: 'f-up' })] };
  const made = await kitchen({ plan: { view: more.view ?? { floors: [DOWN, UP] }, spots, gone: [] }, ...partial }, props);
  const plans = { asList: (id: string) => lists.has(id), setList: (id: string, on: boolean) => { if (on) lists.add(id); else lists.delete(id); } };
  const { element } = made;
  const t = createTranslate('nl');
  element.ctx = { ...made.ctx, t, status: () => ({ ...made.ctx.status(), ...more.status }), ...(more.plans === false ? {} : { plans }) };
  await settle(element);
  const find = <E extends HTMLElement = HTMLElement>(selector: string): E | null => element.shadowRoot!.querySelector<E>(selector);
  return {
    ...made, lists, find,
    plan: () => find<MhPlanSection>('mh-plan-section'), tabs: () => find<HTMLElement & { floor: string }>('mh-plan-tabs'), as: () => find<HTMLButtonElement>('.as'),
    tiles: () => drawnTiles(element).map((tile) => tile.dataset['tileId']),
    set: async (next: Record<string, unknown>) => { Object.assign(element, next); await settle(element); },
  };
}

describe('a section with a floor plan', () => {
  test('has that in the place of its tiles, and under it as a tile only what is not on it', async () => {
    const { element, plan, tiles, find } = await plannedKitchen();
    expect([plan()!.section, plan()!.name, plan()!.editing, plan()!.phone]).toEqual([element.section, 'Keuken', false, false]);
    expect(tiles()).toEqual(['c', 'smoke', 'temp']);
    expect(plan()!.compareDocumentPosition(find('.tiles')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // what is counted is of all of it
    expect(find('.count')!.textContent).toBe('2 aan');
  });

  test('tells the plan when a photo lies behind it that is seen well, for the words under the drawing', async () => {
    const { plan, set } = await plannedKitchen();
    expect(plan()!.overPhoto).toBe(false);
    await set({ look: overPhoto(styleOf(BUILT_IN.find(({ id }) => id === 'glas')!)) });
    expect(plan()!.overPhoto).toBe(true);
  });

  test('has nothing under that with everything on it, and a widget is never on it', async () => {
    const spots = Object.fromEntries(['a', 'b', 'c', 'smoke', 'temp', 'w'].map((id, i) => [id, [aSpot({ x: 50 + 90 * i })]]));
    const { set, section, tiles, find } = await plannedKitchen({ plan: { view: { floors: [DOWN] }, spots, gone: [] } });
    expect([tiles(), find('.tiles'), find('.empty')]).toEqual([[], null, null]);
    const widget = { kind: 'widget', id: 'w', size: 'wide', widget: 'nl.example/clock', settings: {} } as unknown as TileSpec;
    await set({ section: { ...section, tiles: [...section.tiles, widget] } });
    expect(tiles()).toEqual(['w']);
  });

  test('shows its tiles as a list and back, each of them once, as this device remembers', async () => {
    const { element, as, plan, tabs, tiles, lists } = await plannedKitchen();
    const said = () => [as()!.getAttribute('aria-label'), as()!.querySelector('mh-icon')!.getAttribute('name')];
    expect(said()).toEqual(['Als lijst', 'view_agenda']);
    as()!.click();
    await settle(element);
    expect([[...lists], plan(), tabs(), tiles(), said()]).toEqual([['own:a'], null, null, ['a', 'b', 'c', 'smoke', 'temp'], ['Als plattegrond', 'map']]);
    as()!.click();
    await settle(element);
    expect([[...lists], plan() !== null, tiles()]).toEqual([[], true, ['c', 'smoke', 'temp']]);
  });

  test('has its tiles where no plan is drawn, without a way to one that is not there', async () => {
    const without = await plannedKitchen({}, {}, { plans: false });
    expect([without.plan() !== null, without.as()]).toEqual([true, null]);
    const sizing = await plannedKitchen({}, { sizing: true });
    expect([sizing.plan(), sizing.as(), sizing.tiles().length]).toEqual([null, null, 5]);
    const folded = await plannedKitchen({ folded: true }, { folded: true });
    expect([folded.plan(), folded.as(), folded.tabs()]).toEqual([null, null, null]);
    const safe = await plannedKitchen();
    await safe.set({ ctx: { ...safe.element.ctx, widgets: { ...safe.element.ctx.widgets, safe: () => true } } });
    expect([safe.plan(), safe.as(), safe.tiles().length]).toEqual([null, null, 5]);
    // nothing of it is there on a section without a plan
    const plain = await plannedKitchen({ plan: undefined as never });
    expect([plain.plan(), plain.as(), plain.tabs()]).toEqual([null, null, null]);
  });

  test('has its floors beside its name, and over the drawing without a head', async () => {
    const { find, tabs, plan, element } = await plannedKitchen();
    expect(find('h2')!.nextElementSibling).toBe(tabs());
    tabs()!.dispatchEvent(new CustomEvent('plan-floor', { detail: { id: 'f-up' }, bubbles: true, composed: true }));
    await settle(element);
    expect([tabs()!.floor, plan()!.floor]).toEqual(['f-up', 'f-up']);
    // stairs do the same, and what is around the section does not hear it
    const heard = record(document.body, 'plan-floor');
    plan()!.dispatchEvent(new CustomEvent('plan-floor', { detail: { id: 'f-in' }, bubbles: true, composed: true }));
    await settle(element);
    expect([tabs()!.floor, plan()!.floor, heard]).toEqual(['f-in', 'f-in', []]);
    const headless = await plannedKitchen({ heading: false });
    expect([headless.find('.head'), headless.find('.over')!.nextElementSibling, headless.tabs()!.parentElement, headless.as()!.parentElement]).toEqual([null, headless.plan(), headless.find('.over'), headless.find('.over')]);
    const single = await plannedKitchen({}, {}, { view: { floors: [DOWN] } });
    expect(single.tabs()).toBeNull();
    // under the name where there is little room
    expect(cssOf(element)).toMatch(/@container \(width < 600px\) \{[^@]*\.head\.floors > mh-plan-tabs \{ order: 1; flex-basis: 100%/);
  });

  test('is a plan to work on while it is arranged, with the way to add a tile under it', async () => {
    const { plan, find, tiles } = await plannedKitchen({}, { editing: true });
    expect([plan()!.editing, tiles(), find('.tiles')!.lastElementChild]).toEqual([true, ['c', 'smoke', 'temp'], find('.add-slot')]);
    const all = Object.fromEntries(['a', 'b', 'c', 'smoke', 'temp'].map((id, i) => [id, [aSpot({ x: 50 + 90 * i })]]));
    const full = await plannedKitchen({ plan: { view: { floors: [DOWN] }, spots: all, gone: [] } }, { editing: true });
    expect([full.tiles(), full.find('.add-slot') !== null, full.find('.empty')]).toEqual([[], true, null]);
  });

  test('has a menu with its plan before the colours, only for who may, not on a tablet that is locked and not in a window', async () => {
    const groupsOf = async (props: Record<string, unknown>, status = {}) => {
      const { element } = await plannedKitchen({}, props, { status });
      return element.shadowRoot!.querySelector('mh-section-menu') ? menuOf(element).groups.map((group) => (group as unknown as { id: string }).id) : null;
    };
    expect(await groupsOf({ canPlan: true })).toEqual(['plan', 'colour', 'seed']);
    expect(await groupsOf({ canPlan: true, editing: true })).toEqual(['layout', 'display', 'plan', 'colour', 'seed']);
    expect(await groupsOf({})).toEqual(['colour', 'seed']);
    expect(await groupsOf({ canPlan: true }, { kiosk: true })).toEqual(['colour', 'seed']);
    expect(await groupsOf({ canPlan: true }, { canArrange: false })).toBeNull();
    expect(await groupsOf({ canPlan: true, fixed: true })).toBeNull();
    const { element, plan } = await plannedKitchen({}, { canPlan: true });
    expect(plan()!.canPlan).toBe(true);
    const asked = record(document.body, 'open-plan');
    inside(element, 'mh-section-menu').dispatchEvent(new CustomEvent('select', { detail: { group: 'plan', id: 'edit' } }));
    expect(asked).toEqual([{ sectionId: 'own:a' }]);
  });

  test('has the choice to lie on its side on a phone only for a long plan', async () => {
    type Items = { id: string; items: { id: string; label: string; checked: boolean }[] };
    const turnOf = (element: MhSection) => (menuOf(element).groups as unknown as Items[]).find(({ id }) => id === 'plan-turn');
    const { element, section, set } = await plannedKitchen({}, { boardId: 'd-1' });
    expect(turnOf(element)).toEqual({ kind: 'items', id: 'plan-turn', title: 'Draaien op een staande telefoon', items: [{ id: 'auto', label: 'Automatisch', checked: true }, { id: 'never', label: 'Nooit', checked: false }] });
    const edits = record<{ edit: unknown }>(document.body, 'layout-edit');
    const choose = (id: string) => inside(element, 'mh-section-menu').dispatchEvent(new CustomEvent('select', { detail: { group: 'plan-turn', id } }));
    choose('never');
    const { view } = section.plan!;
    expect(edits).toEqual([{ edit: { type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:a', plan: { ...view, turn: 'never' } } }]);
    await set({ section: { ...section, plan: { ...section.plan!, view: { ...view, turn: 'never' } } } });
    expect(turnOf(element)!.items.map(({ checked }) => checked)).toEqual([false, true]);
    choose('auto');
    expect(edits.at(-1)).toEqual({ edit: { type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:a', plan: view } });
    const square = await plannedKitchen({}, { boardId: 'd-1' }, { view: { floors: [aFloor('f-in', { h: 800 })] } });
    expect(turnOf(square.element)).toBeUndefined();
  });

  test('takes a tile that is dragged at the place that counts all of them', async () => {
    const { element, set, find } = await plannedKitchen({}, { editing: true });
    const at: Record<string, [number, number]> = { c: [0, 500], smoke: [200, 500], temp: [400, 500] };
    for (const tile of drawnTiles(element)) {
      const [left, top] = at[tile.dataset['tileId']!]!;
      tile.getBoundingClientRect = () => new DOMRect(left, top, 190, 100);
    }
    const slots = element.tileSlots();
    // a and b stand on the plan: just before the first tile that is drawn
    expect(slots.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'smoke', 'temp']);
    const without = slots.filter(({ id }) => id !== 'temp');
    expect([dropIndex(without, { x: 20, y: 550 }, 'grid'), dropIndex(without, { x: 170, y: 550 }, 'grid'), dropIndex(without, { x: 380, y: 550 }, 'grid'), dropIndex(without, { x: 20, y: 700 }, 'grid')]).toEqual([2, 3, 4, 4]);
    await set({ dragged: 'temp', dropAt: { index: 3, wide: false, height: 100 } });
    expect([...find('.tiles')!.children].map((one) => (one as HTMLElement).dataset['tileId'] ?? one.classList[0])).toEqual(['c', 'placeholder', 'smoke', 'temp', 'add-slot']);
    await set({ dropAt: { index: 0, wide: false, height: 100 } });
    expect([...find('.tiles')!.children].map((one) => (one as HTMLElement).dataset['tileId'] ?? one.classList[0])).toEqual(['placeholder', 'c', 'smoke', 'temp', 'add-slot']);
  });

  test('lies over its neighbours while a menu on it is open', async () => {
    const { element, plan } = await plannedKitchen();
    plan()!.dispatchEvent(new CustomEvent('toggle', { detail: { open: true }, bubbles: true, composed: true }));
    await settle(element);
    expect(element.menuOpen).toBe(true);
  });

  test('that is not for this screen has only its alarm there, as a tile', async () => {
    const plan = { view: { floors: [DOWN] }, spots: { smoke: [aSpot()] }, gone: [] };
    const { element, report } = await kitchenOn('tablet', { ...forPhones, plan });
    await report('smoke', 'alarm_smoke', true);
    expect([element.shadowRoot!.querySelector('mh-plan-section'), drawnTiles(element).map((tile) => tile.dataset['tileId'])]).toEqual([null, ['smoke']]);
  });
});
