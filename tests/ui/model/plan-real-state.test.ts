import { describe, expect, test } from 'vitest';
import { realStateOf } from '../../../src/controls/real-state';
import type { DeviceTileSpec, Section } from '../../../src/dashboard/types';
import type { Capability, CapabilityValue, Device } from '../../../src/homey/types';
import { t } from '../../../src/i18n';
import type { PlanSpot } from '../../../src/plan/types';
import { PlanModel, type PointView } from '../../../src/ui/model/plan-view';
import { realStateView } from '../../../src/ui/model/real-state-view';
import { tileView } from '../../../src/ui/model/tile-view';
import { cap, device } from '../../helpers/build';
import { guards } from '../../helpers/devices';
import { fakeFiles, filesContext } from '../../helpers/files';
import { aFloor, aSpot } from '../../helpers/plans';
import { fakeContext } from '../../helpers/ui-context';

// Whatever is chosen for a point, what is guarded or raises an alarm always tells how it is, by the dashboard itself.

const flag = (id: string, value: boolean | null, partial: Partial<Capability> = {}): Capability => cap(id, { type: 'boolean', value, ...partial });
const withValue = (d: Device, id: string, value: CapabilityValue): Device => ({ ...d, capabilities: { ...d.capabilities, [id]: { ...d.capabilities[id]!, value } } });
const files = filesContext(fakeFiles([{ name: 'deur' }]));

function pointOf(spec: DeviceTileSpec, d: Device, spot: Partial<PlanSpot> = {}): PointView {
  const section: Section = { id: 'own:plan', kind: 'own', titleKey: 'section.own', tiles: [spec], plan: { view: { floors: [aFloor()] }, spots: { [spec.id]: [aSpot(spot)] }, gone: [] } };
  return new PlanModel().points(section, 'f-in', { ...fakeContext([d]).ctx, files })[0]!;
}

const house = (d: Device): DeviceTileSpec => ({ kind: 'guard', id: 't', deviceId: d.id, size: 'single' });
const loose = (d: Device, capabilityId = d.capabilityOrder[0]!): DeviceTileSpec => ({ kind: 'generic', id: 't', deviceId: d.id, size: 'single', capabilityId });

const contact = device({ id: 'contact', name: 'Raam', caps: [flag('alarm_contact', false)] });
const smoke = device({ id: 'smoke', name: 'Rookmelder', caps: [flag('alarm_smoke', false)] });
const gate = device({ id: 'gate', name: 'Poort', deviceClass: 'sensor', caps: [flag('locked', true)] });

const TABLE: [name: string, spec: DeviceTileSpec, d: Device, icon: string, text: string][] = [
  ['a lock', house(guards.lock), guards.lock, 'lock', 'Op slot'],
  ['a lock that is open', house(guards.lock), withValue(guards.lock, 'locked', false), 'lock_open', 'Van slot'],
  ['a lock nobody knows of', house(guards.lock), withValue(guards.lock, 'locked', null), 'info', 'Stand onbekend'],
  ['a garage door', house(guards.garage), guards.garage, 'garage_home', 'Dicht'],
  ['a garage door that is open', house(guards.garage), withValue(guards.garage, 'garagedoor_closed', false), 'garage_home', 'Open'],
  ['a house alarm', house(guards.alarm), guards.alarm, 'shield', 'Uit'],
  ['a house alarm that is on', house(guards.alarm), withValue(guards.alarm, 'homealarm_state', 'armed'), 'shield_lock', 'Ingeschakeld'],
  ['a contact', loose(contact), contact, 'door_front', 'Dicht'],
  ['a contact that is open', loose(contact), withValue(contact, 'alarm_contact', true), 'door_open', 'Open'],
  ['a smoke detector', loose(smoke), smoke, 'detector_smoke', 'Geen rook'],
  ['a smoke detector with smoke', loose(smoke), withValue(smoke, 'alarm_smoke', true), 'detector_smoke', 'Rook'],
  ['a lock that can only be read', loose(gate), gate, 'lock', 'Op slot'],
  ['a lock that can only be read and is open', loose(gate), withValue(gate, 'locked', false), 'lock_open', 'Van slot'],
];
const LOOKS = [undefined, 'dot', 'icon', 'value', 'area'] as const;
const TEXTS = [undefined, 'name', 'value', 'both', 'none'] as const;
const OWN: Partial<DeviceTileSpec>[] = [{}, { photo: 'asset:deur' }, { icon: 'chair' }, { photo: 'asset:deur', icon: 'chair', label: 'Op slot' }];

