// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { GestureAction, TileSpec } from '../../../src/dashboard/types';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import type { ShownDensity } from '../../../src/theme/types';
import type { BoxContext, DashboardStatus } from '../../../src/ui/app/context';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import { DOUBLE_TAP_MS } from '../../../src/ui/parts/double-tap';
import { HELD_BUZZ_MS } from '../../../src/ui/parts/hold-dim';
import { HOLD_GO_MS } from '../../../src/ui/parts/hold-button';
import { LONG_PRESS_MS, MENU_KEY_MS } from '../../../src/ui/parts/long-press';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import type { FlowTapDetail, TileElement, TileMenuDetail } from '../../../src/ui/tiles/tile-base';
import { cap } from '../../helpers/build';
import { guards } from '../../helpers/devices';
import { tileOf, type TileCase } from '../../helpers/every-tile';
import { inside, key, record, settle } from '../../helpers/mount';
import { structure } from '../../helpers/structure';
import { fakeContext } from '../../helpers/ui-context';

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 5, 15, 12, 34) }); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const DENSITIES: readonly ShownDensity[] = ['comfortable', 'compact', 'phone'];
/** Own CSS that draws the inside of every tile. */
const FREE: BoxContext = { ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, tile: 'all' } };

/** The tile of a lock. */
const lock = (extra: Partial<TileSpec> = {}): TileCase => ({ kind: 'guard', device: structuredClone(guards.lock), spec: { kind: 'guard', id: 't-guard', deviceId: guards.lock.id, size: 'single', ...extra } as TileSpec });
const wide = ({ spec, ...own }: TileCase): TileCase => ({ ...own, spec: { ...spec, size: 'wide', phoneSize: 'wide' } as TileSpec });

async function drawn({ device, spec }: TileCase, density: ShownDensity, box?: BoxContext): Promise<TileElement> {
  const fake = fakeContext(device ? [device] : []);
  if (box) fake.ctx.box = box;
  const tile = createTile(spec, fake.ctx, density) as TileElement;
  document.body.append(tile);
  await tile.updateComplete;
  return tile;
}

test('a tile without holding or a double tap of its own is built as it always was, also where own CSS draws its inside', async () => {
  const lines: string[] = [];
  for (const [kind, one] of [['lamp', tileOf('light')], ['switch', tileOf('switch')], ['sensor', tileOf('sensor')], ['lock', lock()]] as const) {
    for (const [size, own] of [['single', one], ['wide', wide(one)]] as const) {
      for (const density of DENSITIES) {
        for (const [how, box] of [['plain', undefined], ['free', FREE]] as const) {
          const tile = await drawn(own, density, box);
          lines.push(`${kind} ${size} ${density} ${how} ${tile.getAttributeNames().sort().join(' ')}: ${structure(tile)}`);
          tile.remove();
        }
      }
    }
  }
  // what stood on every dashboard before a tile had gestures of its own: when it differs, the code changed that; do not write it anew
  await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('fixtures/without-gestures.snap.txt');
});

// ----- a tile with gestures of its own -----

const POPUP: GestureAction = { do: 'popup', boardId: 'own:living', sectionId: 'own:lamps' };
const FLOW: GestureAction = { do: 'flow', flowId: 'f-1', flowKind: 'flow' };
const SELF: GestureAction = { do: 'self' };

/** The same tile with holding, a double tap or a tap of its own. */
const having = (own: TileCase, choices: { tap?: GestureAction; hold?: GestureAction; double?: GestureAction }): TileCase => ({ ...own, spec: { ...own.spec, ...choices } as TileSpec });

async function used(own: TileCase, { density = 'comfortable', status = {}, box, props = {} }: { density?: ShownDensity; status?: Partial<DashboardStatus>; box?: BoxContext; props?: Partial<TileElement> } = {}) {
  const fake = fakeContext([own.device!], status, [{ id: 'f-1', name: 'Avondsfeer', kind: 'flow', startable: true }]);
  if (box) fake.ctx.box = box;
  const open = vi.fn();
  fake.ctx.popups = { name: () => 'Verlichting', open };
  const tile = Object.assign(createTile(own.spec, fake.ctx, density) as TileElement, props);
  document.body.append(tile);
  await tile.updateComplete;
  return {
    ...fake, tile, open, touched: () => inside(tile, '.tile'), face: () => inside(tile, '.face'), more: () => tile.shadowRoot!.querySelector<HTMLElement>('button.more'),
    menus: record<TileMenuDetail>(document, 'tile-menu'), flows: record<FlowTapDetail>(document, 'tile-flow'),
    /** Everything that was asked for, by name. */
    asked: () => [...Object.entries(fake.actions).flatMap(([name, spy]) => spy.mock.calls.map(() => name)), ...open.mock.calls.map(() => 'popup')],
  };
}

