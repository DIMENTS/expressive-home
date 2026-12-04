// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import type { DeviceTileSpec, HouseKind } from '../../../src/dashboard/types';
import type { Device } from '../../../src/homey/types';
import type { ShownDensity } from '../../../src/theme/types';
import type { MhHoldButton } from '../../../src/ui/parts/hold-button';
import '../../../src/ui/tiles/index';
import { createTile, tileSizes } from '../../../src/ui/tiles/registry';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import { record } from '../../helpers/mount';
import { appliances, cars, chargers, cookers, fans, fridges, hoods, humidifiers, mowers, vacuums } from '../../helpers/devices';
import { fakeContext } from '../../helpers/ui-context';

// The tiles of a fan, a vacuum cleaner, white goods, a charge point and a car: narrow ones show, wide ones have buttons.

afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

async function setup(kind: HouseKind, d: Device, { size = 'wide', density = 'comfortable' }: { size?: 'single' | 'wide'; density?: ShownDensity } = {}) {
  const fake = fakeContext([structuredClone(d)]);
  const spec: DeviceTileSpec = { kind, id: 't', deviceId: d.id, size };
  const tile = createTile(spec, fake.ctx, density) as TileElement;
  document.body.append(tile);
  await tile.updateComplete;
  const all = <E extends HTMLElement>(selector: string) => [...tile.shadowRoot!.querySelectorAll<E>(selector)];
  return {
    ...fake, tile, asked: record(tile, 'confirm-danger'), all,
    buttons: () => all('.controls button').map((b) => b.getAttribute('aria-label')),
    tap: (label: string) => all<HTMLButtonElement>('.controls button').find((b) => b.getAttribute('aria-label') === label)!.click(),
    slider: () => tile.shadowRoot!.querySelector<HTMLElement & { fraction: number; label: string; valueText: string }>('mh-slider'),
    holds: () => all<MhHoldButton>('mh-hold-button'),
  };
}
const fire = (element: HTMLElement, type: string) => element.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true }));

test('every new kind can be narrow and wide, and narrow it only shows', async () => {
  for (const kind of ['fan', 'vacuum', 'appliance', 'charger', 'car'] as const) expect(tileSizes(kind)).toEqual(['single', 'wide']);
  for (const [kind, d] of [['fan', fans.standing], ['vacuum', vacuums.full], ['appliance', appliances.washer], ['charger', chargers.full], ['car', cars.tesla]] as const) {
    const s = await setup(kind, d, { size: 'single' });
    expect([kind, s.tile.shadowRoot!.querySelector('.controls')]).toEqual([kind, null]);
    s.tile.remove();
  }
});

test('a fan: on and off, swinging and its speed', async () => {
  const s = await setup('fan', fans.standing);
  expect(s.buttons()).toEqual(['Ventilator aan of uit', 'Ventilator zwenken']);
  expect(s.all('.controls button')[1]!.getAttribute('aria-pressed')).toBe('true');
  expect([s.slider()!.fraction, s.slider()!.label, s.slider()!.valueText]).toEqual([0.6, 'Snelheid van Ventilator', '60%']);
  s.tap('Ventilator aan of uit');
  s.tap('Ventilator zwenken');
  expect(s.actions.setCapability.mock.calls).toEqual([['fan', 'onoff', false], ['fan', 'oscillating', false]]);
});

test('a vacuum cleaner: start and back to the dock; while it cleans, pause', async () => {
  const s = await setup('vacuum', vacuums.full);
  expect(s.buttons()).toEqual(['Robotstofzuiger starten', 'Robotstofzuiger naar het dock']);
  s.tap('Robotstofzuiger starten');
  expect(s.actions.setCapability.mock.calls).toEqual([['robot', 'vacuumcleaner_state', 'cleaning']]);
  document.body.replaceChildren();
  const busy = await setup('vacuum', vacuums.other);
  expect(busy.buttons()).toEqual(['Neato pauzeren', 'Neato naar het dock']);
});

test('white goods: switched off only by holding, with the progress beside it; on with one tap', async () => {
  const s = await setup('appliance', appliances.washer);
  const [off] = s.holds();
  expect([off!.guarded, off!.text, off!.short, off!.label]).toEqual([true, 'Houd vast om uit te zetten', 'Uitzetten', 'Wasmachine uitzetten']);
  expect(s.tile.shadowRoot!.querySelector('.controls .meter')).not.toBeNull();
  expect(s.tile.style.getPropertyValue('--_level')).toBe('60');
  fire(off!, 'ask');
  expect([s.asked, s.actions.guard.mock.calls]).toEqual([[{ deviceId: 'washer', capabilityId: 'onoff', value: false }], []]);
  fire(off!, 'go');
  expect(s.actions.guard.mock.calls).toEqual([['washer', 'onoff', false]]);
  document.body.replaceChildren();
  const plug = await setup('appliance', { ...appliances.plug, capabilities: { ...appliances.plug.capabilities, onoff: { ...appliances.plug.capabilities['onoff']!, value: false } } });
  const [on] = plug.holds();
  expect([on!.guarded, on!.text, on!.main]).toEqual([false, 'Aanzetten', true]);
  expect(plug.tile.shadowRoot!.querySelector('.controls .meter')).toBeNull();
});

