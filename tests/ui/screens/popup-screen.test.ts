// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { generateDashboard } from '../../../src/dashboard/generate';
import type { PopupTarget, TileSpec } from '../../../src/dashboard/types';
import { toSnapshot } from '../../../src/homey/map';
import type { CapabilityValue, HomeySnapshot } from '../../../src/homey/types';
import { t } from '../../../src/i18n';
import { createSmartClock, HOLD_MS, type Watch } from '../../../src/smart/clock';
import { sectionShow } from '../../../src/layout/smart';
import type { ScreenKind } from '../../../src/smart/screens';
import { OVERVIEW_ID, type DashboardLayout, type HubLayout, type SectionLayout, type TileLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import { NOTHING_FREE, type FreePlaces } from '../../../src/theme/css/free-places';
import type { CameraAccess, UiContext } from '../../../src/ui/app/context';
import { RUSTIG_STYLE } from '../../../src/ui/apply-theme';
import { photoGround } from '../../../src/ui/model/photo-ground';
import { findPopup, popupKey } from '../../../src/ui/model/popup-view';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import { POPUP_PARTS } from '../../../src/ui/part-names';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { HOLD_GO_MS } from '../../../src/ui/parts/hold-button';
import { HOLD_DIM_MS } from '../../../src/ui/parts/hold-dim';
import type { MhPlanPoint } from '../../../src/ui/parts/plan-point';
import type { MhPopup } from '../../../src/ui/parts/popup';
import type { MhHero } from '../../../src/ui/screens/hero';
import { alarmStyles } from '../../../src/ui/screens/popup-alarms';
import { POPUP_CLOSE_MS, type MhPopupScreen } from '../../../src/ui/screens/popup-screen';
import type { MhSection } from '../../../src/ui/screens/section';
import type { MhOwnWidget } from '../../../src/ui/tiles/own-widget';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import type { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import '../../../src/ui/tiles/index';
import '../../../src/ui/screens/popup-screen';
import { parseWidgetFile } from '../../../src/widgets/widget-file';
import '../../helpers/shadow-focus';
import { cap, device } from '../../helpers/build';
import { cameras } from '../../helpers/cameras';
import { deepAll, deepText } from '../../helpers/deep';
import { board, flowTile, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../../helpers/layout';
import { key, mount, record } from '../../helpers/mount';
import { fakeFiles, filesContext } from '../../helpers/files';
import { backdrop, roomPhoto } from '../../helpers/photos';
import { planRoom } from '../../helpers/plan-section';
import { aFloor, aSpot } from '../../helpers/plans';
import { fakeSight } from '../../helpers/sight';
import { fakeContext } from '../../helpers/ui-context';

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); });
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const lamp = (id: string, deviceId: string) => tileLayout({ kind: 'light', id, deviceId, size: 'wide' } as TileSpec);
const lock = (id: string) => tileLayout({ kind: 'guard', id, deviceId: 'hall-lock', size: 'wide' } as TileSpec);
const note = (id: string) => tileLayout({ kind: 'widget', id, size: 'wide', widget: 'note', settings: { text: 'Dag' } });
const camera = (id: string, deviceId: string) => tileLayout({ kind: 'camera', id, deviceId, size: 'wide' });
/** Shown while it is hotter outside than it ever is. */
const NEVER = [{ value: { deviceId: 'garden-outside', capabilityId: 'measure_temperature' }, above: 90 }];

const LAMPS = { boardId: 'd-2', sectionId: 'own:lamps' };
const MORE = { boardId: 'd-2', sectionId: 'own:more' };
const LOCK = { boardId: 'd-2', sectionId: 'own:lock' };
const garden = (sections: SectionLayout[], partial: Partial<DashboardLayout> = {}): HubLayout => hubLayout([overview(null), board('d-2', sections, { name: 'Buiten', ...partial })]);
const lamps = (partial: Partial<SectionLayout> = {}): SectionLayout => ownSection('own:lamps', [lamp('t-1', 'living-ceiling'), lamp('t-2', 'living-mood')], { name: 'Lampen', icon: 'lightbulb', ...partial });
const usual = (): HubLayout => garden([lamps(), ownSection('own:more', [lamp('t-3', 'kitchen-ceiling')], { name: 'Meer' }), ownSection('own:lock', [lock('t-4')], { name: 'Deur' })]);

/** Every tile and every section of a layout, to look at. */
function watchOf(layout: HubLayout): Watch {
  const all = layout.dashboards.flatMap((one) => (one.sections ?? []));
  return {
    tiles: all.flatMap((section) => section.tiles.map((tile) => ({ spec: { ...tile.spec, id: tile.id, ...(tile.show ? { show: tile.show } : {}), ...(tile.screens ? { screens: tile.screens } : {}) } as TileSpec, sectionId: section.id }))),
    sections: all.map((section) => ({ id: section.id, tileIds: section.tiles.map((tile) => tile.id), ...sectionShow(section) })),
  };
}

/** The example house with this layout, and the screen of its pop-ups over it. */
async function house(layout: HubLayout = usual(), props: Partial<MhPopupScreen> = {}, change: (snapshot: HomeySnapshot) => void = () => {}, more: Partial<UiContext> = {}) {
  const snapshot = toSnapshot(houseRaw('nl'));
  change(snapshot);
  const fake = fakeContext(Object.values(snapshot.devices), {}, snapshot.flows);
  fake.store.load(snapshot);
  fake.flush();
  const ctx: UiContext = { ...fake.ctx, ...more };
  const source = () => ({ layout, dashboard: generateDashboard(snapshot, { grouping: 'type', locale: t.locale }), snapshot, t });
  const viewOf = (target: PopupTarget) => {
    const view = findPopup(source(), target);
    if (!view) throw new Error('there is no such pop-up');
    return view;
  };
  fake.smart.watch(watchOf(layout));
  const screen = await mount<MhPopupScreen>('mh-popup-screen', { ctx, ...props });
  const drawn = async () => {
    for (let round = 0; round < 6; round += 1) {
      await screen.updateComplete;
      await Promise.all(deepAll(screen, '*').map((element) => (element as { updateComplete?: Promise<unknown> }).updateComplete));
    }
  };
  const show = async (target: PopupTarget | null, partial: Partial<MhPopupScreen> = {}) => {
    Object.assign(screen, { view: target && viewOf(target), ...partial });
    await drawn();
  };
  const closed = async () => {
    await show(null);
    vi.advanceTimersByTime(POPUP_CLOSE_MS);
    await drawn();
  };
  const report = async (deviceId: string, capabilityId: string, value: CapabilityValue) => {
    fake.store.apply({ type: 'capability', deviceId, capabilityId, value, at: null });
    fake.flush();
    await drawn();
  };
  const popup = screen.shadowRoot!.querySelector<MhPopup>('mh-popup')!;
  return { ...fake, ctx, screen, popup, show, closed, report, drawn, viewOf };
}

type House = Awaited<ReturnType<typeof house>>;
const sections = (popup: MhPopup): MhSection[] => [...popup.querySelectorAll<MhSection>(':scope > mh-section')];
const tilesIn = (root: ParentNode): TileElement[] => deepAll(root, '[data-tile-id]') as unknown as TileElement[];
const tileIds = (root: ParentNode): string[] => tilesIn(root).filter((tile) => !tile.hidden).map((tile) => tile.spec.id);
const head = (popup: MhPopup): [string, string] => [popup.heading, popup.sub];
const NOTHING = 'Hier is nu niets te zien.';

// ----- one section -----

test('a section stands in one frame without a head of its own; the window has its name, its dashboard and its count', async () => {
  const s = await house();
  await s.show(LAMPS);
  const [section, ...rest] = sections(s.popup);
  expect([s.popup.open, s.popup.size, s.popup.icon, rest.length]).toEqual([true, 'section', 'lightbulb', 0]);
  expect(head(s.popup)).toEqual(['Lampen', 'Buiten · 1 aan']);
  expect(tileIds(section!)).toEqual(['t-1', 't-2']);
  expect([section!.shadowRoot!.querySelector('.head'), deepAll(s.popup, 'mh-section-menu').length]).toEqual([null, 0]);
});

test('the section of the Overzicht the app makes itself says what goes on in it, and that follows the lamps', async () => {
  const s = await house();
  await s.show({ boardId: OVERVIEW_ID, sectionId: 'type:lights' });
  expect(head(s.popup)).toEqual(['Verlichting', 'Overzicht · 4 aan']);
  await s.report('living-reading', 'onoff', false);
  expect(s.popup.sub).toBe('Overzicht · 3 aan');
});

