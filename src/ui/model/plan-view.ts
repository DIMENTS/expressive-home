import { cameraOf, cameraState } from '../../controls/camera';
import { lampLight, type LampLight } from '../../controls/light-colour';
import { realStateOf, realValueOf, statusOf } from '../../controls/real-state';
import { HOUSE_KINDS, isDeviceTile, type DeviceTileSpec, type FlowTileSpec, type PopupTarget, type Section, type TileSpec } from '../../dashboard/types';
import type { Capability, Device, Flow } from '../../homey/types';
import { joinValue } from '../../i18n/format';
import type { Translate } from '../../i18n/index';
import { canPhoto } from '../../layout/photos';
import { flowRef } from '../../layout/types';
import { fillsNow } from '../../plan/area';
import { boxAround, roomAt, toScreen, within, type Fit, type Sight, type Spot2 } from '../../plan/geometry';
import { readingOrder } from '../../plan/keys';
import type { PlanDoor, PlanFloor, PlanOutline, PlanRoom, PlanSpot, PlanView } from '../../plan/types';
import { lampOn, lampsOf } from '../../rooms/rooms';
import { roomIdOf } from '../../rooms/zones';
import type { TileSmart } from '../../smart/clock';
import { limitView } from '../../smart/limit-view';
import { limitNotes } from '../../smart/past';
import { leadsTo, type Places } from '../../smart/tap';
import type { UiContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { spotUse, type TextUse } from '../parts/filled-text';
import { alarmChips, alarmsShown, type AlarmChip } from './header-view';
import { iconFor } from './icon-for';
import { realStateView } from './real-state-view';
import { dangerOf, flowView, tileView, type Busy, type TileView } from './tile-view';

// What is to be seen on a floor plan, worked out without a screen: its points, rooms, stairs and doors. A point says what
// the tile of its device says, in the same words.

/** `warn`: a value past a limit for attention, or a battery that is almost flat. `away`: out of reach; `gone`: no longer on the hub. */
export type PointTone = 'on' | 'off' | 'warn' | 'away' | 'gone' | 'alarm';

/** A tile on one of its places. Only what the tile itself shows is in it: whether there is a connection, the screen looks up. */
export interface PointView {
  /** Tile and place: 't12@0'. */
  id: string; tileId: string;
  /** Null when its device or flow is gone. */
  spec: TileSpec | null;
  /** In units of its floor. */
  x: number; y: number;
  look: 'dot' | 'icon' | 'value'; size: 'small' | 'normal' | 'large'; tone: PointTone;
  /** The icon of its tile, and where the small version of its photo is; none in an alarm. */
  icon: IconName; photo: string | null; name: string;
  under: { name: string | null; value: string | null };
  /** What somebody wrote to stand there in place of that, as long as it can be filled in; not of what is gone. */
  own: TextUse | null;
  /** The pill of a value: "22,4 °C" and "33%". Where there is little room only the first is there. */
  value: { text: string; more: string } | null;
  /** Of a lamp that can be reached; with `tone` 'warn' this still says whether it is on. */
  light: LampLight | null; glow: boolean; strip: PlanSpot['strip'] | null;
  /** The outline that takes its colour, and whether it is on, open or busy, so that this has something to show. */
  area: PlanOutline | null; fills: boolean;
  /** The state the dashboard always draws itself (lock, garage door, alarm, sensors that warn). */
  real: { icon: IconName; text: string } | null;
  /** There is movement, and it is one of the few that may show it by moving. */
  pulse: boolean;
  /** The alarms it is red for, by their id in the header. */
  alarms: readonly string[];
  /** What a screen reader hears: "Plafond, lamp, aan, 3 procent, Woonkamer". */
  said: string;
}

/** What a tap on the name of a room does now, all checked: what is gone does nothing. */
export type RoomTap = { do: 'nothing' } | { do: 'board'; boardId: string } | { do: 'popup'; target: PopupTarget };
/** `x` and `y`: the middle of the rectangle around it. `floorTap`: a tap on its floor does what its name does. */
export interface RoomView { id: string; name: string; x: number; y: number; shape: PlanOutline; dash: boolean; tap: RoomTap; floorTap: boolean; said: string }
/** Stairs or a door to another floor, a button in the middle of it. */
export interface WayView { id: string; to: string; x: number; y: number; icon: IconName; name: string; said: string }

/** The label of an alarm in the words of the header, with what is in it apart: where there is little room only the alarm is seen. */
export type PlanAlarm = AlarmChip & { name: string; alarm: string };
/** One alarm of one point, and where that is, in pixels of the box of the floor. */
export interface AlarmMark { id: string; point: string; alarm: PlanAlarm; at: Spot2 }

/** So many lamps of a floor glow; a stronger one goes before. */
const GLOWS = 30;
/** So many points of a floor move at once. */
const PULSES = 6;
/** What is less than this apart in height, in units, is read as one line. */
const LINE = 24;

const capOf = (device: Device | undefined, id: string | null | undefined): Capability | undefined => (device && id && Object.hasOwn(device.capabilities, id) ? device.capabilities[id] : undefined);

/** The values a tile was made of. */
function valuesIn(spec: DeviceTileSpec): string[] {
  if (spec.kind === 'multi') return spec.capabilityIds;
  return (spec.kind === 'sensor' || spec.kind === 'generic') && spec.capabilityId !== null ? [spec.capabilityId] : [];
}

type LampSpec = Extract<DeviceTileSpec, { kind: 'light' }>;
/** The tile of a lamp; one that only goes on and off has that of a switch, and gives light all the same. */
function lampSpec(spec: DeviceTileSpec, device: Device | undefined): LampSpec | null {
  if (spec.kind === 'light') return spec;
  return spec.kind === 'switch' && device?.deviceClass === 'light' ? { kind: 'light', id: spec.id, deviceId: spec.deviceId, size: spec.size, onoffCapabilityId: spec.onoffCapabilityId, dimCapabilityId: 'dim' } : null;
}

/** How something is shown until somebody chooses: a lamp as a dot, what is measured as a value, everything else as its icon. */
export function lookFor(spec: TileSpec, device: Device | undefined): 'dot' | 'icon' | 'value' {
  if (!isDeviceTile(spec)) return 'icon';
  if (lampSpec(spec, device)) return 'dot';
  if (spec.kind === 'tank' || spec.kind === 'climate') return 'value';
  const [first] = valuesIn(spec);
  const cap = capOf(device, first);
  // of what is not there now only the name of its value is known
  return first !== undefined && (cap ? cap.type === 'number' : /^(measure|meter|target)_/.test(first)) ? 'value' : 'icon';
}

/** Whether the plan is drawn here; not in the safe look, not as a list, not while widths are chosen on a phone. */
export const drawsPlan = (section: Section, ctx: UiContext, how: { list: boolean; sizing: boolean }): boolean =>
  section.plan !== undefined && !how.list && !how.sizing && ctx.widgets?.safe?.() !== true;

/** The floor that is shown: the one with that id, or the first where that one is not there (any more). */
export const shownFloor = (plan: PlanView | null | undefined, id: string): PlanFloor | undefined => plan?.floors.find((floor) => floor.id === id) ?? plan?.floors[0];

/** What a floor is called: by its place when it has no name. */
export const floorName = (plan: PlanView, floor: PlanFloor, t: Translate): string => floor.name || t('plan.floor.new', { n: plan.floors.indexOf(floor) + 1 });

/** Whether this tile stands on the plan; the others lie beneath it as ordinary tiles, and so does every widget. */
export const standsOnPlan = (section: Section, spec: TileSpec): boolean => spec.kind !== 'widget' && spotsOf(section, spec).length > 0;

/** What the layer over the drawing marks: a point that is red for two things has a label for each. */
export const alarmMarks = (points: readonly PointView[], alarms: readonly PlanAlarm[], fit: Fit, sight: Sight): AlarmMark[] =>
  points.flatMap((point) => alarms.filter(({ id }) => point.alarms.includes(id)).map((alarm) => ({ id: `${point.id} ${alarm.id}`, point: point.id, alarm, at: toScreen([point.x, point.y], fit, sight) })));

// ----- what a tile says, for its point -----

const both = (t: Translate, parts: readonly string[]): string => parts.filter(Boolean).reduce((a, b) => (a ? t('tile.join', { a, b }) : b), '');

/** `alarm`: what its tile calls the alarm it is red for, and whether that goes before the state there. */
interface Real { icon: IconName; text: string; besides: string; alarm: string; alarmFirst: boolean; ids: readonly string[] }

/** Whether nothing is open or raised as far as this value tells; what nobody knows is not quiet. */
function isQuiet(cap: Capability | undefined): boolean {
  if (!cap || cap.value === null) return false;
  if (typeof cap.value !== 'boolean') return true;
  return cap.baseId.startsWith('alarm_') || cap.baseId === 'presence' ? !cap.value : cap.value;
}

/**
 * The state that the dashboard says itself of a tile. Of several values each that has one is said, and the icon is that of
 * the first that is open or raised: it can be there without the words.
 */
function realOf(spec: DeviceTileSpec, device: Device, view: TileView, t: Translate, busy: Busy): Real | null {
  const own = realStateOf(spec, device);
  const several = spec.kind === 'multi' ? [...new Set([...spec.capabilityIds, statusOf(device)?.id])] : [];
  const found = own ? [own] : several.flatMap((id) => (id === undefined ? [] : realValueOf(device, id) ?? []));
  const said = found.map((real) => ({ ...realStateView(real, spec, device, view, t, busy), quiet: isQuiet(capOf(device, real.capabilityId)) }));
  const [first] = said;
  if (!first) return null;
  // what cannot be reached says that once
  const text = view.state === 'unavailable' ? first.text : both(t, said.map((one) => one.text));
  const start = t('tile.join', { a: text, b: '' });
  // never read back from the line of the tile: a house alarm has it in front, and a state nobody knows is not in there
  const alarm = view.state === 'danger' && HOUSE_KINDS.some((kind) => kind === spec.kind) ? dangerOf(device)?.title ?? '' : '';
  return {
    alarm, alarmFirst: !view.stateText.startsWith(text),
    icon: (own ? first : said.find(({ quiet }) => !quiet) ?? first).icon, text, ids: found.map(({ capabilityId }) => capabilityId),
    // a tile that only switches does not tell its state apart from its number
    besides: first.besides || (!alarm && view.stateText.startsWith(start) ? view.stateText.slice(start.length) : ''),
  };
}

/** What a tile says of its values, the first one first; not what the dashboard says itself, and nothing of what is only pressed. */
function valuesOf(spec: DeviceTileSpec, view: TileView, real: Real | null, t: Translate): string[] {
  if (spec.kind === 'multi') return view.cells.flatMap(({ value }, i) => (real?.ids.includes(spec.capabilityIds[i]!) ? [] : [joinValue(value)]));
  if (real) return [real.alarm, real.besides].filter(Boolean);
  if (view.value) return [joinValue(view.value)];
  if (!view.stateText || spec.kind === 'button') return [];
  const [first, ...rest] = view.stateText.split(t('tile.join', { a: '', b: '' }));
  return [first!, both(t, rest)].filter(Boolean);
}

/** What is heard of a point, without where it stands: as its tile, but a lamp says what it is, and a real state is in the words of the dashboard. */
function saidOf(spec: DeviceTileSpec, plain: TileView, view: TileView, real: Real | null, values: readonly string[], light: LampLight | null, t: Translate): string {
  const flat = t('tile.lowBattery');
  const away = view.state === 'unavailable';
  const ofTile = plain.ariaLabel.slice(plain.name.length).split(', ');
  let words = ofTile;
  if (light && !away) {
    const level = spec.kind !== 'light' ? values.slice(1) : plain.level === null ? [] : [t('plan.said.percent', { n: plain.level })];
    words = [t('plan.said.lamp'), t(light.on ? 'tile.on' : 'tile.off').toLocaleLowerCase(t.locale), ...(light.on ? level : [])];
  } else if (real && !away) {
    const front = real.alarm && real.alarmFirst ? 1 : 0;
    words = spec.kind === 'multi' ? [...ofTile, real.text] : [...values.slice(0, front), real.text, ...values.slice(front)];
  }
  // that has words of its own at the end
  if (view.warn && !away) words = words.map((word) => both(t, word.split(t('tile.join', { a: '', b: '' })).filter((part) => part !== flat)));
  const limits = view.ariaLabel.slice(plain.ariaLabel.length).replace(/^, /, '');
  return [view.name, ...words, ...(view.warn && !away ? [t('plan.said.warn'), flat] : []), limits].filter(Boolean).join(', ');
}

/** Whether the tile is about movement, and there is some. */
function moves(spec: DeviceTileSpec, device: Device): boolean {
  if (spec.kind === 'camera') { const camera = cameraOf(device); return camera !== null && cameraState(camera).motion; }
  return valuesIn(spec).some((id) => { const cap = capOf(device, id); return cap?.baseId === 'alarm_motion' && cap.value === true; });
}

/** A tile with the alarm of a battery is red when that is flat. That is no alarm of the house, and has no label that says why. */
const redForBattery = (spec: DeviceTileSpec, device: Device, view: TileView): boolean =>
  view.state === 'danger' && spec.kind === 'generic' && capOf(device, spec.capabilityId)?.baseId === 'alarm_battery';

function toneOf(view: TileView): PointTone {
  switch (view.state) {
    case 'unavailable': return 'away';
    case 'danger': return 'alarm';
    case 'warn': return 'warn';
    default: return view.warn ? 'warn' : view.state === 'on' ? 'on' : 'off';
  }
}

/** A tile on one place, with what is behind it now. */
interface Placed {
  id: string; tileId: string; spec: TileSpec; spot: PlanSpot;
  device: Device | undefined; flow: Flow | undefined; busy: Busy; smart: TileSmart | undefined;
  /** The names of the room it is in, and of its floor when it is on another one too. */
  where: readonly string[];
}

type Bare = Pick<PointView, 'id' | 'tileId' | 'x' | 'y' | 'size'>;
/** Beside a shape that takes the colour, a point only says where to touch. */
const bareOf = ({ id, tileId, spot }: Pick<Placed, 'id' | 'tileId' | 'spot'>): Bare => ({ id, tileId, x: spot.x, y: spot.y, size: spot.look === 'area' ? 'small' : spot.size ?? 'normal' });
/** What a point has that says nothing of its own. */
const PLAIN = { own: null, photo: null, value: null, light: null, glow: false, area: null, fills: false, real: null, pulse: false, alarms: [] } as const;
/** Without a value to show it is an icon. */
const plainLook = (spot: PlanSpot): 'dot' | 'icon' => (spot.look === 'dot' ? 'dot' : 'icon');
const stripOf = (spot: PlanSpot): PointView['strip'] => (spot.look === 'dot' ? spot.strip ?? null : null);

/** The last name there was of what is gone from the house: that of its tile, or the one that was kept of it. */
export function goneName(label: string | null | undefined, ref: string, ctx: UiContext): string {
  const names = ctx.names?.() ?? {};
  const kept = [ref, ref.split('/')[0]!].map((key) => (Object.hasOwn(names, key) ? names[key]! : ''));
  return [label?.trim(), ...kept].find(Boolean) ?? ctx.t('tile.gone');
}

/** Grey, by the last name there was of it: whatever else would stand under it, a text of somebody's own too, that is what it can still be known by. */
function gonePoint(bare: Bare, spot: PlanSpot, label: string | null | undefined, ref: string, ctx: UiContext): PointView {
  const name = goneName(label, ref, ctx);
  return { ...PLAIN, ...bare, spec: null, look: plainLook(spot), tone: 'gone', icon: 'link_off', name, under: { name, value: null }, strip: stripOf(spot), said: ctx.t('plan.said.gone', { name }) };
}

function flowPoint(spec: FlowTileSpec, flow: Flow, { spot, where, ...placed }: Placed, { t }: UiContext): PointView {
  const { name, ariaLabel } = flowView(spec, flow, t);
  const named = spot.text === undefined || spot.text === 'name' || spot.text === 'both';
  return {
    ...PLAIN, ...bareOf({ ...placed, spot }), spec, look: plainLook(spot), tone: 'off', icon: iconFor(spec, undefined), name,
    under: { name: named ? name : null, value: null }, own: spotUse(spot, spec), strip: null, said: inPlace(ariaLabel, where, t),
  };
}

const inPlace = (said: string, where: readonly string[], t: Translate): string => where.reduce((all, place) => t('plan.said.in', { said: all, place }), said);

function devicePoint(spec: DeviceTileSpec, device: Device, { spot, where, busy, smart, ...placed }: Placed, ctx: UiContext): PointView {
  const { t } = ctx;
  const plain = tileView(spec, device, t, busy);
  const ofTile = limitView(plain, spec, device, smart, t);
  const view: TileView = redForBattery(spec, device, ofTile) ? { ...ofTile, state: 'warn', warn: true } : ofTile;
  const tone = toneOf(view);
  const away = tone === 'away';
  const lamp = away ? null : lampSpec(spec, device);
  const light = lamp && lampLight(device, lamp);
  const real = realOf(spec, device, view, t, busy);
  const values = valuesOf(spec, view, real, t);
  const area = spot.look === 'area' ? spot.area ?? null : null;
  const look = spot.look === 'value' && values.length > 0 ? 'value' : spot.look === 'area' && lampSpec(spec, device) ? 'dot' : plainLook(spot);
  const [name, value] = [spot.text !== 'value' && spot.text !== 'none', (spot.text === 'value' || spot.text === 'both') && look !== 'value'];
  const photo = spec.photo && canPhoto(spec) && tone !== 'alarm' ? ctx.files?.find(spec.photo, 'photo') : null;
  return {
    ...bareOf({ ...placed, spot }), spec, look, tone, icon: view.icon, name: view.name,
    photo: photo && !photo.info.noTile ? photo.address('small') : null,
    under: { name: name ? view.name : null, value: value ? (away && !real ? view.stateText : both(t, values)) || null : null },
    own: spotUse(spot, spec),
    value: look === 'value' ? { text: values[0]!, more: values[1] ?? '' } : null,
    light, glow: light !== null && light.on && light.strength > 0 && spot.glow !== false && !area, strip: stripOf(spot),
    area, fills: area !== null && fillsNow(spec, device, plain.state),
    real: real && { icon: real.icon, text: real.text },
    pulse: !away && moves(spec, device),
    alarms: tone === 'alarm' ? alarmsShown(spec, device, smart, t) : [],
    said: inPlace(saidOf(spec, plain, view, real, values, light, t), where, t),
  };
}

function pointOf(placed: Placed, ctx: UiContext): PointView {
  const { spec, device, flow, spot } = placed;
  if (spec.kind === 'flow') return flow ? flowPoint(spec, flow, placed, ctx) : gonePoint(bareOf(placed), spot, spec.label, flowRef(spec.flowId), ctx);
  if (!isDeviceTile(spec) || !device) return gonePoint(bareOf(placed), spot, spec.label, isDeviceTile(spec) ? spec.deviceId : '', ctx);
  return devicePoint(spec, device, placed, ctx);
}

// ----- the plan -----

/** The dashboards, flows, rooms and pop-ups there are now. */
function placesOf(ctx: UiContext): Places {
  const snapshot = ctx.store.getSnapshot();
  return {
    boards: ctx.widgets?.boards() ?? [], flows: snapshot?.flows ?? [], zones: Object.fromEntries(Object.values(snapshot?.zones ?? {}).map((zone) => [zone.id, zone.name])),
    popup: (target) => ctx.popups?.name(target) ?? null,
  };
}

/** A room whose name does nothing of its own opens the room of the hub that it is. */
function tapOf({ tap = { do: 'room' }, zone }: PlanRoom, places: Places): RoomTap {
  const choice = tap.do === 'room' ? (zone === undefined ? null : { do: 'room' as const, zoneId: zone }) : tap;
  const found = choice && leadsTo(choice, undefined, places);
  if (found?.do === 'board') return { do: 'board', boardId: found.boardId };
  return found?.do === 'popup' ? { do: 'popup', target: found.target } : { do: 'nothing' };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * What there is to be seen of the floors of one plan. It remembers what it gave: what did not change stays the same object,
 * and a list in which nothing did stays the same list, so that whoever draws it knows what to draw again.
 */
export class PlanModel {
  /** Per floor and point, what it was made of. */
  private readonly made = new Map<string, Map<string, { of: readonly unknown[]; point: PointView }>>();
  private readonly given = new Map<string, readonly { id: string }[]>();

  /** In the order of reading. `all`: also what is hidden by its conditions now, for whoever arranges it. */
  points(section: Section, floorId: string, ctx: UiContext, all = false): readonly PointView[] {
    const floor = floorOf(section, floorId);
    const key = JSON.stringify([floorId, all]);
    if (!floor) return this.keep(key, []);
    const before = this.made.get(key);
    const made = new Map<string, { of: readonly unknown[]; point: PointView }>();
    for (const placed of placedOn(section, floor, ctx, all)) {
      const { id, spec, spot, device, flow, busy, smart, where } = placed;
      const of = [spec, spot, device, flow, busy?.capabilityId, busy?.value, smart && JSON.stringify([smart.level, smart.levels]), ctx.t, ctx.t.language, ctx.files?.version(), ...where];
      const was = before?.get(id);
      if (was && was.of.length === of.length && was.of.every((one, i) => Object.is(one, of[i]))) {
        made.set(id, was);
        continue;
      }
      const point = pointOf(placed, ctx);
      made.set(id, { of, point: was && same(was.point, point) ? was.point : point });
    }
    this.made.set(key, made);

    const points = new Map([...made.values()].map(({ point }) => [point.id, point]));
    for (const { tileId, ref, label, spots } of section.plan?.gone ?? []) {
      spots.forEach((spot, i) => { if (spot.floor === floorId) points.set(`${tileId}@${i}`, gonePoint(bareOf({ id: `${tileId}@${i}`, tileId, spot }), spot, label, ref, ctx)); });
    }
    const ordered = readingOrder([...points.values()], LINE).map((id) => points.get(id)!);
    const strongest = new Set(ordered.filter(({ glow }) => glow).sort((a, b) => b.light!.strength - a.light!.strength).slice(0, GLOWS));
    const moving = new Set(ordered.filter(({ pulse }) => pulse).slice(0, PULSES));
    return this.keep(key, ordered.map((point) => {
      const [glow, pulse] = [strongest.has(point), moving.has(point)];
      return glow === point.glow && pulse === point.pulse ? point : { ...point, glow, pulse };
    }));
  }

  rooms(section: Section, floorId: string, ctx: UiContext): readonly RoomView[] {
    const floor = floorOf(section, floorId);
    const places = placesOf(ctx);
    return this.keep(`rooms ${floorId}`, (floor?.rooms ?? []).map((room): RoomView => {
      const { id, name, shape } = room;
      const { x, y, w, h } = boxAround(shape);
      const tap = tapOf(room, places);
      const on = lampsIn(room, floorId, section, ctx);
      const lamps = ctx.t(on === 0 ? 'plan.room.lamps.none' : on === 1 ? 'plan.room.lamps.one' : 'plan.room.lamps.other', { n: on });
      return {
        id, name, x: x + w / 2, y: y + h / 2, shape, dash: room.dash === true, tap, floorTap: room.floorTap === true && tap.do !== 'nothing',
        said: ctx.t(tap.do === 'nothing' ? 'plan.room.said' : 'plan.room.open', { name, lamps }),
      };
    }));
  }

  /** The stairs and the doors that lead to another floor of this plan. */
  ways(section: Section, floorId: string, ctx: UiContext): readonly WayView[] {
    const floor = floorOf(section, floorId);
    const leading = [
      ...(floor?.items ?? []).map(({ id, to, x, y, w, h }) => ({ id, to, x: x + w / 2, y: y + h / 2, icon: 'stairs' as const })),
      ...(floor?.doors ?? []).map(({ id, to, x1, y1, x2, y2 }) => ({ id, to, x: (x1 + x2) / 2, y: (y1 + y2) / 2, icon: 'door_front' as const })),
    ];
    return this.keep(`ways ${floorId}`, leading.flatMap(({ to, ...way }): WayView[] => {
      const there = to === undefined || to === floorId ? null : floorOf(section, to);
      if (!there) return [];
      const name = floorName(section.plan!.view, there, ctx.t);
      return [{ ...way, to: there.id, name: ctx.t('plan.to', { floor: name }), said: ctx.t('plan.to.said', { floor: name }) }];
    }));
  }

  /** Null: no contact, or nothing known of it. */
  doorOpen({ contact }: PlanDoor, ctx: UiContext): boolean | null {
    const device = contact && ctx.store.getDevice(contact.deviceId);
    const value = device?.available ? capOf(device, contact!.capabilityId)?.value : null;
    return typeof value === 'boolean' ? value : null;
  }

  /** The doors and windows of a floor that a contact draws, by their id: open, and of which nothing is known now. */
  doorsOf({ doors }: PlanFloor, ctx: UiContext): { open: string[]; unsure: string[] } {
    const drawn = doors.filter(({ contact }) => contact).map((door) => ({ id: door.id, open: this.doorOpen(door, ctx) }));
    return { open: drawn.filter(({ open }) => open === true).map(({ id }) => id), unsure: drawn.filter(({ open }) => open === null).map(({ id }) => id) };
  }

  /** The labels of the header for what is red on each floor that has any, in the order of the header. */
  alarmsPerFloor(section: Section, ctx: UiContext): ReadonlyMap<string, readonly PlanAlarm[]> {
    const { store, smart, t } = ctx;
    const devices = store.getDevices();
    const limits = section.plan && smart ? limitNotes(smart.pastLimits(), Object.fromEntries(devices.map((device) => [device.id, device])), t) : [];
    const chips = (section.plan ? alarmChips(devices, limits, t) : []).map((chip): PlanAlarm => {
      const name = limits.find(({ id }) => id === chip.id)?.name ?? store.getDevice(chip.deviceId)?.name ?? '';
      return { ...chip, name, alarm: chip.text.slice(t('chip.alarm', { device: name, alarm: '' }).length) };
    });
    const alarmed = new Set(chips.map(({ deviceId }) => deviceId));
    const told = section.tiles.filter(isDeviceTile).filter((spec) => alarmed.has(spec.deviceId))
      .flatMap((spec) => alarmsShown(spec, store.getDevice(spec.deviceId), smart?.tile(spec.id), t).flatMap((id) => spotsOf(section, spec).map((spot) => ({ id, floor: spot.floor }))));
    return new Map((section.plan?.view.floors ?? []).flatMap(({ id: floor }) => {
      const here = new Set(told.filter((one) => one.floor === floor).map(({ id }) => id));
      return here.size > 0 ? [[floor, chips.filter(({ id }) => here.has(id))] as const] : [];
    }));
  }

  private keep<T extends { id: string }>(key: string, next: readonly T[]): readonly T[] {
    const before = (this.given.get(key) ?? []) as readonly T[];
    const byId = new Map(before.map((one) => [one.id, one]));
    const now = next.map((one) => { const was = byId.get(one.id); return was && (was === one || same(was, one)) ? was : one; });
    const kept = now.length === before.length && now.every((one, i) => one === before[i]) ? before : now;
    this.given.set(key, kept);
    return kept;
  }
}

const floorOf = (section: Section, floorId: string): PlanFloor | null => section.plan?.view.floors.find(({ id }) => id === floorId) ?? null;
const spotsOf = ({ plan }: Section, { id }: TileSpec): readonly PlanSpot[] => (plan && Object.hasOwn(plan.spots, id) ? plan.spots[id]! : []);

/** Every place of a tile on this floor; without what does not belong here now, as for a tile. */
function placedOn(section: Section, floor: PlanFloor, ctx: UiContext, all: boolean): Placed[] {
  const only = ctx.smart?.sectionOnly(section.id) ?? null;
  const flows = ctx.store.getSnapshot()?.flows ?? [];
  return section.tiles.flatMap((spec): Placed[] => {
    const smart = ctx.smart?.tile(spec.id);
    if (spec.kind === 'widget' || (!all && (smart?.hidden || (only && !only.has(spec.id))))) return [];
    const spots = spotsOf(section, spec);
    const elsewhere = spots.some((spot) => spot.floor !== floor.id);
    return spots.flatMap((spot, i) => (spot.floor !== floor.id ? [] : [{
      id: `${spec.id}@${i}`, tileId: spec.id, spec, spot, smart,
      device: isDeviceTile(spec) ? ctx.store.getDevice(spec.deviceId) : undefined,
      flow: spec.kind === 'flow' ? flows.find(({ id }) => id === spec.flowId) : undefined,
      busy: isDeviceTile(spec) ? ctx.busy(spec.deviceId) : null,
      where: [roomAt(floor.rooms, [spot.x, spot.y])?.name.trim() ?? '', elsewhere ? floor.name : ''].filter(Boolean),
    }]));
  });
}

/** How many lamps are on in a room: those of its room on the hub, as the screen with the rooms counts them, or else those that stand in it here. */
function lampsIn({ zone, shape }: PlanRoom, floorId: string, section: Section, { store }: UiContext): number {
  const snapshot = store.getSnapshot();
  if (zone !== undefined && snapshot && Object.hasOwn(snapshot.zones, zone)) return lampsOf(store.getDevices().filter((device) => roomIdOf(device, snapshot) === zone)).filter(lampOn).length;
  const standing = section.tiles.filter(isDeviceTile).filter((spec) => spotsOf(section, spec).some(({ floor, x, y }) => floor === floorId && within(shape, [x, y])));
  const lamps = new Set(standing.flatMap((spec) => { const device = store.getDevice(spec.deviceId); return device && lampSpec(spec, device) ? [device] : []; }));
  return [...lamps].filter(lampOn).length;
}
