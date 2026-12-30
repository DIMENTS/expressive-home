// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import { toSnapshot } from '../../../src/homey/map';
import type { CapabilityValue } from '../../../src/homey/types';
import { boardFromLayout, type BoardView } from '../../../src/layout/board';
import { ROOMS_ID, type BoardArrangement } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import type { DashboardStatus, UiContext } from '../../../src/ui/app/context';
import type { WidgetInsets } from '../../../src/ui/model/full-view';
import type { MhCornerButton } from '../../../src/ui/parts/corner-button';
import type { MhFullAlarm } from '../../../src/ui/parts/full-alarm';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MhDashboard } from '../../../src/ui/screens/dashboard-screen';
import { MhDashboard as Dashboard } from '../../../src/ui/screens/dashboard-screen';
import type { RailBoard } from '../../../src/ui/screens/rail';
import type { MhOwnWidget } from '../../../src/ui/tiles/own-widget';
import type { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import '../../../src/ui/tiles/index';
import { parseWidgetFile, type WidgetFile } from '../../../src/widgets/widget-file';
import '../../helpers/shadow-focus';
import { deepAll, deepText } from '../../helpers/deep';
import { board, ownSection, tileLayout } from '../../helpers/layout';
import { inside, key, mount, record } from '../../helpers/mount';
import { structure } from '../../helpers/structure';
import { fakeContext } from '../../helpers/ui-context';

// A panel over the whole screen: without the bar and the header, with the button in the corner and the alarms over it.

/** What the browser would measure: the safe edges of the screen, how far down the top reaches, and who listens to its size. */
let safe = { top: 0, right: 0, bottom: 0, left: 0 };
let strip = 0;
let sizes: (() => void)[] = [];
const TOKENS: Record<string, string> = { '--full-alarm-ring-width': '6px', '--corner-button-size': '56px', '--corner-button-gap': '16px' };
/** The last key was pressed on the keyboard, and not a tap: a browser then shows what has the focus. */
let keys = true;

beforeEach(() => {
  [safe, strip, sizes, keys] = [{ top: 0, right: 0, bottom: 0, left: 0 }, 0, [], true];
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(2026, 11, 25, 20, 8, 30) });
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  vi.stubGlobal('ResizeObserver', class {
    private at: Element | null = null;
    private readonly said = (): void => { if (this.at?.classList.contains('top')) this.tell([]); };
    constructor(private readonly tell: (entries: unknown[]) => void) {}
    observe(at: Element): void { this.at = at; sizes.push(this.said); }
    disconnect(): void { sizes = sizes.filter((one) => one !== this.said); }
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return this.classList.contains('top') && strip > 0 ? new DOMRect(14, 14, 500, strip - 14) : new DOMRect(0, 0, 0, 0);
  });
  const read = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    if (['mh-dashboard', 'mh-corner-button'].includes(element.localName)) return { getPropertyValue: (name: string) => TOKENS[name] ?? '' } as CSSStyleDeclaration;
    if (!element.classList.contains('safe-edges')) return read(element, pseudo);
    return { paddingTop: `${safe.top}px`, paddingRight: `${safe.right}px`, paddingBottom: `${safe.bottom}px`, paddingLeft: `${safe.left}px` } as CSSStyleDeclaration;
  });
  const { matches } = HTMLElement.prototype;
  vi.spyOn(HTMLElement.prototype, 'matches').mockImplementation(function (this: HTMLElement, selector: string) { return selector === ':focus-visible' ? keys : matches.call(this, selector); });
});
afterEach(() => {
  document.body.replaceChildren();
  window.sessionStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const widget = (over: Record<string, unknown> = {}): WidgetFile => {
  const parsed = parseWidgetFile({
    format: 'expressive-home-widget', version: 2, id: 'night', name: 'Nachtpaneel', html: '<p>Hi</p>', css: '', js: '', permissions: [],
    sizes: { cols: [1, 4], rows: [1, 3], panel: true, full: true }, settings: [], ...over,
  });
  if (!parsed.ok) throw new Error(`${parsed.reason} ${parsed.field ?? ''}`);
  return parsed.widget;
};
const NIGHT = widget();
const SPEC = { kind: 'widget', id: 't-1', size: 'single', widget: 'own:night', settings: {} } as TileSpec;
const FULL: BoardArrangement = { kind: 'panel', full: true };
const HERE = { safe: false, fully: false, framesFully: 'unknown' } as const;
const rail = (id: string, name: string, more: Partial<RailBoard> = {}): RailBoard => ({ id, name, icon: 'dashboard', badge: false, ...more });
const BOARDS = [rail('overview', 'Overzicht'), rail('d-1', 'Nachtpaneel'), rail(ROOMS_ID, 'Kamers', { icon: 'meeting_room' })];

/** The example house, with a dashboard that is one own widget. */
async function setup({ arrangement = FULL, own = [NIGHT], status = {}, ...props }: Partial<Record<keyof MhDashboard, unknown>> & { arrangement?: BoardArrangement; own?: WidgetFile[]; status?: Partial<DashboardStatus> } = {}) {
  const snapshot = toSnapshot(houseRaw('nl'));
  const fake = fakeContext(Object.values(snapshot.devices), status, snapshot.flows);
  fake.store.load(snapshot);
  fake.flush();
  const ctx: UiContext = { ...fake.ctx, widgets: { boards: () => [], openBoard: () => {}, own: () => own } };
  const viewOf = (next: BoardArrangement, id = 'd-1'): BoardView => boardFromLayout(board(id, [ownSection('own:a', [tileLayout(SPEC)])], { arrangement: next }), snapshot, 'nl');
  const element = await mount<MhDashboard>('mh-dashboard', {
    ctx, board: viewOf(arrangement), boards: BOARDS, boardName: 'Nachtpaneel', phase: 'ready', emptyReason: 'none', banner: 'none', density: 'comfortable', fullScreen: HERE, ...props,
  });
  const drawn = async (): Promise<void> => {
    for (let round = 0; round < 5; round += 1) {
      await element.updateComplete;
      await Promise.all(deepAll(element, '*').map((one) => (one as { updateComplete?: Promise<unknown> }).updateComplete));
    }
  };
  const give = async (next: Partial<Record<keyof MhDashboard, unknown>>): Promise<void> => { Object.assign(element, next); await drawn(); };
  const report = async (deviceId: string, capabilityId: string, value: CapabilityValue, at: string | null = null): Promise<void> => {
    fake.store.apply({ type: 'capability', deviceId, capabilityId, value, at });
    fake.flush();
    await drawn();
  };
  await drawn();
  const root = element.shadowRoot!;
  return {
    ...fake, ctx, element, root, drawn, give, report, viewOf,
    corner: () => root.querySelector<MhCornerButton>('mh-corner-button'), layer: () => root.querySelector<MhFullAlarm>('mh-full-alarm'),
    tile: () => root.querySelector<MhWidgetTile>('.panel-stage > mh-widget-tile'), stage: () => root.querySelector<HTMLElement>('.panel-stage'),
    insets: () => root.querySelector<MhWidgetTile>('.panel-stage > mh-widget-tile')?.insets ?? null,
    bar: () => root.querySelector('mh-full-alarm')?.shadowRoot!.querySelector('.bar') ?? null, ring: () => root.querySelector('mh-full-alarm')?.shadowRoot!.querySelector('.ring') ?? null,
    dot: () => root.querySelector('mh-corner-button')?.shadowRoot!.querySelector('.dot') ?? null,
  };
}
type Page = Awaited<ReturnType<typeof setup>>;

/** Where Tab stops, in its order: also through what stands in a slot. */
function stops(root: Element): string[] {
  const walk = (node: Element): string[] => {
    if (node instanceof HTMLSlotElement) return node.assignedElements({ flatten: true }).flatMap(walk);
    const { tabIndex, localName } = node as HTMLElement;
    const own = !node.shadowRoot && tabIndex >= 0 && ['button', 'iframe', 'a', 'input'].includes(localName) ? [node.getAttribute('aria-label') ?? node.getAttribute('title') ?? node.textContent!.trim()] : [];
    return [...own, ...[...(node.shadowRoot ?? node).children].flatMap(walk)];
  };
  return [...root.shadowRoot!.children].flatMap(walk);
}
const css = (Dashboard.styles as unknown as unknown[]).flat(Infinity).map((sheet) => (sheet as { cssText: string }).cssText).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
const ruleOf = (selector: string): string => [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)]
  .filter(([, selectors]) => selectors!.replace(/\s+/g, ' ').trim() === selector).map(([, , body]) => body!.replace(/\s+/g, ' ').trim()).join(' ');
const USUAL = 'mh-rail, mh-nav-bar, mh-header, mh-edit-bar, .panel-bar, .panel-alarms, mh-swipe-tip, .ground';

test('over the whole screen there is no bar and no header, on a laptop and on a phone; the button in the corner is first, then the alarm, then the widget', async () => {
  const s = await setup();
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  for (const density of ['comfortable', 'phone'] as const) {
    await s.give({ density, swipe: true, swipeTip: true });
    expect(s.root.querySelectorAll(USUAL).length).toBe(0);
    expect(s.root.querySelector('h1.unseen')!.textContent).toBe('Nachtpaneel');
    expect([...s.root.querySelectorAll('mh-corner-button, mh-full-alarm, main')].map((one) => one.localName)).toEqual(['mh-corner-button', 'mh-full-alarm', 'main']);
    expect(s.root.firstElementChild).toBe(s.corner());
    expect(stops(s.element)).toEqual(['Naar andere dashboards en instellingen, er is een alarm', expect.stringMatching(/bekijken/i), 'Nachtpaneel']);
  }
  expect([s.tile()!.full, s.tile()!.panel, s.corner()!.corner, s.layer()!.corner]).toEqual([true, true, 'br', 'br']);
  await s.give({ board: s.viewOf({ kind: 'panel', full: true, corner: 'tl' }) });
  expect([s.corner()!.corner, s.layer()!.corner]).toEqual(['tl', 'tl']);
  // what has a measured place gets it another way
  expect(deepAll(s.element, '[style]')).toEqual([]);
});

test('whatever keeps it from the whole screen, the page is the one there was, with its bar', async () => {
  const plain: BoardArrangement = { kind: 'panel' };
  const cases: Record<string, Parameters<typeof setup>[0]> = {
    'the app does not say what this screen is': { fullScreen: undefined },
    'the safe look': { fullScreen: { ...HERE, safe: true } },
    'arranging': { editing: true },
    'a tablet whose kiosk app may reach into a frame': { fullScreen: { ...HERE, fully: true } },
    'a widget that does not say it can': { own: [widget({ sizes: { cols: [1, 4], rows: [1, 3], panel: true } })] },
    'a widget that is gone': { own: [] },
    'still connecting': { phase: 'loading' },
    'nothing to read': { emptyReason: 'no-right' },
  };
  for (const [name, props] of Object.entries(cases)) for (const density of ['comfortable', 'phone'] as const) {
    const s = await setup({ ...props, density });
    const without = await setup({ ...props, density, arrangement: plain });
    const drawn = [structure(s.element), s.tile() && structure(s.tile()!)];
    expect(drawn, `${name}, ${density}`).toEqual([structure(without.element), without.tile() && structure(without.tile()!)]);
    expect([drawn[0]!.includes(density === 'phone' ? '<mh-nav-bar' : '<mh-rail'), s.corner(), s.layer(), s.tile()?.full ?? false, s.insets()], name).toEqual([true, null, null, false, null]);
    document.body.replaceChildren();
  }
  // the choice to have no header counts again there
  const s = await setup({ arrangement: { kind: 'panel', full: true, hideHeader: true }, editing: true });
  expect([s.root.querySelector('mh-header'), s.root.querySelectorAll('mh-rail').length]).toEqual([null, 1]);
});

test('where frames are known to be without the kiosk app, it is over the whole screen on such a tablet too', async () => {
  const s = await setup({ fullScreen: { safe: false, fully: true, framesFully: 'no' } });
  expect([s.corner() !== null, s.tile()!.full]).toEqual([true, true]);
});

test('the widget goes on to every edge, and stays off it by the width of the red line only while there is an alarm', async () => {
  const rule = ruleOf('.app.full .panel-stage');
  expect(rule).toContain('position: fixed');
  expect(rule).toContain('inset: 0');
  expect(ruleOf('.app.full .panel-stage.ringed')).toBe('inset: var(--full-alarm-ring-width);');
  const s = await setup();
  const place = () => [s.stage()!.className, s.stage()!.parentElement!.localName, s.root.querySelector('.app')!.className, s.root.querySelector('.app')!.getAttribute('part')];
  const before = [s.stage(), s.tile(), place()];
  expect(place()).toEqual(['panel-stage', 'main', 'app panel full', 'page panel']);
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  expect(place()).toEqual(['panel-stage ringed', 'main', 'app panel full', 'page panel']);
  // the same widget, that does not start again
  expect([s.stage() === before[0], s.tile() === before[1]]).toEqual([true, true]);
  await s.report('kitchen-smoke', 'alarm_smoke', false);
  expect(place()).toEqual(before[2]);
  // a low battery gives no red line, and so no room for it
  await s.report('kitchen-smoke', 'measure_battery', 3);
  expect(place()).toEqual(before[2]);
});

test('the widget hears the room to leave: what stands at the top, the corner and the safe edges, and only when that is another', async () => {
  const s = await setup();
  const told: (WidgetInsets | null)[] = [];
  const plain = { top: 0, right: 0, bottom: 0, left: 0, corner: { at: 'br', size: 88 } };
  expect(s.insets()).toEqual(plain);
  const heard = async (): Promise<unknown[]> => { await s.drawn(); if (s.insets() !== told.at(-1)) told.push(s.insets()); return told; };
  await heard();
  // an alarm: the bar is measured
  strip = 72;
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  await heard();
  expect(s.insets()).toEqual({ ...plain, top: 66 });
  // larger letters
  strip = 100;
  for (const tell of [...sizes]) tell();
  await heard();
  expect(s.insets()).toEqual({ ...plain, top: 94 });
  // turned round
  safe = { top: 0, right: 47, bottom: 21, left: 47 };
  window.dispatchEvent(new Event('resize'));
  await heard();
  expect(s.insets()).toEqual({ top: 94, right: 41, bottom: 15, left: 41, corner: { at: 'br', size: 119 } });
  await s.give({ board: s.viewOf({ kind: 'panel', full: true, corner: 'tl' }) });
  await heard();
  expect(s.insets()!.corner).toEqual({ at: 'tl', size: 119 });
  expect(told.length).toBe(5);
  // the alarm is over: the widget is at the edge of the screen again
  strip = 0;
  await s.report('kitchen-smoke', 'alarm_smoke', false);
  await heard();
  expect(s.insets()).toEqual({ top: 0, right: 47, bottom: 21, left: 47, corner: { at: 'tl', size: 119 } });
  told.length = 5;
  told[4] = s.insets();
  // nothing new
  window.dispatchEvent(new Event('resize'));
  for (const tell of [...sizes]) tell();
  await s.give({ activePanel: 'theme' });
  await s.report('kitchen-smoke', 'measure_battery', 80);
  expect((await heard()).length).toBe(5);
  // a page that is gone listens no more
  const tile = s.tile()!;
  s.element.remove();
  safe = { top: 0, right: 0, bottom: 0, left: 0 };
  window.dispatchEvent(new Event('resize'));
  expect([tile.insets, sizes.length]).toEqual([told.at(-1), 0]);
});

test('the safe edges are read from a piece nobody sees or touches, as a frame knows nothing of them', async () => {
  const s = await setup();
  const piece = s.root.querySelector('.safe-edges')!;
  expect([piece.getAttribute('aria-hidden'), piece.hasAttribute('style'), piece.childNodes.length]).toEqual(['true', false, 0]);
  const rule = ruleOf('.safe-edges');
  for (const part of ['position: fixed', 'visibility: hidden', 'pointer-events: none', 'padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)']) expect(rule).toContain(part);
  await s.give({ editing: true });
  expect(s.root.querySelector('.safe-edges')).toBeNull();
});

test('leaving the widget with a key brings the focus to the button in the corner, where Escape closes only its menu', async () => {
  const s = await setup();
  s.tile()!.shadowRoot!.querySelector('mh-own-widget')!.dispatchEvent(new CustomEvent('widget-leave', { bubbles: true, composed: true }));
  const button = inside<HTMLButtonElement>(s.corner()!, '.button');
  expect(deepActiveElement()).toBe(button);
  button.click();
  await s.drawn();
  expect(s.corner()!.open).toBe(true);
  const heard = record(document, 'keydown');
  key(deepActiveElement()!, 'Escape');
  await s.drawn();
  expect([s.corner()!.open, deepActiveElement() === button, heard.length, s.corner() !== null]).toEqual([false, true, 0, true]);
  // a usual panel keeps it where it was
  await s.give({ board: s.viewOf({ kind: 'panel' }) });
  s.tile()!.shadowRoot!.querySelector('mh-own-widget')!.dispatchEvent(new CustomEvent('widget-leave', { bubbles: true, composed: true }));
  expect((deepActiveElement() as HTMLElement).className).toContain('own');
});

test('what closes the menus of the page closes the one of the corner too, and the focus that was in it is on the button', async () => {
  const s = await setup();
  const button = inside<HTMLButtonElement>(s.corner()!, '.button');
  const menuOf = () => inside(s.corner()!, '.menu').querySelectorAll('.item').length;
  button.click();
  await s.drawn();
  key(button, 'ArrowDown');
  expect([s.corner()!.open, menuOf() > 0, (deepActiveElement() as HTMLElement).className.includes('item')]).toEqual([true, true, true]);
  s.element.closeMenus();
  await s.drawn();
  expect([s.corner()!.open, menuOf(), deepActiveElement() === button]).toEqual([false, 0, true]);
  // one that is not open leaves the focus where it is
  s.element.focusContent();
  s.element.closeMenus();
  await s.drawn();
  expect([s.corner()!.open, deepActiveElement()]).toEqual([false, s.root.querySelector('main')]);
});

const choose = async (s: Page, name: string): Promise<void> => {
  inside<HTMLButtonElement>(s.corner()!, '.button').click();
  await s.drawn();
  const row = [...s.corner()!.shadowRoot!.querySelectorAll<HTMLButtonElement>('.item')].find((one) => one.textContent!.trim() === name);
  if (!row) throw new Error(`the menu has no ${name}`);
  row.click();
  await s.drawn();
};

test('the menu leads where the bar does, by the same events', async () => {
  const s = await setup();
  const went = record<{ to: string }>(document, 'navigate');
  const edits = record(document, 'toggle-edit');
  const asked = record(document, 'corner-go');
  for (const name of ['Overzicht', 'Nachtpaneel', 'Kamers', 'Thema', 'Instellingen']) await choose(s, name);
  expect(went.map(({ to }) => to)).toEqual(['board:overview', 'board:d-1', `board:${ROOMS_ID}`, 'theme', 'settings']);
  expect(edits.length).toBe(0);
  await choose(s, 'Bewerken');
  expect([edits.length, went.length, asked.length]).toEqual([1, 5, 0]);
  const names = () => s.corner()!.items.boards.map(({ name, current, seeThrough }) => [name, current, seeThrough]);
  expect(names()).toEqual([['Overzicht', false, false], ['Nachtpaneel', true, false], ['', false, false]]);
  // one outside the bar stands there while it is open; without the rooms in the bar they are not in the menu either
  await s.give({ boards: [rail('overview', 'Overzicht'), rail('d-1', 'Nachtpaneel', { hidden: true })] });
  expect(names()).toEqual([['Overzicht', false, false], ['Nachtpaneel', true, true]]);
});

test('who may not arrange, or is on a phone, has no way to it in the menu; in kiosk mode there is only the lock', async () => {
  const rest = (s: Page) => s.corner()!.items.rest.map(({ go }) => go);
  expect(rest(await setup({ status: { canArrange: false } }))).toEqual(['theme', 'settings']);
  expect(rest(await setup({ density: 'phone' }))).toEqual(['theme', 'settings']);
  const s = await setup({ status: { kiosk: true } });
  expect([rest(s), s.root.querySelector('.app')!.classList.contains('kiosk')]).toEqual([['lock'], true]);
  const [held, hint] = [record(document, 'kiosk-held'), record(document, 'kiosk-hint')];
  inside<HTMLButtonElement>(s.corner()!, '.button').click();
  await s.drawn();
  const lock = inside(s.corner()!, 'mh-kiosk-lock');
  for (const type of ['kiosk-hint', 'kiosk-held']) lock.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true }));
  expect([held.length, hint.length]).toEqual([1, 1]);
});

