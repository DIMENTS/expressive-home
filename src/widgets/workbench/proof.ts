import { isGuarded } from '../../controls/danger';
import { mayBeFree } from '../../controls/real-state';
import { sectionFor, tilesFor } from '../../dashboard/classify';
import { isDeviceTile, type DeviceTileSpec, type FlowTileSpec, type TileCols, TileRows, WidgetSettingValue } from '../../dashboard/types';
import { assetName, type FoundFile } from '../../files/resolve';
import { createNoFiles, type FileSource } from '../../files/source';
import { svgAddress } from '../../files/svg-clean';
import type { FileInfo } from '../../files/types';
import { toDevice, toSnapshot } from '../../homey/map';
import type { Capability, CapabilityValue, Device, HomeySnapshot } from '../../homey/types';
import { createTranslate, type Language, type Translate } from '../../i18n/index';
import { ROOMS_ID } from '../../layout/types';
import { houseRaw } from '../../mock/house';
import { zonesInOrder } from '../../rooms/zones';
import { createStore, type Store } from '../../state/store';
import { WIDGET_USE } from '../../templates/ids';
import { sampleFor } from '../../templates/sample';
import type { TemplateKind } from '../../templates/types';
import type { BoardChoice, FilesContext, UiActions, UiContext, WidgetContext } from '../../ui/app/context';
import { createDemoMock } from '../../ui/app/demo';
import { createHistoryAccess, type HistoryAccess } from '../../ui/app/history';
import { tileView } from '../../ui/model/tile-view';
import type { OwnTrial } from '../../ui/tiles/own-widget';
import { kindValue, readKind, readRoom } from '../../ui/model/widget-picks';
import { HOUSE_KINDS } from '../../ui/model/widget-files';
import { energyPeriodClock, readEnergyReport, type EnergyPeriod } from '../energy';
import { createReadSource, type ReadSource } from '../live-reads';
import type { FramePool } from '../frame-pool';
import { groupIds } from '../more';
import { permissionsOf } from '../permissions';
import { pickedValue, pickedWord } from '../picked';
import { applyStoreOps, emptyStore, storeBytes, type ShownEntry, type StoreChange, type StoreClient, type StoreDoc, type StoreSight, type WidgetStore } from '../stores';
import { readWeather } from '../weather';
import { drawsKinds, firstSize, spanOf, WIDGET_KINDS, type WidgetFile, type WidgetSettingFile } from '../widget-file';
import type { WidgetFrom } from '../widget-library';

// Where a widget is tried out before it stands on a dashboard: the example house, where everything goes on and off, or one's
// own house to look at. No way leads out of either to a command on the hub, to what widgets keep, or to the dashboards.

export type ProofHouse = 'example' | 'mine';

// ----- how large -----

export interface ProofSize { id: string; cols: TileCols; rows: TileRows; panel: boolean; full: boolean; /** Whether the file says that the widget can have it. */ fits: boolean }

const TILES: readonly (readonly [TileCols, TileRows])[] = [[1, 1], [2, 1], [2, 2], [4, 2], [4, 3]];

/** The sizes to look at: a few of a tile, a panel and the whole dashboard. A widget that has none of those of a tile brings its smallest; one that draws tiles has only those. */
export function proofSizes(widget: WidgetFile): ProofSize[] {
  const { cols: [fromCols, toCols], rows: [fromRows, toRows], panel, full } = spanOf(widget);
  const tile = ([cols, rows]: readonly [TileCols, TileRows]): ProofSize =>
    ({ id: `${cols}x${rows}`, cols, rows, panel: false, full: false, fits: cols >= fromCols && cols <= toCols && rows >= fromRows && rows <= toRows });
  const tiles = TILES.map(tile);
  const { size, cols = size === 'wide' ? 2 : 1, rows = 1 } = firstSize(widget);
  const whole = { cols: 4, rows: 3, panel: true } as const;
  return [
    ...(tiles.some(({ fits }) => fits) ? [] : [tile([cols, rows])]), ...tiles,
    ...(drawsKinds(widget).length > 0 ? [] : [{ id: 'panel', ...whole, full: false, fits: panel }, { id: 'full', ...whole, full: true, fits: full }]),
  ];
}

