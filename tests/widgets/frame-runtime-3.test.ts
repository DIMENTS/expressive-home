// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import { startFrame } from '../../src/widgets/frame/runtime';

// What a frame knows of the room it has to leave, what it says of being used, and what Escape does in it; and in a trial,
// where something went wrong and what stands on a place.

const HOME = 'http://hub.local';
const PAGE = `${HOME}/widget-frame.html`;
const NONE = { top: 0, right: 0, bottom: 0, left: 0 };
const ROOM = { top: 72, right: 0, bottom: 28, left: 0, corner: { at: 'br', size: 88 } };

interface Homey { insets(): Record<string, unknown> & { corner?: { size: number } }; on(event: string, listener: (value: unknown) => void): void }

/** What stops listening after a test, of the frame and of the widget in it. */
const listening: (() => void)[] = [];
Object.assign(document, { quits: listening });
afterEach(() => {
  for (const stop of listening.splice(0)) stop();
  document.body.replaceChildren();
  document.head.querySelectorAll('style').forEach((style) => style.remove());
});

/** What a frame says of an error, and the window it stands in. */
interface Failure { message?: string; error?: unknown; lineno?: number; colno?: number; filename?: string }

/** A frame that got its widget; it listens to the real window, before anything the widget adds to it. `own`: what is different in its window. */
function frame(load: Record<string, unknown>, js: string, own: PropertyDescriptorMap = {}) {
  const sent: Record<string, unknown>[] = [];
  const parent = { postMessage: (message: Record<string, unknown>) => { sent.push(message); } };
  let hear: (event: unknown) => void = () => {};
  let time = 100;
  const clock = { now: () => time };
  Object.assign(document, { frameClock: clock });
  const quiet: Record<string, ((event: unknown) => void)[]> = { error: [], unhandledrejection: [] };
  const later: { run: unknown; ms: number }[] = [];
  const add = (type: string, fn: (event: unknown) => void, capture?: boolean): void => {
    if (type === 'message') { hear = fn; return; }
    if (quiet[type]) { quiet[type].push(fn); return; }
    window.addEventListener(type, fn, capture);
    listening.push(() => window.removeEventListener(type, fn, capture));
  };
  const win = Object.create(window, {
    origin: { value: 'null' }, parent: { value: parent }, location: { value: { href: PAGE } },
    addEventListener: { value: add }, performance: { value: clock }, setTimeout: { value: (run: unknown, ms: number) => later.push({ run, ms }) }, ...own,
  }) as Window & typeof globalThis;
  startFrame(win);
  const receive = (message: Record<string, unknown>) => hear({ data: { eh: 'widget', ...message }, source: parent, origin: HOME });
  receive({ type: 'load', settings: {}, instance: 't-1', language: 'en', theme: {}, widget: { html: '', css: '', js, texts: {} }, devices: {}, ...load });
  const say = (type: string, event: object): void => { for (const fn of quiet[type]!) fn({ preventDefault: () => {}, ...event }); };
  return {
    sent, receive, later, pass: (ms: number) => { time += ms; },
    /** What the browser says of an error that nobody caught. */
    fails: (failure: Failure) => say('error', { message: 'Uncaught', error: null, lineno: 0, colno: 0, filename: '', ...failure }),
    rejects: (reason: unknown) => say('unhandledrejection', { reason }),
  };
}

/** A widget that started in its frame. */
function widget(load: Record<string, unknown> = {}, js = '') {
  const { sent, receive, pass } = frame(load, `document.homey = Homey;${js}`);
  const { homey } = document as unknown as { homey: Homey };
  sent.length = 0;
  const heard: unknown[] = [];
  homey.on('insets', (value) => heard.push(value));
  return { homey, sent, heard, news: (insets: unknown) => receive({ type: 'news', insets }), later: pass };
}