test('in kiosk mode the words over the widget are touched and not read from, as those of the page are', async () => {
  const s = await setup({ banner: 'offline' });
  await s.report('kitchen-smoke', 'alarm_smoke', true);
  const pieces = () => [s.corner()!, s.layer()!, s.root.querySelector('.app')!].map((one) => one.classList.contains('kiosk'));
  expect([pieces(), s.bar() !== null, s.root.querySelector('mh-banner')!.closest('mh-full-alarm') === s.layer()]).toEqual([[false, false, false], true, true]);
  const kiosk = await setup({ status: { kiosk: true } });
  expect([kiosk.corner()!, kiosk.layer()!, kiosk.root.querySelector('.app')!].map((one) => one.classList.contains('kiosk'))).toEqual([true, true, true]);
  // it goes on into the parts and what stands in their slots
  expect(ruleOf('.kiosk')).toBe('user-select: none; -webkit-user-select: none;');
});

test('that there is no connection stands at the top, with its button, and counts in the room to leave', async () => {
  const s = await setup();
  strip = 90;
  await s.give({ banner: 'offline' });
  const banner = s.root.querySelector('mh-banner')!;
  expect([banner.closest('[slot="strip"]')?.parentElement === s.layer(), s.root.querySelectorAll('mh-banner').length, s.insets()!.top, s.bar()]).toEqual([true, 1, 90, null]);
  const again = record(document, 'retry');
  banner.querySelector<HTMLElement>('mh-button')!.click();
  expect(again.length).toBe(1);
  // nothing stays behind that would take room above the bar of an alarm
  strip = 0;
  await s.give({ banner: 'none' });
  expect([s.layer()!.children.length, s.insets()!.top]).toEqual([0, 0]);
});