// ----- what is chosen in its settings -----

/** The one place where a widget keeps something in a trial. It is that of no tile: such an id is random. */
const PROOF_STORE = '0'.repeat(32);
/** Of a setting for some devices so many are chosen, also when it can hold more. */
const SOME = 4;

type Settings = Record<string, WidgetSettingValue>;
type House = Pick<HomeySnapshot, 'devices' | 'zones' | 'flows'>;

/** The first of those that do best, on one wish after another; a wish that none can grant is no wish. */
function best<T>(all: readonly T[], ...wishes: ((one: T) => boolean)[]): readonly T[] {
  return wishes.reduce((left, wish) => { const some = left.filter(wish); return some.length > 0 ? some : left; }, all);
}
/** What is chosen may not depend on the language of a screen. */
const LANGUAGE = 'en';
const names = new Intl.Collator(LANGUAGE);
const byName = (one: { id: string; name: string }, other: { id: string; name: string }): number => names.compare(one.name, other.name) || (one.id < other.id ? -1 : 1);

const valuesOf = (device: Device): Capability[] => device.capabilityOrder.flatMap((id) => device.capabilities[id] ?? []);
const isShown = ({ value }: Capability): boolean => value !== null;
const isNumber = ({ value }: Capability): boolean => typeof value === 'number';
const isMeasured = (cap: Capability): boolean => isNumber(cap) && cap.baseId.startsWith('measure_');
const hasSome = (test: (cap: Capability) => boolean) => (device: Device): boolean => valuesOf(device).some(test);
const isAvailable = ({ available }: Device): boolean => available;
/** Something that goes on and off without a question. */
const switches = (device: Device): boolean => device.capabilities['onoff']?.setable === true && !isGuarded(device, 'onoff');

/**
 * What the settings of a widget hold in a trial: for each a choice of this house that suits it, kept as the window with its
 * settings does. What somebody chose (`kept`) stays while it is there, also when that is nothing. The same house always gives
 * the same choices. `there`: the dashboards and the files there are; without them none is chosen.
 */
