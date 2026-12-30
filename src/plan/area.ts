import { applianceOf } from '../controls/appliance';
import { cameraOf } from '../controls/camera';
import { carOf } from '../controls/car';
import { chargerOf } from '../controls/charger';
import { climateOf } from '../controls/climate';
import { cookingOf } from '../controls/cooking';
import { coverOf } from '../controls/cover';
import { fanOf } from '../controls/fan';
import { fridgeOf } from '../controls/fridge';
import { guardOf } from '../controls/guard';
import { humidityOf } from '../controls/humidity';
import type { LampLight } from '../controls/light-colour';
import { mediaOf } from '../controls/media';
import { mowerOf } from '../controls/mower';
import { vacuumOf } from '../controls/vacuum';
import type { TileSpec } from '../dashboard/types';
import { baseIdOf } from '../homey/map';
import type { Capability, Device } from '../homey/types';
import type { Translate } from '../i18n';
import { ALARM_ACTIVITY } from '../recognition/table';
import type { TileState } from '../ui/model/tile-view';
import { boxAround, within, type Size } from './geometry';
import { surfaceOf } from './pen';
import type { PlanFloor, PlanOutline, PlanPoint } from './types';
import { cornersOf, nearestWall, type Opening } from './walls';

// Areas of a floor plan that take the colour of a device. An area is stored as an outline of its own; whose it is, a room, a
// shape, a door or a window, is only known by that being the very same outline.

/** How deep the area of a door or a window is, across its wall. */
const DOOR_DEEP = 14;

/** One text for every way to write an outline down: wherever its corners begin, and whichever way round they go. */
export function outlineKey(outline: PlanOutline): string {
  if (!('points' in outline) && outline.round) return ['round', outline.x, outline.y, outline.w, outline.h, outline.round].join(' ');
  const corners = cornersOf(outline).map(String);
  const first = corners.reduce((a, b) => (b < a ? b : a));
  return [corners, [...corners].reverse()]
    .flatMap((round) => round.flatMap((corner, i) => (corner === first ? [[...round.slice(i), ...round.slice(0, i)].join(' ')] : [])))
    .reduce((a, b) => (b < a ? b : a));
}

/** A rectangle is the same as its four corners, unless those are rounded off. */
export const sameOutline = (a: PlanOutline, b: PlanOutline): boolean => outlineKey(a) === outlineKey(b);

/** A rectangle around it, cut off at the edges of its floor as it is when it is stored. */
export function doorArea({ x1, y1, x2, y2 }: Opening, { w, h }: Size): PlanOutline {
  const at = (x: number, y: number): PlanPoint => [Math.min(w, Math.max(0, Math.round(x))), Math.min(h, Math.max(0, Math.round(y)))];
  const long = Math.hypot(x2 - x1, y2 - y1);
  const [across, down] = [((y1 - y2) / long) * (DOOR_DEEP / 2), ((x2 - x1) / long) * (DOOR_DEEP / 2)];
  const points = [at(x1 - across, y1 - down), at(x2 - across, y2 - down), at(x2 + across, y2 + down), at(x1 + across, y1 + down)];
  return x1 !== x2 && y1 !== y2 ? { points } : boxAround({ points });
}

/**
 * What one device says of its area. `light`: of a lamp. `on`: on, open or busy, for what is no lamp; see `fillsNow`. `pulse`:
 * there is movement. `away`: it cannot be reached.
 */
export interface AreaSource { pointId: string; area: PlanOutline; light: LampLight | null; on: boolean; pulse: boolean; away: boolean; alarm: boolean }
/** What an area is filled with. `key`: the same for as long as its outline is. `light`: with `look: 'light'`. */
export interface AreaFill { key: string; area: PlanOutline; look: 'light' | 'on' | 'away'; light: LampLight | null; pulse: boolean }

/**
 * One fill for every outline that has something to show, in the order of the devices. Of more lamps the strongest, of two as
 * strong the first. An alarm fills nothing: an area never says that in a colour, for the alarms are in a layer of their own.
 */
export function areaFills(sources: readonly AreaSource[]): AreaFill[] {
  const areas = new Map<string, AreaSource[]>();
  for (const source of sources.filter(({ alarm }) => !alarm)) {
    const key = outlineKey(source.area);
    const others = areas.get(key);
    if (others) others.push(source);
    else areas.set(key, [source]);
  }
  return [...areas].flatMap(([key, all]): AreaFill[] => {
    const here = all.filter(({ away }) => !away);
    const light = here.reduce<LampLight | null>((best, { light: lamp }) => (lamp?.on && lamp.strength > (best?.strength ?? 0) ? lamp : best), null);
    const pulse = here.some((source) => source.pulse);
    const on = pulse || here.some((source) => !source.light && source.on);
    const look = light ? 'light' : on ? 'on' : here.length < all.length ? 'away' : null;
    return look ? [{ key, area: all[0]!.area, look, light, pulse }] : [];
  });
}

