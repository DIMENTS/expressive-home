import { expect, test } from 'vitest';
import type { DeviceTileSpec, HouseKind } from '../../../src/dashboard/types';
import type { Device } from '../../../src/homey/types';
import { createTranslate } from '../../../src/i18n';
import { dangerQuestion } from '../../../src/ui/model/guard-view';
import { tileView } from '../../../src/ui/model/tile-view';
import { cookers, fridges, hoods, humidifiers, mowers } from '../../helpers/devices';

// What the tiles of a lawnmower, a fridge, an oven or a cooktop, a (de)humidifier and a range hood say, and when they are in colour.

const [nl, en] = [createTranslate('nl'), createTranslate('en')];
const spec = (kind: HouseKind, d: Device): DeviceTileSpec => ({ kind, id: 't', deviceId: d.id, size: 'single' });
const withValue = (d: Device, id: string, value: unknown): Device => ({ ...d, capabilities: { ...d.capabilities, [id]: { ...d.capabilities[id]!, value: value as never } } });

test.each<[HouseKind, Device, string, string, string]>([
  ['mower', mowers.full, 'In het laadstation · 100%', 'Docked · 100%', 'off'],
  ['mower', mowers.other, 'Maait · 64%', 'Mowing · 64%', 'on'],
  ['mower', mowers.stuck, 'Zit vast · 40%', 'Stuck · 40%', 'off'],
  ['mower', withValue(mowers.full, 'mower_state', 'paused'), 'Gepauzeerd · 100%', 'Paused · 100%', 'off'],
  ['cooking', cookers.oven, 'Opwarmen · 142° → 180° · nog 25 min', 'Heating up · 142° → 180° · 25 min left', 'on'],
  ['cooking', withValue(cookers.oven, 'measure_temperature', 178), 'Aan · 180° · nog 25 min', 'On · 180° · 25 min left', 'on'],
  ['cooking', cookers.ovenOff, 'Uit', 'Off', 'off'],
  ['cooking', cookers.zones, '2 zones aan · 2,1 kW', '2 zones on · 2.1 kW', 'on'],
  ['cooking', cookers.plain, 'Uit', 'Off', 'off'],
  ['fridge', fridges.plain, '4,2°', '4.2°', 'neutral'],
  ['fridge', fridges.combi, 'Deur open · 6,1° · vriezer -17,6°', 'Door open · 6.1° · freezer -17.6°', 'on'],
  ['fridge', fridges.freezer, '-19°', '-19°', 'neutral'],
  ['humidity', humidifiers.dry, 'Droogt · 58% · naar 50%', 'Drying · 58% · to 50%', 'on'],
  ['humidity', withValue(humidifiers.dry, 'measure_humidity', 51), 'Aan · 51%', 'On · 51%', 'on'],
  ['humidity', humidifiers.wet, 'Waterbak leeg · 38%', 'Tank empty · 38%', 'off'],
  ['humidity', withValue(humidifiers.wet, 'alarm_tank_empty', false), 'Uit · 38%', 'Off · 38%', 'off'],
  ['fan', hoods.full, 'Aan · 50% · licht aan · filter vervangen', 'On · 50% · light on · filter due', 'on'],
  ['fan', hoods.light, 'Uit', 'Off', 'off'],
])('%s %# says what it does, in both languages, and is in colour when something happens', (kind, d, dutch, english, state) => {
  expect([tileView(spec(kind, d), d, nl).stateText, tileView(spec(kind, d), d, en).stateText, tileView(spec(kind, d), d, nl).state]).toEqual([dutch, english, state]);
});

test('the icons: grass, an oven, a cooktop, a fridge whose door is open, drying and wetting, a hood', () => {
  const icon = (kind: HouseKind, d: Device) => tileView(spec(kind, d), d, nl).icon;
  expect([icon('mower', mowers.full), icon('cooking', cookers.oven), icon('cooking', cookers.zones), icon('cooking', cookers.microwave)]).toEqual(['grass', 'oven_gen', 'skillet_cooktop', 'microwave']);
  expect([icon('fridge', fridges.plain), icon('fridge', fridges.combi), icon('humidity', humidifiers.dry), icon('humidity', humidifiers.wet), icon('fan', hoods.full)])
    .toEqual(['kitchen', 'door_open', 'humidity_low', 'humidity_high', 'range_hood']);
});

test('switching on what heats food, and starting a lawnmower, ask a question of their own', () => {
  expect(dangerQuestion(cookers.ovenOff, 'onoff', true, nl)).toEqual({ heading: 'Oven aanzetten?', text: 'Hij wordt warm, ook als er niemand in de keuken is. Houd de knop vast om dit voortaan zonder vraag te doen.', ok: 'Aanzetten' });
  expect(dangerQuestion(cookers.zones, 'onoff.zone3', true, en).heading).toBe('Switch Kookplaat on?');
  expect(dangerQuestion(mowers.full, 'mower_state', 'mowing', nl)).toEqual({ heading: 'Grasmaaier starten?', text: 'Hij gaat maaien, ook als er iemand in de tuin is. Kijk eerst of de tuin vrij is.', ok: 'Starten' });
  expect(dangerQuestion(mowers.onoff, 'onoff', true, nl).heading).toBe('Maaier starten?');
});

test('the head of the household counts what is busy (mowing, an oven or a cooktop that is on) and an open fridge door', async () => {
  const { houseCount, countsSomething } = await import('../../../src/ui/model/layout');
  expect(houseCount([mowers.other, cookers.oven, cookers.zones, fridges.combi, cookers.ovenOff, fridges.plain], nl)).toBe('1 open · 3 bezig');
  expect(countsSomething({ id: 's', kind: 'household', titleKey: 'x', tiles: [{ kind: 'fridge', id: 'f', deviceId: 'koel', size: 'single' }] })).toBe(true);
});
