import { isDeviceTile, type CapRef, type GestureAction, type Limits, type SectionSpan, type ShowRule, type TapAction, type TileCols, type TileRows, type TileSize } from '../dashboard/types';
import { housePlans, planBytes, withinPlan } from '../plan/size';
import { PLAN_LIMITS, type PlanDoor, type PlanSpot, type PlanView } from '../plan/types';
import type { ScreenKind } from '../smart/screens';
import { albumOf, backdropOf, hubChoices, iconFileOf, isPlaces, panelOf, planOf, roomPhotoOf, sameChoice, spotsOf, tileTemplateOf, withPanelThatFits } from '../storage/layout-normalize';
import { canTemplate, type TileTemplate } from '../templates/types';
import { isThemeId, LIMITS_LOOKS } from '../theme/theme-file';
import { slotsOf, valueTextOf, type Slots, type ValueText } from '../value-text/types';
import { STORE_ID } from '../widgets/stores';
import { normalizeWidgetSettings } from '../widgets/widget-ref';
import { isPages, pagesFit, pagesOf } from './pages';
import { canPhoto, mapPhotos, photoRef } from './photos';
import { capRefs, cleanName, isNet, tileRefs } from './refs';
import { each, withFields, withoutLostThemes, withoutSlots } from './slots';
import { fitLimits, isSelfRule, ruleRefs, screensOf } from './smart';
import { canIconFile, fitCols, fitRows, fitSize, sizeForCols } from './tiles';
import { flowRef, LIMITS, OVERVIEW_ID, panelSectionId, type Album, type Backdrop, type BoardArrangement, type Column, type DashboardLayout, type HeroChart, type HeroChoice, type HubLayout, type RoomPhoto, type SectionLayout, type TileIconFile, type TileLayout, valueRef } from './types';

export type LayoutEdit =
  | { type: 'move-tile'; dashboardId: string; tileId: string; toSectionId: string; index: number }
  | { type: 'remove-tile'; dashboardId: string; tileId: string }
  | { type: 'add-tiles'; dashboardId: string; sectionId: string; tiles: TileLayout[] }
  /**
   * Another `size` is the width on a phone too, unless the patch has its own `phoneSize`. Null takes the conditions,
   * the own tap, the limits, what holding or a double tap does, the choice of screens, the photo, the icon of the library or
   * the template away; the limits of a value no longer on the tile go along. In the place of the icon stands one choice: a
   * photo takes the icon of the library away and the other way round, both leave `icon`, and another `icon` takes both
   * away. A template goes whole, with all of its devices.
   */
  | { type: 'set-tile'; dashboardId: string; tileId: string; patch: TilePatch }
  /** Null takes them away. */
  | { type: 'set-section-show'; dashboardId: string; sectionId: string; show: ShowRule[] | null }
  /** Never the hero; null, none and all of them is every screen. */
  | { type: 'set-section-screens'; dashboardId: string; sectionId: string; screens: ScreenKind[] | null }
  /** The width on a phone alone; on the automatic Overzicht it is kept beside it, which stays automatic. */
  | { type: 'set-phone-size'; dashboardId: string; tileId: string; size: TileSize }
  /** `index` counts within the section's column, here and in move-section. */
  | { type: 'add-section'; dashboardId: string; section: SectionLayout; index: number }
  | { type: 'move-section'; dashboardId: string; sectionId: string; column: Column; index: number }
  | { type: 'reorder-section'; dashboardId: string; sectionId: string; index: number }
  /**
   * `title` is the title with values in it and `counter` what stands beside it: absent leaves them as they are, null
   * takes them away. Never on the hero.
   */
  | { type: 'set-section'; dashboardId: string; sectionId: string; name: string | null; icon: string | null; title?: ValueText | null; counter?: false | null }
  | { type: 'set-section-display'; dashboardId: string; sectionId: string; span?: SectionSpan | null; frame?: boolean; heading?: boolean; folded?: boolean }
  | { type: 'remove-section'; dashboardId: string; sectionId: string }
  | { type: 'set-hero'; dashboardId: string; hero: HeroChoice | null }
  | { type: 'add-dashboard'; dashboard: DashboardLayout }
  | { type: 'set-dashboard'; dashboardId: string; name: string | null; icon: string | null }
  /**
   * For a panel `keepTileId` is the tile that stays: the first one when it is absent or not there, none with null.
   * `keepPlanId` is the section with a floor plan that stays instead, whole.
   */
  | { type: 'set-arrangement'; dashboardId: string; arrangement: BoardArrangement | null; keepTileId?: string | null; keepPlanId?: string }
  /** What stands beside the time on a dashboard for a small panel; null takes it away. */
  | { type: 'set-pages-value'; dashboardId: string; value: ValueText | null }
  | { type: 'set-panel-tile'; dashboardId: string; tile: TileLayout | null }
  /**
   * The floor plan of an own section, and the places of its tiles, in one step. Absent leaves the plan as it is, null takes it
   * away with every place: every tile stays, so a panel with more than one of them is a dashboard as any other after it.
   * `at`: the places of the tiles it names, on that plan; none takes a tile off it.
   */
  | { type: 'set-plan'; dashboardId: string; sectionId: string; plan?: PlanView | null; at?: Readonly<Record<string, readonly PlanSpot[]>> }
  /** A copy of a section with a floor plan fills a panel, with all of its tiles; one that is elsewhere too gets an id of its own. */
  | { type: 'set-panel-plan'; dashboardId: string; section: SectionLayout }
  | { type: 'set-chart'; dashboardId: string; chart: HeroChart | null }
  /** Whether a dashboard stands in the bar; the Overzicht always does. */
  | { type: 'set-in-bar'; dashboardId: string; shown: boolean }
  /** Null is the greeting of the Overzicht again, and there the usual one. */
  | { type: 'set-greeting'; dashboardId: string; greeting: ValueText | null }
  /**
   * The photo behind a dashboard; on the automatic Overzicht too, which stays automatic. `all`: what stands behind every
   * dashboard from now on, in the same step; absent leaves that. Null takes one away, here and in the two after this.
   */
  | { type: 'set-backdrop'; dashboardId: string; backdrop: Backdrop | null; all?: Backdrop | null }
  | { type: 'set-section-backdrop'; dashboardId: string; sectionId: string; backdrop: Backdrop | null }
  | { type: 'set-room-photo'; roomId: string; photo: RoomPhoto | null }
  /** Takes the place of the album with its id, or comes after the others. */
  | { type: 'set-album'; album: Album }
  | { type: 'remove-album'; id: string }
  /** `from` and `to`: 'asset:' and a name, as everywhere in a layout. */
  | { type: 'rename-photo'; from: string; to: string }
  /** The same for an icon of the library, on every tile that has it. */
  | { type: 'rename-icon-file'; from: string; to: string }
  /** The name of what a widget keeps, on every tile with that store: it stands in their settings. */
  | { type: 'set-store-title'; store: string; title: string }
  /**
   * The devices for the places of a theme, or of the house: always all of them, whoever changes one sends the others along.
   * Null or none takes them away; when one of them cannot be kept, they all stay as they were.
   */
  | { type: 'set-theme-slots'; themeId: string; slots: Slots | null }
  | { type: 'set-house-slots'; slots: Slots | null }
  /** How many decimals a value has wherever it is shown; null leaves that to the app. */
  | { type: 'set-places'; ref: CapRef; places: number | null }
  | { type: 'move-dashboard'; dashboardId: string; index: number }
  | { type: 'remove-dashboard'; dashboardId: string }
  | { type: 'know'; refs: string[] }
  | { type: 'forget-gone'; refs: string[] };