test('the alarms are those of the usual panel, with a bar, a line and a dot; an empty battery has none of these', async () => {
  const s = await setup();
  await s.report('kitchen-smoke', 'measure_battery', 1);
  expect([s.bar(), s.ring(), s.dot(), s.layer()!.alarms.length, s.corner()!.alarm]).toEqual([null, null, null, 0, false]);
  await s.report('kitchen-smoke', 'alarm_smoke', true, new Date().toISOString());
  await s.report('kitchen-leak', 'alarm_water', true, new Date(Date.now() - 3_600_000).toISOString());
  expect([s.bar(), s.ring(), s.dot()].map(Boolean)).toEqual([true, true, true]);
  const { alarms } = s.layer()!;
  const usual = await setup({ arrangement: { kind: 'panel', hideHeader: true } });
  await usual.report('kitchen-smoke', 'alarm_smoke', true);
  await usual.report('kitchen-leak', 'alarm_water', true);
  expect(alarms.map(({ deviceId }) => deviceId)).toEqual(['kitchen-smoke', 'kitchen-leak']);
  expect(usual.root.querySelectorAll('.panel-alarms mh-chip').length).toBe(2);
  // also while the menu is open
  inside<HTMLButtonElement>(s.corner()!, '.button').click();
  await s.drawn();
  expect([s.corner()!.open, s.dot() !== null]).toEqual([true, true]);
  const passed = record(document, 'open-device');
  s.bar()!.querySelector<HTMLElement>('mh-button')!.click();
  expect([s.actions.openDevice.mock.calls, passed.length]).toEqual([[['kitchen-smoke']], 0]);
  await s.report('kitchen-smoke', 'alarm_smoke', false);
  await s.report('kitchen-leak', 'alarm_water', false);
  expect([s.bar(), s.ring(), s.dot()]).toEqual([null, null, null]);
});

