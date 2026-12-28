import { isDeviceTile, type Limits, type SectionSpan, type ShowRule, type TapAction, type TileCols, type TileRows, type TileSize } from '../dashboard/types';
import { capRefs, cleanName, isNet, tileRefs } from './refs';
import { fitLimits, isSelfRule, ruleRefs } from './smart';
import { fitCols, fitRows, fitSize, sizeForCols } from './tiles';
import { flowRef, LIMITS, OVERVIEW_ID, panelSectionId, type BoardArrangement, type Column, type DashboardLayout, type HeroChart, type HeroChoice, type HubLayout, type SectionLayout, type TileLayout } from './types';

export type LayoutEdit =
  | { type: 'move-tile'; dashboardId: string; tileId: string; toSectionId: string; index: number }
  | { type: 'remove-tile'; dashboardId: string; tileId: string }
  | { type: 'add-tiles'; dashboardId: string; sectionId: string; tiles: TileLayout[] }
  /**
   * Another `size` is the width on a phone too, unless the patch has its own `phoneSize`. Null takes the conditions,
   * the own tap or the limits away; the limits of a value no longer on the tile go along.
   */
  | { type: 'set-tile'; dashboardId: string; tileId: string; patch: TilePatch }
  /** Null takes them away. */
  | { type: 'set-section-show'; dashboardId: string; sectionId: string; show: ShowRule[] | null }
  /** The width on a phone alone; on the automatic Overzicht it is kept beside it, which stays automatic. */
  | { type: 'set-phone-size'; dashboardId: string; tileId: string; size: TileSize }
  /** `index` counts within the section's column, here and in move-section. */
  | { type: 'add-section'; dashboardId: string; section: SectionLayout; index: number }
  | { type: 'move-section'; dashboardId: string; sectionId: string; column: Column; index: number }
  | { type: 'reorder-section'; dashboardId: string; sectionId: string; index: number }
  | { type: 'set-section'; dashboardId: string; sectionId: string; name: string | null; icon: string | null }
  | { type: 'set-section-display'; dashboardId: string; sectionId: string; span?: SectionSpan | null; frame?: boolean; heading?: boolean }
  | { type: 'remove-section'; dashboardId: string; sectionId: string }
  | { type: 'set-hero'; dashboardId: string; hero: HeroChoice | null }
  | { type: 'add-dashboard'; dashboard: DashboardLayout }
  | { type: 'set-dashboard'; dashboardId: string; name: string | null; icon: string | null }
  | { type: 'set-arrangement'; dashboardId: string; arrangement: BoardArrangement | null; keepTileId?: string }
  | { type: 'set-panel-tile'; dashboardId: string; tile: TileLayout | null }
  | { type: 'set-chart'; dashboardId: string; chart: HeroChart | null }
  | { type: 'move-dashboard'; dashboardId: string; index: number }
  | { type: 'remove-dashboard'; dashboardId: string }
  | { type: 'know'; refs: string[] }
  | { type: 'forget-gone'; refs: string[] };

export type TilePatch = Partial<Pick<TileLayout, 'spec' | 'size' | 'label' | 'icon' | 'phoneSize'>> & {
  cols?: TileCols | null; rows?: TileRows | null; show?: ShowRule[] | null; tap?: TapAction | null; limits?: Limits | null;
};

type Loose = Omit<TileLayout, 'cols' | 'rows' | 'show' | 'tap' | 'limits'> & {
  cols?: TileCols | null; rows?: TileRows | null; show?: ShowRule[] | null; tap?: TapAction | null; limits?: Limits | null;
};