export type TilePatch = Partial<Pick<TileLayout, 'spec' | 'size' | 'label' | 'icon' | 'phoneSize'>> & {
  cols?: TileCols | null; rows?: TileRows | null; show?: ShowRule[] | null; tap?: TapAction | null; limits?: Limits | null; photo?: string | null;
  hold?: GestureAction | null; double?: GestureAction | null; screens?: ScreenKind[] | null; iconFile?: TileIconFile | null; template?: TileTemplate | null;
};

type Loose = Omit<TileLayout, 'cols' | 'rows' | 'show' | 'tap' | 'limits' | 'hold' | 'double' | 'screens' | 'photo' | 'iconFile' | 'template'> & {
  cols?: TileCols | null; rows?: TileRows | null; show?: ShowRule[] | null; tap?: TapAction | null; limits?: Limits | null; photo?: string | null;
  hold?: GestureAction | null; double?: GestureAction | null; screens?: ScreenKind[] | null; iconFile?: TileIconFile | null; template?: TileTemplate | null;
};

/**
 * A tile with only the sizes, conditions, gestures, limits, screens, photo, icon of the library, template and places on a
 * floor plan it can have; empty or null is none.
 */
function settled(tile: Loose): TileLayout {
  const { cols, rows, show, tap, limits, hold, double, screens: chosen, photo, iconFile, template, at, ...rest } = tile;
  const size = fitSize(tile.spec.kind, rest.size);
  const nextCols = fitCols(tile.spec.kind, cols ?? undefined, size);
  const nextRows = fitRows(tile.spec.kind, rows ?? undefined);
  const fitted = fitLimits(tile.spec, limits ?? undefined);
  const screens = screensOf(chosen);
  return {
    ...rest,
    size,
    ...(nextCols === undefined ? {} : { cols: nextCols }),
    ...(nextRows === undefined ? {} : { rows: nextRows }),
    ...(show && show.length > 0 ? { show: show.slice(0, LIMITS.rules) } : {}),
    ...(tap && isDeviceTile(tile.spec) ? { tap } : {}),
    ...(fitted ? { limits: fitted } : {}),
    ...(hold && isDeviceTile(tile.spec) ? { hold } : {}),
    ...(double && isDeviceTile(tile.spec) ? { double } : {}),
    ...(screens ? { screens } : {}),
    ...(photo && canPhoto(tile.spec) ? { photo } : {}),
    ...(iconFile && canIconFile(tile.spec) && !(photo && canPhoto(tile.spec)) ? { iconFile } : {}),
    ...(template && canTemplate(tile.spec) ? { template } : {}),
    ...(at && tile.spec.kind !== 'widget' ? { at } : {}),
  };
}

