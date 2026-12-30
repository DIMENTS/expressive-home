import { isGuarded } from '../controls/danger';
import { sectionFor } from '../dashboard/classify';
import type { WidgetTileSpec } from '../dashboard/types';
import { assetName } from '../files/resolve';
import type { HistoryRef, HistorySeries } from '../homey/client';
import type { CapabilityValue, Device, HomeySnapshot } from '../homey/types';
import { zonesInOrder } from '../rooms/zones';
import { DOOR_LIMITS } from '../sync/protocol';
import { sameInsets, type WidgetInsets } from '../ui/model/full-view';
import { CHART_PERIODS, type ChartPeriod } from './chart';
import { chosenOf, type Chosen } from './chosen';
import { ENERGY_PERIODS, type EnergyPeriod, type EnergyReport } from './energy';
import { createHostStore, isStoreCall, type StoreCall } from './host-store';
import type { ReadSource } from './live-reads';
import { permissionsOf, type WidgetPermission } from './permissions';
import { isPicked, pickedWord } from './picked';
import { STORE_ID, type WidgetStore } from './stores';
import type { TileNews } from './tile-news';
import type { Weather } from './weather';
import { WIDGET_KINDS, widgetText, type WidgetFile, type WidgetFile2, type WidgetFileKind, type WidgetSettingFile } from './widget-file';
import type { FrameFault } from './workbench/problems';
import type { PointedPiece } from './workbench/where';

/** The limits the dashboard holds a widget to. */
export const HOST_LIMITS = {
  /** A widget that is not ready this long after it got everything is stopped. */
  readyMs: 10_000,
  /** How often the dashboard asks for a sign of life, and how long a widget may be silent. */
  pingMs: 5_000,
  silentMs: 10_000,
  /** Commands in a window of time. */
  commands: 20,
  commandWindowMs: 10_000,
  /** At most one question of danger per widget in this time. */
  questionMs: 30_000,
  messagesPerSecond: 200,
  /** Questions for history in a window of time, and for files: each of them can be a lot to read or to pass on. */
  history: 10,
  historyWindowMs: 60_000,
  files: 24,
  filesWindowMs: 60_000,
  /** The largest file a widget gets away from home: as much as any answer to one there. */
  fileAway: DOOR_LIMITS.widgetAnswer,
  /** Changes of what the widget keeps: in a minute, and shortly after each other; several in one request are one. */
  storeWrites: { perMinute: 60, together: 20 },
  /** How long a question waits for what the widget keeps to be read: well before it has to be ready. */
  storeReadMs: 4_000,
  /** How often a widget is told what changed; what comes in between is told together. */
  newsPerSecond: 4,
  /** That somebody uses a widget counts once in this time: its frame says it less often, but a frame is not to be believed. */
  inputMs: 1_000,
  /** The frame gets the focus, and the page hears of a touch in it, only a moment after the widget said so: it is looked at once more then. */
  focusMs: 1_000,
  /** In a trial: how many errors are told, each once, and how many lines of the log are kept. */
  faults: 50,
  logLines: 200,
} as const;

/** The longest each may be of what a frame says in a trial. The selector of a rule goes along whole or not at all: a part of one is found nowhere. */
const LETTERS = { message: 300, name: 100, rule: 200, asked: 60 } as const;
/** How much there may be of it: the most names of an element, elements around it, rules for it, and how deep it can stand. */
const MOST = { classes: 3, parents: 2, rules: 20, deep: 200 } as const;

/** `stuck` is a widget that was silent for too long, `left` one that sent its frame to another page. */
export type HostState = 'loading' | 'ready' | 'stuck' | 'left';
/** What came of something a widget wanted done. */
export type CallAnswer = 'done' | 'declined' | 'refused' | 'not-allowed';
/** Why a widget does not get what it asked for. */
export type NoReason = 'not-allowed' | 'none' | 'unavailable' | 'too-often' | 'too-big' | 'bad' | 'conflict' | 'full' | 'gone';
/** What a widget gets back when it asks for something to read; never an error that is thrown. */
export type Reply<T> = { ok: true; value: T } | { ok: false; reason: NoReason };

/** How large a widget is on its dashboard: in columns and rows, and its frame in pixels. */
export interface WidgetPlace { cols: number; rows: number; panel: boolean; full: boolean; width: number; height: number }

/** What there is to read around a widget. Nothing here looks at what the widget may have: the host does, for every question. */
export interface WidgetHouse {
  snapshot(): Pick<HomeySnapshot, 'devices' | 'zones'> | null;
  history(ref: HistoryRef, period: ChartPeriod): Promise<Reply<{ unit: string | null } & Pick<HistorySeries, 'start' | 'end' | 'step' | 'points'>>>;
  weather?: ReadSource<Weather>;
  energy?(period: EnergyPeriod): ReadSource<EnergyReport>;
  openBoard(id: string): void;
  /** The file of this name, when it is of this kind. */
  asset(name: string, kind: WidgetFileKind): Promise<Reply<{ bytes: ArrayBuffer; type: string; kind: WidgetFileKind }>>;
}