/** An event as the browser makes one for a hand or a key; without `trusted` as a script makes one. */
function send(event: Event, trusted = true): Event {
  if (trusted) Object.defineProperty(event, 'isTrusted', { value: true });
  document.body.dispatchEvent(event);
  return event;
}
const press = (trusted = true) => send(new Event('pointerdown', { bubbles: true, cancelable: true }), trusted);
const release = (trusted = true) => send(new Event('pointerup', { bubbles: true, cancelable: true }), trusted);
const key = (name: string, trusted = true, type = 'keydown') => send(new KeyboardEvent(type, { key: name, bubbles: true, cancelable: true }), trusted);

describe('the room it has to leave', () => {
  test('is what the dashboard said at the start, and what it said last', () => {
    const w = widget({ insets: ROOM });
    expect(w.homey.insets()).toEqual(ROOM);
    w.news({ ...ROOM, top: 0 });
    expect(w.homey.insets()).toEqual({ ...ROOM, top: 0 });
    w.news(NONE);
    expect(w.homey.insets()).toEqual(NONE);
  });

  test('is nothing where the dashboard says nothing of it, or no longer', () => {
    expect(widget().homey.insets()).toEqual(NONE);
    const w = widget({ insets: ROOM });
    w.news(null);
    expect([w.homey.insets(), w.heard]).toEqual([NONE, [NONE]]);
  });

  test('has only numbers that can be used, and a corner only when it is one', () => {
    const w = widget({ insets: { top: -4, right: 'wide', bottom: Number.NaN, left: 12, corner: { at: 'middle', size: 88 }, more: 1 } });
    expect(w.homey.insets()).toEqual({ ...NONE, left: 12 });
    w.news({ top: Number.POSITIVE_INFINITY, corner: { at: 'tl', size: 'big' } });
    expect(w.homey.insets()).toEqual({ ...NONE, corner: { at: 'tl', size: 0 } });
    for (const odd of ['tall', 7, [1, 2], true]) {
      w.news(odd);
      expect(w.homey.insets()).toEqual({ ...NONE, corner: { at: 'tl', size: 0 } });
    }
  });

  test('every change is heard, once', () => {
    const w = widget({ insets: ROOM });
    w.news(ROOM);
    expect(w.heard).toEqual([]);
    w.news({ ...ROOM, top: 90 });
    w.news({ ...ROOM, top: 90 });
    w.news({ ...ROOM, top: 90, corner: { at: 'bl', size: 88 } });
    expect(w.heard).toEqual([{ ...ROOM, top: 90 }, { ...ROOM, top: 90, corner: { at: 'bl', size: 88 } }]);
  });

  test('cannot be changed by the widget', () => {
    const w = widget({ insets: ROOM });
    const mine = w.homey.insets();
    mine['top'] = 500;
    mine.corner!.size = 1;
    expect(w.homey.insets()).toEqual(ROOM);
    w.homey.on('insets', (value) => { (value as { corner: { size: number } }).corner.size = 2; });
    w.news({ ...ROOM, top: 1 });
    expect(w.homey.insets()).toEqual({ ...ROOM, top: 1 });
  });
});

describe('that somebody uses it', () => {
  test('is told for a real press and a real key, without which or where', () => {
    const w = widget();
    press();
    expect(w.sent).toEqual([{ eh: 'widget', type: 'input' }]);
    w.later(5000);
    key('a');
    expect(w.sent).toEqual([{ eh: 'widget', type: 'input' }, { eh: 'widget', type: 'input' }]);
  });

  test('is told once in five seconds at the most', () => {
    const w = widget();
    for (let i = 0; i < 100; i += 1) { press(); key('a'); w.later(40); }
    expect(w.sent).toHaveLength(1);
    w.later(1000);
    press();
    expect(w.sent).toHaveLength(2);
  });

  test('is told at the end of a touch too, however long it took: only then does the browser say that somebody was there', () => {
    const w = widget();
    press();
    w.later(1500);
    release();
    expect(w.sent).toEqual([{ eh: 'widget', type: 'input' }, { eh: 'widget', type: 'input' }]);
    for (let i = 0; i < 100; i += 1) { release(); w.later(40); }
    expect(w.sent).toHaveLength(2);
    w.later(1000);
    release();
    expect(w.sent).toHaveLength(3);
  });

  test('is not told of an event that a script made', () => {
    const w = widget();
    press(false);
    release(false);
    key('a', false);
    expect(w.sent).toEqual([]);
  });

  test('is told all the same when the widget keeps the event to itself, or puts another clock in the place of the real one', () => {
    const w = widget({}, `
      const keep = (event) => event.stopImmediatePropagation();
      window.addEventListener('pointerdown', keep, true);
      document.quits.push(() => window.removeEventListener('pointerdown', keep, true));
      document.frameClock.now = () => 0;`);
    press();
    w.later(5000);
    press();
    expect(w.sent).toHaveLength(2);
  });
});