const finger = (on: Element, type: string, init: PointerEventInit = {}): void => {
  on.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, cancelable: true, pointerId: 1, isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: 40, clientY: 40, pointerType: 'touch', ...init }));
};
const click = (on: Element, x = 40): void => { on.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true, detail: 1, clientX: x, clientY: 40 })); };
const press = (on: Element, ms = 60): void => {
  finger(on, 'pointerdown');
  vi.advanceTimersByTime(ms);
  finger(on, 'pointerup');
  click(on);
};
const menuEvent = (on: EventTarget, init: MouseEventInit = {}): MouseEvent => {
  const event = new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, ...init });
  on.dispatchEvent(event);
  return event;
};

test('holding a lamp opens the pop-up chosen for it, after half a second, and its tap still switches', async () => {
  for (const density of DENSITIES) {
    const h = await used(having(tileOf('light'), { hold: POPUP }), { density });
    finger(h.touched(), 'pointerdown');
    vi.advanceTimersByTime(LONG_PRESS_MS - 1);
    expect(h.asked(), density).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(h.open.mock.calls, density).toEqual([[{ boardId: 'own:living', sectionId: 'own:lamps' }]]);
    finger(h.touched(), 'pointerup');
    click(h.touched());
    expect(h.asked(), density).toEqual(['popup']);
    vi.advanceTimersByTime(1_000);
    press(h.touched());
    expect(h.asked(), density).toEqual(['toggle', 'popup']);
    h.tile.remove();
  }
});

test('a flow under holding a lock starts only after holding it as long as its own button, and nothing happens before', async () => {
  const h = await used(having(lock(), { hold: FLOW }));
  press(h.touched(), 600);
  vi.advanceTimersByTime(1_000);
  expect([h.asked(), h.flows]).toEqual([[], []]);
  finger(h.touched(), 'pointerdown');
  vi.advanceTimersByTime(HOLD_GO_MS - 1);
  expect(h.flows).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(h.flows).toEqual([{ flowId: 'f-1', flowKind: 'flow', name: 'Avondsfeer', guardedBy: 'Voordeur', held: true, by: 'hold' }]);
  finger(h.touched(), 'pointerup');
  click(h.touched());
  // a right click is no holding: it shows the window, as an ordinary tap does here
  finger(h.touched(), 'pointerdown', { button: 2, buttons: 2, pointerType: 'mouse' });
  expect(menuEvent(h.touched()).defaultPrevented).toBe(true);
  expect([h.asked(), h.flows.length]).toEqual([['openDevice'], 1]);
  press(h.touched());
  expect([h.asked(), h.flows.length]).toEqual([['openDevice', 'openDevice'], 1]);
});

test('a flow on a lock is asked for by a tap, a double tap and the menu, and says which of them it was', async () => {
  const h = await used(having(lock(), { tap: FLOW, double: FLOW }));
  press(h.touched());
  vi.advanceTimersByTime(DOUBLE_TAP_MS);
  press(h.touched());
  press(h.touched());
  h.more()!.click();
  h.menus[0]!.choose('double');
  const of = (by: string, held = false) => ({ flowId: 'f-1', flowKind: 'flow', name: 'Avondsfeer', guardedBy: 'Voordeur', held, by });
  expect(h.flows).toEqual([of('tap'), of('double'), of('double')]);
  // holding has no choice of its own: it starts the flow under the tap, as it always did
  press(h.touched(), HOLD_GO_MS);
  expect(h.flows.slice(3)).toEqual([of('hold', true)]);
  expect(h.asked()).toEqual([]);
});

