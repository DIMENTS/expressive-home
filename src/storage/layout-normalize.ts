import {
  HOUSE_KINDS, isDeviceTile, NO_ROOM, SECTION_ORDER,
  type CameraQuickAction, type CapRef, type GestureAction, type HouseKind, type LimitRange, type Limits, type PopupTarget, type SectionLayoutKind, type SectionSpan, type ShowRule, type TapAction, type TileCols, type TileRows, type TileSize, type TileSpec } from '../dashboard/types';
import { isHomeyId } from '../homey/routes';
import { cleanName, valueCapability } from '../layout/refs';
import { canPhoto, photoRef } from '../layout/photos';
import { withFields } from '../layout/slots';
import { canSelf, limitKeys, screensOf } from '../layout/smart';
import { canIconFile, fitCols, fitRows, fitSize, sizeForCols } from '../layout/tiles';
import {
  defaultHubLayout, LIMITS, OVERVIEW_ID,
  type Album, type Backdrop, type BoardArrangement, type DashboardLayout, type Focus, type HeroChoice, type HeroValueRef, type HubLayout, type PanelCorner, type RoomPhoto, type SectionLayout, type TileIconFile, type TileLayout, HERO_CHARTS } from '../layout/types';
import { fitPlan, readPlan, readSpots, type PlanReaders } from '../plan/read';
import { planBytes } from '../plan/size';
import { PLAN_LIMITS, type PlanSpot, type PlanView } from '../plan/types';
import { isTemplateId, WIDGET_USE } from '../templates/ids';
import { canTemplate, type TileTemplate } from '../templates/types';
import { LIMITS_LOOKS, isThemeId } from '../theme/theme-file';
import { slotsOf, VALUE_TEXT_LIMITS, valueTextOf, type SlotBinding, type Slots } from '../value-text/types';
import { SECTION_ID } from './config';
import { isWidgetRef, widgetSpecOf } from '../widgets/widget-ref';

const MAX_HUBS = 5;
const MAX_KNOWN = 5000;
const MAX_ID_LENGTH = 200;
const MULTI_VALUES = 3;
/** More rooms than this have no photo. */
const MAX_ROOM_PHOTOS = 200;
/** Under a stronger veil a photo is no longer to be seen. */
const MAX_VEIL = 90;
const ICON = /^[a-z0-9_]{1,40}$/;
/** Of a dashboard, and of an album. */
const DASHBOARD_ID = /^[a-z0-9-]{1,40}$/i;
const SECTION_KINDS: readonly (SectionLayoutKind | 'hero')[] = [...SECTION_ORDER, 'own', 'hero'];

type Obj = Record<string, unknown>;
const isRecord = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** An id of the hub or the layout: text of a sane length, and never a name every object has, such as `__proto__`. */
const idOf = (value: unknown): string | null =>
  (typeof value === 'string' && value !== '' && value.length <= MAX_ID_LENGTH && !(value in Object.prototype) ? value : null);
const iconOf = (value: unknown): string | null => (typeof value === 'string' && ICON.test(value) ? value : null);
const nameOf = (value: unknown): string | null => cleanName(typeof value === 'string' ? value : null);

function capRef(raw: unknown): CapRef | null {
  if (!isRecord(raw)) return null;
  const deviceId = idOf(raw['deviceId']);
  const capabilityId = idOf(raw['capabilityId']);
  return deviceId !== null && capabilityId !== null ? { deviceId, capabilityId } : null;
}