/** What is asked of the frame of a trial: the piece on a place, in pixels of the frame, the next or the one before, or no more. */
export type PointAsk = { x: number; y: number } | { move: 'next' | 'previous' } | { off: true };
/** What a widget that is tried out did. `answer`: what came of what it asked, in one word; `points`: how many it got of a history. */
export type ProofLine =
  | { kind: 'ready'; at: number; ms: number }
  | { kind: 'call'; at: number; method: string; what: string; answer: string; points?: number }
  | { kind: 'store'; at: number; bytes: number; keys: number }
  /** Of one that draws a tile: whether anybody sees that now. */
  | { kind: 'seen'; at: number; seen: boolean };
/** Who hears what a widget does while it is tried out where it is made. */
export interface ProofEars {
  fault(fault: FrameFault): void;
  /** What stands on the place that was asked for; null: nothing. */
  pointed(piece: PointedPiece | null): void;
  log(line: ProofLine): void;
}
/** The log with one line more; the oldest go when there are too many. */
export const withLine = (log: readonly ProofLine[], line: ProofLine): ProofLine[] => [...log, line].slice(-HOST_LIMITS.logLines);

export interface HostDeps {
  /** A message to the frame. */
  post(message: Record<string, unknown>, transfer?: Transferable[]): void;
  widget: WidgetFile;
  spec: WidgetTileSpec;
  language: string;
  instance: string;
  device(id: string): Device | undefined;
  theme(): { tokens: Record<string, string>; mode: 'light' | 'dark'; density: string };
  /** The letter of the dashboard, as bytes; null when it cannot be read. */
  font?(): Promise<ArrayBuffer | null>;
  canControl(): boolean;
  setCapability(deviceId: string, capabilityId: string, value: CapabilityValue): void;
  guard(deviceId: string, capabilityId: string, value: CapabilityValue): void;
  /** The question of the dashboard for something dangerous; true when it was answered yes. */
  ask(deviceId: string, capabilityId: string, value: CapabilityValue, widgetName: string): Promise<boolean>;
  startFlow(flowId: string): Promise<boolean>;
  openDevice(deviceId: string): void;
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  onState(state: HostState): void;
  onHeight(px: number): void;
  /** Escape in the widget: the focus goes back to the dashboard. */
  onLeave(): void;
  /** The page is hidden or the widget is out of sight: browsers slow its clock down, so silence means nothing. */
  paused(): boolean;
  /** The frame has the focus: only then may it open a window or hand the focus back. Absent: always. */
  focused?(): boolean;
  /**
   * Somebody tapped, dragged or typed just now. The focus stays in the frame after a tap, also when nobody has been there for
   * hours, so only then may it open another dashboard. Absent, or undefined: that cannot be told, and the focus says it all.
   */
  busy?(): boolean | undefined;
  /** Somebody used the widget: touched it, or pressed a key in it. The page around it sees nothing of that. */
  onInput?(): void;
  /** Absent: there is nothing to read. */
  house?: WidgetHouse;
  /** What the widget keeps, when its settings say where; the host looks at whether it may, and whether it is that one. */
  store?: WidgetStore;
  place?(): WidgetPlace;
  /** The room it has to leave for what the dashboard draws over it; null, or absent, for a usual tile. */
  insets?(): WidgetInsets | null;
  /** Whether anybody can see the widget now. */
  visible?(): boolean;
  /**
   * The widget draws a tile of the dashboard: what it hears of that tile, and nothing else. Null: nothing now, as during an
   * alarm, and then it hears only that nobody sees it. Such a widget has no devices, may do nothing, and has no say in its size.
   */
  tile?(): TileNews | null;
  /** Done when the frame has its page: the code of the widget waits for it, so that a page after this one is the widget's doing. */
  framed?(): Promise<void>;
  /** The widget is tried out: its frame says more, and somebody hears it. */
  proof?: ProofEars;
}

/** The devices and flows a placed widget may use: those its settings chose. */
export function chosenIds(widget: WidgetFile, spec: WidgetTileSpec): { devices: string[]; flows: string[] } {
  const of = (type: 'device' | 'flow'): string[] => [...new Set(widget.settings.filter((setting) => setting.type === type)
    .map((setting) => spec.settings[setting.id]).filter((id): id is string => typeof id === 'string' && id !== ''))];
  return { devices: of('device'), flows: of('flow') };
}

/** A device as a widget sees it: plain data, nothing of the hub's own; in which room it is only for one that knows the rooms. */
export function deviceForWidget(device: Device, zones = false): Record<string, unknown> {
  return {
    id: device.id, name: device.name, class: device.deviceClass, available: device.available, ...(zones ? { zoneId: device.zoneId } : {}),
    capabilities: Object.fromEntries(device.capabilityOrder.flatMap((id) => {
      const cap = device.capabilities[id];
      return cap ? [[id, { id, title: cap.title, type: cap.type, value: cap.value, units: cap.units, min: cap.min, max: cap.max, step: cap.step, decimals: cap.decimals, setable: cap.setable, getable: cap.getable }]] : [];
    })),
  };
}

const VALUE_TYPES: Record<string, string> = { boolean: 'boolean', number: 'number', string: 'string', enum: 'string' };

/** The example house has words for the ids of its rooms, and somebody can have typed one; the id a hub gives a room is never a word. */
const WORD = /^[a-z]+$/;

/** What a widget that draws a tile has no say in: nobody can touch it, and the dashboard sizes the tile. */
const NOT_OF_A_TILE: readonly string[] = ['height', 'input', 'leave', 'want'];
/** The questions that are answered with something to read. */
const READS: readonly string[] = ['zones', 'history', 'weather', 'energy', 'asset'];