/** Applies a TilePatch while keeping size, cols, rows and phoneSize synchronized. */
function patchTile(tile: TileLayout, rawPatch: TilePatch): TileLayout {
  const spec = rawPatch.spec ?? tile.spec;
  const kind = spec.kind;
  let nextSize: TileSize;
  let nextCols: TileCols | undefined;
  if (rawPatch.cols !== undefined) {
    if (rawPatch.cols === null) {
      nextSize = fitSize(kind, rawPatch.size ?? tile.size);
      nextCols = undefined;
    } else {
      nextSize = sizeForCols(kind, rawPatch.cols);
      nextCols = fitCols(kind, rawPatch.cols, nextSize);
    }
  } else if (rawPatch.size !== undefined) {
    nextSize = fitSize(kind, rawPatch.size);
    nextCols = undefined;
  } else {
    nextSize = fitSize(kind, tile.size);
    nextCols = fitCols(kind, tile.cols, nextSize);
  }
  const nextRows = rawPatch.rows !== undefined
    ? (rawPatch.rows === null ? undefined : fitRows(kind, rawPatch.rows))
    : fitRows(kind, tile.rows);
  const follows = nextSize !== tile.size && rawPatch.phoneSize === undefined && kind !== 'flow';
  const label = rawPatch.label === undefined ? tile.label : cleanName(rawPatch.label);
  // one choice for one place: a new photo first, then a new icon of the library, then another icon; one that cannot be
  // kept leaves what there is
  const photo = canPhoto(spec) ? photoRef(rawPatch.photo) : null;
  const iconFile = photo === null && canIconFile(spec) ? iconFileOf(rawPatch.iconFile) : null;
  const goes = (chosen: unknown): boolean => chosen === null || photo !== null || iconFile !== null || (chosen === undefined && rawPatch.icon !== undefined);
  return settled({
    ...tile,
    ...rawPatch,
    spec,
    size: nextSize,
    cols: nextCols ?? null,
    rows: nextRows ?? null,
    label,
    photo: photo ?? (goes(rawPatch.photo) ? null : tile.photo),
    iconFile: iconFile ?? (goes(rawPatch.iconFile) ? null : tile.iconFile),
    template: rawPatch.template === null ? null : tileTemplateOf(rawPatch.template) ?? tile.template ?? null,
    ...(follows ? { phoneSize: nextSize } : rawPatch.phoneSize !== undefined ? { phoneSize: fitSize(kind, rawPatch.phoneSize) } : {}),
  });
}

/** A section with the conditions a section can have: none on the tile itself, none on the hero. */
function withShow(section: SectionLayout, show: ShowRule[] | null | undefined): SectionLayout {
  const { show: _old, ...rest } = section;
  const kept = section.kind === 'hero' ? [] : (show ?? []).filter((rule) => !isSelfRule(rule)).slice(0, LIMITS.rules);
  return kept.length > 0 ? { ...rest, show: kept } : rest;
}

const clamp = (index: number, length: number): number => Math.min(Math.max(0, Math.trunc(index) || 0), length);

function insert<T>(list: readonly T[], item: T, index: number): T[] {
  const at = clamp(index, list.length);
  return [...list.slice(0, at), item, ...list.slice(at)];
}

/** Puts a section at `index` of its column; the sections of the other column keep their places. */
function insertSection(sections: readonly SectionLayout[], section: SectionLayout, index: number): SectionLayout[] {
  const column = sections.filter((s) => s.column === section.column);
  const before = column[clamp(index, column.length)];
  return before === undefined ? [...sections, section] : insert(sections, section, sections.indexOf(before));
}

/** So much of the id of a tile stands in that of a copy of it. */
const COPIED_ID = 100;

const tilesOf = (sections: readonly SectionLayout[]): TileLayout[] => sections.flatMap((s) => s.tiles);

/** The sections of one own dashboard after `change`; an automatic or unknown dashboard, or null, leaves the layout as it is. */
function withSections(layout: HubLayout, dashboardId: string, change: (sections: SectionLayout[]) => SectionLayout[] | null): HubLayout {
  const dashboard = layout.dashboards.find((d) => d.id === dashboardId);
  const sections = dashboard?.sections ? change(dashboard.sections) : null;
  if (sections === null) return layout;
  return { ...layout, dashboards: layout.dashboards.map((d) => (d.id === dashboardId ? { ...d, sections } : d)) };
}

/** One section of an own dashboard after `change`. */
const withSection = (layout: HubLayout, dashboardId: string, sectionId: string, change: (section: SectionLayout) => SectionLayout | null): HubLayout =>
  withSections(layout, dashboardId, (sections) => {
    const section = sections.find((s) => s.id === sectionId);
    const next = section ? change(section) : null;
    return next === null ? null : sections.map((s) => (s === section ? next : s));
  });

function cleanHero({ nameText: rawName, lineText: rawLine, ...hero }: HeroChoice): HeroChoice {
  const nameText = valueTextOf(rawName, 'heroName');
  const lineText = valueTextOf(rawLine, 'heroLine');
  return {
    ...hero, stats: hero.stats.slice(0, LIMITS.heroStats), name: cleanName(hero.name),
    ...(nameText ? { nameText } : {}),
    ...(lineText ? { lineText } : {}),
  };
}

/** A section with another title and counter, where a section can have them: absent leaves what there is, null takes it away, and so does a hero. */
function withTitle(section: SectionLayout, next: { title?: ValueText | null; counter?: false | null }): SectionLayout {
  const { title: oldTitle, counter: oldCounter, ...rest } = section;
  if (section.kind === 'hero') return rest;
  // a text that cannot be kept, such as one that is too long, leaves the title there was
  const title = next.title === null ? undefined : valueTextOf(next.title, 'title') ?? oldTitle;
  const counter = next.counter === undefined ? oldCounter : next.counter;
  return { ...rest, ...(title ? { title } : {}), ...(counter === false ? { counter } : {}) };
}

const cleanSection = ({ title, ...section }: SectionLayout): SectionLayout =>
  withTitle({ ...section, name: cleanName(section.name), hero: section.hero && cleanHero(section.hero) }, { title });

/** A dashboard with this greeting, or with none when it cannot be kept; the same one when it has it already. */
function withGreeting(dashboard: DashboardLayout, raw: ValueText | null | undefined): DashboardLayout {
  const { greeting: old, ...rest } = dashboard;
  const greeting = valueTextOf(raw, 'greeting');
  return JSON.stringify(greeting) === JSON.stringify(old) ? dashboard : { ...rest, ...(greeting ? { greeting } : {}) };
}

/** What is kept of something that was chosen: null takes it away, undefined is something that cannot be kept. */
const kept = <T>(chosen: T | null, read: (raw: unknown) => T | null): T | null | undefined => (chosen === null ? null : read(chosen) ?? undefined);

