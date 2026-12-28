import { netSources, pickHero } from '../dashboard/hero';
import { isKnownKind, roomTitleKey, type CapRef, type Dashboard, type HeroSpec, type HeroStat, type Section, type SectionSpan, type TileSize, type TileSpec } from '../dashboard/types';
import type { HomeySnapshot } from '../homey/types';
import { splitColumns } from '../ui/model/layout';
import { isNet } from './refs';
import { sectionShow, smartOf } from './smart';
import { currentSpec, fitCols, fitRows, fitSize, phoneSizeOf, waitsForValue } from './tiles';
import { heroSectionId, type BoardArrangement, type DashboardLayout, type HeroChoice, type SectionLayout, type TileLayout } from './types';

/** What stands in a column or flowing grid: a hero (null when there is nothing to show) or a section with its tiles. */
export type Block = { type: 'hero'; id: string; hero: HeroSpec | null; span?: SectionSpan } | { type: 'section'; section: Section };

/** Panel view state for a dashboard with a panel arrangement. */
export interface PanelView { hideHeader: boolean; sectionId: string | null; tile: TileSpec | null; missing: boolean }

/** A dashboard as it is drawn: the blocks of its two columns, plus optional flowing grid or panel view data. */
export interface BoardView {
  id: string;
  left: Block[];
  right: Block[];
  arrangement?: BoardArrangement;
  blocks?: Block[];
  panel?: PanelView;
}

const sectionBlock = (section: Section): Block => ({ type: 'section', section });

/**
 * A tile the app made, with its width on a phone: the one chosen there for this id, or by the rule for a tile nobody
 * chose for; one that already says its width (in a room) keeps it.
 */
const withPhoneSize = (spec: TileSpec, phoneSizes: Readonly<Record<string, TileSize>>): TileSpec =>
  (spec.phoneSize !== undefined ? spec : { ...spec, phoneSize: phoneSizeOf(spec.kind, spec.size, Object.hasOwn(phoneSizes, spec.id) ? phoneSizes[spec.id] : undefined) });

/**
 * The automatic dashboard in columns, by the rules of 1B, 6.1; the hero is first on the left. `phoneSizes` are the
 * widths chosen on a phone for the Overzicht that fills itself.
 */
export function boardFromDashboard(dashboard: Dashboard, boardId: string, phoneSizes: Readonly<Record<string, TileSize>> = {}): BoardView {
  const sections = dashboard.sections.map((section) => ({ ...section, tiles: section.tiles.map((spec) => withPhoneSize(spec, phoneSizes)) }));
  const { left, right } = splitColumns(sections, dashboard.hero !== null);
  const hero: Block[] = dashboard.hero === null ? [] : [{ type: 'hero', id: heroSectionId(boardId), hero: dashboard.hero }];
  return { id: boardId, left: [...hero, ...left.map(sectionBlock)], right: right.map(sectionBlock) };
}

/** A stored tile as it is drawn now, or null when its device, flow or value is gone. */
export function drawnTile(tile: TileLayout, snapshot: HomeySnapshot): TileSpec | null {
  const { spec } = tile;
  if (!isKnownKind(spec.kind)) return null;
  if (spec.kind === 'flow') {
    if (!snapshot.flows.some((flow) => flow.id === spec.flowId)) return null;
    const cols = fitCols('flow', tile.cols, 'single');
    return {
      ...spec, id: tile.id, size: 'single', phoneSize: 'single', label: tile.label, icon: tile.icon, ...smartOf(tile, spec),
      ...(cols === undefined ? {} : { cols }),
    };
  }
  // a widget decides itself whether it has something to show
  if (spec.kind === 'widget') {
    const size = fitSize('widget', tile.size);
    const cols = fitCols('widget', tile.cols, size);
    const rows = fitRows('widget', tile.rows);
    return {
      ...spec, id: tile.id, size, phoneSize: phoneSizeOf(spec.kind, size, tile.phoneSize), label: tile.label, icon: tile.icon, ...smartOf(tile, spec),
      ...(cols === undefined ? {} : { cols }),
      ...(rows === undefined ? {} : { rows }),
    };
  }
  return currentSpec(tile, snapshot.devices[spec.deviceId]);
}

/** The tiles of a section that are drawn now, with how; the others stay stored and hidden. */
export function drawnTiles(tiles: readonly TileLayout[], snapshot: HomeySnapshot): { tile: TileLayout; spec: TileSpec }[] {
  return tiles.flatMap((tile) => {
    const spec = waitsForValue(tile, tiles, snapshot.devices) ? null : drawnTile(tile, snapshot);
    return spec === null ? [] : [{ tile, spec }];
  });
}

