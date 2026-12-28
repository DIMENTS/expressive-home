// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Section, ShowRule, TileSpec } from '../../../src/dashboard/types';
import { HOLD_MS } from '../../../src/smart/clock';
import '../../../src/ui/tiles/index';
import '../../../src/ui/screens/section';
import type { MhSection } from '../../../src/ui/screens/section';
import { createTile } from '../../../src/ui/tiles/registry';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import { cap, device } from '../../helpers/build';
import { inside, mount, settle } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const ref = (deviceId: string, capabilityId: string) => ({ deviceId, capabilityId });
const air = device({ id: 'air', name: 'Lucht', caps: [cap('measure_co2', { title: 'CO₂', units: 'ppm', value: 1200 })] });
const lamp = (id: string, on: boolean) => device({ id, name: id, deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: on })] });
const show: ShowRule[] = [{ value: ref('air', 'measure_co2'), above: 1000 }];
const sensor: TileSpec = { kind: 'sensor', id: 't-1', deviceId: 'air', size: 'single', capabilityId: 'measure_co2', showCapabilityTitle: false, show };
const flow: TileSpec = { kind: 'flow', id: 't-2', flowId: 'f', flowKind: 'flow', size: 'single', show };
const clock: TileSpec = { kind: 'widget', id: 't-3', size: 'single', widget: 'clock', settings: {}, show };
const lampTile = (id: string, extra: Partial<TileSpec> = {}): TileSpec => ({ kind: 'light', id: `t-${id}`, deviceId: id, size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'onoff', ...extra } as TileSpec);

function setup(specs: TileSpec[], sectionShow?: ShowRule[]) {
  const fake = fakeContext([air, lamp('a', true), lamp('b', true)], {}, [{ id: 'f', name: 'Alles uit', kind: 'flow', startable: true }]);
  fake.smart.watch({ tiles: specs.map((spec) => ({ spec, sectionId: 'own:a' })), sections: [{ id: 'own:a', tileIds: specs.map((spec) => spec.id), ...(sectionShow ? { show: sectionShow } : {}) }] });
  const lower = async (element: { updateComplete: Promise<unknown> }) => {
    fake.store.apply({ type: 'capability', deviceId: 'air', capabilityId: 'measure_co2', value: 900, at: null });
    fake.flush();
    vi.advanceTimersByTime(HOLD_MS);
    await settle(element);
  };
  return { ...fake, lower };
}

async function tile(spec: TileSpec, s: ReturnType<typeof setup>, editing = false) {
  const element = createTile(spec, s.ctx, 'comfortable') as TileElement;
  element.editing = editing;
  document.body.append(element);
  await element.updateComplete;
  return element;
}

test('a tile, a flow button and a widget go a minute after their condition stops holding', async () => {
  const s = setup([sensor, flow, clock]);
  const tiles = [await tile(sensor, s), await tile(flow, s), await tile(clock, s)];
  expect(tiles.map((t) => t.hidden)).toEqual([false, false, false]);
  await s.lower(tiles[0]!);
  await Promise.all(tiles.map(settle));
  expect(tiles.map((t) => t.hidden)).toEqual([true, true, true]);
});

test('while editing a hidden tile stays, faded, and says why', async () => {
  const s = setup([sensor, flow, clock]);
  const tiles = [await tile(sensor, s, true), await tile(flow, s, true), await tile(clock, s, true)];
  await s.lower(tiles[0]!);
  await Promise.all(tiles.map(settle));
  expect(tiles.map((t) => [t.hidden, t.hasAttribute('concealed')])).toEqual([[false, true], [false, true], [false, true]]);
  for (const t of tiles) {
    expect(t.shadowRoot!.textContent).toContain('Nu verborgen · alleen als Lucht · CO₂ boven 1.000 ppm'.replace('Lucht · ', t === tiles[0] ? '' : 'Lucht · '));
    expect(t.shadowRoot!.querySelector('mh-icon[name="visibility_off"]')).not.toBeNull();
  }
});

test('a tile with the focus waits until the focus goes', async () => {
  const s = setup([sensor]);
  const element = await tile(sensor, s);
  element.focus();
  await s.lower(element);
  expect(element.hidden).toBe(false);
  inside(element, '.face').blur();
  element.dispatchEvent(new FocusEvent('focusout'));
  await settle(element);
  expect(element.hidden).toBe(true);
});