/** The spec of a known kind of tile with only its own fields, or null when one of them is missing. */
function specOf(raw: unknown, id: string): TileSpec | null {
  if (!isRecord(raw)) return null;
  const size = fitSize(raw['kind'] as TileSpec['kind'], raw['size'] === 'wide' ? 'wide' : 'single');
  if (raw['kind'] === 'flow') {
    const flowId = idOf(raw['flowId']);
    const flowKind = raw['flowKind'];
    return flowId !== null && (flowKind === 'flow' || flowKind === 'advanced') ? { kind: 'flow', id, flowId, flowKind, size: 'single' } : null;
  }
  if (raw['kind'] === 'widget') return widgetSpecOf(raw, id, size);
  const deviceId = idOf(raw['deviceId']);
  if (deviceId === null) return null;
  const common = { id, deviceId, size };
  const optional = (key: string): string | null => idOf(raw[key]);
  switch (raw['kind']) {
    case 'light': {
      const dimCapabilityId = idOf(raw['dimCapabilityId']);
      return dimCapabilityId === null ? null : { kind: 'light', ...common, onoffCapabilityId: optional('onoffCapabilityId'), dimCapabilityId };
    }
    case 'switch': {
      const onoffCapabilityId = idOf(raw['onoffCapabilityId']);
      return onoffCapabilityId === null ? null : { kind: 'switch', ...common, onoffCapabilityId, detailCapabilityId: optional('detailCapabilityId') };
    }
    case 'tank':
      return { kind: 'tank', ...common, levelCapabilityId: optional('levelCapabilityId'), volumeCapabilityId: optional('volumeCapabilityId'), capacityCapabilityId: optional('capacityCapabilityId') };
    case 'button': case 'sensor': {
      const capabilityId = idOf(raw['capabilityId']);
      if (capabilityId === null) return null;
      return raw['kind'] === 'button' ? { kind: 'button', ...common, capabilityId } : { kind: 'sensor', ...common, capabilityId, showCapabilityTitle: raw['showCapabilityTitle'] === true, ...(typeof raw['trend'] === 'boolean' ? { trend: raw['trend'] } : {}) };
    }
    case 'multi': {
      const capabilityIds = list(raw['capabilityIds']).map(idOf).filter((c): c is string => c !== null).slice(0, MULTI_VALUES);
      return capabilityIds.length === 0 ? null : { kind: 'multi', ...common, capabilityIds };
    }
    case 'generic': return { kind: 'generic', ...common, capabilityId: optional('capabilityId') };
    case 'camera': {
      const imageId = optional('imageId');
      const refreshRaw = raw['refreshMode'];
      const refreshMode = refreshRaw === 'passive' || refreshRaw === 'interval' || refreshRaw === 'manual' ? refreshRaw : undefined;
      const fitRaw = raw['fit'];
      const fit = fitRaw === 'cover' || fitRaw === 'contain' ? fitRaw : undefined;
      const quickActions = list(raw['quickActions']).flatMap((entry): CameraQuickAction[] => {
        if (!isRecord(entry)) return [];
        if (entry['kind'] === 'device') {
          const targetId = idOf(entry['deviceId']);
          if (targetId === null) return [];
          const capabilityId = idOf(entry['capabilityId']);
          return [{ kind: 'device', deviceId: targetId, ...(capabilityId === null ? {} : { capabilityId }) }];
        }
        if (entry['kind'] === 'flow') {
          const flowId = idOf(entry['flowId']);
          const flowKind = entry['flowKind'];
          if (flowId === null || (flowKind !== 'flow' && flowKind !== 'advanced')) return [];
          return [{ kind: 'flow', flowId, flowKind }];
        }
        return [];
      }).slice(0, 3);
      return {
        kind: 'camera', ...common,
        ...(imageId === null ? {} : { imageId }),
        ...(refreshMode === undefined ? {} : { refreshMode }),
        ...(fit === undefined ? {} : { fit }),
        ...(quickActions.length === 0 ? {} : { quickActions }),
      };
    }
    default: return HOUSE_KINDS.includes(raw['kind'] as HouseKind) ? { kind: raw['kind'] as Exclude<HouseKind, 'camera'>, ...common } : null;
  }
}

const finite = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
/** No more of a list than this is looked at for the few that are kept. */
const LOOK_AT = 50;

/** `above` and `below`, at least one of them. */
function rangeOf(raw: unknown): LimitRange | null {
  if (!isRecord(raw)) return null;
  const above = finite(raw['above']);
  const below = finite(raw['below']);
  return above === undefined && below === undefined ? null : { ...(above === undefined ? {} : { above }), ...(below === undefined ? {} : { below }) };
}

/** One condition with only its own fields; `self` only where the tile itself can be looked at. Both sides of a number go upwards. */
function ruleOf(raw: unknown, self: boolean): ShowRule | null {
  if (!isRecord(raw)) return null;
  if ('self' in raw) return self && (raw['self'] === 'active' || raw['self'] === 'alarm') ? { self: raw['self'] } : null;
  const value = capRef(raw['value']);
  if (value === null) return null;
  if (typeof raw['is'] === 'boolean') return { value, is: raw['is'] };
  if (Array.isArray(raw['oneOf'])) {
    const oneOf = [...new Set(raw['oneOf'].slice(0, LOOK_AT).map(idOf).filter((id): id is string => id !== null))].slice(0, LIMITS.oneOf);
    return oneOf.length > 0 ? { value, oneOf } : null;
  }
  const range = rangeOf(raw);
  return range === null || (range.above !== undefined && range.below !== undefined && range.above > range.below) ? null : { value, ...range };
}

/** The conditions of a tile or section; null when none is left, which is always. */
function showOf(raw: unknown, self: boolean): ShowRule[] | null {
  const rules = list(raw).slice(0, LOOK_AT).map((rule) => ruleOf(rule, self)).filter((rule): rule is ShowRule => rule !== null).slice(0, LIMITS.rules);
  return rules.length > 0 ? rules : null;
}

/** A section, a dashboard or a room. One that is wrong is none: a wrong section never becomes the whole dashboard. */
function popupTarget(raw: Obj): PopupTarget | null {
  if (raw['boardId'] === undefined) {
    const zoneId = idOf(raw['zoneId']);
    return zoneId === null ? null : { zoneId };
  }
  const boardId = idOf(raw['boardId']);
  if (boardId === null || !DASHBOARD_ID.test(boardId)) return null;
  if (raw['sectionId'] === undefined) return { boardId };
  const sectionId = idOf(raw['sectionId']);
  return sectionId !== null && SECTION_ID.test(sectionId) ? { boardId, sectionId } : null;
}