export function guessSettings(widget: WidgetFile, snapshot: House, kept: Settings, there: { boards?: readonly BoardChoice[]; files?: readonly FileInfo[] } = {}): Settings {
  const { settings } = widget;
  const { boards, files } = there;
  const may = permissionsOf(widget);
  const rooms = zonesInOrder(snapshot.zones, LANGUAGE).map(({ id }) => id);
  const placeOf = ({ zoneId }: Device): number => (zoneId !== null && rooms.includes(zoneId) ? rooms.indexOf(zoneId) : rooms.length);
  const devices = Object.values(snapshot.devices).sort((a, b) => placeOf(a) - placeOf(b) || byName(a, b));
  const inRoom = (id: string): Device[] => devices.filter(({ zoneId }) => zoneId === id);
  const mine = (id: string): WidgetSettingValue | undefined => (Object.hasOwn(kept, id) ? kept[id] : undefined);
  // two settings of a kind are of use for two different things
  const used = new Set(settings.flatMap(({ id, type }) => (type === 'device' ? [mine(id)] : type === 'zone' ? [readRoom(mine(id))?.id] : [])));
  const chosen: Settings = {};
  const deviceOf = ({ device = '' }: WidgetSettingFile): Device | undefined => { const id = chosen[device]; return typeof id === 'string' ? snapshot.devices[id] : undefined; };
  const roomOf = ({ zone }: WidgetSettingFile): string | null => (zone === undefined ? null : readRoom(chosen[zone])?.id ?? null);

  /** What somebody chose, as far as it is still there; undefined when nothing is left of it. */
  function stillThere(setting: WidgetSettingFile, value: WidgetSettingValue): WidgetSettingValue | undefined {
    const when = (there: boolean): WidgetSettingValue | undefined => (there ? value : undefined);
    switch (setting.type) {
      case 'text': case 'textarea': return when(typeof value === 'string');
      case 'number': return when(typeof value === 'number');
      case 'checkbox': return when(typeof value === 'boolean');
      case 'dropdown': return when(setting.values?.some(({ id }) => id === value) ?? false);
      case 'device': return when(typeof value === 'string' && Object.hasOwn(snapshot.devices, value));
      case 'capability': return when(typeof value === 'string' && Object.hasOwn(deviceOf(setting)?.capabilities ?? {}, value));
      case 'devices': {
        const left = groupIds(value).filter((id) => Object.hasOwn(snapshot.devices, id) && (setting.kind === undefined || sectionFor(snapshot.devices[id]!) === setting.kind));
        return left.length > 0 ? left.join(',') : undefined;
      }
      case 'zone': return when(rooms.includes(readRoom(value)?.id ?? ''));
      case 'class': { const kind = readKind(value)?.kind; return when(kind !== undefined && (setting.kind ?? kind) === kind); }
      case 'flow': return when(snapshot.flows.some(({ id }) => id === value));
      case 'board': { const id = pickedWord('board', value); return when(id !== null && (boards?.some((board) => board.id === id) ?? true)); }
      case 'asset': {
        const name = assetName(pickedWord('asset', value) ?? '');
        return when(name !== null && (files?.some((file) => isOfKind(setting, file) && (file.name === name || file.aliases.includes(name))) ?? true));
      }
      default: return undefined;
    }
  }

  /** A choice that suits a setting; undefined when there is none, or when the file gives one by itself. */
  function guess(setting: WidgetSettingFile): WidgetSettingValue | undefined {
    switch (setting.type) {
      case 'dropdown': return setting.default === undefined ? setting.values?.[0]?.id : undefined;
      case 'device': {
        const shown = settings.filter(({ type, device }) => type === 'capability' && device === setting.id);
        const wishes = may.has('control') ? [switches] : [];
        return best(devices, ({ capabilities }) => shown.every((one) => typeof one.default !== 'string' || Object.hasOwn(capabilities, one.default)),
          isAvailable, ({ id }) => !used.has(id), ...wishes, ...(shown.length > 0 ? [hasSome(isMeasured), hasSome(isNumber)] : []))[0]?.id;
      }
      case 'capability': return best(valuesOf(deviceOf(setting) ?? NO_DEVICE), ({ id }) => id === setting.default, isMeasured, isNumber, isShown)[0]?.id;
      case 'devices': {
        const some = best(devices.filter((one) => setting.kind === undefined || sectionFor(one) === setting.kind), isAvailable, ...(may.has('control') ? [switches] : []));
        return some.length > 0 ? some.slice(0, Math.min(setting.max ?? SOME, SOME)).map(({ id }) => id).join(',') : undefined;
      }
      // the fullest room has the most to show
      case 'zone': return best(rooms.filter((id) => !used.has(id) && inRoom(id).length > 0).sort((a, b) => inRoom(b).length - inRoom(a).length),
        (id) => settings.every(({ type, zone, kind }) => type !== 'class' || zone !== setting.id || kind === undefined || inRoom(id).some((one) => sectionFor(one) === kind)))[0];
      case 'class': {
        const room = roomOf(setting);
        const kindsIn = (some: readonly Device[]): ReadonlySet<string> => new Set(some.map(sectionFor));
        const [here, all] = [kindsIn(room === null ? [] : inRoom(room)), kindsIn(devices)];
        const kind = setting.kind ?? WIDGET_KINDS.find((one) => here.has(one)) ?? WIDGET_KINDS.find((one) => all.has(one));
        return kind === undefined ? undefined : kindValue(kind, here.has(kind));
      }
      case 'flow': return best([...snapshot.flows].sort(byName), ({ off }) => off !== true, ({ startable }) => startable)[0]?.id;
      case 'board': return boards?.[0] ? pickedValue('board', boards[0].id) : undefined;
      case 'asset': {
        const file = files?.find((one) => isOfKind(setting, one));
        return file ? pickedValue('asset', `asset:${file.name}`) : undefined;
      }
      default: return undefined;
    }
  }

  for (const setting of settings) {
    const value = mine(setting.id);
    const next = setting.type === 'store' ? PROOF_STORE : value === null ? null : (value === undefined ? undefined : stillThere(setting, value)) ?? guess(setting);
    if (next === undefined) continue;
    chosen[setting.id] = next;
    if (setting.type === 'device' || setting.type === 'zone') used.add(next);
  }
  return chosen;
}

