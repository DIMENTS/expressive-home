// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { PopupTarget, TapAction, TileSpec } from '../../../src/dashboard/types';
import type { Device } from '../../../src/homey/types';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import type { FlowTapDetail } from '../../../src/ui/tiles/tile-base';
import { cap, device } from '../../helpers/build';
import { guards } from '../../helpers/devices';
import { inside } from '../../helpers/mount';
import { HOLD_GO_MS, type MhHoldButton } from '../../../src/ui/parts/hold-button';
import { fakeContext } from '../../helpers/ui-context';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const lamp = device({ id: 'lamp', name: 'Leeslamp', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: true })] });
const lampTile = (tap?: TapAction): TileSpec => ({ kind: 'light', id: 't-1', deviceId: 'lamp', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'onoff', ...(tap ? { tap } : {}) });
const lockTile = (tap?: TapAction, size: 'single' | 'wide' = 'single'): TileSpec => ({ kind: 'guard', id: 't-2', deviceId: 'lock', size, ...(tap ? { tap } : {}) });
const flowTap: TapAction = { do: 'flow', flowId: 'f-1', flowKind: 'flow' };

async function tile(spec: TileSpec, devices: Device[] = [lamp, guards.lock]) {
  const fake = fakeContext(devices, {}, [{ id: 'f-1', name: 'Avondsfeer', kind: 'flow', startable: true }]);
  const openBoard = vi.fn();
  fake.ctx.widgets = { boards: () => [{ id: 'own:living', name: 'Woonkamer', icon: 'weekend' }], openBoard };
  const element = createTile(spec, fake.ctx, 'comfortable') as TileElement;
  const flows: FlowTapDetail[] = [];
  element.addEventListener('tile-flow', (event) => flows.push((event as CustomEvent<FlowTapDetail>).detail));
  document.body.append(element);
  await element.updateComplete;
  return { element, ...fake, openBoard, flows, face: inside(element, '.face') };
}

test('a lamp that starts a flow does not switch, and says so instead of on or off', async () => {
  const s = await tile(lampTile(flowTap));
  s.face.click();
  expect(s.actions.toggle).not.toHaveBeenCalled();
  expect(s.flows).toEqual([{ flowId: 'f-1', flowKind: 'flow', name: 'Avondsfeer', guardedBy: null, held: false, by: 'tap' }]);
  expect(s.face.hasAttribute('aria-pressed')).toBe(false);
  expect(s.face.getAttribute('aria-label')).toMatch(/^Leeslamp, Aan.*, tik: start Avondsfeer$/);
});

test('a tile can open a dashboard, open its window or do nothing', async () => {
  const board = await tile(lampTile({ do: 'board', boardId: 'own:living' }));
  board.face.click();
  expect([board.openBoard.mock.calls, board.actions.toggle.mock.calls.length]).toEqual([[['own:living']], 0]);
  const open = await tile(lampTile({ do: 'open' }));
  open.face.click();
  expect(open.actions.openDevice).toHaveBeenCalledWith('lamp');
  const none = await tile(lampTile({ do: 'nothing' }));
  none.face.click();
  inside(none.element, '.face').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  expect([none.actions.toggle.mock.calls.length, none.actions.openDevice.mock.calls.length]).toEqual([0, 0]);
  expect(none.face.getAttribute('aria-label')).toContain('tik doet niets');
});

test('a dashboard that is gone: the tile does what it did', async () => {
  const s = await tile(lampTile({ do: 'board', boardId: 'own:gone' }));
  s.face.click();
  expect([s.openBoard.mock.calls.length, s.actions.toggle.mock.calls.length]).toEqual([0, 1]);
  expect(s.face.getAttribute('aria-pressed')).toBe('true');
});

test('a tile that opens a pop-up never switches, also where nothing can open one', async () => {
  for (const target of [{ boardId: 'own:living' }, { zoneId: 'kitchen' }]) {
    const s = await tile(lampTile({ do: 'popup', ...target }));
    s.face.click();
    s.face.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect([s.actions.toggle.mock.calls.length, s.actions.openDevice.mock.calls.length, s.openBoard.mock.calls.length]).toEqual([0, 0, 0]);
    expect(s.face.hasAttribute('aria-pressed')).toBe(false);
  }
});

/** The same tile where pop-ups can open: these exist, by name. */
async function tileWithPopups(spec: TileSpec, names: Record<string, string>, devices: Device[] = [lamp, guards.lock]) {
  const s = await tile(spec, devices);
  const open = vi.fn<(target: PopupTarget) => void>();
  s.ctx.popups = { name: (target) => names[JSON.stringify(target)] ?? null, open };
  s.element.requestUpdate();
  await s.element.updateComplete;
  return { ...s, open };
}

test('a tile opens a pop-up with a tap or the keyboard, says which, and switches nothing', async () => {
  const targets: [PopupTarget, string][] = [[{ boardId: 'own:garden', sectionId: 's-1' }, 'Verlichting'], [{ boardId: 'own:garden' }, 'Tuin'], [{ zoneId: 'kitchen' }, 'Keuken']];
  for (const [target, name] of targets) {
    const s = await tileWithPopups(lampTile({ do: 'popup', ...target }), { [JSON.stringify(target)]: name });
    expect(s.face.getAttribute('aria-label')).toMatch(new RegExp(`^Leeslamp, Aan.*, tik: opent pop-up ${name}$`));
    s.face.click();
    s.face.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    s.face.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    expect(s.open.mock.calls).toEqual([[target], [target], [target]]);
    expect([s.actions.toggle.mock.calls.length, s.actions.openDevice.mock.calls.length, s.openBoard.mock.calls.length]).toEqual([0, 0, 0]);
  }
});

