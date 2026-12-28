// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import type { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import type { Density } from '../../../src/theme/types';
import { inside } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';
import { cap, device } from '../../helpers/build';
import { builtInSettings } from '../../../src/widgets/settings';
import { createTranslate, t } from '../../../src/i18n';

afterEach(() => { document.body.replaceChildren(); });

const sensor = (id: string, name: string, level: number) => device({ id, name, deviceClass: 'sensor', caps: [cap('measure_battery', { value: level })] });
const house = () => [
  sensor('raam', 'Raamsensor', 12), sensor('rook', 'Rookmelder', 18), sensor('deur', 'Deursensor', 9),
  device({ id: 'beweging', name: 'Bewegingssensor', available: false, unavailableMessage: 'Apparaat reageert niet' }),
  sensor('gang', 'Gang', 80),
];
const spec = (size: 'single' | 'wide', settings: WidgetTileSpec['settings'] = {}): WidgetTileSpec => ({ kind: 'widget', id: 'c-1', size, widget: 'care', settings });

async function setup(s: WidgetTileSpec, devices = house(), density: Density = 'comfortable') {
  const fake = fakeContext(devices);
  const openCare = vi.fn();
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, openCare };
  const tile = createTile(s, fake.ctx, density) as MhWidgetTile;
  document.body.append(tile);
  await tile.updateComplete;
  return { tile, openCare, ...fake };
}

const texts = (tile: HTMLElement, selector: string) => [...tile.shadowRoot!.querySelectorAll(selector)].map((node) => node.textContent?.trim().replace(/\s+/g, ' '));

test('narrow: how many ask for attention and why in short, in Let op and never in alarm', async () => {
  const { tile } = await setup(spec('single'));
  expect(inside(tile, '.care .count').textContent).toBe('3');
  expect(inside(tile, '.care .reasons').textContent?.trim()).toBe('2 batterijen · 1 reageert niet');
  // its own name, so the rules of the name of a tile do not reach it
  expect(inside(tile, '.care .care-name').textContent).toBe('Onderhoud');
  expect(tile.shadowRoot!.querySelector('.care .name')).toBeNull();
  expect(tile.getAttribute('state')).toBe('warn');
  expect(tile.shadowRoot!.querySelector('.care .first')).toBeNull();
});

test('narrow and wide, a single one is said in the singular', async () => {
  const { tile } = await setup(spec('single'), [sensor('raam', 'Raamsensor', 12), device({ id: 'b', name: 'B', available: false })]);
  expect(inside(tile, '.care .reasons').textContent?.trim()).toBe('1 batterij · 1 reageert niet');
  const two = await setup(spec('single'), [sensor('raam', 'Raamsensor', 12), sensor('rook', 'Rookmelder', 10), device({ id: 'b', name: 'B', available: false }), device({ id: 'c', name: 'C', available: false })]);
  expect(inside(two.tile, '.care .reasons').textContent?.trim()).toBe('2 batterijen · 2 reageren niet');
});

test('nothing the matter: a tick and "Alles in orde", neutral', async () => {
  const { tile } = await setup(spec('single'), [sensor('gang', 'Gang', 80)]);
  expect(inside(tile, '.care .fine').textContent?.trim()).toBe('Alles in orde');
  expect(inside(tile, '.care .fine mh-icon').getAttribute('name')).toBe('check_circle');
  expect(tile.shadowRoot!.querySelector('.care .count')).toBeNull();
  expect(tile.getAttribute('state')).toBe('neutral');
  expect(inside(tile, 'button.face').getAttribute('aria-label')).toBe('Onderhoud: alles in orde');
});

test('wide: the number with "aandacht", and the first three with their reason; no short reason', async () => {
  const { tile } = await setup(spec('wide', { below: '20' }));
  expect(inside(tile, '.care .count').textContent).toBe('4');
  expect(inside(tile, '.care .need').textContent).toBe('aandacht');
  expect(texts(tile, '.care .first .row .device')).toEqual(['Bewegingssensor', 'Deursensor', 'Raamsensor']);
  expect(texts(tile, '.care .first .row .reason')).toEqual(['Reageert niet', 'Batterij 9%', 'Batterij 12%']);
  expect(tile.shadowRoot!.querySelector('.care .reasons')).toBeNull();
});

