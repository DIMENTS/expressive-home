// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import '../../../src/ui/panels/device-panel';
import type { MhDevicePanel } from '../../../src/ui/panels/device-panel';
import type { MhHoldButton } from '../../../src/ui/parts/hold-button';

import type { DashboardStatus } from '../../../src/ui/app/context';
import type { Device } from '../../../src/homey/types';

import { appliances, cars, chargers, cookers, fans, fridges, hoods, humidifiers, mowers, vacuums } from '../../helpers/devices';
import { inside, mount, record, settle } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

// The top of the window of a fan, a vacuum cleaner, white goods, a charge point and a car, and what of it stands below.

afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

type SliderElement = HTMLElement & { fraction: number; label: string; valueText: string; disabled: boolean };
async function open(dev: Device, status: Partial<DashboardStatus> = {}) {
  const fake = fakeContext([structuredClone(dev)], status);
  const panel = await mount<MhDevicePanel>('mh-device-panel', { ctx: fake.ctx, deviceId: dev.id });
  await settle(panel);
  const all = <E extends HTMLElement = HTMLElement>(selector: string) => [...panel.shadowRoot!.querySelectorAll<E>(selector)];
  return {
    ...fake, panel, all, asked: record(panel, 'confirm-danger'),
    top: () => panel.shadowRoot!.querySelector<HTMLElement>('.top-of'),
    sheet: () => inside(panel, 'mh-sheet') as HTMLElement & { heading: string; subheading: string; icon: string; iconOn: boolean },
    buttons: () => all('.top-of .b').map((b) => b.getAttribute('aria-label')),
    tap: (label: string) => all('.top-of .b').find((b) => b.getAttribute('aria-label') === label)!.click(),
    sliders: () => all<SliderElement>('.top-of mh-slider'),
    holds: (where = '') => all<MhHoldButton>(`${where} mh-hold-button`.trim()),
    /** What stands in the lists below. */
    below: () => all('.below .label, .below .cell span').map((el) => el.textContent!.trim()),
    async change(id: string, value: unknown) {
      fake.store.apply({ type: 'capability', deviceId: dev.id, capabilityId: id, value: value as never, at: null });
      fake.flush();
      await settle(panel);
    },
  };
}
/** What is seen; the line that is only read out is not. */
const texts = (el: Element) => [...el.children].filter((child) => !child.classList.contains('unseen')).map((child) => child.textContent!.trim()).join('|');
const commit = (slider: HTMLElement, fraction: number, type = 'commit') => slider.dispatchEvent(new CustomEvent(type, { detail: { fraction }, bubbles: true, composed: true }));


test('a fan: its state large, on and off and swinging, its speed, and its mode as it would stand below', async () => {
  const s = await open(fans.standing);
  expect(texts(inside(s.panel, '.stands'))).toBe('|Aan · 60%');
  expect(s.buttons()).toEqual(['Ventilator aan of uit', 'Ventilator zwenken']);
  expect(s.sliders().map((slider) => [slider.label, slider.valueText])).toEqual([['Snelheid van Ventilator', '60%']]);
  commit(s.sliders()[0]!, 0.25);
  expect(s.actions.slide.mock.calls).toEqual([['fan', 'fan_speed', 0.25, true]]);
  expect(s.top()!.textContent).toContain('fan_mode');
  expect(s.below()).toEqual(['measure_temperature']);
});

test('a vacuum cleaner: its battery as a bar, start and to the dock, and how hard it sucks', async () => {
  const s = await open(vacuums.full);
  expect(texts(inside(s.panel, '.stands'))).toBe('|In het dock · 100%');
  expect(inside(s.panel, '.top-of .bar').getAttribute('data-part')).toBe('1');
  expect(s.buttons()).toEqual(['Robotstofzuiger starten', 'Robotstofzuiger naar het dock']);
  s.tap('Robotstofzuiger naar het dock');
  expect(s.actions.setCapability.mock.calls).toEqual([['robot', 'vacuumcleaner_state', 'docked']]);
  // what is wrong is only hidden below when it stands on top
  expect(s.below()).toEqual(['volume_set', 'alarm_bin_full', 'alarm_stuck']);
});

test('a washing machine: how far, how long still, and switched off only by holding', async () => {
  const s = await open(appliances.washer);
  expect(texts(inside(s.panel, '.stands'))).toBe('|Bezig · nog 42 min');
  expect(inside(s.panel, '.top-of .bar').getAttribute('data-part')).toBe('0.6');
  const [off] = s.holds('.top-of');
  expect([off!.large, off!.guarded, off!.label]).toEqual([true, true, 'Wasmachine uitzetten']);
  off!.dispatchEvent(new CustomEvent('ask', { bubbles: true, composed: true }));
  expect(s.asked).toEqual([{ deviceId: 'washer', capabilityId: 'onoff', value: false }]);
  expect(s.below()).toEqual(['laundry_washer_program', 'measure_power', 'alarm_contact']);
});

test('a charge point: what it charges, this time, stopping by holding, and its power to aim at', async () => {
  const s = await open(chargers.full);
  expect(texts(inside(s.panel, '.stands'))).toBe('|Laadt · 11 kW|12 kWh deze keer');
  const [stop] = s.holds('.top-of');
  expect([stop!.guarded, stop!.label]).toEqual([true, 'Laadpaal: laden stoppen']);
  expect(s.top()!.textContent).toContain('target_power');
  expect(s.below()).toEqual(['meter_power', 'alarm_generic.car_connected']);
});