describe('Escape', () => {
  /** A widget that listens everywhere it can. */
  const LISTENS = `
    document.seen = [];
    for (const type of ['keydown', 'keyup']) for (const at of [window, document, document.body]) for (const capture of [true, false]) {
      const see = (event) => document.seen.push(type + ' ' + event.key);
      at.addEventListener(type, see, capture);
      document.quits.push(() => at.removeEventListener(type, see, capture));
    }`;
  const seen = () => new Set((document as unknown as { seen: string[] }).seen);
  const leaves = (w: ReturnType<typeof widget>) => w.sent.filter(({ type }) => type === 'leave').length;

  test('goes to the dashboard, and the widget that was told what room to leave sees nothing of it', () => {
    const w = widget({ insets: NONE }, LISTENS);
    key('Escape');
    key('Escape', true, 'keyup');
    expect([leaves(w), seen()]).toEqual([1, new Set()]);
    key('Enter');
    key('Enter', true, 'keyup');
    expect([leaves(w), seen()]).toEqual([1, new Set(['keydown Enter', 'keyup Enter'])]);
  });

  test('is seen by any other widget as well', () => {
    const w = widget({}, LISTENS);
    key('Escape');
    expect([leaves(w), seen()]).toEqual([1, new Set(['keydown Escape'])]);
  });

  test('goes by what the dashboard said last', () => {
    const w = widget({}, LISTENS);
    w.news(ROOM);
    key('Escape');
    expect([leaves(w), seen()]).toEqual([1, new Set()]);
    w.news(null);
    key('Escape');
    expect([leaves(w), seen()]).toEqual([2, new Set(['keydown Escape'])]);
  });
});

test('a page of before, that says nothing of all this, starts it as always', () => {
  const w = widget({ groups: undefined, place: undefined, visible: undefined });
  expect(w.homey.insets()).toEqual(NONE);
  press();
  expect(w.sent.map(({ type }) => type)).toEqual(['input']);
});