const no = (reason: NoReason): { ok: false; reason: NoReason } => ({ ok: false, reason });
const isPeriod = <T extends string>(periods: readonly T[], value: unknown): value is T => (periods as readonly unknown[]).includes(value);

type Zones = Readonly<Record<string, unknown>>;
/** The room that was chosen by itself or with those inside it; null for what is none of this house. */
const roomOf = (value: unknown, zones: Zones): string | null => {
  const id = typeof value === 'string' ? value.replace(/\/\*$/, '') : '';
  return Object.hasOwn(zones, id) ? id : null;
};

/**
 * Whether what is kept with a tile was chosen for a widget of version 2: a file, a room or what keeps its things. One of
 * version 1 that took its place sees none of it. What somebody filled in for its own settings it does, whatever that looks
 * like; only the id of a room of this house is nothing that anybody types.
 */
function onlyVersion2(widget: WidgetFile, id: string, value: unknown, zones: Zones): boolean {
  if (typeof value !== 'string') return false;
  const own = widget.settings.some((setting) => setting.id === id);
  return isPicked(value) || (id === 'store' && STORE_ID.test(value)) || (!own && assetName(value) !== null) || (roomOf(value, zones) !== null && !WORD.test(value));
}

/**
 * What the settings of a widget of version 2 are: only those its file names, each by its kind. A widget never sees the name of
 * a file or of what keeps its things, only whether there is one, and which room was chosen only when it knows the rooms. An
 * update can make another kind of a setting, so what was kept for it before is looked at as well.
 */
function settingsFor(widget: WidgetFile2, spec: WidgetTileSpec, chosen: Chosen, zones: Zones): Record<string, unknown> {
  const plain = (value: unknown, typed = false): value is string =>
    typeof value === 'string' && !isPicked(value) && assetName(value) === null && !STORE_ID.test(value) && (roomOf(value, zones) === null || (typed && WORD.test(value)));
  const shown = (setting: WidgetSettingFile): unknown => {
    const { id, type } = setting;
    const value = Object.hasOwn(spec.settings, id) ? spec.settings[id] : undefined;
    switch (type) {
      case 'device': return chosen.groups[id]?.[0] ?? null;
      case 'devices': return chosen.groups[id] ?? [];
      case 'zone': return widget.permissions.includes('zones') ? roomOf(value, zones) : roomOf(value, zones) !== null;
      case 'class': return WIDGET_KINDS.find((kind) => pickedWord('class', value)?.replace(/@here$/, '') === kind && (setting.kind ?? kind) === kind) ?? null;
      case 'asset': return Object.hasOwn(chosen.assets, id);
      case 'store': return chosen.store !== null;
      case 'flow': return plain(value) && chosen.flows.includes(value) ? value : null;
      case 'board': {
        const board = pickedWord('board', value);
        return plain(board) && chosen.boards.includes(board) ? board : null;
      }
      case 'capability': return plain(value) ? value : null;
      case 'number': return typeof value === 'number' ? value : setting.default;
      case 'checkbox': return typeof value === 'boolean' ? value : setting.default;
      case 'dropdown': return setting.values?.some((one) => one.id === value) ? value : setting.default;
      default: return plain(value, true) ? value : setting.default;
    }
  };
  return Object.fromEntries(widget.settings.map((setting) => [setting.id, shown(setting)]).filter(([, value]) => value !== undefined));
}

// ----- what the frame of a trial says: nothing of it is believed, only cut to size -----

type Told = Record<string, unknown>;
const isTold = (value: unknown): value is Told => typeof value === 'object' && value !== null;
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const isCount = (value: unknown, from: number): value is number => Number.isInteger(value) && (value as number) >= from;
const cut = (value: unknown): string => (typeof value === 'string' ? value.slice(0, LETTERS.name) : '');
const namesOf = (value: unknown): string[] => listOf(value).map(cut).filter((name) => name !== '').slice(0, MOST.classes);

/** An error in the widget, with its place in the code of the widget itself; null when it is none. */
function faultOf({ kind, message, line, column, wrap }: Told): FrameFault | null {
  if ((kind !== 'syntax' && kind !== 'run') || typeof message !== 'string') return null;
  const own = isCount(line, 1) ? line - (isCount(wrap, 0) ? wrap : 0) : 0;
  return { kind, message: message.slice(0, LETTERS.message), line: own > 0 ? own : null, column: own > 0 && isCount(column, 1) ? column : null };
}

/** A piece of the widget that was pointed at, within a frame of this size; null when it is none. */
function pieceOf({ tag, id, classes, parents, rect, at, rules }: Told, frame: { width: number; height: number } | undefined): PointedPiece | null {
  const { x, y, width, height } = isTold(rect) ? rect : {};
  if (cut(tag) === '' || ![x, y, width, height].every(Number.isFinite)) return null;
  /** Where it begins and how long it is, as far as that is within the frame. */
  const within = (from: number, length: number, most = Infinity): [number, number] => {
    const [start, end] = [from, from + length].map((value) => Math.max(0, Math.min(value, most))) as [number, number];
    return [start, Math.max(0, end - start)];
  };
  const [left, wide] = within(x as number, width as number, frame?.width);
  const [top, tall] = within(y as number, height as number, frame?.height);
  const places = listOf(at);
  return {
    tag: cut(tag), id: cut(id), classes: namesOf(classes),
    parents: listOf(parents).filter(isTold).map((one) => ({ tag: cut(one['tag']), classes: namesOf(one['classes']) })).filter((one) => one.tag !== '').slice(0, MOST.parents),
    rect: { x: left, y: top, width: wide, height: tall },
    at: places.length <= MOST.deep && places.every((place) => isCount(place, 0)) ? places as number[] : [],
    rules: listOf(rules).filter((rule): rule is string => typeof rule === 'string' && rule !== '' && rule.length <= LETTERS.rule).slice(0, MOST.rules),
  };
}