test('a title with values is filled in at the top of the window and follows its values, also those of the tiles', async () => {
  const title = { text: '{on} van {count}, buiten {out:number}°', slots: { out: { deviceId: 'garden-outside' } } };
  const s = await house(garden([lamps({ title, counter: false })]));
  await s.show(LAMPS);
  expect(head(s.popup)).toEqual(['1 van 2, buiten 11,4°', 'Buiten']);
  await s.report('living-mood', 'onoff', true);
  await s.report('garden-outside', 'measure_temperature', 3);
  expect(head(s.popup)).toEqual(['2 van 2, buiten 3°', 'Buiten']);
});

test('a section its own conditions hide is there, as it was asked for; the tiles their conditions hide are not', async () => {
  const s = await house(garden([lamps({ show: NEVER, tiles: [lamp('t-1', 'living-ceiling'), { ...lamp('t-2', 'living-reading'), show: NEVER }] })]));
  await s.show(LAMPS);
  // both lamps are on; what is hidden does not count
  expect([sections(s.popup)[0]!.hidden, tileIds(s.popup), s.popup.sub]).toEqual([false, ['t-1'], 'Buiten · 1 aan']);
});

test('with nothing to see now the window says so, and what can be seen again comes back by itself', async () => {
  const warm = [{ value: { deviceId: 'garden-outside', capabilityId: 'measure_temperature' }, above: 20 }];
  const s = await house(garden([lamps({ tiles: [{ ...lamp('t-1', 'living-ceiling'), show: warm }] }), ownSection('own:more', [])]));
  await s.show(LAMPS);
  expect([tileIds(s.popup), deepText(s.popup)]).toEqual([[], expect.stringContaining(NOTHING)]);
  await s.report('garden-outside', 'measure_temperature', 25);
  expect([tileIds(s.popup), deepText(s.popup).includes(NOTHING)]).toEqual([['t-1'], false]);
  await s.show(MORE);
  expect(deepText(s.popup)).toContain(NOTHING);
});

test('the last tile waits with going while it has the focus', async () => {
  const warm = [{ value: { deviceId: 'garden-outside', capabilityId: 'measure_temperature' }, above: 5 }];
  const s = await house(garden([lamps({ tiles: [{ ...lamp('t-1', 'living-ceiling'), show: warm }] })]));
  await s.show(LAMPS);
  const [tile] = tilesIn(s.popup);
  tile!.focus();
  expect(tile!.shadowRoot!.activeElement).not.toBeNull();
  await s.report('garden-outside', 'measure_temperature', 1);
  vi.advanceTimersByTime(HOLD_MS);
  await s.drawn();
  expect([s.smart.tile('t-1')!.hidden, tilesIn(s.popup), deepText(s.popup).includes(NOTHING)]).toEqual([true, [tile], false]);
  s.popup.focusStart();
  await s.drawn();
  expect([tilesIn(s.popup), deepText(s.popup).includes(NOTHING)]).toEqual([[], true]);
});

test('a whole dashboard with everything hidden, or with nothing on it, has nothing to see', async () => {
  const s = await house(garden([lamps({ show: NEVER })]));
  await s.show({ boardId: 'd-2' });
  expect([tileIds(s.popup), deepText(s.popup)]).toEqual([[], expect.stringContaining(NOTHING)]);
  const bare = await house(garden([]));
  await bare.show({ boardId: 'd-2' });
  expect(deepText(bare.popup)).toContain(NOTHING);
});

// ----- only on some screens -----

/** The same, on a screen of a kind that can become another one. */
async function houseOn(kind: ScreenKind, layout: HubLayout) {
  const s = await house(layout);
  let screen = kind;
  const smart = createSmartClock({ store: s.store, t: () => t, screen: () => screen });
  smart.watch(watchOf(layout));
  s.screen.ctx = { ...s.ctx, smart };
  return { ...s, smart, become: async (next: ScreenKind) => { screen = next; smart.refresh(); await s.drawn(); } };
}
const forPhones = { screens: ['phone' as const] };

test('a section that does not belong on this screen is there, as it was asked for; its tiles go by their own choice', async () => {
  const s = await houseOn('laptop', garden([lamps({ ...forPhones, tiles: [lamp('t-1', 'living-ceiling'), { ...lamp('t-2', 'living-reading'), ...forPhones }] })]));
  await s.show(LAMPS);
  expect([sections(s.popup)[0]!.hidden, tileIds(s.popup), s.popup.sub]).toEqual([false, ['t-1'], 'Buiten · 1 aan']);
  await s.become('phone');
  expect([tileIds(s.popup), s.popup.sub]).toEqual([['t-1', 't-2'], 'Buiten · 2 aan']);
});

test('without a tile that belongs on this screen there is nothing to see, but for one in alarm', async () => {
  const s = await houseOn('laptop', garden([lamps({ tiles: [{ ...lamp('t-1', 'living-ceiling'), ...forPhones }, { ...smoke('t-3'), ...forPhones }] })]));
  await s.show(LAMPS);
  expect([tileIds(s.popup), deepText(s.popup).includes(NOTHING)]).toEqual([[], true]);
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  expect([tileIds(s.popup), deepText(s.popup).includes(NOTHING)]).toEqual([['t-3'], false]);
  await s.report('kitchen-smoke', 'alarm_smoke', false);
  vi.advanceTimersByTime(HOLD_MS);
  await s.drawn();
  expect([tileIds(s.popup), deepText(s.popup).includes(NOTHING)]).toEqual([[], true]);
});

test('in a whole dashboard a section that does not belong on this screen is left out, as on the page', async () => {
  const s = await houseOn('laptop', garden([lamps(forPhones), ownSection('own:more', [lamp('t-3', 'kitchen-ceiling')], { name: 'Meer' })]));
  await s.show({ boardId: 'd-2' });
  expect([sections(s.popup).map((section) => section.hidden), tileIds(s.popup)]).toEqual([[true, false], ['t-3']]);
  const none = await houseOn('laptop', garden([lamps(forPhones)]));
  await none.show({ boardId: 'd-2' });
  expect(deepText(none.popup)).toContain(NOTHING);
});

test('a lock asks to be held, as on the page', async () => {
  const s = await house();
  await s.show(LOCK);
  const [button] = deepAll(s.popup, 'mh-hold-button');
  const inner = button!.shadowRoot!.querySelector('button')!;
  inner.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, isPrimary: true, button: 0, bubbles: true, composed: true }));
  vi.advanceTimersByTime(HOLD_GO_MS - 100);
  expect(s.actions.guard).not.toHaveBeenCalled();
  vi.advanceTimersByTime(200);
  expect(s.actions.guard).toHaveBeenCalledWith('hall-lock', 'locked', false);
});

// ----- it closes while something in it is held -----

const HELD = { boardId: 'd-2', sectionId: 'own:held' };
const holding = (tile: TileLayout): HubLayout => garden([ownSection('own:held', [tile], { name: 'Hal' })]);
const finger = (on: Element, type: string, y = 20) => on.dispatchEvent(new PointerEvent(type, { clientX: 20, clientY: y, pointerId: 1, isPrimary: true, button: 0, pointerType: 'touch', bubbles: true, composed: true, cancelable: true }));
/** The button that is held, however deep in a tile it is, and a tile as a whole. */
const holdButton = (s: House): HTMLElement => deepAll(s.popup, 'mh-hold-button:not(.copy)')[0]!.shadowRoot!.querySelector('button')!;
const wholeTile = (s: House): HTMLElement => tilesIn(s.popup)[0]!.shadowRoot!.querySelector('.tile')!;

const NIGHT = { value: [{ id: 'night', name: 'Nacht', zone: 'hall', devices: { 'hall-lock': ['locked'] } }], at: 1, error: null };
/** A house with one mood, which locks the front door. */
const withMood = (setMood: () => Promise<boolean>) => ({
  widgets: { boards: () => [], openBoard: () => {}, openMoods: () => {}, setMood, moods: { get: () => NIGHT, refresh: () => {}, clear: () => {}, listen: (hear: (state: unknown) => void) => { hear(NIGHT); return () => {}; } } },
}) as unknown as Partial<UiContext>;