describe('in a trial, what goes wrong', () => {
  /** A widget that is tried out. Its code begins on the third line of what runs. */
  const trial = (lines: string[], own: PropertyDescriptorMap = {}) => frame({ proof: true }, lines.join('\n'), own);
  const faults = ({ sent }: { sent: Record<string, unknown>[] }) => sent.filter(({ type }) => type === 'fault');
  const at = (line: number | undefined, wrap = 2) => ({ line: line === undefined ? undefined : line + wrap, wrap });
  /** What makes functions, as in a browser where errors look otherwise. */
  const functions = (change: (error: Error, source: string) => Error): PropertyDescriptorMap => ({
    Function: { value: function make(...args: string[]) {
      const source = args.at(-1)!;
      let made: (...given: unknown[]) => unknown;
      try { made = new Function(...args) as typeof made; } catch (error) { throw change(error as Error, source); }
      return (...given: unknown[]) => { try { return made(...given); } catch (error) { throw change(error as Error, source); } };
    } },
  });
  const plain = (error: Error, more: object = {}): Error => Object.assign(Object.defineProperty(error, 'stack', { value: `${error.name}: ${error.message}` }), more);

  test('is told with its line, and with how many lines stand before the widget in what runs', () => {
    const w = trial(['const a = 1;', '', '  nope();']);
    expect(w.sent.filter(({ type }) => type !== 'hello')).toEqual([{ eh: 'widget', type: 'fault', kind: 'run', message: 'ReferenceError: nope is not defined', line: 5, column: 3, wrap: 2 }]);
    const ready = trial(['function onHomeyReady(Homey) {', '  Homey.nope.nope();', '}']);
    expect(faults(ready)).toMatchObject([{ kind: 'run', ...at(2) }]);
  });

  test('is told of what the widget listens to as well', () => {
    const w = trial(["Homey.on('insets', () => {", '  nope();', '});']);
    expect(faults(w)).toEqual([]);
    w.receive({ type: 'news', insets: ROOM });
    expect(faults(w)).toMatchObject([{ kind: 'run', message: 'ReferenceError: nope is not defined', ...at(2) }]);
  });

  test('is told of what nobody caught, with the line the browser says, or else the one of the error itself', () => {
    const w = trial(['document.fail = () => {', '  nope();', '};']);
    let error: unknown;
    try { (document as unknown as { fail(): void }).fail(); } catch (caught) { error = caught; }
    w.fails({ message: 'Uncaught ReferenceError: nope is not defined', error, lineno: 9, colno: 4, filename: 'widget.js' });
    w.fails({ error, lineno: 12, colno: 1 });
    w.fails({ error });
    // a place in the page of the frame is none in the widget
    w.fails({ error, lineno: 40, colno: 2, filename: PAGE });
    expect(faults(w)).toMatchObject([{ message: 'ReferenceError: nope is not defined', line: 9, column: 4, wrap: 2 }, { line: 12 }, at(2), at(2)]);
    w.fails({ message: 'Uncaught 5', error: 5, lineno: 40, filename: PAGE });
    w.fails({ message: 'Script error.' });
    expect(faults(w).slice(4)).toEqual([{ eh: 'widget', type: 'fault', kind: 'run', message: '5', wrap: 2 }, { eh: 'widget', type: 'fault', kind: 'run', message: 'Script error.', wrap: 2 }]);
  });

  test('is told of a promise that nobody caught', async () => {
    const w = trial(['document.fail = async () => {', '', '  nope();', '};']);
    w.rejects(await (document as unknown as { fail(): Promise<void> }).fail().catch((error: unknown) => error));
    w.rejects('no');
    expect(faults(w)).toMatchObject([{ kind: 'run', message: 'ReferenceError: nope is not defined', ...at(3) }, { kind: 'run', message: 'no', wrap: 2 }]);
    expect(faults(w)[1]).not.toHaveProperty('line');
  });

  test('is told also when it cannot be written down', () => {
    expect(faults(trial(['throw Object.create(null);']))).toMatchObject([{ kind: 'run', message: 'Error' }]);
    expect(faults(trial(['throw { get stack() { throw 1; }, toString: () => "odd" };']))).toMatchObject([{ kind: 'run', message: 'odd' }]);
  });

  test('in a browser that writes the line on the error, it is taken from there; one that says none gets none', () => {
    const own = functions((error) => plain(error, { line: 4, column: 7 }));
    // the line that is tried first stands on the fourth there too, so three stand before it
    expect(faults(trial(['nope();'], own))).toMatchObject([{ kind: 'run', line: 4, column: 7, wrap: 3 }]);
    const [fault] = faults(trial(['nope();'], functions((error) => plain(error))));
    expect(fault).toEqual({ eh: 'widget', type: 'fault', kind: 'run', message: 'ReferenceError: nope is not defined', wrap: 0 });
  });

  test('code that cannot be read is told with the line of the error where it has one, and nothing is tried again', () => {
    for (const name of ['line', 'lineNumber']) {
      const w = trial(['const a = 1;', 'const = 2;'], functions((error) => (error instanceof SyntaxError ? plain(error, { [name]: 4 }) : error)));
      expect(faults(w)).toMatchObject([{ kind: 'syntax', line: 4, wrap: 2 }]);
      expect(w.later).toEqual([]);
    }
  });

  test('without a line on the error the browser reads the code once more as a text, and says it then', () => {
    const w = trial(['document.ran = true;', 'const = 2;']);
    expect(faults(w)).toEqual([]);
    const [text, end] = w.later;
    expect([typeof text!.run, text!.ms, end!.ms]).toEqual(['string', 0, 200]);
    // the code stands on the same lines there as in what runs
    expect(String(text!.run).split('\n')[3]).toBe('const = 2;');
    expect(() => new Function(String(text!.run))).toThrow(SyntaxError);
    w.fails({ message: "Uncaught SyntaxError: Unexpected token '='", lineno: 4, colno: 7 });
    expect(faults(w)).toEqual([{ eh: 'widget', type: 'fault', kind: 'syntax', message: "SyntaxError: Unexpected token '='", line: 4, column: 7, wrap: 2 }]);
    // it is told once, whatever comes after it
    (end!.run as () => void)();
    expect(faults(w)).toHaveLength(1);
    expect(document).not.toHaveProperty('ran');
  });

  test('when the browser says nothing of the text in time, it is told without a line', () => {
    const w = trial(['const = 2;']);
    (w.later[1]!.run as () => void)();
    expect(faults(w)).toEqual([{ eh: 'widget', type: 'fault', kind: 'syntax', message: "SyntaxError: Unexpected token '='", wrap: 2 }]);
    w.fails({ message: 'late', lineno: 3 });
    expect(faults(w)).toMatchObject([{ kind: 'syntax' }, { kind: 'run', message: 'late' }]);
  });

  test('nothing of a widget runs from that text, also when it can be read there after all', () => {
    const w = trial(['}); document.ran = true; (function () {']);
    const text = String(w.later[0]!.run);
    let said: unknown;
    try { new Function(text)(); } catch (error) { said = error; }
    expect(said).not.toBeInstanceOf(Error);
    expect(document).not.toHaveProperty('ran');
    // what stopped it stands on the first line, before the widget
    w.fails({ message: 'Uncaught 0', error: 0, lineno: 1, colno: 1 });
    expect(faults(w)).toEqual([expect.not.objectContaining({ line: expect.anything() })]);
  });

  test('of a usual tile nothing of this is told: an error as it always was, and no place', () => {
    const w = frame({}, 'nope();');
    w.fails({ message: 'Uncaught x', error: new Error('x'), lineno: 9, filename: 'widget.js' });
    w.rejects(new Error('y'));
    w.receive({ type: 'point', x: 1, y: 1 });
    w.receive({ type: 'point', move: 'next' });
    expect(w.sent).toEqual([{ eh: 'widget', type: 'hello' }, { eh: 'widget', type: 'error', message: 'ReferenceError: nope is not defined' }, { eh: 'widget', type: 'error', message: 'Uncaught x' }]);
    const wrong = frame({ proof: 'yes' }, 'const = 2;');
    expect([wrong.sent.slice(1), wrong.later]).toEqual([[{ eh: 'widget', type: 'error', message: "SyntaxError: Unexpected token '='" }], []]);
  });
});

