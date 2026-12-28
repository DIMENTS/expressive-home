import {
  HOUSE_KINDS, isDeviceTile, SECTION_ORDER,
  type CameraQuickAction, type CapRef, type HouseKind, type LimitRange, type Limits, type SectionLayoutKind, type SectionSpan, type ShowRule, type TapAction, type TileCols, type TileRows, type TileSize, type TileSpec } from '../dashboard/types';
import { isHomeyId } from '../homey/routes';
import { cleanName, valueCapability } from '../layout/refs';
import { canSelf, limitKeys } from '../layout/smart';
import { fitCols, fitRows, fitSize, sizeForCols } from '../layout/tiles';
import {
  defaultHubLayout, LIMITS, OVERVIEW_ID,
  type BoardArrangement, type DashboardLayout, type HeroChoice, type HeroValueRef, type HubLayout, type SectionLayout, type TileLayout, HERO_CHARTS } from '../layout/types';
import { SECTION_ID } from './config';
import { widgetSpecOf } from '../widgets/widget-ref';

const MAX_HUBS = 5;
const MAX_KNOWN = 5000;
const MAX_ID_LENGTH = 200;
const MULTI_VALUES = 3;
const ICON = /^[a-z0-9_]{1,40}$/;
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
    default: return null;
  }
}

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

/** When a tile is shown, what a tap does and when it is coloured; only what is there. */
function smartFieldsOf(raw: Obj, spec: TileSpec): Pick<TileLayout, 'show' | 'tap' | 'limits'> {
  const show = showOf(raw['show'], canSelf(spec));
  const tap = isDeviceTile(spec) ? tapOf(raw['tap']) : null;
  const limits = limitsOf(raw['limits'], spec);
  return { ...(show ? { show } : {}), ...(tap ? { tap } : {}), ...(limits ? { limits } : {}) };
}

const sizeOf = (value: unknown): TileSize | null => (value === 'single' || value === 'wide' ? value : null);
const colsOf = (value: unknown): TileCols | undefined => (value === 1 || value === 2 || value === 3 || value === 4 ? value : undefined);
const rowsOf = (value: unknown): TileRows | undefined => (value === 2 || value === 3 ? value : undefined);
const spanOf = (value: unknown): SectionSpan | undefined => (value === 2 || value === 3 || value === 'full' ? value : undefined);

function arrangementOf(raw: unknown): BoardArrangement | undefined {
  if (!isRecord(raw)) return undefined;
  if (raw['kind'] === 'grid') {
    const columns = raw['columns'];
    return columns === 1 || columns === 2 || columns === 3 || columns === 4 ? { kind: 'grid', columns } : undefined;
  }
  if (raw['kind'] === 'panel') {
    return raw['hideHeader'] === true ? { kind: 'panel', hideHeader: true } : { kind: 'panel' };
  }
  return undefined;
}

/** Enforces at most one non-hero section with at most one tile on a panel dashboard. */
function panelSections(sections: SectionLayout[]): SectionLayout[] {
  const nonHero = sections.filter((s) => s.kind !== 'hero');
  const withTile = nonHero.find((s) => s.tiles.length > 0);
  if (withTile) return [{ ...withTile, tiles: withTile.tiles.slice(0, 1) }];
  return nonHero.slice(0, 1);
}

