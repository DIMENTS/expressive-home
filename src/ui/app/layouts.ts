import { tilesFor } from '../../dashboard/classify';
import { generateDashboard } from '../../dashboard/generate';
import { sectionId, type Dashboard, type Grouping, type SectionKind, type TileSpec } from '../../dashboard/types';
import { dashboardsText, mergeChoices, sameChoices, withHubChoices, type HubChoices } from '../../storage/layout-normalize';
import { missingFeatures } from '../../homey/permissions';
import type { HomeySnapshot } from '../../homey/types';
import { inBar } from '../../layout/bar';
import { drawnTiles, type BoardView } from '../../layout/board';
import { applyEdit, freshStores, newLayoutId, type LayoutEdit } from '../../layout/edit';
import { countDropped, layoutFileName, plansHere, readLayoutFile, writeLayoutFile } from '../../layout/file';
import { everythingOn, freezeOverview } from '../../layout/freeze';
import { phoneSizesIn, withPhoneSizes } from '../../layout/phone';
import { tileRefs } from '../../layout/refs';
import { awayInTexts, reconcile, type GoneItem, type NewItem } from '../../layout/reconcile';
import { withoutLostThemes, withoutSlots } from '../../layout/slots';
import { defaultHubLayout, OVERVIEW_ID, roomOfBoard, ROOMS_ID, type DashboardLayout, type HubLayout, type SectionLayout, type TileLayout, valueRef } from '../../layout/types';
import { createUndoStack } from '../../layout/undo';
import { hasRooms, roomIdOf } from '../../rooms/zones';
import type { LiveValue } from '../../theme/live-file';
import type { ThemeSettings } from '../../theme/types';
import { isLeftKind } from '../model/layout';
import { boardView, roomBoard } from '../model/popup-view';

/** What the screen shows of the layouts. */
export interface LayoutState {
  /** The automatic dashboard of what the store has now. */
  dashboard: Dashboard | null;
  /** Of the hub in use; defaultHubLayout() when none is stored. */
  layout: HubLayout;
  /** The dashboard that is open; at the start the first in the bar. */
  boardId: string;
  board: BoardView | null;
  editing: boolean;
  /** There are rooms to speak of, and whether the screen with them is there. */
  hasRooms: boolean;
  roomsShown: boolean;
  /** Whether a room opens as a page or in a window over the rooms, on the screen with the rooms. */
  roomsOpen: 'page' | 'popup';
  canUndo: boolean;
  /** The number of the step that undo takes back now; null without one. */
  undoId: number | null;
  /** Empty while editing; news also while the Overzicht is automatic. */
  news: NewItem[];
  gone: GoneItem[];
}

/** `follow`: what the base colour of this device follows; a file never says it, for that has only a fixed colour. */
export interface Appearance { theme: ThemeSettings; sectionSeeds: Record<string, string>; follow?: LiveValue }

export type ImportResult = { ok: false; reason: 'file' | 'offline' } | { ok: true; dropped: number; otherHub: boolean };

export interface LayoutsDeps {
  /** Puts the chosen decimals on the values, before anything is worked out from them. */
  givePlaces?(places: Readonly<Record<string, number>>): void;
  snapshot(): HomeySnapshot | null;
  locale(): string;
  appearance(): Appearance;
  /** Puts the theme and the colours back, or those of a file. */
  setAppearance(appearance: Appearance): void;
  /** The stored layout of a hub, when there is one. */
  stored(hubId: string): HubLayout | undefined;
  /** Keeps the layout of a hub; saving itself is the caller's. */
  store(hubId: string, layout: HubLayout): void;
  /** The dashboard this device starts with, when one was chosen. */
  startBoard(): string | null;
  /** The themes this page itself saw go since it had the themes; without it, or as long as it does not know, none. */
  lostThemes?(): readonly string[];
  /** The state changed. */
  publish(): void;
}

/** A step that can be undone: the layout before it, what it left chosen for the whole hub and, after loading a file, the theme and colours before it. */
interface Step { id: number; layout: HubLayout; left: HubChoices; appearance: Appearance | null }

