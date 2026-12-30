// @vitest-environment happy-dom
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import { BUILT_IN } from '../../../src/theme/look';
import { computeLook, styleOf } from '../../../src/theme/styles';
import type { UiContext, WidgetContext } from '../../../src/ui/app/context';
import type { WidgetInsets } from '../../../src/ui/model/full-view';
import { PROOF_RIM, type MhWidgetProof, type ProofLook } from '../../../src/ui/panels/widget-proof';
import '../../../src/ui/panels/widget-proof';
import { STARTING_KEY, type MhOwnWidget } from '../../../src/ui/tiles/own-widget';
import type { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import { describePermissions } from '../../../src/widgets/permissions';
import { parseWidgetFile, type WidgetFile } from '../../../src/widgets/widget-file';
import { HOST_LIMITS } from '../../../src/widgets/host';
import { loadDrawing } from '../../../src/ui/tiles/widget-drawn';
import { STARTERS } from '../../../src/widgets/workbench/starters';
import { cap, device } from '../../helpers/build';
import { deepAll, renderedText } from '../../helpers/deep';
import { inside, key, mount, record } from '../../helpers/mount';
import '../../helpers/shadow-focus';
import { frameIn, watching } from '../../helpers/tile-widgets';
import { fakeContext } from '../../helpers/ui-context';

// The trial of a widget in the workbench: a tile of its own in a house that is made up, of which nothing reaches the dashboard.

type Message = Record<string, unknown>;
const REST = 800;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 7, 19, 41, 12) });
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
});
afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.removeAttribute('style');
  window.sessionStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const nl = createTranslate('nl');
const read = (over: Message = {}): WidgetFile => {
  const parsed = parseWidgetFile({
    format: 'expressive-home-widget', version: 2, id: 'card', name: 'Kaart', html: '<div class="kaart">\n<h3><span class="temp"></span></h3>\n</div>',
    css: '.kaart { color: red }\n\n.temp { font-size: 20px }', js: "const a = 1;\n\ndocument.querySelector('.temp').textContent = a;", permissions: ['devices', 'control'],
    sizes: { cols: [1, 2], rows: [1, 2], panel: false, full: false },
    settings: [{ id: 'lamp', type: 'device', title: 'Lamp' }, { id: 'title', type: 'text', title: 'Titel', default: 'Hallo' }], ...over,
  });
  if (!parsed.ok) throw new Error(`${parsed.reason} ${parsed.field ?? ''}`);
  return parsed.widget;
};
const WHOLE = { cols: [1, 4], rows: [1, 3], panel: true, full: true };
const LOOK: ProofLook = { style: styleOf(BUILT_IN[0]!), seed: '#4c6b4f', mode: 'light', density: 'comfortable' };

/** The app around it, in the house of who makes the widget. */
function house(over: { route?: 'local' | null; widgets?: Partial<WidgetContext> } = {}) {
  const fake = fakeContext([device({ id: 'my-lamp', name: 'Lamp aan het bed', caps: [cap('onoff')] })], { route: over.route === undefined ? 'local' : over.route });
  const real: UiContext = { ...fake.ctx, widgets: { boards: () => [], openBoard: () => {}, own: () => [], ...over.widgets } };
  return { ...fake, real };
}

async function setup(props: Partial<MhWidgetProof> = {}, at = house()) {
  const { real } = at;
  const element = await mount<MhWidgetProof>('mh-widget-proof', { widget: read(), from: 'house', real, look: null, language: 'nl', ...props });
  const told = { fault: record(element, 'fault'), ready: record<{ ready: boolean | null }>(element, 'ready'), go: record(element, 'go') };
  const root = element.shadowRoot!;
  const tile = (): MhWidgetTile | null => root.querySelector<MhWidgetTile>('mh-widget-tile');
  const own = (): MhOwnWidget | null => tile()?.shadowRoot?.querySelector<MhOwnWidget>('mh-own-widget') ?? null;
  const frame = (): HTMLIFrameElement | null => own()?.shadowRoot?.querySelector('iframe') ?? null;
  const settle = async (ms = 0): Promise<void> => {
    await vi.advanceTimersByTimeAsync(ms);
    for (let turn = 0; turn < 3; turn += 1) for (const one of [element, tile(), own()]) await one?.updateComplete;
  };
  const give = async (next: Partial<MhWidgetProof>, ms = 0): Promise<void> => { Object.assign(element, next); await element.updateComplete; await settle(ms); };
  const group = (label: string) => {
    const found = [...root.querySelectorAll('mh-choice-group')].find((one) => one.label === label)!;
    return { options: () => found.options, value: () => found.value, off: () => found.options.filter(({ disabled }) => disabled).map(({ id }) => id), choose: async (id: string) => { inside<HTMLElement>(found, `[data-id="${id}"]`).click(); await settle(); } };
  };
  const button = (text: string): HTMLElement | undefined => [...root.querySelectorAll('mh-button')].find((one) => one.textContent!.trim().endsWith(text));
  const press = async (text: string): Promise<void> => { button(text)!.click(); await settle(); };
  /** The frame there is now, with what that was sent and what it says; started when it is asked to. */
  const open = async (ready = true) => {
    const now = frame()!;
    const sent: Message[] = [];
    const page = { postMessage: (message: Message) => { sent.push(structuredClone(message)); } };
    Object.defineProperty(now, 'contentWindow', { configurable: true, value: page });
    const say = async (message: Message): Promise<void> => { window.dispatchEvent(new MessageEvent('message', { data: { eh: 'widget', ...message }, source: page as unknown as Window })); await settle(); };
    const of = (type: string): Message[] => sent.filter((message) => message['type'] === type);
    await say({ type: 'hello' });
    now.dispatchEvent(new Event('load'));
    await settle();
    if (ready) await say({ type: 'ready' });
    return { frame: now, say, of };
  };
  return { ...at, element, root, told, tile, own, frame, settle, give, group, button, press, open, text: () => renderedText(element) };
}
/** The page of a test does not hand the values of a theme down to what stands in it, as a browser does. */
function handDown(element: HTMLElement): void {
  const real = window.getComputedStyle.bind(window);
  vi.stubGlobal('getComputedStyle', (one: Element) => {
    const style = real(one);
    return new Proxy(style, { get: (_, name) => (name === 'getPropertyValue' ? (asked: string) => inside<HTMLElement>(element, '.screen').style.getPropertyValue(asked) : Reflect.get(style, name) as unknown) });
  });
}
const groups = { house: nl('workbench.proof'), size: nl('workbench.proof.size'), look: nl('workbench.proof.look') };