/** What an area is most likely to be: the smallest room or shape around a point or, for what tells of an `opening`, the nearest door or window. */
export function areaAt(floor: PlanFloor, at: PlanPoint, opening: boolean): PlanOutline | null {
  if (opening) {
    const lines = floor.doors.map(({ id, x1, y1, x2, y2 }, side) => ({ of: { kind: 'shape' as const, id }, side, a: [x1, y1] as PlanPoint, b: [x2, y2] as PlanPoint }));
    const nearest = nearestWall(at, lines, Infinity);
    return nearest && doorArea(floor.doors[nearest.wall.side]!, floor);
  }
  const around = [...floor.rooms, ...floor.shapes].map(({ shape }) => shape).filter((shape) => within(shape, at));
  const sizes = around.map((shape) => surfaceOf(cornersOf(shape)));
  return around[sizes.indexOf(Math.min(...sizes))] ?? null;
}

/** Everything on a floor that can be an area, by what it is called; what has no name has a number of its own kind. */
export function areasOf(floor: PlanFloor, t: Translate): { key: string; name: string; area: PlanOutline }[] {
  const count = { door: 0, window: 0 };
  return [
    ...floor.rooms.map(({ id, name, shape }) => ({ key: id, name: name || t('rooms.unnamed'), area: shape })),
    ...floor.shapes.map(({ id, shape }, i) => ({ key: id, name: t('plan.shape.name', { n: i + 1 }), area: shape })),
    ...floor.doors.map((door) => ({ key: door.id, name: t(`plan.${door.kind}.name`, { n: (count[door.kind] += 1) }), area: doorArea(door, floor) })),
  ];
}

/** The values that say by themselves that something is on, open or busy. One that only warns fills nothing: it is an alarm. */
const TELLS: readonly string[] = ['onoff', ...ALARM_ACTIVITY];
/** Tiles of what is only looked at or pressed. */
const NEVER_ON: readonly TileSpec['kind'][] = ['tank', 'button', 'flow', 'widget'];

/** The values a tile was made of that tell so; null for a tile that is not made of values. */
function tellingOf(spec: TileSpec): string[] | null {
  const ids = spec.kind === 'multi' ? spec.capabilityIds : spec.kind === 'sensor' || spec.kind === 'generic' ? [spec.capabilityId] : null;
  return ids && ids.filter((id): id is string => id !== null && TELLS.includes(baseIdOf(id)));
}

/** What of a device its tile goes by to say that it is on, open or busy, for a tile that is not made of values. */
function tellersOf(spec: TileSpec, device: Device): (Capability | null | undefined)[] {
  switch (spec.kind) {
    case 'light': return [device.capabilities[spec.onoffCapabilityId ?? spec.dimCapabilityId]];
    case 'switch': return [device.capabilities[spec.onoffCapabilityId]];
    case 'camera': return [cameraOf(device)?.motion];
    case 'cooking': { const cooking = cookingOf(device); return cooking ? [cooking.onoff, ...cooking.zones, cooking.operational] : []; }
    case 'cover': { const cover = coverOf(device); return [cover?.set, cover?.state, cover?.closed]; }
    case 'car': { const car = carOf(device); return [car?.charging, car?.lock]; }
    case 'charger': { const charger = chargerOf(device); return [charger?.state, charger?.charging ?? charger?.onoff]; }
    // when it cannot be read whether it is off, or what it is set to, it is never said to have anything to do
    case 'climate': { const climate = climateOf(device); return climate?.target.getable ? [climate.onoff ?? climate.mode ?? climate.target] : []; }
    case 'fan': { const fan = fanOf(device); return [fan?.onoff, fan?.mode, fan?.speed]; }
    case 'fridge': return [fridgeOf(device)?.door];
    case 'guard': return [guardOf(device)?.cap];
    case 'humidity': return [humidityOf(device)?.onoff];
    case 'media': { const media = mediaOf(device); return [media?.playing, media?.onoff]; }
    // that it is in its dock, or not, does not say that it is busy
    case 'mower': { const mower = mowerOf(device); return [mower?.state, mower?.onoff]; }
    case 'vacuum': { const vacuum = vacuumOf(device); return [vacuum?.state, vacuum?.onoff]; }
    // of one that can say more than a plug does, its switch does not count
    case 'appliance': { const one = applianceOf(device); return one?.operational || one?.running ? [one.operational, one.running] : [one?.onoff]; }
    default: return [];
  }
}

/** Whether a device is ever on, open or busy, so that an area can take its colour. Of one that is gone its kind says so. */
export function canFill(spec: TileSpec, device: Device | undefined): boolean {
  const telling = tellingOf(spec);
  if (!device) return telling ? telling.length > 0 : !NEVER_ON.includes(spec.kind);
  // what can only be set never tells how it is
  return (telling?.map((id) => device.capabilities[id]) ?? tellersOf(spec, device)).some((cap) => cap?.getable);
}

/** Whether it is on, open or busy now. `state`: what its tile says, before the limits somebody set for it. */
export function fillsNow(spec: TileSpec, device: Device | undefined, state: TileState): boolean {
  if (!device?.available || !canFill(spec, device)) return false;
  return tellingOf(spec)?.some((id) => Object.hasOwn(device.capabilities, id) && device.capabilities[id]!.value === true) ?? state === 'on';
}
