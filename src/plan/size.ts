import type { HubLayout } from '../layout/types';
import { PLAN_LIMITS, type PlanSpot, type PlanView } from './types';

const KB = 1024;
const encoder = new TextEncoder();
/** As it is stored: in bytes, for a letter can take more than one. */
export const bytesOf = (value: unknown): number => encoder.encode(JSON.stringify(value)).length;

/** What a plan takes as it is stored, in bytes, with the places of its tiles: a list for each of them. */
export const planBytes = (view: PlanView, spots: readonly (readonly PlanSpot[])[]): number =>
  spots.reduce((sum, places) => sum + (places.length > 0 ? bytesOf(places) : 0), bytesOf(view));

/** How many plans there are in the house, and what they take together. */
export function housePlans(layout: HubLayout): { plans: number; bytes: number } {
  const sections = layout.dashboards.flatMap((dashboard) => dashboard.sections ?? []);
  const sizes = sections.flatMap(({ plan, tiles }) => (plan ? [planBytes(plan, tiles.map((tile) => tile.at ?? []))] : []));
  return { plans: sizes.length, bytes: sizes.reduce((sum, bytes) => sum + bytes, 0) };
}

/** Whether a plan has no more floors, rooms, other parts and corners than it can have; reading it leaves out what is above that. */
export const withinPlan = ({ floors }: PlanView): boolean => floors.length <= PLAN_LIMITS.floors && floors.every(({ rooms, shapes, items, doors, texts }) =>
  rooms.length <= PLAN_LIMITS.rooms && shapes.length + items.length + doors.length + texts.length <= PLAN_LIMITS.parts
  && [...rooms, ...shapes].every(({ shape }) => !('points' in shape) || shape.points.length <= PLAN_LIMITS.corners));

/** How full a plan is, in whole kB as they are shown, rounded up: more than all of it is never said to fit. */
export function planSpace(bytes: number): { state: 'fine' | 'almost' | 'full'; used: number; most: number } {
  const state = bytes > PLAN_LIMITS.bytes ? 'full' : bytes >= PLAN_LIMITS.bytes * PLAN_LIMITS.almost ? 'almost' : 'fine';
  return { state, used: Math.ceil(bytes / KB), most: PLAN_LIMITS.bytes / KB };
}
