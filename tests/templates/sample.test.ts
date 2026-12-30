import { describe, expect, test, vi } from 'vitest';
import { isDeviceTile, type DeviceTileSpec } from '../../src/dashboard/types';
import type { CapabilityValue, Device } from '../../src/homey/types';
import { createTranslate, t } from '../../src/i18n';
import { inState, sampleFor, type PreviewState } from '../../src/templates/sample';
import { TEMPLATE_KINDS, type TemplateKind } from '../../src/templates/types';
import { tileView, type TileState } from '../../src/ui/model/tile-view';
import { cap, device } from '../helpers/build';
import { TILE_KINDS, tileOf } from '../helpers/every-tile';

const en = createTranslate('en');
const stateOf = (spec: DeviceTileSpec, own: Device): TileState => tileView(spec, own, t).state;
const KINDS = TEMPLATE_KINDS.filter((kind) => kind !== 'flow');

/** What the example of every kind can be: what only measures is never on or off, and a fridge or a sensor of movement is never off. */
const CAN: Readonly<Partial<Record<TemplateKind, readonly [on: TileState, off: TileState]>>> = {
  sensor: ['neutral', 'neutral'], multi: ['neutral', 'neutral'], tank: ['neutral', 'neutral'], button: ['neutral', 'neutral'], fridge: ['on', 'neutral'], generic: ['on', 'neutral'],
};

describe('an example of every kind', () => {
  test.each(KINDS)('there is one of a %s', (kind) => {
    const sample = sampleFor(kind, t);
    if (!('device' in sample)) throw new Error('no device');
    expect(sample.spec.kind).toBe(kind);
    expect(sample.spec.deviceId).toBe(sample.device.id);
    expect(sample.device.available).toBe(true);
    const view = tileView(sample.spec, sample.device, t);
    expect(view.stateText || view.value?.text || view.cells.map(({ value }) => value.text).join()).not.toBe('');
  });

  test('its names are in the language of who writes', () => {
    const names = (translate: typeof t) => TEMPLATE_KINDS.map((kind) => { const sample = sampleFor(kind, translate); return 'device' in sample ? sample.device.name : sample.flow.name; });
    expect(names(t)).toEqual(expect.arrayContaining(['Vloerverwarming', 'Regenton', 'Goedemorgen']));
    expect(names(en)).toEqual(expect.arrayContaining(['Underfloor heating', 'Rain barrel', 'Good morning']));
    // an oven is one in both
    expect(names(t).filter((name) => names(en).includes(name))).toEqual(['Oven']);
  });

  test('of a flow it is a flow, and for any kind of tile a lamp', () => {
    expect(sampleFor('flow', t)).toMatchObject({ spec: { kind: 'flow', flowId: 'flow-0' }, flow: { id: 'flow-0', startable: true } });
    expect(sampleFor('any', t)).toMatchObject({ spec: { kind: 'light' }, device: { deviceClass: 'light' } });
  });

  test('each is a copy of its own', () => {
    vi.useFakeTimers({ now: new Date('2026-06-01T12:00:00Z') });
    const [one, other] = [sampleFor('light', t), sampleFor('light', t)];
    vi.useRealTimers();
    expect(one).toEqual(other);
    expect('device' in one && 'device' in other && one.device !== other.device).toBe(true);
  });
});

