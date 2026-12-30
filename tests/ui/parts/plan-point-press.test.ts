// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import type { DeviceTileSpec, TileSpec } from '../../../src/dashboard/types';
import { fitOf } from '../../../src/plan/geometry';
import type { UiContext } from '../../../src/ui/app/context';
import type { PointView } from '../../../src/ui/model/plan-view';
import { HOLD_DIM_MS } from '../../../src/ui/parts/hold-dim';
import { LONG_PRESS_MS } from '../../../src/ui/parts/long-press';
import type { MhPlanPoint } from '../../../src/ui/parts/plan-point';
import '../../../src/ui/parts/plan-point';
import { FLOW_FEEDBACK_MS } from '../../../src/ui/parts/tile-press';
import { createTile } from '../../../src/ui/tiles/registry';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import { cap, device } from '../../helpers/build';
import { inside, key, mount, record } from '../../helpers/mount';
import { goneIn, pointIn } from '../../helpers/plan-points';
import { doGesture, OWN_TABLE, PRESS_GESTURES, PRESS_TABLE, pressContext, type Asked, type PressCase, type PressGesture } from '../../helpers/press-table';
import { fakeContext } from '../../helpers/ui-context';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

const FIT = fitOf({ w: 1000, h: 400 }, { w: 1000, h: 400 }, false);
const ALL: readonly PressCase[] = [...PRESS_TABLE, ...OWN_TABLE];
const caseOf = (name: string): PressCase => {
  const found = ALL.find((one) => one.name === name);
  if (!found) throw new Error(`no case ${name}`);
  return found;
};

const put = (ctx: UiContext, view: PointView, props: Partial<MhPlanPoint> = {}): Promise<MhPlanPoint> => mount<MhPlanPoint>('mh-plan-point', { ctx, view, fit: FIT, ...props });
const shown = (one: PressCase, props: Partial<MhPlanPoint> = {}): Promise<MhPlanPoint> => { const ctx = pressContext(one); return put(ctx, pointIn(ctx, one.spec), props); };
const button = (point: MhPlanPoint): HTMLElement => inside(point, 'button.touch');
const finger = (on: EventTarget, type: string, init: PointerEventInit = {}): void => {
  on.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, cancelable: true, pointerId: 1, isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: 40, clientY: 40, ...init }));
};
const click = (on: EventTarget): void => { on.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true, detail: 1, clientX: 40, clientY: 40 })); };
/** Everything that was asked for so far, by name. */
const askedOf = (ctx: UiContext): string[] => [
  ...Object.entries(ctx.actions).flatMap(([name, spy]) => vi.mocked(spy).mock.calls.map(() => name)),
  ...[ctx.widgets?.openBoard, ctx.popups?.open].flatMap((spy) => (spy ? vi.mocked(spy).mock.calls.map(() => 'window') : [])),
];

describe('what a press on a point does is what it does on the tile', () => {
  test.each(ALL.map((one) => [one.name, one] as const))('%s', async (_name, one) => {
    const point = await shown(one);
    expect(point.view!.tone === 'alarm').toBe(one.red);
    const asked = {} as Record<PressGesture, Asked>;
    for (const gesture of PRESS_GESTURES) asked[gesture] = await doGesture(point, button(point), gesture);
    expect(asked).toEqual(one.expected);
    // a guarded device is only ever told something by the button that is held in its window
    expect(vi.mocked(point.ctx!.actions.guard)).not.toHaveBeenCalled();
  });

  test('whichever way it is shown, and however small', async () => {
    const one = caseOf('a lock, tap: flow');
    for (const spot of [{ look: 'dot' }, { look: 'value' }, { look: 'icon', size: 'small', text: 'none' }] as const) {
      const ctx = pressContext(one);
      const point = await put(ctx, pointIn(ctx, one.spec, spot));
      for (const gesture of ['tap', 'hold 0.8 s', 'right click'] as const) expect([spot.look, gesture, await doGesture(point, button(point), gesture)]).toEqual([spot.look, gesture, one.expected[gesture]]);
    }
  });
});

