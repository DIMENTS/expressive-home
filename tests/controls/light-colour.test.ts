import { describe, expect, it } from 'vitest';
import { lampLight } from '../../src/controls/light-colour';
import type { TileSpec } from '../../src/dashboard/types';
import type { Capability, CapabilityValue } from '../../src/homey/types';
import { cap, device } from '../helpers/build';

type LightSpec = Extract<TileSpec, { kind: 'light' }>;
const spec = (partial: Partial<LightSpec> = {}): LightSpec =>
  ({ kind: 'light', id: 't', deviceId: 'lamp', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim', ...partial });

const TYPES: Partial<Record<string, Capability['type']>> = { onoff: 'boolean', light_mode: 'enum' };
/** A lamp with these values; what is not said, it does not have. */
const lamp = (values: Record<string, CapabilityValue>, partial: Partial<Capability> = {}) =>
  device({ id: 'lamp', deviceClass: 'light', caps: Object.entries(values).map(([id, value]) => cap(id, { type: TYPES[id.split('.')[0]!] ?? 'number', min: 0, max: 1, setable: true, value, ...partial })) });
const colourOf = (values: Record<string, CapabilityValue>) => lampLight(lamp({ onoff: true, dim: 1, ...values }), spec()).colour;

const WARM = { kind: 'white', warmth: 1 };

describe('the colour of a lamp', () => {
  const both = { light_hue: 0.6, light_saturation: 0.8, light_temperature: 0.25 };

  it('is its hue while its mode says colour, and its temperature while that says temperature', () => {
    expect(colourOf({ ...both, light_mode: 'color' })).toEqual({ kind: 'colour', hue: 0.6, saturation: 0.8 });
    expect(colourOf({ ...both, light_mode: 'temperature' })).toEqual({ kind: 'white', warmth: 0.25 });
  });

  it('is its hue without a mode, as long as it is saturated at all', () => {
    expect(colourOf(both)).toEqual({ kind: 'colour', hue: 0.6, saturation: 0.8 });
    expect(colourOf({ ...both, light_saturation: 0 })).toEqual({ kind: 'white', warmth: 0.25 });
    expect(colourOf({ light_hue: 0.6 })).toEqual(WARM);
    // red is the hue 0
    expect(colourOf({ light_hue: 0, light_saturation: 1 })).toEqual({ kind: 'colour', hue: 0, saturation: 1 });
  });

  it('is its temperature when it has nothing else, and warm white without that', () => {
    expect(colourOf({ light_temperature: 0 })).toEqual({ kind: 'white', warmth: 0 });
    expect(colourOf({})).toEqual(WARM);
  });

  it('takes a value that is not there yet as not known', () => {
    expect(colourOf({ ...both, light_mode: null })).toEqual({ kind: 'colour', hue: 0.6, saturation: 0.8 });
    expect(colourOf({ ...both, light_hue: null })).toEqual({ kind: 'white', warmth: 0.25 });
    expect(colourOf({ ...both, light_saturation: null })).toEqual({ kind: 'white', warmth: 0.25 });
    expect(colourOf({ light_temperature: null })).toEqual(WARM);
    expect(colourOf({ ...both, light_mode: 'temperature', light_temperature: null })).toEqual(WARM);
    // the lamp says it shows a colour: how full is then the only thing not known
    expect(colourOf({ ...both, light_mode: 'color', light_saturation: null })).toEqual({ kind: 'colour', hue: 0.6, saturation: 1 });
    expect(colourOf({ ...both, light_mode: 'color', light_hue: null })).toEqual({ kind: 'white', warmth: 0.25 });
  });

  it('counts in the range of the lamp itself', () => {
    const hundred = lamp({ onoff: true, light_hue: 60, light_saturation: 80 }, { max: 100 });
    expect(lampLight(hundred, spec()).colour).toEqual({ kind: 'colour', hue: 0.6, saturation: 0.8 });
  });

  it('is there for a lamp that is off too', () => {
    expect(lampLight(lamp({ onoff: false, dim: 0.5, ...both }), spec()).colour).toEqual({ kind: 'colour', hue: 0.6, saturation: 0.8 });
  });
});

describe('how strong a lamp shines', () => {
  const strength = (values: Record<string, CapabilityValue>, partial: Partial<LightSpec> = {}) => {
    const { on, strength: much } = lampLight(lamp(values), spec(partial));
    return { on, much: Math.round(much * 1000) / 1000 };
  };

  it('is the root of how bright it is, so that a little still shows', () => {
    expect(strength({ onoff: true, dim: 0 })).toEqual({ on: true, much: 0 });
    expect(strength({ onoff: true, dim: 0.03 })).toEqual({ on: true, much: 0.173 });
    expect(strength({ onoff: true, dim: 0.25 })).toEqual({ on: true, much: 0.5 });
    expect(strength({ onoff: true, dim: 1 })).toEqual({ on: true, much: 1 });
  });

  it('is nothing while it is off, however far it was dimmed', () => {
    expect(strength({ onoff: false, dim: 0.8 })).toEqual({ on: false, much: 0 });
    expect(strength({ onoff: null, dim: 0.8 })).toEqual({ on: false, much: 0 });
  });

  it('is all of it when it is on and does not say how bright', () => {
    expect(strength({ onoff: true })).toEqual({ on: true, much: 1 });
    expect(strength({ onoff: true, dim: null })).toEqual({ on: true, much: 1 });
  });

  it('goes by the dimming alone when the lamp has no switch, with the words of its tile', () => {
    const plain = { onoffCapabilityId: null };
    expect(strength({ dim: 0.25 }, plain)).toEqual({ on: true, much: 0.5 });
    expect(strength({ dim: 0 }, plain)).toEqual({ on: false, much: 0 });
    expect(strength({ dim: null }, plain)).toEqual({ on: false, much: 0 });
    // 0 percent is off there
    expect(strength({ dim: 0.004 }, plain)).toEqual({ on: false, much: 0 });
  });
});

describe('a lamp with channels of its own', () => {
  const channels = { onoff: false, dim: 0.1, light_hue: 0.1, light_saturation: 1, 'onoff.2': true, 'dim.2': 0.25 };
  const second = spec({ onoffCapabilityId: 'onoff.2', dimCapabilityId: 'dim.2' });

  it('reads what its tile stands for', () => {
    expect(lampLight(lamp(channels), second)).toEqual({ on: true, colour: { kind: 'colour', hue: 0.1, saturation: 1 }, strength: 0.5 });
    expect(lampLight(lamp(channels), spec())).toEqual({ on: false, colour: { kind: 'colour', hue: 0.1, saturation: 1 }, strength: 0 });
  });

  it('has the colour of its own channel when that has one, and nothing of another', () => {
    const own = lamp({ ...channels, light_mode: 'color', 'light_temperature.2': 0.3 });
    expect(lampLight(own, second).colour).toEqual({ kind: 'white', warmth: 0.3 });
    expect(lampLight(own, spec()).colour).toEqual({ kind: 'colour', hue: 0.1, saturation: 1 });
  });
});