test('a car: its battery as a bar, how far it goes, and unlocking by holding; the rest below, held too', async () => {
  const s = await open(cars.tesla);
  expect(texts(inside(s.panel, '.stands'))).toBe('|64% · 240 km|Op slot · aan de lader');
  expect(inside(s.panel, '.top-of .bar').getAttribute('data-part')).toBe('0.64');
  const [unlock] = s.holds('.top-of');
  expect([unlock!.guarded, unlock!.label]).toEqual([true, 'Auto ontgrendelen']);
  expect(s.below()).toContain('target_temperature');
  // what can open it stands below, held
  const below = s.holds('.below');
  expect([below.length > 3, below.every((hold) => hold.guarded)]).toEqual([true, true]);
});

test('the window of a car says whether it is locked and plugged in; only the word of a state is read out when it changes', async () => {
  const s = await open(cars.tesla);
  expect(texts(inside(s.panel, '.stands'))).toBe('|64% · 240 km|Op slot · aan de lader');
  document.body.replaceChildren();
  const v = await open(vacuums.full);
  expect(inside(v.panel, '.stands [role="status"]').textContent).toBe('In het dock');
});

// ----- a lawnmower, an oven and a cooktop, a fridge, a (de)humidifier, a range hood -----

type StepperElement = HTMLElement & { value: string; less: string };
const stepperIn = (s: Awaited<ReturnType<typeof open>>) => s.all<StepperElement>('.top-of mh-stepper');
const stepBy = (el: HTMLElement, steps: number) => el.dispatchEvent(new CustomEvent('step', { detail: { steps }, bubbles: true, composed: true }));

test('a lawnmower: its state large, its battery, start held, and home', async () => {
  const s = await open(mowers.full);
  expect(texts(s.top()!.querySelector('.stands')!)).toBe('|In het laadstation · 100%');
  const [go] = s.holds('.top-of');
  expect([go!.guarded, go!.label]).toEqual([true, 'Grasmaaier starten']);
  s.tap('Grasmaaier naar huis');
  expect(s.actions.guard.mock.calls).toEqual([['mower', 'mower_state', 'docked']]);
  // what stands at the top is not below once more
  expect(s.below()).not.toContain('mower_state');
});

test('an oven: its target large in steps of 5, its mode held below the top, off with one tap', async () => {
  const s = await open(cookers.oven);
  const [stepper] = stepperIn(s);
  expect(stepper!.value).toBe('180');
  stepBy(stepper!, 1);
  expect(s.actions.aim.mock.calls).toEqual([['oven', 'target_temperature', 185]]);
  s.tap('Oven uitzetten');
  expect(s.actions.guard.mock.calls).toEqual([['oven', 'onoff', false]]);
  expect(s.below()).not.toContain('oven_mode');
  document.body.replaceChildren();
  const off = await open(cookers.ovenOff);
  const [on] = off.holds('.top-of');
  expect([on!.guarded, on!.label]).toEqual([true, 'Oven aanzetten']);
});

test('a cooktop of zones: each zone at the top, switched on only by holding', async () => {
  const s = await open(cookers.zones);
  const holds = s.holds('.top-of');
  expect(holds.some((hold) => hold.guarded)).toBe(true);
  expect(s.below()).not.toContain('onoff.zone3');
});

test('a fridge: a row and a stepper per compartment', async () => {
  const s = await open(fridges.combi);
  expect(s.all('.top-of .row .label').map((el) => el.textContent!.trim())).toEqual(['Koelkast', 'Vriezer']);
  const [, freezer] = stepperIn(s);
  stepBy(freezer!, 1);
  expect(s.actions.aim.mock.calls).toEqual([['combi', 'target_temperature.freezer', -17]]);
});

test('a dehumidifier: its target large in points, on and off', async () => {
  const s = await open(humidifiers.dry);
  const [stepper] = stepperIn(s);
  expect(stepper!.value).toBe('50');
  stepBy(stepper!, -1);
  expect(s.actions.aim.mock.calls).toEqual([['droger', 'target_humidity', 0.45]]);
  s.tap('Ontvochtiger aan of uit');
  expect(s.actions.setCapability.mock.calls).toEqual([['droger', 'onoff', false]]);
});

test('a range hood: its light beside on and off, not below once more', async () => {
  const s = await open(hoods.full);
  expect(s.buttons()).toEqual(['Afzuigkap aan of uit', 'Licht van Afzuigkap']);
  expect(s.below()).not.toContain('onoff.light');
});

test('a target without a range of the app has no stepper at the top, and so stands below as the app offers it', async () => {
  const fields = (s: Awaited<ReturnType<typeof open>>) => s.all('.below mh-text-field').map((el) => el.getAttribute('label'));
  const s = await open(fridges.noRange);
  expect(stepperIn(s)).toHaveLength(0);
  expect(fields(s)).toEqual(['target_temperature (°C)']);
  document.body.replaceChildren();
  const oven = await open(cookers.ovenOff);
  expect(fields(oven)).toEqual(['target_temperature (°C)']);
});