describe('a finger that slid the plan or pinched it', () => {
  const CASES = ['a lamp, tap: none', 'a lamp, double: board', 'a plug, tap: flow', 'a button, tap: none', 'a lock, tap: none', 'a lock, tap: flow', 'a lock, hold: flow', 'a garage door in alarm, tap: none', 'an alarm, tap: board'];

  test.each(CASES)('gives no tap, no press and no menu when it is lifted: %s', async (name) => {
    const point = await shown(caseOf(name));
    const events = [...record(point, 'tile-flow'), ...record(point, 'tile-menu')];
    finger(button(point), 'pointerdown');
    vi.advanceTimersByTime(100);
    point.slid();
    vi.advanceTimersByTime(2_000);
    finger(button(point), 'pointerup');
    click(button(point));
    button(point).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, button: 2 }));
    click(inside(point, '.more'));
    await vi.advanceTimersByTimeAsync(2_000);
    expect([askedOf(point.ctx!), events]).toEqual([[], []]);
  });

  test('is forgotten with the next one, and with a key', async () => {
    const lamp = caseOf('a lamp, tap: none');
    const point = await shown(lamp);
    point.slid();
    expect(await doGesture(point, button(point), 'tap')).toEqual(lamp.expected.tap);
    point.slid();
    expect(await doGesture(point, button(point), 'enter')).toEqual(lamp.expected.enter);
  });

  test('also ends what a flow would have started', async () => {
    const { ctx } = fakeContext([], {}, [{ id: 'f1', name: 'Avondsfeer', kind: 'flow', startable: true }]);
    const point = await put(ctx, pointIn(ctx, { kind: 'flow', id: 't-flow', flowId: 'f1', flowKind: 'flow', size: 'single' }));
    finger(button(point), 'pointerdown');
    point.slid();
    finger(button(point), 'pointerup');
    click(button(point));
    expect(ctx.actions.startFlow).not.toHaveBeenCalled();
  });
});

test('the one difference: held and slid, a narrow tile dims its lamp; its point opens the window, and dims nothing', async () => {
  const one = caseOf('a lamp, tap: none');
  const hold = async (on: HTMLElement): Promise<void> => {
    finger(on, 'pointerdown');
    vi.advanceTimersByTime(HOLD_DIM_MS);
    finger(on, 'pointermove', { clientY: 48 });
    vi.advanceTimersByTime(LONG_PRESS_MS);
    finger(on, 'pointermove', { clientY: 140 });
    finger(on, 'pointerup', { clientY: 140 });
    await vi.advanceTimersByTimeAsync(1_000);
  };
  const tile = createTile(one.spec, pressContext(one), 'phone') as TileElement;
  document.body.append(tile);
  await tile.updateComplete;
  await hold(inside(tile, '.tile'));
  expect([...new Set(askedOf(tile.ctx))]).toEqual(['slide']);
  const point = await shown(one);
  await hold(button(point));
  expect(askedOf(point.ctx!)).toEqual(['openDevice']);
});

test('while the dashboard is arranged a tap or a key asks for the menu of the tile, and nothing else does anything', async () => {
  const flow: TileSpec = { kind: 'flow', id: 't-flow', flowId: 'f1', flowKind: 'flow', size: 'single' };
  const { ctx } = fakeContext([], {}, [{ id: 'f1', name: 'Avondsfeer', kind: 'flow', startable: true }]);
  const points = [await shown(caseOf('a lamp, tap: none'), { editing: true }), await shown(caseOf('a lock, hold: flow'), { editing: true }), await put(ctx, pointIn(ctx, flow), { editing: true }), await put(ctx, goneIn(ctx, 'Radio'), { editing: true })];
  for (const point of points) {
    const menus = record(point, 'tile-menu');
    const { tileId } = point.view!;
    click(button(point));
    key(button(point), 'Enter');
    expect(menus).toEqual([{ tileId }, { tileId }]);
    finger(button(point), 'pointerdown');
    await vi.advanceTimersByTimeAsync(2_000);
    finger(button(point), 'pointerup');
    button(point).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, button: 2 }));
    expect([menus.length, askedOf(point.ctx!), point.shadowRoot!.querySelector('.more')]).toEqual([2, [], null]);
  }
});

