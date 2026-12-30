import { netSources, pickHero } from '../dashboard/hero';
import { isKnownKind, roomTitleKey, type CapRef, type Dashboard, type DrawnPlan, type HeroSpec, type HeroStat, type Section, type SectionSpan, type TileSize, type TileSpec } from '../dashboard/types';
import { missingFeatures } from '../homey/permissions';
import type { HomeySnapshot } from '../homey/types';
import { splitColumns } from '../ui/model/layout';
import type { PlanView } from '../plan/types';
import type { ValueText } from '../value-text/types';
import { isPage } from './pages';
import { isNet, tileRefs } from './refs';
import { withFields } from './slots';
import { sectionShow, smartOf } from './smart';
import { currentSpec, fitCols, fitRows, fitSize, lookOf, phoneSizeOf, waitsForValue } from './tiles';
import { heroSectionId, OVERVIEW_ID, type BoardArrangement, type DashboardLayout, type HeroChoice, type HubLayout, type PanelCorner, type SectionLayout, type TileLayout } from './types';

/** What stands in a column or flowing grid: a hero (null when there is nothing to show) or a section with its tiles. */
export type Block = { type: 'hero'; id: string; hero: HeroSpec | null; span?: SectionSpan } | { type: 'section'; section: Section };

/**
 * Panel view state for a dashboard with a panel arrangement; the corner stands there only for one over the whole screen.
 * `plan`: the whole section when it is a floor plan; `tile` is null then, and nothing is `missing`.
 */
export type PanelView = { hideHeader: boolean; sectionId: string | null; tile: TileSpec | null; missing: boolean; plan?: Section } & ({ full: true; corner: PanelCorner } | { full?: false; corner?: PanelCorner });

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
      ...spec, id: tile.id, size: 'single', phoneSize: 'single', label: tile.label, icon: tile.icon, ...smartOf(tile, spec), ...lookOf(tile, spec),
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

/** The tiles of which the hub does not have what they stand on. What the key may not read is not taken for gone. */
export function goneTiles(tiles: readonly TileLayout[], snapshot: HomeySnapshot): TileLayout[] {
  const missing = missingFeatures(snapshot.scopes);
  return tiles.filter((tile) => isKnownKind(tile.spec.kind) && !missing.includes(tile.spec.kind === 'flow' ? 'readFlows' : 'readDevices') && drawnTile(tile, snapshot) === null);
}

/** What a tile that is not drawn stood on: its device or flow, or its value when the device is still there. */
function lostRef(tile: TileLayout, snapshot: HomeySnapshot): string {
  const [base = '', value] = tileRefs(tile);
  return value !== undefined && Object.hasOwn(snapshot.devices, base) ? value : base;
}

/** The floor plan of a section, with where its tiles stand and what stood where something is gone; a tile beneath the plan is in neither. */
function drawnPlan(view: PlanView, tiles: readonly TileLayout[], shown: readonly { tile: TileLayout }[], snapshot: HomeySnapshot): DrawnPlan {
  return {
    view,
    spots: Object.fromEntries(shown.flatMap(({ tile: { id, at } }) => (at ? [[id, at]] : []))),
    gone: goneTiles(tiles, snapshot).flatMap((tile) => (tile.at ? [{ tileId: tile.id, ref: lostRef(tile, snapshot), label: tile.label, spots: tile.at }] : [])),
  };
}

function blockOf(section: SectionLayout, snapshot: HomeySnapshot, locale: string): Block {
  if (section.kind === 'hero') {
    return {
      type: 'hero', id: section.id,
      hero: section.hero ? heroFromChoice(section.hero, snapshot, locale) : pickHero(snapshot, locale),
      ...(section.span && section.span !== 1 ? { span: section.span } : {}),
    };
  }
  const shown = drawnTiles(section.tiles, snapshot);
  const tiles = shown.map(({ spec }) => spec);
  const { zone } = section;
  return sectionBlock({
    id: section.id, kind: section.kind, titleKey: zone === undefined ? `section.${section.kind}` : roomTitleKey(zone), tiles, name: section.name, icon: section.icon,
    ...(zone === undefined ? {} : { zone }),
    ...sectionShow(section),
    ...(section.span && section.span !== 1 ? { span: section.span } : {}),
    ...(section.frame === false ? { frame: false } : {}),
    ...(section.heading === false ? { heading: false } : {}),
    ...(section.folded ? { folded: true } : {}),
    ...(section.title ? { title: section.title } : {}),
    ...(section.counter === false ? { counter: false } : {}),
    ...(section.backdrop ? { backdrop: section.backdrop } : {}),
    ...(section.plan ? { plan: drawnPlan(section.plan, section.tiles, shown, snapshot) } : {}),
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
  if (board.arrangement.kind === 'pages') return { id: board.id, left: paired.filter((_, at) => isPage(sections[at]!)).map((entry) => entry.block), right: [], arrangement: board.arrangement };
  if (board.arrangement.kind === 'grid') {
    return { id: board.id, left, right, arrangement: board.arrangement, blocks: paired.map((entry) => entry.block) };
  }
  const at = sections.findIndex((s) => s.kind !== 'hero');
  return { id: board.id, left, right, arrangement: board.arrangement, panel: panelView(board.arrangement, sections[at], paired[at]?.block, snapshot) };
}

/** What a panel shows, and how: the whole of its section when that is a floor plan, otherwise the first tile of it. */
function panelView({ hideHeader, full, corner = 'br' }: Extract<BoardArrangement, { kind: 'panel' }>, section: SectionLayout | undefined, block: Block | undefined, snapshot: HomeySnapshot): PanelView {
  // it fills the dashboard, so it is never one row there, and there is no photo behind it
  const plan = block?.type === 'section' && block.section.plan ? withFields(block.section, { folded: undefined, backdrop: undefined }) : null;
  const first = plan ? undefined : section?.tiles[0];
  const tile = first ? drawnTile(first, snapshot) : null;
  const view = { hideHeader: hideHeader === true, sectionId: section?.id ?? null, tile, missing: first !== undefined && tile === null, ...(plan ? { plan } : {}) };
  return full ? { ...view, full, corner } : view;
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
    ...(choice.nameText ? { nameText: choice.nameText } : {}),
    ...(choice.lineText ? { lineText: choice.lineText } : {}),
  };
}

/** The own greeting of a dashboard, otherwise that of the Overzicht, also for the screen with the rooms and a room; null is the usual one. */
export function greetingOf(layout: HubLayout, boardId: string): ValueText | null {
  const of = (id: string): ValueText | undefined => layout.dashboards.find((d) => d.id === id)?.greeting;
  return of(boardId) ?? of(OVERVIEW_ID) ?? null;
}
