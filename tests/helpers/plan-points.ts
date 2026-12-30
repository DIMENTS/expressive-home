import type { DrawnPlan, Section, TileSpec } from '../../src/dashboard/types';
import type { PlanFloor, PlanSpot } from '../../src/plan/types';
import type { UiContext } from '../../src/ui/app/context';
import { PlanModel, type PointView } from '../../src/ui/model/plan-view';
import { aFloor, aSpot } from './plans';

/** A section with a plan, on which every one of these tiles has that place. */
export function plannedSection(tiles: readonly TileSpec[], { spot = {}, floors = [aFloor('f-in', { rooms: [{ id: 'r-1', name: 'Woonkamer', shape: { x: 400, y: 100, w: 300, h: 200 } }] })], gone = [] }: {
  spot?: Partial<PlanSpot>; floors?: PlanFloor[]; gone?: DrawnPlan['gone'];
} = {}): Section {
  return { id: 'own:plan', kind: 'own', titleKey: 'section.own', tiles: [...tiles], plan: { view: { floors }, spots: Object.fromEntries(tiles.map(({ id }) => [id, [aSpot(spot)]])), gone } };
}

/** What is to be seen of one tile on a plan, as the dashboard works it out. */
export function pointIn(ctx: UiContext, spec: TileSpec, spot: Partial<PlanSpot> = {}): PointView {
  const [point] = new PlanModel().points(plannedSection([spec], { spot }), 'f-in', ctx);
  if (!point) throw new Error(`no point for ${spec.id}`);
  return point;
}

/** The same of a tile whose device is no longer on the hub. */
export function goneIn(ctx: UiContext, label: string, spot: Partial<PlanSpot> = {}): PointView {
  const [point] = new PlanModel().points(plannedSection([], { gone: [{ tileId: 't-gone', ref: 'dev-gone', label, spots: [aSpot(spot)] }] }), 'f-in', ctx);
  return point!;
}