test.each<[string, TileLayout, (s: House) => HTMLElement]>([
  ['a lock', lock('t-1'), holdButton],
  ['a mood that sets a lock', tileLayout({ kind: 'widget', id: 't-1', size: 'wide', widget: 'mood', settings: { zone: 'hall' } }), holdButton],
  ['a lock with a flow of its own', { ...lock('t-1'), tap: { do: 'flow', flowId: 'flow-0', flowKind: 'flow' } }, wholeTile],
])('what is held while the window closes does nothing any more: %s', async (_what, tile, held) => {
  const did = vi.fn(async () => true);
  const s = await house(holding(tile), {}, undefined, withMood(did));
  s.actions.guard.mockImplementation(did);
  s.screen.addEventListener('tile-flow', did);
  await s.show(HELD);
  finger(held(s), 'pointerdown');
  vi.advanceTimersByTime(HOLD_GO_MS);
  expect(did).toHaveBeenCalledTimes(1);
  finger(held(s), 'pointerup');
  vi.advanceTimersByTime(5000);
  // the same again, and now it closes under the finger: the tiles are there until it left the screen
  finger(held(s), 'pointerdown');
  vi.advanceTimersByTime(HOLD_GO_MS - 300);
  await s.show(null);
  vi.advanceTimersByTime(300);
  expect([s.popup.open, tileIds(s.popup), did.mock.calls.length]).toEqual([false, ['t-1'], 1]);
  vi.advanceTimersByTime(5000);
  await s.drawn();
  // opened again it can be held as before
  await s.show(HELD);
  finger(held(s), 'pointerdown');
  vi.advanceTimersByTime(HOLD_GO_MS);
  expect(did).toHaveBeenCalledTimes(2);
});

test('a lock on a floor plan that is held while the window closes does nothing any more either, and a lamp on it opens no window', async () => {
  planRoom({ w: 1000, h: 400 });
  const did = vi.fn();
  const flow = { do: 'flow', flowId: 'flow-0', flowKind: 'flow' } as const;
  const bulb = tileLayout({ kind: 'light', id: 't-2', deviceId: 'living-ceiling', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, { at: [aSpot({ x: 800, look: 'dot' })] });
  const s = await house(garden([ownSection('own:held', [{ ...lock('t-1'), tap: flow, at: [aSpot({ x: 200 })] }, bulb], { name: 'Hal', plan: { floors: [aFloor()] } })]));
  s.screen.addEventListener('tile-flow', did);
  const point = (at: number): HTMLElement => (deepAll(s.popup, 'mh-plan-point') as MhPlanPoint[]).find((one) => one.view!.x === at)!.shadowRoot!.querySelector<HTMLElement>('.touch')!;
  await s.show(HELD);
  finger(point(200), 'pointerdown');
  vi.advanceTimersByTime(HOLD_GO_MS);
  expect(did).toHaveBeenCalledTimes(1);
  finger(point(200), 'pointerup');
  vi.advanceTimersByTime(5000);
  for (const at of [200, 800]) {
    await s.show(HELD);
    finger(point(at), 'pointerdown');
    vi.advanceTimersByTime(300);
    await s.show(null);
    // the plan is there until the window left the screen
    expect(point(at).isConnected).toBe(true);
    vi.advanceTimersByTime(5000);
    await s.drawn();
  }
  expect([did.mock.calls.length, s.actions.openDevice.mock.calls]).toEqual([1, []]);
  // opened again it can be held as before
  await s.show(HELD);
  finger(point(200), 'pointerdown');
  vi.advanceTimersByTime(HOLD_GO_MS);
  expect(did).toHaveBeenCalledTimes(2);
});

test('a lamp that is held while the window closes follows the finger no more, and opens no window of its own', async () => {
  const s = await house(garden([ownSection('own:held', [tileLayout({ kind: 'light', id: 't-1', deviceId: 'living-ceiling', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' })])]));
  await s.show(HELD);
  finger(wholeTile(s), 'pointerdown');
  vi.advanceTimersByTime(HOLD_DIM_MS);
  await s.drawn();
  const dimmers = () => s.screen.shadowRoot!.querySelectorAll('mh-dimmer').length;
  expect(dimmers()).toBe(1);
  await s.show(null);
  finger(wholeTile(s), 'pointermove', 220);
  finger(wholeTile(s), 'pointerup', 220);
  vi.advanceTimersByTime(300);
  await s.drawn();
  expect([dimmers(), s.actions.slide.mock.calls, s.actions.openDevice.mock.calls]).toEqual([0, [], []]);
});

test('a slider that is held while the window closes follows the finger no more', async () => {
  const s = await house();
  await s.show(LAMPS);
  const bar = deepAll(s.popup, 'mh-slider')[0]!.shadowRoot!.querySelector('.slider')!;
  bar.getBoundingClientRect = () => new DOMRect(0, 0, 200, 40);
  const drag = (type: string, x: number) => bar.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 20, pointerId: 1, isPrimary: true, button: 0, pointerType: 'touch', bubbles: true, composed: true, cancelable: true }));
  drag('pointerdown', 20);
  vi.advanceTimersByTime(HOLD_DIM_MS);
  drag('pointermove', 60);
  expect(s.actions.slide.mock.calls).toEqual([['living-ceiling', 'dim', expect.any(Number), false]]);
  await s.show(null);
  for (const x of [100, 140]) {
    drag('pointermove', x);
    vi.advanceTimersByTime(200);
  }
  drag('pointerup', 140);
  await s.drawn();
  expect(s.actions.slide).toHaveBeenCalledTimes(1);
});

test('a finger that is still down as the window closes taps nothing of the page under it where it is lifted; the next one does', async () => {
  const s = await house();
  const tapped = vi.fn();
  const under = document.createElement('button');
  under.addEventListener('click', tapped);
  document.body.append(under);
  const tap = () => under.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true, composed: true, cancelable: true }));
  await s.show(LAMPS);
  // closed with nothing on it: at once a tap is a tap
  finger(wholeTile(s), 'pointerdown');
  finger(wholeTile(s), 'pointerup');
  await s.show(null);
  tap();
  expect(tapped).toHaveBeenCalledTimes(1);

  for (const lifted of ['pointerup', 'pointercancel']) {
    tapped.mockClear();
    await s.show(LAMPS);
    finger(wholeTile(s), 'pointerdown');
    await s.closed();
    vi.advanceTimersByTime(2000);
    // its tile is gone: the browser finds what stands there now
    finger(under, lifted);
    if (lifted === 'pointerup') tap();
    expect([lifted, tapped.mock.calls.length]).toEqual([lifted, 0]);
    vi.advanceTimersByTime(100);
    finger(under, 'pointerdown');
    finger(under, 'pointerup');
    tap();
    expect([lifted, tapped.mock.calls.length]).toEqual([lifted, 1]);
  }

  // a mouse that was let go outside the browser: nobody tells; a key is no finger, and the next press is one of its own
  tapped.mockClear();
  await s.show(LAMPS);
  finger(wholeTile(s), 'pointerdown');
  await s.closed();
  under.click();
  expect(tapped).toHaveBeenCalledTimes(1);
  finger(under, 'pointerdown');
  finger(under, 'pointerup');
  tap();
  expect(tapped).toHaveBeenCalledTimes(2);
});

test('a finger that is still down as one window makes way for another taps nothing of that where it is lifted', async () => {
  const s = await house();
  const tapped = vi.fn();
  const tap = (on: Element) => on.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true, composed: true, cancelable: true }));
  await s.show(LAMPS);
  s.popup.addEventListener('click', tapped);
  // tapped on something that opens the next one: that is lifted by then
  finger(wholeTile(s), 'pointerdown');
  finger(wholeTile(s), 'pointerup');
  await s.show(MORE);
  tap(wholeTile(s));
  expect(tapped).toHaveBeenCalledTimes(1);
  finger(wholeTile(s), 'pointerdown');
  await s.show(LAMPS);
  finger(wholeTile(s), 'pointerup');
  tap(wholeTile(s));
  expect(tapped).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(100);
  // drawn anew with the same in it nothing is lost
  finger(wholeTile(s), 'pointerdown');
  await s.show(LAMPS);
  finger(wholeTile(s), 'pointerup');
  tap(wholeTile(s));
  expect(tapped).toHaveBeenCalledTimes(2);
});