test('its clock goes on by the minute, for as long as the page is there', async () => {
  const s = await setup();
  await s.report('kitchen-smoke', 'alarm_smoke', true, new Date().toISOString());
  expect(deepText(s.bar()!)).toContain('· nu');
  await vi.advanceTimersByTimeAsync(30_000);
  await s.drawn();
  expect([s.layer()!.now.getMinutes(), deepText(s.bar()!).includes('· nu')]).toEqual([9, true]);
  await vi.advanceTimersByTimeAsync(60_000);
  await s.drawn();
  expect(deepText(s.bar()!)).toContain('sinds 20:08');
  await s.give({ board: s.viewOf({ kind: 'panel' }) });
  await vi.advanceTimersByTimeAsync(3_600_000);
  await s.give({ board: s.viewOf(FULL) });
  expect(s.layer()!.now.getHours()).toBe(21);
  s.element.remove();
  // only what the parts of the house still wait for by themselves
  const update = vi.spyOn(s.element, 'requestUpdate');
  await vi.advanceTimersByTimeAsync(120_000);
  expect(update).not.toHaveBeenCalled();
});

test('a widget that its rules hide leaves the empty place there was, and the button stays', async () => {
  const s = await setup();
  s.smart.watch({ tiles: [{ spec: { ...SPEC, show: [{ value: { deviceId: 'garden-outside', capabilityId: 'measure_temperature' }, above: 90 }] } as TileSpec, sectionId: 'own:a' }], sections: [] });
  await s.give({ activePanel: 'none' });
  s.element.requestUpdate();
  await s.drawn();
  const empty = s.root.querySelector('.panel-stage mh-empty-state')!;
  expect([empty.getAttribute('heading'), s.tile(), s.corner() !== null, s.root.querySelectorAll(USUAL).length]).toEqual([expect.any(String), null, true, 0]);
});

