import type { HubLayout, SectionLayout } from '../../src/layout/types';
import { planBytes } from '../../src/plan/size';
import { PLAN_LIMITS, type PlanFloor, type PlanSpot, type PlanView } from '../../src/plan/types';
import { board, flowTile, hubLayout, overview, ownSection, sensorTile, tileLayout } from './layout';

/** A floor with nothing on it, or with what is said. */
export const aFloor = (id = 'f-in', { ground, ...partial }: Partial<PlanFloor> = {}): PlanFloor =>
  ({ id, name: 'Binnen', w: 1000, h: 400, ...(ground ? { ground } : {}), rooms: [], shapes: [], items: [], doors: [], texts: [], ...partial });

/** Two floors with one of everything a plan can hold, each as it is written down. */
export const aPlan = (): PlanView => ({
  floors: [
    aFloor('f-in', {
      ground: { file: 'asset:camper', fit: 'cover', opacity: 0.6, dark: 'other', darkFile: 'asset:camper-donker' },
      rooms: [
        { id: 'r-1', name: 'Garage', zone: 'z-1', shape: { x: 0, y: 0, w: 300, h: 400 }, tap: { do: 'popup', boardId: 'd-2', sectionId: 'own:c' }, floorTap: true },
        { id: 'r-2', name: 'Luifel', shape: { points: [[300, 0], [1000, 0], [900, 200]] }, dash: true },
        { id: 'r-3', name: 'Keuken', zone: 'z-2', shape: { x: 300, y: 200, w: 200, h: 200, round: 12 }, tap: { do: 'room' } },
      ],
      shapes: [{ id: 's-1', shape: { x: 0, y: 0, w: 1000, h: 400, round: 40 }, line: 'wall', fill: true }, { id: 's-2', shape: { points: [[10, 10], [50, 10], [50, 60], [10, 60]] }, line: 'dash' }],
      items: [{ id: 'i-1', kind: 'bed', x: 20, y: 20, w: 140, h: 190, turn: 90 }, { id: 'i-2', kind: 'stairs', x: 700, y: 20, w: 60, h: 120, turn: 0, to: 'f-up' }],
      doors: [
        { id: 'o-1', kind: 'door', x1: 300, y1: 100, x2: 300, y2: 160, hinge: 'start', side: -1, contact: { deviceId: 'contact', capabilityId: 'alarm_contact' } },
        { id: 'o-2', kind: 'window', x1: 500, y1: 0, x2: 600, y2: 0, hinge: 'end', side: 1 },
      ],
      texts: [{ id: 'x-1', x: 640, y: 380, text: 'Zonnepanelen', size: 'small' }],
    }),
    aFloor('f-up', { name: 'Dak', w: 500, h: 1000, items: [{ id: 'i-3', kind: 'stairs', x: 20, y: 20, w: 60, h: 120, turn: 180, to: 'f-in' }] }),
  ],
  turn: 'never',
});

/** A place in the middle of the first floor, or where it is said. */
export const aSpot = (partial: Partial<PlanSpot> = {}): PlanSpot => ({ floor: 'f-in', x: 500, y: 200, look: 'icon', ...partial });

/** A section with that plan: a lamp on both floors, a flow, a value with a text of its own, a coloured shape, and two tiles beneath it. */
export const aPlanSection = (id = 'own:plan', partial: Partial<SectionLayout> = {}): SectionLayout => ownSection(id, [
  tileLayout({ kind: 'light', id: 'p-1', deviceId: 'lamp', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, { at: [aSpot({ look: 'dot', size: 'small', text: 'none', glow: false, strip: { length: 220, turn: 90 } }), aSpot({ floor: 'f-up', x: 20, y: 980, look: 'dot' })] }),
  { ...flowTile('p-2', 'f1'), at: [aSpot({ size: 'large', text: 'both' })] },
  sensorTile('p-3', 'd1', 'measure_temperature', { at: [aSpot({ look: 'value', text: 'value', label: { text: 'Buiten {value}' } })] }),
  sensorTile('p-4', 'd2', 'alarm_motion', { at: [aSpot({ look: 'area', area: { x: 300, y: 200, w: 200, h: 200 } })] }),
  sensorTile('p-5', 'd3'),
  tileLayout({ kind: 'widget', id: 'p-6', size: 'wide', widget: 'clock', settings: {} }),
], { plan: aPlan(), ...partial });

/** As many floors, rooms and other parts as a plan takes, filled up with corners to just below what it may weigh. */
export function biggestPlan(): PlanView {
  const bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;
  const plan: PlanView = {
    floors: Array.from({ length: PLAN_LIMITS.floors }, (_, floor) => aFloor(`f-${floor}`, {
      name: `Verdieping ${floor}`,
      rooms: Array.from({ length: PLAN_LIMITS.rooms }, (_room, i) => ({ id: `r-${floor}-${i}`, name: `Kamer ${i}`, shape: { x: (i % 10) * 100, y: Math.floor(i / 10) * 100, w: 100, h: 100 } })),
      texts: floor === 0 ? Array.from({ length: PLAN_LIMITS.parts - 100 }, (_text, i) => ({ id: `x-${i}`, x: i, y: i, text: `Tekst ${i}` })) : [],
    })),
  };
  const corners = (from: number) => ({ points: Array.from({ length: PLAN_LIMITS.corners }, (_, i): [number, number] => [from + i, (i * 37) % 400]) });
  let size = bytes(plan);
  for (let i = 0; ; i += 1) {
    const shape = { id: `s-${i}`, shape: corners(i), line: 'thin' as const };
    size += bytes(shape) + 1;
    if (size > PLAN_LIMITS.bytes) return plan;
    plan.floors[i % PLAN_LIMITS.floors]!.shapes.push(shape);
  }
}

/** A house with as many plans as it can have, each as heavy as one can be with the places of its sixty tiles, on a dashboard of its own. */
export function fullHouse(): HubLayout {
  const TILES = 60;
  const boards = Array.from({ length: PLAN_LIMITS.plans }, (_, house) => {
    const plan = biggestPlan();
    const tiles = Array.from({ length: TILES }, (_tile, i) => {
      const at = [aSpot({ floor: `f-${i % PLAN_LIMITS.floors}`, x: (i * 97) % 1000, y: (i * 41) % 400, look: 'dot' })];
      return i % 3 === 0 ? sensorTile(`t-${house}-${i}`, `device-${i}`, 'measure_temperature', { at: [{ ...at[0]!, look: 'value' }] })
        : tileLayout({ kind: 'light', id: `t-${house}-${i}`, deviceId: `device-${i}`, size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, { at });
    });
    const spots = tiles.map(({ at }) => at ?? []);
    for (let floor = 0; planBytes(plan, spots) > PLAN_LIMITS.bytes; floor += 1) plan.floors[floor % PLAN_LIMITS.floors]!.shapes.pop();
    return board(`d-${house}`, [ownSection(`own:plan-${house}`, tiles, { plan })]);
  });
  return hubLayout([overview(null), ...boards]);
}