test('nor does it open a menu there for as long as it lies still', async () => {
  const s = await house();
  const [menu, under] = [vi.fn(), document.createElement('div')];
  under.addEventListener('contextmenu', menu);
  document.body.append(under);
  /** What Android sends for a finger that lies still, to whatever is under it by then. */
  const lies = (): boolean => under.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true }));
  await s.show(LAMPS);
  finger(wholeTile(s), 'pointerdown');
  await s.closed();
  expect([lies(), lies(), menu.mock.calls.length]).toEqual([false, false, 0]);
  finger(under, 'pointerup');
  vi.advanceTimersByTime(100);
  expect([lies(), menu.mock.calls.length]).toEqual([true, 1]);
});

// ----- a whole dashboard -----

test('a whole dashboard has its hero at the top and its sections under each other, each with its own head and without a menu', async () => {
  const s = await house();
  await s.show({ boardId: OVERVIEW_ID });
  const names = [...s.popup.children].map((element) => element.localName);
  expect([names[0], new Set(names.slice(1))]).toEqual(['mh-hero', new Set(['mh-section'])]);
  expect([head(s.popup), s.popup.size]).toEqual([['Overzicht', ''], 'board']);
  expect(sections(s.popup).slice(0, 2).map((one) => one.shadowRoot!.querySelector('h2')!.textContent)).toEqual(['Verlichting', 'Stekkers en schakelaars']);
  expect(deepAll(s.popup, 'mh-section-menu')).toHaveLength(0);
});

test('the chart chosen for the hero comes along, and a section that is hidden stays hidden', async () => {
  const layout = garden([lamps({ show: NEVER }), ownSection('own:more', [lamp('t-3', 'kitchen-ceiling')], { name: 'Meer' })]);
  const s = await house({ ...layout, dashboards: layout.dashboards.map((one) => (one.id === OVERVIEW_ID ? { ...one, chart: 'battery' as const } : one)) });
  await s.show({ boardId: OVERVIEW_ID });
  expect(s.popup.querySelector<MhHero>('mh-hero')!.chart).toBe('battery');
  await s.show({ boardId: 'd-2' });
  expect(sections(s.popup).map((one) => one.hidden)).toEqual([true, false]);
});

test('the hero in a window is told how close together everything stands, as its sections are', async () => {
  const s = await house();
  await s.show({ boardId: OVERVIEW_ID }, { density: 'compact' });
  expect(new Set([s.popup.querySelector<MhHero>('mh-hero')!, ...sections(s.popup)].map((block) => `${block.localName} ${block.density}`))).toEqual(new Set(['mh-hero compact', 'mh-section compact']));
});

test('a dashboard of one tile is that tile, and it fills the window', async () => {
  const s = await house(garden([ownSection('own:one', [note('t-9')])], { arrangement: { kind: 'panel' } }));
  await s.show({ boardId: 'd-2' });
  const [tile, ...rest] = tilesIn(s.popup) as unknown as (TileElement & { panel: boolean })[];
  expect([tile!.spec.id, tile!.panel, rest.length, sections(s.popup).length, s.popup.size]).toEqual(['t-9', true, 0, 0, 'board']);
});

test('why flows cannot be started is said, and no longer once they can', async () => {
  const flows = garden([ownSection('own:lamps', [flowTile('t-1', 'flow-0')])]);
  const s = await house(flows);
  s.state.canStartFlows = false;
  await s.show(LAMPS);
  const note = () => sections(s.popup)[0]!.note;
  expect(note()).toBe('Deze sleutel mag geen flows starten.');
  s.state.canStartFlows = true;
  s.store.apply({ type: 'scopes', scopes: ['homey.flow.start'] });
  s.flush();
  await s.drawn();
  expect(note()).toBe('');
});

test('of flows that are not on this screen nothing is said, also in a section that was asked for', async () => {
  const s = await houseOn('laptop', garden([lamps({ ...forPhones, tiles: [lamp('t-1', 'living-ceiling'), { ...flowTile('t-2', 'flow-0'), ...forPhones }] })]));
  s.state.canStartFlows = false;
  await s.show(LAMPS);
  const said = () => [tileIds(s.popup), sections(s.popup)[0]!.note];
  expect(said()).toEqual([['t-1'], '']);
  await s.become('phone');
  expect(said()).toEqual([['t-1', 't-2'], 'Deze sleutel mag geen flows starten.']);
});

// ----- a room -----

test('a room says what its card says, without what goes wrong there', async () => {
  const s = await house();
  await s.report('living-speaker', 'speaker_playing', false);
  await s.show({ zoneId: 'living' });
  expect(head(s.popup)).toEqual(['Woonkamer', 'Kamer · 2 aan · 20,8° · 2 open']);
  expect(sections(s.popup)[0]!.shadowRoot!.querySelector('h2')!.textContent).toBe('Verlichting');
  await s.report('living-reading', 'onoff', false);
  expect(s.popup.sub).toBe('Kamer · 1 aan · 20,8° · 2 open');
  await s.show({ zoneId: 'kitchen' });
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  expect(s.popup.sub).toBe('Kamer · 1 aan');
});

test('a room without devices has nothing to see', async () => {
  const s = await house(usual(), {}, (snapshot) => { snapshot.zones['attic'] = { id: 'attic', name: 'Zolder', parentId: null, icon: 'attic' }; });
  await s.show({ zoneId: 'attic' });
  expect([head(s.popup), deepText(s.popup)]).toEqual([['Zolder', 'Kamer'], expect.stringContaining(NOTHING)]);
});

// ----- photos -----

test('a window draws no photo of a dashboard, of all of them or of a room behind what is in it: what lies there is of the window', async () => {
  const layout: HubLayout = {
    ...garden([lamps(), ownSection('own:more', [lamp('t-3', 'kitchen-ceiling')], { name: 'Meer' })], { backdrop: backdrop('avondmeer', { veil: 0 }) }),
    backdrop: backdrop('strand'), roomPhotos: { living: roomPhoto('keuken') },
  };
  const files = filesContext(fakeFiles(['avondmeer', 'strand', 'keuken'].map((name) => ({ name }))));
  const s = await house(layout, {}, undefined, { files });
  for (const target of [{ boardId: 'd-2' }, { boardId: OVERVIEW_ID }, { zoneId: 'living' }, LAMPS]) {
    await s.show(target);
    expect([target, sections(s.popup).length > 0, deepAll(s.screen, 'mh-backdrop, mh-photo').length]).toEqual([target, true, 0]);
  }
  expect(files.source.light).not.toHaveBeenCalled();
});

test('a section keeps its own photo in a window, by itself and in the whole dashboard, and gives it back when that closes', async () => {
  const layout = garden([lamps({ backdrop: backdrop('avondmeer', { veil: 40 }) }), ownSection('own:more', [lamp('t-3', 'kitchen-ceiling')], { name: 'Meer' })], { backdrop: backdrop('strand') });
  const s = await house(layout, {}, undefined, { files: filesContext(fakeFiles([{ name: 'avondmeer' }, { name: 'strand' }])) });
  const photos = (): [string, string | null, number][] => sections(s.popup).flatMap((one) => [...one.shadowRoot!.querySelectorAll('mh-backdrop')].map((own) => [one.section.id, own.section, own.veil] as [string, string | null, number]));
  for (const target of [LAMPS, { boardId: 'd-2' }]) {
    await s.show(target);
    expect([target, photos(), deepAll(s.screen, 'mh-backdrop').length]).toEqual([target, [['own:lamps', 'own:lamps', 40]], 1]);
  }
  await s.closed();
  expect([photos(), photoGround()]).toEqual([[], '']);
});

// ----- how it looks -----

test('a colour of the section counts, and otherwise the look of the dashboard under it', async () => {
  const s = await house(usual(), { sectionSeeds: { 'own:lamps': '#1d4ed8' }, mode: 'dark', look: RUSTIG_STYLE, baseSeed: '#b5452b' });
  await s.show({ boardId: 'd-2' });
  expect(sections(s.popup).map((one) => [one.seed, one.mode, one.look, one.baseSeed])).toEqual([
    ['#1d4ed8', 'dark', RUSTIG_STYLE, '#b5452b'], [null, 'dark', RUSTIG_STYLE, '#b5452b'], [null, 'dark', RUSTIG_STYLE, '#b5452b'],
  ]);
  expect(sections(s.popup)[0]!.style.getPropertyValue('--section-bg')).not.toBe('');
});

test('on a phone it comes from below', async () => {
  const s = await house(usual(), { density: 'phone' });
  await s.show(LAMPS);
  expect([s.popup.phone, sections(s.popup)[0]!.density]).toEqual([true, 'phone']);
  await s.show(LAMPS, { density: 'compact' });
  expect([s.popup.phone, sections(s.popup)[0]!.density]).toEqual([false, 'compact']);
});