test('a pop-up that is gone is asked for all the same, so the app can say so', async () => {
  const s = await tileWithPopups(lampTile({ do: 'popup', boardId: 'own:gone' }), {});
  expect(s.face.getAttribute('aria-label')).toMatch(/tik: deze pop-up bestaat niet meer$/);
  s.face.click();
  expect([s.open.mock.calls, s.actions.toggle.mock.calls.length]).toEqual([[[{ boardId: 'own:gone' }]], 0]);
});

test('a lock with a pop-up opens that with a tap and its own window by holding; its button still asks to be held', async () => {
  const target = { zoneId: 'hall' };
  const s = await tileWithPopups(lockTile({ do: 'popup', ...target }, 'wide'), { [JSON.stringify(target)]: 'Hal' });
  s.face.click();
  expect([s.open.mock.calls, s.actions.guard.mock.calls.length]).toEqual([[[target]], 0]);
  const asked = vi.fn();
  s.element.addEventListener('confirm-danger', asked);
  const unlock = [...s.element.shadowRoot!.querySelectorAll<MhHoldButton>('mh-hold-button')].find((button) => button.guarded)!;
  unlock.shadowRoot!.querySelector('button')!.click();
  expect([asked.mock.calls.length, s.actions.guard.mock.calls.length, s.open.mock.calls.length]).toEqual([1, 0, 1]);
  inside(s.element, '.tile').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, clientX: 5, clientY: 5 }));
  vi.advanceTimersByTime(HOLD_GO_MS);
  expect([s.actions.openDevice.mock.calls, s.actions.guard.mock.calls.length, s.open.mock.calls.length]).toEqual([[['lock']], 0, 1]);
});

test('a red tile with a pop-up opens the window of its device, and says so', async () => {
  const smoke = device({ id: 'smoke', name: 'Rookmelder', deviceClass: 'sensor', caps: [cap('alarm_smoke', { type: 'boolean', value: true })] });
  const target = { boardId: 'own:garden' };
  const spec: TileSpec = { kind: 'generic', id: 't-3', deviceId: 'smoke', size: 'single', capabilityId: 'alarm_smoke', tap: { do: 'popup', ...target } };
  const s = await tileWithPopups(spec, { [JSON.stringify(target)]: 'Tuin' }, [smoke]);
  expect(s.element.state).toBe('danger');
  s.face.click();
  expect([s.open.mock.calls.length, s.actions.openDevice.mock.calls]).toEqual([0, [['smoke']]]);
  expect(s.face.getAttribute('aria-label')).toMatch(/tik: opent het venster$/);
});

test('while editing a tap on a tile with a pop-up chooses the tile', async () => {
  const target = { boardId: 'own:garden' };
  const s = await tileWithPopups(lampTile({ do: 'popup', ...target }), { [JSON.stringify(target)]: 'Tuin' });
  s.element.editing = true;
  await s.element.updateComplete;
  const menus: unknown[] = [];
  s.element.addEventListener('tile-menu', (event) => menus.push(event));
  inside(s.element, '.face').click();
  expect([menus.length, s.open.mock.calls.length]).toEqual([1, 0]);
});

test('a flow on a lock names the lock for the question, and holding starts it at once', async () => {
  const s = await tile(lockTile(flowTap));
  s.face.click();
  expect(s.flows).toEqual([{ flowId: 'f-1', flowKind: 'flow', name: 'Avondsfeer', guardedBy: 'Voordeur', held: false, by: 'tap' }]);
  const box = inside(s.element, '.tile');
  box.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, clientX: 5, clientY: 5 }));
  vi.advanceTimersByTime(1_000);
  expect(s.flows.at(-1)).toEqual({ flowId: 'f-1', flowKind: 'flow', name: 'Avondsfeer', guardedBy: 'Voordeur', held: true, by: 'hold' });
  expect(s.actions.openDevice).not.toHaveBeenCalled();
});

test('a right click on a lock with a flow opens its window and never starts the flow', async () => {
  const s = await tile(lockTile(flowTap));
  const box = inside(s.element, '.tile');
  box.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  expect(s.flows).toEqual([]);
  expect(s.actions.openDevice).toHaveBeenCalledWith('lock');
});

test('on a lock with a flow, holding takes as long as a guarded button; the menu of a long touch does not cut it short', async () => {
  const s = await tile(lockTile(flowTap));
  const box = inside(s.element, '.tile');
  box.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, clientX: 5, clientY: 5 }));
  vi.advanceTimersByTime(600);
  // a phone says a long touch is a menu, while the finger is still down
  box.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  expect([s.flows, s.actions.openDevice.mock.calls.length]).toEqual([[], 0]);
  vi.advanceTimersByTime(HOLD_GO_MS - 600);
  expect(s.flows).toEqual([{ flowId: 'f-1', flowKind: 'flow', name: 'Avondsfeer', guardedBy: 'Voordeur', held: true, by: 'hold' }]);
  expect(s.actions.openDevice).not.toHaveBeenCalled();
});

test('a second finger stops a hold on a lock with a flow', async () => {
  const s = await tile(lockTile(flowTap));
  const box = inside(s.element, '.tile');
  box.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, isPrimary: true, clientX: 5, clientY: 5 }));
  box.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 2, isPrimary: false, clientX: 40, clientY: 5 }));
  vi.advanceTimersByTime(2_000);
  expect([s.flows, s.actions.openDevice.mock.calls.length]).toEqual([[], 0]);
});

test('while editing a tap opens the menu, whatever the tile does', async () => {
  const s = await tile(lampTile(flowTap));
  s.element.editing = true;
  await s.element.updateComplete;
  const menus: unknown[] = [];
  s.element.addEventListener('tile-menu', (event) => menus.push(event));
  inside(s.element, '.face').click();
  expect([menus.length, s.flows.length]).toEqual([1, 0]);
});
