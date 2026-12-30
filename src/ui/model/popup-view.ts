import { NO_ROOM, type Dashboard, type PopupTarget, type Section, type TileSpec } from '../../dashboard/types';
import type { HomeySnapshot } from '../../homey/types';
import type { Translate } from '../../i18n/index';
import { boardFromDashboard, boardFromLayout, type Block, type BoardView } from '../../layout/board';
import { isPages } from '../../layout/pages';
import { roomBoardId, ROOMS_ID, type DashboardLayout, type HeroChart, type HubLayout } from '../../layout/types';
import { roomDashboard, roomsOf, type Room } from '../../rooms/rooms';
import { roomIdOf, zoneIcon } from '../../rooms/zones';
import type { Gesture } from '../../smart/gestures';
import { popupTarget } from '../../smart/tap';
import type { IconName } from '../icons/icons';
import { boardIconOf, boardTitle } from './board-names';
import { sectionTitle, shownSectionIcon } from './layout';

/** So many pop-ups can be on top of each other. */
export const MAX_POPUPS = 3;

/** What pop-ups are made of: the layout, the automatic dashboard beside it, and what is on the hub. */
export interface PopupSource { layout: HubLayout; dashboard: Dashboard | null; snapshot: HomeySnapshot; t: Translate }

/** What is in a pop-up, as it is drawn. */
export interface PopupView {
  key: string; target: PopupTarget; kind: 'section' | 'board' | 'room';
  /** The plain name: a title with values in it is filled in by whoever draws it. */
  name: string; icon: IconName;
  /** Of a section only. */
  section: Section | null;
  /** The name of the dashboard a section is of. */
  under: string | null;
  /** Everything in one column. */
  board: BoardView;
  /** The chart chosen for the hero of a whole dashboard. */
  chart: HeroChart | null;
  /** Of a room only. */
  room: Room | null;
}

/** Every tile there is in it, also one that is hidden now. */
export const popupTiles = ({ board: { left, panel } }: PopupView): TileSpec[] =>
  (panel ? panel.plan?.tiles ?? (panel.tile ? [panel.tile] : []) : left.flatMap((block) => (block.type === 'section' ? block.section.tiles : [])));

/** The same for two targets that show the same. */
export function popupKey(target: PopupTarget): string {
  return JSON.stringify('zoneId' in target ? ['room', target.zoneId] : target.sectionId === undefined ? ['board', target.boardId] : ['section', target.boardId, target.sectionId]);
}

/** A dashboard as it is drawn, open or not; null while there is nothing yet to fill an automatic one with. */
export function boardView(board: DashboardLayout, automatic: Dashboard | null, snapshot: HomeySnapshot, locale: string): BoardView | null {
  if (board.sections !== null) return boardFromLayout(board, snapshot, locale);
  return automatic === null ? null : boardFromDashboard(automatic, board.id, board.phoneSizes);
}

/** A room as it is drawn: never arranged by anyone, so made anew every time. */
export function roomBoard(zoneId: string, snapshot: HomeySnapshot, locale: string): BoardView {
  const deviceIds = Object.values(snapshot.devices).filter((device) => roomIdOf(device, snapshot) === zoneId).map((device) => device.id);
  return boardFromDashboard(roomDashboard({ deviceIds }, snapshot, locale), roomBoardId(zoneId));
}

/** What is drawn below each other: a grid in its own order, otherwise the hero, the left column and the right one. A hero with nothing to show is left out. */
function oneColumn(view: BoardView): BoardView {
  const all = view.blocks ?? [...view.left, ...view.right].sort((a, b) => Number(b.type === 'hero') - Number(a.type === 'hero'));
  return { id: view.id, left: all.filter((block) => block.type === 'section' || block.hero !== null), right: [], ...(view.panel ? { arrangement: view.arrangement!, panel: view.panel } : {}) };
}

/** A room by its id, also one that has no devices now; null when there is no such room. */
function findRoom(zoneId: string, { snapshot, t }: PopupSource): Room | null {
  const room = roomsOf(snapshot, t).find((one) => one.id === zoneId);
  if (room) return room;
  if (zoneId === NO_ROOM) return { id: NO_ROOM, name: t('rooms.none'), icon: 'category', deviceIds: [] };
  const zone = Object.hasOwn(snapshot.zones, zoneId) ? snapshot.zones[zoneId] : undefined;
  return zone ? { id: zoneId, name: zone.name.trim() || t('rooms.unnamed'), icon: zoneIcon(zone.icon), deviceIds: [] } : null;
}

