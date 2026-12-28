// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import '../../../src/ui/panels/care-panel';
import type { MhCarePanel } from '../../../src/ui/panels/care-panel';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import { inside } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';
import { cap, device } from '../../helpers/build';

afterEach(() => { document.body.replaceChildren(); });

const sensor = (id: string, name: string, level: number, zoneId: string | null = null) => device({ id, name, zoneId, deviceClass: 'sensor', caps: [cap('measure_battery', { value: level })] });
const house = () => [
  sensor('raam', 'Raamsensor', 12, 'slaapkamer'), sensor('rook', 'Rookmelder', 18, 'overloop'),
  device({ id: 'beweging', name: 'Bewegingssensor', zoneId: 'gang', available: false, unavailableMessage: 'Apparaat reageert niet' }),
  device({ id: 'stekker', name: 'Stekker', available: false }),
  sensor('gang', 'Gangsensor', 80),
];
const zones = {
  slaapkamer: { id: 'slaapkamer', name: 'Slaapkamer', parentId: null },
  overloop: { id: 'overloop', name: 'Overloop', parentId: null },
  gang: { id: 'gang', name: 'Gang', parentId: null },
};
const spec = (settings: WidgetTileSpec['settings'] = {}): WidgetTileSpec => ({ kind: 'widget', id: 'c-1', size: 'single', widget: 'care', settings });

async function setup(s: WidgetTileSpec | null, devices = house()) {
  const fake = fakeContext(devices);
  fake.store.load({ ...fake.store.getSnapshot()!, zones });
  fake.flush();
  const panel = document.createElement('mh-care-panel') as MhCarePanel;
  panel.ctx = fake.ctx;
  panel.spec = s;
  document.body.append(panel);
  await panel.updateComplete;
  return { panel, ...fake };
}

const texts = (panel: HTMLElement, selector: string) => [...panel.shadowRoot!.querySelectorAll(selector)].map((node) => node.textContent?.trim().replace(/\s+/g, ' '));
const sheet = (panel: HTMLElement) => inside(panel, 'mh-sheet') as HTMLElement & { open: boolean; heading: string; subheading: string };

test('closed while there is no widget to show', async () => {
  const { panel } = await setup(null);
  expect(sheet(panel).open).toBe(false);
});

test('the whole list in groups: not responding, then batteries under the limit of this widget', async () => {
  const { panel } = await setup(spec({ below: '20' }));
  expect(sheet(panel).open).toBe(true);
  expect(sheet(panel).heading).toBe('Onderhoud');
  expect(sheet(panel).subheading).toBe('4 apparaten vragen aandacht');
  expect(texts(panel, 'h3')).toEqual(['Reageert niet', 'Batterij onder 20%']);
  expect(texts(panel, 'section.unavailable .name')).toEqual(['Bewegingssensor', 'Stekker']);
  expect(texts(panel, 'section.battery .name')).toEqual(['Raamsensor', 'Rookmelder']);
  expect(texts(panel, 'section.battery .reason')).toEqual(['12%', '18%']);
  expect(texts(panel, 'section.unavailable .reason')).toEqual(['Reageert niet', 'Reageert niet']);
});

test('under each name its room, and Homey’s own reason for one that does not respond', async () => {
  const { panel } = await setup(spec({ below: '20' }));
  expect(texts(panel, 'section.unavailable .where')).toEqual(['Gang · Homey: “Apparaat reageert niet”', '']);
  expect(texts(panel, 'section.battery .where')).toEqual(['Slaapkamer', 'Overloop']);
});

test('a battery alarm without a number says the battery is nearly flat', async () => {
  const { panel } = await setup(spec(), [device({ id: 'rook', name: 'Rookmelder', caps: [cap('alarm_battery', { type: 'boolean', value: true })] })]);
  expect(texts(panel, 'section.battery .reason')).toEqual(['Bijna leeg']);
});

test('a tap on a device closes this window and opens the window of that device', async () => {
  const { panel, actions } = await setup(spec());
  const close = vi.fn();
  panel.addEventListener('close', close);
  const rows = panel.shadowRoot!.querySelectorAll<HTMLButtonElement>('button.device');
  expect(rows.length).toBe(3);
  rows[2]!.click();
  expect(close).toHaveBeenCalled();
  expect(actions.openDevice).toHaveBeenCalledWith('raam');
});

test('nothing the matter: "Alles in orde", and the words on where the settings are', async () => {
  const { panel } = await setup(spec(), [sensor('gang', 'Gangsensor', 80)]);
  expect(sheet(panel).subheading).toBe('Alles in orde');
  expect(panel.shadowRoot!.querySelectorAll('section').length).toBe(0);
  expect(inside(panel, '.help').textContent?.trim()).toBe('Een tik op een apparaat opent het. De grens en wat meetelt, stel je in bij Bewerken.');
});

test('it follows the devices while it is open', async () => {
  const { panel, store, flush } = await setup(spec());
  store.apply({ type: 'capability', deviceId: 'raam', capabilityId: 'measure_battery', value: 100, at: null });
  flush();
  await panel.updateComplete;
  expect(panel.shadowRoot!.querySelector('section.battery')).toBeNull();
  expect(sheet(panel).subheading).toBe('2 apparaten vragen aandacht');
});

test('closing the sheet closes the window', async () => {
  const { panel } = await setup(spec());
  const close = vi.fn();
  panel.addEventListener('close', close);
  sheet(panel).dispatchEvent(new CustomEvent('close'));
  expect(close).toHaveBeenCalledTimes(1);
});
