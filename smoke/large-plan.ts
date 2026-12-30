import type { TileSpec } from '../src/dashboard/types';
import type { RawHomey } from '../src/homey/types';
import type { HubLayout, SectionLayout, TileLayout } from '../src/layout/types';
import { houseRaw } from '../src/mock/house';
import type { PlanFloor, PlanSpot } from '../src/plan/types';

// A house with a floor plan as large as somebody makes one: twelve rooms and sixty points, for what measures the speed.

const ROOMS = 12;
export const LAMPS = 20;
export const [W, H] = [1000, 700];

/** So much of what is drawn by hand: areas in the colour of a device, of which some beat, furniture and texts with a value. */
export const DRAWN = { areas: 12, beats: 6, items: 40, texts: 20 } as const;
/** The same kind of device so many times, each by itself. `byHand`: with all that can be drawn. */
export function largeHouse(byHand = false): { raw: RawHomey; layout: HubLayout; board: string } {
  const raw = structuredClone(houseRaw('nl')) as RawHomey;
  const tiles: TileLayout[] = [];
  const add = (from: string, spec: (deviceId: string) => Record<string, unknown>, look: PlanSpot['look'], more: Partial<PlanSpot> = {}, now: Record<string, unknown> = {}): void => {
    const at = tiles.length;
    const id = `plan-${at}`;
    const device = structuredClone(raw.devices[from]!) as unknown as { id: string; name: string; capabilitiesObj: Record<string, { value: unknown }> };
    Object.assign(device, { id, name: `${device.name} ${at + 1}` });
    for (const [name, value] of Object.entries(now)) device.capabilitiesObj[name]!.value = value;
    raw.devices[id] = device as never;
    // ten across and six down, none of them quite in line
    const spot: PlanSpot = { floor: 'down', x: 45 + (at % 10) * 99 + ((at * 7) % 3) * 6, y: 60 + Math.floor(at / 10) * 114 + ((at * 5) % 4) * 6, look, ...more };
    tiles.push({ id: `t-${at}`, spec: { id: `t-${at}`, size: 'single', deviceId: id, ...spec(id) } as unknown as TileSpec, size: 'single', label: null, icon: null, source: 'device', at: [spot] });
  };
  const light = () => ({ kind: 'light', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' });
  const sensor = (capabilityId: string) => () => ({ kind: 'sensor', capabilityId, showCapabilityTitle: false });
  for (let i = 0; i < 60; i += 1) {
    if (i % 3 === 0) add('living-ceiling', light, 'dot', {}, { onoff: true, dim: 0.8 });
    else if (i === 1 || i === 31 || (byHand && [13, 25, 43, 55].includes(i))) add('living-motion', sensor('alarm_motion'), 'icon', {}, { alarm_motion: true });
    else if (i === 11 || i === 28 || i === 47) add('kitchen-smoke', () => ({ kind: 'generic', capabilityId: 'alarm_smoke' }), 'icon', {}, { alarm_smoke: true });
    else if (i % 3 === 1) add('living-thermostat', () => ({ kind: 'climate' }), 'value');
    else add('living-plug', () => ({ kind: 'switch', onoffCapabilityId: 'onoff', detailCapabilityId: null }), 'icon', {}, { onoff: i % 2 === 0 });
  }
  if (byHand) {
    const spots = tiles.map(({ spec, at }, i) => ({ i, kind: spec.kind, spot: at![0]! }));
    // every sensor of movement and as many lamps, each in a room of its own
    const filling = [...spots.filter(({ kind }) => kind === 'sensor'), ...spots.filter(({ kind }) => kind === 'light').slice(0, DRAWN.areas - DRAWN.beats)];
    filling.forEach(({ spot }, room) => { Object.assign(spot, { look: 'area', area: { x: (room % 4) * 250, y: Math.floor(room / 4) * 233, w: 250, h: 233 } }); });
    for (const { spot, i } of spots.filter(({ kind }) => kind === 'light' || kind === 'climate').slice(-DRAWN.texts)) spot.label = { text: `Nu {value} (${i})` };
  }
  const floor: PlanFloor = {
    id: 'down', name: 'Beneden', w: W, h: H, shapes: [], texts: [],
    rooms: Array.from({ length: ROOMS }, (_, i) => ({ id: `room-${i}`, name: `Kamer ${i + 1}`, shape: { x: (i % 4) * 250, y: Math.floor(i / 4) * 233, w: 250, h: 233 } })),
    items: Array.from({ length: byHand ? DRAWN.items : 24 }, (_, i) => ({ id: `item-${i}`, kind: (['bed', 'sofa', 'table', 'cupboard'] as const)[i % 4]!, x: 15 + (i % 8) * 125, y: 20 + Math.floor(i / 8) * (byHand ? 140 : 233), w: 80, h: 60, turn: 0 as const })),
    doors: Array.from({ length: 9 }, (_, i) => ({ id: `door-${i}`, kind: 'door' as const, x1: 250 * (1 + (i % 3)), y1: 90 + Math.floor(i / 3) * 233, x2: 250 * (1 + (i % 3)), y2: 140 + Math.floor(i / 3) * 233, hinge: 'start' as const, side: 1 as const })),
  };
  const section: SectionLayout = { id: 'own:large', kind: 'own', column: 'left', name: 'Huis', icon: 'map', tiles, hero: null, plan: { floors: [floor] } };
  return { raw, board: 'd-large', layout: { known: [], names: {}, dashboards: [{ id: 'overview', name: null, icon: null, sections: null }, { id: 'd-large', name: 'Huis', icon: 'map', sections: [section], arrangement: { kind: 'grid', columns: 1 } }] } };
}