describe('a flow on the plan', () => {
  const spec: TileSpec = { kind: 'flow', id: 't-flow', flowId: 'f1', flowKind: 'advanced', size: 'single' };
  const flows = [{ id: 'f1', name: 'Avondsfeer', kind: 'advanced' as const, startable: true }];

  test('starts with a tap, and shows for a moment what came of it', async () => {
    const { ctx, actions } = fakeContext([], {}, flows);
    const point = await put(ctx, pointIn(ctx, spec));
    click(button(point));
    await vi.advanceTimersByTimeAsync(0);
    await point.updateComplete;
    expect([actions.startFlow.mock.calls, inside(point, 'mh-icon').getAttribute('name')]).toEqual([[['f1', 'advanced']], 'check_circle']);
    await vi.advanceTimersByTimeAsync(FLOW_FEEDBACK_MS);
    expect(inside(point, 'mh-icon').getAttribute('name')).toBe(point.view!.icon);
    actions.startFlow.mockResolvedValue(false);
    key(button(point), 'Enter');
    await vi.advanceTimersByTimeAsync(0);
    expect(inside(point, 'mh-icon').getAttribute('name')).toBe('error');
  });

  test('that is a dot has an icon for as long as there is something to say', async () => {
    const { ctx } = fakeContext([], {}, flows);
    const point = await put(ctx, pointIn(ctx, spec, { look: 'dot' }));
    const seen = (): (string | null)[] => [inside(point, '.face').className, point.shadowRoot!.querySelector('.face mh-icon')?.getAttribute('name') ?? null];
    expect(seen()).toEqual(['face dot normal', null]);
    click(button(point));
    await vi.advanceTimersByTimeAsync(0);
    await point.updateComplete;
    expect(seen()).toEqual(['face sign normal', 'check_circle']);
    await vi.advanceTimersByTimeAsync(FLOW_FEEDBACK_MS);
    await point.updateComplete;
    expect(seen()).toEqual(['face dot normal', null]);
  });

  test('has no window, so no button for more; and starts nothing without the right to', async () => {
    const { ctx, actions } = fakeContext([], { canStartFlows: false }, flows);
    const point = await put(ctx, pointIn(ctx, spec));
    expect([button(point).getAttribute('aria-disabled'), button(point).hasAttribute('disabled'), point.shadowRoot!.querySelector('.more')]).toEqual(['true', false, null]);
    click(button(point));
    finger(button(point), 'pointerdown');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(actions.startFlow).not.toHaveBeenCalled();
  });
});

describe('something that is gone', () => {
  test('does nothing, and says so', async () => {
    const { ctx, actions } = fakeContext([]);
    const point = await put(ctx, goneIn(ctx, 'Radio'));
    expect([button(point).getAttribute('aria-disabled'), button(point).getAttribute('aria-label'), point.shadowRoot!.querySelector('.more')]).toEqual(['true', 'Radio, niet meer op je Homey', null]);
    for (const gesture of ['tap', 'hold 0.8 s', 'enter'] as const) {
      ctx.widgets = { boards: () => [], openBoard: vi.fn() };
      ctx.popups = { name: () => null, open: vi.fn() };
      expect([gesture, await doGesture(point, button(point), gesture)]).toEqual([gesture, []]);
    }
    expect(actions.openDevice).not.toHaveBeenCalled();
  });

  test('is a device again when the hub has it again, on the same place, and the other way round', async () => {
    const lamp = device({ id: 'lamp', name: 'Leeslamp', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: true })] });
    const spec: DeviceTileSpec = { kind: 'light', id: 't-gone', deviceId: 'lamp', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' };
    const { ctx, actions } = fakeContext([lamp]);
    const point = await put(ctx, goneIn(ctx, 'Leeslamp'));
    point.view = pointIn(ctx, spec);
    await point.updateComplete;
    click(button(point));
    click(inside(point, '.more'));
    expect([actions.toggle.mock.calls.length, actions.openDevice.mock.calls]).toEqual([1, [['lamp']]]);
    point.view = goneIn(ctx, 'Leeslamp');
    await point.updateComplete;
    click(button(point));
    finger(button(point), 'pointerdown');
    await vi.advanceTimersByTimeAsync(2_000);
    expect([actions.toggle.mock.calls.length, actions.openDevice.mock.calls.length]).toEqual([1, 1]);
  });
});

test('what a gesture leads to is looked at anew when something of the hub came or went', async () => {
  const one = caseOf('a lamp, tap: flow');
  const { ctx, store, flush } = fakeContext([one.device], {}, [...pressContext(one).store.getSnapshot()!.flows]);
  const point = await put(ctx, pointIn(ctx, one.spec));
  const flows = record(point, 'tile-flow');
  click(button(point));
  store.load({ ...store.getSnapshot()!, flows: [] });
  flush();
  await point.updateComplete;
  click(button(point));
  expect([flows.length, askedOf(ctx)]).toEqual([1, ['openDevice']]);
});

test('off the page nothing that was begun still happens', async () => {
  const point = await shown(caseOf('a lamp, tap: none'));
  finger(button(point), 'pointerdown');
  point.remove();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(askedOf(point.ctx!)).toEqual([]);
  document.body.append(point);
  finger(button(point), 'pointerdown');
  // the window around it closes
  point.letGo();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(askedOf(point.ctx!)).toEqual([]);
});