test('the widget goes on in the same frame when the page around it turns into the usual one and back', async () => {
  const s = await setup();
  const own = s.tile()!.shadowRoot!.querySelector<MhOwnWidget>('mh-own-widget')!;
  const same = [s.stage(), s.tile(), own.shadowRoot!.querySelector('iframe')];
  const gone = vi.spyOn(own, 'disconnectedCallback');
  for (const props of [{ editing: true }, { editing: false }, { density: 'phone' }, { board: s.viewOf({ kind: 'panel', hideHeader: true }) }, { board: s.viewOf(FULL) }, { fullScreen: { ...HERE, safe: true } }, { fullScreen: HERE }]) {
    await s.give(props);
    const now = [s.stage(), s.tile(), own.shadowRoot!.querySelector('iframe')];
    expect(now.map((one, i) => one === same[i])).toEqual([true, true, true]);
    expect([s.tile()!.full, s.insets() !== null]).toEqual([s.corner() !== null, s.corner() !== null]);
  }
  expect([gone.mock.calls.length, same[2] !== null]).toEqual([0, true]);
  // on a dashboard that is no panel any more it is a usual tile
  await s.give({ board: s.viewOf({ kind: 'grid', columns: 1 }) });
  const tile = deepAll(s.element, 'mh-widget-tile')[0] as MhWidgetTile;
  expect([tile.full, tile.insets, s.corner()]).toEqual([false, null, null]);
});