function tapOf(raw: unknown): TapAction | null {
  if (!isRecord(raw)) return null;
  switch (raw['do']) {
    case 'open': case 'nothing': case 'rooms': return { do: raw['do'] };
    case 'flow': {
      const flowId = idOf(raw['flowId']);
      const flowKind = raw['flowKind'];
      return flowId !== null && (flowKind === 'flow' || flowKind === 'advanced') ? { do: 'flow', flowId, flowKind } : null;
    }
    case 'board': {
      // the rooms and a room are no dashboards: they have a tap of their own
      const boardId = idOf(raw['boardId']);
      return boardId !== null && DASHBOARD_ID.test(boardId) ? { do: 'board', boardId } : null;
    }
    case 'room': {
      const zoneId = idOf(raw['zoneId']);
      return zoneId === null ? null : { do: 'room', zoneId };
    }
    case 'popup': {
      const target = popupTarget(raw);
      return target === null ? null : { do: 'popup', ...target };
    }
    default: return null;
  }
}

/** What holding or a double tap does: anything a tap can, or what the tile does of itself. */
const gestureOf = (raw: unknown): GestureAction | null => (isRecord(raw) && raw['do'] === 'self' ? { do: 'self' } : tapOf(raw));

/** The limits of the values that are on the tile; null when none is left. */
function limitsOf(raw: unknown, spec: TileSpec): Limits | null {
  if (!isRecord(raw)) return null;
  const entries = limitKeys(spec).flatMap((key): [string, Limits[string]][] => {
    const entry = Object.hasOwn(raw, key) ? raw[key] : undefined;
    const warn = isRecord(entry) ? rangeOf(entry['warn']) : null;
    const alarm = isRecord(entry) ? rangeOf(entry['alarm']) : null;
    return warn || alarm ? [[key, { ...(warn ? { warn } : {}), ...(alarm ? { alarm } : {}) }]] : [];
  });
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

/** When and where a tile is shown, what its gestures do and when it is coloured; only what is there. */
function smartFieldsOf(raw: Obj, spec: TileSpec): Pick<TileLayout, 'show' | 'tap' | 'limits' | 'hold' | 'double' | 'screens'> {
  const show = showOf(raw['show'], canSelf(spec));
  const tap = isDeviceTile(spec) ? tapOf(raw['tap']) : null;
  const limits = limitsOf(raw['limits'], spec);
  const hold = isDeviceTile(spec) ? gestureOf(raw['hold']) : null;
  const double = isDeviceTile(spec) ? gestureOf(raw['double']) : null;
  const screens = screensOf(raw['screens']);
  return {
    ...(show ? { show } : {}), ...(tap ? { tap } : {}), ...(limits ? { limits } : {}),
    ...(hold ? { hold } : {}), ...(double ? { double } : {}), ...(screens ? { screens } : {}),
  };
}

/** Whole percents of a photo; the middle of it when it is wrong. */
function focusOf(raw: unknown): Focus {
  const [x, y] = list(raw).slice(0, 2).map(finite);
  const percent = (value: number): number => Math.min(100, Math.max(0, Math.round(value)));
  return x === undefined || y === undefined ? [50, 50] : [percent(x), percent(y)];
}

/** A photo behind something; null without the name of one. A veil that cannot be is one that is measured. */
export function backdropOf(raw: unknown): Backdrop | null {
  const file = isRecord(raw) ? photoRef(raw['file']) : null;
  if (!isRecord(raw) || file === null) return null;
  const veil = Math.round(finite(raw['veil']) ?? -1);
  return { file, ...(veil >= 0 && veil <= MAX_VEIL ? { veil } : {}), focus: focusOf(raw['focus']), phone: raw['phone'] !== false };
}

export function roomPhotoOf(raw: unknown): RoomPhoto | null {
  const file = isRecord(raw) ? photoRef(raw['file']) : null;
  return !isRecord(raw) || file === null ? null : { file, focus: focusOf(raw['focus']), ...(raw['page'] === false ? { page: false } : {}) };
}

/** An album with each photo once, also without photos or a name; null without an id. */
export function albumOf(raw: unknown): Album | null {
  const id = isRecord(raw) ? idOf(raw['id']) : null;
  if (!isRecord(raw) || id === null || !DASHBOARD_ID.test(id)) return null;
  const photos = list(raw['photos']).map(photoRef).filter((file): file is string => file !== null);
  return { id, name: nameOf(raw['name']) ?? '', photos: [...new Set(photos)].slice(0, LIMITS.albumPhotos) };
}

const sizeOf = (value: unknown): TileSize | null => (value === 'single' || value === 'wide' ? value : null);
const colsOf = (value: unknown): TileCols | undefined => (value === 1 || value === 2 || value === 3 || value === 4 ? value : undefined);
const rowsOf = (value: unknown): TileRows | undefined => (value === 2 || value === 3 ? value : undefined);
const spanOf = (value: unknown): SectionSpan | undefined => (value === 2 || value === 3 || value === 'full' ? value : undefined);

/** Every corner but the usual one, which is not written down. */
const CORNERS: readonly unknown[] = ['bl', 'tr', 'tl'] satisfies PanelCorner[];

/** A panel with only what it can have: a corner only over the whole screen. */
export function panelOf(raw: { hideHeader?: unknown; full?: unknown; corner?: unknown }): Extract<BoardArrangement, { kind: 'panel' }> {
  const full = raw.full === true;
  return {
    kind: 'panel',
    ...(raw.hideHeader === true ? { hideHeader: true } : {}),
    ...(full ? { full } : {}),
    ...(full && CORNERS.includes(raw.corner) ? { corner: raw.corner as PanelCorner } : {}),
  };
}

function arrangementOf(raw: unknown): BoardArrangement | undefined {
  if (!isRecord(raw)) return undefined;
  if (raw['kind'] === 'grid') {
    const columns = raw['columns'];
    return columns === 1 || columns === 2 || columns === 3 || columns === 4 ? { kind: 'grid', columns } : undefined;
  }
  if (raw['kind'] === 'pages') {
    const value = valueTextOf(raw['value'], 'greeting');
    return { kind: 'pages', ...(value ? { value } : {}) };
  }
  return raw['kind'] === 'panel' ? panelOf(raw) : undefined;
}

/** Enforces at most one non-hero section on a panel dashboard: a floor plan with all of its tiles, any other with at most one. */
function panelSections(sections: SectionLayout[]): SectionLayout[] {
  const nonHero = sections.filter((s) => s.kind !== 'hero');
  const shown = nonHero.find((s) => s.plan || s.tiles.length > 0) ?? nonHero[0];
  return shown ? [shown.plan ? shown : { ...shown, tiles: shown.tiles.slice(0, 1) }] : [];
}

const moreThanPanel = ({ tiles }: SectionLayout): boolean => tiles.length > 1;

/** A dashboard whose floor plan was taken away. A panel would keep only the first tile of it, so with more of them it is a dashboard as any other. */
export const withPanelThatFits = (dashboard: DashboardLayout): DashboardLayout =>
  (dashboard.arrangement?.kind === 'panel' && dashboard.sections?.some((section) => !section.plan && moreThanPanel(section)) ? withFields(dashboard, { arrangement: undefined }) : dashboard);

/** The widths chosen on a phone beside the automatic Overzicht; null when there are none. */
function phoneSizesOf(raw: unknown): Record<string, TileSize> | null {
  if (!isRecord(raw)) return null;
  const entries = Object.entries(raw).flatMap(([id, value]): [string, TileSize][] => {
    const size = sizeOf(value);
    return idOf(id) !== null && size !== null ? [[id, size]] : [];
  }).slice(0, LIMITS.tilesPerDashboard);
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

/** An icon of the library; null without the name of one. */
export function iconFileOf(raw: unknown): TileIconFile | null {
  const file = isRecord(raw) ? photoRef(raw['file']) : null;
  return isRecord(raw) && file !== null ? { file, ...(raw['colours'] === true ? { colours: true } : {}) } : null;
}

/** Whether this can draw a tile: a template by its id, or an own widget by that of the widget. */
const isUse = (use: unknown): use is string => isTemplateId(use) || (typeof use === 'string' && use.startsWith(WIDGET_USE) && isWidgetRef(`own:${use.slice(WIDGET_USE.length)}`));

/** What draws a tile, with the devices for it that can be read; null when it says neither what nor that it is the plain tile. */
export function tileTemplateOf(raw: unknown): TileTemplate | null {
  const use = isRecord(raw) ? raw['use'] : undefined;
  if (use === false) return { use };
  if (!isRecord(raw) || !isUse(use)) return null;
  const slots = slotsOf(raw['slots']);
  return { use, ...(slots ? { slots } : {}) };
}

function tileOf(raw: unknown): TileLayout | null {
  if (!isRecord(raw)) return null;
  const id = idOf(raw['id']);
  const spec = id === null ? null : specOf(raw['spec'], id);
  if (id === null || spec === null) return null;
  const rawCols = colsOf(raw['cols']);
  const size = rawCols !== undefined ? sizeForCols(spec.kind, rawCols) : fitSize(spec.kind, raw['size'] === 'wide' ? 'wide' : 'single');
  const cols = fitCols(spec.kind, rawCols, size);
  const rows = fitRows(spec.kind, rowsOf(raw['rows']));
  const phone = sizeOf(raw['phoneSize']);
  const photo = canPhoto(spec) ? photoRef(raw['photo']) : null;
  const iconFile = photo === null && canIconFile(spec) ? iconFileOf(raw['iconFile']) : null;
  const template = canTemplate(spec) ? tileTemplateOf(raw['template']) : null;
  const tile: TileLayout = { id, spec: { ...spec, size } as TileSpec, size, label: nameOf(raw['label']), icon: iconOf(raw['icon']), source: 'value' };
  return {
    ...tile, source: raw['source'] === 'value' && valueCapability(tile) !== null ? 'value' : 'device',
    ...(phone === null ? {} : { phoneSize: fitSize(spec.kind, phone) }),
    ...(cols === undefined ? {} : { cols }),
    ...(rows === undefined ? {} : { rows }),
    ...smartFieldsOf(raw, spec),
    ...(photo === null ? {} : { photo }),
    ...(iconFile === null ? {} : { iconFile }),
    ...(template === null ? {} : { template }),
  };
}

function heroOf(raw: unknown): HeroChoice | null {
  const main = isRecord(raw) ? capRef(raw['main']) : null;
  if (!isRecord(raw) || main === null) return null;
  const stats = list(raw['stats']).flatMap((stat): HeroValueRef[] => {
    if (isRecord(stat) && stat['net'] === true) return [{ net: true }];
    const ref = capRef(stat);
    return ref ? [ref] : [];
  });
  const nameText = valueTextOf(raw['nameText'], 'heroName');
  const lineText = valueTextOf(raw['lineText'], 'heroLine');
  return {
    main, line: capRef(raw['line']), stats: stats.slice(0, LIMITS.heroStats), name: nameOf(raw['name']),
    ...(nameText ? { nameText } : {}),
    ...(lineText ? { lineText } : {}),
  };
}

/** Ids already seen in this layout: a second one falls away. And how many floor plans, with what they take together, and the sections whose floor plan fell away. */
interface Seen { sections: Set<string>; tiles: Set<string>; plans: number; planBytes: number; unplanned: Set<string> }

const firstTime = (seen: Set<string>, id: string): boolean => !seen.has(id) && seen.add(id).has(id);

/** The readers a floor plan needs of the layout: a tap on a room is one of a tile, but with a room of its own to open. */
const PLAN_READERS: PlanReaders = {
  id: idOf,
  contact: (raw) => capRef(raw) ?? undefined,
  tap: (raw) => {
    if (isRecord(raw) && (raw['do'] === 'room' || raw['do'] === 'nothing')) return { do: raw['do'] };
    const tap = tapOf(raw);
    return tap?.do === 'board' || tap?.do === 'popup' ? tap : undefined;
  },
};
/** A stored floor plan, or null when there is none to draw. */
export const planOf = (raw: unknown): PlanView | null => readPlan(raw, PLAN_READERS);
/** The stored places of one tile on that plan; undefined for none. `was`: the plan as it was stored, when its floors can have had another size. */
export const spotsOf = (raw: unknown, plan: PlanView, spec: TileSpec, was?: unknown): PlanSpot[] | undefined => readSpots(raw, plan, spec, PLAN_READERS, was);

/**
 * The floor plan of a section and the places of its tiles, for the tiles that are kept; null when there is none, or no
 * room for it in the house: then the section is any other, with all of its tiles.
 */
function planWithSpots(raw: unknown, kept: readonly { tile: TileLayout; at: unknown }[], seen: Seen): Required<Pick<SectionLayout, 'plan' | 'tiles'>> | null {
  const plan = planOf(raw);
  if (!plan || seen.plans >= PLAN_LIMITS.plans) return null;
  let placed = 0;
  const spots = kept.map(({ tile, at }) => {
    const places = placed < PLAN_LIMITS.tiles ? spotsOf(at, plan, tile.spec, raw) : undefined;
    if (places) placed += 1;
    return places ?? [];
  });
  // weighed once when it fits: of a large one that is most of the work
  const whole = planBytes(plan, spots);
  const fitted = fitPlan(plan, spots, whole);
  const bytes = fitted && whole > PLAN_LIMITS.bytes ? planBytes(fitted.view, fitted.spots) : whole;
  if (!fitted || seen.planBytes + bytes > PLAN_LIMITS.houseBytes) return null;
  seen.plans += 1;
  seen.planBytes += bytes;
  return { plan: fitted.view, tiles: kept.map(({ tile }, i) => (fitted.spots[i]!.length > 0 ? { ...tile, at: [...fitted.spots[i]!] } : tile)) };
}

function sectionOf(raw: unknown, seen: Seen, room: number): SectionLayout | null {
  if (!isRecord(raw)) return null;
  const id = idOf(raw['id']);
  const kind = raw['kind'] as SectionLayout['kind'];
  if (id === null || !SECTION_ID.test(id) || !SECTION_KINDS.includes(kind) || !firstTime(seen.sections, id)) return null;
  const show = kind === 'hero' ? null : showOf(raw['show'], false);
  const screens = kind === 'hero' ? undefined : screensOf(raw['screens']);
  const span = spanOf(raw['span']);
  const frame = kind !== 'hero' && raw['frame'] === false ? false : undefined;
  const heading = kind !== 'hero' && raw['heading'] === false ? false : undefined;
  const folded = kind !== 'hero' && raw['folded'] === true;
  const title = kind === 'hero' ? undefined : valueTextOf(raw['title'], 'title');
  const counter = kind !== 'hero' && raw['counter'] === false ? false : undefined;
  const backdrop = kind === 'hero' ? null : backdropOf(raw['backdrop']);
  const kept = (kind === 'hero' ? [] : list(raw['tiles'])).flatMap((entry) => {
    const tile = tileOf(entry);
    // a place says nothing without a floor plan, so a tile by itself does not read it
    return tile && firstTime(seen.tiles, tile.id) ? [{ tile, at: (entry as Obj)['at'] }] : [];
  }).slice(0, room);
  const drawn = kind === 'own' ? planWithSpots(raw['plan'], kept, seen) : null;
  if (kind === 'own' && isRecord(raw['plan']) && !drawn) seen.unplanned.add(id);
  return {
    id, kind, column: raw['column'] === 'right' ? 'right' : 'left', name: nameOf(raw['name']), icon: iconOf(raw['icon']), tiles: drawn?.tiles ?? kept.map(({ tile }) => tile),
    hero: kind === 'hero' ? heroOf(raw['hero']) : null, ...(kind === 'own' && idOf(raw['zone']) !== null ? { zone: idOf(raw['zone'])! } : {}),
    ...(show ? { show } : {}),
    ...(screens ? { screens } : {}),
    ...(span === undefined ? {} : { span }),
    ...(frame === false ? { frame: false as const } : {}),
    ...(heading === false ? { heading: false as const } : {}),
    ...(folded ? { folded } : {}),
    ...(title ? { title } : {}),
    ...(counter === false ? { counter: false as const } : {}),
    ...(backdrop ? { backdrop } : {}),
    ...(drawn ? { plan: drawn.plan } : {}),
  };
}

function sectionsOf(raw: unknown[], seen: Seen): SectionLayout[] {
  const sections: SectionLayout[] = [];
  let room: number = LIMITS.tilesPerDashboard;
  let hasHero = false;
  let photos = 0;
  for (const entry of raw) {
    if (sections.length >= LIMITS.sectionsPerDashboard) break;
    const section = sectionOf(entry, seen, room);
    if (!section || (section.kind === 'hero' && hasHero)) continue;
    hasHero ||= section.kind === 'hero';
    room -= section.tiles.length;
    if (section.backdrop && (photos += 1) > LIMITS.photoSections) delete section.backdrop;
    sections.push(section);
  }
  return sections;
}

function dashboardOf(raw: unknown, ids: Set<string>, seen: Seen): DashboardLayout | null {
  if (!isRecord(raw)) return null;
  const id = idOf(raw['id']);
  if (id === null || !DASHBOARD_ID.test(id) || !firstTime(ids, id)) return null;
  const rawSections = Array.isArray(raw['sections']) ? sectionsOf(raw['sections'], seen) : id === OVERVIEW_ID ? null : [];
  const read = rawSections === null ? undefined : arrangementOf(raw['arrangement']);
  // the Overzicht is for every device
  const chosen = id === OVERVIEW_ID && read?.kind === 'pages' ? undefined : read;
  // no tile goes along with a floor plan that falls away
  const arrangement = chosen?.kind === 'panel' && rawSections?.some((section) => seen.unplanned.has(section.id) && moreThanPanel(section)) ? undefined : chosen;
  const sections = rawSections !== null && arrangement?.kind === 'panel' ? panelSections(rawSections) : rawSections;
  const chart = HERO_CHARTS.find((one) => one === raw['chart']);
  const phoneSizes = sections === null ? phoneSizesOf(raw['phoneSizes']) : null;
  const greeting = valueTextOf(raw['greeting'], 'greeting');
  const backdrop = backdropOf(raw['backdrop']);
  return {
    id, name: nameOf(raw['name']), icon: iconOf(raw['icon']), sections,
    ...(chart ? { chart } : {}),
    ...(phoneSizes ? { phoneSizes } : {}),
    ...(arrangement ? { arrangement } : {}),
    ...(greeting ? { greeting } : {}),
    ...((raw['inBar'] === false || arrangement?.kind === 'pages') && id !== OVERVIEW_ID ? { inBar: false } : {}),
    ...(backdrop ? { backdrop } : {}),
  };
}

/** The dashboards of a stored layout or a file: what is wrong falls away, the Overzicht always exists. Null when it is no list. */
export function normalizeDashboards(raw: unknown): DashboardLayout[] | null {
  if (!Array.isArray(raw)) return null;
  const ids = new Set<string>();
  const seen: Seen = { sections: new Set(), tiles: new Set(), plans: 0, planBytes: 0, unplanned: new Set() };
  const all: DashboardLayout[] = [];
  let own = 0;
  for (const entry of raw) {
    const isOverview = isRecord(entry) && entry['id'] === OVERVIEW_ID;
    if (!isOverview && own >= LIMITS.dashboards - 1) continue;
    const dashboard = dashboardOf(entry, ids, seen);
    if (!dashboard) continue;
    if (!isOverview) own += 1;
    all.push(dashboard);
  }
  return ids.has(OVERVIEW_ID) ? all : [...defaultHubLayout().dashboards, ...all];
}

/**
 * Dashboards as text, to tell whether they are the same: as they are read back once they are kept. Until then their
 * fields stand in the order in which they were chosen, and the spec of a tile can still have the width it had before.
 */
export const dashboardsText = (dashboards: DashboardLayout[]): string => JSON.stringify(normalizeDashboards(dashboards));

/** The devices each theme names, for themes there can be; undefined when there are none. */
function themeSlotsOf(raw: unknown): Record<string, Slots> | undefined {
  const themes = Object.entries(isRecord(raw) ? raw : {}).flatMap(([id, value]): [string, Slots][] => {
    const slots = isThemeId(id) ? slotsOf(value) : undefined;
    return slots ? [[id, slots]] : [];
  }).slice(0, LIMITS_LOOKS.themes);
  return themes.length > 0 ? Object.fromEntries(themes) : undefined;
}

/** The photos of rooms, by the ids of their zones; undefined when there are none. */
function roomPhotosOf(raw: unknown): Record<string, RoomPhoto> | undefined {
  const photos = Object.entries(isRecord(raw) ? raw : {}).flatMap(([id, value]): [string, RoomPhoto][] => {
    const photo = idOf(id) === null || id === NO_ROOM ? null : roomPhotoOf(value);
    return photo ? [[id, photo]] : [];
  }).slice(0, MAX_ROOM_PHOTOS);
  return photos.length > 0 ? Object.fromEntries(photos) : undefined;
}

/** The albums, each id once; undefined when there are none. */
function albumsOf(raw: unknown): Album[] | undefined {
  const ids = new Set<string>();
  const albums = list(raw).map(albumOf).filter((album): album is Album => album !== null && firstTime(ids, album.id)).slice(0, LIMITS.albums);
  return albums.length > 0 ? albums : undefined;
}

/** A number of decimals that can be chosen. */
export const isPlaces = (raw: unknown): raw is number => Number.isInteger(raw) && (raw as number) >= 0 && (raw as number) <= LIMITS.mostPlaces;

/** The decimals of values, by their refs; undefined when none are chosen. */
function placesOf(raw: unknown): Record<string, number> | undefined {
  const places = Object.entries(isRecord(raw) ? raw : {}).filter((entry): entry is [string, number] => idOf(entry[0]) !== null && isPlaces(entry[1])).slice(0, LIMITS.places);
  return places.length > 0 ? Object.fromEntries(places) : undefined;
}

export type HubChoices = Pick<HubLayout, 'grouping' | 'rooms' | 'roomsOpen' | 'themeSlots' | 'houseSlots' | 'backdrop' | 'roomPhotos' | 'albums' | 'places'>;

/** What is chosen for the whole hub; absent as long as nothing is. */
export function hubChoices(raw: Record<string, unknown>): HubChoices {
  const themeSlots = themeSlotsOf(raw['themeSlots']);
  const houseSlots = slotsOf(raw['houseSlots']);
  const backdrop = backdropOf(raw['backdrop']);
  const roomPhotos = roomPhotosOf(raw['roomPhotos']);
  const albums = albumsOf(raw['albums']);
  const places = placesOf(raw['places']);
  return {
    ...(raw['grouping'] === 'zone' ? { grouping: 'zone' } : {}),
    ...(raw['rooms'] === false ? { rooms: false } : {}),
    ...(raw['roomsOpen'] === 'popup' ? { roomsOpen: 'popup' } : {}),
    ...(themeSlots ? { themeSlots } : {}),
    ...(houseSlots ? { houseSlots } : {}),
    ...(backdrop ? { backdrop } : {}),
    ...(roomPhotos ? { roomPhotos } : {}),
    ...(albums ? { albums } : {}),
    ...(places ? { places } : {}),
  };
}

/** Whether the same is chosen for the whole hub in both. */
export const sameChoices = (a: HubChoices, b: HubChoices): boolean => JSON.stringify(hubChoices({ ...a })) === JSON.stringify(hubChoices({ ...b }));

/** A layout with the choices for the whole hub of another. */
export function withHubChoices(layout: HubLayout, from: HubChoices): HubLayout {
  const {
    grouping: _grouping, rooms: _rooms, roomsOpen: _roomsOpen, themeSlots: _themeSlots, houseSlots: _houseSlots, backdrop: _backdrop, roomPhotos: _roomPhotos, albums: _albums, places: _places, ...rest
  } = layout;
  return { ...rest, ...hubChoices({ ...from }) };
}

type Wins = 'here' | 'there';
const sorted = (_key: string, value: unknown): unknown => (isRecord(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value);
/** Whether one choice is the same as another. The order in which places or fields were written down says nothing; that of a list, such as the photos of an album, does. */
export const sameChoice = (a: unknown, b: unknown): boolean => JSON.stringify(a, sorted) === JSON.stringify(b, sorted);

/** One choice: what changed from `before` to `mine` counts, unless it changed there as well and `there` wins. What `own` has came from here, so it was not changed there. */
function pick<T>(theirs: T, before: T, mine: T, own: readonly T[], wins: Wins): T {
  const from = own.some((one) => sameChoice(one, theirs)) ? theirs : before;
  return sameChoice(mine, from) || (wins === 'there' && !sameChoice(theirs, from)) ? theirs : mine;
}

type Merge<T> = (theirs: T | undefined, before: T | undefined, mine: T | undefined, own: readonly (T | undefined)[]) => T | undefined;
/** Choices by their ids. */
type ById<T> = ReadonlyMap<string, T>;

/** Choices that count one by one, each by `merge`: at most `most` of them, and what is there goes before what comes to it. */
function mergeEach<T>(most: number, theirs: ById<T>, before: ById<T>, mine: ById<T>, sent: readonly ById<T>[], merge: Merge<T>): [string, T][] {
  const ids = [...theirs.keys()];
  // what is not there comes after what it stands after here
  let place = 0;
  for (const id of mine.keys()) {
    if (!theirs.has(id)) ids.splice(place, 0, id);
    place = ids.indexOf(id) + 1;
  }
  const all = ids.flatMap((id): [string, T][] => {
    const one = merge(theirs.get(id), before.get(id), mine.get(id), sent.map((choices) => choices.get(id)));
    return one === undefined ? [] : [[id, one]];
  });
  let room = most - all.filter(([id]) => theirs.has(id)).length;
  return all.filter(([id]) => theirs.has(id) || (room -= 1) >= 0);
}

const entries = <T>(record: Record<string, T> | undefined): ById<T> => new Map(Object.entries(record ?? {}));

/** The devices of one theme, or of the house, merged place by place as in mergeChoices; undefined when none is left. */
export function mergeSlots(there: Slots | undefined, was: Slots | undefined, here: Slots | undefined, wins: Wins, sent: readonly (Slots | undefined)[] = []): Slots | undefined {
  const slots = mergeEach<SlotBinding>(VALUE_TEXT_LIMITS.slots, entries(there), entries(was), entries(here), sent.map(entries), (theirs, before, mine, own) => pick(theirs, before, mine, own, wins));
  return slots.length > 0 ? Object.fromEntries(slots) : undefined;
}

/**
 * The choices of `there`, which are saved, with what changed from `was` to `here` put in. The photos of rooms count one by
 * one, and so do the albums, the decimals of values and the places for a device of each theme and of the house, so a change there of another one
 * stays. What changed on both sides is taken from the one that `wins`. With no room for all of them what is there stays,
 * and the last of what comes to it does not. `sent`: what came from here and can be there already: what is there just so
 * was not changed there. `places` as a whole: all of those of one theme, or of the house, are one choice, as in an edit.
 */
export function mergeChoices(there: HubChoices, was: HubChoices, here: HubChoices, wins: Wins, sent: readonly HubChoices[] = [], places: 'each' | 'whole' = 'each'): HubChoices {
  const one = <T>(theirs: T, before: T, mine: T, own: readonly T[]): T => pick(theirs, before, mine, own, wins);
  const chosen = <K extends keyof HubChoices>(key: K): HubChoices[K] => one(there[key], was[key], here[key], sent.map((choices) => choices[key]));
  const slots: Merge<Slots> = places === 'whole' ? one : (theirs, before, mine, own) => mergeSlots(theirs, before, mine, wins, own);
  const eachOf = <T>(most: number, list: (choices: HubChoices) => ById<T>, merge: Merge<T>): [string, T][] => mergeEach(most, list(there), list(was), list(here), sent.map(list), merge);
  return hubChoices({
    grouping: chosen('grouping'), rooms: chosen('rooms'), roomsOpen: chosen('roomsOpen'),
    themeSlots: Object.fromEntries(eachOf(LIMITS_LOOKS.themes, (choices) => entries(choices.themeSlots), slots)),
    houseSlots: slots(there.houseSlots, was.houseSlots, here.houseSlots, sent.map((choices) => choices.houseSlots)),
    backdrop: chosen('backdrop'),
    roomPhotos: Object.fromEntries(eachOf(MAX_ROOM_PHOTOS, (choices) => entries(choices.roomPhotos), one)),
    albums: eachOf(LIMITS.albums, (choices) => new Map((choices.albums ?? []).map((album) => [album.id, album])), one).map(([, album]) => album),
    places: Object.fromEntries(eachOf(LIMITS.places, (choices) => entries(choices.places), one)),
  });
}

/** A stored layout, checked field by field: what is wrong falls away, the Overzicht always exists. Null when nothing usable is left. */
export function normalizeHubLayout(raw: unknown): HubLayout | null {
  const dashboards = isRecord(raw) ? normalizeDashboards(raw['dashboards']) : null;
  if (!isRecord(raw) || dashboards === null) return null;
  const known = [...new Set(list(raw['known']).map(idOf).filter((ref): ref is string => ref !== null))].slice(0, MAX_KNOWN);
  const names = Object.entries(isRecord(raw['names']) ? raw['names'] : {})
    .filter((entry): entry is [string, string] => idOf(entry[0]) !== null && typeof entry[1] === 'string')
    .slice(0, MAX_KNOWN)
    .map(([ref, name]): [string, string] => [ref, name.slice(0, MAX_ID_LENGTH)]);
  return { dashboards, known, names: Object.fromEntries(names), ...hubChoices(raw) };
}

/** The stored layouts per Homey id; the last ones count, because the hub in use is always written last. */
export function normalizeLayouts(raw: unknown): Record<string, HubLayout> {
  if (!isRecord(raw)) return {};
  const layouts = Object.entries(raw).flatMap(([homeyId, value]): [string, HubLayout][] => {
    const layout = isHomeyId(homeyId) ? normalizeHubLayout(value) : null;
    return layout ? [[homeyId, layout]] : [];
  });
  return Object.fromEntries(layouts.slice(-MAX_HUBS));
}