const sectionsIn = (view: BoardView): Section[] => (view.blocks ?? [...view.left, ...view.right]).flatMap((block: Block) => (block.type === 'section' ? [block.section] : []));
/** The sections that open by themselves: a dashboard of one tile opens whole only. */
const openable = (view: BoardView): Section[] => (view.panel ? [] : sectionsIn(view));

/** What a pop-up shows now; null when it is no longer there. */
export function findPopup(source: PopupSource, of: PopupTarget): PopupView | null {
  const { layout, snapshot, t } = source;
  const target = popupTarget(of);
  const key = popupKey(target);
  if ('zoneId' in target) {
    const room = findRoom(target.zoneId, source);
    return room && { key, target, kind: 'room', name: room.name, icon: room.icon, section: null, under: null, board: oneColumn(roomBoard(target.zoneId, snapshot, t.locale)), chart: null, room };
  }
  const found = layout.dashboards.find((board) => board.id === target.boardId);
  const view = found ? boardView(found, source.dashboard, snapshot, t.locale) : null;
  if (!found || !view) return null;
  if (target.sectionId === undefined) return { key, target, kind: 'board', name: boardTitle(found, t), icon: boardIconOf(found), section: null, under: null, board: oneColumn(view), chart: found.chart ?? null, room: null };
  const own = openable(view).find((section) => section.id === target.sectionId);
  if (!own) return null;
  // its name is at the top of the pop-up already
  const { folded: _folded, ...rest } = own;
  const section: Section = { ...rest, heading: false };
  return {
    key, target, kind: 'section', name: sectionTitle(own, t), icon: shownSectionIcon(own), section, under: boardTitle(found, t),
    board: { id: view.id, left: [{ type: 'section', section }], right: [] }, chart: null, room: null,
  };
}

/** What is on a page or in a pop-up: the pop-ups its tiles, the rooms on its floor plans and its collapsed sections open, and whether what is asked about is there. */
interface Inside { opens: readonly PopupTarget[]; holds: boolean }
/** One section of a dashboard: what its tiles and the rooms on its floor plan open, and the section itself, which it opens while it is collapsed. */
interface Row extends Inside { self: PopupTarget; folded: boolean }

/** What opens a pop-up: a tile, by its id, or the name of a room on the floor plan of a section. */
export type PopupFrom = string | { sectionId: string; roomId: string };

const GESTURES: readonly Gesture[] = ['tap', 'hold', 'double'];

/**
 * Whether another choice for one gesture on one tile, or for one room, makes a row of more pop-ups than there can be. It
 * looks at every row of different ones that begins on a page, under a tap, holding or a double tap: what is open already is
 * gone back to. What the gesture on the tile, or the room, opens now does not count.
 */
