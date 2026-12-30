import { expect, test } from 'vitest';
import type { DeviceTileSpec } from '../../src/dashboard/types';
import { createTranslate, t } from '../../src/i18n';
import { pastLimits, type TileSmart, type Watch } from '../../src/smart/clock';
import { limitNotes } from '../../src/smart/past';
import { cap, device } from '../helpers/build';

const freezer = device({ id: 'fr', name: 'Vriezer', caps: [cap('measure_temperature', { title: 'Temperatuur', units: '°C', value: -8 })] });
const air = device({ id: 'air', name: 'Lucht', caps: [cap('measure_co2', { title: 'CO₂', units: 'ppm', value: 1500 }), cap('measure_humidity', { title: 'Vocht', units: '%', value: 0.5, min: 0, max: 1 })] });
const water = device({ id: 'w', name: 'Water', caps: [cap('tank_level', { units: '%', value: 12 })] });

const sensor: DeviceTileSpec = { kind: 'sensor', id: 's-1', deviceId: 'fr', size: 'single', capabilityId: 'measure_temperature', showCapabilityTitle: false, limits: { measure_temperature: { warn: { above: -15 }, alarm: { above: -12 } } } };
const again: DeviceTileSpec = { ...sensor, id: 's-2', label: 'Diepvries', limits: { measure_temperature: { warn: { above: -15 } } } };
const multi: DeviceTileSpec = { kind: 'multi', id: 'm-1', deviceId: 'air', size: 'wide', capabilityIds: ['measure_co2', 'measure_humidity'], limits: { measure_co2: { warn: { above: 1000 } } } };
const tank: DeviceTileSpec = { kind: 'tank', id: 'k-1', deviceId: 'w', size: 'single', levelCapabilityId: 'tank_level', volumeCapabilityId: null, capacityCapabilityId: null, limits: { level: { warn: { below: 30 } } } };

const smart = (levels: Record<string, 'warn' | 'alarm' | null>): TileSmart => ({ hidden: false, elsewhere: false, level: null, levels });

test('the values past a limit now, of every tile that is watched, as the clock coloured them', () => {
  const watch: Watch = { tiles: [{ spec: sensor, sectionId: 'a' }, { spec: multi, sectionId: 'a' }, { spec: tank, sectionId: 'b' }], sections: [] };
  const tiles = new Map([['s-1', smart({ measure_temperature: 'alarm' })], ['m-1', smart({ measure_co2: 'warn', measure_humidity: null })], ['k-1', smart({ level: null })]]);
  expect(pastLimits(watch, tiles).map((p) => [p.spec.id, p.key, p.level])).toEqual([['s-1', 'measure_temperature', 'alarm'], ['m-1', 'measure_co2', 'warn']]);
});

test('one note per value, the worst of the tiles that show it, with the name of the first tile', () => {
  const notes = limitNotes([
    { spec: again, key: 'measure_temperature', level: 'warn' }, { spec: sensor, key: 'measure_temperature', level: 'alarm' },
    { spec: multi, key: 'measure_co2', level: 'warn' }, { spec: tank, key: 'level', level: 'warn' },
  ], { fr: freezer, air, w: water }, t);
  expect(notes.map((n) => [n.id, n.level, n.name, n.what, n.full])).toEqual([
    ['limit:fr/measure_temperature', 'alarm', 'Diepvries', 'boven -12 °C', 'Temperatuur boven -12 °C'],
    ['limit:air/measure_co2', 'warn', 'Lucht', 'CO₂ boven 1.000 ppm', 'CO₂ boven 1.000 ppm'],
    ['limit:w/level', 'warn', 'Water', 'onder 30%', 'Niveau onder 30%'],
  ]);
  expect(notes.map((n) => n.deviceId)).toEqual(['fr', 'air', 'w']);
  expect(limitNotes([{ spec: tank, key: 'level', level: 'warn' }], { w: water }, createTranslate('en'))[0]!.full).toBe('Level below 30%');
});

test('a device that is gone gives no note', () => {
  expect(limitNotes([{ spec: sensor, key: 'measure_temperature', level: 'alarm' }], {}, t)).toEqual([]);
});