test('holding of its own is not for what can be used on the tile itself', async () => {
  const slider = await used(having(wide(tileOf('light')), { hold: SELF, double: POPUP }));
  const rail = inside(slider.tile, 'mh-slider').shadowRoot!.querySelector('.slider')!;
  finger(rail, 'pointerdown', { pointerType: 'mouse' });
  vi.advanceTimersByTime(2_000);
  finger(rail, 'pointerup', { pointerType: 'mouse' });
  expect(slider.actions.toggle).not.toHaveBeenCalled();
  // a right click there opens the window, as on any tile
  menuEvent(rail);
  expect([slider.actions.toggle.mock.calls.length, slider.actions.openDevice.mock.calls.length]).toEqual([0, 1]);

  const guard = await used(having(wide(lock()), { hold: POPUP, double: POPUP }));
  const button = inside(guard.tile, 'mh-hold-button').shadowRoot!.querySelector('button')!;
  finger(button, 'pointerdown');
  vi.advanceTimersByTime(HOLD_GO_MS);
  finger(button, 'pointerup');
  click(button);
  menuEvent(button);
  expect([guard.open.mock.calls.length, guard.actions.guard.mock.calls.length]).toEqual([0, 1]);

  // the button with the menu gives it for a right click too, also on a lamp that is dimmed by holding it
  for (const own of [having(tileOf('camera'), { hold: POPUP }), having(tileOf('light'), { double: POPUP })]) {
    const h = await used(own, { density: 'phone' });
    expect([menuEvent(h.more()!).defaultPrevented, h.asked(), h.menus.length]).toEqual([true, [], 1]);
    h.tile.remove();
  }
});

test('a phone buzzes when holding of its own does something, and not for a right click or without a choice', async () => {
  const vibrate = vi.fn();
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { vibrate }));
  const own = await used(having(tileOf('switch'), { hold: SELF }));
  press(own.touched(), LONG_PRESS_MS);
  expect([own.asked(), vibrate.mock.calls]).toEqual([['toggle'], [[HELD_BUZZ_MS]]]);
  finger(own.touched(), 'pointerdown', { button: 2, buttons: 2, pointerType: 'mouse' });
  menuEvent(own.touched());
  expect([own.asked(), vibrate.mock.calls.length]).toEqual([['toggle', 'toggle'], 1]);
  for (const choice of [{}, { hold: { do: 'nothing' } }, { double: SELF }, { hold: { do: 'board', boardId: 'own:gone' } }] as const) {
    const other = await used(having(tileOf('switch'), choice));
    press(other.touched(), LONG_PRESS_MS);
  }
  expect(vibrate).toHaveBeenCalledTimes(1);
});

test('a phone that gives its menu while a finger is held does what holding does once, after half a second', async () => {
  for (const at of [LONG_PRESS_MS - 100, LONG_PRESS_MS + 100]) {
    const h = await used(having(tileOf('switch'), { hold: SELF }));
    finger(h.touched(), 'pointerdown');
    vi.advanceTimersByTime(at);
    expect(menuEvent(h.touched()).defaultPrevented).toBe(true);
    vi.advanceTimersByTime(1_000);
    finger(h.touched(), 'pointerup');
    click(h.touched());
    expect(h.asked(), String(at)).toEqual(['toggle']);
    h.tile.remove();
  }
  // the button of a mouse that is down while its menu is asked for, as with Control on a Mac, is a right click
  const h = await used(having(tileOf('switch'), { hold: SELF }));
  finger(h.touched(), 'pointerdown', { pointerType: 'mouse' });
  menuEvent(h.touched());
  expect(h.asked()).toEqual(['toggle']);
});

// ----- a double tap -----

const waiting = async (tile: TileElement): Promise<boolean> => {
  await settle(tile);
  return inside(tile, '.tile').classList.contains('waiting');
};

test('with a double tap of its own a tap shows at once that it was felt, and switches once after a moment', async () => {
  const h = await used(having(tileOf('switch'), { double: POPUP }));
  expect(await waiting(h.tile)).toBe(false);
  press(h.touched());
  expect(await waiting(h.tile)).toBe(true);
  vi.advanceTimersByTime(DOUBLE_TAP_MS - 1);
  expect(h.asked()).toEqual([]);
  vi.advanceTimersByTime(1);
  expect([h.asked(), await waiting(h.tile)]).toEqual([['toggle'], false]);
  press(h.touched());
  vi.advanceTimersByTime(100);
  press(h.touched());
  expect([h.asked(), await waiting(h.tile)]).toEqual([['toggle', 'popup'], false]);
  vi.advanceTimersByTime(1_000);
  expect(h.asked()).toEqual(['toggle', 'popup']);
});