describe('a device as if it were', () => {
  test.each(KINDS)('on, off and not reachable: %s', (kind) => {
    const sample = sampleFor(kind, t);
    if (!('device' in sample)) throw new Error('no device');
    const { device: own, spec } = sample;
    const before = structuredClone(own);
    const [on, off] = CAN[kind] ?? ['on', 'off'];
    expect(['on', 'off', 'unavailable'].map((state) => stateOf(spec, inState(own, spec, state as PreviewState)))).toEqual([on, off, 'unavailable']);
    // from the other one too, and back from not reachable
    expect(stateOf(spec, inState(inState(own, spec, 'off'), spec, 'on'))).toBe(on);
    expect(stateOf(spec, inState(inState(own, spec, 'on'), spec, 'off'))).toBe(off);
    expect(stateOf(spec, inState(inState(own, spec, 'unavailable'), spec, 'on'))).toBe(on);
    expect(own).toEqual(before);
  });

  test.each(TILE_KINDS.filter((kind) => !['camera', 'flow', 'widget'].includes(kind)))('another %s stays as it is where it cannot be so', (kind) => {
    const { device: own, spec } = tileOf(kind);
    if (!own || !isDeviceTile(spec)) throw new Error('no device');
    const before = structuredClone(own);
    for (const state of ['on', 'off'] as const) {
      const now = inState(own, spec, state);
      const said = stateOf(spec, now);
      if (said === state) continue;
      // at rest is the nearest it knows, and else it is what it was
      expect(state === 'off' && said === 'neutral' ? true : now === own).toBe(true);
    }
    expect(own).toEqual(before);
  });

  test('a sensor knows no off, and a device that is so already is itself', () => {
    const { device: weather, spec } = tileOf('sensor');
    if (!weather || !isDeviceTile(spec)) throw new Error('no device');
    expect([inState(weather, spec, 'on'), inState(weather, spec, 'off')]).toEqual([weather, weather]);
    expect(inState(weather, spec, 'off')).toBe(weather);
    expect(inState(weather, spec, 'unavailable')).toMatchObject({ available: false, capabilities: weather.capabilities });
    const { device: lamp, spec: light } = tileOf('light');
    expect(inState(lamp!, light as DeviceTileSpec, 'on')).toBe(lamp);
  });

  const only = (deviceClass: string, ...caps: Parameters<typeof cap>[]) => device({ deviceClass, caps: caps.map(([id, more]) => cap(id, more)) });
  const values = (own: Device): CapabilityValue[] => own.capabilityOrder.map((id) => own.capabilities[id]!.value);
  const of = (kind: string, own: Device, more: Record<string, unknown> = {}): DeviceTileSpec => ({ kind, id: 'x', deviceId: own.id, size: 'single', ...more }) as DeviceTileSpec;

  test('a lamp that is on gives light, also one that only dims', () => {
    const lamp = only('light', ['onoff', { type: 'boolean', setable: true, value: false }], ['dim', { setable: true, min: 0, max: 1, value: 0 }]);
    const spec = of('light', lamp, { onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' });
    expect(values(inState(lamp, spec, 'on'))).toEqual([true, 1]);
    const dims = only('light', ['dim', { setable: true, min: 0, max: 1, value: 0.4 }]);
    const alone = of('light', dims, { onoffCapabilityId: null, dimCapabilityId: 'dim' });
    expect(inState(dims, alone, 'on')).toBe(dims);
    expect(values(inState(dims, alone, 'off'))).toEqual([0]);
  });

  test('a thermostat without a switch rests, and one that cools has it warm', () => {
    const valve = only('thermostat', ['target_temperature', { setable: true, value: 21 }], ['measure_temperature', { value: 18 }]);
    expect(stateOf(of('climate', valve), valve)).toBe('on');
    expect(values(inState(valve, of('climate', valve), 'off'))).toEqual([21, 21]);
    const options = ['off', 'cool'].map((id) => ({ id, title: id }));
    const airco = only('airconditioning', ['target_temperature', { setable: true, value: 21 }], ['measure_temperature', { value: 18 }], ['thermostat_mode', { type: 'enum', setable: true, value: 'off', options }]);
    const cools = inState(airco, of('climate', airco), 'on');
    expect(cools.capabilities.thermostat_mode!.value).toBe('cool');
    expect(cools.capabilities.measure_temperature!.value).toBeGreaterThan(21);
  });

  test('a speaker that only plays stands still when it is off', () => {
    const speaker = only('speaker', ['speaker_playing', { type: 'boolean', setable: true, value: true }]);
    expect(values(inState(speaker, of('media', speaker), 'off'))).toEqual([false]);
  });

  test('an alarm that somebody raised is not there in another state', () => {
    const lock = only('lock', ['locked', { type: 'boolean', setable: true, value: true }], ['alarm_tamper', { type: 'boolean', value: true }]);
    const spec = of('guard', lock);
    expect(stateOf(spec, lock)).toBe('danger');
    expect(values(inState(lock, spec, 'on'))).toEqual([false, false]);
    expect(values(inState(lock, spec, 'off'))).toEqual([true, false]);
    // and what has nothing else to say keeps it
    const smoke = only('sensor', ['alarm_smoke', { type: 'boolean', value: true }]);
    expect(stateOf(of('generic', smoke, { capabilityId: 'alarm_smoke' }), smoke)).toBe('danger');
    expect(values(inState(smoke, of('generic', smoke, { capabilityId: 'alarm_smoke' }), 'off'))).toEqual([false]);
    expect(inState(smoke, of('generic', smoke, { capabilityId: 'alarm_smoke' }), 'on')).toBe(smoke);
  });
});