/** A tile that stands on no floor plan. */
const unplaced = (tile: TileLayout): TileLayout => withFields(tile, { at: undefined });

/** A section with this floor plan as it is stored, and the places of its tiles read on it; without a plan there are none. */
function withPlan(section: SectionLayout, plan: PlanView | null, places: (tile: TileLayout) => PlanSpot[] | undefined): SectionLayout {
  return withFields(section, { plan: plan ?? undefined, tiles: each(section.tiles, (tile) => (plan ? withFields(tile, { at: places(tile) }) : unplaced(tile))) });
}

/** A section from elsewhere with the floor plan it brings, when it can have one, read as it is from the storage. */
function withOwnPlan(section: SectionLayout): SectionLayout {
  const plan = section.kind === 'own' && section.plan ? planOf(section.plan) : null;
  return withPlan(section, plan, (tile) => spotsOf(tile.at, plan!, tile.spec, section.plan));
}

/** What a plan has above what can be there is not left out here: then nothing changes. */
function setPlan(section: SectionLayout, { plan: chosen, at = {} }: Extract<LayoutEdit, { type: 'set-plan' }>): SectionLayout | null {
  if (section.kind !== 'own') return null;
  if (chosen === null) return withPlan(section, null, () => undefined);
  const plan = chosen === undefined ? section.plan : withinPlan(chosen) ? planOf(chosen) : null;
  if (!plan || Object.values(at).some((spots) => spots.length > PLAN_LIMITS.spots)) return null;
  // the new places are in the units of the plan they came with
  return withPlan(section, plan, (tile) => (Object.hasOwn(at, tile.id) ? spotsOf(at[tile.id], plan, tile.spec, chosen) : spotsOf(tile.at, plan, tile.spec)));
}

const plannedIn = (layout: HubLayout): SectionLayout[] => layout.dashboards.flatMap((d) => (d.sections ?? []).filter((section) => section.plan));
/** The tiles of a section with a floor plan, and what the plan takes with their places. */
const weightOf = ({ plan, tiles }: SectionLayout): { tiles: number; bytes: number } => ({ tiles: tiles.length, bytes: planBytes(plan!, tiles.map((tile) => tile.at ?? [])) });

/** Whether every floor plan, and all of them together, stay within their limits; what was above one already can only get less. */
function plansFit(before: HubLayout, after: HubLayout): boolean {
  const was = new Map(plannedIn(before).map((section) => [section.id, section]));
  const changed = plannedIn(after).filter((section) => was.get(section.id) !== section);
  if (changed.length === 0) return true;
  const fits = (now: number, old: number, most: number): boolean => now <= most || now <= old;
  const [house, old] = [housePlans(after), housePlans(before)];
  return fits(house.plans, old.plans, PLAN_LIMITS.plans) && fits(house.bytes, old.bytes, PLAN_LIMITS.houseBytes) && changed.every((section) => {
    const previous = was.get(section.id);
    const [now, then] = [weightOf(section), previous ? weightOf(previous) : { tiles: 0, bytes: 0 }];
    return fits(now.tiles, then.tiles, PLAN_LIMITS.tiles) && fits(now.bytes, then.bytes, PLAN_LIMITS.bytes);
  });
}

function setBackdrop(layout: HubLayout, { dashboardId, backdrop, all }: Extract<LayoutEdit, { type: 'set-backdrop' }>): HubLayout {
  const own = kept(backdrop, backdropOf);
  const house = all === undefined ? layout.backdrop ?? null : kept(all, backdropOf);
  if (own === undefined || house === undefined || !layout.dashboards.some((d) => d.id === dashboardId)) return layout;
  return withFields(layout, {
    dashboards: each(layout.dashboards, (d) => (d.id === dashboardId ? withFields(d, { backdrop: own ?? undefined }) : d)), backdrop: house ?? undefined,
  });
}

function setSectionBackdrop(sections: SectionLayout[], sectionId: string, chosen: Backdrop | null): SectionLayout[] | null {
  const section = sections.find((s) => s.id === sectionId);
  const backdrop = kept(chosen, backdropOf);
  if (!section || section.kind === 'hero' || backdrop === undefined) return null;
  const others = sections.filter((s) => s !== section && s.backdrop).length;
  return backdrop && others >= LIMITS.photoSections ? null : each(sections, (s) => (s === section ? withFields(s, { backdrop: backdrop ?? undefined }) : s));
}

function setRoomPhoto(layout: HubLayout, roomId: string, chosen: RoomPhoto | null): HubLayout {
  const photo = kept(chosen, roomPhotoOf);
  if (photo === undefined) return layout;
  const { [roomId]: _old, ...others } = layout.roomPhotos ?? {};
  const roomPhotos = photo ? { ...layout.roomPhotos, [roomId]: photo } : others;
  return withFields(layout, { roomPhotos: hubChoices({ roomPhotos }).roomPhotos });
}

function setAlbum(layout: HubLayout, chosen: Album): HubLayout {
  const album = albumOf(chosen);
  const albums = layout.albums ?? [];
  if (!album) return layout;
  if (albums.some((a) => a.id === album.id)) return { ...layout, albums: albums.map((a) => (a.id === album.id ? album : a)) };
  return albums.length >= LIMITS.albums ? layout : { ...layout, albums: [...albums, album] };
}

/** The places as they are kept: null is none, undefined is that not every one of them can be. */
function keptSlots(chosen: Slots | null): Slots | null | undefined {
  const count = Object.keys(chosen ?? {}).length;
  const slots = slotsOf(chosen);
  return count === 0 ? null : slots && Object.keys(slots).length === count ? slots : undefined;
}