test('a tap waits for nothing where there is no double tap, where that does nothing, and from the keyboard or a screen reader', async () => {
  for (const choices of [{}, { hold: POPUP }, { double: { do: 'nothing' } }, { double: { do: 'board', boardId: 'own:gone' } }] as const) {
    const h = await used(having(tileOf('switch'), choices));
    press(h.touched());
    expect([h.asked(), await waiting(h.tile)]).toEqual([['toggle'], false]);
  }
  const h = await used(having(tileOf('switch'), { double: POPUP }));
  key(h.face(), 'Enter');
  key(h.face(), ' ');
  h.face().click();
  expect(h.asked()).toEqual(['toggle', 'toggle', 'toggle']);
  // and a key takes the place of a tap that waits
  press(h.touched());
  key(h.face(), 'Enter');
  vi.advanceTimersByTime(1_000);
  expect(h.actions.toggle).toHaveBeenCalledTimes(4);
});

test('two taps of which the second is held do what holding does, and nothing of the first', async () => {
  const h = await used(having(tileOf('switch'), { hold: POPUP, double: { do: 'open' } }));
  press(h.touched());
  vi.advanceTimersByTime(DOUBLE_TAP_MS - 50);
  finger(h.touched(), 'pointerdown');
  vi.advanceTimersByTime(LONG_PRESS_MS);
  finger(h.touched(), 'pointerup');
  click(h.touched());
  vi.advanceTimersByTime(2_000);
  expect([h.asked(), await waiting(h.tile)]).toEqual([['popup'], false]);
  // a second tap that lies a little longer is still the second one
  press(h.touched());
  vi.advanceTimersByTime(DOUBLE_TAP_MS - 50);
  press(h.touched(), 200);
  vi.advanceTimersByTime(2_000);
  expect(h.asked()).toEqual(['openDevice', 'popup']);
});

test('a tap that waits is forgotten when the page is scrolled, a slider is used, the dashboard is arranged or the tile goes', async () => {
  const begin = async (own = tileOf('switch')) => {
    const h = await used(having(own, { double: POPUP }));
    press(h.touched());
    expect(await waiting(h.tile)).toBe(true);
    return h;
  };
  const after = async (h: Awaited<ReturnType<typeof begin>>): Promise<unknown[]> => {
    expect(await waiting(h.tile)).toBe(false);
    vi.advanceTimersByTime(2_000);
    return h.asked();
  };
  const scrolled = await begin();
  finger(scrolled.touched(), 'pointerdown');
  finger(scrolled.touched(), 'pointermove', { clientY: 80 });
  finger(scrolled.touched(), 'pointercancel', { clientY: 80 });
  expect(await after(scrolled)).toEqual([]);
  const slid = await begin(wide(tileOf('light')));
  finger(inside(slid.tile, 'mh-slider').shadowRoot!.querySelector('.slider')!, 'pointerdown');
  expect(await after(slid)).toEqual([]);
  const arranged = await begin();
  arranged.tile.editing = true;
  expect(await after(arranged)).toEqual([]);
  const closed = await begin();
  closed.tile.letGo();
  expect(await after(closed)).toEqual([]);
  const gone = await begin();
  gone.tile.remove();
  vi.advanceTimersByTime(2_000);
  expect(gone.asked()).toEqual([]);
});

// ----- the button with the menu -----

test('only a tile with holding or a double tap of its own has a button that is always there, and it gives a menu', async () => {
  for (const kind of ['light', 'camera'] as const) {
    const plain = await used(tileOf(kind));
    expect([plain.tile.hasAttribute('gestures'), plain.more()!.hasAttribute('aria-haspopup')], kind).toEqual([false, false]);
    plain.more()!.click();
    expect([plain.asked(), plain.menus], kind).toEqual([['openDevice'], []]);
    plain.tile.remove();
    const own = await used(having(tileOf(kind), { hold: POPUP, double: SELF }), { density: 'phone' });
    expect([own.tile.getAttribute('gestures'), own.more()!.getAttribute('aria-haspopup')], kind).toEqual(['double', 'menu']);
    own.more()!.click();
    expect([own.asked(), own.menus.length], kind).toEqual([[], 1]);
    const { anchor, label, items, choose } = own.menus[0]!;
    expect([anchor === own.more(), label], kind).toEqual([true, `Wat ${tileOf(kind).device!.name} doet`]);
    expect(items.map((item) => [item.id, item.label]), kind).toEqual([
      ['window', 'Het venster openen'], ['hold', 'Vasthouden: Verlichting openen'], ...(kind === 'light' ? [['double', 'Dubbeltik: Aan of uit']] : []),
    ]);
    choose('hold');
    choose('window');
    expect(own.asked(), kind).toEqual(['openDevice', 'popup']);
    own.tile.remove();
  }
});