describe('the state that the dashboard says itself is on its point, whatever that shows', () => {
  test.each(TABLE)('%s', (_name, spec, d, icon, text) => {
    for (const own of OWN) {
      const chosen = { ...spec, ...own } as DeviceTileSpec;
      const said = realStateView(realStateOf(chosen, d)!, chosen, d, tileView(chosen, d, t), t, null);
      expect([said.icon, said.text]).toEqual([icon, text]);
      for (const look of LOOKS) {
        for (const words of TEXTS) {
          const point = pointOf(chosen, d, { ...(look ? { look } : {}), ...(look === 'area' ? { area: { x: 400, y: 100, w: 300, h: 200 } } : {}), ...(words ? { text: words } : {}), label: { text: 'Op slot' } });
          expect(point.real).toEqual({ icon, text });
          // what a theme draws there does not say it as well, right or wrong
          expect(point.under.value).toBeNull();
          expect(point.value).toBeNull();
          expect(point.look).not.toBe('value');
          expect(point.said).toContain(text);
          // the text of somebody's own stays apart, and nothing that is said is taken from it
          expect(point.own?.value).toEqual({ text: 'Op slot' });
          const { own: _own, ...bare } = point;
          const { own: _none, ...without } = pointOf(chosen, d, { ...(look ? { look } : {}), ...(look === 'area' ? { area: { x: 400, y: 100, w: 300, h: 200 } } : {}), ...(words ? { text: words } : {}) });
          expect(bare).toEqual(without);
        }
      }
    }
  });

  test('its photo and its own icon are there beside it, but no photo in an alarm', () => {
    const own = { photo: 'asset:deur', icon: 'chair' };
    expect(pointOf({ ...loose(contact), ...own }, contact)).toMatchObject({ icon: 'chair', photo: expect.any(String), real: { icon: 'door_front' } });
    expect(pointOf({ ...loose(smoke), ...own }, withValue(smoke, 'alarm_smoke', true))).toMatchObject({ tone: 'alarm', photo: null, real: { text: 'Rook' } });
  });

  test('what the tile says besides is under it when that is asked for', () => {
    const tampered = { ...guards.lock, capabilityOrder: [...guards.lock.capabilityOrder, 'alarm_tamper'], capabilities: { ...guards.lock.capabilities, alarm_tamper: flag('alarm_tamper', true, { title: 'Sabotage' }) } };
    expect(pointOf(house(tampered), tampered, { text: 'both' })).toMatchObject({ real: { icon: 'lock', text: 'Op slot' }, under: { name: 'Voordeur', value: 'Sabotage' }, said: 'Voordeur, Op slot, Sabotage' });
  });

  describe('and so is the name of its alarm, in the order of its tile', () => {
    const raised = (d: Device, id: string, title: string): Device => ({ ...d, capabilityOrder: [...new Set([...d.capabilityOrder, id])], capabilities: { ...d.capabilities, [id]: flag(id, true, { title }) } });
    const tile = (kind: string, d: Device): DeviceTileSpec => ({ kind, id: 't', deviceId: d.id, size: 'single' }) as DeviceTileSpec;
    const armed = raised(withValue(guards.alarm, 'homealarm_state', 'armed'), 'alarm_burglar', 'Inbraak');
    const lost = raised(withValue(guards.lock, 'locked', null), 'alarm_tamper', 'Sabotage');
    const cold = device({ id: 'cold', name: 'Koelkast', deviceClass: 'fridge', caps: [cap('measure_temperature', { value: 4, units: '°C' }), flag('alarm_contact', false)] });

    test.each<[name: string, spec: DeviceTileSpec, d: Device, real: string, value: string, said: string]>([
      ['a house alarm that is on', house(armed), armed, 'Ingeschakeld', 'Inbraak', 'Alarm, Inbraak, Ingeschakeld'],
      ['a house alarm that is off', house(guards.alarm), raised(guards.alarm, 'alarm_tamper', 'Sabotage'), 'Uit', 'Sabotage', 'Alarm, Sabotage, Uit'],
      ['a lock nobody knows of', house(lost), lost, 'Stand onbekend', 'Sabotage', 'Voordeur, Sabotage, Stand onbekend'],
      ['a garage door', house(guards.garage), raised(guards.garage, 'alarm_tamper', 'Sabotage'), 'Dicht', 'Sabotage', 'Garage, Dicht, Sabotage'],
      ['a car', tile('car', guards.car), raised(guards.car, 'alarm_tamper', 'Sabotage'), 'Op slot', 'Sabotage · 70%', 'Auto, Sabotage, Op slot, 70%'],
      ['a fridge', tile('fridge', cold), raised(cold, 'alarm_heat', 'Te warm'), 'Deur dicht', 'Te warm · 4°', 'Koelkast, Te warm, Deur dicht, 4°'],
    ])('%s', (_name, spec, d, real, value, said) => {
      expect(tileView(spec, d, t)).toMatchObject({ state: 'danger', ariaLabel: expect.stringContaining(value.split(' · ')[0]!) });
      expect(pointOf(spec, d, { text: 'both' })).toMatchObject({ tone: 'alarm', real: { text: real }, under: { value }, said });
    });
  });

  test('one that cannot be reached says that, and not how it was', () => {
    expect(pointOf(house(guards.lock), { ...guards.lock, available: false })).toMatchObject({ tone: 'away', real: { icon: 'link_off', text: 'Niet bereikbaar' } });
  });
});

