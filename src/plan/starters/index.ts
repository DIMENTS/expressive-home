import type { MessageKey, Translate } from '../../i18n';
import type { PlanFloor } from '../types';
import caravan from './caravan.json';
import flat from './flat.json';
import house from './house.json';
import van from './van.json';

// Floor plans to begin with, drawn to be changed. In the files the names are keys of texts, and an id is only what the parts
// of that file know each other by.

export type StarterId = 'van' | 'caravan' | 'flat' | 'house';

const FLOORS = { van: van.floors, caravan: caravan.floors, flat: flat.floors, house: house.floors } as unknown as Record<StarterId, readonly PlanFloor[]>;

export const STARTERS: readonly { id: StarterId; title: MessageKey; floors: number }[] =
  (['van', 'caravan', 'flat', 'house'] as const).map((id) => ({ id, title: `plan.starter.${id}` as const, floors: FLOORS[id].length }));

/** New ids every time, and the names in the language of now. `newId`: an id that is nowhere else in the plan. */
export function startFrom(id: StarterId, t: Translate, newId: () => string): PlanFloor[] {
  const named = (key: string): string => t(`plan.name.${key}` as MessageKey);
  const floors = structuredClone(FLOORS[id]) as PlanFloor[];
  const ids = new Map(floors.map((floor) => [floor.id, newId()]));
  const fresh = <T extends { id: string }>(parts: readonly T[]): T[] => parts.map((part) => ({ ...part, id: newId() }));
  const leading = <T extends { to?: string }>(part: T): T => (part.to === undefined ? part : { ...part, to: ids.get(part.to)! });
  return floors.map((floor) => ({
    ...floor, id: ids.get(floor.id)!, name: named(floor.name), rooms: fresh(floor.rooms).map((room) => ({ ...room, name: named(room.name) })), shapes: fresh(floor.shapes),
    items: fresh(floor.items).map(leading), doors: fresh(floor.doors).map(leading), texts: fresh(floor.texts).map((words) => ({ ...words, text: named(words.text) })),
  }));
}