/** A tile with only the sizes, conditions, tap and limits it can have; empty or null is none. */
function settled(tile: Loose): TileLayout {
  const { cols, rows, show, tap, limits, ...rest } = tile;
  const size = fitSize(tile.spec.kind, rest.size);
  const nextCols = fitCols(tile.spec.kind, cols ?? undefined, size);
  const nextRows = fitRows(tile.spec.kind, rows ?? undefined);
  const fitted = fitLimits(tile.spec, limits ?? undefined);
  return {
    ...rest,
    size,
    ...(nextCols === undefined ? {} : { cols: nextCols }),
    ...(nextRows === undefined ? {} : { rows: nextRows }),
    ...(show && show.length > 0 ? { show: show.slice(0, LIMITS.rules) } : {}),
    ...(tap && isDeviceTile(tile.spec) ? { tap } : {}),
    ...(fitted ? { limits: fitted } : {}),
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
  return settled({
    ...tile,
    ...rawPatch,
    spec,
    size: nextSize,
    cols: nextCols ?? null,
    rows: nextRows ?? null,
    label,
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

const cleanHero = (hero: HeroChoice): HeroChoice => ({ ...hero, stats: hero.stats.slice(0, LIMITS.heroStats), name: cleanName(hero.name) });

const cleanSection = (section: SectionLayout): SectionLayout =>
  ({ ...section, name: cleanName(section.name), hero: section.hero && cleanHero(section.hero) });

function moveTile(sections: SectionLayout[], tileId: string, toSectionId: string, index: number): SectionLayout[] | null {
  const tile = tilesOf(sections).find((t) => t.id === tileId);
  const target = sections.find((s) => s.id === toSectionId);
  if (!tile || !target || target.kind === 'hero') return null;
  return sections
    .map((s) => (s.tiles.includes(tile) ? { ...s, tiles: s.tiles.filter((t) => t !== tile) } : s))
    .map((s) => (s.id === toSectionId ? { ...s, tiles: insert(s.tiles, tile, index) } : s));
}

function addTiles(layout: HubLayout, dashboardId: string, sectionId: string, tiles: TileLayout[]): HubLayout {
  const dashboard = layout.dashboards.find((d) => d.id === dashboardId);
  if (dashboard?.arrangement?.kind === 'panel') return layout;
  const used = new Set(layout.dashboards.flatMap((d) => tilesOf(d.sections ?? [])).map((t) => t.id));
  const fresh = tiles.every((tile) => !used.has(tile.id) && used.add(tile.id));
  if (!fresh) return layout;
  return withSections(layout, dashboardId, (sections) => {
    const target = sections.find((s) => s.id === sectionId);
    if (!target || target.kind === 'hero' || tilesOf(sections).length + tiles.length > LIMITS.tilesPerDashboard) return null;
    const named = tiles.map((tile) => ({ ...tile, label: cleanName(tile.label) }));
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
    return insertSection(sections, cleanSection(section), index);
  });
}

function setArrangement(layout: HubLayout, dashboardId: string, arrangement: BoardArrangement | null, keepTileId?: string): HubLayout {
  const dashboard = layout.dashboards.find((d) => d.id === dashboardId);
  if (!dashboard || dashboard.sections === null) return layout;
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
    nextArrangement = arrangement.hideHeader ? { kind: 'panel', hideHeader: true } : { kind: 'panel' };
    if (current?.kind !== 'panel') {
      const allTiles = tilesOf(sections);
      const chosen = (keepTileId !== undefined ? allTiles.find((t) => t.id === keepTileId) : undefined) ?? allTiles[0];
      nextSections = chosen
        ? [{ id: panelSectionId(dashboardId), kind: 'own', column: 'left', name: null, icon: null, tiles: [chosen], hero: null }]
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

function setSectionDisplay(section: SectionLayout, edit: { span?: SectionSpan | null; frame?: boolean; heading?: boolean }): SectionLayout {
  const { span: oldSpan, frame: oldFrame, heading: oldHeading, ...rest } = section;
  const span = edit.span === undefined ? oldSpan : (edit.span === null || edit.span === 1 ? undefined : edit.span);
  const frame = section.kind === 'hero'
    ? undefined
    : (edit.frame === undefined ? oldFrame : (edit.frame === false ? false : undefined));
  const heading = section.kind === 'hero'
    ? undefined
    : (edit.heading === undefined ? oldHeading : (edit.heading === false ? false : undefined));
  return {
    ...rest,
    ...(span && span !== 1 ? { span } : {}),
    ...(frame === false ? { frame: false as const } : {}),
    ...(heading === false ? { heading: false as const } : {}),
  };
}

function setPanelTile(layout: HubLayout, dashboardId: string, tile: TileLayout | null): HubLayout {
  const dashboard = layout.dashboards.find((d) => d.id === dashboardId);
  if (!dashboard || dashboard.sections === null || dashboard.arrangement?.kind !== 'panel') return layout;
  if (tile === null) return withSections(layout, dashboardId, () => []);
  const usedElsewhere = new Set(layout.dashboards.filter((d) => d.id !== dashboardId).flatMap((d) => tilesOf(d.sections ?? [])).map((t) => t.id));
  if (usedElsewhere.has(tile.id)) return layout;
  const cleaned = settled({ ...tile, label: cleanName(tile.label) });
  const section: SectionLayout = { id: panelSectionId(dashboardId), kind: 'own', column: 'left', name: null, icon: null, tiles: [cleaned], hero: null };
  return withSections(layout, dashboardId, () => [section]);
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
  // a condition on what is gone, and a tap of a gone flow, go; the tile stays
  const showAfter = (show: ShowRule[] | undefined): ShowRule[] | undefined => show?.filter((rule) => !isGone(ruleRefs([rule])));
  const tileAfter = (tile: TileLayout): TileLayout =>
    settled({ ...tile, show: showAfter(tile.show), tap: tile.tap?.do === 'flow' && gone.has(flowRef(tile.tap.flowId)) ? null : tile.tap });
  return {
    ...layout,
    dashboards: layout.dashboards.map((d) => ({
      ...d,
      sections: d.sections && d.sections.map((s) => withShow({
        ...s, tiles: s.tiles.filter((tile) => !isGone(tileRefs(tile))).map(tileAfter), hero: s.hero && heroAfter(s.hero),
      }, showAfter(s.show))),
    })),
    names: Object.fromEntries(Object.entries(layout.names).filter(([ref]) => !gone.has(ref))),
  };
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
    case 'set-section': return withSection(layout, edit.dashboardId, edit.sectionId, (section) => ({ ...section, name: cleanName(edit.name), icon: edit.icon }));
    case 'set-section-display': return withSection(layout, edit.dashboardId, edit.sectionId, (section) => setSectionDisplay(section, edit));
    case 'remove-section': return withSections(layout, edit.dashboardId, (sections) => sections.filter((s) => s.id !== edit.sectionId));
    case 'set-hero': return withSections(layout, edit.dashboardId, (sections) =>
      sections.map((s) => (s.kind === 'hero' ? { ...s, hero: edit.hero && cleanHero(edit.hero) } : s)));
    case 'add-dashboard': {
      if (layout.dashboards.length >= LIMITS.dashboards || layout.dashboards.some((d) => d.id === edit.dashboard.id)) return layout;
      return { ...layout, dashboards: [...layout.dashboards, { ...edit.dashboard, name: cleanName(edit.dashboard.name), sections: edit.dashboard.sections ?? [] }] };
    }
    case 'set-dashboard': return { ...layout, dashboards: layout.dashboards.map((d) => (d.id === edit.dashboardId ? { ...d, name: cleanName(edit.name), icon: edit.icon } : d)) };
    case 'set-arrangement': return setArrangement(layout, edit.dashboardId, edit.arrangement, edit.keepTileId);
    case 'set-panel-tile': return setPanelTile(layout, edit.dashboardId, edit.tile);
    case 'set-chart': {
      if (!layout.dashboards.some((d) => d.id === edit.dashboardId)) return layout;
      return { ...layout, dashboards: layout.dashboards.map((d) => {
        if (d.id !== edit.dashboardId) return d;
        const { chart: _old, ...rest } = d;
        return edit.chart === null ? rest : { ...rest, chart: edit.chart };
      }) };
    }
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
 * of an automatic dashboard) or changes nothing gives the same object back, so nothing is saved or undone for it.
 */
export function applyEdit(layout: HubLayout, edit: LayoutEdit): HubLayout {
  const next = apply(layout, edit);
  return next === layout || JSON.stringify(next) === JSON.stringify(layout) ? layout : next;
}

const ID_LENGTH = 8;

/** A short id, unique enough within one hub's layout. From getRandomValues: randomUUID only exists on a secure origin. */
export function newLayoutId(prefix: 't' | 's' | 'd'): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ID_LENGTH));
  return `${prefix}-${[...bytes].map((byte) => (byte % 36).toString(36)).join('')}`;
}