test('one button with the whole content in its label; a tap opens the window of this widget', async () => {
  const { tile, openCare } = await setup(spec('wide', { below: '20' }));
  const button = inside(tile, 'button.face');
  expect(button.getAttribute('aria-label')).toBe('Onderhoud: 4 apparaten vragen aandacht. Bewegingssensor: reageert niet; Deursensor: batterij 9%; Raamsensor: batterij 12%; Rookmelder: batterij 18%');
  expect(tile.shadowRoot!.querySelectorAll('button').length).toBe(1);
  button.click();
  expect(openCare).toHaveBeenCalledWith(tile.spec);
});

test('a battery alarm without a number says the battery is nearly flat', async () => {
  const { tile } = await setup(spec('wide'), [device({ id: 'rook', name: 'Rookmelder', caps: [cap('alarm_battery', { type: 'boolean', value: true })] })]);
  expect(texts(tile, '.care .first .row .reason')).toEqual(['Batterij bijna leeg']);
  expect(inside(tile, 'button.face').getAttribute('aria-label')).toBe('Onderhoud: 1 apparaat vraagt aandacht. Rookmelder: batterij bijna leeg');
});

test('its settings: the limit, whether not answering counts, and what is left out', async () => {
  const { tile } = await setup(spec('single', { below: '20', unresponsive: false, skip: 'deur' }));
  // Raamsensor 12, Rookmelder 18; the Deursensor is left out, the Bewegingssensor does not count
  expect(inside(tile, '.care .count').textContent).toBe('2');
  expect(inside(tile, '.care .reasons').textContent?.trim()).toBe('2 batterijen');
});

test('it follows the devices: a battery that is replaced leaves the list', async () => {
  const { tile, store, flush } = await setup(spec('single'), [sensor('raam', 'Raamsensor', 12)]);
  expect(tile.getAttribute('state')).toBe('warn');
  store.apply({ type: 'capability', deviceId: 'raam', capabilityId: 'measure_battery', value: 100, at: null });
  flush();
  await tile.updateComplete;
  expect(inside(tile, '.care .fine').textContent?.trim()).toBe('Alles in orde');
  expect(tile.getAttribute('state')).toBe('neutral');
});

test('while editing a tap opens the menu of the tile, not the window', async () => {
  const { tile, openCare } = await setup(spec('single'));
  const menu = vi.fn();
  tile.addEventListener('tile-menu', menu);
  tile.editing = true;
  await tile.updateComplete;
  inside(tile, 'button.face').click();
  expect(menu).toHaveBeenCalled();
  expect(openCare).not.toHaveBeenCalled();
});

test('compact: one line, the number with "aandacht" or the tick', async () => {
  const { tile } = await setup(spec('single'), house(), 'compact');
  expect(inside(tile, '.care').classList.contains('line')).toBe(true);
  expect(inside(tile, '.care .count').textContent).toBe('3');
  expect(inside(tile, '.care .need').textContent).toBe('aandacht');
});

test('the settings window offers the limit, not answering and the devices to leave out, in both languages', () => {
  expect(builtInSettings('care', t)).toEqual([
    { id: 'below', type: 'dropdown', title: 'Batterij bijna leeg onder', default: '15', values: [{ id: '10', title: '10%' }, { id: '15', title: '15%' }, { id: '20', title: '20%' }, { id: '30', title: '30%' }] },
    { id: 'unresponsive', type: 'checkbox', title: 'Apparaten die niet reageren', default: true },
    { id: 'skip', type: 'anyDevices', title: 'Niet meetellen' },
  ]);
  expect(builtInSettings('care', createTranslate('en')).map((def) => def.title)).toEqual(['Battery nearly flat below', 'Devices that don’t respond', 'Leave out']);
});

test('a device that joins while the page is open is followed too', async () => {
  const { tile, store, flush } = await setup(spec('single'), [sensor('gang', 'Gang', 80)]);
  store.apply({ type: 'device', device: sensor('nieuw', 'Nieuwe sensor', 90) });
  flush();
  await tile.updateComplete;
  expect(tile.getAttribute('state')).toBe('neutral');
  store.apply({ type: 'capability', deviceId: 'nieuw', capabilityId: 'measure_battery', value: 5, at: null });
  flush();
  await tile.updateComplete;
  expect(inside(tile, '.care .count').textContent).toBe('1');
  expect(tile.getAttribute('state')).toBe('warn');
});
