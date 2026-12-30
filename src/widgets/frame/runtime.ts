// The program inside the sandboxed frame of an own widget. It is the only script of widget-frame.html and is
// allowed there by its hash, so it imports nothing: the build puts this file's code into the page as it is.
// Nothing here is trusted by the dashboard: it shares its world with the widget, and every check is the dashboard's.

/** A message of the dashboard to the frame. */
interface Incoming { eh?: unknown; type?: unknown; [key: string]: unknown }

type Listener = (value: unknown) => void;
type Fields = Record<string, unknown>;
const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** The size of a widget that was told none. */
const NO_PLACE = { cols: 1, rows: 1, panel: false, full: false, width: 0, height: 0 };
/** The dashboard is told that somebody uses the widget once in this time at the most, and as often that a touch is over. */
const INPUT_MS = 5_000;

/** What the code of a widget is called where the browser says that an error was, in a trial. */
const SCRIPT = 'widget.js';
/** How long the browser may take to say on which line it cannot read the code. */
const FIND_MS = 200;
/** Of a piece that is pointed at: the most names of it and of each it is in, how many of those, the most rules for it, and the longest one. */
const MOST = { classes: 3, parents: 2, rules: 20, rule: 200 };

/** A place in what runs, counted from 1. */
interface Place { line: number; column?: number }
const isPlace = (value: unknown): value is number => typeof value === 'number' && value >= 1;
const placeOf = (line: unknown, column: unknown): Place | null => (isPlace(line) ? { line, ...(isPlace(column) ? { column } : {}) } : null);
/** Where an error was in the code of the widget, as far as the browser says so: among what was running, or on the error itself. */
function placeIn(error: unknown): Place | null {
  try {
    const { line, lineNumber, column, columnNumber, stack } = error as Fields;
    const found = String(stack).split(`${SCRIPT}:`)[1]?.match(/^(\d+):(\d+)/);
    return found ? placeOf(Number(found[1]), Number(found[2])) : placeOf(line ?? lineNumber, column ?? columnNumber);
  } catch {
    return null;
  }
}
/** What cannot be changed any more, in any part of it. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) for (const part of Object.values(value)) frozen(part);
  return Object.freeze(value);
}
/** An error as a text, also when it is something that has none. */
const textOf = (error: unknown): string => { try { return String(error); } catch { return 'Error'; } };

/** The room to leave at the sides, and where the button of the dashboard is: whole pixels, and nothing for what is no number. */
function insetsFrom(told: Fields | null): Fields {
  const length = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0);
  const { top, right, bottom, left, corner } = told ?? {};
  return {
    top: length(top), right: length(right), bottom: length(bottom), left: length(left),
    ...(isRecord(corner) && ['br', 'bl', 'tr', 'tl'].includes(String(corner['at'])) ? { corner: { at: corner['at'], size: length(corner['size']) } } : {}),
  };
}

/**
 * Starts the frame: only inside a sandboxed frame (an opaque origin with a parent), and only for messages from that
 * parent at the dashboard's own address. Returns false when it does not start.
 */