describe('in a trial, what stands on a place', () => {
  const HTML = `<section class="card wide tall deep" id="top"><h3>Kamer <span class="temp">21</span></h3><p hidden class="gone">x</p><svg class="art"><path class="line"/></svg></section><footer>onder</footer>`;
  const CSS = '.temp { color: red } h3 .temp { color: blue } p { color: green } @media (min-width: 1px) { .card { color: black } }';
  /** Every element has a size of its own here, but what is hidden. */
  const trial = (html = HTML, css = CSS) => {
    const w = frame({ proof: true, widget: { html, css, js: '', texts: {} } }, '');
    w.sent.length = 0;
    [...document.body.querySelectorAll<HTMLElement>('*')].forEach((element, i) => {
      const size = element.hasAttribute('hidden') ? 0 : 10 + i;
      element.getBoundingClientRect = () => ({ x: i, y: 2 * i, width: size, height: size }) as DOMRect;
    });
    const on = (found: Element | null) => { document.elementFromPoint = () => found; };
    const point = (ask: Record<string, unknown>) => { w.receive({ type: 'point', ...ask }); return w.sent.splice(0); };
    return { ...w, on, point };
  };
  const one = (selector: string): Element => document.querySelector(selector)!;
  const tags = (told: Record<string, unknown>[]) => told.map(({ tag }) => tag);

  test('is told with what it is, what it is in, where it stands and which rules are for it', () => {
    const w = trial();
    w.on(one('.temp'));
    expect(w.point({ x: 5, y: 6 })).toEqual([{
      eh: 'widget', type: 'pointed', tag: 'span', id: '', classes: ['temp'], parents: [{ tag: 'h3', classes: [] }, { tag: 'section', classes: ['card', 'wide', 'tall'] }],
      rect: { x: 2, y: 4, width: 12, height: 12 }, at: [0, 0, 0], rules: ['.temp', 'h3 .temp'],
    }]);
    w.on(one('section'));
    expect(w.point({ x: 5, y: 6 })).toMatchObject([{ tag: 'section', id: 'top', classes: ['card', 'wide', 'tall'], parents: [], at: [0], rules: ['.card'] }]);
    // a drawing in the widget has its names in another way
    w.on(one('path'));
    expect(w.point({ x: 5, y: 6 })).toMatchObject([{ tag: 'path', classes: ['line'], parents: [{ tag: 'svg', classes: ['art'] }, { tag: 'section' }], at: [0, 2, 0] }]);
    w.on(document.body);
    expect(w.point({ x: 5, y: 6 })).toMatchObject([{ tag: 'body', parents: [], at: [] }]);
  });

  test('is nothing beside the page, and a place that is none is not looked at', () => {
    const w = trial();
    for (const beside of [null, document.documentElement, document.createElement('p')]) {
      w.on(beside);
      expect(w.point({ x: 5, y: 6 })).toEqual([{ eh: 'widget', type: 'pointed' }]);
    }
    document.elementFromPoint = () => { throw new TypeError('not a number'); };
    for (const odd of [{}, { x: '5', y: 6 }, { x: Number.NaN, y: 1 }, { move: 'away' }]) expect(w.point(odd)).toEqual([]);
  });

  test('the next and the one before go in the order of the page, past what cannot be seen', () => {
    const w = trial();
    (one('h3') as HTMLElement).style.visibility = 'hidden';
    (one('.temp') as HTMLElement).style.visibility = 'visible';
    const next = () => tags(w.point({ move: 'next' }));
    expect([next(), next(), next(), next(), next(), next()].flat()).toEqual(['section', 'span', 'svg', 'path', 'footer', 'footer']);
    expect(tags(w.point({ move: 'previous' }))).toEqual(['path']);
    // from what was pointed at
    w.on(one('.temp'));
    w.point({ x: 5, y: 6 });
    expect(tags(w.point({ move: 'previous' }))).toEqual(['section']);
    expect(tags(w.point({ move: 'previous' }))).toEqual(['section']);
  });

  test('the first one before is the last of the page, and a widget with nothing in it has none', () => {
    expect(tags(trial().point({ move: 'previous' }))).toEqual(['footer']);
    document.body.replaceChildren();
    const empty = trial('', '');
    expect(empty.point({ move: 'next' })).toEqual([{ eh: 'widget', type: 'pointed' }]);
  });

  test('a widget that drew itself again keeps the place in its order', () => {
    const w = trial('<i>1</i><b>2</b><u>3</u>', '');
    w.point({ move: 'next' });
    w.point({ move: 'next' });
    const copy = [...document.body.children].map((old) => Object.assign(old.cloneNode(true), { getBoundingClientRect: old.getBoundingClientRect }) as Element);
    document.body.replaceChildren(...copy);
    expect(tags(w.point({ move: 'next' }))).toEqual(['u']);
  });

  test('off tells nothing any more, and what comes after it begins anew', () => {
    const w = trial();
    w.point({ move: 'next' });
    w.point({ move: 'next' });
    expect(w.point({ off: true })).toEqual([]);
    expect(tags(w.point({ move: 'next' }))).toEqual(['section']);
  });

  test('a rule within a rule goes along as it is written there, and is looked for within the one around it', () => {
    const w = trial();
    const rule = (selectorText: string, ...cssRules: object[]) => ({ selectorText, cssRules });
    Object.defineProperty(document, 'styleSheets', { configurable: true, value: [
      { get cssRules(): never { throw new Error('not yours'); } },
      { cssRules: [
        rule('.card', rule('& .temp'), rule('.temp'), rule("&[class^='no$&']"), { cssRules: [rule('&.wide', rule('& > h3 > .temp'), rule('& > .temp'))] }, { color: 'red' }),
        rule('footer', rule('& .temp')), rule('::nope(('), rule('span'),
      ] },
    ] });
    try {
      w.on(one('.temp'));
      expect(w.point({ x: 1, y: 1 })).toMatchObject([{ rules: ['& .temp', '.temp', '& > h3 > .temp', 'span'] }]);
    } finally {
      delete (document as unknown as Record<string, unknown>)['styleSheets'];
    }
  });

  test('at most twenty rules, each whole or not at all', () => {
    const long = `.temp${':not(.a)'.repeat(25)}`;
    expect(long.length).toBeGreaterThan(200);
    const w = trial(HTML, `${long} { color: red } .temp { color: red } .temp { top: 0 } ${Array.from({ length: 30 }, (_, i) => `.temp:not(.a${i}) { color: red }`).join(' ')}`);
    w.on(one('.temp'));
    const [{ rules }] = w.point({ x: 1, y: 1 }) as [{ rules: string[] }];
    expect([rules.length, rules[0], rules[1], rules.includes(long)]).toEqual([20, '.temp', '.temp:not(.a0)', false]);
  });
});