describe('which house', () => {
  test('it begins in the example house; in the own house a widget controls nothing', async () => {
    const s = await setup();
    await s.settle(REST);
    expect([s.group(groups.house).value(), s.group(groups.house).off()]).toEqual(['example', []]);
    expect(s.text()).toContain(nl('workbench.proof.safeExample'));
    expect(s.tile()!.ctx.store.getDevice('my-lamp')).toBeUndefined();
    const first = s.frame();

    await s.group(groups.house).choose('mine');
    expect(s.text()).toContain(nl('workbench.proof.safe'));
    expect(s.text()).not.toContain(nl('workbench.proof.safeExample'));
    expect([s.tile()!.ctx.store.getDevice('my-lamp')?.id, s.tile()!.ctx.status().canControl]).toEqual(['my-lamp', false]);
    expect(s.frame()).not.toBe(first);
    expect(s.tile()!.spec.settings['lamp']).toBe('my-lamp');
  });

  test('without a connection there is only the example house, and it says why', async () => {
    const s = await setup({}, house({ route: null }));
    expect([s.group(groups.house).off(), s.text().includes(nl('workbench.proof.mineNot'))]).toEqual([['mine'], true]);
  });

  test('so is there for a widget of somebody else, and it goes back there when the work becomes that', async () => {
    const s = await setup({ from: 'other' });
    expect([s.group(groups.house).off(), s.text().includes(nl('workbench.proof.mineOther'))]).toEqual([['mine'], true]);

    await s.give({ from: 'house' });
    await s.group(groups.house).choose('mine');
    expect(s.tile()!.ctx.store.getDevice('my-lamp')).toBeDefined();
    await s.give({ from: 'other' });
    expect(s.group(groups.house).value()).toBe('example');
    // what somebody else made does not wait in the own house until it starts anew
    expect(s.tile()?.ctx.store.getDevice('my-lamp')).toBeUndefined();
    await s.settle(REST);
    expect(s.tile()!.ctx.store.getDevice('my-lamp')).toBeUndefined();
  });

  test('another file that is opened begins in the example house', async () => {
    const s = await setup();
    await s.group(groups.house).choose('mine');
    await s.give({ widget: read({ id: 'other-card' }) }, REST);
    expect([s.group(groups.house).value(), s.tile()!.spec.widget]).toEqual(['example', 'own:other-card']);
  });

  test('what ran in the own house does not wait there while there is an error in the file that was opened', async () => {
    const s = await setup();
    await s.group(groups.house).choose('mine');
    await s.give({ widget: read({ id: 'other-card', js: 'let b = (2;' }) }, REST);
    expect([s.group(groups.house).value(), s.tile()?.ctx.store.getDevice('my-lamp')]).toEqual(['example', undefined]);
  });

  test('a widget of somebody else that still runs does not get into the own house by work of this house with an error in it', async () => {
    const s = await setup({ from: 'other' });
    await s.settle(REST);
    await s.give({ from: 'house', widget: read({ id: 'my-card', js: 'let b = (2;' }) }, REST);
    await s.group(groups.house).choose('mine');
    expect([s.group(groups.house).value(), s.tile()!.spec.widget, s.tile()!.ctx.store.getDevice('my-lamp')]).toEqual(['example', 'own:card', undefined]);
    // the work itself may, once it has no error
    await s.give({ widget: read({ id: 'my-card' }) }, REST);
    await s.group(groups.house).choose('mine');
    expect([s.tile()!.spec.widget, s.tile()!.ctx.store.getDevice('my-lamp')?.id]).toEqual(['own:my-card', 'my-lamp']);
  });
});