test('what is chosen in the menu is what holds by then: a tile that went into alarm meanwhile opens its window', async () => {
  const own = having(lock(), { double: POPUP });
  own.device!.capabilities['alarm_tamper'] = cap('alarm_tamper', { type: 'boolean', value: false });
  own.device!.capabilityOrder.push('alarm_tamper');
  const h = await used(own);
  h.more()!.click();
  h.menus[0]!.choose('double');
  expect(h.asked()).toEqual(['popup']);
  h.store.apply({ type: 'capability', deviceId: own.device!.id, capabilityId: 'alarm_tamper', value: true, at: null });
  h.flush();
  await settle(h.tile);
  expect(h.tile.state).toBe('danger');
  h.menus[0]!.choose('double');
  h.menus[0]!.choose('nonsense');
  expect(h.asked()).toEqual(['openDevice', 'popup']);
  h.tile.editing = true;
  h.menus[0]!.choose('window');
  expect(h.asked()).toEqual(['openDevice', 'popup']);
});

test('the keys for a menu give it on the tile, and the menu of the browser that follows does nothing, wherever the focus is by then', async () => {
  for (const [name, init] of [['F10', { shiftKey: true }], ['ContextMenu', {}]] as const) {
    const h = await used(having(tileOf('camera'), { hold: SELF }));
    expect(key(h.face(), name, init).defaultPrevented, name).toBe(true);
    expect([h.menus.length, h.menus[0]!.anchor === h.more()], name).toEqual([1, true]);
    const elsewhere = document.createElement('button');
    document.body.append(elsewhere);
    const heard = vi.fn();
    elsewhere.addEventListener('contextmenu', heard);
    vi.advanceTimersByTime(MENU_KEY_MS - 1);
    expect([menuEvent(elsewhere).defaultPrevented, heard.mock.calls.length, h.asked()], name).toEqual([true, 0, []]);
    // that was it: another one is for itself
    menuEvent(h.touched());
    expect([h.menus.length, h.asked()], name).toEqual([1, ['openDevice']]);
    // so is one after a press, or long after the key
    key(h.face(), name, init);
    finger(elsewhere, 'pointerdown', { button: 2, buttons: 2 });
    menuEvent(elsewhere);
    key(h.face(), name, init);
    vi.advanceTimersByTime(MENU_KEY_MS);
    menuEvent(elsewhere);
    expect(heard, name).toHaveBeenCalledTimes(2);
    document.body.replaceChildren();
  }
  // without a gesture of its own, or with F10 alone, the keys are what they were
  const plain = await used(tileOf('light'));
  expect([key(plain.face(), 'ContextMenu').defaultPrevented, menuEvent(plain.face()).defaultPrevented, plain.asked(), plain.menus]).toEqual([false, true, ['openDevice'], []]);
  const own = await used(having(tileOf('light'), { hold: SELF }));
  expect([key(own.face(), 'F10').defaultPrevented, own.menus]).toEqual([false, []]);
});

// ----- what the browser still gives of a touch that held a tile -----

test('a touch that held a tile does nothing more on what lies under it by then: not with its menu, nor where it is lifted', async () => {
  const under = [['a plain lamp', tileOf('light')], ['a lamp that switches when it is held', having(tileOf('light'), { hold: SELF })]] as const;
  for (const [name, lamp] of under) {
    // the one that was held stays where it is under a pop-up, or goes away with its dashboard
    for (const goes of [false, true]) {
      const one = await used(having(tileOf('switch'), { hold: POPUP }));
      const other = await used(lamp);
      const by = `${name}, ${goes ? 'on another dashboard' : 'in a pop-up'}`;
      finger(one.touched(), 'pointerdown');
      vi.advanceTimersByTime(LONG_PRESS_MS);
      if (goes) one.tile.remove();
      vi.advanceTimersByTime(60);
      expect([menuEvent(other.touched()).defaultPrevented, other.asked()], by).toEqual([true, []]);
      vi.advanceTimersByTime(5_000);
      expect([menuEvent(other.touched()).defaultPrevented, other.asked()], by).toEqual([true, []]);
      finger(goes ? other.touched() : one.touched(), 'pointerup');
      click(other.touched());
      vi.advanceTimersByTime(MENU_KEY_MS - 1);
      expect([menuEvent(other.touched()).defaultPrevented, other.asked()], by).toEqual([true, []]);
      expect(one.asked(), by).toEqual(['popup']);
      // the next touch is one of its own
      press(other.touched());
      expect(other.asked(), by).toEqual(['toggle']);
      document.body.replaceChildren();
    }
  }
});