/** The widths chosen on a phone beside the automatic Overzicht; null when there are none. */
function phoneSizesOf(raw: unknown): Record<string, TileSize> | null {
  if (!isRecord(raw)) return null;
  const entries = Object.entries(raw).flatMap(([id, value]): [string, TileSize][] => {
    const size = sizeOf(value);
    return idOf(id) !== null && size !== null ? [[id, size]] : [];
  }).slice(0, LIMITS.tilesPerDashboard);
  return entries.length > 0 ? Object.fromEntries(entries) : null;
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
  const tile: TileLayout = { id, spec: { ...spec, size } as TileSpec, size, label: nameOf(raw['label']), icon: iconOf(raw['icon']), source: 'value' };
  return {
    ...tile, source: raw['source'] === 'value' && valueCapability(tile) !== null ? 'value' : 'device',
    ...(phone === null ? {} : { phoneSize: fitSize(spec.kind, phone) }),
    ...(cols === undefined ? {} : { cols }),
    ...(rows === undefined ? {} : { rows }),
    ...smartFieldsOf(raw, spec),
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
  return { main, line: capRef(raw['line']), stats: stats.slice(0, LIMITS.heroStats), name: nameOf(raw['name']) };
}

/** Ids already seen in this layout: a second one falls away. */
interface Seen { sections: Set<string>; tiles: Set<string> }

const firstTime = (seen: Set<string>, id: string): boolean => !seen.has(id) && seen.add(id).has(id);

function sectionOf(raw: unknown, seen: Seen, room: number): SectionLayout | null {
  if (!isRecord(raw)) return null;
  const id = idOf(raw['id']);
  const kind = raw['kind'] as SectionLayout['kind'];
  if (id === null || !SECTION_ID.test(id) || !SECTION_KINDS.includes(kind) || !firstTime(seen.sections, id)) return null;
  const show = kind === 'hero' ? null : showOf(raw['show'], false);
  const span = spanOf(raw['span']);
  const frame = kind !== 'hero' && raw['frame'] === false ? false : undefined;
  const heading = kind !== 'hero' && raw['heading'] === false ? false : undefined;
  const tiles = kind === 'hero' ? [] : list(raw['tiles']).map(tileOf).filter((tile): tile is TileLayout => tile !== null && firstTime(seen.tiles, tile.id)).slice(0, room);
  return {
    id, kind, column: raw['column'] === 'right' ? 'right' : 'left', name: nameOf(raw['name']), icon: iconOf(raw['icon']), tiles,
    hero: kind === 'hero' ? heroOf(raw['hero']) : null, ...(kind === 'own' && idOf(raw['zone']) !== null ? { zone: idOf(raw['zone'])! } : {}),
    ...(show ? { show } : {}),
    ...(span === undefined ? {} : { span }),
    ...(frame === false ? { frame: false as const } : {}),
    ...(heading === false ? { heading: false as const } : {}),
  };
}

function sectionsOf(raw: unknown[], seen: Seen): SectionLayout[] {
  const sections: SectionLayout[] = [];
  let room: number = LIMITS.tilesPerDashboard;
  let hasHero = false;
  for (const entry of raw) {
    if (sections.length >= LIMITS.sectionsPerDashboard) break;
    const section = sectionOf(entry, seen, room);
    if (!section || (section.kind === 'hero' && hasHero)) continue;
    hasHero ||= section.kind === 'hero';
    room -= section.tiles.length;
    sections.push(section);
  }
  return sections;
}

function dashboardOf(raw: unknown, ids: Set<string>, seen: Seen): DashboardLayout | null {
  if (!isRecord(raw)) return null;
  const id = idOf(raw['id']);
  if (id === null || !DASHBOARD_ID.test(id) || !firstTime(ids, id)) return null;
  const rawSections = Array.isArray(raw['sections']) ? sectionsOf(raw['sections'], seen) : id === OVERVIEW_ID ? null : [];
  const arrangement = rawSections === null ? undefined : arrangementOf(raw['arrangement']);
  const sections = rawSections !== null && arrangement?.kind === 'panel' ? panelSections(rawSections) : rawSections;
  const chart = HERO_CHARTS.find((one) => one === raw['chart']);
  const phoneSizes = sections === null ? phoneSizesOf(raw['phoneSizes']) : null;
  return {
    id, name: nameOf(raw['name']), icon: iconOf(raw['icon']), sections,
    ...(chart ? { chart } : {}),
    ...(phoneSizes ? { phoneSizes } : {}),
    ...(arrangement ? { arrangement } : {}),
  };
}

/** The dashboards of a stored layout or a file: what is wrong falls away, the Overzicht always exists. Null when it is no list. */
export function normalizeDashboards(raw: unknown): DashboardLayout[] | null {
  if (!Array.isArray(raw)) return null;
  const ids = new Set<string>();
  const seen: Seen = { sections: new Set(), tiles: new Set() };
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

/** What is chosen for the whole hub; absent as long as nothing is. */
export const hubChoices = (raw: Record<string, unknown>): Pick<HubLayout, 'grouping' | 'rooms'> =>
  ({ ...(raw['grouping'] === 'zone' ? { grouping: 'zone' } : {}), ...(raw['rooms'] === false ? { rooms: false } : {}) });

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
