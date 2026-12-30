import type { TileSpec } from '../dashboard/types';
import type { Capability, Device } from '../homey/types';
import { fraction, words, yesNo } from './find';

/** What a lamp gives, in numbers: `hue` and `saturation` 0 to 1, `warmth` from 0, cool, to 1, warm. */
export type LampColour = { kind: 'colour'; hue: number; saturation: number } | { kind: 'white'; warmth: number };
/** `strength` 0 to 1: the root of how bright it is, so that 3 percent still shows; 0 at 0 percent and while it is off. */
export interface LampLight { on: boolean; colour: LampColour; strength: number }

/** Of a lamp that does not say how warm it is. */
const WARM = 1;
const COLOUR_CAPABILITIES = ['light_mode', 'light_hue', 'light_saturation', 'light_temperature'] as const;

const capOf = (device: Device, id: string): Capability | undefined => (Object.hasOwn(device.capabilities, id) ? device.capabilities[id] : undefined);

function colourOf(device: Device, dimCapabilityId: string): LampColour {
  // a lamp with more channels ("dim.2") can have a colour for each of them; without one it is that of the whole lamp
  const channel = dimCapabilityId.includes('.') ? dimCapabilityId.slice(dimCapabilityId.indexOf('.')) : '';
  const own = COLOUR_CAPABILITIES.some((id) => capOf(device, id + channel)) ? channel : '';
  const read = (id: (typeof COLOUR_CAPABILITIES)[number]): Capability | undefined => capOf(device, id + own);

  const mode = words(read('light_mode'));
  const hue = mode === 'temperature' ? null : fraction(read('light_hue'));
  const saturation = fraction(read('light_saturation')) ?? (mode === 'color' ? 1 : 0);
  if (hue !== null && (mode === 'color' || saturation > 0)) return { kind: 'colour', hue, saturation };
  return { kind: 'white', warmth: fraction(read('light_temperature')) ?? WARM };
}

/** What shines on the place of a lamp: its own colour, as far as it tells. */
export function lampLight(device: Device, spec: Extract<TileSpec, { kind: 'light' }>): LampLight {
  const bright = fraction(capOf(device, spec.dimCapabilityId));
  // without a switch it is on as soon as it is not at 0 percent, as its tile says
  const on = spec.onoffCapabilityId === null ? Math.round((bright ?? 0) * 100) > 0 : yesNo(capOf(device, spec.onoffCapabilityId)) === true;
  return { on, colour: colourOf(device, spec.dimCapabilityId), strength: on ? Math.sqrt(bright ?? 1) : 0 };
}