function deepRows(source: PopupSource, from: PopupFrom, asked: Gesture): (target: PopupTarget) => boolean {
  const { layout, snapshot, t } = source;
  const boards = new Map<string, Row[]>();
  const opened = (spec: TileSpec): PopupTarget[] => GESTURES.flatMap((gesture) => {
    const does = spec[gesture];
    return does?.do === 'popup' && !(spec.id === from && gesture === asked) ? [popupTarget(does)] : [];
  });
  const isAsked = (sectionId: string, roomId: string): boolean => typeof from !== 'string' && from.sectionId === sectionId && from.roomId === roomId;
  for (const board of layout.dashboards) {
    const view = boardView(board, source.dashboard, snapshot, t.locale);
    if (!view) continue;
    boards.set(board.id, sectionsIn(view).map(({ id, tiles, folded, plan }): Row => {
      const rooms = plan?.view.floors.flatMap((floor) => floor.rooms) ?? [];
      return {
        self: view.panel ? { boardId: board.id } : { boardId: board.id, sectionId: id }, folded: folded === true && !view.panel,
        holds: tiles.some((spec) => spec.id === from) || rooms.some((room) => isAsked(id, room.id)),
        opens: [...tiles.flatMap(opened), ...rooms.flatMap(({ id: roomId, tap }) => (tap?.do === 'popup' && !isAsked(id, roomId) ? [popupTarget(tap)] : []))],
      };
    }));
  }
  const rowOf = (target: Extract<PopupTarget, { boardId: string }>): Row | undefined =>
    boards.get(target.boardId)?.find((row) => 'sectionId' in row.self && row.self.sectionId === target.sectionId);
  const exists = (target: PopupTarget): boolean =>
    ('zoneId' in target ? findRoom(target.zoneId, source) !== null : target.sectionId === undefined ? boards.has(target.boardId) : rowOf(target) !== undefined);

  /** Of the `depth`th pop-up, or 0 for a page. The last one there can be shows its collapsed sections whole. */
  const together = (rows: readonly Row[], depth: number): Inside => {
    const row = (one: Row): boolean => one.folded && depth < MAX_POPUPS;
    const opens = new Map(rows.flatMap((one) => (row(one) ? [one.self] : one.opens)).filter(exists).map((target) => [popupKey(target), target]));
    return { opens: [...opens.values()], holds: rows.some((one) => one.holds && !row(one)) };
  };
  const inside = (target: PopupTarget, depth: number): Inside => {
    // the tiles of a room have no tap of their own
    if ('zoneId' in target) return { opens: [], holds: false };
    if (target.sectionId === undefined) return together(boards.get(target.boardId) ?? [], depth);
    const row = rowOf(target);
    return together(row ? [{ ...row, folded: false }] : [], depth);
  };

  /** Every row of pop-ups, by key, with the tile or room in the last of them; empty for one on a page. */
  const reached: string[][] = [];
  const walk = (row: string[], here: Inside): void => {
    if (here.holds) reached.push(row);
    if (row.length === MAX_POPUPS) return;
    for (const target of here.opens) if (!row.includes(popupKey(target))) walk([...row, popupKey(target)], inside(target, row.length + 1));
  };
  walk([], together([...boards.values()].flat(), 0));

  const grows = (row: readonly string[], target: PopupTarget): boolean => {
    const key = popupKey(target);
    if (row.includes(key)) return false;
    if (row.length === MAX_POPUPS) return true;
    return inside(target, row.length + 1).opens.some((next) => grows([...row, key], next));
  };
  return (target) => exists(target) && reached.some((row) => grows(row, target));
}

/** A pop-up a tile or a room can open; `tooDeep`: it would be one too many. */
export interface PopupChoice { target: PopupTarget; name: string; icon: IconName; tooDeep: boolean }
/** The choices of one dashboard, or the rooms. */
export interface PopupGroup { id: string; name: string; choices: PopupChoice[] }

/**
 * Everything a gesture on this tile, or a tap on this room of a floor plan, can open as a pop-up: per dashboard the whole of
 * it and its sections, also outside the bar, and the rooms last. The gesture is one of a tile only.
 */
export function popupChoices(source: PopupSource, from: PopupFrom, gesture: Gesture = 'tap'): PopupGroup[] {
  const { layout, snapshot, t } = source;
  const tooDeep = deepRows(source, from, gesture);
  const choice = (target: PopupTarget, name: string, icon: IconName): PopupChoice => ({ target, name, icon, tooDeep: tooDeep(target) });
  // one for a small panel is opened on that only
  const groups = layout.dashboards.filter((board) => !isPages(board)).flatMap((board): PopupGroup[] => {
    const view = boardView(board, source.dashboard, snapshot, t.locale);
    if (!view) return [];
    return [{ id: board.id, name: boardTitle(board, t), choices: [
      choice({ boardId: board.id }, t('smart.tap.popupWhole'), boardIconOf(board)),
      ...openable(view).map((section) => choice({ boardId: board.id, sectionId: section.id }, sectionTitle(section, t), shownSectionIcon(section))),
    ] }];
  });
  const rooms = roomsOf(snapshot, t).filter((room) => room.id !== NO_ROOM).map((room) => choice({ zoneId: room.id }, room.name, room.icon));
  return rooms.length > 0 ? [...groups, { id: ROOMS_ID, name: t('nav.rooms'), choices: rooms }] : groups;
}
