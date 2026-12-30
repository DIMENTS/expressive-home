// @vitest-environment happy-dom
import { LitElement, html, type PropertyDeclarations } from 'lit';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { DeviceTileSpec, FlowTileSpec } from '../../../src/dashboard/types';
import type { UiContext } from '../../../src/ui/app/context';
import { tileView } from '../../../src/ui/model/tile-view';
import { DOUBLE_TAP_MS } from '../../../src/ui/parts/double-tap';
import { HOLD_GO_MS } from '../../../src/ui/parts/hold-button';
import { LONG_PRESS_MS } from '../../../src/ui/parts/long-press';
import { FLOW_FEEDBACK_MS, FlowPress, TilePress, type PressOwn } from '../../../src/ui/parts/tile-press';
import { cap, device } from '../../helpers/build';
import { inside, key } from '../../helpers/mount';
import { doGesture, OWN_TABLE, PRESS_GESTURES, PRESS_TABLE, pressContext, type PressCase } from '../../helpers/press-table';
import { fakeContext } from '../../helpers/ui-context';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

/** Something else than a tile that does what the tile of its device does: a button, with one beside it for more. */
class PressHost extends LitElement {
  static override properties: PropertyDeclarations = { ctx: { attribute: false }, spec: { attribute: false }, editing: { type: Boolean }, there: { state: true } };
  declare ctx: UiContext;
  declare spec: DeviceTileSpec;
  declare editing: boolean;
  /** Whether what is touched is there. */
  declare there: boolean;
  own: PressOwn | undefined;
  /** Asked for what a tap does while it still prepares its drawing. */
  early: (() => void) | null = null;
  private made: TilePress | undefined;

  constructor() {
    super();
    this.editing = false;
    this.there = true;
  }

  get press(): TilePress {
    return this.made ??= new TilePress(this, () => {
      const { ctx, spec, editing } = this;
      const of = ctx.store.getDevice(spec.deviceId);
      return { ctx, spec, device: of, view: tileView(spec, of, ctx.t), editing };
    }, this.own);
  }

  override connectedCallback(): void {
    void this.press;
    super.connectedCallback();
  }

  protected override willUpdate(): void {
    this.early?.();
  }

  protected override updated(): void {
    this.press.hold(this.shadowRoot!.querySelector('.box'));
  }

  protected override render() {
    if (!this.there) return html`<p></p>`;
    return html`<div class="box" role="button" tabindex="0" @click=${(event: MouseEvent) => this.press.tapped(event)} @keydown=${(event: KeyboardEvent) => this.press.onKey(event)}>
      <button class="more" @pointerdown=${(event: Event) => event.stopPropagation()} @click=${(event: Event) => { event.stopPropagation(); this.press.more(); }}></button>
    </div>`;
  }
}
customElements.define('press-host', PressHost);

class FlowHost extends LitElement {
  static override properties: PropertyDeclarations = { ctx: { attribute: false }, spec: { attribute: false }, editing: { type: Boolean } };
  declare ctx: UiContext;
  declare spec: FlowTileSpec;
  declare editing: boolean;
  readonly menu = vi.fn();
  readonly press = new FlowPress(this, () => ({ ctx: this.ctx, spec: this.spec, editing: this.editing }), { openMenu: this.menu });

  protected override updated(): void {
    this.press.hold(this.shadowRoot!.querySelector('.box'));
  }

  protected override render() {
    return html`<div class="box" role="button" tabindex="0" @click=${(event: MouseEvent) => this.press.tapped(event)} @keydown=${(event: KeyboardEvent) => this.press.onKey(event)}>${this.press.feedback}</div>`;
  }
}
customElements.define('flow-host', FlowHost);