describe('the tile it draws', () => {
  interface OfTile { tile: { get(): Record<string, unknown> | null }; on(event: string, listener: (value: unknown) => void): void; getDeviceIds(): string[]; devices: { get(id: string): unknown } }
  const JS = 'document.homeyOfTile = Homey;';
  const homeyOf = (load: Record<string, unknown>) => {
    const f = frame(load, JS);
    return { ...f, homey: (document as unknown as { homeyOfTile: OfTile }).homeyOfTile };
  };
  const TILE = { kind: 'climate', name: 'Kitchen', size: { width: 180 }, device: { capabilities: { dim: { value: 1 } } }, taken: [{ x: 1 }] };

  test('is null for a widget on a tile of its own, and for a page that says nothing of it', () => {
    const { homey, receive } = homeyOf({});
    const heard: unknown[] = [];
    homey.on('tile', (value) => heard.push(value));
    receive({ type: 'news', visible: false });
    receive({ type: 'news', tile: null });
    expect([homey.tile.get(), heard]).toEqual([null, []]);
  });

  test('is there from the start, and cannot be changed in any part', () => {
    const { homey } = homeyOf({ tile: structuredClone(TILE) });
    const tile = homey.tile.get()!;
    expect(tile).toEqual(TILE);
    const parts = (value: unknown): unknown[] => (typeof value === 'object' && value !== null ? [value, ...Object.values(value).flatMap(parts)] : []);
    expect(parts(tile).length).toBe(7);
    expect(parts(tile).every(Object.isFrozen)).toBe(true);
    expect([homey.getDeviceIds(), homey.devices.get('lamp')]).toEqual([[], null]);
  });

  test('is told again before the news that it is seen', () => {
    const { homey, receive } = homeyOf({ tile: structuredClone(TILE), visible: false });
    const heard: unknown[] = [];
    homey.on('visibility', (value) => heard.push([value, homey.tile.get()!['name']]));
    homey.on('tile', (value) => heard.push([value === homey.tile.get(), homey.tile.get()!['name']]));
    receive({ type: 'news', visible: true, tile: { ...TILE, name: 'Hall' } });
    expect(heard).toEqual([[true, 'Hall'], [{ visible: true }, 'Hall']]);
  });
});