const NO_DEVICE = { capabilityOrder: [], capabilities: {} } as unknown as Device;
const isOfKind = ({ file = 'image' }: WidgetSettingFile, { kind }: FileInfo): boolean => HOUSE_KINDS[file] === kind;

// ----- the house -----

export interface ProofAsk {
  house: ProofHouse;
  /** Whose the widget is. One from someone else is always in the example house: its code reads nothing of this one. */
  from: WidgetFrom;
  /** What every tile of the page gets. Only read, and only for one's own house. */
  real: UiContext;
  /** What the page says of itself and not of the house, so also for a widget from someone else: whether own widgets may start on it, whether somebody is there. */
  page: Pick<WidgetContext, 'safe' | 'held' | 'resting' | 'onResting' | 'used'>;
  widget: WidgetFile;
  language: Language;
}
/** `store`: what the widget keeps, for as long as the trial goes on. */
export interface Proof { ctx: UiContext; store: WidgetStore; stop(): void }

/** Turns a way to listen into one that ends with the trial. */
type During = <Args extends unknown[]>(listen: (...args: Args) => () => void) => (...args: Args) => () => void;
/** What a house gives to look at; the rest is the same in both. */
type Seen = Pick<UiContext, 'store' | 'status' | 'actions' | 'history' | 'files' | 'screen'> & { widgets: Pick<WidgetContext, 'boards' | 'weather' | 'energy'>; stop?(): void };

/** Every way to do something, and none of them does. Written out and not copied from the page, so that a new one has to be thought of here. */
const NO_ACTIONS: UiActions = {
  toggle: () => {}, slide: () => {}, press: () => {}, setCapability: () => {}, guard: () => {}, lamps: () => {}, nudge: () => {}, aim: () => {}, openDevice: () => {}, startFlow: async () => false,
};

/** What the page shares, to hear and not to ask anew or to forget. */
const heard = <T>(source: ReadSource<T>, during: During): ReadSource<T> => ({ get: source.get, listen: during(source.listen), refresh: () => {}, clear: () => {} });

/** One's own house, to look at. */
function myHouse(real: UiContext, during: During): Seen {
  const { store, history, files, screen, widgets } = real;
  return {
    store: {
      getDevice: store.getDevice, getDevices: store.getDevices, getSnapshot: store.getSnapshot, getRoute: store.getRoute,
      subscribeDevice: during(store.subscribeDevice), subscribeStructure: during(store.subscribeStructure),
      load: () => {}, apply: () => {}, touch: () => {}, setPlaces: () => {}, control: async () => {},
    },
    // with this every command is refused before anybody looks at what it is
    status: () => ({ route: real.status().route, demo: real.status().demo, canControl: false, canStartFlows: false, canArrange: false }),
    actions: NO_ACTIONS,
    ...(history ? { history: { ...history, ...(history.onBack ? { onBack: during(history.onBack) } : {}) } satisfies HistoryAccess } : {}),
    ...(files ? { files: { find: files.find, version: files.version, source: toRead(files.source, during) } } : {}),
    ...(screen ? { screen } : {}),
    widgets: {
      boards: () => widgets?.boards() ?? [],
      ...(widgets?.weather ? { weather: heard(widgets.weather, during) } : {}),
      ...(widgets?.energy ? { energy: (period) => heard(widgets.energy!(period), during) } : {}),
    },
  };
}

const toRead = (source: FileSource, during: During): FileSource => ({
  ...createNoFiles(), where: source.where, why: source.why, view: source.view, address: source.address, bytes: source.bytes, light: source.light, onChange: during(source.onChange),
});

/** How often what is made up is made up again. */
const READ_EVERY_MS = 10 * 60_000;