/** Edits of the sections of a dashboard: on the automatic Overzicht they freeze it first. */
/** Whether an edit arranges the tiles of a dashboard: on the automatic Overzicht that freezes it. A width on a phone, a greeting, the photo behind it or its place in the bar does not. */
const arranges = (edit: LayoutEdit): edit is Extract<LayoutEdit, { dashboardId: string }> =>
  'dashboardId' in edit && edit.type !== 'set-dashboard' && edit.type !== 'set-chart' && edit.type !== 'set-in-bar' && edit.type !== 'move-dashboard' && edit.type !== 'remove-dashboard'
  && edit.type !== 'set-phone-size' && edit.type !== 'set-greeting' && edit.type !== 'set-backdrop';

/**
 * What is chosen for the whole hub once a step is undone: what the step changed itself, such as a photo, an album, the
 * devices that were forgotten or what a file brought, is as it was before, unless somebody chose that anew since. The rest
 * stays as it is now. The devices of one theme, or of the house, are chosen as a whole, and so they go back as a whole.
 */
const choicesAfter = ({ layout: before, left }: Step, now: HubChoices): HubChoices => mergeChoices(now, left, before, 'there', [], 'whole');

/** The photos of rooms with only those of this hub, as far as the key may know its rooms; undefined when none is left. */
function roomPhotosHere(photos: HubLayout['roomPhotos'], snapshot: HomeySnapshot): HubLayout['roomPhotos'] {
  if (!photos || missingFeatures(snapshot.scopes).includes('readZones')) return photos;
  const here = Object.entries(photos).filter(([roomId]) => Object.hasOwn(snapshot.zones, roomId));
  return here.length > 0 ? Object.fromEntries(here) : undefined;
}

/** The decimals of a file for values this hub has. */
const placesHere = (places: HubLayout['places'], snapshot: HomeySnapshot): Record<string, number> =>
  Object.fromEntries(Object.entries(places ?? {}).filter(([ref]) => Object.values(snapshot.devices).some(({ id, capabilities }) => Object.keys(capabilities).some((cap) => valueRef(id, cap) === ref))));

/** Where a layout begins: the first dashboard in the bar. */
const firstInBar = (layout: HubLayout): string => layout.dashboards.find(inBar)?.id ?? OVERVIEW_ID;

/**
 * The layouts in the app controller: the layout of the hub in use, the dashboard that is open, the
 * edit mode and undo, and what the hub and the layout make of each other. Every change is kept at once.
 */