const caseOf = (name: string): PressCase => {
  const found = [...PRESS_TABLE, ...OWN_TABLE].find((one) => one.name === name);
  if (!found) throw new Error(`no case ${name}`);
  return found;
};
/** A lamp of which a tap waits whether it is the first of two, and a lock with a flow for holding it. */
const TWICE = caseOf('a lamp, double: board');
const HELD = caseOf('a lock, hold: flow');
const LAMP = caseOf('a lamp, tap: none');

async function put(one: PressCase, { own, editing = false }: { own?: PressOwn; editing?: boolean } = {}) {
  const host = Object.assign(document.createElement('press-host') as PressHost, { ctx: pressContext(one), spec: one.spec, own, editing });
  document.body.append(host);
  await host.updateComplete;
  const flows: unknown[] = [];
  host.addEventListener('tile-flow', (event) => flows.push((event as CustomEvent<unknown>).detail));
  const menus: unknown[] = [];
  host.addEventListener('tile-menu', (event) => menus.push((event as CustomEvent<unknown>).detail));
  return {
    host, flows, menus, box: inside(host, '.box'), more: inside(host, '.more'),
    /** Everything that was asked for, by name. */
    asked: (): string[] => [
      ...Object.entries(host.ctx.actions).flatMap(([name, spy]) => vi.mocked(spy).mock.calls.map(() => name)),
      ...vi.mocked(host.ctx.widgets!.openBoard).mock.calls.map(() => 'board'), ...flows.map(() => 'flow'), ...menus.map(() => 'menu'),
    ],
  };
}

const finger = (on: Element, type: string, init: PointerEventInit = {}): void => {
  on.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: 'touch', button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: 40, clientY: 40, ...init }));
};
/** A click of a finger, or without one: as a screen reader gives it. */
const click = (on: Element, detail = 1): void => { on.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true, detail, clientX: 40, clientY: 40 })); };
const lift = (on: Element): void => { finger(on, 'pointerup'); click(on); };
const tap = (on: Element): void => { finger(on, 'pointerdown'); vi.advanceTimersByTime(60); lift(on); };
const menuOn = (on: Element): MouseEvent => {
  const event = new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true });
  on.dispatchEvent(event);
  return event;
};
/** Longer than anything takes that a press can lead to. */
const LONG_MS = 5_000;

// ----- the same as a tile -----

test.each([LAMP, TWICE, HELD, caseOf('a lock, tap: flow'), caseOf('a garage door in alarm, tap: board'), caseOf('a plug, hold: itself'), caseOf('a button, tap: none')].map((one) => [one.name, one] as const))(
  'what is no tile does what the tile of its device does: %s', async (_name, one) => {
    const { host, box } = await put(one);
    for (const gesture of PRESS_GESTURES) expect(await doGesture(host, box, gesture), gesture).toEqual(one.expected[gesture]);
  });

test('by itself it opens the window of its device, that of a camera with its tile, and asks for the menu while arranging', async () => {
  const lamp = await put(LAMP);
  lamp.host.press.openDevice();
  expect(vi.mocked(lamp.host.ctx.actions.openDevice).mock.calls).toEqual([['lamp']]);

  const camera = device({ id: 'cam', name: 'Camera', deviceClass: 'camera', caps: [cap('onoff', { type: 'boolean' })] });
  const seen = await put({ ...LAMP, device: camera, spec: { kind: 'camera', id: 't-cam', deviceId: 'cam', size: 'single' } as DeviceTileSpec });
  seen.host.press.openDevice();
  expect(vi.mocked(seen.host.ctx.actions.openDevice).mock.calls).toEqual([['cam', 't-cam']]);

  const arranged = await put(LAMP, { editing: true });
  tap(arranged.box);
  expect([arranged.asked(), arranged.menus]).toEqual([['menu'], [{ tileId: 't-press' }]]);
});

