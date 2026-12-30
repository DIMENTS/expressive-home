import { expect, test } from 'vitest';
import { realStateOf, realValueOf } from '../../src/controls/real-state';
import type { DeviceTileSpec } from '../../src/dashboard/types';
import { canAlarm, statusLabels } from '../../src/dashboard/status';
import { sectionFor, tilesFor } from '../../src/dashboard/classify';
import type { Device } from '../../src/homey/types';
import { t } from '../../src/i18n';
import { NO_ROOM, roomCard, roomsOf } from '../../src/rooms/rooms';
import { createSmartClock } from '../../src/smart/clock';
import { createStore } from '../../src/state/store';
import { alarmChips, headerChips } from '../../src/ui/model/header-view';
import { attention } from '../../src/ui/model/rest-view';
import { tileView } from '../../src/ui/model/tile-view';
import { cap, device, snapshot } from '../helpers/build';
import { guards } from '../helpers/devices';

// A burglary is danger, wherever a danger alarm shows: a house alarm that reports nothing but that is as red as a smoke alarm.

const withValue = (d: Device, id: string, value: string | boolean): Device => ({ ...d, capabilities: { ...d.capabilities, [id]: { ...d.capabilities[id]!, value } } });
const quiet = guards.alarm;
const loud = withValue(withValue(quiet, 'homealarm_state', 'armed'), 'alarm_burglar', true);
/** One that tells only this, and not whether it watches. */
const glass = (value: boolean): Device => device({ id: 'glass', name: 'Achterraam', deviceClass: 'homealarm', caps: [cap('alarm_burglar', { type: 'boolean', title: 'Inbraakalarm', value })] });
const tileOf = (d: Device) => tilesFor(d)[0] as DeviceTileSpec;
const view = (d: Device) => tileView(tileOf(d), d, t);

test('the tile is red and says so; while nothing happens it is what it was', () => {
  expect(view(loud)).toMatchObject({ state: 'danger', stateText: `${loud.capabilities['alarm_burglar']!.title} · Ingeschakeld` });
  expect(view(glass(true))).toMatchObject({ state: 'danger' });
  expect([view(quiet), view(glass(false))].map(({ state, stateText }) => [state, stateText])).toEqual([['off', 'Uit'], ['neutral', 'Nee']]);
  expect(view(withValue(quiet, 'homealarm_state', 'armed'))).toMatchObject({ state: 'on', stateText: 'Ingeschakeld' });
  // where it stands does not change either
  expect([quiet, glass(false)].map((d) => [sectionFor(d), tileOf(d).kind])).toEqual([['security', 'guard'], ['security', 'generic']]);
});

test('the header has a label for it, and so has a window over the page; the device is followed for that', () => {
  const chips = headerChips({ devices: [loud, glass(true)], route: 'local', connecting: false, canControl: true, demo: false, limits: [] }, t);
  const said = ['Achterraam · Inbraakalarm', `Alarm · ${loud.capabilities['alarm_burglar']!.title}`];
  expect(chips.flatMap((chip) => (chip.kind === 'alarm' ? [chip.text] : [])).sort()).toEqual(said);
  expect(alarmChips([loud, glass(true)], [], t).map((chip) => chip.text).sort()).toEqual(said);
  expect(statusLabels([quiet, glass(false)], 'local')).toEqual([{ kind: 'route', route: 'local' }]);
  expect(canAlarm(glass(false))).toBe(true);
});

test('a tile and a section that their conditions hide show themselves', () => {
  const store = createStore((flush) => flush());
  store.load(snapshot([glass(false), device({ id: 'lamp', caps: [cap('onoff', { type: 'boolean', value: false })] })]));
  const clock = createSmartClock({ store, t: () => t });
  const never = [{ value: { deviceId: 'lamp', capabilityId: 'onoff' }, is: true }] as const;
  clock.watch({ tiles: [{ spec: { ...tileOf(glass(false)), show: [...never] }, sectionId: 'own:a' }], sections: [{ id: 'own:a', show: [...never], tileIds: [tileOf(glass(false)).id] }] });
  const hidden = () => [clock.tile(tileOf(glass(false)).id)?.hidden, clock.sectionHidden('own:a')];
  expect(hidden()).toEqual([true, true]);
  store.apply({ type: 'capability', deviceId: 'glass', capabilityId: 'alarm_burglar', value: true, at: null });
  expect(hidden()).toEqual([false, false]);
  clock.dispose();
});

test('the dashboard says its real state itself', () => {
  expect(realStateOf(tileOf(glass(true)), glass(true))).toEqual({ capabilityId: 'alarm_burglar', baseId: 'alarm_burglar', why: 'alarm' });
  expect(realValueOf(quiet, 'alarm_burglar')).toMatchObject({ why: 'alarm' });
  // of the whole the alarm itself, as before
  expect(realStateOf(tileOf(quiet), quiet)).toMatchObject({ why: 'guard', baseId: 'homealarm_state' });
});

test('the card of its room and the rest screen tell it, at night too', () => {
  const house = snapshot([glass(true)]);
  const room = roomsOf(house, t).find((one) => one.deviceIds.includes('glass') || one.id === NO_ROOM)!;
  expect(roomCard(room, house, t).facts).toEqual(expect.arrayContaining([expect.objectContaining({ text: 'Inbraakalarm', danger: true })]));
  const items = attention({ devices: [glass(true)], away: false, lowBattery: true, battery: { deviceId: 'none', capabilityId: 'none' }, tanks: {}, night: true, before: new Set() }, t).items;
  expect(items.map((item) => [item.tone, item.text])).toEqual([['alarm', 'Achterraam · Inbraakalarm']]);
});