test('where the menu of a touch comes after it was lifted, holding still does one thing', async () => {
  const h = await used(having(tileOf('light'), { hold: SELF }));
  const held = (ms: number): void => {
    finger(h.touched(), 'pointerdown');
    vi.advanceTimersByTime(ms);
    finger(h.touched(), 'pointerup');
    menuEvent(h.touched());
  };
  held(LONG_PRESS_MS + 100);
  expect(h.asked()).toEqual(['toggle']);
  held(LONG_PRESS_MS + 100);
  expect(h.asked()).toEqual(['toggle', 'toggle']);
  // one that was let go too soon to start a flow is nothing at all, also then
  const guarded = await used(having(lock(), { hold: FLOW }));
  finger(guarded.touched(), 'pointerdown');
  vi.advanceTimersByTime(HOLD_GO_MS - 1);
  finger(guarded.touched(), 'pointerup');
  menuEvent(guarded.touched());
  expect([guarded.asked(), guarded.flows]).toEqual([[], []]);
  // a right click has a press of its own
  finger(h.touched(), 'pointerdown', { button: 2, buttons: 2, pointerType: 'mouse' });
  menuEvent(h.touched());
  expect(h.asked()).toEqual(['toggle', 'toggle', 'toggle']);
});

// ----- what a screen reader hears -----

test('a hidden text says what holding and a double tap do, only on a tile that has one of its own', async () => {
  const help = async (own: TileCase, box?: BoxContext): Promise<string | null> => {
    const { tile, face } = await used(own, { box });
    const id = face().getAttribute('aria-describedby');
    const text = tile.shadowRoot!.querySelector<HTMLElement>('.help');
    expect(id === null).toBe(text === null);
    if (text) expect([text.id, text.hidden, tile.shadowRoot!.querySelectorAll(`#${id}`).length]).toEqual([id, true, 1]);
    return text?.textContent ?? null;
  };
  expect(await help(tileOf('light'))).toBe(null);
  expect(await help(having(tileOf('light'), { tap: POPUP }))).toBe(null);
  expect(await help(having(tileOf('light'), { hold: POPUP }))).toBe('Vasthouden: Verlichting openen. Dubbeltik: niets.');
  expect(await help(having(tileOf('light'), { double: SELF }))).toBe('Vasthouden: het venster openen; op de telefoon dimt hij. Dubbeltik: aan of uit.');
  expect(await help(having(tileOf('camera'), { double: FLOW }))).toBe('Vasthouden: het venster openen. Dubbeltik: Avondsfeer starten.');
  expect(await help(having(tileOf('switch'), { hold: FLOW }), FREE)).toBe('Vasthouden: Avondsfeer starten. Dubbeltik: niets.');
});

test('a tile is a switch for a screen reader for as long as a tap switches it, whatever its other gestures do', async () => {
  const pressed = async (choices: Parameters<typeof having>[1]): Promise<string | null> => (await used(having(tileOf('light'), choices))).face().getAttribute('aria-pressed');
  expect([await pressed({}), await pressed({ hold: POPUP, double: SELF }), await pressed({ tap: POPUP, hold: SELF })]).toEqual(['true', 'true', null]);
});

// ----- where nothing is switched -----