test('whoever uses it can open the window, give the menu and watch for holding in a way of its own', async () => {
  const stop = vi.fn();
  const own = { openDevice: vi.fn(), openMenu: vi.fn(), watchHold: vi.fn(() => stop) };
  const { host, box, asked } = await put(LAMP, { own });
  expect(own.watchHold.mock.calls).toEqual([[box]]);
  finger(box, 'pointerdown');
  vi.advanceTimersByTime(LONG_PRESS_MS);
  expect(own.openDevice).not.toHaveBeenCalled();
  host.press.openDevice();
  expect(own.openDevice).toHaveBeenCalledTimes(1);
  host.editing = true;
  host.press.activate();
  expect(own.openMenu).toHaveBeenCalledTimes(1);
  expect(asked()).toEqual([]);
  host.remove();
  expect(stop).toHaveBeenCalledTimes(1);
});

test('what a tap does is worked out once per drawing', async () => {
  const { host } = await put(caseOf('a lamp, tap: board'));
  const boards = vi.spyOn(host.ctx.widgets!, 'boards');
  for (let asked = 0; asked < 2; asked += 1) expect(host.press.tap).toMatchObject({ do: 'board', boardId: 'own:living', name: 'Woonkamer' });
  expect(boards).not.toHaveBeenCalled();
  boards.mockReturnValue([]);
  host.requestUpdate();
  await host.updateComplete;
  expect(boards).toHaveBeenCalledTimes(1);
  // the dashboard is gone: the lamp does what it does
  expect(host.press.tap).toEqual({ do: 'default' });

  // a host that needs it while it still prepares its drawing gets what holds in that drawing, and the next one is worked out again
  boards.mockReturnValue([{ id: 'own:living', name: 'Woonkamer', icon: 'weekend' }]);
  const seen: string[] = [];
  host.early = () => { host.press.read(); seen.push(host.press.tap.do); };
  for (let times = 0; times < 2; times += 1) {
    host.requestUpdate();
    await host.updateComplete;
    expect(boards).toHaveBeenCalledTimes(2 + times);
    boards.mockReturnValue([]);
  }
  expect(seen).toEqual(['board', 'default']);
});

// ----- a finger that slid -----

test('a finger that slid or pinched is no tap: not when it is lifted, not with its click, nor with what it was before', async () => {
  for (const one of [LAMP, TWICE, HELD]) {
    const { host, box, more, asked } = await put(one);
    finger(box, 'pointerdown');
    host.press.slid();
    lift(box);
    vi.advanceTimersByTime(LONG_MS);
    expect(asked(), one.name).toEqual([]);

    // nor on the button beside it
    finger(more, 'pointerdown');
    host.press.slid();
    lift(more);
    vi.advanceTimersByTime(LONG_MS);
    expect(asked(), one.name).toEqual([]);
  }
  // a tap that waited for a second one, which slid
  const { host, box, asked } = await put(TWICE);
  tap(box);
  finger(box, 'pointerdown');
  host.press.slid();
  lift(box);
  vi.advanceTimersByTime(LONG_MS);
  expect(asked()).toEqual([]);
});

test('a finger that slid or pinched holds nothing, however long it lies there, and its menu is nothing', async () => {
  for (const one of [LAMP, TWICE, HELD]) {
    const { host, box, more, asked } = await put(one);
    finger(box, 'pointerdown');
    vi.advanceTimersByTime(200);
    host.press.slid();
    vi.advanceTimersByTime(LONG_MS);
    expect(menuOn(box).defaultPrevented, one.name).toBe(true);
    expect(menuOn(more).defaultPrevented, one.name).toBe(true);
    lift(box);
    vi.advanceTimersByTime(LONG_MS);
    expect(asked(), one.name).toEqual([]);
  }
});

test('the second finger of a pinch begins nothing either', async () => {
  const { host, box, asked } = await put(LAMP);
  finger(box, 'pointerdown');
  host.press.slid();
  finger(box, 'pointerdown', { pointerId: 2, isPrimary: false });
  vi.advanceTimersByTime(LONG_MS);
  finger(box, 'pointerup', { pointerId: 2, isPrimary: false });
  click(box);
  lift(box);
  vi.advanceTimersByTime(LONG_MS);
  expect(asked()).toEqual([]);
});