/** The example house of the app, which lives in the memory of the page. */
function exampleHouse(language: Language, during: During, goesOn: () => boolean): Seen {
  const mock = createDemoMock('house', language);
  const store: Store = createStore((flush) => queueMicrotask(flush));
  // the house as the mock has it, there at once: connecting to it takes a moment
  store.load(toSnapshot(houseRaw(language)));
  store.apply({ type: 'route', route: 'local' });
  mock.subscribe((event) => { if (goesOn()) store.apply(event); });
  mock.simulate({ setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (handle) => clearInterval(handle as number) });

  const always = {
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (handle: unknown) => clearTimeout(handle as number), now: () => Date.now(),
    visible: () => true, onVisible: () => () => {},
  };
  const weather = createReadSource({ ...always, read: () => mock.readWeather!(), parse: readWeather, everyMs: READ_EVERY_MS });
  const energyOf = (period: EnergyPeriod) => createReadSource({
    ...always, read: () => mock.readEnergy!(period, Intl.DateTimeFormat().resolvedOptions().timeZone), parse: readEnergyReport, everyMs: READ_EVERY_MS, period: energyPeriodClock(period),
  });
  const energy = { day: energyOf('day'), week: energyOf('week'), month: energyOf('month') };
  const t = createTranslate(language);

  function set(deviceId: string, capabilityId: string, value: CapabilityValue): void {
    const device = store.getDevice(deviceId);
    // what lets somebody in is asked first, and here the answer is always no
    if (!goesOn() || !device || isGuarded(device, capabilityId)) return;
    store.control(deviceId, capabilityId, value, () => mock.setCapability(deviceId, capabilityId, value)).catch(() => {});
  }
  return {
    store,
    status: () => ({ route: 'local', demo: true, canControl: true, canStartFlows: true, canArrange: false }),
    actions: { ...NO_ACTIONS, setCapability: set, startFlow: (id, kind) => mock.startFlow({ id, kind }).then(() => true, () => false) },
    history: createHistoryAccess({ client: () => mock, known: () => [], now: () => Date.now() }),
    files: exampleFiles(language),
    widgets: {
      boards: () => [{ id: 'overview', name: t('nav.overview'), icon: 'dashboard' }, { id: ROOMS_ID, name: t('nav.rooms'), icon: 'meeting_room' }],
      weather: heard(weather, during), energy: (period) => heard(energy[period], during),
    },
    stop: () => mock.disconnect(),
  };
}

/** A lake in the evening: large enough for a photo, and nothing to fetch. */
const LAKE = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800"><defs>',
  '<linearGradient id="a" x2="0" y2="1"><stop stop-color="#2b3a67"/><stop offset=".6" stop-color="#e07a5f"/><stop offset="1" stop-color="#f2cc8f"/></linearGradient>',
  '<linearGradient id="b" x2="0" y2="1"><stop stop-color="#c8705c"/><stop offset="1" stop-color="#22304f"/></linearGradient></defs>',
  '<path fill="url(#a)" d="M0 0h1200v500H0z"/><circle cx="970" cy="390" r="64" fill="#fbe8b8"/>',
  '<path fill="#4a4e69" d="M0 500l180-190 150 120 210-230 260 300z"/><path fill="#353a56" d="M560 500l240-160 170 90 230-150v220z"/>',
  '<path fill="url(#b)" d="M0 500h1200v300H0z"/>',
  '<path stroke="#fbe8b8" stroke-width="8" stroke-linecap="round" opacity=".6" d="M890 540h160M920 590h100M940 640h60"/></svg>',
].join('');
const STAR = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M12 2.5l2.9 6.2 6.6.8-4.9 4.6 1.3 6.7L12 17.5l-5.9 3.3 1.3-6.7L2.5 9.5l6.6-.8z"/></svg>';

/**
 * Two pictures of the app itself, one for a photo and one for an icon. Whatever name is asked for is one of them, so that a
 * widget that was tried out with a file of the house has a picture here too.
 */
function exampleFiles(language: Language): FilesContext {
  const files = ([['photo', LAKE, 'voorbeeldfoto', 'example-photo'], ['icon', STAR, 'voorbeeldicoon', 'example-icon']] as const).map(([kind, svg, nl, en], index): FoundFile => {
    const bytes = new TextEncoder().encode(svg);
    return {
      info: { id: String(index + 1).repeat(32), name: language === 'nl' ? nl : en, aliases: [], kind, type: 'image/svg+xml', bytes: bytes.length, small: 0, light: false, added: '2026-01-01T00:00:00Z' },
      address: () => svgAddress(svg), bytes: async () => bytes, light: async () => null,
    };
  });
  const nothing = createNoFiles();
  const by = (id: string): FoundFile | undefined => files.find(({ info }) => info.id === id);
  return {
    find: (_ref, kind) => files.find(({ info }) => info.kind === kind) ?? null,
    source: {
      ...nothing, where: 'browser', why: () => null, view: () => ({ ...nothing.view(), files: files.map(({ info }) => info) }),
      address: (id) => by(id)?.address() ?? null, bytes: async (id) => await by(id)?.bytes() ?? null,
    },
    version: () => 0,
  };
}