describe('when it starts', () => {
  test('a while after the last change, each time in a new frame', async () => {
    const s = await setup();
    expect(s.frame()).toBeNull();
    await s.settle(REST - 1);
    expect(s.frame()).toBeNull();
    await s.settle(1);
    const first = s.frame();
    expect(first).not.toBeNull();

    await s.give({ widget: read({ js: 'let b = 2;' }) }, 500);
    await s.give({ widget: read({ js: 'let b = 3;' }) }, 500);
    expect(s.frame()).toBe(first);
    await s.settle(300);
    expect([s.frame() === first, s.own()!.widget.js]).toEqual([false, 'let b = 3;']);

    // the same text in another object is no change
    const second = s.frame();
    await s.give({ widget: read({ js: 'let b = 3;' }) }, REST);
    expect(s.frame()).toBe(second);
    await s.press(nl('workbench.proof.restart'));
    expect(s.frame()).not.toBe(second);
  });

  test('with an error the one before stays, and it says what it waits for', async () => {
    const s = await setup();
    await s.settle(REST);
    const first = s.frame();
    const waits = (): boolean => s.text().includes(nl('workbench.proof.waits'));
    for (const broken of [{ widget: read({ js: 'if (a) {' }) }, { widget: null }, { widget: read({ css: '.a { color: red' }) }, { widget: read({ js: 'let c;' }), paused: true }]) {
      await s.give({ paused: false, ...broken }, REST);
      expect([s.frame() === first, waits()]).toEqual([true, true]);
    }
    await s.give({ paused: false }, REST);
    expect([s.frame() === first, waits(), s.own()!.widget.js]).toEqual([false, false, 'let c;']);
  });

  test('an error that only the browser finds in the code is said as well, until it is gone', async () => {
    const s = await setup();
    await s.settle(REST);
    const waits = (): boolean => s.text().includes(nl('workbench.proof.waits'));
    const { say } = await s.open(false);
    await say({ type: 'fault', kind: 'run', message: 'a is not defined' });
    expect(waits()).toBe(false);
    await say({ type: 'fault', kind: 'syntax', message: 'Unexpected identifier' });
    expect(waits()).toBe(true);
    await s.give({ widget: read({ js: 'let c;' }) }, REST);
    expect(waits()).toBe(false);
  });

  describe('code that only the browser finds an error in', () => {
    const waits = nl('workbench.proof.waits');
    /** One that ran, and after it one that cannot be read. */
    async function unread(js = 'const a = ;') {
      const s = await setup();
      await s.settle(REST);
      await (await s.open()).say({ type: 'call', id: 1, method: 'getDevice', args: ['nothing'] });
      const first = s.frame();
      await s.give({ widget: read({ js }) }, REST);
      expect([s.frame() === first, s.own()!.widget.js]).toEqual([false, js]);
      const second = await s.open(false);
      await second.say({ type: 'fault', kind: 'syntax', message: 'Unexpected token' });
      return { ...s, second };
    }

    test('gives way to the one before, which says nothing of the work of now', async () => {
      const s = await unread();
      expect([s.own()!.widget.js, s.second.frame.isConnected, s.text().includes(waits)]).toEqual([read().js, false, true]);
      const told = { fault: [{ fault: { kind: 'syntax', message: 'Unexpected token', line: null, column: null } }], ready: [{ ready: null }, { ready: true }, { ready: null }] };
      expect([s.told.fault, s.told.ready]).toEqual([told.fault, told.ready]);
      const { say } = await s.open();
      await say({ type: 'fault', kind: 'run', message: 'of before' });
      expect([s.told.fault, s.told.ready]).toEqual([told.fault, told.ready]);
      // it is no error of the widget that it says nothing after this
      await s.settle(11_000);
      expect([s.told.ready, s.text().includes(waits)]).toEqual([told.ready, true]);

      // the code of before is work of now again once it stands there again
      await s.give({ widget: read() }, REST);
      expect([s.text().includes(waits), s.told.ready.at(-1)]).toEqual([false, { ready: null }]);
      await s.open();
      expect(s.told.ready.at(-1)).toEqual({ ready: true });
    });

    test('is not started again as long as it is the same, whatever else is changed', async () => {
      const s = await unread();
      const back = s.frame();
      await s.give({ widget: read({ js: 'const a = (;' }) }, REST);
      await s.give({ widget: read({ js: 'const a = ;' }) }, REST);
      expect([s.frame() === back, s.text().includes(waits)]).toEqual([true, true]);
      await s.give({ widget: read({ js: 'const a = ;', css: '.kaart { color: blue }' }) }, REST);
      expect([s.frame() === back, s.text().includes(waits)]).toEqual([true, true]);
      // who asks for a start gets the one that works, and the reason stays
      await s.press(nl('workbench.proof.restart'));
      expect([s.frame() === back, s.own()!.widget.js, s.text().includes(waits)]).toEqual([false, read().js, true]);
      await s.give({ widget: read({ js: 'const a = 2;' }) }, REST);
      expect([s.own()!.widget.js, s.text().includes(waits)]).toEqual(['const a = 2;', false]);
      // what was told of it is over by then, so it is found again
      await s.give({ widget: read({ js: 'const a = ;' }) }, REST);
      expect(s.own()!.widget.js).toBe('const a = ;');
    });

    test('leaves nothing when there was none before, and never goes round', async () => {
      const s = await setup({ widget: read({ js: 'const a = ;' }) });
      await s.settle(REST);
      await (await s.open(false)).say({ type: 'fault', kind: 'syntax', message: 'Unexpected token' });
      expect([s.tile(), s.text().includes(waits), s.button(nl('workbench.proof.start'))!.hasAttribute('disabled')]).toEqual([null, true, true]);

      const other = await unread();
      await (await other.open(false)).say({ type: 'fault', kind: 'syntax', message: 'made up' });
      expect([other.tile(), other.text().includes(waits)]).toEqual([null, true]);
    });
  });

  test('that it waits is still said when the one before is started again', async () => {
    const s = await setup();
    await s.settle(REST);
    const first = s.frame();
    await s.give({ paused: true }, REST);
    await s.press(nl('workbench.proof.restart'));
    expect([s.frame() === first, s.text().includes(nl('workbench.proof.waits'))]).toEqual([false, true]);
  });

  test('a widget that hung the page starts only after somebody asked for it', async () => {
    const key = 'proof:card';
    window.sessionStorage.setItem(STARTING_KEY, JSON.stringify([key, 'tile-1']));
    const s = await setup();
    await s.settle(REST);
    expect([s.frame(), s.text().includes(nl('workbench.proof.stopped'))]).toEqual([null, true]);
    await s.give({ widget: read({ js: 'let b = 2;' }) }, REST);
    expect(s.frame()).toBeNull();

    await s.press(nl('workbench.proof.start'));
    expect([s.frame() !== null, s.text().includes(nl('workbench.proof.stopped'))]).toEqual([true, false]);
    // while it starts it is on the list, by a name that no tile has
    expect(JSON.parse(window.sessionStorage.getItem(STARTING_KEY)!)).toEqual(['tile-1', key]);
    await s.give({ widget: read({ js: 'let b = 3;' }) }, REST);
    expect(s.own()!.widget.js).toBe('let b = 3;');
    const { say, of } = await s.open();
    // one that is ready can still hang the page: only once it ran for a while it is off the list
    expect(JSON.parse(window.sessionStorage.getItem(STARTING_KEY)!)).toEqual(['tile-1', key]);
    for (let time = 0; time < 3; time += 1) {
      await vi.advanceTimersByTimeAsync(5_000);
      await say({ type: 'pong', n: of('ping').at(-1)!['n'] });
    }
    expect(JSON.parse(window.sessionStorage.getItem(STARTING_KEY)!)).toEqual(['tile-1']);
  });

  test('the same code that hung the page does not start by itself under another name', async () => {
    window.sessionStorage.setItem(STARTING_KEY, JSON.stringify(['proof:card']));
    const s = await setup();
    await s.settle(REST);
    // a name that is being typed is none for a moment
    await s.give({ widget: null });
    await s.give({ widget: read({ id: 'card-2' }) }, REST);
    expect([s.frame(), s.text().includes(nl('workbench.proof.stopped'))]).toEqual([null, true]);
    // other work may
    await s.give({ widget: read({ id: 'other-card', js: 'let b = 2;' }) }, REST);
    expect([s.frame() !== null, s.text().includes(nl('workbench.proof.stopped'))]).toEqual([true, false]);
  });

  test('it says whether the widget became ready, and what went wrong in it', async () => {
    const s = await setup();
    await s.settle(REST);
    const first = await s.open(false);
    expect(s.told.ready).toEqual([{ ready: null }]);
    await first.say({ type: 'fault', kind: 'run', message: 'a is not defined', line: 2, column: 4 });
    expect(s.told.fault).toEqual([{ fault: { kind: 'run', message: 'a is not defined', line: 2, column: 4 } }]);
    await first.say({ type: 'ready' });
    expect(s.told.ready).toEqual([{ ready: null }, { ready: true }]);

    await s.press(nl('workbench.proof.restart'));
    await s.open(false);
    await s.settle(11_000);
    expect(s.told.ready.slice(2)).toEqual([{ ready: null }, { ready: false }]);
  });

  test('where own widgets are off nothing starts', async () => {
    const s = await setup({}, house({ widgets: { safe: () => true } }));
    await s.settle(REST * 2);
    expect([s.tile(), s.text().includes(nl('workbench.proof.off')), s.button(nl('workbench.proof.start'))]).toEqual([null, true, undefined]);
  });

  test('one of somebody else does not start on a screen where those are held', async () => {
    const s = await setup({ from: 'other' }, house({ widgets: { held: () => true } }));
    await s.settle(REST);
    expect([s.tile() !== null, s.frame()]).toEqual([true, null]);
  });

  test('closed, the frame is gone and so is the house that was made up', async () => {
    const before = vi.getTimerCount();
    const s = await setup();
    await s.settle(REST);
    const { store } = s.tile()!.ctx;
    const [frame, lamp] = [s.frame()!, s.tile()!.spec.settings['lamp'] as string];
    const heard = vi.fn();
    store.subscribeDevice(lamp, heard);
    s.tile()!.ctx.actions.setCapability(lamp, 'onoff', store.getDevice(lamp)!.capabilities['onoff']!.value !== true);
    await s.settle();
    expect(heard).toHaveBeenCalled();
    heard.mockClear();
    s.element.remove();
    s.tile()?.ctx.actions.setCapability(lamp, 'onoff', store.getDevice(lamp)!.capabilities['onoff']!.value !== true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect([frame.isConnected, s.tile(), heard.mock.calls.length, vi.getTimerCount()]).toEqual([false, null, 0, before]);
    // and opened again it starts again
    document.body.append(s.element);
    await s.settle(REST);
    expect(s.frame()).not.toBeNull();
  });

  test('a change that was on its way while it closed starts nothing until it is opened again', async () => {
    const before = vi.getTimerCount();
    const s = await setup();
    await s.settle(REST);
    s.element.widget = read({ js: 'const a = 2;' });
    s.element.remove();
    await vi.advanceTimersByTimeAsync(REST);
    expect([s.tile() === null, vi.getTimerCount()]).toEqual([true, before]);
    document.body.append(s.element);
    await s.settle(REST);
    expect([s.own()!.widget.js, s.frame() !== null]).toEqual(['const a = 2;', true]);
  });
});

describe('how large', () => {
  test('every size there is to look at; what the file does not have is off, with why', async () => {
    const s = await setup();
    expect(s.group(groups.size).options().map(({ id }) => id)).toEqual(['1x1', '2x1', '2x2', '4x2', '4x3', 'panel', 'full']);
    expect(s.group(groups.size).off()).toEqual(['4x2', '4x3', 'panel', 'full']);
    expect(s.text()).toContain(nl('workbench.proof.sizesNot', { sizes: '4×2, 4×3, Paneel, Heel dashboard' }));
    await s.give({ widget: read({ sizes: { ...WHOLE, full: false } }) });
    expect([s.group(groups.size).off(), s.text().includes(`Heel dashboard: ${nl('workbench.proof.sizeNot')}`)]).toEqual([['full'], true]);
  });

  test('another size is no new start, and a new start keeps the size', async () => {
    const s = await setup({ widget: read({ sizes: WHOLE }) });
    await s.settle(REST);
    const first = s.frame();
    await s.group(groups.size).choose('4x3');
    expect([s.frame() === first, s.tile()!.spec, s.own()!.cols, s.own()!.rows]).toEqual([true, expect.objectContaining({ cols: 4, rows: 3 }), 4, 3]);
    await s.group(groups.size).choose('panel');
    expect([s.frame() === first, s.tile()!.panel, s.tile()!.full]).toEqual([true, true, false]);
    await s.group(groups.size).choose('2x2');
    await s.press(nl('workbench.proof.restart'));
    expect([s.frame() === first, s.group(groups.size).value(), s.own()!.rows, s.tile()!.panel]).toEqual([false, '2x2', 2, false]);
    // and gives it up when the file no longer has it
    await s.give({ widget: read({ sizes: { cols: [1, 1], rows: [1, 1], panel: false, full: false } }) }, REST);
    expect([s.group(groups.size).value(), s.own()!.cols, s.own()!.rows]).toEqual(['1x1', 1, 1]);
  });

  test('a whole dashboard is drawn as large as the window and shown smaller, with the real button in its corner', async () => {
    const s = await setup({ look: LOOK, widget: read({ sizes: WHOLE }) });
    await s.settle(REST);
    handDown(s.element);
    const first = s.frame();
    const stage = inside<HTMLElement>(s.element, '.stage');
    Object.defineProperty(stage, 'clientWidth', { configurable: true, value: window.innerWidth / 2 });
    await s.group(groups.size).choose('full');
    window.dispatchEvent(new Event('resize'));
    await s.settle();
    const screen = inside<HTMLElement>(s.element, '.screen');
    expect(['--_w', '--_h', '--_scale'].map((name) => stage.style.getPropertyValue(name))).toEqual([`${window.innerWidth}px`, `${window.innerHeight}px`, '0.5']);
    expect([s.frame() === first, s.tile()!.full, s.tile()!.panel]).toEqual([true, true, true]);
    const corner = screen.querySelector('mh-corner-button')!;
    expect(corner.closest('[inert]')).not.toBeNull();
    const insets = s.own()!.insets as WidgetInsets;
    const size = (name: string): number => Number.parseFloat(computeLook(LOOK.style, LOOK, false)[name]!);
    expect(insets).toEqual({ top: 0, right: 0, bottom: 0, left: 0, corner: { at: 'br', size: size('--corner-button-size') + 2 * size('--corner-button-gap') } });
    expect(screen.querySelector('mh-full-alarm')).toBeNull();
  });

  test('the shapes and icons of the theme go along, and on a phone a tile is half as wide as the dashboard or as wide', async () => {
    const at = house();
    at.real.style = { iconFiles: {}, shape: null, ownLetters: true };
    const s = await setup({ look: { ...LOOK, density: 'phone' }, widget: read({ sizes: WHOLE }) }, at);
    await s.settle(REST);
    expect([s.tile()!.ctx.style, s.tile()!.density]).toEqual([at.real.style, 'phone']);
    const cell = () => { const { cols, of } = inside<HTMLElement>(s.element, '.cell').dataset; return [cols, of]; };
    expect(cell()).toEqual(['1', '2']);
    await s.group(groups.size).choose('4x2');
    expect(cell()).toEqual(['2', '2']);
  });

  test('with an alarm over it, it has that much less room', async () => {
    const s = await setup({ look: LOOK, widget: read({ sizes: WHOLE }) });
    await s.settle(REST);
    handDown(s.element);
    const alarm = () => s.root.querySelector('mh-switch');
    expect(alarm()).toBeNull();
    await s.group(groups.size).choose('full');
    const ring = Number.parseFloat(computeLook(LOOK.style, LOOK, false)['--full-alarm-ring-width']!);
    const stage = inside<HTMLElement>(s.element, '.stage');
    Object.defineProperty(stage, 'clientWidth', { configurable: true, value: window.innerWidth / 2 });
    window.dispatchEvent(new Event('resize'));
    inside<HTMLElement>(s.element, '.screen').getBoundingClientRect = () => new DOMRect(0, 40, 0, 0);
    alarm()!.dispatchEvent(new CustomEvent('change', { detail: { checked: true }, bubbles: true, composed: true }));
    await s.settle();
    const layer = inside<HTMLElement & { alarms: unknown[] }>(s.element, 'mh-full-alarm');
    expect([layer.alarms.length, layer.closest('[inert]') !== null]).toEqual([1, true]);
    expect(inside<HTMLElement>(s.element, '.ground').classList.contains('ringed')).toBe(true);
    // measured on the screen, where the picture is half as large and begins at 40
    layer.dispatchEvent(new CustomEvent('strip-height', { detail: { px: 80 }, bubbles: true, composed: true }));
    await s.settle();
    expect(s.own()!.insets!.top).toBe(80 - ring);
    // scrolled away it is as large as it was
    inside<HTMLElement>(s.element, '.screen').getBoundingClientRect = () => new DOMRect(0, -160, 0, 0);
    layer.dispatchEvent(new CustomEvent('strip-height', { detail: { px: -120 }, bubbles: true, composed: true }));
    await s.settle();
    expect(s.own()!.insets!.top).toBe(80 - ring);
    alarm()!.dispatchEvent(new CustomEvent('change', { detail: { checked: false }, bubbles: true, composed: true }));
    await s.settle();
    expect([s.own()!.insets!.top, s.root.querySelector('mh-full-alarm')]).toEqual([0, null]);
    expect(inside<HTMLElement>(s.element, '.ground').classList.contains('ringed')).toBe(false);
  });
});

test('light and dark are of the trial alone, with the style and the colour of now', async () => {
  const s = await setup({ look: LOOK });
  await s.settle(REST);
  const { of, frame } = await s.open();
  const plane = inside<HTMLElement>(s.element, '.screen');
  const shows = (mode: 'light' | 'dark', look = LOOK): boolean => Object.entries(computeLook(look.style, { ...look, mode }, false)).every(([name, value]) => plane.style.getPropertyValue(name) === value.trim());
  const modeOf = (message: Message | undefined) => (message?.['theme'] as { mode?: unknown }).mode;
  expect([s.group(groups.look).value(), shows('light'), modeOf(of('load')[0])]).toEqual(['light', true, 'light']);

  await s.group(groups.look).choose('dark');
  expect([shows('dark'), modeOf(of('theme').at(-1)), s.frame() === frame]).toEqual([true, 'dark', true]);
  expect([document.documentElement.style.length, document.documentElement.dataset['mode']]).toEqual([0, undefined]);

  // another colour of the dashboard goes along, and what was chosen here stays
  await s.give({ look: { ...LOOK, seed: '#8a3b2a' } });
  expect([shows('dark', { ...LOOK, seed: '#8a3b2a' }), s.group(groups.look).value()]).toEqual([true, 'dark']);
});

test('what its settings hold is chosen for it, and can be changed with the fields of the window for that, but is not kept', async () => {
  const s = await setup();
  await s.settle(REST);
  const { settings } = s.tile()!.spec;
  const guessed = s.tile()!.ctx.store.getDevice(settings['lamp'] as string)!;
  expect(guessed).toBeDefined();
  const fields = inside<HTMLElement>(s.element, 'mh-proof-fields');
  const sheets = deepAll(s.root, 'mh-sheet');
  expect([renderedText(fields).includes('Lamp'), sheets.length]).toEqual([true, 0]);

  const other = Object.values(s.tile()!.ctx.store.getSnapshot()!.devices).find(({ id }) => id !== guessed.id)!;
  const frame = s.frame();
  const list = inside<HTMLElement>(fields, 'mh-radio-list');
  list.dispatchEvent(new CustomEvent('change', { detail: { value: other.id }, bubbles: true, composed: true }));
  await s.settle();
  expect([s.tile()!.spec.settings['lamp'], s.frame() === frame]).toEqual([other.id, false]);

  // what is typed waits for the end of it
  const typed = s.frame();
  const title = inside<HTMLElement>(fields, 'mh-text-field');
  title.dispatchEvent(new CustomEvent('input', { detail: { value: 'Woonk' }, bubbles: true, composed: true }));
  await s.settle(REST - 1);
  expect(s.frame()).toBe(typed);
  await s.settle(1);
  expect([s.tile()!.spec.settings['title'], s.tile()!.spec.settings['lamp']]).toEqual(['Woonk', other.id]);

  // and stays for the next start, but not in the other house
  await s.give({ widget: read({ js: 'let b;' }) }, REST);
  expect(s.tile()!.spec.settings).toEqual({ lamp: other.id, title: 'Woonk' });
  await s.group(groups.house).choose('mine');
  expect(s.tile()!.spec.settings).toEqual({ lamp: 'my-lamp' });
});

test('what is chosen for one widget is not for the next, also when their settings have the same name', async () => {
  const s = await setup();
  await s.settle(REST);
  const type = async (value: string): Promise<void> => {
    inside<HTMLElement>(inside<HTMLElement>(s.element, 'mh-proof-fields'), 'mh-text-field').dispatchEvent(new CustomEvent('input', { detail: { value }, bubbles: true, composed: true }));
    await s.settle(REST);
  };
  const title = (): unknown => s.tile()!.spec.settings['title'];
  const own = title();
  await type('Van de eerste');
  expect(title()).toBe('Van de eerste');
  await s.give({ widget: read({ id: 'other-card' }), from: 'other' }, REST);
  expect([s.tile()!.spec.widget, title()]).toEqual(['own:other-card', own]);
  // what is changed at one that still runs while other work is open is of that one
  await s.give({ widget: read({ id: 'third-card', js: 'let b = (2;' }) }, REST);
  await type('Van de tweede');
  await s.give({ widget: read({ id: 'third-card' }) }, REST);
  expect([s.tile()!.spec.widget, title()]).toEqual(['own:third-card', own]);
  await s.give({ widget: read(), from: 'house' }, REST);
  expect(title()).toBe('Van de eerste');
});

test('a file is chosen out of those of the example house, and out of the real ones only in the own house', async () => {
  const s = await setup({ widget: read({ permissions: ['assets'], settings: [{ id: 'photo', type: 'asset', title: 'Foto' }] }) });
  await s.settle(REST);
  const asked = vi.fn((event: Event) => event.preventDefault());
  s.element.addEventListener('pick-file', asked);
  const pick = async (): Promise<unknown> => {
    const done = vi.fn();
    inside<HTMLElement>(s.element, 'mh-proof-fields').dispatchEvent(new CustomEvent('pick-file', { detail: { kind: 'photo', done }, bubbles: true, composed: true, cancelable: true }));
    await s.settle();
    return done.mock.calls[0]?.[0];
  };
  expect([await pick(), asked.mock.calls.length]).toEqual(['asset:voorbeeldfoto', 0]);
  await s.group(groups.house).choose('mine');
  expect([await pick(), asked.mock.calls.length]).toEqual([undefined, 1]);
});

describe('the log', () => {
  const rows = (root: ShadowRoot): string[] => [...root.querySelectorAll('.log li')].map((row) => row.textContent!.replace(/\s+/g, ' ').trim());

  test('says to the second what the widget did, until it is cleared', async () => {
    const s = await setup();
    await s.settle(REST);
    expect(s.text()).toContain(nl('workbench.log.none'));
    const { say } = await s.open();
    expect(rows(s.root)).toEqual(['19:41:12 klaar na 0 ms · 0 kamers, 1 apparaat']);
    await say({ type: 'call', id: 1, method: 'getDevice', args: ['nothing'] });
    expect(rows(s.root).at(-1)).toMatch(/^19:41:12 getDevice\(.*\) · /);
    // what was said stays as it was, also after another start
    await s.give({ widget: read({ settings: [] }) }, REST);
    expect(rows(s.root)[0]).toContain('klaar na 0 ms · 0 kamers, 1 apparaat');
    await s.press(nl('workbench.log.clear'));
    expect([rows(s.root), s.text().includes(nl('workbench.log.none'))]).toEqual([[], true]);
  });

  test('counts rooms and devices in words that fit the number', () => {
    const line = (language: 'nl' | 'en', rooms: number, devices: number): string => {
      const element = document.createElement('mh-widget-proof') as unknown as { t: unknown; lineOf(line: unknown): string };
      element.t = createTranslate(language);
      return element.lineOf({ kind: 'ready', at: 0, ms: 12.4, rooms, devices });
    };
    expect([line('nl', 1, 6), line('nl', 2, 1), line('nl', 0, 0)]).toEqual(['klaar na 12 ms · 1 kamer, 6 apparaten', 'klaar na 12 ms · 2 kamers, 1 apparaat', 'klaar na 12 ms · 0 kamers, 0 apparaten']);
    expect([line('en', 1, 6), line('en', 2, 1)]).toEqual(['ready after 12 ms · 1 room, 6 devices', 'ready after 12 ms · 2 rooms, 1 device']);
  });

  test('calls a question by the name the maker wrote, also where the frame has a shorter one', async () => {
    const s = await setup();
    await s.settle(REST);
    const { say } = await s.open();
    const asked = async (method: string, ...args: unknown[]): Promise<string> => {
      await say({ type: 'call', id: 1, method, args });
      return / ([\w.]+)\(/.exec(rows(s.root).at(-1)!)![1]!;
    };
    expect([
      await asked('weather'), await asked('energy', 'day'), await asked('history', 'nothing', 'onoff', 'lastHour'), await asked('zones'), await asked('zones', 'r1'), await asked('asset', 'photo'),
      await asked('setCapabilityValue', 'nothing', 'onoff', true), await asked('startFlow', 'nothing'), await asked('openDevice', 'nothing'),
    ]).toEqual(['weather.get', 'energy.get', 'history.get', 'zones.list', 'zones.get', 'assets.get', 'devices.setCapabilityValue', 'flows.start', 'openDevice']);
  });

  test('who clears it stays there: the button goes with the lines', async () => {
    const s = await setup();
    await s.settle(REST);
    await s.open();
    const clear = s.button(nl('workbench.log.clear'))!;
    clear.focus();
    expect(s.root.activeElement).toBe(clear);
    await s.press(nl('workbench.log.clear'));
    expect([s.root.activeElement?.localName, s.root.activeElement?.textContent]).toEqual(['h3', nl('workbench.log')]);
  });

  test('a refusal means something else in each of the houses', async () => {
    const s = await setup();
    await s.settle(REST);
    const ask = async (): Promise<string> => {
      const { say } = await s.open();
      await say({ type: 'call', id: 1, method: 'setCapabilityValue', args: ['not-mine', 'onoff', true] });
      return rows(s.root).at(-1)!;
    };
    expect(await ask()).toContain(nl('workbench.log.refusedExample'));
    await s.group(groups.house).choose('mine');
    expect(await ask()).toContain(nl('workbench.log.refused'));
  });

  test('has two hundred lines and no more', async () => {
    const s = await setup();
    await s.settle(REST);
    const { say } = await s.open();
    for (let id = 1; id <= 230; id += 1) {
      void say({ type: 'call', id, method: 'getDevice', args: [`d${id}`] });
      vi.setSystemTime(Date.now() + 1000);
    }
    await s.settle();
    expect([rows(s.root).length, rows(s.root).at(-1)!.includes('d230')]).toEqual([200, true]);
  });
});

test('what the widget wants is said in the words of the window that adds one', async () => {
  for (const { widget } of STARTERS) {
    document.body.replaceChildren();
    const s = await setup({ widget });
    const { wants, never, badges } = describePermissions(widget, nl);
    const card = inside<HTMLElement>(s.element, '.wants-card');
    expect([...card.querySelectorAll('.badge')].map((one) => one.textContent!.trim())).toEqual(badges.map(({ text }) => text));
    const lines = [...card.querySelectorAll('.wants li')];
    expect(lines.map((line) => line.textContent!.replace(/\s+/g, ' ').trim())).toEqual([...wants.map(({ text, help }) => `${text}${help}`), ...never.map((text) => `${nl('ownWidgets.wants.no')} ${text}`)]);
    expect(lines.map((line) => line.classList.contains('marked'))).toEqual([...wants.map(({ marked }) => marked === true), ...never.map(() => false)]);
  }
  const s = await setup({ widget: null });
  expect(s.text()).toContain(nl('workbench.wantsNot'));
});

describe('pointing at a piece', () => {
  const TEMP = { type: 'pointed', tag: 'span', id: '', classes: ['temp'], parents: [{ tag: 'h3', classes: [] }, { tag: 'div', classes: ['kaart'] }], rect: { x: 10, y: 20, width: 40, height: 16 }, at: [0, 0, 0], rules: ['.temp'] };
  async function pointing(scale = 1) {
    const s = await setup({ widget: read({ sizes: WHOLE }) });
    await s.settle(REST);
    if (scale !== 1) {
      Object.defineProperty(inside<HTMLElement>(s.element, '.stage'), 'clientWidth', { configurable: true, value: window.innerWidth * scale });
      await s.group(groups.size).choose('full');
      window.dispatchEvent(new Event('resize'));
      await s.settle();
    }
    Object.defineProperty(s.frame()!, 'clientWidth', { configurable: true, value: 300 });
    Object.defineProperty(s.frame()!, 'clientHeight', { configurable: true, value: 200 });
    const at = await s.open();
    inside<HTMLElement>(s.element, '.holder').getBoundingClientRect = () => new DOMRect(100, 50, 600, 400);
    at.frame.getBoundingClientRect = () => new DOMRect(112, 66, 300 * scale, 200 * scale);
    await s.press(nl('pointAt.start'));
    const plane = inside<HTMLElement & { rect: unknown; label: string; detail: string }>(s.element, 'mh-point-at');
    const say = async (type: string, detail?: unknown): Promise<void> => { plane.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); await s.settle(); };
    return { ...s, ...at, plane, act: say };
  }

  test('a tap asks the frame what is there, and says where that stands in the code', async () => {
    const s = await pointing();
    await s.act('point', { x: 32, y: 46 });
    expect(s.of('point').at(-1)).toEqual(expect.objectContaining({ x: 20, y: 30 }));
    await s.say(TEMP);
    expect(s.plane.label).toBe('span.temp in .kaart › h3');
    expect(s.plane.detail).toBe(nl('pointAt.lines', { where: nl('pointAt.and', { first: 'JS 3, HTML 2', last: 'CSS 3' }) }));
    expect(s.plane.rect).toEqual({ x: 22, y: 36, width: 40, height: 16 });
    await s.act('move', { to: 'next' });
    expect(s.of('point').at(-1)).toEqual(expect.objectContaining({ move: 'next' }));
    await s.act('choose');
    expect(s.told.go).toEqual([{ part: 'js', line: 3 }]);
  });

  test('also where the dashboard is drawn smaller', async () => {
    const s = await pointing(0.5);
    await s.act('point', { x: 32, y: 46 });
    expect(s.of('point').at(-1)).toEqual(expect.objectContaining({ x: 40, y: 60 }));
    await s.say(TEMP);
    expect(s.plane.rect).toEqual({ x: 17, y: 26, width: 20, height: 8 });
  });

  test('what stands nowhere in the code leads nowhere', async () => {
    const s = await pointing();
    await s.act('point', { x: 32, y: 46 });
    await s.say({ ...TEMP, tag: 'em', classes: ['made'], parents: [], at: [], rules: [] });
    expect(s.plane.detail).toBe(nl('pointAt.nowhere'));
    await s.act('choose');
    expect(s.told.go).toEqual([]);
  });

  test('the lines are those of the code of now, also while the widget of before still runs', async () => {
    const s = await pointing();
    const js = `// a\n// b\n// c\n// d\n${read().js}`;
    await s.give({ widget: read({ sizes: WHOLE, js: `${js}\n(`, css: `\n${read().css}` }) }, REST);
    await s.act('point', { x: 32, y: 46 });
    await s.say(TEMP);
    expect(s.plane.detail).toBe(nl('pointAt.lines', { where: nl('pointAt.and', { first: 'JS 7, HTML 2', last: 'CSS 4' }) }));
    await s.act('choose');
    expect(s.told.go).toEqual([{ part: 'js', line: 7 }]);
    // a file that cannot be read for a moment still has the code it had
    await s.give({ widget: null });
    expect(s.plane.detail).toContain('JS 7');
    // and other work has none of it
    await s.give({ widget: read({ id: 'other-card', js: `${js}\n(` }) }, REST);
    expect([s.plane.label, s.plane.detail]).toEqual(['span.temp in .kaart › h3', nl('pointAt.nowhere')]);
    await s.act('choose');
    expect(s.told.go.length).toBe(1);
  });

  test('it stops with the focus back where it was asked for, and with another start', async () => {
    const s = await pointing();
    await s.act('stop');
    expect([s.root.querySelector('mh-point-at'), s.of('point').at(-1)]).toEqual([null, expect.objectContaining({ off: true })]);
    expect(s.root.activeElement).toBe(s.button(nl('pointAt.start')));
    await s.press(nl('pointAt.start'));
    expect(s.button(nl('pointAt.stop'))).toBeDefined();
    await s.press(nl('workbench.proof.restart'));
    expect(s.root.querySelector('mh-point-at')).toBeNull();
  });
});

describe('nothing of it reaches the dashboard', () => {
  const NAMES = /new CustomEvent(?:<[^(]*>)?\('([\w-]+)'/g;
  const saidIn = (path: string): string[] => [...readFileSync(path, 'utf8').matchAll(NAMES)].map(([, name]) => name!);
  // the fields are drawn without the window they stand in elsewhere
  const parts = (path: string): string[] => [...readFileSync(path, 'utf8').matchAll(/'\.\.\/parts\/([\w-]+)'/g)].map(([, name]) => name!).filter((name) => name !== 'sheet');

  test('every word of a tile stops at its edge', async () => {
    const words = new Set([
      ...readdirSync('src/ui/tiles').filter((name) => name.endsWith('.ts')).flatMap((name) => saidIn(join('src/ui/tiles', name))),
      ...['ask-danger', 'corner-button', 'full-alarm', 'point-at', ...parts('src/ui/panels/widget-panel.ts'), ...parts('src/ui/panels/widget-proof.ts')].flatMap((name) => saidIn(`src/ui/parts/${name}.ts`)), ...saidIn('src/ui/panels/widget-panel.ts'),
    ]);
    expect([...words].filter((name) => !(PROOF_RIM as readonly string[]).includes(name))).toEqual([]);
    expect(words.size).toBeGreaterThan(15);

    const s = await setup();
    await s.settle(REST);
    const heard = vi.fn();
    for (const name of PROOF_RIM) for (const outside of [s.element, document.body]) outside.addEventListener(name, heard);
    for (const from of [s.own()!, s.tile()!, inside(s.element, 'mh-proof-fields')]) {
      for (const name of PROOF_RIM) from.dispatchEvent(new CustomEvent(name, { detail: { px: 1, patch: {} }, bubbles: true, composed: true }));
    }
    await s.settle();
    expect(heard).not.toHaveBeenCalled();
  });

  test('Enter in one of its fields gives nothing in', async () => {
    const s = await setup();
    await s.settle(REST);
    const given = record(document.body, 'submit');
    key(inside(inside<HTMLElement>(inside<HTMLElement>(s.element, 'mh-proof-fields'), 'mh-text-field'), 'input'), 'Enter');
    await s.settle();
    expect(given).toEqual([]);
  });

  test('its own choices are nobody else’s, and a key goes on', async () => {
    const s = await setup();
    await s.settle(REST);
    const outside = ['change', 'input', 'toggle'].map((type) => record(document.body, type));
    await s.group(groups.size).choose('2x2');
    await s.group(groups.look).choose('dark');
    inside(s.element, 'mh-proof-fields').shadowRoot!.querySelector('mh-text-field')!.dispatchEvent(new CustomEvent('input', { detail: { value: 'x' }, bubbles: true, composed: true }));
    await s.settle();
    expect(outside).toEqual([[], [], []]);
    const keys = record(document.body, 'keydown');
    key(s.button(nl('workbench.proof.restart'))!, 'Escape');
    expect(keys.length).toBe(1);
  });

  test('the actions of the real house are never asked for anything', async () => {
    const s = await setup();
    await s.settle(REST);
    for (const where of ['example', 'mine']) {
      if (where === 'mine') await s.group(groups.house).choose('mine');
      const { say } = await s.open();
      const lamp = s.tile()!.spec.settings['lamp'];
      for (const [id, method, args] of [[1, 'setCapabilityValue', [lamp, 'onoff', true]], [2, 'openDevice', [lamp]]] as const) await say({ type: 'call', id, method, args });
    }
    for (const action of Object.values(s.actions)) expect(action).not.toHaveBeenCalled();
  });
});

describe('a widget that draws tiles', () => {
  const ring = (kinds: string[] = ['climate'], over: Message = {}): WidgetFile => read({ permissions: [], settings: [], draws: { kinds }, js: "Homey.on('tile', show);", ...over });
  type Tile = HTMLElement & { spec: Record<string, unknown>; ctx: UiContext; density: string; wide: boolean; updateComplete: Promise<unknown> };
  let watched: ReturnType<typeof watching>;
  beforeEach(() => { watched = watching(); vi.stubGlobal('requestAnimationFrame', (fn: () => void) => setTimeout(fn, 16)); });

  /** The trial of it, with the tile that it draws and its frame as soon as that is in view. */
  async function drawn(widget = ring(), props: Partial<MhWidgetProof> = {}, at = house()) {
    await loadDrawing();
    const s = await setup({ widget, ...props }, at);
    const tile = (): Tile => s.root.querySelector<Tile>('.cell > *')!;
    const inTile = () => tile().shadowRoot!.querySelector('mh-tile-widget');
    const rest = async (): Promise<void> => {
      for (let turn = 0; turn < 5; turn += 1) { await s.settle(); await tile()?.updateComplete; }
    };
    await s.settle(REST);
    await rest();
    // a page of a test lays nothing out
    const face = tile().shadowRoot!.querySelector<HTMLElement>('.tile')!;
    for (const [name, value] of Object.entries({ offsetWidth: 200, offsetHeight: 90, clientWidth: 200, clientHeight: 90 })) Object.defineProperty(face, name, { configurable: true, value });
    face.getBoundingClientRect = () => new DOMRect(0, 0, 200, 90);
    watched.size(face, 200, 90);
    await rest();
    const see = async (): Promise<ReturnType<typeof frameIn>> => {
      watched.see(inTile()!, true);
      await rest();
      const found = frameIn(inTile()!.shadowRoot!.querySelector('iframe')!);
      await found.start();
      await vi.advanceTimersByTimeAsync(40);
      await rest();
      return found;
    };
    return { ...s, tile, inTile, rest, see };
  }

  test('is tried out on a real tile of the example house, as large as was asked', async () => {
    const s = await drawn();
    expect(s.tile().localName).toBe('mh-climate-tile');
    expect(s.tile().spec).toMatchObject({ kind: 'climate', cols: 1, rows: 1, size: 'single' });
    const at = await s.see();
    expect(at.of('load')[0]).toMatchObject({ tile: { kind: 'climate' }, visible: true });
    expect(s.tile().shadowRoot!.querySelector('.widget-face:not(.away)')).not.toBeNull();
    expect(s.told.ready.at(-1)).toEqual({ ready: true });
    expect(s.text()).toContain('1 apparaat');
    await s.group(groups.size).choose('2x2');
    await s.rest();
    expect(s.tile().spec).toMatchObject({ cols: 2, rows: 2, size: 'wide' });
    expect(s.group(groups.size).options().map(({ id }) => id)).toEqual(['1x1', '2x1', '2x2', '4x2', '4x3']);
    // the same frame goes on
    expect(s.inTile()!.shadowRoot!.querySelector('iframe')).toBe(at.frame);
  });

  test('nothing that is done with the tile does anything, or is heard outside', async () => {
    const s = await drawn(ring(['guard']));
    expect(s.tile().localName).toBe('mh-guard-tile');
    const lock = (): unknown => s.tile().ctx.store.getDevice(s.tile().spec['deviceId'] as string)!.capabilities['locked']!.value;
    expect(lock()).toBe(true);
    const outside = [...PROOF_RIM].map((type) => record(document.body, type));
    const button = s.tile().shadowRoot!.querySelector<HTMLElement>('button')!;
    const down = (type: string): void => { button.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true, button: 0 })); };
    button.click();
    button.click();
    down('dblclick');
    key(button, 'Enter');
    down('pointerdown');
    await s.settle(1500);
    down('pointerup');
    down('contextmenu');
    await s.rest();
    expect(outside.flat()).toEqual([]);
    expect(lock()).toBe(true);
    expect(Object.keys(s.tile().spec)).not.toEqual(expect.arrayContaining(['tap']));
  });

  test('with an alarm the dashboard draws the tile, and the widget hears that it is not seen', async () => {
    const s = await drawn();
    await s.see();
    const turn = async (): Promise<void> => { inside<HTMLElement>([...s.root.querySelectorAll('mh-switch')].find((one) => one.label === nl('workbench.alarm'))!, '[role="switch"]').click(); await s.rest(); await s.settle(600); await s.rest(); };
    await turn();
    expect(s.tile().getAttribute('state')).toBe('danger');
    expect(s.tile().shadowRoot!.querySelector('.widget-face:not(.away)')).toBeNull();
    expect(s.text()).toContain('visibility: uit');
    await turn();
    expect(s.tile().shadowRoot!.querySelector('.widget-face:not(.away)')).not.toBeNull();
    expect(s.text()).toContain('visibility: aan');
  });

  test('where the dashboard has no alarm on a tile, there is no such switch', async () => {
    const s = await drawn(ring(['light']));
    expect(s.text()).not.toContain(nl('workbench.alarm'));
  });

  test('a piece of it can be pointed at', async () => {
    const s = await drawn();
    const at = await s.see();
    inside<HTMLElement>(s.element, '.holder').getBoundingClientRect = () => new DOMRect(100, 50, 600, 400);
    at.frame.getBoundingClientRect = () => new DOMRect(112, 66, 300, 200);
    await s.press(nl('pointAt.start'));
    inside<HTMLElement>(s.element, 'mh-point-at').dispatchEvent(new CustomEvent('point', { detail: { x: 32, y: 46 } }));
    await s.rest();
    expect(at.of('point').at(-1)).toEqual(expect.objectContaining({ x: 20, y: 30 }));
  });

  test('without such a tile there it cannot be tried out in the own house, and with one it can', async () => {
    const s = await drawn();
    expect(s.group(groups.house).off()).toEqual(['mine']);
    expect(s.text()).toContain(nl('workbench.proof.mineNoTile'));
    const socket = device({ id: 'my-socket', name: 'Stekker', deviceClass: 'socket', caps: [cap('onoff', { type: 'boolean', setable: true, value: true })] });
    const fake = fakeContext([socket], { route: 'local' });
    const other = await drawn(ring(['switch']), {}, { ...house(), ...fake, real: { ...house().real, store: fake.ctx.store } });
    expect(other.group(groups.house).off()).toEqual([]);
    await other.group(groups.house).choose('mine');
    await other.rest();
    expect(other.tile().spec).toMatchObject({ kind: 'switch', deviceId: 'my-socket' });
  });

  test('of more kinds one can be chosen', async () => {
    const s = await drawn(ring(['light', 'climate']));
    expect(s.tile().localName).toBe('mh-light-tile');
    await s.group(nl('workbench.draws')).choose('climate');
    await s.rest();
    expect(s.tile().localName).toBe('mh-climate-tile');
  });

  test('light and dark, and another file, reach it', async () => {
    const s = await drawn(ring(), { look: LOOK });
    const at = await s.see();
    await s.group(groups.look).choose('dark');
    await s.rest();
    expect(at.of('theme').at(-1)).toMatchObject({ theme: { mode: 'dark' } });
    await s.give({ widget: ring(['climate'], { css: 'p { color: blue }' }) }, REST);
    await s.rest();
    expect(s.told.ready.at(-1)).toEqual({ ready: null });
  });

  test('one that does not start is told so, and the dashboard draws the tile', async () => {
    const s = await drawn();
    watched.see(s.inTile()!, true);
    await s.rest();
    const at = frameIn(s.inTile()!.shadowRoot!.querySelector('iframe')!);
    at.say({ type: 'hello' });
    at.frame.dispatchEvent(new Event('load'));
    await s.settle(HOST_LIMITS.readyMs + 100);
    await s.rest();
    expect(s.told.ready.at(-1)).toEqual({ ready: false });
    expect(s.tile().shadowRoot!.querySelector('iframe')).toBeNull();
  });
});

test('the log has words for one', () => {
  expect([nl('workbench.log.points.one'), nl('workbench.log.points.other', { n: 3 }), nl('workbench.log.keys.one'), nl('workbench.log.keys.other', { n: 0 })]).toEqual(['1 punt', '3 punten', '1 sleutel', '0 sleutels']);
});