function setThemeSlots(layout: HubLayout, themeId: string, chosen: Slots | null): HubLayout {
  const slots = keptSlots(chosen);
  const themes = layout.themeSlots ?? {};
  if (slots === undefined || !isThemeId(themeId)) return layout;
  if (slots === null) return withoutLostThemes(layout, [themeId]);
  if (sameChoice(slots, themes[themeId])) return layout;
  return !Object.hasOwn(themes, themeId) && Object.keys(themes).length >= LIMITS_LOOKS.themes ? layout : { ...layout, themeSlots: { ...themes, [themeId]: slots } };
}

function setPlaces(layout: HubLayout, { deviceId, capabilityId }: CapRef, chosen: number | null): HubLayout {
  const ref = valueRef(deviceId, capabilityId);
  const { [ref]: old, ...others } = layout.places ?? {};
  if ((chosen ?? undefined) === old || (chosen !== null && !isPlaces(chosen))) return layout;
  if (chosen === null) return withFields(layout, { places: hubChoices({ places: others }).places });
  return old === undefined && Object.keys(others).length >= LIMITS.places ? layout : { ...layout, places: { ...layout.places, [ref]: chosen } };
}

function setHouseSlots(layout: HubLayout, chosen: Slots | null): HubLayout {
  const slots = keptSlots(chosen);
  return slots === undefined || sameChoice(slots, layout.houseSlots) ? layout : withFields(layout, { houseSlots: slots ?? undefined });
}

/** The layout after `change` of every tile of every dashboard; what does not change stays the same object. */
function withTiles(layout: HubLayout, change: (tile: TileLayout) => TileLayout): HubLayout {
  const sectionOf = (section: SectionLayout): SectionLayout => withFields(section, { tiles: each(section.tiles, change) });
  return withFields(layout, { dashboards: each(layout.dashboards, (d) => withFields(d, { sections: d.sections && each(d.sections, sectionOf) })) });
}

const setStoreTitle = (layout: HubLayout, store: string, title: string): HubLayout => withTiles(layout, (tile) => {
  const { spec } = tile;
  return spec.kind === 'widget' && spec.settings['store'] === store ? { ...tile, spec: { ...spec, settings: normalizeWidgetSettings({ ...spec.settings, title }) } } : tile;
});

const renameIconFile = (layout: HubLayout, from: string, to: string): HubLayout =>
  withTiles(layout, (tile) => (tile.iconFile?.file === from ? { ...tile, iconFile: { ...tile.iconFile, file: to } } : tile));

function moveTile(sections: SectionLayout[], tileId: string, toSectionId: string, index: number): SectionLayout[] | null {
  const tile = tilesOf(sections).find((t) => t.id === tileId);
  const target = sections.find((s) => s.id === toSectionId);
  if (!tile || !target || target.kind === 'hero') return null;
  // on the floor plan of another section it has no place
  const moved = target.tiles.includes(tile) ? tile : unplaced(tile);
  return sections
    .map((s) => (s.tiles.includes(tile) ? { ...s, tiles: s.tiles.filter((t) => t !== tile) } : s))
    .map((s) => (s.id === toSectionId ? { ...s, tiles: insert(s.tiles, moved, index) } : s));
}

function addTiles(layout: HubLayout, dashboardId: string, sectionId: string, tiles: TileLayout[]): HubLayout {
  const dashboard = layout.dashboards.find((d) => d.id === dashboardId);
  if (dashboard?.arrangement?.kind === 'panel' && !dashboard.sections?.some((s) => s.id === sectionId && s.plan)) return layout;
  const used = new Set(layout.dashboards.flatMap((d) => tilesOf(d.sections ?? [])).map((t) => t.id));
  const fresh = tiles.every((tile) => !used.has(tile.id) && used.add(tile.id));
  if (!fresh) return layout;
  return withSections(layout, dashboardId, (sections) => {
    const target = sections.find((s) => s.id === sectionId);
    if (!target || target.kind === 'hero' || tilesOf(sections).length + tiles.length > LIMITS.tilesPerDashboard) return null;
    const named = tiles.map((tile) => ({ ...unplaced(tile), label: cleanName(tile.label) }));
    return sections.map((s) => (s === target ? { ...s, tiles: [...s.tiles, ...named] } : s));
  });
}

function addSection(layout: HubLayout, dashboardId: string, section: SectionLayout, index: number): HubLayout {
  const dashboard = layout.dashboards.find((d) => d.id === dashboardId);
  if (dashboard?.arrangement?.kind === 'panel') return layout;
  if (layout.dashboards.some((d) => (d.sections ?? []).some((s) => s.id === section.id))) return layout;
  return withSections(layout, dashboardId, (sections) => {
    if (sections.length >= LIMITS.sectionsPerDashboard) return null;
    if (section.kind === 'hero' && sections.some((s) => s.kind === 'hero')) return null;
    return insertSection(sections, cleanSection(withOwnPlan(section)), index);
  });
}