test('a charge point: stopping only by holding; starting with one tap', async () => {
  const s = await setup('charger', chargers.full);
  const [stop] = s.holds();
  expect([stop!.guarded, stop!.text, stop!.label, stop!.icon]).toEqual([true, 'Houd vast om te stoppen', 'Laadpaal: laden stoppen', 'stop']);
  expect(s.all('.controls .session').map((e) => e.textContent)).toEqual(['12 kWh deze keer']);
  document.body.replaceChildren();
  const idle = await setup('charger', chargers.onoff);
  const [start] = idle.holds();
  expect([start!.guarded, start!.text, start!.icon]).toEqual([false, 'Laden', 'bolt']);
  fire(start!, 'go');
  expect(idle.actions.guard.mock.calls).toEqual([['chargeamps', 'onoff', true]]);
});

test('a car: its battery as a bar, and unlocking only by holding', async () => {
  const s = await setup('car', cars.tesla);
  expect(s.tile.style.getPropertyValue('--_level')).toBe('64');
  const [unlock] = s.holds();
  expect([s.holds().length, unlock!.guarded, unlock!.label]).toEqual([1, true, 'Auto ontgrendelen']);
  fire(unlock!, 'ask');
  expect(s.asked).toEqual([{ deviceId: 'tesla', capabilityId: 'locked', value: false }]);
  document.body.replaceChildren();
  const open = await setup('car', cars.kia);
  const [lock] = open.holds();
  expect([lock!.guarded, lock!.label, lock!.main]).toEqual([false, 'Niro vergrendelen', true]);
});

test('compact: the buttons beside the name, nothing more', async () => {
  const s = await setup('charger', chargers.full, { density: 'compact' });
  expect(s.holds()).toHaveLength(1);
  expect(s.tile.shadowRoot!.querySelector('.controls .session')).toBeNull();
});

test('a car that tells no battery has no bar, only its lock', async () => {
  const asleep = { ...cars.tesla, capabilities: { ...cars.tesla.capabilities, measure_battery: { ...cars.tesla.capabilities['measure_battery']!, value: null } } };
  const s = await setup('car', asleep);
  expect([s.tile.shadowRoot!.querySelector('.controls .meter'), s.holds().length]).toEqual([null, 1]);
});

// ----- a lawnmower, an oven and a cooktop, a fridge, a (de)humidifier, a range hood -----

type Stepper = HTMLElement & { value: string; unit: string; less: string; more: string; atLeast: boolean; atMost: boolean };
const steppers = (s: Awaited<ReturnType<typeof setup>>) => s.all<Stepper>('mh-stepper');
const step = (stepper: Stepper, steps: number) => stepper.dispatchEvent(new CustomEvent('step', { detail: { steps }, bubbles: true, composed: true }));

test('the new kinds can be narrow and wide, and narrow they only show', async () => {
  for (const kind of ['mower', 'cooking', 'fridge', 'humidity'] as const) expect(tileSizes(kind)).toEqual(['single', 'wide']);
  for (const [kind, d] of [['mower', mowers.full], ['cooking', cookers.oven], ['fridge', fridges.combi], ['humidity', humidifiers.dry]] as const) {
    const s = await setup(kind, d, { size: 'single' });
    expect([kind, s.tile.shadowRoot!.querySelector('.controls')]).toEqual([kind, null]);
    s.tile.remove();
  }
});

test('a lawnmower: started only by holding, its battery in its text; while it mows, pause; home with one tap', async () => {
  const s = await setup('mower', mowers.full);
  const [go] = s.holds();
  expect([go!.guarded, go!.text, go!.short, go!.label]).toEqual([true, 'Houd vast om te starten', 'Starten', 'Grasmaaier starten']);
  // the battery is in its text, as with a vacuum cleaner: two buttons need the room
  expect(s.tile.shadowRoot!.querySelector('.controls .meter')).toBeNull();
  fire(go!, 'ask');
  expect([s.asked, s.actions.guard.mock.calls]).toEqual([[{ deviceId: 'mower', capabilityId: 'mower_state', value: 'mowing' }], []]);
  fire(go!, 'go');
  expect(s.actions.guard.mock.calls).toEqual([['mower', 'mower_state', 'mowing']]);
  // safe, but of a guarded state: the way of the guarded, without a question
  s.tap('Grasmaaier naar huis');
  expect([s.actions.guard.mock.calls.at(-1), s.actions.setCapability.mock.calls]).toEqual([['mower', 'mower_state', 'docked'], []]);
  document.body.replaceChildren();
  const mowing = await setup('mower', mowers.other);
  expect([mowing.holds().length, mowing.buttons()]).toEqual([0, ['Landroid pauzeren', 'Landroid naar huis']]);
  mowing.tap('Landroid pauzeren');
  expect(mowing.actions.guard.mock.calls).toEqual([['worx', 'mower_state', 'paused']]);
});