test('while the dashboard is arranged no gesture does anything, and there is no menu', async () => {
  const h = await used(having(tileOf('switch'), { hold: SELF, double: SELF }), { props: { editing: true } });
  expect([h.tile.hasAttribute('gestures'), h.more(), h.face().hasAttribute('aria-describedby'), h.tile.shadowRoot!.querySelector('.help')]).toEqual([false, null, false, null]);
  finger(h.touched(), 'pointerdown');
  vi.advanceTimersByTime(1_000);
  finger(h.touched(), 'pointerup');
  menuEvent(h.touched());
  key(h.face(), 'F10', { shiftKey: true });
  menuEvent(h.face());
  expect([h.asked(), h.menus]).toEqual([[], []]);
  // a tap gives the menu of the tile that is arranged, and twice is twice
  press(h.touched());
  press(h.touched());
  expect([h.asked(), h.menus]).toEqual([[], [{ tileId: 't-switch' }, { tileId: 't-switch' }]]);
});

test('out of reach, only looking and with the lock of a kiosk a gesture does what a tap does there', async () => {
  const away = tileOf('switch');
  away.device!.available = false;
  for (const [own, status, does] of [
    [away, {}, 'openDevice'], [tileOf('switch'), { canControl: false }, 'toggle'], [tileOf('switch'), { kiosk: true }, 'toggle'], [tileOf('switch'), { route: null }, 'toggle'],
  ] as const) {
    const h = await used(having(own, { hold: SELF, double: SELF }), { status });
    key(h.face(), 'Enter');
    press(h.touched(), LONG_PRESS_MS);
    press(h.touched());
    press(h.touched());
    expect(h.asked(), `${does} ${JSON.stringify(status)}`).toEqual([does, does, does]);
    h.tile.remove();
  }
});

// ----- a lamp that is dimmed by holding it -----

test('a lamp without its slider dims by holding it for as long as nothing else was chosen for that, also when that changes', async () => {
  const own = tileOf('light');
  const h = await used(own, { density: 'phone' });
  const dims = record<{ phase: string }>(document, 'dim');
  const held = (): void => {
    vi.advanceTimersByTime(1_000);
    finger(h.touched(), 'pointerdown');
    vi.advanceTimersByTime(LONG_PRESS_MS);
    finger(h.touched(), 'pointermove', { clientY: 20 });
    finger(h.touched(), 'pointerup', { clientY: 20 });
    click(h.touched());
  };
  held();
  expect([dims.map(({ phase }) => phase), h.asked()]).toEqual([['start', 'move', 'end'], ['slide', 'slide']]);
  h.tile.spec = having(own, { hold: POPUP }).spec;
  await settle(h.tile);
  held();
  expect([dims.length, h.asked()]).toEqual([3, ['slide', 'slide', 'popup']]);
  // a dashboard that is gone is no choice any more
  h.tile.spec = having(own, { hold: { do: 'board', boardId: 'own:gone' }, double: SELF }).spec;
  await settle(h.tile);
  held();
  expect(dims).toHaveLength(6);
});

test('a lamp without its slider never dims with a choice for holding it, whichever that is, and keeps its slider where it has one', async () => {
  for (const [hold, does] of [[{ do: 'open' }, ['openDevice']], [SELF, ['toggle']], [{ do: 'nothing' }, []], [POPUP, ['popup']]] as const) {
    const h = await used(having(tileOf('light'), { hold }), { density: 'phone' });
    const dims = record(h.tile, 'dim');
    finger(h.touched(), 'pointerdown');
    vi.advanceTimersByTime(LONG_PRESS_MS);
    finger(h.touched(), 'pointermove', { clientY: 20 });
    finger(h.touched(), 'pointerup', { clientY: 20 });
    click(h.touched());
    expect([dims, h.asked()], hold.do).toEqual([[], does]);
    h.tile.remove();
  }
  const h = await used(having(wide(tileOf('light')), { hold: POPUP }));
  expect(h.tile.shadowRoot!.querySelector('mh-slider')).not.toBeNull();
});

test('a tap on a lamp that waits is forgotten once the lamp is dimmed', async () => {
  const h = await used(having(tileOf('light'), { double: POPUP }), { density: 'phone' });
  press(h.touched());
  vi.advanceTimersByTime(100);
  finger(h.touched(), 'pointerdown');
  vi.advanceTimersByTime(LONG_PRESS_MS);
  expect(await waiting(h.tile)).toBe(false);
  finger(h.touched(), 'pointermove', { clientY: 20 });
  finger(h.touched(), 'pointerup', { clientY: 20 });
  click(h.touched());
  vi.advanceTimersByTime(2_000);
  // while the finger moves, and when it is lifted
  expect(h.asked()).toEqual(['slide', 'slide']);
});