test('own CSS reaches the hero, the sections and the tiles in a window, and nothing of its head', async () => {
  const s = await house();
  await s.show({ boardId: OVERVIEW_ID });
  const known = new Set(POPUP_PARTS.split(', '));
  const exported = (element: Element): string[] => (element.getAttribute('exportparts') ?? '').split(',').map((name) => name.trim());
  for (const element of [s.popup.querySelector('mh-hero')!, ...sections(s.popup)]) for (const name of exported(element)) expect([name, known.has(name)]).toEqual([name, true]);
  for (const name of ['tile', 'tile-name', 'section-title', 'hero-number', 'slider']) expect([name, known.has(name)]).toEqual([name, true]);
  expect(exported(tilesIn(s.popup)[0]!)).toContain('tile-name');
  expect([s.popup.hasAttribute('exportparts'), s.popup.shadowRoot!.querySelectorAll('[part]').length]).toEqual([false, 0]);
});

test('own CSS that frees a window draws what lies behind its content, for as long as anything is in it', async () => {
  const s = await house();
  const free = (places: Partial<FreePlaces>): UiContext => ({ ...s.ctx, box: { ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, ...places } } });
  const parts = () => [...s.popup.shadowRoot!.querySelectorAll('[part]')].map((element) => element.getAttribute('part'));
  await s.show(LAMPS, { ctx: free({ tile: 'all', section: true, hero: true, page: true, rest: true }) });
  expect(parts()).toEqual([]);
  s.screen.ctx = free({ popup: true });
  await s.drawn();
  expect(parts()).toEqual(['popup-backdrop free']);
  // it is passed up, and the rest of the window still has no name
  const known = POPUP_PARTS.split(', ');
  for (const name of ['popup-backdrop', 'free']) expect([name, s.popup.getAttribute('exportparts')!.split(', ').includes(name), known.includes(name)]).toEqual([name, true, true]);
  // in every window, and in one that leaves until it is gone: closed there is nothing that could move
  await s.show({ boardId: OVERVIEW_ID });
  expect(parts()).toEqual(['popup-backdrop free']);
  await s.show(null);
  expect(parts()).toEqual(['popup-backdrop free']);
  vi.advanceTimersByTime(POPUP_CLOSE_MS);
  await s.drawn();
  expect([parts(), s.popup.hasAttribute('exportparts')]).toEqual([[], false]);
});

// ----- the dimmer, the cameras and what is asked -----

test('a lamp that is held dims over everything, beside the window, in the colour of its section', async () => {
  const s = await house(usual(), { sectionSeeds: { 'own:lamps': '#1d4ed8' } });
  await s.show(LAMPS);
  const dim = (phase: string) => tilesIn(s.popup)[0]!.dispatchEvent(new CustomEvent('dim', {
    detail: { phase, tileId: 't-1', name: 'Plafond', icon: 'lightbulb', box: { left: 0, top: 0, width: 10, height: 10 }, from: 0.5, level: 0.5, percent: '50%' }, bubbles: true, composed: true,
  }));
  dim('start');
  await s.drawn();
  const dimmer = s.screen.shadowRoot!.querySelector<HTMLElement & { seed: string | null }>('mh-dimmer')!;
  expect([dimmer.closest('mh-popup'), dimmer.seed]).toEqual([null, '#1d4ed8']);
  await s.show(MORE);
  expect(s.screen.shadowRoot!.querySelector('mh-dimmer')).toBeNull();
});

test('the pictures of a camera in the window go on while those on the page stand still', async () => {
  const access: CameraAccess = { mode: 'served', allowed: () => true, onAllowed: () => () => {}, paused: () => false, still: () => true, onStill: () => () => {} };
  const s = await house(garden([ownSection('own:lamps', [lamp('t-1', 'living-ceiling')])]), {}, () => {}, { camera: access });
  await s.show(LAMPS);
  const ctx = tilesIn(s.popup)[0]!.ctx;
  expect([ctx.camera!.still, ctx.camera!.onStill, ctx.camera!.mode, ctx.camera!.allowed()]).toEqual([undefined, undefined, 'served', true]);
  expect([ctx.store, ctx.actions]).toEqual([s.ctx.store, s.ctx.actions]);
  // the same one every time, or every tile is drawn anew
  await s.show(LAMPS, { sectionSeeds: {} });
  expect(tilesIn(s.popup)[0]!.ctx).toBe(ctx);
});

test('the window asks to close and to go back; what is in it cannot do that by accident', async () => {
  const s = await house();
  const [closes, backs] = [record(s.screen, 'close'), record(s.screen, 'back')];
  await s.show(LAMPS, { canBack: true });
  expect(s.popup.canBack).toBe(true);
  s.popup.dispatchEvent(new CustomEvent('back', { bubbles: true, composed: true }));
  sections(s.popup)[0]!.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  expect([closes.length, backs.length]).toEqual([0, 1]);
  s.popup.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
  expect(closes).toHaveLength(1);
});

test('what a screen reader should hear is read in the window', async () => {
  const s = await house();
  await s.show(LAMPS);
  s.screen.announce('Lamp uit');
  await s.drawn();
  expect(s.popup.shadowRoot!.querySelector('[aria-live]')!.textContent).toBe('Lamp uit');
});

test('the focus can be put on the window, which stays where it is scrolled', async () => {
  const s = await house();
  await s.show(LAMPS);
  const body = s.popup.shadowRoot!.querySelector<HTMLElement>('.body')!;
  s.popup.shadowRoot!.querySelector<HTMLElement>('mh-button')!.focus();
  body.scrollTop = 40;
  s.screen.focusContent();
  expect([(s.popup.shadowRoot!.activeElement as HTMLElement).className, body.scrollTop]).toEqual(['panel', 40]);
});

test('another one in the same window is read by its name: the focus starts anew', async () => {
  const s = await house();
  await s.show(LAMPS);
  const start = vi.spyOn(s.popup, 'focusStart');
  await s.show(LAMPS, { sectionSeeds: {} });
  expect(start).not.toHaveBeenCalled();
  await s.show(MORE, { canBack: true });
  expect(start).toHaveBeenCalledTimes(1);
  expect(s.popup.shadowRoot!.activeElement?.getAttribute('role')).toBe('dialog');
});

// ----- alarms -----

const SMOKE = 'Rookmelder · Rookalarm';
const LEAK = 'Lekmelder · Wateralarm';
const smoke = (id: string) => tileLayout({ kind: 'generic', id, deviceId: 'kitchen-smoke', size: 'wide', capabilityId: 'alarm_smoke' });
const KITCHEN = { boardId: 'd-2', sectionId: 'own:kitchen' };
const kitchen = (): HubLayout => garden([ownSection('own:kitchen', [lamp('t-1', 'kitchen-ceiling'), smoke('t-9')], { name: 'Keuken' }), ownSection('own:lamps', [lamp('t-2', 'living-ceiling')], { name: 'Lampen' })]);

const alarmBox = (popup: MhPopup) => popup.querySelector<HTMLElement>(':scope > [slot="alarms"]');
const chipsIn = (popup: MhPopup) => [...alarmBox(popup)?.querySelectorAll('mh-chip') ?? []];
const labels = (popup: MhPopup) => chipsIn(popup).map((chip) => chip.textContent!.trim());
const bodyOf = (popup: MhPopup) => popup.shadowRoot!.querySelector<HTMLElement>('.body')!;
const tapOn = (chip: Element | undefined) => chip!.shadowRoot!.querySelector('button')!.click();

test('an alarm from outside the window is a label under its head, read out at once, until it is over', async () => {
  const s = await house();
  await s.show(LAMPS);
  expect(alarmBox(s.popup)).toBeNull();
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  const box = alarmBox(s.popup)!;
  expect([box.getAttribute('role'), box.getAttribute('aria-label'), labels(s.popup)]).toEqual(['alert', 'Actieve alarmen', [SMOKE]]);
  const [chip] = chipsIn(s.popup);
  expect([chip!.tone, chip!.interactive, chip!.icon, chip!.hasAttribute('part')]).toEqual(['alert', true, 'warning', false]);
  await s.report('kitchen-smoke', 'alarm_smoke', false);
  expect(alarmBox(s.popup)).toBeNull();
});