test('the next finger does again what it did, and so does a key or a screen reader without waiting for one', async () => {
  const after = async (one: PressCase, then: (at: Awaited<ReturnType<typeof put>>) => void): Promise<string[]> => {
    const at = await put(one);
    finger(at.box, 'pointerdown');
    at.host.press.slid();
    lift(at.box);
    then(at);
    vi.advanceTimersByTime(LONG_MS);
    return at.asked();
  };
  expect(await after(LAMP, ({ box }) => tap(box))).toEqual(['toggle']);
  expect(await after(TWICE, ({ box }) => { tap(box); tap(box); })).toEqual(['board']);
  expect(await after(LAMP, ({ box }) => { finger(box, 'pointerdown'); vi.advanceTimersByTime(LONG_PRESS_MS); lift(box); })).toEqual(['openDevice']);
  // a flow on a lock still takes as long as its own button
  expect(await after(HELD, ({ box }) => { finger(box, 'pointerdown'); vi.advanceTimersByTime(HOLD_GO_MS - 1); lift(box); })).toEqual([]);
  expect(await after(HELD, ({ box }) => { finger(box, 'pointerdown'); vi.advanceTimersByTime(HOLD_GO_MS); lift(box); })).toEqual(['flow']);
  expect(await after(LAMP, ({ box }) => { finger(box, 'pointerdown', { pointerType: 'mouse', button: 2, buttons: 2 }); menuOn(box); })).toEqual(['openDevice']);
  expect(await after(LAMP, ({ more }) => tap(more))).toEqual(['openDevice']);
  expect(await after(LAMP, ({ box }) => { key(box, 'Enter'); })).toEqual(['toggle']);
  expect(await after(LAMP, ({ box }) => { key(box, 'ContextMenu'); menuOn(box); })).toEqual(['openDevice']);
  expect(await after(LAMP, ({ box }) => click(box, 0))).toEqual(['toggle']);
});

// ----- what it listens to -----

test('it listens to the box it was given last; the same one again does not end a press that is down', async () => {
  const { host, box, asked } = await put(LAMP);
  finger(box, 'pointerdown');
  vi.advanceTimersByTime(LONG_PRESS_MS - 1);
  // drawn anew meanwhile, and said again
  host.requestUpdate();
  await host.updateComplete;
  host.press.hold(box);
  vi.advanceTimersByTime(1);
  expect(asked()).toEqual(['openDevice']);
  lift(box);

  const other = document.createElement('div');
  host.shadowRoot!.append(other);
  host.press.hold(other);
  finger(box, 'pointerdown');
  vi.advanceTimersByTime(LONG_MS);
  expect(asked()).toEqual(['openDevice']);
  finger(other, 'pointerdown');
  vi.advanceTimersByTime(LONG_PRESS_MS);
  expect(asked()).toEqual(['openDevice', 'openDevice']);

  // what was touched is no longer there
  finger(other, 'pointerdown');
  host.press.hold(null);
  vi.advanceTimersByTime(LONG_MS);
  finger(other, 'pointerdown');
  vi.advanceTimersByTime(LONG_MS);
  expect(asked()).toEqual(['openDevice', 'openDevice']);
});

test('put on the page again it listens again, once', async () => {
  const { host, box, asked } = await put(HELD);
  host.remove();
  finger(box, 'pointerdown');
  vi.advanceTimersByTime(LONG_MS);
  expect(asked()).toEqual([]);

  document.body.append(host);
  await host.updateComplete;
  finger(box, 'pointerdown');
  vi.advanceTimersByTime(HOLD_GO_MS);
  lift(box);
  expect(asked()).toEqual(['flow']);
  vi.advanceTimersByTime(LONG_MS);
  tap(box);
  expect(asked()).toEqual(['openDevice', 'flow']);
});