/** What a widget keeps in a trial, by the rules of a real store: it begins with nothing and leaves nothing. */
function createProofStore(during: During, goesOn: () => boolean): { store: WidgetStore; empty(): void } {
  const listeners = new Set<(sight: StoreSight, change: StoreChange | null) => void>();
  let doc: StoreDoc = emptyStore();
  const get = (): StoreSight => ({
    stand: goesOn() ? 'ready' : 'gone', where: 'demo', may: goesOn(), bytes: storeBytes(doc), waiting: 0, disk: false, readAt: Date.now(), ahead: 0,
    entries: new Map(Object.entries(doc.entries).map(([key, entry]): [string, ShownEntry] => [key, { ...entry, own: true, waiting: false }])),
  });
  return {
    store: {
      id: PROOF_STORE, get,
      async change(ops) {
        if (!goesOn()) return ops.map(() => 'gone');
        const { doc: after, results } = applyStoreOps(doc, ops, { now: Date.now() });
        doc = after;
        const keys = ops.flatMap((op, index) => (results[index] === 'ok' ? ['set' in op ? op.set : op.remove] : []));
        if (keys.length > 0) for (const listener of [...listeners]) listener(get(), { keys, by: 'here' });
        // the memory of the page has no disk that can be full
        return results.map((result) => (result === 'disk' ? 'full' : result));
      },
      revive: async () => 'gone',
      listen: during((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }),
      look: () => () => {},
    },
    empty: () => { doc = emptyStore(); },
  };
}

/**
 * Everything a tile with a widget needs, for a widget that is tried out. What the widget asks and what came of it is told by
 * its host, so here nothing of that is said once more. Another house or another widget is another trial.
 */
export function createProofContext({ house, from, real, page, widget, language }: ProofAsk): Proof {
  let over = false;
  const goesOn = (): boolean => !over;
  const ends = new Set<() => void>();
  const during: During = (listen) => (...args) => {
    if (over) return () => {};
    const stop = listen(...args);
    const end = (): void => { if (ends.delete(end)) stop(); };
    ends.add(end);
    return end;
  };
  const { widgets, stop: leave, ...seen } = house === 'mine' && from === 'house' ? myHouse(real, during) : exampleHouse(language, during, goesOn);
  const { store, empty } = createProofStore(during, goesOn);
  // one object for the whole trial: a tile begins again when it gets another
  const stores: StoreClient = {
    open: () => store, infos: { get: () => [], refresh: () => {}, listen: () => () => {} }, manage: async () => 'refused', offered: () => 'yes', forget: async () => {}, stop: () => {},
  };
  return {
    ctx: {
      ...seen, t: createTranslate(language), busy: () => null,
      widgets: {
        ...widgets, own: () => [widget], ownLatest: () => 2, openBoard: () => {}, ask: async () => false,
        safe: () => page.safe?.() ?? false,
        held: () => from === 'other' && (page.held?.() ?? false),
        resting: () => page.resting?.() ?? false,
        onResting: during((listener) => page.onResting?.(listener) ?? (() => {})),
        used: () => page.used?.(),
        ...(permissionsOf(widget).has('storage') ? { stores } : {}),
      },
    },
    store,
    stop() {
      if (over) return;
      over = true;
      for (const end of [...ends]) end();
      leave?.();
      empty();
    },
  };
}

// ----- the tile that a widget draws -----

/** The tile on which a widget is tried out that draws such tiles; one that starts a flow has no device. */
export interface ProofTile { spec: DeviceTileSpec | FlowTileSpec; device?: Device }