export function startFrame(win: Window & typeof globalThis): boolean {
  const doc = win.document;
  // a page opened by itself, or framed without the sandbox, runs nothing
  if (win.parent === win || win.origin !== 'null') return false;
  const home = new URL(win.location.href).origin;
  // taken once, before the widget runs: a widget can put something else in its place
  const parent = win.parent;
  const post = (message: Record<string, unknown>): void => { parent.postMessage({ eh: 'widget', ...message }, home); };
  const clock = win.performance.now.bind(win.performance);

  // a way out that the policy of the page does not close; a frame inside the frame can still bring it back
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel']) {
    try { delete (win as unknown as Record<string, unknown>)[name]; } catch { /* not there */ }
  }
  // the kiosk app of a wall tablet gives every frame its object: a widget gets none of it; where it cannot be deleted it is emptied
  for (const name of ['fully', 'FullyKiosk']) {
    const own = win as unknown as Record<string, unknown>;
    try { delete own[name]; } catch { /* cannot be deleted */ }
    try { if (own[name] !== undefined) own[name] = undefined; } catch { /* cannot be written */ }
  }

  let started = false;
  let settings: Record<string, unknown> = {};
  let devices: Record<string, unknown> = {};
  /** The devices that belong to each setting. */
  let groups: Record<string, string[]> = {};
  let place: Fields = NO_PLACE;
  /** What the dashboard said of the room to leave; null for a widget on a usual tile. */
  let insets: Fields | null = null;
  /** The tile it draws; null for a widget on a tile of its own. */
  let tile: Fields | null = null;
  let visible = true;
  let texts: Record<string, string> = {};
  let theme: Record<string, unknown> = {};
  let instance = '';
  let language = 'en';
  let calls = 0;
  const waiting = new Map<number, (value: unknown) => void>();
  const listeners = new Map<string, Set<Listener>>();

  /** The widget is tried out where it is made: what goes wrong is told with its place, and what stands on a place can be asked. */
  let proof = false;
  /** How many lines stand before the code of the widget in what runs; null where the browser does not say where an error was. */
  let wrap: number | null = null;
  /** Waits for the browser to say on which line it cannot read the code. */
  let finding: ((event: ErrorEvent) => void) | null = null;
  const fault = (kind: 'syntax' | 'run', error: unknown, place: Place | null): void => {
    post({ type: 'fault', kind, message: textOf(error), ...(wrap === null ? {} : place), wrap: wrap ?? 0 });
  };
  /** Something in the widget went wrong while it ran. */
  const failed = (error: unknown): void => {
    if (proof) fault('run', error, placeIn(error));
    else post({ type: 'error', message: String(error) });
  };
  const functionOf = (code: string): ((homey: unknown) => void) => new win.Function('Homey', proof ? `${code}\n//# sourceURL=${SCRIPT}` : code) as (homey: unknown) => void;

  const tell = (listener: Listener, value: unknown): void => {
    try { listener(value); } catch (error) { failed(error); }
  };
  const emit = (event: string, value: unknown): void => {
    for (const listener of [...(listeners.get(event) ?? [])]) tell(listener, value);
  };
  const call = (method: string, args: unknown[]): Promise<unknown> => new Promise((done) => {
    calls += 1;
    // throws on what the browser cannot copy
    post({ type: 'call', id: calls, method, args });
    waiting.set(calls, done);
  });
  /** What the widget keeps can be anything it made up, also what cannot leave the frame: that is answered like the rest. */
  const ask = (method: string, args: unknown[]): Promise<unknown> => call(method, args).catch(() => ({ ok: false, reason: 'bad' }));

  /** Puts the values of the dashboard's theme on the page, so var(--c-primary) and the like work as on the dashboard. */
  function applyTheme(next: unknown): void {
    if (typeof next !== 'object' || next === null) return;
    theme = next as Record<string, unknown>;
    const root = doc.documentElement;
    const tokens = theme['tokens'];
    if (typeof tokens === 'object' && tokens !== null) {
      for (const [name, value] of Object.entries(tokens as Record<string, unknown>)) {
        if (/^--[a-z0-9-]+$/.test(name) && typeof value === 'string') root.style.setProperty(name, value);
      }
    }
    const mode = theme['mode'] === 'dark' ? 'dark' : 'light';
    root.setAttribute('data-mode', mode);
    root.setAttribute('data-density', typeof theme['density'] === 'string' ? theme['density'] : 'comfortable');
  }

  /** The address of a picture within this frame; where the browser does not show one of its own making, the picture itself. */
  const addressOf = (bytes: Blob): Promise<string> => new Promise((done) => {
    const address = win.URL.createObjectURL(bytes);
    const image = new win.Image();
    image.onload = () => done(address);
    image.onerror = () => {
      win.URL.revokeObjectURL(address);
      const reader = new win.FileReader();
      reader.onload = () => done(String(reader.result));
      reader.readAsDataURL(bytes);
    };
    image.src = address;
  });

  /** What a widget can use of a file it was given: an address of a picture, or a font by the name of its setting. */
  async function usable(setting: string, file: Fields): Promise<unknown> {
    const bytes = file['bytes'] as ArrayBuffer;
    if (file['kind'] !== 'font') return { ok: true, value: await addressOf(new win.Blob([bytes], { type: String(file['type']) })) };
    try {
      const face = new win.FontFace(setting, bytes, { weight: '1 1000' });
      await face.load();
      doc.fonts.add(face);
      return { ok: true, value: face };
    } catch {
      return { ok: false, reason: 'bad' };
    }
  }

  const files = new Map<string, Promise<unknown>>();
  /** The file of a setting, asked for once; one that was not given can be asked for again. */
  function fileOf(setting: string): Promise<unknown> {
    const known = files.get(setting);
    if (known) return known;
    const file = call('asset', [setting]).then((reply) => {
      if (isRecord(reply) && reply['ok'] === true && isRecord(reply['value'])) return usable(setting, reply['value']);
      files.delete(setting);
      return reply;
    });
    files.set(setting, file);
    return file;
  }

  const Homey = Object.freeze({
    language: (): string => language,
    ready(options?: { height?: unknown }): void {
      if (options && typeof options.height === 'number') post({ type: 'height', px: options.height });
      post({ type: 'ready' });
    },
    setHeight(px: unknown): void { if (typeof px === 'number') post({ type: 'height', px }); },
    getSettings: (): Record<string, unknown> => ({ ...settings }),
    getWidgetInstanceId: (): string => instance,
    getDeviceIds: (setting?: string): string[] => (typeof setting !== 'string' ? Object.keys(devices)
      : (Object.hasOwn(groups, setting) ? groups[setting]! : []).filter((id) => Object.hasOwn(devices, id))),
    size: (): Fields => ({ ...place }),
    insets: (): Fields => insetsFrom(insets),
    tile: Object.freeze({ get: (): Fields | null => tile }),
    __: (key: string): string => (Object.hasOwn(texts, key) ? texts[key]! : key),
    theme: (): Record<string, unknown> => ({ ...theme }),
    on(event: string, listener: Listener): void {
      if (typeof listener !== 'function') return;
      if (!listeners.has(event)) {
        listeners.set(event, new Set());
        // the dashboard reads these only for a widget that wants them
        if (event === 'weather' || event === 'energy' || event === 'store') post({ type: 'want', what: event });
      }
      listeners.get(event)!.add(listener);
      // it began out of sight, and that is no news any more
      if (event === 'visibility' && !visible) void Promise.resolve().then(() => tell(listener, { visible }));
    },
    devices: Object.freeze({
      get: (id: string): unknown => (Object.hasOwn(devices, id) ? devices[id] : null),
      setCapabilityValue: (id: string, capabilityId: string, value: unknown): Promise<unknown> => call('setCapabilityValue', [id, capabilityId, value]),
    }),
    flows: Object.freeze({ start: (id: string): Promise<unknown> => call('startFlow', [id]) }),
    openDevice: (id: string): Promise<unknown> => call('openDevice', [id]),
    openBoard: (id: string): Promise<unknown> => call('openBoard', [id]),
    zones: Object.freeze({ list: (): Promise<unknown> => call('zones', []), get: (id: string): Promise<unknown> => call('zones', [id]) }),
    history: Object.freeze({ get: (deviceId: string, capabilityId: string, period: string): Promise<unknown> => call('history', [deviceId, capabilityId, period]) }),
    weather: Object.freeze({ get: (): Promise<unknown> => call('weather', []) }),
    energy: Object.freeze({ get: (period = 'day'): Promise<unknown> => call('energy', [period]) }),
    assets: Object.freeze({ get: fileOf }),
    store: Object.freeze({
      get: (key: string): Promise<unknown> => ask('store.get', [key]),
      keys: (prefix?: string): Promise<unknown> => ask('store.keys', prefix === undefined ? [] : [prefix]),
      set: (key: string, value: unknown): Promise<unknown> => ask('store.set', [key, value]),
      remove: (key: string): Promise<unknown> => ask('store.remove', [key]),
      batch: (changes: unknown): Promise<unknown> => ask('store.batch', [changes]),
      update: (key: string, revision: number, value: unknown): Promise<unknown> => ask('store.update', [key, revision, value]),
    }),
  });

  /** The devices that changed, came and went since the news before; only what belongs to a setting comes in. */
  function hearDevices(news: Fields): void {
    const known = (): string => JSON.stringify([groups, Object.keys(devices)]);
    const was = known();
    const changed = listOf(news['changed']).filter((device): device is Fields & { id: string } => isRecord(device) && typeof device['id'] === 'string');
    const gone = listOf(news['gone']);
    const all: Fields = { ...devices, ...Object.fromEntries(changed.map((device) => [device.id, device])) };
    if (isRecord(news['groups'])) groups = news['groups'] as Record<string, string[]>;
    const mine = isRecord(news['groups']) ? new Set(Object.values(groups).flat()) : Object.keys(devices);
    devices = Object.fromEntries([...mine].filter((id) => Object.hasOwn(all, id) && !gone.includes(id)).map((id) => [id, all[id]]));
    if (known() !== was) emit('devices', Object.keys(devices));
    for (const device of changed) if (Object.hasOwn(devices, device.id)) emit('device', device);
  }

  function hear(news: Incoming): void {
    if (isRecord(news['devices'])) hearDevices(news['devices']);
    if (isRecord(news['place'])) {
      place = { ...NO_PLACE, ...news['place'] };
      emit('size', { ...place });
    }
    if (isRecord(news['insets']) || news['insets'] === null) {
      const was = JSON.stringify(insetsFrom(insets));
      insets = news['insets'];
      if (JSON.stringify(insetsFrom(insets)) !== was) emit('insets', insetsFrom(insets));
    }
    // before that it is seen again: then it draws what is there now
    if (isRecord(news['tile'])) {
      tile = frozen(news['tile']);
      emit('tile', tile);
    }
    if (typeof news['visible'] === 'boolean') {
      visible = news['visible'];
      emit('visibility', { visible });
    }
    if (isRecord(news['weather'])) emit('weather', news['weather']);
    for (const change of listOf(news['store'])) if (isRecord(change)) emit('store', change);
    if (isRecord(news['energy'])) for (const [period, reply] of Object.entries(news['energy'])) if (isRecord(reply)) emit('energy', { period, ...reply });
  }

  // ----- a trial -----

  /** From here on it is a trial. One line that goes wrong by itself shows how many stand before the code of the widget. */
  function tryOut(): void {
    proof = true;
    try { functionOf('throw new Error();')(Homey); } catch (error) {
      const place = placeIn(error);
      wrap = place && place.line - 1;
    }
    win.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => failed(event.reason));
  }

  /**
   * Code that the browser cannot read. Without a line on the error it reads the code once more, as a text to start later:
   * then it says where. That text stops before anything of the widget in it, also when it can be read after all.
   */
  function unread(error: unknown, js: string): void {
    const place = placeIn(error);
    if (place || wrap === null) { fault('syntax', error, place); return; }
    const before = wrap;
    const found = (at: Place | null): void => {
      if (finding === null) return;
      finding = null;
      fault('syntax', error, at);
    };
    finding = (event) => {
      event.preventDefault();
      found(event.lineno > before ? placeOf(event.lineno, event.colno) : null);
    };
    win.setTimeout(`throw 0;(function (Homey) {${'\n'.repeat(before)}${js}\n})`, 0);
    win.setTimeout(() => found(null), FIND_MS);
  }

  /** What is pointed at, and its place among all there is to see: a widget can draw itself again meanwhile. */
  let piece: Element | null = null;
  let turn = -1;

  /** The selectors of the rules for an element as they are written, also of a rule within another one: only to look, that one is filled in. */
  function rulesFor(element: Element): string[] {
    const found = new Set<string>();
    const look = (rules: CSSRuleList, around: string): void => {
      for (const rule of [...rules]) {
        const { selectorText: own, cssRules } = rule as Partial<CSSStyleRule>;
        let whole = around;
        if (typeof own === 'string') {
          const outer = `:is(${around})`;
          whole = around === '' ? own : own.includes('&') ? own.replaceAll('&', () => outer) : `${outer} ${own}`;
          try { if (own.length <= MOST.rule && element.matches(whole)) found.add(own); } catch { /* nothing to look for */ }
        }
        if (cssRules) look(cssRules, whole);
      }
    };
    for (const sheet of [...doc.styleSheets]) try { look(sheet.cssRules, ''); } catch { /* not to be read */ }
    return [...found].slice(0, MOST.rules);
  }

  function aboutPiece(element: Element): Fields {
    const classes = (one: Element): string[] => [...one.classList].slice(0, MOST.classes);
    // from the element out to the body
    const line: Element[] = [];
    for (let one: Element | null = element; one && one !== doc.body; one = one.parentElement) line.push(one);
    const { x, y, width, height } = element.getBoundingClientRect();
    return {
      tag: element.localName, id: element.id, classes: classes(element),
      parents: line.slice(1, 1 + MOST.parents).map((one) => ({ tag: one.localName, classes: classes(one) })),
      rect: { x, y, width, height }, at: line.map((one) => [...one.parentElement!.children].indexOf(one)).reverse(), rules: rulesFor(element),
    };
  }

  /** Everything there is to see, in the order of the page. */
  const seen = (): Element[] => [...doc.body.querySelectorAll('*')].filter((element) => {
    const { width, height } = element.getBoundingClientRect();
    return width > 0 && height > 0 && !['hidden', 'collapse'].includes(win.getComputedStyle(element).visibility);
  });

  /** What stands on a place, or comes after or before what was pointed at; the dashboard hears what that is, or that it is nothing. */
  function point({ x, y, move, off }: Incoming): void {
    if (off === true) { piece = null; turn = -1; return; }
    if (move === 'next' || move === 'previous') {
      const all = seen();
      const last = piece && all.includes(piece) ? all.indexOf(piece) : turn;
      turn = move === 'next' ? Math.min(last + 1, all.length - 1) : last < 0 ? all.length - 1 : Math.min(Math.max(last - 1, 0), all.length - 1);
      piece = all[turn] ?? null;
    } else if (Number.isFinite(x) && Number.isFinite(y)) {
      const found = doc.elementFromPoint(x as number, y as number);
      piece = found && doc.body.contains(found) ? found : null;
      turn = piece ? seen().indexOf(piece) : -1;
    } else return;
    post({ type: 'pointed', ...(piece ? aboutPiece(piece) : {}) });
  }

  function load(message: Incoming): void {
    if (started) return;
    started = true;
    const widget = (message['widget'] ?? {}) as Record<string, unknown>;
    settings = (message['settings'] ?? {}) as Record<string, unknown>;
    devices = (message['devices'] ?? {}) as Record<string, unknown>;
    // a page of before says none of these
    if (isRecord(message['groups'])) groups = message['groups'] as Record<string, string[]>;
    if (isRecord(message['place'])) place = { ...NO_PLACE, ...message['place'] };
    if (isRecord(message['insets'])) insets = message['insets'];
    if (isRecord(message['tile'])) tile = frozen(message['tile']);
    visible = message['visible'] !== false;
    instance = typeof message['instance'] === 'string' ? message['instance'] : '';
    language = message['language'] === 'nl' ? 'nl' : 'en';
    const allTexts = (widget['texts'] ?? {}) as Record<string, Record<string, string>>;
    texts = allTexts[language] ?? allTexts['en'] ?? {};
    applyTheme(message['theme']);
    const font = message['font'];
    if (font instanceof ArrayBuffer && typeof win.FontFace === 'function') {
      try {
        const face = new win.FontFace('Google Sans Flex Variable', font, { weight: '1 1000' });
        doc.fonts.add(face);
        void face.load().catch(() => {});
      } catch { /* the widget falls back to the system font */ }
    }
    const style = doc.createElement('style');
    style.textContent = typeof widget['css'] === 'string' ? widget['css'] : '';
    doc.head.append(style);
    // markup only: scripts in it never run, and the policy of the page blocks handlers in attributes
    const parsed = new win.DOMParser().parseFromString(typeof widget['html'] === 'string' ? widget['html'] : '', 'text/html');
    doc.body.replaceChildren(...[...parsed.body.childNodes].map((node) => doc.adoptNode(node)));
    if (message['proof'] === true) tryOut();
    const js = typeof widget['js'] === 'string' ? widget['js'] : '';
    let run: ReturnType<typeof functionOf>;
    try { run = functionOf(`${js}\n;if (typeof onHomeyReady === 'function') onHomeyReady(Homey);`); } catch (error) {
      if (proof) unread(error, js);
      else failed(error);
      return;
    }
    try { run(Homey); } catch (error) { failed(error); }
  }

  win.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== parent || event.origin !== home) return;
    const message = event.data as Incoming;
    if (typeof message !== 'object' || message === null || message.eh !== 'widget') return;
    switch (message.type) {
      case 'load': load(message); break;
      case 'ping': post({ type: 'pong', n: message['n'] }); break;
      case 'theme': applyTheme(message['theme']); emit('theme', Homey.theme()); break;
      case 'device': {
        const device = message['device'] as { id?: unknown } | null;
        if (device && typeof device.id === 'string' && Object.hasOwn(devices, device.id)) {
          devices = { ...devices, [device.id]: device };
          emit('device', device);
        }
        break;
      }
      case 'news': hear(message); break;
      case 'point': if (proof) point(message); break;
      case 'settings': settings = (message['settings'] ?? {}) as Record<string, unknown>; emit('settings.set', { ...settings }); break;
      case 'answer': {
        const done = typeof message['id'] === 'number' ? waiting.get(message['id']) : undefined;
        if (done) { waiting.delete(message['id'] as number); done(message['result']); }
        break;
      }
      default: break;
    }
  });

  // the dashboard sees nothing of a touch or a key in a frame; only that there was one is told, and none that a script made. The
  // end of a touch has a time of its own: a browser says that somebody was there only once a finger is off the screen
  for (const types of [['pointerdown', 'keydown'], ['pointerup']]) {
    let last = -Infinity;
    for (const type of types) {
      win.addEventListener(type, (event: Event) => {
        if (!event.isTrusted || clock() - last < INPUT_MS) return;
        last = clock();
        post({ type: 'input' });
      }, true);
    }
  }
  // Escape always gives the focus back to the dashboard, before the widget can take it; over the whole screen it is not the widget's at all
  win.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    post({ type: 'leave' });
    if (insets !== null) event.stopImmediatePropagation();
  }, true);
  win.addEventListener('keyup', (event: KeyboardEvent) => {
    if (event.key === 'Escape' && insets !== null) event.stopImmediatePropagation();
  }, true);
  win.addEventListener('error', (event: ErrorEvent) => {
    if (finding) { finding(event); return; }
    if (!proof) { post({ type: 'error', message: String(event.message) }); return; }
    // a line of this page is none of the widget
    const place = event.filename === win.location.href ? null : placeOf(event.lineno, event.colno);
    fault('run', event.error ?? event.message, place ?? placeIn(event.error));
  });

  post({ type: 'hello' });
  return true;
}