test('a section goes with its conditions; while editing it stays, its head faded and saying why', async () => {
  const s = setup([sensor], show);
  const section: Section = { id: 'own:a', kind: 'own', titleKey: 'section.own', tiles: [lampTile('a'), sensor], name: 'Woonkamer', show };
  const element = await mount<MhSection>('mh-section', { section, ctx: s.ctx, density: 'comfortable', note: '' });
  expect(element.hidden).toBe(false);
  await s.lower(element);
  expect(element.hidden).toBe(true);
  element.editing = true;
  await settle(element);
  expect(element.hidden).toBe(false);
  expect(inside(element, '.head').hasAttribute('data-concealed')).toBe(true);
  expect(inside(element, '.head').textContent).toContain('Nu verborgen');
});

test('the count in the head of a section counts what is shown', async () => {
  const s = setup([lampTile('a', { show })]);
  const section: Section = { id: 'own:a', kind: 'lights', titleKey: 'section.lights', tiles: [lampTile('a', { show }), lampTile('b')] };
  const element = await mount<MhSection>('mh-section', { section, ctx: s.ctx, density: 'comfortable', note: '' });
  expect(inside(element, '.count').textContent).toBe('2 aan');
  await s.lower(element);
  expect(inside(element, '.count').textContent).toBe('1 aan');
});

test('a section that waits for the focus in one of its tiles goes when the focus goes', async () => {
  const s = setup([sensor], show);
  const section: Section = { id: 'own:a', kind: 'own', titleKey: 'section.own', tiles: [sensor], name: 'Woonkamer', show };
  const element = await mount<MhSection>('mh-section', { section, ctx: s.ctx, density: 'comfortable', note: '' });
  const face = inside(element.shadowRoot!.querySelector('[data-tile-id="t-1"]')!, '.face');
  face.focus();
  await s.lower(element);
  expect(element.hidden).toBe(false);
  const elsewhere = document.createElement('button');
  document.body.append(elsewhere);
  elsewhere.focus();
  face.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
  await settle(element);
  expect(element.hidden).toBe(true);
});

test('while editing a screen reader hears that a tile is hidden now, and why', async () => {
  const s = setup([sensor, flow]);
  const tiles = [await tile(sensor, s, true), await tile(flow, s, true)];
  await s.lower(tiles[0]!);
  await Promise.all(tiles.map(settle));
  for (const element of tiles) expect(element.shadowRoot!.querySelector('[aria-label]')!.getAttribute('aria-label')).toContain('Nu verborgen · alleen als');
});

test('a condition on a device that is gone says the name that was kept', async () => {
  // what is gone counts as holding; the second condition hides the tile
  const spec: TileSpec = { ...sensor, show: [{ value: ref('raam-1', 'alarm_contact'), is: true }, ...show] };
  const s = setup([spec]);
  s.ctx.names = () => ({ 'raam-1': 'Raam', 'raam-1/alarm_contact': 'Contact' });
  const element = await tile(spec, s, true);
  await s.lower(element);
  expect(element.shadowRoot!.textContent).toContain('Raam (weg) · Contact');
});

test('a widget that reads from the hub stops reading while its rules hide it, and reads again once it is shown', async () => {
  const logic: TileSpec = { kind: 'widget', id: 't-4', size: 'single', widget: 'logic', settings: { variables: 'holiday' }, show };
  const s = setup([logic]);
  const stop = vi.fn();
  const listen = vi.fn(() => stop);
  s.ctx.widgets = { boards: () => [], openBoard: () => {}, variables: { get: () => ({ value: null, at: null, error: null }), refresh: () => {}, clear: () => {}, listen } as never };
  const element = await tile(logic, s);
  expect(listen).toHaveBeenCalledTimes(1);
  await s.lower(element);
  await settle(element);
  expect(element.hidden).toBe(true);
  expect(stop).toHaveBeenCalledTimes(1);
  s.store.apply({ type: 'capability', deviceId: 'air', capabilityId: 'measure_co2', value: 1200, at: null });
  s.flush();
  vi.advanceTimersByTime(HOLD_MS);
  await settle(element);
  expect(element.hidden).toBe(false);
  expect(listen).toHaveBeenCalledTimes(2);
});