function blockOf(section: SectionLayout, snapshot: HomeySnapshot, locale: string): Block {
  if (section.kind === 'hero') {
    return {
      type: 'hero', id: section.id,
      hero: section.hero ? heroFromChoice(section.hero, snapshot, locale) : pickHero(snapshot, locale),
      ...(section.span && section.span !== 1 ? { span: section.span } : {}),
    };
  }
  const tiles = drawnTiles(section.tiles, snapshot).map(({ spec }) => spec);
  const { zone } = section;
  return sectionBlock({
    id: section.id, kind: section.kind, titleKey: zone === undefined ? `section.${section.kind}` : roomTitleKey(zone), tiles, name: section.name, icon: section.icon,
    ...(zone === undefined ? {} : { zone }),
    ...sectionShow(section),
    ...(section.span && section.span !== 1 ? { span: section.span } : {}),
    ...(section.frame === false ? { frame: false } : {}),
    ...(section.heading === false ? { heading: false } : {}),
  });
}

/**
 * An own dashboard: its sections in their columns and order. Tiles of a device, flow or value that is gone are left
 * out; device tiles follow their device; each spec gets the layout tile's id, size, own name and icon. A hero block
 * is null when there is nothing to show.
 */
export function boardFromLayout(board: DashboardLayout, snapshot: HomeySnapshot, locale: string): BoardView {
  const sections = board.sections ?? [];
  const paired = sections.map((s) => ({ column: s.column, block: blockOf(s, snapshot, locale) }));
  const left = paired.filter((entry) => entry.column === 'left').map((entry) => entry.block);
  const right = paired.filter((entry) => entry.column === 'right').map((entry) => entry.block);
  if (!board.arrangement) return { id: board.id, left, right };
  if (board.arrangement.kind === 'grid') {
    return { id: board.id, left, right, arrangement: board.arrangement, blocks: paired.map((entry) => entry.block) };
  }
  const sec = sections.find((s) => s.kind !== 'hero');
  const firstTile = sec?.tiles[0];
  const tile = firstTile ? drawnTile(firstTile, snapshot) : null;
  const missing = firstTile !== undefined && tile === null;
  return {
    id: board.id, left, right, arrangement: board.arrangement,
    panel: { hideHeader: board.arrangement.hideHeader === true, sectionId: sec?.id ?? null, tile, missing },
  };
}

/**
 * The columns as they are shown: while editing both, so there is a place to drag to; otherwise without a
 * hero that has nothing to show, and in one column when nothing in the left one is shown. A section that is
 * `hidden` by its conditions stays in its column, hidden, so it can come back without being drawn anew.
 */
export function shownColumns(board: BoardView, editing: boolean, hidden: (sectionId: string) => boolean = () => false): { left: Block[]; right: Block[] } {
  if (editing) return { left: board.left, right: board.right };
  const visible = (blocks: Block[]): Block[] => blocks.filter((block) => block.type === 'section' || block.hero !== null);
  const left = visible(board.left);
  const right = visible(board.right);
  const shows = left.some((block) => block.type === 'hero' || !hidden(block.section.id));
  return shows ? { left, right } : { left: [...right, ...left], right: [] };
}

/**
 * The blocks of a flowing grid as they are shown: while editing all blocks; otherwise without a hero that has
 * nothing to show. Hidden sections remain in the list so they stay mounted as hidden.
 */
export function shownBlocks(board: BoardView, editing: boolean, _hidden: (sectionId: string) => boolean = () => false): Block[] {
  const all = board.blocks ?? [...board.left, ...board.right];
  return editing ? all : all.filter((block) => block.type === 'section' || block.hero !== null);
}

const exists = (ref: CapRef, snapshot: HomeySnapshot): boolean => {
  const device = snapshot.devices[ref.deviceId];
  return device !== undefined && Object.hasOwn(device.capabilities, ref.capabilityId);
};

/**
 * An own hero as a HeroSpec. Without its main value it is the automatic hero again; a stat or line that is
 * gone is left out. "Netto laden" always reads what the automatic hero of this hub finds.
 */
export function heroFromChoice(choice: HeroChoice, snapshot: HomeySnapshot, locale: string): HeroSpec | null {
  const automatic = pickHero(snapshot, locale);
  if (!exists(choice.main, snapshot)) return automatic;
  const sources = netSources(automatic);
  const stats = choice.stats.flatMap((stat): HeroStat[] => {
    if (isNet(stat)) return sources ? [{ role: 'net' }] : [];
    if (!exists(stat, snapshot)) return [];
    // what the automatic hero shows keeps its name there (Zon, Verbruik, Walstroom): an own hero begins with it
    const same = automatic?.stats.find((s) => s.role !== 'net' && s.ref.deviceId === stat.deviceId && s.ref.capabilityId === stat.capabilityId);
    return [same ?? { role: 'value', ref: stat }];
  });
  return {
    kind: 'own', deviceIds: [choice.main.deviceId], primary: choice.main, timeToGo: null, stats,
    line: choice.line && exists(choice.line, snapshot) ? choice.line : null,
    name: choice.name,
    net: stats.some((stat) => stat.role === 'net') ? sources : null,
  };
}