test('one that goes on already when it opens is there from the start', async () => {
  const s = await house();
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  s.screen.view = s.viewOf(LAMPS);
  await s.screen.updateComplete;
  expect(labels(s.popup)).toEqual([SMOKE]);
});

test('an alarm of a red tile that is in sight has no label; at least half of it counts', async () => {
  const sight = fakeSight();
  const s = await house(kitchen());
  await s.show(KITCHEN);
  const [body, tile] = [bodyOf(s.popup), tilesIn(s.popup)[1]!];
  expect(sight.watched(body)).toEqual([]);
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  // the browser has not said yet whether it is seen
  expect([sight.watched(body), sight.threshold(body), labels(s.popup)]).toEqual([[tile], [[0.5]], []]);
  sight.tell(body, tile, 0.5);
  await s.drawn();
  expect(labels(s.popup)).toEqual([]);
  // what is not in it is told all the same
  await s.report('kitchen-leak', 'alarm_water', true);
  expect(labels(s.popup)).toEqual([LEAK]);
});

test('below the edge it has one, that stays until the alarm is over, also when the tile comes into sight', async () => {
  const sight = fakeSight();
  const s = await house(kitchen());
  await s.show(KITCHEN);
  const [body, tile] = [bodyOf(s.popup), tilesIn(s.popup)[1]!];
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  sight.tell(body, tile, 0.49);
  await s.drawn();
  expect(labels(s.popup)).toEqual([SMOKE]);
  sight.tell(body, tile, 1);
  await s.drawn();
  expect(labels(s.popup)).toEqual([SMOKE]);
  await s.report('kitchen-smoke', 'alarm_smoke', false);
  expect([labels(s.popup), sight.watched(body)]).toEqual([[], []]);
  // the next one is looked at anew
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  expect(labels(s.popup)).toEqual([]);
  sight.tell(body, tile, 1);
  await s.drawn();
  expect(labels(s.popup)).toEqual([]);
  sight.tell(body, tile, 0);
  await s.drawn();
  expect(labels(s.popup)).toEqual([SMOKE]);
});

test('already going on when it opens, it waits for what is in sight too', async () => {
  const sight = fakeSight();
  const s = await house(kitchen());
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  await s.show(KITCHEN);
  const [body, tile] = [bodyOf(s.popup), tilesIn(s.popup)[1]!];
  expect([labels(s.popup), sight.watched(body)]).toEqual([[], [tile]]);
  sight.tell(body, tile, 0);
  await s.drawn();
  expect(labels(s.popup)).toEqual([SMOKE]);
});

test('a browser that cannot say what is in sight: every alarm has a label', async () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  const s = await house(kitchen());
  await s.show(KITCHEN);
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  expect(labels(s.popup)).toEqual([SMOKE]);
});

test('a tile of the same device that is not red tells nothing: a label', async () => {
  const sight = fakeSight();
  const s = await house(garden([ownSection('own:lamps', [sensorTile('t-1', 'kitchen-smoke', 'measure_battery')])]));
  await s.show(LAMPS);
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  expect([labels(s.popup), sight.watched(bodyOf(s.popup))]).toEqual([[SMOKE], []]);
});

test('the one tile of a dashboard is looked at as well', async () => {
  const sight = fakeSight();
  const s = await house(garden([ownSection('own:one', [smoke('t-9')])], { arrangement: { kind: 'panel' } }));
  await s.show({ boardId: 'd-2' });
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  expect([labels(s.popup), sight.watched(bodyOf(s.popup))]).toEqual([[], tilesIn(s.popup)]);
});

test('a value past the limit the owner chose is an alarm too, and attention is not', async () => {
  const outside = sensorTile('t-5', 'garden-outside');
  const s = await house(garden([lamps(), ownSection('own:more', [{ ...outside, spec: { ...outside.spec, limits: { measure_temperature: { warn: { below: 5 }, alarm: { below: 0 } } } } as TileSpec }])]));
  await s.show(LAMPS);
  await s.report('garden-outside', 'measure_temperature', 3);
  expect(labels(s.popup)).toEqual([]);
  await s.report('garden-outside', 'measure_temperature', -4);
  expect(labels(s.popup)).toEqual([expect.stringMatching(/ · onder 0/)]);
});

test('a warning never gives a label', async () => {
  const flat = device({ id: 'flat', name: 'Schakelaar', caps: [cap('alarm_battery', { type: 'boolean', title: 'Batterij', value: false })] });
  const s = await house(usual(), {}, (snapshot) => { snapshot.devices['flat'] = flat; });
  await s.show(LAMPS);
  await s.report('flat', 'alarm_battery', true);
  await s.report('kitchen-leak', 'measure_battery', 2);
  expect(labels(s.popup)).toEqual([]);
});

test('all alarms are there, in one row that moves sideways, with the first at its start', async () => {
  const alarmed = ['Echo', 'Bravo', 'Delta', 'Alfa', 'Charlie'];
  const s = await house(usual(), {}, (snapshot) => {
    for (const name of alarmed) snapshot.devices[name] = { ...snapshot.devices['kitchen-smoke']!, id: name, name };
  });
  await s.show(LAMPS);
  for (const name of alarmed.slice(0, 4)) await s.report(name, 'alarm_smoke', true);
  expect(labels(s.popup)).toEqual(['Alfa', 'Bravo', 'Delta', 'Echo'].map((name) => `${name} · Rookalarm`));
  const box = alarmBox(s.popup)!;
  expect([box.classList.contains('alarms'), alarmStyles.cssText.match(/\.alarms \{ display: flex;[^}]*overflow-x: auto/) !== null, alarmStyles.cssText.includes('flex-wrap')]).toEqual([true, true, false]);
  box.scrollLeft = 80;
  await s.report('Charlie', 'alarm_smoke', true);
  expect([labels(s.popup)[2], box.scrollLeft]).toEqual(['Charlie · Rookalarm', 80]);
  // the first one went: the row starts anew
  await s.report('Alfa', 'alarm_smoke', false);
  expect([labels(s.popup)[0], box.scrollLeft]).toEqual(['Bravo · Rookalarm', 0]);
});

test('the arrows go through the labels, as does Tab', async () => {
  const s = await house();
  await s.show(LAMPS);
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  await s.report('kitchen-leak', 'alarm_water', true);
  const [leak, smoke] = chipsIn(s.popup);
  const at = () => s.screen.shadowRoot!.activeElement;
  leak!.shadowRoot!.querySelector('button')!.focus();
  const press = (name: string) => key((at() as HTMLElement).shadowRoot!.querySelector('button')!, name);
  const went: [string, Element | null][] = [];
  for (const name of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'End', 'Home', 'ArrowLeft']) { press(name); went.push([name, at()]); }
  expect(went).toEqual([['ArrowRight', smoke], ['ArrowRight', smoke], ['ArrowLeft', leak], ['End', smoke], ['Home', leak], ['ArrowLeft', leak]]);
  // each can be reached with Tab
  expect(chipsIn(s.popup).map((chip) => chip.shadowRoot!.querySelector('button')!.tabIndex)).toEqual([0, 0]);
});

test('a tap on one of what is in it opens the window of that device; one from outside is for the page', async () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  const s = await house(kitchen());
  const asked = record(s.screen, 'open-outside');
  await s.show(KITCHEN);
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  await s.report('kitchen-leak', 'alarm_water', true);
  expect(labels(s.popup)).toEqual([LEAK, SMOKE]);
  tapOn(chipsIn(s.popup)[1]);
  expect([s.actions.openDevice.mock.calls, asked.length]).toEqual([[['kitchen-smoke']], 0]);
  tapOn(chipsIn(s.popup)[0]);
  expect([s.actions.openDevice.mock.calls.length, asked]).toEqual([1, [{ deviceId: 'kitchen-leak' }]]);
});

test('in another window what can be seen is looked at anew, and after going back too', async () => {
  const sight = fakeSight();
  const s = await house(kitchen());
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  await s.show(KITCHEN);
  const body = bodyOf(s.popup);
  sight.tell(body, tilesIn(s.popup)[1]!, 1);
  await s.drawn();
  expect(labels(s.popup)).toEqual([]);
  await s.show(LAMPS, { canBack: true });
  expect([labels(s.popup), sight.watched(body)]).toEqual([[SMOKE], []]);
  await s.show(KITCHEN, { canBack: false });
  expect([labels(s.popup), sight.watched(body)]).toEqual([[], [tilesIn(s.popup)[1]]]);
  sight.tell(body, tilesIn(s.popup)[1]!, 1);
  await s.drawn();
  expect(labels(s.popup)).toEqual([]);
});