test('an oven: on only by holding; on, its temperature in steps of 5 within its range, and off with one tap', async () => {
  const off = await setup('cooking', cookers.ovenOff);
  const [on] = off.holds();
  expect([on!.guarded, on!.text, on!.label, steppers(off).length]).toEqual([true, 'Houd vast om aan te zetten', 'Oven aanzetten', 0]);
  fire(on!, 'go');
  expect(off.actions.guard.mock.calls).toEqual([['ovenoff', 'onoff', true]]);
  document.body.replaceChildren();
  const s = await setup('cooking', cookers.oven);
  const [stepper] = steppers(s);
  expect([stepper!.value, stepper!.unit, stepper!.less, stepper!.more]).toEqual(['180', '°', 'Oven kouder', 'Oven warmer']);
  step(stepper!, 1);
  step(stepper!, -2);
  expect(s.actions.aim.mock.calls).toEqual([['oven', 'target_temperature', 185], ['oven', 'target_temperature', 170]]);
  s.tap('Oven uitzetten');
  expect([s.holds().length, s.actions.guard.mock.calls]).toEqual([0, [['oven', 'onoff', false]]]);
});

test('a cooktop with zones is switched off zone by zone with one tap, and never switched on from the tile', async () => {
  const s = await setup('cooking', cookers.zones);
  s.tap('Kookplaat uitzetten');
  expect(s.actions.guard.mock.calls).toEqual([['kookplaat', 'onoff.zone1', false], ['kookplaat', 'onoff.zone2', false]]);
  const allOff = { ...cookers.zones, capabilities: Object.fromEntries(Object.entries(cookers.zones.capabilities).map(([id, c]) => [id, id.startsWith('onoff') ? { ...c, value: false } : c])) };
  document.body.replaceChildren();
  const idle = await setup('cooking', allOff);
  expect([idle.holds().length, idle.buttons()]).toEqual([0, []]);
});

test('a fridge of one compartment: a stepper in steps of 1 within its range; of two, they are aimed in its window; without a range, none', async () => {
  const s = await setup('fridge', fridges.plain);
  const [only] = steppers(s);
  expect([only!.value, only!.less]).toEqual(['4', 'Koelkast, Koelkast kouder']);
  step(only!, 9);
  expect(s.actions.aim.mock.calls).toEqual([['koel', 'target_temperature', 8]]);
  document.body.replaceChildren();
  // two steppers side by side do not fit a tile: the text says both, the window aims them
  const combi = await setup('fridge', fridges.combi);
  expect(steppers(combi)).toHaveLength(0);
  document.body.replaceChildren();
  const loose = await setup('fridge', fridges.noRange);
  expect(steppers(loose)).toHaveLength(0);
});

test('the button beside a stepper is as narrow as a step, so the number has room', async () => {
  const dry = await setup('humidity', humidifiers.dry);
  expect(dry.tile.shadowRoot!.querySelector('.controls .line')!.classList.contains('aim')).toBe(true);
  document.body.replaceChildren();
  const oven = await setup('cooking', cookers.oven);
  expect(oven.tile.shadowRoot!.querySelector('.controls .line')!.classList.contains('aim')).toBe(true);
});

test('a dehumidifier: its target in steps of 5 points, sent as the app counts it; on and off', async () => {
  const s = await setup('humidity', humidifiers.dry);
  const [target] = steppers(s);
  expect([target!.value, target!.unit, target!.more]).toEqual(['50', '%', 'vochtigheid van Ontvochtiger hoger']);
  step(target!, 1);
  expect(s.actions.aim.mock.calls).toEqual([['droger', 'target_humidity', 0.55]]);
  s.tap('Ontvochtiger aan of uit');
  expect(s.actions.setCapability.mock.calls).toEqual([['droger', 'onoff', false]]);
});

test('a range hood: on and off, its light and its speed', async () => {
  const s = await setup('fan', hoods.full);
  expect(s.buttons()).toEqual(['Afzuigkap aan of uit', 'Licht van Afzuigkap']);
  expect(s.all('.controls button')[1]!.getAttribute('aria-pressed')).toBe('true');
  s.tap('Licht van Afzuigkap');
  expect(s.actions.setCapability.mock.calls).toEqual([['kap', 'onoff.light', false]]);
  expect(s.slider()!.fraction).toBe(0.5);
});

test('compact: a lawnmower keeps only its first button; a fridge only says its temperatures', async () => {
  const mower = await setup('mower', mowers.full, { density: 'compact' });
  expect([mower.holds().length, mower.buttons()]).toEqual([1, []]);
  document.body.replaceChildren();
  const fridge = await setup('fridge', fridges.combi, { density: 'compact' });
  expect(steppers(fridge)).toHaveLength(0);
});

test('compact: a dehumidifier and an oven that is on keep only their switch beside their name', async () => {
  const dry = await setup('humidity', humidifiers.dry, { density: 'compact' });
  expect([steppers(dry).length, dry.buttons()]).toEqual([0, ['Ontvochtiger aan of uit']]);
  document.body.replaceChildren();
  const oven = await setup('cooking', cookers.oven, { density: 'compact' });
  expect([steppers(oven).length, oven.buttons()]).toEqual([0, ['Oven uitzetten']]);
});
