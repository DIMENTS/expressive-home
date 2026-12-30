import { expect, test } from 'vitest';
import camperRaw from '../../../src/mock/fixtures/camper.raw.json';
import { toSnapshot } from '../../../src/homey/map';
import type { Device, RawHomey } from '../../../src/homey/types';
import { tilesFor } from '../../../src/dashboard/classify';
import { generateDashboard } from '../../../src/dashboard/generate';
import { SECTION_ORDER, sectionId, type Section, type SectionKind, type TileSpec } from '../../../src/dashboard/types';
import { t } from '../../../src/i18n';
import { sectionCount, sectionCounts, sectionIcon, splitColumns } from '../../../src/ui/model/layout';
import { cap, device } from '../../helpers/build';

const camperSnapshot = toSnapshot(camperRaw as unknown as RawHomey);
const kinds = (list: Section[]) => list.map((s) => s.kind);
const section = (kind: SectionKind, tiles: Section['tiles'] = []): Section => ({ id: sectionId('type', kind), kind, titleKey: `section.${kind}`, tiles });

test('lights and switches go left, the rest right', () => {
  const all = generateDashboard(camperSnapshot, { grouping: 'type' }).sections;
  const { left, right, single } = splitColumns(all, true);
  expect(kinds(left)).toEqual(['lights', 'switches']);
  expect(kinds(right)).toEqual(['climate', 'water', 'security', 'other', 'flows']);
  expect(single).toBe(false);
});

test('when one side would be empty everything goes into one column, in the fixed order', () => {
  expect(splitColumns([section('flows'), section('climate')], false)).toEqual({ left: [section('climate'), section('flows')], right: [], single: true });
  expect(splitColumns([section('lights')], true)).toMatchObject({ single: true, right: [] });
  expect(splitColumns([section('lights'), section('climate')], false)).toMatchObject({ single: false });
  expect(splitColumns([section('climate')], true)).toMatchObject({ single: false, left: [], right: [section('climate')] });
});

test('the count line', () => {
  const lamp = (id: string, on: boolean) => device({ id, name: id, deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: on }), cap('dim', { setable: true, min: 0, max: 1, value: 0.5 })] });
  const devices = new Map(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id, i) => [id, lamp(id, i < 3)]));
  const tiles = [...devices.keys()].map((id) => ({ kind: 'light', id: `${id}:light`, deviceId: id, size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }) as const);
  expect(sectionCount(section('lights', tiles), (id) => devices.get(id), t)).toBe('3 aan');
  const allOff = new Map([...devices].map(([id]) => [id, lamp(id, false)]));
  expect(sectionCount(section('lights', tiles), (id) => allOff.get(id), t)).toBe('Alles uit');
  expect(sectionCount(section('climate'), () => undefined, t)).toBe('');
  expect(sectionCount(section('lights', tiles), () => undefined, t)).toBe('Alles uit');
});

const devicesOf = (...all: Device[]) => { const map = new Map(all.map((one) => [one.id, one])); return (id: string) => map.get(id); };
const lampOf = (id: string, on: boolean, partial: Partial<Device> = {}) =>
  device({ id, deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: on }), cap('dim', { setable: true, min: 0, max: 1, value: 0.5 })], ...partial });
const plugOf = (id: string, on: boolean) => device({ id, deviceClass: 'socket', caps: [cap('onoff', { type: 'boolean', setable: true, value: on })] });
const smoke = (id: string, alarm: boolean) => device({ id, deviceClass: 'sensor', caps: [cap('alarm_smoke', { type: 'boolean', value: alarm })] });
/** The tile a device gets by itself, with the id of the device. */
const tileOf = (one: Device): TileSpec => ({ ...tilesFor(one)[0]!, id: one.id });

test('a title counts the lamps and switches of its section, the same as what stands beside it', () => {
  const devices = [lampOf('a', true), lampOf('b', false), plugOf('c', true), lampOf('d', true, { available: false }), smoke('s', true)];
  const get = devicesOf(...devices);
  const all = section('lights', [...devices.map(tileOf), { kind: 'widget', id: 'w', size: 'single', widget: 'clock', settings: {} }]);
  expect(all.tiles.map((tile) => tile.kind)).toEqual(['light', 'light', 'switch', 'light', 'generic', 'widget']);
  expect(sectionCounts(all, get, t)).toEqual({ on: 2, count: 4, alarm: 1 });
  expect(sectionCount(all, get, t)).toBe('2 aan');
  // that of a room says the temperature there, and its title still counts the lamps
  expect(sectionCounts({ ...all, zone: 'z' }, get, t)).toEqual({ on: 2, count: 4, alarm: 1 });
});

test('without a lamp or switch a title counts every tile of a device', () => {
  const devices = [device({ id: 'fan', deviceClass: 'fan', caps: [cap('onoff', { type: 'boolean', setable: true, value: true }), cap('fan_speed', { setable: true, min: 0, max: 1, value: 0.5 })] }), smoke('s', true), smoke('q', false)];
  const get = devicesOf(...devices);
  const tiles: TileSpec[] = [...devices.map(tileOf), tileOf(smoke('gone', true)), { kind: 'flow', id: 'fl', flowId: 'x', flowKind: 'flow', size: 'single' }];
  expect(tiles[0]!.kind).toBe('fan');
  expect(sectionCounts(section('security', tiles), get, t)).toEqual({ on: 1, count: 4, alarm: 1 });
  expect(sectionCounts(section('flows', []), get, t)).toEqual({ on: 0, count: 0, alarm: 0 });
});

test('a value past a limit for an alarm counts as one too, once per tile', () => {
  const devices = [smoke('s', true), smoke('q', false), smoke('r', false)];
  expect(sectionCounts(section('security', devices.map(tileOf)), devicesOf(...devices), t, (id) => id !== 'r')).toEqual({ on: 0, count: 3, alarm: 2 });
});

test('every kind of section has its icon', () => {
  expect(SECTION_ORDER.map(sectionIcon)).toEqual(['lightbulb', 'power', 'thermostat', 'blinds', 'speaker', 'local_laundry_service', 'ev_station', 'water_drop', 'videocam', 'shield', 'category', 'play_circle']);
});

test('heightOf accounts for multi-row tiles', async () => {
  const { heightOf } = await import('../../../src/ui/model/layout');
  const oneRow = section('cameras', [{ kind: 'camera', id: 'c1', deviceId: 'cam1', size: 'wide', rows: 1 }]);
  const twoRows = section('cameras', [{ kind: 'camera', id: 'c1', deviceId: 'cam1', size: 'wide', rows: 2 }]);
  expect(heightOf(twoRows, 'right')).toBeGreaterThan(heightOf(oneRow, 'right'));
});
