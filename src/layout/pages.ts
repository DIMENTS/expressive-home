import { effectiveCols, effectiveRows, fitSize } from './tiles';
import type { BoardArrangement, DashboardLayout, HubLayout, SectionLayout, TileLayout } from './types';

// A dashboard for a small panel on the wall: pages of six places that each fill its screen. A page is an ordinary own
// section, so a version of the app that does not know pages shows them as sections.

export const PAGE_COLS = 2;
export const PAGE_ROWS = 3;
/** So many pages can be added; more of them, out of a file or from an older page, stay. */
export const PAGES_MAX = 10;

/** What stands in the bar for every dashboard for a small panel together; no dashboard can have such an id. */
export const PANELS_ID = 'view:panels';

type Pages = Extract<BoardArrangement, { kind: 'pages' }>;
export const pagesOf = (board: Pick<DashboardLayout, 'arrangement'> | undefined): Pages | null => (board?.arrangement?.kind === 'pages' ? board.arrangement : null);
export const isPages = (board: Pick<DashboardLayout, 'arrangement'> | undefined): boolean => pagesOf(board) !== null;

/** Whether a section is a page: the hero and a floor plan can only have come from an older version, and are kept without being drawn. */
export const isPage = (section: Pick<SectionLayout, 'kind' | 'plan'>): boolean => section.kind !== 'hero' && !section.plan;

/** Where a tile stands on its page, counted from 0, and how many places it takes. */
export interface Place { id: string; col: number; row: number; cols: number; rows: number }
type Sized = Pick<TileLayout, 'id' | 'spec' | 'size' | 'cols' | 'rows'>;

/** How many places a tile takes. A flow is a quarter wide elsewhere, and one place here unless it was made wider. */
export function placesOf({ spec: { kind }, size, cols, rows }: Sized): { cols: number; rows: number } {
  const wide = kind === 'flow' ? (cols ?? 1) > 1 : effectiveCols(kind, size, cols) > 1;
  return { cols: wide ? PAGE_COLS : 1, rows: kind === 'flow' ? 1 : effectiveRows(rows) };
}

/**
 * The tiles in their order, each in the first place after the one before it that has room, as a grid lays them: beside a
 * tile that is too wide for what is left, a place stays empty. More than PAGE_ROWS rows do not fit.
 */
export function placed(tiles: readonly Sized[]): { places: Place[]; rows: number } {
  /** How far down each column is taken. */
  const taken = Array.from({ length: PAGE_COLS }, () => new Set<number>());
  const places: Place[] = [];
  let [col, row] = [0, 0];
  for (const tile of tiles) {
    const { cols, rows } = placesOf(tile);
    const free = (): boolean => col + cols <= PAGE_COLS && Array.from({ length: cols * rows }, (_, at) => !taken[col + (at % cols)]!.has(row + Math.floor(at / cols))).every(Boolean);
    while (!free()) [col, row] = col + 1 < PAGE_COLS ? [col + 1, row] : [0, row + 1];
    for (let at = 0; at < cols * rows; at += 1) taken[col + (at % cols)]!.add(row + Math.floor(at / cols));
    places.push({ id: tile.id, col, row, cols, rows });
  }
  return { places, rows: Math.max(0, ...places.map((place) => place.row + place.rows)) };
}

/** Whether these tiles, with one more, stay on one page. */
export const fitsPage = (tiles: readonly Sized[], ...more: readonly Sized[]): boolean => placed([...tiles, ...more]).rows <= PAGE_ROWS;

const narrow = (tile: TileLayout): TileLayout => {
  const size = fitSize(tile.spec.kind, 'single');
  const { cols: _wide, ...rest } = tile;
  const { cols: _also, ...spec } = tile.spec;
  return { ...rest, size, spec: { ...spec, size } as TileLayout['spec'] };
};
const low = ({ rows: _high, ...tile }: TileLayout): TileLayout => {
  const { rows: _also, ...spec } = tile.spec;
  return { ...tile, spec: spec as TileLayout['spec'] };
};

/** New tiles as they come on a page: a lamp takes one place, as on a phone, and another one less when there is no room for all of it. */
export function ontoPage(tiles: readonly Sized[], more: readonly TileLayout[]): TileLayout[] {
  const added: TileLayout[] = [];
  for (const tile of more) {
    const first = tile.spec.kind === 'light' ? narrow(tile) : tile;
    added.push([first, narrow(first), low(narrow(first))].find((one) => fitsPage([...tiles, ...added], one)) ?? first);
  }
  return added;
}

/** How many places are left behind the last tile, for one tile of one place each. */
export function placesLeft(tiles: readonly Sized[]): number {
  const { places } = placed(tiles);
  const last = places[places.length - 1];
  const next = last ? last.row * PAGE_COLS + last.col + 1 : 0;
  const taken = new Set(places.flatMap(({ col, row, cols, rows }) => Array.from({ length: cols * rows }, (_, at) => (row + Math.floor(at / cols)) * PAGE_COLS + col + (at % cols))));
  return Array.from({ length: PAGE_COLS * PAGE_ROWS }, (_, at) => at).filter((at) => at >= next && !taken.has(at)).length;
}

/**
 * Whether an edit leaves every page within its places, no more pages than there can be, and nothing on them that is no page.
 * What was above one of those already may stay, and get less.
 */
export function pagesFit(before: HubLayout, after: HubLayout): boolean {
  return after.dashboards.every((board) => {
    if (!isPages(board) || before.dashboards.includes(board)) return true;
    const was = before.dashboards.find(({ id }) => id === board.id)?.sections ?? [];
    const sections = board.sections ?? [];
    if (sections.length > Math.max(PAGES_MAX, was.length)) return false;
    return sections.every((section) => {
      const old = was.find(({ id }) => id === section.id);
      if (section === old) return true;
      if (!isPage(section)) return old !== undefined && !isPage(old);
      if (section.backdrop && !old?.backdrop) return false;
      return placed(section.tiles).rows <= Math.max(PAGE_ROWS, old ? placed(old.tiles).rows : 0);
    });
  });
}