export function createLayouts(deps: LayoutsDeps) {
  /** Null: nothing is kept (the example hub, or no hub yet). */
  let hubId: string | null = null;
  let layout = defaultHubLayout();
  /** Nothing was stored yet, and nobody opened another dashboard: what comes begins where it should. */
  let provisional = false;
  let boardId: string = OVERVIEW_ID;
  let editing = false;
  let rooms = false;
  let dashboard: Dashboard | null = null;
  let board: BoardView | null = null;
  let news: NewItem[] = [];
  let gone: GoneItem[] = [];
  const undoSteps = createUndoStack<Step>();
  /** What the last step was part of: edits of one group, such as the letters of a name, are one step to undo. */
  let lastGroup: string | null = null;
  let stepIds = 0;

  const find = (id: string): DashboardLayout | undefined => layout.dashboards.find((d) => d.id === id);
  /** Where this device begins: the dashboard that was chosen for it, also one outside the bar, otherwise the first in the bar. */
  const first = (): string => {
    const start = deps.startBoard();
    return start !== null && canOpen(start) ? start : firstInBar(layout);
  };

  const roomsShown = (): boolean => layout.rooms !== false;
  /** A dashboard, the screen with the rooms, or a room. Before the hub answered nobody knows whether there are rooms. */
  function canOpen(id: string): boolean {
    if (find(id)) return true;
    const room = roomOfBoard(id);
    const snapshot = deps.snapshot();
    if ((id !== ROOMS_ID && room === null) || !roomsShown()) return false;
    if (!snapshot) return true;
    return hasRooms(snapshot) && (room === null || Object.values(snapshot.devices).some((device) => roomIdOf(device, snapshot) === room));
  }
  /** What stands there, open or not: a dashboard, the screen with the rooms, or a room. */
  function viewOf(id: string, snapshot: HomeySnapshot): BoardView | null {
    const own = find(id);
    if (own) return boardView(own, dashboard, snapshot, deps.locale());
    const room = roomOfBoard(id);
    return room === null ? { id, left: [], right: [] } : roomBoard(room, snapshot, deps.locale());
  }
  const overviewIsOwn = (): boolean => find(OVERVIEW_ID)?.sections != null;

  /** The Overzicht as the app makes it: per kind of device, or per room. */
  const automatic = (snapshot: HomeySnapshot): Dashboard => generateDashboard(snapshot, { grouping: layout.grouping ?? 'type', locale: deps.locale() });

  function keep(next: HubLayout): void {
    layout = next;
    if (hubId !== null) deps.store(hubId, layout);
  }

  /**
   * Works out everything again from what the store has now; a layout the hub changed is kept. Not
   * `persist`: only here, for a layout of another tab. Two tabs that see the hub differently would else write to each
   * other without end.
   */
  function refresh(persist = true): void {
    deps.givePlaces?.(layout.places ?? {});
    const snapshot = deps.snapshot();
    rooms = snapshot !== null && hasRooms(snapshot);
    if (!canOpen(boardId)) boardId = roomOfBoard(boardId) !== null && canOpen(ROOMS_ID) ? ROOMS_ID : firstInBar(layout);
    if (!snapshot) {
      dashboard = null;
      board = null;
      news = [];
      gone = [];
      return;
    }
    dashboard = automatic(snapshot);
    const result = reconcile(layout, snapshot, deps.locale());
    if (result.changed && persist) keep(result.layout);
    else layout = result.layout;
    ({ news, gone } = result);
    board = viewOf(boardId, snapshot);
  }

  /** What is chosen for the whole hub; what stands as it would without a choice is not written down. */
  function choose(next: HubChoices): void {
    if (sameChoices(next, layout)) return;
    keep(withHubChoices(layout, next));
    refresh();
    deps.publish();
  }

  /**
   * A new layout that can be undone; the same object is no change. The places of a theme that was thrown away before go
   * along: not at once, for the theme can still be put back, and undoing the step brings them back as well.
   */
  function commit(changed: HubLayout, appearance: Appearance | null = null, group: string | null = null): void {
    if (changed === layout) return;
    const next = withoutLostThemes(changed, deps.lostThemes?.() ?? []);
    const step = group !== null && group === lastGroup ? undoSteps.top : undefined;
    // a step that goes on leaves what it changes now as well
    if (step) step.left = mergeChoices(step.left, layout, next, 'here');
    else undoSteps.push({ id: (stepIds += 1), layout, left: next, appearance });
    lastGroup = group;
    keep(next);
    refresh();
    deps.publish();
  }

  /** The layout with the Overzicht as an own one; as it is when it already is, or when there is nothing to freeze. */
  function frozen(): HubLayout {
    const snapshot = deps.snapshot();
    if (overviewIsOwn() || !snapshot) return layout;
    const { sections, known, names } = freezeOverview(automatic(snapshot), snapshot);
    // the widths chosen on a phone beside it go into its tiles
    const own = ({ phoneSizes, ...dashboard }: DashboardLayout): DashboardLayout => ({ ...dashboard, sections: withPhoneSizes(sections, phoneSizes) });
    return { ...layout, dashboards: layout.dashboards.map((d) => (d.id === OVERVIEW_ID ? own(d) : d)), known, names: { ...layout.names, ...names } };
  }

  /** A place among the tiles that are shown as a place among all tiles of the section: the hidden ones (6.2) keep theirs. */
  function placeAmongAll(base: HubLayout, change: Extract<LayoutEdit, { type: 'move-tile' }>): LayoutEdit {
    const snapshot = deps.snapshot();
    const target = base.dashboards.find((d) => d.id === change.dashboardId)?.sections?.find((s) => s.id === change.toSectionId);
    if (!snapshot || !target) return change;
    const others = target.tiles.filter((tile) => tile.id !== change.tileId);
    const before = drawnTiles(others, snapshot)[Math.max(0, change.index)]?.tile;
    return { ...change, index: before === undefined ? others.length : others.indexOf(before) };
  }

  /** The widths beside a dashboard that fills itself, of the tiles it still has: of a tile that is gone none stays. */
  function withoutGone(next: HubLayout, dashboardId: string): HubLayout {
    const ids = new Set(dashboard?.sections.flatMap((section) => section.tiles.map((tile) => tile.id)) ?? []);
    const only = (d: DashboardLayout): DashboardLayout => {
      const phoneSizes = Object.fromEntries(Object.entries(d.phoneSizes ?? {}).filter(([id]) => ids.has(id)));
      return { ...d, phoneSizes };
    };
    return { ...next, dashboards: next.dashboards.map((d) => (d.id === dashboardId && d.sections === null && dashboard ? only(d) : d)) };
  }

  /** Whether it changed anything. */
  function edit(change: LayoutEdit, group: string | null = null): boolean {
    const base = arranges(change) && change.dashboardId === OVERVIEW_ID ? frozen() : layout;
    const next = applyEdit(base, change.type === 'move-tile' ? placeAmongAll(base, change) : change);
    if (next === base) return false;
    commit(change.type === 'set-phone-size' ? withoutGone(next, change.dashboardId) : next, null, group);
    return true;
  }

  /** The tiles the app itself would choose for something new, under ids of the layout. */
  function tilesForNew(ref: string, snapshot: HomeySnapshot): TileLayout[] {
    const item = news.find((n) => n.ref === ref);
    if (!item) return [];
    const device = item.kind === 'device' ? snapshot.devices[ref] : undefined;
    const flow = snapshot.flows.find((f) => item.kind === 'flow' && `flow:${f.id}` === ref);
    const specs: TileSpec[] = device ? tilesFor(device) : flow ? [{ kind: 'flow', id: ref, flowId: flow.id, flowKind: flow.kind, size: 'single' }] : [];
    return specs.map((spec) => {
      const id = newLayoutId('t');
      return {
        id, spec: { ...spec, id }, size: spec.size,
        ...(spec.cols === undefined ? {} : { cols: spec.cols }),
        ...(spec.rows === undefined ? {} : { rows: spec.rows }),
        label: null, icon: null, source: 'device',
      };
    });
  }

  /** The section of a kind on the Overzicht, made again in its usual column when it is gone. */
  function withSection(base: HubLayout, kind: SectionKind): HubLayout {
    const id = sectionId('type', kind);
    const section: SectionLayout = { id, kind, column: isLeftKind(kind) ? 'left' : 'right', name: null, icon: null, tiles: [], hero: null };
    return applyEdit(base, { type: 'add-section', dashboardId: OVERVIEW_ID, section, index: Infinity });
  }

  /** Puts something new on the Overzicht, in a section or (null) the suggested one. */
  function placeNew(ref: string, target: string | null, group: string | null = null): void {
    if (find(OVERVIEW_ID)?.arrangement?.kind === 'panel') return;
    const snapshot = deps.snapshot();
    const item = news.find((n) => n.ref === ref);
    if (!snapshot || !item) return;
    const own = target ?? item.room?.sectionId ?? null;
    const base = own === null ? withSection(frozen(), item.suggest) : frozen();
    const placed = applyEdit(base, { type: 'add-tiles', dashboardId: OVERVIEW_ID, sectionId: own ?? sectionId('type', item.suggest), tiles: tilesForNew(ref, snapshot) });
    if (placed !== base) commit(applyEdit(placed, { type: 'know', refs: [ref] }), null, group);
  }

  function undo(): void {
    const step = undoSteps.pop();
    if (!step) return;
    lastGroup = null;
    const before = layout;
    keep(withHubChoices(step.layout, choicesAfter(step, layout)));
    if (step.appearance) deps.setAppearance(step.appearance);
    // what is undone is seen: the dashboard it changes opens
    const were = new Map(before.dashboards.map((d) => [d.id, dashboardsText([d])]));
    const changed = layout.dashboards.filter((d) => dashboardsText([d]) !== were.get(d.id));
    if (changed.length > 0 && !changed.some((d) => d.id === boardId)) boardId = changed[0]!.id;
    refresh();
    deps.publish();
  }

  function importLayout(text: string): ImportResult {
    const file = readLayoutFile(text);
    const snapshot = deps.snapshot();
    if (!file) return { ok: false, reason: 'file' };
    if (!snapshot) return { ok: false, reason: 'offline' };
    const dropped = countDropped(file.dashboards, snapshot);
    // a text, a tile or a theme of another house names devices that are not here: they go before what was chosen here comes to it
    const whole = withHubChoices({ dashboards: plansHere(file.dashboards, snapshot), ...everythingOn(snapshot) }, { themeSlots: file.themeSlots, houseSlots: file.houseSlots });
    const read = withoutSlots(whole, awayInTexts(whole, snapshot));
    // What this hub does not have leaves at once, so it is not reported as gone as well.
    const away = reconcile(read, snapshot, deps.locale());
    const left = applyEdit(away.layout, { type: 'forget-gone', refs: away.gone.map((g) => g.ref) });
    const { grouping, rooms, roomsOpen } = file.grouping === undefined && file.rooms === undefined && file.roomsOpen === undefined ? layout : file;
    // of the places the file wins one by one, and the others of this house stay, with the names of their devices
    const { themeSlots, houseSlots } = mergeChoices(layout, {}, left, 'here');
    const next = withHubChoices({ ...left, names: { ...layout.names, ...left.names } }, {
      grouping, rooms, roomsOpen, themeSlots, houseSlots,
      backdrop: file.backdrop ?? layout.backdrop, roomPhotos: roomPhotosHere(file.roomPhotos, snapshot) ?? layout.roomPhotos, albums: file.albums ?? layout.albums, places: { ...layout.places, ...placesHere(file.places, snapshot) },
    });
    const before = deps.appearance();
    deps.setAppearance({ theme: file.theme, sectionSeeds: file.sectionSeeds });
    boardId = firstInBar(next);
    editing = false;
    // what the file stands on is known too, also when it could not be chosen here
    const onBoards = next.dashboards.flatMap((d) => (d.sections ?? []).flatMap((section) => section.tiles.flatMap((tile) => tileRefs(tile).slice(0, 1))));
    commit({ ...next, known: [...new Set([...everythingOn(snapshot).known, ...onBoards])] }, before);
    return { ok: true, dropped, otherHub: hubId === null || file.homeyId.toLowerCase() !== hubId };
  }

  return {
    state: (): LayoutState => ({
      dashboard, layout, boardId, board, editing, hasRooms: rooms, roomsShown: roomsShown(), roomsOpen: layout.roomsOpen ?? 'page', canUndo: undoSteps.size > 0, undoId: undoSteps.top?.id ?? null, news: editing ? [] : news, gone: editing ? [] : gone,
    }),
    refresh,
    edit, undo, placeNew, importLayout,
    /** The hub that is open now; null keeps nothing (the example hub). The same hub again keeps the edit mode and undo. */
    use(id: string | null): void {
      const next = id?.toLowerCase() ?? null;
      if (next === null || next !== hubId) {
        hubId = next;
        const stored = next === null ? undefined : deps.stored(next);
        provisional = next !== null && stored === undefined;
        layout = stored ?? defaultHubLayout();
        boardId = next === null ? firstInBar(layout) : first();
        editing = false;
        undoSteps.clear();
        lastGroup = null;
      }
      refresh();
    },
    /**
     * The stored layout changed in another tab or on another device: taken over, what could be undone here is not any
     * more. With `always` a hub without a layout counts as one with the first.
     */
    adopt(always = false): void {
      const stored = hubId === null ? undefined : deps.stored(hubId) ?? (always ? defaultHubLayout() : undefined);
      if (!stored || JSON.stringify(stored) === JSON.stringify(layout)) return;
      const arranged = stored.grouping !== layout.grouping || dashboardsText(stored.dashboards) !== dashboardsText(layout.dashboards);
      layout = stored;
      if (provisional) boardId = first();
      provisional = false;
      // only what the app keeps of names and devices: what can be undone here stays
      if (arranged) {
        undoSteps.clear();
        lastGroup = null;
      }
      refresh(false);
    },
    /** The dashboard is left: the edit mode ends. */
    leave(): void { editing = false; },
    /** A dashboard, the screen with the rooms, or a room that can be opened now. */
    canOpen,
    /** A dashboard that is not open, as it would be drawn; nothing is kept or opened. Null when it cannot be opened, or before the hub answered. */
    peekBoard(id: string): BoardView | null {
      const snapshot = deps.snapshot();
      return snapshot && canOpen(id) ? viewOf(id, snapshot) : null;
    },
    openBoard(id: string): void {
      provisional = false;
      lastGroup = null;
      if (id === boardId || !canOpen(id)) return;
      boardId = id;
      editing = false;
      refresh();
      deps.publish();
    },
    /** The dashboard this device starts with; when its dashboards are still to come it stays to be seen which. */
    openStart(): void {
      const still = provisional;
      this.openBoard(first());
      provisional = still;
    },
    setEditing(on: boolean): void {
      lastGroup = null;
      if (on === editing || (on && !find(boardId))) return;
      editing = on;
      deps.publish();
    },
    /** The automatic Overzicht per kind of device, or per room. A setting: no step to undo. */
    setGrouping(grouping: Grouping): void { choose({ ...layout, grouping: grouping === 'zone' ? 'zone' : undefined }); },
    /** Whether the screen with the rooms is there. */
    setRooms(shown: boolean): void { choose({ ...layout, rooms: shown ? undefined : false }); },
    /** How a room opens from there. */
    setRoomsOpen(as: 'page' | 'popup'): void { choose({ ...layout, roomsOpen: as === 'popup' ? 'popup' : undefined }); },
    dismissNew(ref: string): void { commit(applyEdit(layout, { type: 'know', refs: [ref] })); },
    /** What is gone now: something can have come back since the notice was worked out. */
    acknowledgeGone(): void {
      refresh();
      commit(applyEdit(layout, { type: 'forget-gone', refs: gone.map((g) => g.ref) }));
      deps.publish();
    },
    /**
     * The Overzicht of a first start, as an own layout: the first one, so no step to undo. Only while it is still
     * automatic: what another device arranged meanwhile stays.
     */
    arrangeOverview(arranged: { sections: SectionLayout[]; known: string[]; names: Record<string, string> }): boolean {
      if (overviewIsOwn() || hubId === null) return false;
      // the widths chosen on a phone beside it go into its tiles, as when it is frozen
      const own = ({ phoneSizes, ...dashboard }: DashboardLayout): DashboardLayout => ({ ...dashboard, sections: withPhoneSizes(arranged.sections, phoneSizes) });
      keep({ ...layout, dashboards: layout.dashboards.map((d) => (d.id === OVERVIEW_ID ? own(d) : d)), known: arranged.known, names: { ...layout.names, ...arranged.names } });
      undoSteps.clear();
      lastGroup = null;
      refresh();
      deps.publish();
      return true;
    },
    /** Every tile of an own widget (`own:<id>`) gets other storage, by `idFor` what it had. No step back: that would point at what was before. */
    freshStores(widget: string, idFor: (was: string) => string): void {
      keep(freshStores(layout, widget, idFor));
      undoSteps.clear();
      lastGroup = null;
      refresh();
      deps.publish();
    },
    resetOverview(): void {
      if (!overviewIsOwn()) return;
      // the widths chosen on a phone stay, beside it
      const automatic = (d: DashboardLayout): DashboardLayout => {
        const phoneSizes = phoneSizesIn(d.sections ?? []);
        const { arrangement: _arrangement, ...rest } = d;
        return { ...rest, sections: null, ...(phoneSizes ? { phoneSizes } : {}) };
      };
      commit({ ...layout, dashboards: layout.dashboards.map((d) => (d.id === OVERVIEW_ID ? automatic(d) : d)) });
    },
    /** Null when no hub is known yet: there is nothing to save. `plans`: whether the floor plans go along, which they do unless it says no. */
    exportLayout(now: Date, how: { plans?: boolean } = {}): { fileName: string; text: string } | null {
      if (hubId === null && deps.snapshot() === null) return null;
      return { fileName: layoutFileName(now), text: writeLayoutFile({ homeyId: hubId ?? deps.snapshot()?.homeyId ?? '', ...deps.appearance(), layout }, now, how) };
    },
  };
}