function setArrangement(layout: HubLayout, dashboardId: string, arrangement: BoardArrangement | null, keepTileId?: string | null, keepPlanId?: string): HubLayout {
  const dashboard = layout.dashboards.find((d) => d.id === dashboardId);
  // tiles would be lost on the way, there and back
  if (!dashboard || dashboard.sections === null || isPages(dashboard) || arrangement?.kind === 'pages') return layout;
  const { arrangement: current, sections } = dashboard;
  let nextArrangement: BoardArrangement | undefined;
  let nextSections = sections;
  if (arrangement === null) {
    nextArrangement = undefined;
  } else if (arrangement.kind === 'grid') {
    nextArrangement = { kind: 'grid', columns: arrangement.columns };
    if (!current) {
      nextSections = [...sections.filter((s) => s.column === 'left'), ...sections.filter((s) => s.column === 'right')];
    }
  } else {
    nextArrangement = panelOf(arrangement);
    if (current?.kind !== 'panel') {
      const planned = sections.find((s) => s.id === keepPlanId && s.plan);
      const allTiles = tilesOf(sections);
      const chosen = keepTileId === null ? undefined : allTiles.find((t) => t.id === keepTileId) ?? allTiles[0];
      nextSections = planned ? [planned] : chosen
        ? [{ id: panelSectionId(dashboardId), kind: 'own', column: 'left', name: null, icon: null, tiles: [unplaced(chosen)], hero: null }]
        : [];
    }
  }
  return {
    ...layout,
    dashboards: layout.dashboards.map((d) => {
      if (d.id !== dashboardId) return d;
      const { arrangement: _old, ...rest } = d;
      return { ...rest, sections: nextSections, ...(nextArrangement ? { arrangement: nextArrangement } : {}) };
    }),
  };
}

/** The same section when it is shown as it was. */
function setSectionDisplay(section: SectionLayout, edit: { span?: SectionSpan | null; frame?: boolean; heading?: boolean; folded?: boolean }): SectionLayout {
  const { span: oldSpan, frame: oldFrame, heading: oldHeading, folded: oldFolded, title, counter, ...rest } = section;
  const span = edit.span === undefined ? oldSpan : (edit.span === null || edit.span === 1 ? undefined : edit.span);
  const frame = section.kind === 'hero'
    ? undefined
    : (edit.frame === undefined ? oldFrame : (edit.frame === false ? false : undefined));
  const heading = section.kind === 'hero'
    ? undefined
    : (edit.heading === undefined ? oldHeading : (edit.heading === false ? false : undefined));
  const folded = section.kind === 'hero'
    ? undefined
    : (edit.folded === undefined ? oldFolded : (edit.folded || undefined));
  if (span === oldSpan && frame === oldFrame && heading === oldHeading && folded === oldFolded) return section;
  return {
    ...rest,
    ...(span && span !== 1 ? { span } : {}),
    ...(frame === false ? { frame: false as const } : {}),
    ...(heading === false ? { heading: false as const } : {}),
    ...(folded ? { folded } : {}),
    ...(title ? { title } : {}),
    ...(counter === false ? { counter } : {}),
  };
}

/** The ids of the tiles on every other dashboard. */
const tileIdsBeside = (layout: HubLayout, dashboardId: string): Set<string> =>
  new Set(layout.dashboards.filter((d) => d.id !== dashboardId).flatMap((d) => tilesOf(d.sections ?? [])).map((t) => t.id));

function setPanelTile(layout: HubLayout, dashboardId: string, tile: TileLayout | null): HubLayout {
  const dashboard = layout.dashboards.find((d) => d.id === dashboardId);
  if (!dashboard || dashboard.sections === null || dashboard.arrangement?.kind !== 'panel') return layout;
  if (tile === null) return withSections(layout, dashboardId, () => []);
  if (tileIdsBeside(layout, dashboardId).has(tile.id)) return layout;
  const cleaned = settled({ ...unplaced(tile), label: cleanName(tile.label) });
  const section: SectionLayout = { id: panelSectionId(dashboardId), kind: 'own', column: 'left', name: null, icon: null, tiles: [cleaned], hero: null };
  return withSections(layout, dashboardId, () => [section]);
}

function setPanelPlan(layout: HubLayout, dashboardId: string, from: SectionLayout): HubLayout {
  const dashboard = layout.dashboards.find((d) => d.id === dashboardId);
  const section = cleanSection(withOwnPlan(from));
  if (!dashboard?.sections || dashboard.arrangement?.kind !== 'panel' || !section.plan) return layout;
  const beside = tileIdsBeside(layout, dashboardId);
  const used = new Set([...beside, ...section.tiles.map((tile) => tile.id)]);
  // always the same new ids, so that the step can be made anew on what somebody else saved
  const tiles = section.tiles.map((tile) => {
    if (!beside.has(tile.id)) return tile;
    let [id, number] = [tile.id, 1];
    while (used.has(id)) id = `${tile.id.slice(0, COPIED_ID)}-${(number += 1)}`;
    used.add(id);
    return { ...tile, id, spec: { ...tile.spec, id } };
  });
  return withSections(layout, dashboardId, () => [{ ...section, id: panelSectionId(dashboardId), column: 'left', tiles }]);
}

/** Everything that stands on a gone device, flow or value leaves the layout, and so do their names. */
function forgetGone(layout: HubLayout, refs: string[]): HubLayout {
  const gone = new Set(refs);
  const isGone = (list: string[]): boolean => list.some((ref) => gone.has(ref));
  const heroAfter = (hero: HeroChoice): HeroChoice | null => (isGone(capRefs(hero.main)) ? null : {
    ...hero,
    line: hero.line && isGone(capRefs(hero.line)) ? null : hero.line,
    stats: hero.stats.filter((stat) => isNet(stat) || !isGone(capRefs(stat))),
  });
  // a condition on what is gone, and a tap, a hold and a double tap of a gone flow, go; the tile stays
  const showAfter = (show: ShowRule[] | undefined): ShowRule[] | undefined => show?.filter((rule) => !isGone(ruleRefs([rule])));
  const doAfter = <T extends GestureAction>(action: T | undefined): T | undefined => (action?.do === 'flow' && gone.has(flowRef(action.flowId)) ? undefined : action);
  // so does the contact of a door on a floor plan; the door stays
  const doorAfter = (door: PlanDoor): PlanDoor => (door.contact && isGone(capRefs(door.contact)) ? withFields(door, { contact: undefined }) : door);
  const planAfter = (plan: PlanView): PlanView => withFields(plan, { floors: each(plan.floors, (floor) => withFields(floor, { doors: each(floor.doors, doorAfter) })) });
  const tileAfter = (tile: TileLayout): TileLayout =>
    settled({ ...tile, show: showAfter(tile.show), tap: doAfter(tile.tap), hold: doAfter(tile.hold), double: doAfter(tile.double) });
  const next: HubLayout = {
    ...layout,
    dashboards: layout.dashboards.map((d) => ({
      ...d,
      sections: d.sections && d.sections.map((s) => withShow({
        ...withFields(s, { plan: s.plan && planAfter(s.plan) }), tiles: s.tiles.filter((tile) => !isGone(tileRefs(tile))).map(tileAfter), hero: s.hero && heroAfter(s.hero),
      }, showAfter(s.show))),
    })),
    names: Object.fromEntries(Object.entries(layout.names).filter(([ref]) => !gone.has(ref))),
  };
  // the decimals chosen for a value of a gone device go with it
  const places = Object.entries(layout.places ?? {}).filter(([ref]) => [...gone].every((one) => !`${ref}/`.startsWith(`${one}/`)));
  return withoutSlots(withFields(next, { places: hubChoices({ places: Object.fromEntries(places) }).places }), gone);
}