test('with the keyboard the focus is never lost when the bar goes or comes back', async () => {
  const s = await setup();
  await choose(s, 'Bewerken');
  await s.give({ editing: true });
  expect(deepActiveElement()).toBe(inside(s.root.querySelector('mh-rail')!, '.edit'));
  await s.give({ editing: false });
  expect(deepActiveElement()).toBe(inside(s.corner()!, '.button'));
  await s.give({ board: s.viewOf({ kind: 'panel' }) });
  expect(deepActiveElement()).toBe(s.root.querySelector('main'));
  // what has the focus and stays, keeps it
  await s.give({ board: s.viewOf(FULL) });
  expect(deepActiveElement()).toBe(s.root.querySelector('main'));
  // who tapped sees no ring around the button that nobody chose
  await s.give({ board: s.viewOf({ kind: 'panel' }) });
  s.root.querySelector('mh-rail')!.focusEdit();
  keys = false;
  await s.give({ board: s.viewOf(FULL) });
  expect(deepActiveElement()).toBe(s.root.querySelector('main'));
});

test('a finger that goes across changes nothing there, and nobody is told that it would', async () => {
  const s = await setup({ density: 'phone', swipe: true, swipeTip: true });
  const main = s.root.querySelector('main')!;
  const point = (type: string, x: number): void => { main.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 100, pointerId: 1, isPrimary: true, pointerType: 'touch', bubbles: true, composed: true, cancelable: true })); };
  const went = record(document, 'navigate');
  const across = async (): Promise<number> => {
    point('pointerdown', 300);
    for (const x of [280, 200, 100, 20]) point('pointermove', x);
    await s.drawn();
    const sketches = s.root.querySelectorAll('mh-board-sketch').length;
    point('pointerup', 20);
    await vi.advanceTimersByTimeAsync(2000);
    await s.drawn();
    return sketches;
  };
  expect([await across(), went.length]).toEqual([0, 0]);
});
