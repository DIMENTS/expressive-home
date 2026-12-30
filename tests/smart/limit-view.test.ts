import { expect, test } from 'vitest';
import type { DeviceTileSpec, Limits } from '../../src/dashboard/types';
import { t } from '../../src/i18n';
import type { TileSmart } from '../../src/smart/clock';
import { limitView } from '../../src/smart/limit-view';
import { tileView } from '../../src/ui/model/tile-view';
import { cap, device } from '../helpers/build';

const co2Limits: Limits = { measure_co2: { warn: { above: 1000 }, alarm: { above: 2000 } } };
const air = (value: number, extra = {}) => device({ id: 'air', name: 'Lucht', caps: [cap('measure_co2', { title: 'CO₂', units: 'ppm', value })], ...extra });
const sensor: DeviceTileSpec = { kind: 'sensor', id: 't-1', deviceId: 'air', size: 'single', capabilityId: 'measure_co2', showCapabilityTitle: false, limits: co2Limits };
const smart = (level: TileSmart['level'], levels: TileSmart['levels']): TileSmart => ({ hidden: false, elsewhere: false, level, levels });
const view = (spec: DeviceTileSpec, dev: ReturnType<typeof device>, s: TileSmart | undefined) => limitView(tileView(spec, dev, t), spec, dev, s, t);

test('a sensor past its attention limit is amber and says why, with the reason also for a screen reader', () => {
  const shown = view(sensor, air(1200), smart('warn', { measure_co2: 'warn' }));
  expect(shown.state).toBe('warn');
  expect(shown.limit).toEqual({ level: 'warn', text: 'CO₂ · boven 1.000 ppm', past: 'boven 1.000 ppm' });
  expect(shown.ariaLabel).toBe('Lucht, 1.200 ppm, let op, CO₂ · boven 1.000 ppm');
});

test('past its alarm limit it is red, as any alarm', () => {
  const shown = view(sensor, air(2500), smart('alarm', { measure_co2: 'alarm' }));
  expect(shown.state).toBe('danger');
  expect(shown.limit).toEqual({ level: 'alarm', text: 'CO₂ · boven 2.000 ppm', past: 'boven 2.000 ppm' });
  expect(shown.ariaLabel).toContain('alarm, CO₂ · boven 2.000 ppm');
});

test('without a colour, without the clock or on an unavailable device the tile is as it was', () => {
  const plain = tileView(sensor, air(900), t);
  expect(view(sensor, air(900), smart(null, { measure_co2: null }))).toEqual(plain);
  expect(view(sensor, air(1200), undefined)).toEqual(tileView(sensor, air(1200), t));
  const gone = air(1200, { available: false });
  expect(view(sensor, gone, smart('warn', { measure_co2: 'warn' }))).toEqual(tileView(sensor, gone, t));
});

test('a colour kept for a minute after the value came back names the limit it was past', () => {
  const both: DeviceTileSpec = { ...sensor, limits: { measure_co2: { warn: { above: 1000, below: 400 } } } };
  expect(view(both, air(950), smart('warn', { measure_co2: 'warn' })).limit?.text).toBe('CO₂ · boven 1.000 ppm');
  expect(view(both, air(450), smart('warn', { measure_co2: 'warn' })).limit?.text).toBe('CO₂ · onder 400 ppm');
});

test('a tank says its level', () => {
  const tank: DeviceTileSpec = { kind: 'tank', id: 't-2', deviceId: 'w', size: 'single', levelCapabilityId: null, volumeCapabilityId: 'volume', capacityCapabilityId: 'capacity', limits: { level: { warn: { below: 30 } } } };
  const water = device({ id: 'w', name: 'Water', caps: [cap('volume', { value: 20, units: 'L' }), cap('capacity', { value: 100, units: 'L' })] });
  const shown = view(tank, water, smart('warn', { level: 'warn' }));
  expect([shown.state, shown.limit]).toEqual(['warn', { level: 'warn', text: 'Niveau · onder 30%', past: 'onder 30%' }]);
});

test('three values: attention colours only its cell, an alarm the whole tile', () => {
  const caps = [cap('measure_co2', { title: 'CO₂', units: 'ppm', value: 1200 }), cap('measure_pm25', { title: 'PM2,5', units: 'µg/m³', value: 4 }), cap('measure_humidity', { title: 'Vocht', units: '%', value: 50 })];
  const meter = device({ id: 'air', name: 'Lucht', caps });
  const multi: DeviceTileSpec = { kind: 'multi', id: 't-3', deviceId: 'air', size: 'wide', capabilityIds: ['measure_co2', 'measure_pm25', 'measure_humidity'], limits: co2Limits };
  const warned = view(multi, meter, smart(null, { measure_co2: 'warn' }));
  expect(warned.state).toBe(tileView(multi, meter, t).state);
  expect(warned.limit).toBeUndefined();
  expect(warned.cells.map((cell) => cell.level ?? null)).toEqual(['warn', null, null]);
  expect(warned.ariaLabel).toContain('let op, CO₂ · boven 1.000 ppm');
  const alarmed = view(multi, meter, smart('alarm', { measure_co2: 'alarm' }));
  expect([alarmed.state, alarmed.limit?.level, alarmed.cells[0]!.level]).toEqual(['danger', 'alarm', 'alarm']);
});

test('a tile already red stays red, and its own words stay on it', () => {
  const own = { ...tileView(sensor, air(1200), t), state: 'danger' as const, stateText: 'Rook' };
  const shown = limitView(own, sensor, air(1200), smart('warn', { measure_co2: 'warn' }), t);
  expect([shown.state, shown.stateText, shown.limit]).toEqual(['danger', 'Rook', undefined]);
  expect(shown.ariaLabel).toContain('let op, CO₂ · boven 1.000 ppm');
});

test('the limit of a tank is written as numbers are here', () => {
  const tank: DeviceTileSpec = { kind: 'tank', id: 't-2', deviceId: 'w', size: 'single', levelCapabilityId: null, volumeCapabilityId: 'volume', capacityCapabilityId: 'capacity', limits: { level: { warn: { below: 12.5 } } } };
  const water = device({ id: 'w', name: 'Water', caps: [cap('volume', { value: 10, units: 'L' }), cap('capacity', { value: 100, units: 'L' })] });
  expect(view(tank, water, smart('warn', { level: 'warn' })).limit).toEqual({ level: 'warn', text: 'Niveau · onder 12,5%', past: 'onder 12,5%' });
});

test('a compact tank at a limit keeps how full it is, in the colour of the limit', async () => {
  await import('../../src/ui/tiles/index');
  const css = (customElements.get('mh-tank-tile') as unknown as { styles: { cssText?: string }[] }).styles.map((part) => part.cssText ?? '').join('\n').replace(/\s+/g, ' ');
  expect(css).toMatch(/:host\(\[density="compact"\]\[state="warn"\]\) \.tile \{ background: linear-gradient\(to right, var\(--tank-warn-track\) calc\(var\(--_level\) \* 1%\), var\(--tile-warn-bg\) 0\) !important;/);
  expect(css).toMatch(/:host\(\[density="compact"\]\[state="danger"\]\) \.tile \{ background: linear-gradient\(to right, var\(--tank-alert-track\) calc\(var\(--_level\) \* 1%\), var\(--tile-alert-bg\) 0\) !important;/);
});