function apply(layout: HubLayout, edit: LayoutEdit): HubLayout {
  switch (edit.type) {
    case 'move-tile': return withSections(layout, edit.dashboardId, (sections) => moveTile(sections, edit.tileId, edit.toSectionId, edit.index));
    case 'remove-tile': return withSections(layout, edit.dashboardId, (sections) => sections.map((s) => ({ ...s, tiles: s.tiles.filter((t) => t.id !== edit.tileId) })));
    case 'add-tiles': return addTiles(layout, edit.dashboardId, edit.sectionId, edit.tiles);
    case 'set-tile':
      return withSections(layout, edit.dashboardId, (sections) =>
        sections.map((s) => ({ ...s, tiles: s.tiles.map((t) => (t.id === edit.tileId ? patchTile(t, edit.patch) : t)) })));
    case 'set-section-show': return withSection(layout, edit.dashboardId, edit.sectionId, (section) => (section.kind === 'hero' ? null : withShow(section, edit.show)));
    case 'set-section-screens': return withSection(layout, edit.dashboardId, edit.sectionId, (section) => (section.kind === 'hero' ? null : withFields(section, { screens: screensOf(edit.screens) })));
    case 'set-phone-size': {
      const dashboard = layout.dashboards.find((d) => d.id === edit.dashboardId);
      if (dashboard?.sections === null) {
        const phoneSizes = { ...dashboard.phoneSizes, [edit.tileId]: edit.size };
        return { ...layout, dashboards: layout.dashboards.map((d) => (d === dashboard ? { ...d, phoneSizes } : d)) };
      }
      return withSections(layout, edit.dashboardId, (sections) =>
        sections.map((s) => ({ ...s, tiles: s.tiles.map((t) => (t.id === edit.tileId ? { ...t, phoneSize: fitSize(t.spec.kind, edit.size) } : t)) })));
    }
    case 'add-section': return addSection(layout, edit.dashboardId, edit.section, edit.index);
    case 'move-section': return withSections(layout, edit.dashboardId, (sections) => {
      const section = sections.find((s) => s.id === edit.sectionId);
      return section ? insertSection(sections.filter((s) => s !== section), { ...section, column: edit.column }, edit.index) : null;
    });
    case 'reorder-section': return withSections(layout, edit.dashboardId, (sections) => {
      const section = sections.find((s) => s.id === edit.sectionId);
      return section ? insert(sections.filter((s) => s !== section), section, edit.index) : null;
    });
    case 'set-section': return withSection(layout, edit.dashboardId, edit.sectionId, (section) => withTitle({ ...section, name: cleanName(edit.name), icon: edit.icon }, edit));
    case 'set-section-display': return withSection(layout, edit.dashboardId, edit.sectionId, (section) => setSectionDisplay(section, edit));
    case 'remove-section': return withSections(layout, edit.dashboardId, (sections) => sections.filter((s) => s.id !== edit.sectionId));
    case 'set-hero': return withSections(layout, edit.dashboardId, (sections) =>
      sections.map((s) => (s.kind === 'hero' ? { ...s, hero: edit.hero && cleanHero(edit.hero) } : s)));
    case 'add-dashboard': {
      if (layout.dashboards.length >= LIMITS.dashboards || layout.dashboards.some((d) => d.id === edit.dashboard.id)) return layout;
      const { value: rawValue } = pagesOf(edit.dashboard) ?? {};
      const value = valueTextOf(rawValue, 'greeting');
      const pages = isPages(edit.dashboard) ? { arrangement: { kind: 'pages' as const, ...(value ? { value } : {}) }, inBar: false as const } : {};
      return { ...layout, dashboards: [...layout.dashboards, withGreeting({ ...edit.dashboard, ...pages, name: cleanName(edit.dashboard.name), sections: each(edit.dashboard.sections ?? [], withOwnPlan) }, edit.dashboard.greeting)] };
    }
    case 'set-dashboard': return { ...layout, dashboards: layout.dashboards.map((d) => (d.id === edit.dashboardId ? { ...d, name: cleanName(edit.name), icon: edit.icon } : d)) };
    case 'set-arrangement': return setArrangement(layout, edit.dashboardId, edit.arrangement, edit.keepTileId, edit.keepPlanId);
    case 'set-pages-value': {
      const value = kept(edit.value, (raw) => valueTextOf(raw, 'greeting') ?? null);
      if (value === undefined) return layout;
      return withFields(layout, { dashboards: each(layout.dashboards, (d) => {
        const pages = d.id === edit.dashboardId ? pagesOf(d) : null;
        return pages && !sameChoice(value ?? undefined, pages.value) ? { ...d, arrangement: withFields(pages, { value: value ?? undefined }) } : d;
      }) });
    }
    case 'set-panel-tile': return setPanelTile(layout, edit.dashboardId, edit.tile);
    case 'set-panel-plan': return setPanelPlan(layout, edit.dashboardId, edit.section);
    case 'set-plan': {
      const next = withSection(layout, edit.dashboardId, edit.sectionId, (section) => setPlan(section, edit));
      return withFields(next, { dashboards: each(next.dashboards, withPanelThatFits) });
    }
    case 'set-chart': {
      if (!layout.dashboards.some((d) => d.id === edit.dashboardId)) return layout;
      return { ...layout, dashboards: layout.dashboards.map((d) => {
        if (d.id !== edit.dashboardId) return d;
        const { chart: _old, ...rest } = d;
        return edit.chart === null ? rest : { ...rest, chart: edit.chart };
      }) };
    }
    case 'set-in-bar': {
      if (edit.dashboardId === OVERVIEW_ID) return layout;
      return { ...layout, dashboards: layout.dashboards.map((d) => {
        if (d.id !== edit.dashboardId || isPages(d) || (d.inBar !== false) === edit.shown) return d;
        const { inBar: _old, ...rest } = d;
        return edit.shown ? rest : { ...rest, inBar: false };
      }) };
    }
    case 'set-greeting': {
      // one that cannot be kept, such as one that is too long, leaves what there is
      if (edit.greeting !== null && !valueTextOf(edit.greeting, 'greeting')) return layout;
      return { ...layout, dashboards: layout.dashboards.map((d) => (d.id === edit.dashboardId ? withGreeting(d, edit.greeting) : d)) };
    }
    case 'set-backdrop': return setBackdrop(layout, edit);
    case 'set-section-backdrop': return withSections(layout, edit.dashboardId, (sections) => setSectionBackdrop(sections, edit.sectionId, edit.backdrop));
    case 'set-room-photo': return setRoomPhoto(layout, edit.roomId, edit.photo);
    case 'set-album': return setAlbum(layout, edit.album);
    case 'remove-album': return withFields(layout, { albums: hubChoices({ albums: layout.albums?.filter((album) => album.id !== edit.id) }).albums });
    case 'rename-photo': case 'rename-icon-file': {
      const [from, to] = [photoRef(edit.from), photoRef(edit.to)];
      if (from === null || to === null) return layout;
      return edit.type === 'rename-photo' ? mapPhotos(layout, (file) => (file === from ? to : file)) : renameIconFile(layout, from, to);
    }
    case 'set-store-title': return setStoreTitle(layout, edit.store, edit.title);
    case 'set-theme-slots': return setThemeSlots(layout, edit.themeId, edit.slots);
    case 'set-places': return setPlaces(layout, edit.ref, edit.places);
    case 'set-house-slots': return setHouseSlots(layout, edit.slots);
    case 'move-dashboard': {
      const dashboard = layout.dashboards.find((d) => d.id === edit.dashboardId);
      return dashboard ? { ...layout, dashboards: insert(layout.dashboards.filter((d) => d !== dashboard), dashboard, edit.index) } : layout;
    }
    case 'remove-dashboard': return edit.dashboardId === OVERVIEW_ID ? layout : { ...layout, dashboards: layout.dashboards.filter((d) => d.id !== edit.dashboardId) };
    case 'know': return { ...layout, known: [...new Set([...layout.known, ...edit.refs])] };
    case 'forget-gone': return forgetGone(layout, edit.refs);
  }
}