test('the label that had the focus goes with its alarm: the focus goes to the window', async () => {
  const s = await house();
  await s.show(LAMPS);
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  chipsIn(s.popup)[0]!.shadowRoot!.querySelector('button')!.focus();
  await s.report('kitchen-smoke', 'alarm_smoke', false);
  expect([labels(s.popup), (s.popup.shadowRoot!.activeElement as HTMLElement | null)?.className]).toEqual([[], 'panel']);
});

test('the focus on a label does not keep what has to go', async () => {
  const warm = [{ value: { deviceId: 'garden-outside', capabilityId: 'measure_temperature' }, above: 5 }];
  const s = await house(garden([lamps({ tiles: [{ ...lamp('t-1', 'living-ceiling'), show: warm }] })]));
  await s.show(LAMPS);
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  chipsIn(s.popup)[0]!.shadowRoot!.querySelector('button')!.focus();
  await s.report('garden-outside', 'measure_temperature', 1);
  vi.advanceTimersByTime(HOLD_MS);
  await s.drawn();
  expect(deepText(s.popup)).toContain(NOTHING);
});

test('while it leaves its labels stay as they are, and closed it listens and looks no more', async () => {
  const sight = fakeSight();
  const s = await house(kitchen());
  await s.show(KITCHEN);
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  await s.report('kitchen-leak', 'alarm_water', true);
  const body = bodyOf(s.popup);
  await s.show(null);
  sight.tell(body, tilesIn(s.popup)[1]!, 0);
  await s.report('kitchen-leak', 'alarm_water', false);
  expect(labels(s.popup)).toEqual([LEAK]);
  vi.advanceTimersByTime(POPUP_CLOSE_MS);
  await s.drawn();
  expect([s.popup.childElementCount, sight.watched(body)]).toEqual([0, []]);
});

// ----- what stays -----

test('what is in a window stays until it is gone from the screen', async () => {
  const s = await house();
  await s.show(LAMPS);
  await s.show(null);
  expect([s.popup.open, s.popup.heading, tileIds(s.popup)]).toEqual([false, 'Lampen', ['t-1', 't-2']]);
  vi.advanceTimersByTime(POPUP_CLOSE_MS);
  await s.drawn();
  expect(s.popup.childElementCount).toBe(0);
});

test('its head stays too: the arrow of one opened from another goes with the window, not before it', async () => {
  const s = await house();
  await s.show(LAMPS, { canBack: true });
  await s.show(null, { canBack: false });
  expect(s.popup.canBack).toBe(true);
  await s.show(MORE, { canBack: false });
  expect(s.popup.canBack).toBe(false);
});

test('opened again before it is gone, it stays', async () => {
  const s = await house();
  await s.show(LAMPS);
  const [first] = tilesIn(s.popup);
  await s.show(null);
  vi.advanceTimersByTime(POPUP_CLOSE_MS / 2);
  await s.show(LAMPS);
  vi.advanceTimersByTime(POPUP_CLOSE_MS);
  await s.drawn();
  expect([s.popup.open, tilesIn(s.popup)[0]]).toEqual([true, first]);
});

test('the tiles of two windows are kept for the next time, and show what changed meanwhile', async () => {
  const s = await house();
  const first = new Map<string, TileElement>();
  for (const target of [LAMPS, MORE, LOCK]) {
    await s.show(target);
    first.set(popupKey(target), tilesIn(s.popup)[0]!);
    await s.closed();
  }
  await s.report('kitchen-ceiling', 'onoff', false);
  const same: boolean[] = [];
  for (const target of [LOCK, MORE, LAMPS]) {
    await s.show(target);
    same.push(tilesIn(s.popup)[0] === first.get(popupKey(target)));
    if (target === MORE) expect(deepText(tilesIn(s.popup)[0]!)).toContain('Uit');
    await s.closed();
  }
  expect(same).toEqual([true, true, false]);
});

test('a camera and a widget are not kept: what they fetch stops with the window', async () => {
  const s = await house(garden([ownSection('own:lamps', [lamp('t-1', 'living-ceiling'), note('t-2'), camera('t-3', 'cam-driveway')])]), {}, (snapshot) => { snapshot.devices['cam-driveway'] = cameras.mains(); });
  await s.show(LAMPS);
  const before = tilesIn(s.popup);
  expect(before.map((tile) => tile.localName)).toEqual(['mh-light-tile', 'mh-widget-tile', 'mh-camera-tile']);
  await s.closed();
  await s.show(LAMPS);
  expect(tilesIn(s.popup).map((tile, at) => tile === before[at])).toEqual([true, false, false]);
});

test('taken off the page while it leaves, it does not come back with it', async () => {
  const s = await house();
  await s.show(LAMPS);
  await s.show(null);
  s.screen.remove();
  document.body.append(s.screen);
  await s.drawn();
  expect(s.popup.childElementCount).toBe(0);
});

test('clear throws everything away, also what is still going', async () => {
  const s = await house();
  await s.show(LAMPS);
  const [first] = tilesIn(s.popup);
  await s.closed();
  await s.show(MORE);
  const [second] = tilesIn(s.popup);
  await s.show(null);
  s.screen.clear();
  await s.drawn();
  expect(s.popup.childElementCount).toBe(0);
  await s.show(LAMPS);
  expect(tilesIn(s.popup)[0]).not.toBe(first);
  await s.show(MORE);
  expect(tilesIn(s.popup)[0]).not.toBe(second);
});

test('thrown away while it is open, it goes at once when it closes and is not kept', async () => {
  const s = await house();
  await s.show(LAMPS);
  const [first] = tilesIn(s.popup);
  // the rest screen comes: this is said before the page is drawn again
  s.screen.clear();
  await s.drawn();
  expect(tilesIn(s.popup)[0]).toBe(first);
  await s.show(null);
  expect(s.popup.childElementCount).toBe(0);
  await s.show(LAMPS);
  const [second] = tilesIn(s.popup);
  expect(second).not.toBe(first);
  // and that was for once
  await s.closed();
  await s.show(LAMPS);
  expect(tilesIn(s.popup)[0]).toBe(second);
});

// ----- a collapsed section in it -----

const FOLDED = (): HubLayout => garden([lamps({ folded: true }), ownSection('own:lock', [lock('t-4')], { name: 'Deur' })]);

test('in a whole dashboard a collapsed section is a row that opens it; on its own it stands whole', async () => {
  const open = vi.fn();
  const s = await house(FOLDED(), {}, undefined, { popups: { name: () => null, open } });
  await s.show({ boardId: 'd-2' });
  expect(sections(s.popup).map((section) => section.folded)).toEqual([true, false]);
  expect(tileIds(s.popup)).toEqual(['t-4']);
  const beyond = record(document.body, 'open-section');
  sections(s.popup)[0]!.shadowRoot!.querySelector<HTMLButtonElement>('button.row')!.click();
  expect([open.mock.calls, beyond]).toEqual([[[LAMPS]], []]);
  await s.show(LAMPS);
  expect([sections(s.popup).map((section) => section.folded), tileIds(s.popup)]).toEqual([[false], ['t-1', 't-2']]);
});

test('in the last window there can be, nothing more opens: a collapsed section stands whole in it, also while it leaves', async () => {
  const s = await house(FOLDED(), {}, undefined, { popups: { name: () => null, open: vi.fn() } });
  await s.show({ boardId: 'd-2' }, { last: true });
  const whole = () => [sections(s.popup).map((section) => section.folded), tileIds(s.popup)];
  expect(whole()).toEqual([[false, false], ['t-1', 't-2', 't-4']]);
  expect(sections(s.popup)[0]!.shadowRoot!.querySelector('.head .title')!.textContent).toBe('Lampen');
  await s.show(null, { last: false });
  expect(whole()).toEqual([[false, false], ['t-1', 't-2', 't-4']]);
});

test('an alarm under a collapsed section is in sight like any other tile', async () => {
  const sight = fakeSight();
  const s = await house(garden([ownSection('own:kitchen', [lamp('t-1', 'kitchen-ceiling'), smoke('t-9')], { name: 'Keuken', folded: true })]), {}, undefined, { popups: { name: () => null, open: vi.fn() } });
  await s.show({ boardId: 'd-2' });
  expect(tileIds(s.popup)).toEqual([]);
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  const [body, tile] = [bodyOf(s.popup), tilesIn(s.popup)[0]!];
  expect([tileIds(s.popup), sight.watched(body), labels(s.popup)]).toEqual([['t-9'], [tile], []]);
  sight.tell(body, tile, 1);
  await s.drawn();
  expect(labels(s.popup)).toEqual([]);
  sight.tell(body, tile, 0);
  await s.drawn();
  expect(labels(s.popup)).toEqual([SMOKE]);
});