/** A tile of a kind in the example house, or the first of the own house that can be reached; null when that has none. */
export function proofTile(kind: TemplateKind, house: ProofHouse, mine: Pick<HomeySnapshot, 'devices' | 'flows'>, t: Translate): ProofTile | null {
  if (house === 'example') {
    const { spec, ...of } = sampleFor(kind, t);
    return 'device' in of ? { spec, device: of.device } : { spec };
  }
  if (kind === 'flow') {
    const flow = best([...mine.flows].sort(byName), ({ off }) => off !== true)[0];
    return flow ? { spec: { kind, id: `flow:${flow.id}`, flowId: flow.id, flowKind: flow.kind, size: 'single' } } : null;
  }
  const all = Object.values(mine.devices).sort(byName).flatMap((device) =>
    tilesFor(device).flatMap((spec): ProofTile[] => (spec.kind === kind && isDeviceTile(spec) && mayBeFree(spec, device) ? [{ spec, device }] : [])));
  return best(all, ({ device }) => isAvailable(device!))[0] ?? null;
}

const SMOKE = 'alarm_smoke';
/** The same tile with an alarm on it, as the dashboard draws that; null where it shows none on such a tile. */
export function alarmOn({ spec, device }: ProofTile, t: Translate): ProofTile | null {
  if (!device || spec.kind === 'flow') return null;
  const alarm = toDevice({ id: device.id, name: '', class: 'sensor', capabilities: [SMOKE], capabilitiesObj: { [SMOKE]: { id: SMOKE, title: t('real.smoke'), type: 'boolean', getable: true, setable: false, value: true } } }).capabilities[SMOKE]!;
  const smokes: Device = { ...device, capabilities: { ...device.capabilities, [SMOKE]: alarm }, capabilityOrder: [...device.capabilityOrder.filter((id) => id !== SMOKE), SMOKE] };
  const all: { spec: DeviceTileSpec; device: Device }[] = [{ spec, device: smokes }, ...(spec.kind === 'generic' ? [{ spec: { ...spec, capabilityId: SMOKE }, device: smokes }] : [])];
  return all.find((one) => tileView(one.spec, one.device, t).state === 'danger') ?? null;
}

/** One place, for one frame: it begins as soon as it is in view, and once it failed it does not begin again. */
function onePlace(): FramePool {
  let failed = false;
  return {
    join: (_id, { start }) => {
      let begun = false;
      return {
        seen(visible) {
          if (!visible || begun || failed) return;
          begun = true;
          start();
        },
        ready: () => {}, failed: () => { failed = true; }, drop: () => {},
      };
    },
    busy: () => {}, rest: () => {}, ordinary: () => () => {}, off: () => failed, again: () => { failed = false; }, end: () => {},
  };
}

/** What such a tile is given: `spec` is the tile as large as it is asked for, with nothing on it that somebody chose for it. */
export interface TileStage {
  spec(size: { cols: TileCols; rows: TileRows }, tile: ProofTile): DeviceTileSpec | FlowTileSpec;
  /** `fixed`: the device as it is given, and not as it is in the house by now. */
  ctx(of: UiContext, tile: ProofTile, trial: OwnTrial, fixed: boolean): UiContext;
}

/** A real tile of the house of a trial that the widget draws. Whatever is done with it, nothing comes of that; it goes on with one frame. */
export function createTileStage(widget: WidgetFile, id: string, held: () => boolean): TileStage {
  const pool = onePlace();
  return {
    spec({ cols, rows }, { spec }) {
      const { tap: _tap, hold: _hold, double: _double, show: _show, screens: _screens, limits: _limits, photo: _photo, phoneSize: _phone, template: _template, ...own } = spec as DeviceTileSpec;
      const size = cols > 1 && spec.kind !== 'flow' ? 'wide' : 'single';
      return { ...own, id, size, cols, rows, template: { use: `${WIDGET_USE}${widget.id}` } } as DeviceTileSpec;
    },
    ctx(of, { device }, trial, fixed) {
      const { store } = of;
      const stands = (one: string): Device | undefined => (device?.id === one && (fixed || !store.getDevice(one)) ? device : undefined);
      return {
        ...of, actions: NO_ACTIONS, busy: () => null,
        store: {
          ...store, load: () => {}, apply: () => {}, touch: () => {}, control: async () => {},
          getDevice: (one) => stands(one) ?? store.getDevice(one),
        },
        widgets: { ...of.widgets!, pool, trial, facesHeld: held },
      };
    },
  };
}