test('taken off the page it leaves no timer behind, nor what a finger or a first tap had begun', async () => {
  for (const one of [LAMP, TWICE, HELD]) {
    const { host, box, asked } = await put(one);
    finger(box, 'pointerdown');
    expect(vi.getTimerCount(), one.name).toBe(1);
    host.remove();
    expect(vi.getTimerCount(), one.name).toBe(0);
    vi.advanceTimersByTime(LONG_MS);
    expect(asked(), one.name).toEqual([]);
  }
  const { host, box, asked } = await put(TWICE);
  tap(box);
  expect([vi.getTimerCount(), host.press.waits]).toEqual([1, true]);
  host.remove();
  expect([vi.getTimerCount(), host.press.waits]).toEqual([0, false]);
  vi.advanceTimersByTime(DOUBLE_TAP_MS);
  expect(asked()).toEqual([]);
});

// ----- of a flow -----

const flowSpec: FlowTileSpec = { kind: 'flow', id: 't-flow', flowId: 'f-1', flowKind: 'flow', size: 'single' };

async function putFlow({ canStartFlows = true, startable = true, flowId = 'f-1' } = {}) {
  const fake = fakeContext([], { canStartFlows }, [{ id: flowId, name: 'Avondsfeer', kind: 'flow', startable }]);
  const host = Object.assign(document.createElement('flow-host') as FlowHost, { ctx: fake.ctx, spec: { ...flowSpec, flowId }, editing: false });
  document.body.append(host);
  await host.updateComplete;
  return { ...fake, host, box: inside(host, '.box'), started: fake.actions.startFlow, says: async () => { await vi.advanceTimersByTimeAsync(0); await host.updateComplete; return host.press.feedback; } };
}

test('a tap on a flow starts it, once at a time, and it says for a moment whether that worked', async () => {
  const { host, box, started, says } = await putFlow();
  let answer = (_ok: boolean): void => {};
  started.mockImplementation(() => new Promise<boolean>((resolve) => { answer = resolve; }));
  tap(box);
  tap(box);
  key(box, 'Enter');
  expect(started.mock.calls).toEqual([['f-1', 'flow']]);
  answer(true);
  expect(await says()).toBe('done');
  expect(box.textContent).toBe('done');
  vi.advanceTimersByTime(FLOW_FEEDBACK_MS);
  expect(await says()).toBe('idle');

  for (const name of ['Enter', ' ']) {
    started.mockClear();
    key(box, name);
    expect(started, name).toHaveBeenCalledTimes(1);
    answer(false);
    expect(await says(), name).toBe('failed');
  }
  key(box, 'a');
  expect(started).toHaveBeenCalledTimes(1);
  host.remove();
  expect([vi.getTimerCount(), host.press.feedback]).toEqual([0, 'idle']);
});

test('a flow starts only where that is allowed, and a button of the hub where one of its flows is on', async () => {
  const none = await putFlow({ canStartFlows: false });
  tap(none.box);
  expect([none.host.press.canStart, none.started.mock.calls]).toEqual([false, []]);

  const button = await putFlow({ canStartFlows: false, flowId: 'button:film' });
  tap(button.box);
  expect([button.host.press.canStart, button.started.mock.calls]).toEqual([true, [['button:film', 'flow']]]);

  const off = await putFlow({ flowId: 'button:film', startable: false });
  tap(off.box);
  expect([off.host.press.canStart, off.started.mock.calls]).toEqual([false, []]);
});

test('a finger that slid or pinched starts no flow, and the next one does; while arranging it asks for the menu', async () => {
  const { host, box, started } = await putFlow();
  finger(box, 'pointerdown');
  host.press.slid();
  lift(box);
  expect(started).not.toHaveBeenCalled();
  tap(box);
  expect(started).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(LONG_MS);

  host.editing = true;
  await host.updateComplete;
  tap(box);
  expect([started.mock.calls.length, host.menu.mock.calls.length]).toEqual([1, 1]);
});