describe('a tile of several values', () => {
  const many = (values: { open: boolean; locked: boolean | null }): Device => device({
    id: 'many', name: 'Schuur', deviceClass: 'sensor',
    caps: [cap('measure_temperature', { title: 'Temperatuur', value: 8, units: '°C' }), flag('alarm_contact', values.open, { title: 'Contact' }), flag('locked', values.locked, { title: 'Slot' })],
  });
  const spec = (capabilityIds: string[]): DeviceTileSpec => ({ kind: 'multi', id: 't', deviceId: 'many', size: 'wide', capabilityIds });
  const all = spec(['measure_temperature', 'alarm_contact', 'locked']);

  test('has a state when one of them does, and its value is what is left', () => {
    expect(pointOf(all, many({ open: false, locked: true }), { look: 'value' })).toMatchObject({ look: 'value', value: { text: '8 °C', more: '' }, real: { icon: 'door_front', text: 'Dicht · Op slot' } });
    expect(pointOf(spec(['alarm_contact', 'locked']), many({ open: false, locked: true }), { look: 'value' })).toMatchObject({ look: 'icon', value: null });
    expect(pointOf(spec(['measure_temperature']), many({ open: true, locked: false }), { look: 'value' }).real).toBeNull();
  });

  test('looks open as soon as one of them is, or as nobody knows: the icon can be there without the words', () => {
    const icon = (open: boolean, locked: boolean | null): string => pointOf(all, many({ open, locked })).real!.icon;
    expect([icon(true, true), icon(false, false), icon(false, null), icon(false, true)]).toEqual(['door_open', 'lock_open', 'info', 'door_front']);
  });

  test('the line under its name counts too', () => {
    const watched = device({ id: 'many', name: 'Paneel', caps: [cap('measure_temperature', { value: 8 }), cap('homealarm_state', { type: 'enum', value: 'armed', options: [{ id: 'armed', title: 'Aan' }] })] });
    expect(pointOf(spec(['measure_temperature']), watched).real).toEqual({ icon: 'shield_lock', text: 'Ingeschakeld' });
  });
});

test('what has nothing to guard has no state of its own', () => {
  const lamp = device({ id: 'lamp', deviceClass: 'light', caps: [flag('onoff', true, { setable: true })] });
  expect(pointOf({ kind: 'switch', id: 't', deviceId: 'lamp', size: 'single', onoffCapabilityId: 'onoff', detailCapabilityId: null }, lamp).real).toBeNull();
});
