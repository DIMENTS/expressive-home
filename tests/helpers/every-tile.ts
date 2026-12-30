import type { TileSpec } from '../../src/dashboard/types';
import type { Device } from '../../src/homey/types';
import { cap, device } from './build';
import { cameras } from './cameras';
import { appliances, cars, chargers, cookers, covers, fans, fridges, guards, heating, humidifiers, media, mowers, vacuums } from './devices';

/** What a tile of a kind needs beside what every tile has, and a device it shows something of. */
interface OfKind { device: Device | null; spec: Record<string, unknown> }

const lamp = device({ id: 'lamp', name: 'Leeslamp', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: true }), cap('dim', { setable: true, min: 0, max: 1, value: 0.6, units: '%' })] });
const plug = device({ id: 'plug', name: 'Stekker', deviceClass: 'socket', caps: [cap('onoff', { type: 'boolean', setable: true, value: false }), cap('measure_power', { value: 45, units: 'W' })] });
const weather = device({ id: 'weather', name: 'Buiten', deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 11.4, units: '°C' }), cap('measure_humidity', { value: 61, units: '%' }), cap('measure_pressure', { value: 1013, units: 'hPa' })] });
const water = device({ id: 'water', name: 'Schoon water', caps: [cap('tank_level', { value: 64, units: '%' }), cap('measure_content_volume', { value: 58, units: 'L' }), cap('tank_capacity', { value: 90, units: 'L' })] });
const bell = device({ id: 'bell', name: 'Gong', deviceClass: 'button', caps: [cap('button', { type: 'boolean', getable: false, setable: true })] });
const pump = device({ id: 'pumpmode', name: 'Pomp', caps: [cap('pump_mode', { type: 'enum', value: 'eco', options: [{ id: 'eco', title: 'Zuinig' }, { id: 'boost', title: 'Snel' }] })] });

const of = (own: Device | null, spec: Record<string, unknown> = {}): OfKind => ({ device: own, spec });

/** One of every kind; the type keeps the list whole. */
const KINDS: Record<TileSpec['kind'], OfKind> = {
  light: of(lamp, { onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }),
  switch: of(plug, { onoffCapabilityId: 'onoff', detailCapabilityId: 'measure_power' }),
  sensor: of(weather, { capabilityId: 'measure_temperature', showCapabilityTitle: false }),
  multi: of(weather, { capabilityIds: ['measure_temperature', 'measure_humidity', 'measure_pressure'] }),
  tank: of(water, { levelCapabilityId: 'tank_level', volumeCapabilityId: 'measure_content_volume', capacityCapabilityId: 'tank_capacity' }),
  button: of(bell, { capabilityId: 'button' }),
  generic: of(pump, { capabilityId: 'pump_mode' }),
  climate: of(heating.oddModes), cover: of(covers.both), media: of(media.full), guard: of(guards.alarm), fan: of(fans.standing), vacuum: of(vacuums.full), appliance: of(appliances.washer),
  charger: of(chargers.full), car: of(cars.tesla), mower: of(mowers.full), fridge: of(fridges.plain), cooking: of(cookers.oven), humidity: of(humidifiers.dry), camera: of(cameras.mains()),
  flow: of(null, { flowId: 'flow', flowKind: 'flow' }), widget: of(null, { widget: 'clock', settings: {} }),
};

export type TileKind = TileSpec['kind'];
export interface TileCase { kind: TileKind; device: Device | null; spec: TileSpec }

export const TILE_KINDS = Object.keys(KINDS) as TileKind[];

/** A tile of a kind with its device, each a copy of its own; `extra` goes over what every tile has. */
export function tileOf(kind: TileKind, extra: Partial<TileSpec> = {}): TileCase {
  const { device: own, spec } = KINDS[kind];
  return {
    kind, device: structuredClone(own),
    spec: { kind, id: `t-${kind}`, size: kind === 'multi' ? 'wide' : 'single', ...(own ? { deviceId: own.id } : {}), ...structuredClone(spec), ...extra } as TileSpec,
  };
}

export const everyTile = (extra: Partial<TileSpec> = {}): TileCase[] => TILE_KINDS.map((kind) => tileOf(kind, extra));