/**
 * One edit, without side effects. An edit that does not apply (an unknown id, over a limit, the sections
 * of an automatic dashboard) or changes nothing gives the same object back, so nothing is saved or undone for it. So does one
 * that puts more on a floor plan, or more of them in the house, or more on a page of a small panel, than there can be.
 */
export function applyEdit(layout: HubLayout, edit: LayoutEdit): HubLayout {
  const next = apply(layout, edit);
  return next === layout || !plansFit(layout, next) || !pagesFit(layout, next) || JSON.stringify(next) === JSON.stringify(layout) ? layout : next;
}

/**
 * Every tile of an own widget with other storage: one new id for each that was there, so tiles that shared keep sharing.
 * The same object when there was none.
 */
export function freshStores(layout: HubLayout, widget: string, newId: (was: string) => string): HubLayout {
  const ids = new Map<string, string>();
  const fresh = (tile: TileLayout): TileLayout => {
    const { spec } = tile;
    const store = spec.kind === 'widget' && spec.widget === widget ? spec.settings['store'] : null;
    if (spec.kind !== 'widget' || typeof store !== 'string' || !STORE_ID.test(store)) return tile;
    if (!ids.has(store)) ids.set(store, newId(store));
    return { ...tile, spec: { ...spec, settings: { ...spec.settings, store: ids.get(store)! } } };
  };
  const dashboards = layout.dashboards.map((dashboard) => (dashboard.sections === null ? dashboard
    : { ...dashboard, sections: dashboard.sections.map((section) => ({ ...section, tiles: section.tiles.map(fresh) })) }));
  return ids.size > 0 ? { ...layout, dashboards } : layout;
}

const ID_LENGTH = 8;

/** A short id, unique enough within one hub's layout. From getRandomValues: randomUUID only exists on a secure origin. */
export function newLayoutId(prefix: 't' | 's' | 'd' | 'a'): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ID_LENGTH));
  return `${prefix}-${[...bytes].map((byte) => (byte % 36).toString(36)).join('')}`;
}