/** What came of a question, in one word. */
const answerOf = (result: CallAnswer | Reply<unknown>): { answer: string; points?: number } => {
  if (typeof result === 'string') return { answer: result };
  if (!result.ok) return { answer: result.reason };
  const points = isTold(result.value) ? result.value['points'] : undefined;
  return { answer: 'ok', ...(Array.isArray(points) ? { points: points.length } : {}) };
};

/**
 * The dashboard's side of an own widget: it gives the frame what it may have and answers what it asks, holding
 * every permission itself; it watches that the widget stays alive and stops it when it does not.
 */
export function createWidgetHost(deps: HostDeps) {
  const { widget, spec, proof } = deps;
  /** A widget that draws a tile may do nothing, whatever its file says. */
  const draws = deps.tile !== undefined;
  const may: ReadonlySet<WidgetPermission> = draws ? new Set() : permissionsOf(widget);
  /** A widget of version 1 names no permissions: its settings say it all, and what it has is what they name. */
  const first = widget.version === 1;
  const granted = (right: WidgetPermission): boolean => (first && !draws) || may.has(right);
  /** The house that what was chosen was worked out for; a widget of version 1 needs none. */
  let house: ReturnType<WidgetHouse['snapshot']> = null;
  const choose = (): Chosen => {
    if (draws) return { devices: [], groups: {}, found: 0, flows: [], boards: [], assets: {}, store: null };
    house = first ? null : deps.house?.snapshot() ?? null;
    const all = chosenOf(widget, spec, house);
    return first ? { ...all, ...chosenIds(widget, spec) } : all;
  };
  let chosen = choose();
  const name = widgetText(widget.name, deps.language);
  let state: HostState | null = null;
  let loaded = false;
  let lastSign = 0;
  let pings = 0;
  let timer: unknown = null;
  let lastQuestion = -Infinity;
  let second = { at: -Infinity, count: 0 };
  let stopped = false;
  /** Nothing goes to the frame any more, and nothing that comes from it counts. */
  const over = (): boolean => stopped || state === 'stuck' || state === 'left';

  const set = (next: HostState): void => {
    if (state === next) return;
    state = next;
    deps.onState(next);
    if (over()) stop();
  };
  const unschedule = (): void => {
    if (timer !== null) deps.clearTimeout(timer);
    timer = null;
  };
  const stop = (): void => {
    unschedule();
    if (newsTimer !== null) deps.clearTimeout(newsTimer);
    newsTimer = null;
    if (inputTimer !== null) deps.clearTimeout(inputTimer);
    inputTimer = null;
    for (const reading of readings.values()) reading.stop();
    readings.clear();
    kept?.stop();
  };
  /**
   * `slept` is a turn that came long after its time: the page stood still meanwhile (a laptop that slept, a tab the browser
   * froze), and the widget with it, so the silence of before says nothing.
   */
  const schedule = (ms: number, fn: (slept: boolean) => void): void => {
    unschedule();
    const due = deps.now() + ms;
    if (!stopped) timer = deps.setTimeout(() => { if (!stopped) fn(deps.now() - due > HOST_LIMITS.silentMs - HOST_LIMITS.pingMs); }, ms);
  };
  /** Whether there is room for one more: at most so many in a window of time. */
  const atMost = (most: number, windowMs: number): (() => boolean) => {
    let times: number[] = [];
    return () => {
      const now = deps.now();
      times = times.filter((at) => now - at < windowMs);
      if (times.length >= most) return false;
      times.push(now);
      return true;
    };
  };
  /** A command, a flow or a window. */
  const counted = atMost(HOST_LIMITS.commands, HOST_LIMITS.commandWindowMs);
  const historyCounted = atMost(HOST_LIMITS.history, HOST_LIMITS.historyWindowMs);
  const filesCounted = atMost(HOST_LIMITS.files, HOST_LIMITS.filesWindowMs);
  /** So many in the time they may take of a minute: then no minute has more either. */
  const { together, perMinute } = HOST_LIMITS.storeWrites;
  const kept = may.has('storage') && deps.store && deps.store.id === chosen.store
    ? createHostStore(deps.store, {
      counted: atMost(together, (together / perMinute) * 60_000), changed: () => tell(), waitMs: HOST_LIMITS.storeReadMs,
      setTimeout: (fn, ms) => deps.setTimeout(fn, ms), clearTimeout: (handle) => deps.clearTimeout(handle),
    }) : null;
  const focused = (): boolean => deps.focused?.() ?? true;
  /** What the widget's settings are: the defaults of its file, then this tile's own; a device or flow is never a default. */
  const settings = (): Record<string, unknown> => {
    if (widget.version === 2) return settingsFor(widget, spec, chosen, house?.zones ?? {});
    const zones = deps.house?.snapshot()?.zones ?? {};
    return {
      ...Object.fromEntries(widget.settings.filter((s) => s.default !== undefined && !['device', 'flow', 'capability'].includes(s.type)).map((s) => [s.id, s.default])),
      ...Object.fromEntries(Object.entries(spec.settings).filter(([id, value]) => !onlyVersion2(widget, id, value, zones))),
    };
  };

  /** Until ready: a frame that takes too long, also one that never even says hello, is stopped. */
  function awaitReady(): void {
    schedule(HOST_LIMITS.readyMs, (slept) => {
      if (state !== null && state !== 'loading') return;
      if (slept) awaitReady(); else set('stuck');
    });
  }

  /** While ready: a ping now and then; silence for too long while it is in sight stops it. */
  function watch(): void {
    schedule(HOST_LIMITS.pingMs, (slept) => {
      if (state !== 'ready') return;
      if (deps.paused()) { lastSign = deps.now(); watch(); return; }
      if (slept) lastSign = deps.now();
      if (deps.now() - lastSign > HOST_LIMITS.silentMs) { set('stuck'); return; }
      pings += 1;
      deps.post({ type: 'ping', n: pings });
      watch();
    });
  }

  const shown = (device: Device): Record<string, unknown> => deviceForWidget(device, may.has('zones'));
  const devicesOf = (): Record<string, unknown> => Object.fromEntries(chosen.devices.flatMap((id) => {
    const device = deps.device(id);
    return device ? [[id, shown(device)]] : [];
  }));

  /** What the widget was told last; null until it started: what it starts with is as it is then. */
  let told: { devices: Set<string>; groups: string; place: string | undefined; insets: WidgetInsets | null; tile: string; visible: boolean | undefined } | null = null;
  /** The colours of its tile changed while it was to hear nothing of that. */
  let coloursLater = false;
  /** Whether it is to hear nothing of its tile now. */
  const hushed = (): boolean => draws && deps.tile!() === null;
  /** What it hears of its tile, and whether it can be seen: it cannot while the dashboard draws the tile itself. */
  function sight(): { tile: TileNews | null; visible: boolean | undefined } {
    const [tile, visible] = [deps.tile?.() ?? null, deps.visible?.()];
    return { tile, visible: draws && tile === null ? false : visible };
  }
  let insets: WidgetInsets | null = null;
  /** Devices that changed since. */
  const changed = new Map<string, Device>();
  /** Whether a device came since, also one that was only away in between. */
  let came = false;
  /** What the settings chose, for the house as it is now. A device that comes is told anew: it can have left since the news before, as another. */
  const chooseAgain = (): void => {
    const had = new Set(chosen.devices);
    chosen = choose();
    for (const id of chosen.devices) {
      const device = had.has(id) ? undefined : deps.device(id);
      if (!device) continue;
      changed.set(id, device);
      came = true;
    }
  };
  let lastNews = -Infinity;
  let newsTimer: unknown = null;

  /** What the hub is asked every while: the weather, and energy by its period. From the moment the widget asks for it. */
  interface Reading { reply(): Reply<Weather | EnergyReport> | null; waiting: ((reply: Reply<Weather | EnergyReport>) => void)[]; stop(): void }
  type ReadingOf = 'weather' | EnergyPeriod;
  const readings = new Map<ReadingOf, Reading>();
  /** Of what the widget wants to hear each time it is read, and what of it is to be told. */
  const wanted = new Set<'weather' | 'energy'>();
  const fresh = new Set<ReadingOf>();
  const wants = (what: ReadingOf): boolean => wanted.has(what === 'weather' ? what : 'energy');

  /** Of the energy of the house only the devices of this widget are named. */
  const forWidget = (value: Weather | EnergyReport): Weather | EnergyReport =>
    ('slots' in value ? { ...value, devices: value.devices.filter(({ id }) => chosen.devices.includes(id)) } : value);

  function readingOf(what: ReadingOf): Reading | null {
    const known = readings.get(what);
    if (known) return known;
    const source = what === 'weather' ? deps.house?.weather : deps.house?.energy?.(what);
    if (!source || stopped) return null;
    const reading: Reading = {
      reply: () => {
        const { value, at, error } = source.get();
        return value !== null ? { ok: true, value: forWidget(value) } : error !== null ? no('unavailable') : at !== null ? no('none') : null;
      },
      waiting: [], stop: () => {},
    };
    readings.set(what, reading);
    reading.stop = source.listen(() => {
      const reply = reading.reply();
      if (reply === null) return;
      for (const done of reading.waiting.splice(0)) done(reply);
      if (wants(what)) { fresh.add(what); tell(); }
    });
    return reading;
  }

  async function read(what: ReadingOf): Promise<Reply<Weather | EnergyReport>> {
    const reading = readingOf(what);
    if (!reading) return no('unavailable');
    return reading.reply() ?? new Promise((done) => { reading.waiting.push(done); });
  }

  /** The widget wants to hear it each time: of energy today, and every other period it asked for. */
  function want(what: unknown): void {
    if (what === 'store') kept?.want();
    if ((what !== 'weather' && what !== 'energy') || !may.has(what) || wanted.has(what)) return;
    readingOf(what === 'weather' ? what : 'day');
    wanted.add(what);
    for (const one of readings.keys()) if (wants(one)) fresh.add(one);
    tell();
  }

  /**
   * The devices that changed, came or went since the widget was told last, or null when none did. Which devices belong to
   * which setting goes along only when that changed, or when a device came.
   */
  function devicesNews(known: NonNullable<typeof told>): Record<string, unknown> | null {
    const now = chosen.devices.flatMap((id) => (known.devices.has(id) && !changed.has(id) ? [] : changed.get(id) ?? deps.device(id) ?? []));
    const gone = [...known.devices].filter((id) => !chosen.devices.includes(id));
    const groups = JSON.stringify(chosen.groups);
    const other = groups !== known.groups;
    const again = other || came || now.some(({ id }) => !known.devices.has(id));
    changed.clear();
    came = false;
    if (now.length === 0 && gone.length === 0 && !other) return null;
    for (const { id } of now) known.devices.add(id);
    for (const id of gone) known.devices.delete(id);
    known.groups = groups;
    return { changed: now.map(shown), gone, ...(again ? { groups: chosen.groups } : {}) };
  }

  /** What changed for the widget since it was told last, or null when that is nothing. */
  function news(): Record<string, unknown> | null {
    if (told === null) return null;
    const out: Record<string, unknown> = {};
    // a widget of version 1 hears of each device by itself, and only of those it started with
    const devices = first ? null : devicesNews(told);
    if (devices) out['devices'] = devices;
    const [place, { tile, visible }] = [deps.place?.(), sight()];
    // while nobody sees it there is no use in telling it
    if (tile !== null && visible !== false && JSON.stringify(tile) !== told.tile) { out['tile'] = tile; told.tile = JSON.stringify(tile); }
    if (JSON.stringify(place) !== told.place) { out['place'] = place; told.place = JSON.stringify(place); }
    if (!sameInsets(insets, told.insets)) { out['insets'] = insets; told.insets = insets; }
    if (visible !== told.visible) {
      out['visible'] = visible;
      told.visible = visible;
      if (draws) proof?.log({ kind: 'seen', at: deps.now(), seen: visible !== false });
    }
    for (const what of fresh) {
      const reply = readings.get(what)?.reply();
      if (!reply) continue;
      if (what === 'weather') out['weather'] = reply;
      else out['energy'] = { ...(out['energy'] as object | undefined), [what]: reply };
    }
    fresh.clear();
    const store = kept?.news() ?? [];
    if (store.length > 0) out['store'] = store;
    return Object.keys(out).length > 0 ? out : null;
  }

  /** Tells the widget what changed: at once, or together with what comes until its turn. */
  function tell(): void {
    if (told === null || newsTimer !== null || over()) return;
    const between = 1000 / HOST_LIMITS.newsPerSecond;
    // never longer than one turn, also when the clock was set back
    const wait = Math.min(between, lastNews + between - deps.now());
    if (wait > 0) {
      newsTimer = deps.setTimeout(() => { newsTimer = null; send(); }, wait);
    } else send();
  }
  function send(): void {
    if (coloursLater && !hushed()) tellTheme();
    const message = news();
    if (message === null) return;
    lastNews = deps.now();
    deps.post({ type: 'news', ...message });
  }

  function tellTheme(): void {
    coloursLater = hushed();
    if (!coloursLater) deps.post({ type: 'theme', theme: deps.theme() });
  }

  async function load(): Promise<void> {
    if (loaded) return;
    loaded = true;
    set('loading');
    const font = deps.font ? await deps.font().catch(() => null) : null;
    if (deps.framed) await deps.framed();
    if (over()) return;
    const devices = devicesOf();
    // one of version 1 keeps whatever stands there, also what one of version 2 left: only what is a device goes along
    const groups = first ? Object.fromEntries(Object.entries(chosen.groups).map(([id, ids]) => [id, ids.filter((one) => Object.hasOwn(devices, one))])) : chosen.groups;
    const [place, { tile, visible }] = [deps.place?.(), sight()];
    coloursLater = hushed();
    if (deps.insets) insets = deps.insets();
    const known = deps.insets ? insets : null;
    deps.post({
      type: 'load', widget: { html: widget.html, css: widget.css, js: widget.js, texts: widget.texts }, settings: settings(),
      instance: deps.instance, language: deps.language, devices, groups, theme: coloursLater ? { ...deps.theme(), tokens: {} } : deps.theme(), ...(font ? { font } : {}),
      ...(place ? { place } : {}), ...(known ? { insets: known } : {}), ...(visible === undefined ? {} : { visible }),
      ...(tile ? { tile } : {}),
      ...(proof ? { proof: true } : {}),
    });
    loadedAt = deps.now();
    changed.clear();
    came = false;
    told = { devices: new Set(Object.keys(devices)), groups: JSON.stringify(chosen.groups), place: JSON.stringify(place), insets: known, tile: tile ? JSON.stringify(tile) : '', visible };
    tell();
    awaitReady();
  }

  let lastInput = -Infinity;
  let inputTimer: unknown = null;
  /**
   * Somebody used it: only true while the frame has the focus, or when the browser says that somebody was busy just now, as
   * after a drag, which gives it no focus. Both can come just after the touch that says so.
   */
  function used(again = true): void {
    if (inputTimer !== null) deps.clearTimeout(inputTimer);
    inputTimer = null;
    if (!focused() && deps.busy?.() !== true) {
      if (again) inputTimer = deps.setTimeout(() => { if (!over()) used(false); }, HOST_LIMITS.focusMs);
      return;
    }
    const now = deps.now();
    // a clock that was set back says nothing of how long ago it was
    if (now >= lastInput && now - lastInput < HOST_LIMITS.inputMs) return;
    lastInput = now;
    deps.onInput?.();
  }

  async function control(deviceId: unknown, capabilityId: unknown, value: unknown): Promise<CallAnswer> {
    if (typeof deviceId !== 'string' || typeof capabilityId !== 'string' || !chosen.devices.includes(deviceId) || !deps.canControl()) return 'refused';
    const device = deps.device(deviceId);
    const cap = device && Object.hasOwn(device.capabilities, capabilityId) ? device.capabilities[capabilityId] : undefined;
    if (!device || !cap?.setable || typeof value !== VALUE_TYPES[cap.type]) return 'refused';
    if (!counted()) return 'refused';
    const now = deps.now();
    const next = value as CapabilityValue;
    if (!isGuarded(device, capabilityId)) {
      deps.setCapability(deviceId, capabilityId, next);
      return 'done';
    }
    // what lets somebody in is always asked in the dashboard, and not again and again
    if (now - lastQuestion < HOST_LIMITS.questionMs) return 'refused';
    lastQuestion = now;
    if (!(await deps.ask(deviceId, capabilityId, next, name))) return 'declined';
    deps.guard(deviceId, capabilityId, next);
    return 'done';
  }

  /** The rooms of the house in its order, or one of them. */
  function zones(args: unknown[]): Reply<unknown> {
    if (!house) return no('unavailable');
    const all = zonesInOrder(house.zones, deps.language).map(({ id, name: zone, parentId, icon }) => ({ id, name: zone, parentId, icon: icon ?? null }));
    if (args.length === 0) return { ok: true, value: all };
    if (typeof args[0] !== 'string') return no('bad');
    const one = all.find(({ id }) => id === args[0]);
    return one ? { ok: true, value: one } : no('none');
  }

  async function history([deviceId, capabilityId, period]: unknown[]): Promise<Reply<unknown>> {
    const mine = (): boolean => typeof deviceId === 'string' && chosen.devices.includes(deviceId);
    if (!mine()) return no('not-allowed');
    if (!isPeriod(CHART_PERIODS, period)) return no('bad');
    if (typeof capabilityId !== 'string' || !Object.hasOwn(deps.device(deviceId as string)?.capabilities ?? {}, capabilityId)) return no('none');
    if (!deps.house) return no('unavailable');
    if (!historyCounted()) return no('too-often');
    const reply = await deps.house.history({ deviceId: deviceId as string, capabilityId }, period).catch(() => no('unavailable'));
    // it can have left the room while its history was read
    return mine() ? reply : no('not-allowed');
  }

  /** The file a setting holds; the widget names the setting, never the file. */
  async function asset(id: unknown): Promise<Reply<unknown>> {
    const setting = widget.settings.find((one) => one.id === id && one.type === 'asset');
    if (!setting) return no('not-allowed');
    if (!Object.hasOwn(chosen.assets, setting.id)) return no('none');
    if (!deps.house) return no('unavailable');
    if (!filesCounted()) return no('too-often');
    const kind = setting.file ?? 'image';
    const reply = await deps.house.asset(chosen.assets[setting.id]!, kind).catch(() => no('unavailable'));
    return reply.ok && reply.value.kind !== kind ? no('none') : reply;
  }

  async function keeps(method: StoreCall, args: unknown[]): Promise<Reply<unknown>> {
    if (!may.has('storage')) return no('not-allowed');
    return kept ? kept.call(method, args) : no(chosen.store === null ? 'none' : 'unavailable');
  }
  const look = (): void => { if (!over()) kept?.look(deps.visible?.() ?? true); };

  async function call(method: unknown, args: unknown[]): Promise<CallAnswer | Reply<unknown>> {
    if (isStoreCall(method)) return keeps(method, args);
    if (draws && typeof method === 'string' && !READS.includes(method)) return 'not-allowed';
    switch (method) {
      case 'setCapabilityValue': return granted('control') ? control(args[0], args[1], args[2]) : 'not-allowed';
      case 'startFlow': {
        if (!granted('flows')) return 'not-allowed';
        if (typeof args[0] !== 'string' || !chosen.flows.includes(args[0]) || !counted()) return 'refused';
        return (await deps.startFlow(args[0])) ? 'done' : 'refused';
      }
      case 'openDevice':
        if (!granted('devices')) return 'not-allowed';
        if (typeof args[0] !== 'string' || !chosen.devices.includes(args[0]) || !focused() || !counted()) return 'refused';
        deps.openDevice(args[0]);
        return 'done';
      case 'openBoard':
        if (!may.has('boards')) return 'not-allowed';
        if (typeof args[0] !== 'string' || !chosen.boards.includes(args[0]) || !deps.house || !focused() || !(deps.busy?.() ?? true) || !counted()) return 'refused';
        deps.house.openBoard(args[0]);
        return 'done';
      case 'zones': return may.has('zones') ? zones(args) : no('not-allowed');
      case 'history': return may.has('history') ? history(args) : no('not-allowed');
      case 'weather': return may.has('weather') ? read('weather') : no('not-allowed');
      case 'energy': return !may.has('energy') ? no('not-allowed') : isPeriod(ENERGY_PERIODS, args[0]) ? read(args[0]) : no('bad');
      case 'asset': return may.has('assets') ? asset(args[0]) : no('not-allowed');
      default: return 'refused';
    }
  }

  // ----- a trial: what it does is told to who tries it out -----

  /** When it got everything; null before that. */
  let loadedAt: number | null = null;
  let pointing = false;
  const faults = new Set<string>();

  /** What is in a question, in short, with the name of a device instead of its id. */
  const inShort = (args: unknown[]): string => args.map((arg) => {
    if (typeof arg === 'string') return deps.device(arg)?.name ?? arg;
    try { return JSON.stringify(arg) ?? '–'; } catch { return String(arg); }
  }).join(', ').slice(0, LETTERS.asked);

  function keptNow(): { bytes: number; keys: number } | null {
    if (!proof || !kept || !deps.store) return null;
    const { bytes, entries } = deps.store.get();
    return { bytes, keys: entries.size };
  }
  /** How much the widget kept when that was told last. */
  let keptThen = keptNow();

  function logCall(method: unknown, args: unknown[], result: CallAnswer | Reply<unknown>): void {
    if (!proof) return;
    const at = deps.now();
    proof.log({ kind: 'call', at, method: typeof method === 'string' ? method.slice(0, LETTERS.asked) : '', what: inShort(args), ...answerOf(result) });
    if (!isStoreCall(method) || method === 'store.get' || method === 'store.keys' || typeof result === 'string') return;
    const now = keptNow();
    // a "no" can be about a part of what was written: the rest of it is kept
    if (!now || (!result.ok && now.bytes === keptThen?.bytes && now.keys === keptThen.keys)) return;
    keptThen = now;
    proof.log({ kind: 'store', at, ...now });
  }

  /** An error in a part that runs again and again is told once. */
  function heardFault(message: Told): void {
    const fault = faultOf(message);
    const known = JSON.stringify(fault);
    if (!fault || faults.has(known) || faults.size >= HOST_LIMITS.faults) return;
    faults.add(known);
    proof?.fault(fault);
  }

  function heardPiece(message: Told): void {
    if (!pointing) return;
    const piece = pieceOf(message, deps.place?.());
    if (piece || !Object.hasOwn(message, 'tag')) proof?.pointed(piece);
  }

  awaitReady();
  look();

  return {
    /** A message of the frame; anything that is not one is ignored. */
    receive(raw: unknown): void {
      if (over() || typeof raw !== 'object' || raw === null) return;
      const message = raw as Record<string, unknown>;
      if (message['eh'] !== 'widget' || typeof message['type'] !== 'string') return;
      const now = deps.now();
      second = now - second.at >= 1000 ? { at: now, count: 1 } : { ...second, count: second.count + 1 };
      if (second.count > HOST_LIMITS.messagesPerSecond) { set('stuck'); return; }
      lastSign = now;
      if (draws && NOT_OF_A_TILE.includes(message['type'])) return;
      switch (message['type']) {
        case 'hello': void load(); break;
        case 'ready':
          if (state === 'loading' || state === null) {
            set('ready');
            watch();
            proof?.log({ kind: 'ready', at: now, ms: now - (loadedAt ?? now) });
          }
          break;
        case 'height': if (typeof message['px'] === 'number' && Number.isFinite(message['px'])) deps.onHeight(message['px']); break;
        case 'input': used(); break;
        case 'leave': if (focused()) deps.onLeave(); break;
        case 'call': {
          const id = message['id'];
          if (typeof id !== 'number') break;
          const args = listOf(message['args']);
          void call(message['method'], args).then((result) => {
            if (over()) return;
            deps.post({ type: 'answer', id, result });
            logCall(message['method'], args, result);
          });
          break;
        }
        case 'want': want(message['what']); break;
        case 'fault': if (proof) heardFault(message); break;
        case 'pointed': heardPiece(message); break;
        default: break;
      }
    },
    /** A chosen device changed. */
    device(device: Device): void {
      if (over() || !chosen.devices.includes(device.id)) return;
      if (first) { deps.post({ type: 'device', device: shown(device) }); return; }
      const was = house?.devices[device.id];
      // one that moved, or is of another kind now, may no longer be the widget's: that is known before anything of it is told
      if (was?.zoneId !== device.zoneId || sectionFor(was) !== sectionFor(device)) chooseAgain();
      changed.set(device.id, device);
      tell();
    },
    /** Devices came, went or moved, or the rooms are others: what the settings chose is worked out again. */
    structure(): void {
      if (first) return;
      chooseAgain();
      tell();
    },
    /** The widget has another size. */
    place: tell,
    /** What it hears of the tile it draws may be another, or there is nothing to hear now. */
    tile: tell,
    /** The room it has to leave is another; null: it is a usual tile now. */
    insets(next: WidgetInsets | null): void {
      if (sameInsets(next, insets)) return;
      insets = next;
      tell();
    },
    /** In a trial: which piece stands somewhere. What it is comes back to who tries it out; after `off` nothing does. */
    point(ask: PointAsk): void {
      if (!proof || loadedAt === null || over()) return;
      pointing = !('off' in ask);
      deps.post({ type: 'point', ...ask });
    },
    /** The widget can be seen again, or no longer. */
    visible(): void { look(); tell(); },
    theme(): void {
      if (!over()) tellTheme();
    },
    /** What the widget may use now; of version 2 it changes with the house. */
    get chosen(): Chosen { return chosen; },
    /** The frame has another page than the one the dashboard gave it: whoever made that may get nothing, so the widget is stopped for good. */
    left(): void { if (!over()) set('left'); },
    stop(): void { stopped = true; stop(); },
    state: (): HostState | null => state,
  };
}

export type WidgetHost = ReturnType<typeof createWidgetHost>;