test('the window knows whether it is light or dark', async () => {
  const s = await house(usual(), { mode: 'dark' });
  await s.show(LAMPS);
  expect(s.popup.mode).toBe('dark');
  s.screen.mode = 'light';
  await s.screen.updateComplete;
  expect(s.popup.mode).toBe('light');
});

// ----- a dashboard that is over the whole screen on its page -----

const WHOLE = (() => {
  const parsed = parseWidgetFile({
    format: 'expressive-home-widget', version: 2, id: 'night', name: 'Nachtpaneel', html: '<p>Hi</p>', css: '', js: '', permissions: [],
    sizes: { cols: [1, 4], rows: [1, 3], panel: true, full: true }, settings: [],
  });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
})();
const own = (id: string) => tileLayout({ kind: 'widget', id, size: 'wide', widget: 'own:night', settings: {} });
const NONE = { top: 0, right: 0, bottom: 0, left: 0 };
type Message = Record<string, unknown>;

/** The example house with a dashboard that is one own widget; `rest` is the rest screen of the app. */
async function nightHouse(arrangement: DashboardLayout['arrangement'] = { kind: 'panel', full: true }, props: Partial<MhPopupScreen> = {}) {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  let resting = false;
  const heard = new Set<() => void>();
  const widgets: UiContext['widgets'] = {
    boards: () => [], openBoard: () => {}, own: () => [WHOLE],
    resting: () => resting, onResting: (listener) => { heard.add(listener); return () => { heard.delete(listener); }; },
  };
  const s = await house(garden([ownSection('own:one', [own('t-9')])], { arrangement }), props, () => {}, { widgets });
  await s.show({ boardId: 'd-2' });
  const tile = () => (tilesIn(s.popup)[0] ?? null) as unknown as MhWidgetTile | null;
  const widget = () => tile()?.shadowRoot!.querySelector<MhOwnWidget>('mh-own-widget') ?? null;
  /** What the widget in the frame there is now hears, from its start. */
  const start = async () => {
    const frame = widget()!.shadowRoot!.querySelector('iframe')!;
    const sent: Message[] = [];
    const page = { postMessage: (message: Message) => { sent.push(structuredClone(message)); } };
    Object.defineProperty(frame, 'contentWindow', { configurable: true, value: page });
    const say = (message: Message): void => { window.dispatchEvent(new MessageEvent('message', { data: { eh: 'widget', ...message }, source: page as unknown as Window })); };
    say({ type: 'hello' });
    frame.dispatchEvent(new Event('load'));
    await vi.advanceTimersByTimeAsync(0);
    say({ type: 'ready' });
    const seen = async (): Promise<unknown[]> => { await vi.advanceTimersByTimeAsync(300); return sent.flatMap((message) => ('visible' in message ? [message['visible']] : [])); };
    return { frame, seen, load: sent.find((message) => message['type'] === 'load')! };
  };
  return { ...s, heard, tile, widget, start, rest: (on: boolean): void => { resting = on; for (const tell of [...heard]) tell(); } };
}

/** The safe edges of the screen, as the browser would say them. */
function safeEdgesAre(top: number, right: number, bottom: number, left: number): void {
  const read = window.getComputedStyle.bind(window);
  const spy = vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => (element.classList.contains('safe-edges')
    ? { paddingTop: `${top}px`, paddingRight: `${right}px`, paddingBottom: `${bottom}px`, paddingLeft: `${left}px` } as CSSStyleDeclaration : read(element, pseudo)));
  onTestFinished(() => { spy.mockRestore(); });
}

test('one that is over the whole screen on its page is a panel in a window, with the head of the window and nothing over it', async () => {
  const s = await nightHouse();
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  expect([s.popup.heading, s.tile()!.panel, s.tile()!.full, deepAll(s.screen, 'mh-corner-button, mh-full-alarm').length, labels(s.popup)]).toEqual(['Buiten', true, false, 0, [SMOKE]]);
  const { load } = await s.start();
  expect([load['place'], load['insets'], load['visible']]).toEqual([expect.objectContaining({ panel: true, full: false }), NONE, true]);
});

test('it hears of the safe edges only where the window is at the edge of the screen: on a phone at its sides and from below', async () => {
  safeEdgesAre(59, 12, 34, 12);
  const s = await nightHouse();
  expect([s.tile()!.insets, s.popup.flush]).toEqual([NONE, true]);
  await s.show({ boardId: 'd-2' }, { density: 'phone' });
  expect(s.tile()!.insets).toEqual({ top: 0, right: 12, bottom: 34, left: 12 });
  const told = s.tile()!.insets;
  window.dispatchEvent(new Event('resize'));
  await s.drawn();
  expect(s.tile()!.insets).toBe(told);
  safeEdgesAre(0, 0, 21, 0);
  window.dispatchEvent(new Event('resize'));
  expect(s.tile()!.insets).toEqual({ ...NONE, bottom: 21 });
});

test('on a phone it goes on to the edge of the screen, so it has no round corners there; in the middle of a large screen it has', async () => {
  const s = await nightHouse();
  expect(s.tile()!.edge).toBe(false);
  await s.show({ boardId: 'd-2' }, { density: 'phone' });
  expect([s.tile()!.edge, s.tile()!.hasAttribute('edge')]).toEqual([true, true]);
  await s.show({ boardId: 'd-2' }, { density: 'comfortable' });
  expect(s.tile()!.edge).toBe(false);
  const usual = await nightHouse({ kind: 'panel' }, { density: 'phone' });
  expect(usual.tile()!.edge).toBe(false);
});

test('leaving that widget with a key brings the focus to the button that closes the window, and there Escape closes it', async () => {
  const s = await nightHouse();
  const closing = record(s.screen, 'close');
  s.widget()!.dispatchEvent(new CustomEvent('widget-leave', { bubbles: true, composed: true }));
  const focused = deepActiveElement()!;
  expect(focused.getAttribute('aria-label') ?? focused.title).toBe('Sluiten');
  expect(closing.length).toBe(0);
  key(focused, 'Escape');
  expect(closing.length).toBe(1);
});

test('as soon as the window closes the widget hears that nobody sees it, and it is gone with the window', async () => {
  const s = await nightHouse();
  const { frame, seen } = await s.start();
  expect(await seen()).toEqual([true]);
  await s.show(null);
  expect([await seen(), s.widget() !== null, frame.isConnected]).toEqual([[true, false], true, true]);
  // opened again while it leaves: the same widget, which is seen again
  await s.show({ boardId: 'd-2' });
  expect([await seen(), s.widget()!.shadowRoot!.querySelector('iframe') === frame]).toEqual([[true, false, true], true]);
  // the rest screen of the app counts as it does on the page
  s.rest(true);
  expect(await seen()).toEqual([true, false, true, false]);
  s.rest(false);
  expect(await seen()).toEqual([true, false, true, false, true]);
  const last = s.widget()!;
  await s.closed();
  expect([s.widget(), last.isConnected, frame.isConnected, s.heard.size]).toEqual([null, false, false, 0]);
  // and a new one the next time
  await s.show({ boardId: 'd-2' });
  expect(s.widget()).not.toBe(last);
  const again = await s.start();
  expect(await again.seen()).toEqual([true]);
});

test('a usual panel in a window is what it was, also one of a widget that could be over the whole screen', async () => {
  safeEdgesAre(59, 12, 34, 12);
  for (const density of ['comfortable', 'phone'] as const) {
    const s = await nightHouse({ kind: 'panel' }, { density });
    expect([s.tile()!.insets, s.tile()!.full, s.popup.flush, s.screen.shadowRoot!.querySelector('.safe-edges'), s.tile()!.ctx === s.ctx]).toEqual([null, false, false, null, true]);
    const { load, seen } = await s.start();
    expect('insets' in load).toBe(false);
    s.widget()!.dispatchEvent(new CustomEvent('widget-leave', { bubbles: true, composed: true }));
    expect(deepActiveElement()!.className).toContain('own');
    await s.show(null);
    expect(await seen()).toEqual([true]);
    document.body.replaceChildren();
  }
});
