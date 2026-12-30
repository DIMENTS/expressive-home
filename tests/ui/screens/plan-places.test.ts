// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { generateDashboard } from '../../../src/dashboard/generate';
import type { PopupTarget, TileSpec } from '../../../src/dashboard/types';
import { toSnapshot } from '../../../src/homey/map';
import type { CapabilityValue } from '../../../src/homey/types';
import { createTranslate } from '../../../src/i18n';
import { boardFromLayout, type BoardView } from '../../../src/layout/board';
import type { LayoutEdit } from '../../../src/layout/edit';
import { sectionShow } from '../../../src/layout/smart';
import { roomBoardId, ROOMS_ID, type DashboardLayout, type SectionLayout, type TileLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import type { UiContext } from '../../../src/ui/app/context';
import { findPopup } from '../../../src/ui/model/popup-view';
import type { MhMenu } from '../../../src/ui/parts/menu';
import type { MhPlanPoint } from '../../../src/ui/parts/plan-point';
import type { MhPopup } from '../../../src/ui/parts/popup';
import type { MhBoardSketch } from '../../../src/ui/screens/board-sketch';
import type { MhDashboard } from '../../../src/ui/screens/dashboard-screen';
import type { MhPlanSection } from '../../../src/ui/screens/plan-section';
import { placesOf } from '../../../src/ui/screens/popup-alarms';
import { POPUP_CLOSE_MS, type MhPopupScreen } from '../../../src/ui/screens/popup-screen';
import type { MhSection } from '../../../src/ui/screens/section';
import '../../../src/ui/screens/dashboard-screen';
import '../../../src/ui/screens/popup-screen';
import '../../../src/ui/tiles/index';
import '../../helpers/shadow-focus';
import { deepAll } from '../../helpers/deep';
import { board, hubLayout, overview, ownSection, tileLayout } from '../../helpers/layout';
import { mount, record } from '../../helpers/mount';
import { planRoom } from '../../helpers/plan-section';
import { fakeFiles, filesContext } from '../../helpers/files';
import { backdrop } from '../../helpers/photos';
import { aFloor, aSpot } from '../../helpers/plans';
import { fakeSight } from '../../helpers/sight';
import { fakeContext } from '../../helpers/ui-context';

// Where a floor plan stands: in a section on the page, as the whole of a dashboard, and in a window over the page.

const nl = createTranslate('nl');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  planRoom({ w: 1000, h: 400 });
});
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const SMOKE = 'Rookmelder · Rookalarm';
const LEAK = 'Lekmelder · Wateralarm';
const lamp = (id: string, deviceId: string, partial: Partial<TileLayout> = {}) => tileLayout({ kind: 'light', id, deviceId, size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' } as TileSpec, partial);
const generic = (id: string, deviceId: string, capabilityId: string, partial: Partial<TileLayout> = {}) => tileLayout({ kind: 'generic', id, deviceId, size: 'single', capabilityId } as TileSpec, partial);
const smoke = (id: string, partial: Partial<TileLayout> = {}) => generic(id, 'kitchen-smoke', 'alarm_smoke', partial);
const leak = (id: string, partial: Partial<TileLayout> = {}) => generic(id, 'kitchen-leak', 'alarm_water', partial);
const HOUSE = { floors: [
  aFloor('f-in', { name: 'Beneden', items: [{ id: 'i-up', kind: 'stairs', x: 860, y: 260, w: 60, h: 80, turn: 0, to: 'f-up' }] }),
  aFloor('f-up', { name: 'Boven', items: [{ id: 'i-down', kind: 'stairs', x: 860, y: 260, w: 60, h: 80, turn: 0, to: 'f-in' }] }),
] };
const onPlan = (tiles: TileLayout[], partial: Partial<SectionLayout> = {}): SectionLayout => ownSection('own:plan', tiles, { name: 'Huis', icon: 'home', plan: HOUSE, ...partial });
/** Two lamps downstairs, and one tile beneath the plan. */
const usual = (partial: Partial<SectionLayout> = {}) => onPlan([lamp('t-1', 'living-ceiling', { at: [aSpot({ x: 200 })] }), lamp('t-2', 'living-mood', { at: [aSpot({ x: 700 })] }), lamp('t-3', 'kitchen-ceiling')], partial);
const PANEL: Partial<DashboardLayout> = { arrangement: { kind: 'panel' } };
const HIDDEN: Partial<DashboardLayout> = { arrangement: { kind: 'panel', hideHeader: true } };
/** Shown while it is hotter outside than it ever is. */
const NEVER = [{ value: { deviceId: 'garden-outside', capabilityId: 'measure_temperature' }, above: 90 }];

/** The example house with a dashboard of these sections, on the page and in the window over it. */
async function home(sections: SectionLayout[], partial: Partial<DashboardLayout> = {}, more: Partial<UiContext> = {}) {
  const snapshot = toSnapshot(houseRaw('nl'));
  const fake = fakeContext(Object.values(snapshot.devices), {}, snapshot.flows);
  fake.store.load(snapshot);
  fake.flush();
  const layout = hubLayout([overview(null), board('d-1', sections, { name: 'Huis', ...partial })]);
  const opened: PopupTarget[] = [];
  const ctx: UiContext = { ...fake.ctx, t: nl, popups: { open: (target: PopupTarget) => { opened.push(target); } } as UiContext['popups'], ...more } as UiContext;
  const tiles = sections.flatMap((section) => section.tiles.map((tile) => ({ spec: { ...tile.spec, id: tile.id, ...(tile.show ? { show: tile.show } : {}) } as TileSpec, sectionId: section.id })));
  fake.smart.watch({ tiles, sections: sections.map((section) => ({ id: section.id, tileIds: section.tiles.map(({ id }) => id), ...sectionShow(section) })) });
  const drawn = async (): Promise<void> => {
    for (let round = 0; round < 12; round += 1) {
      await Promise.resolve();
      await Promise.all(deepAll(document.body, '*').map((element) => (element as { updateComplete?: Promise<unknown> }).updateComplete));
    }
  };
  const report = async (deviceId: string, capabilityId: string, value: CapabilityValue): Promise<void> => {
    fake.store.apply({ type: 'capability', deviceId, capabilityId, value, at: null });
    fake.flush();
    await drawn();
  };
  const viewOf = (dashboard: DashboardLayout = layout.dashboards[1]!): BoardView => boardFromLayout(dashboard, snapshot, 'nl');
  const page = async (props: Record<string, unknown> = {}) => {
    const element = await mount<MhDashboard>('mh-dashboard', {
      ctx, board: viewOf(), boardName: 'Huis', phase: 'ready', emptyReason: 'none', banner: 'none', density: 'comfortable', connecting: false, activePanel: 'none', ...props,
    });
    await drawn();
    const root = element.shadowRoot!;
    const section = () => root.querySelector<MhSection>('mh-section')!;
    return { element, root, section, stage: () => root.querySelector<HTMLElement>('.panel-stage'), give: async (next: Record<string, unknown>) => { Object.assign(element, next); await drawn(); } };
  };
  const popup = async () => {
    const screen = await mount<MhPopupScreen>('mh-popup-screen', { ctx });
    const show = async (target: PopupTarget | null, props: Partial<MhPopupScreen> = {}): Promise<void> => {
      const view = target && findPopup({ layout, dashboard: generateDashboard(snapshot, { grouping: 'type', locale: nl.locale }), snapshot, t: nl }, target);
      Object.assign(screen, { view, ...props });
      await drawn();
    };
    const window = screen.shadowRoot!.querySelector<MhPopup>('mh-popup')!;
    return {
      screen, window, show, section: () => window.querySelector<MhSection>('mh-section')!, body: () => window.shadowRoot!.querySelector<HTMLElement>('.body')!,
      labels: () => [...window.querySelectorAll('[slot="alarms"] mh-chip')].map((chip) => chip.textContent!.trim()),
    };
  };
  return { ...fake, ctx, layout, snapshot, opened, drawn, report, page, popup, viewOf };
}

const planIn = (section: MhSection): MhPlanSection | null => section.shadowRoot!.querySelector('mh-plan-section');
const pointsIn = (section: MhSection): MhPlanPoint[] => [...planIn(section)!.shadowRoot!.querySelectorAll('mh-plan-point')];
const touch = (section: MhSection, id: string): HTMLElement => pointsIn(section).find(({ dataset }) => dataset['id'] === id)!.shadowRoot!.querySelector<HTMLElement>('.touch')!;
/** The labels of alarms on the plan. */
const marks = (section: MhSection): HTMLElement[] => [...planIn(section)!.shadowRoot!.querySelector('mh-plan-alarms')!.shadowRoot!.querySelectorAll<HTMLElement>('mh-chip[data-mark]')];
const tileIds = (section: MhSection): string[] => [...section.shadowRoot!.querySelectorAll<HTMLElement>('.tiles > [data-tile-id]')].map(({ dataset }) => dataset['tileId']!);
const floorOf = (section: MhSection): string | undefined => section.shadowRoot!.querySelector('mh-plan-tabs')!.shadowRoot!.querySelector('[aria-selected="true"]')?.textContent?.trim();
const climb = (section: MhSection, id: string): void => {
  const stairs = [...planIn(section)!.shadowRoot!.querySelectorAll<HTMLElement>('mh-plan-place')].find(({ dataset }) => dataset['id'] === id)!;
  stairs.shadowRoot!.querySelector<HTMLElement>('button')!.click();
};
/** What is in this part of the menu of a section, and which of that is off. */
const itemsIn = (section: MhSection, id: string): string[] => {
  const { groups } = section.shadowRoot!.querySelector('mh-section-menu') as unknown as { groups: MhMenu['groups'] };
  const { items } = groups.find((group) => 'id' in group && group.id === id) as { items: { id: string; disabled?: boolean }[] };
  return items.map((item) => `${item.id}${item.disabled ? ' off' : ''}`);
};
const zoomIn = async (section: MhSection, drawn: () => Promise<void>): Promise<void> => { planIn(section)!.shadowRoot!.querySelectorAll<HTMLElement>('.zooms button')[1]!.click(); await drawn(); };

// ----- as the whole of a dashboard -----

test('fills the panel with all of its section: the plan, its floors and the tiles beneath it', async () => {
  const h = await home([usual()], PANEL);
  const { root, stage, section } = await h.page();
  expect([...stage()!.children]).toEqual([section()]);
  expect([stage()!.classList.contains('plan'), section().hasAttribute('panel'), section().folded, section().boardId]).toEqual([true, true, false, 'd-1']);
  expect([pointsIn(section()).map(({ dataset }) => dataset['id']), tileIds(section()), floorOf(section())]).toEqual([['t-1@0', 't-2@0'], ['t-3'], 'Beneden']);
  expect([root.querySelector('mh-header') !== null, root.querySelector('mh-empty-state')]).toEqual([true, null]);
});

test('with the header hidden an alarm stands in the strip above it and on the plan', async () => {
  const h = await home([onPlan([smoke('t-1', { at: [aSpot({ x: 200 })] })])], HIDDEN);
  const { root, stage, section } = await h.page();
  expect([root.querySelector('mh-header'), root.querySelector('.panel-alarms'), planIn(section()) !== null]).toEqual([null, null, true]);
  await h.report('kitchen-smoke', 'alarm_smoke', true);
  expect([...root.querySelectorAll('.panel-alarms mh-chip')].map((chip) => chip.textContent!.trim())).toEqual([SMOKE]);
  expect(marks(section()).map((chip) => chip.textContent!.replace(/\s+/g, ' ').trim())).toEqual([SMOKE]);
  expect(stage()!.contains(section())).toBe(true);
});

test('a first tile whose device is gone takes nothing away: the plan stands there with the others', async () => {
  const h = await home([onPlan([lamp('t-gone', 'no-such-device', { at: [aSpot({ x: 500 })] }), lamp('t-1', 'living-ceiling', { at: [aSpot({ x: 200 })] })])], PANEL);
  const { root, section } = await h.page();
  expect([root.querySelector('mh-empty-state'), pointsIn(section()).map(({ dataset }) => dataset['id'])]).toEqual([null, ['t-1@0', 't-gone@0']]);
});

test('is never over the whole screen, whatever was chosen for a widget there: the bar and the header stay', async () => {
  const h = await home([usual()], { arrangement: { kind: 'panel', full: true } });
  const { root, stage, section } = await h.page({ fullScreen: { safe: false, fully: false, framesFully: 'unknown' } });
  expect([root.querySelector('mh-corner-button'), root.querySelector('mh-rail') !== null, root.querySelector('mh-header') !== null]).toEqual([null, true, true]);
  expect([...stage()!.children]).toEqual([section()]);
});

test('a panel with a tile has no section, and stays the panel it was', async () => {
  const h = await home([ownSection('own:one', [lamp('t-1', 'living-ceiling')])], PANEL);
  const { root, stage } = await h.page();
  expect([stage()!.className, [...stage()!.children].map(({ localName }) => localName), root.querySelector('mh-section')]).toEqual(['panel-stage', ['mh-light-tile'], null]);
});

test('hidden by a condition the panel says so, as it does of a tile, and has the plan again while it is arranged', async () => {
  const h = await home([usual({ show: NEVER } as Partial<SectionLayout>)], PANEL);
  const { root, stage, section, give } = await h.page();
  expect([root.querySelector('mh-section'), stage()!.querySelector('mh-empty-state')!.getAttribute('heading')]).toEqual([null, 'Nu verborgen door een voorwaarde']);
  expect(stage()!.textContent!.trim()).toBe('Zodra de voorwaarde weer klopt, verschijnt de plattegrond vanzelf.');
  await give({ editing: true });
  expect([root.querySelector('.panel-stage mh-empty-state'), planIn(section()) !== null]).toEqual([null, true]);
});

test('arranging it: another one in its place, or an empty panel, and the menus of its section and of a tile on the plan', async () => {
  const h = await home([usual()], PANEL);
  const { element, root, section, give } = await h.page({ editing: true });
  const [edits, picks, dialogs] = [record<{ edit: LayoutEdit }>(element, 'layout-edit'), record(element, 'open-panel-pick'), record(element, 'open-section-dialog')];
  const buttons = [...root.querySelectorAll<HTMLElement>('.panel-bar mh-button')];
  expect(buttons.map((button) => button.textContent!.trim())).toEqual(['Vervangen', 'Leegmaken']);
  buttons[0]!.click();
  buttons[1]!.click();
  expect([picks.length, edits.map(({ edit }) => edit)]).toEqual([1, [{ type: 'set-panel-tile', dashboardId: 'd-1', tile: null }]]);
  // the section is not dragged in a panel, so there is nothing to take it by
  expect([...section().shadowRoot!.querySelectorAll('[data-grip]')]).toEqual([]);
  // there is no other column and nothing beside it, and what fills a dashboard is never one row
  expect(itemsIn(section(), 'layout')).toEqual(['rename', 'show', 'up off', 'down off', 'remove']);
  expect(itemsIn(section(), 'display')).toEqual(['toggle-frame', 'toggle-heading']);
  section().dispatchEvent(new CustomEvent('section-action', { detail: { sectionId: 'own:plan', action: 'rename' }, bubbles: true, composed: true }));
  expect(dialogs).toEqual([{ sectionId: 'own:plan', column: 'left' }]);
  touch(section(), 't-1@0').click();
  await h.drawn();
  const menu = root.querySelector<MhMenu>('mh-menu.tile-menu')!;
  expect([menu.open, menu.anchor]).toEqual([true, touch(section(), 't-1@0')]);
  await give({ editing: false });
  expect([root.querySelector('.panel-bar'), root.querySelector('mh-menu.tile-menu')]).toEqual([null, null]);
});

test('a tile beneath the plan is dragged to another place among them, as on every page', async () => {
  const h = await home([usual({ tiles: [...usual().tiles, lamp('t-4', 'kitchen-counter')] })], PANEL);
  const { element, root, section, give } = await h.page({ editing: true });
  const edits = record<{ edit: LayoutEdit }>(element, 'layout-edit');
  const tile = (id: string) => section().shadowRoot!.querySelector<HTMLElement>(`[data-tile-id="${id}"]`)!;
  const at = (of: HTMLElement, left: number, top: number, width: number, height: number) => { of.getBoundingClientRect = () => new DOMRect(left, top, width, height); };
  at(section(), 0, 0, 800, 600);
  at(tile('t-3'), 0, 500, 100, 80);
  at(tile('t-4'), 110, 500, 100, 80);
  const pointer = (target: EventTarget, type: string, x: number, y: number) => target.dispatchEvent(new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: x, clientY: y, bubbles: true, composed: true, cancelable: true }));
  const drag = async () => {
    pointer(tile('t-3').shadowRoot!.querySelector('[data-grip]')!, 'pointerdown', 50, 540);
    pointer(window, 'pointermove', 200, 540);
    await h.drawn();
    const lifted = root.querySelector('.lifted') !== null;
    pointer(window, 'pointerup', 200, 540);
    // the click that comes with it does nothing; the next one does
    vi.advanceTimersByTime(1);
    await h.drawn();
    return lifted;
  };
  expect([await drag(), edits]).toEqual([true, [{ edit: { type: 'move-tile', dashboardId: 'd-1', tileId: 't-3', toSectionId: 'own:plan', index: 3 } }]]);
  // the one tile of a panel has no other place to go to
  await give({ board: h.viewOf(board('d-1', [ownSection('own:one', [lamp('t-1', 'living-ceiling')])], PANEL)) });
  const only = root.querySelector<HTMLElement>('.panel-stage > [data-tile-id], .panel-stage > mh-light-tile')!;
  pointer(only, 'pointerdown', 50, 540);
  pointer(window, 'pointermove', 200, 540);
  await h.drawn();
  expect([root.querySelector('.lifted'), edits.length]).toEqual([null, 1]);
});

test('a photo behind its section is not in a panel, nor to be chosen there; on the page it is both', async () => {
  const files = filesContext(fakeFiles([{ name: 'avondmeer' }]));
  const sections = [usual({ backdrop: backdrop('avondmeer') })];
  const seen = async (partial: Partial<DashboardLayout>) => {
    const { section, give } = await (await home(sections, partial, { files })).page();
    const behind = section().shadowRoot!.querySelector('mh-backdrop') !== null;
    await give({ editing: true });
    return [behind, itemsIn(section(), 'layout').includes('backdrop')];
  };
  expect([await seen({}), await seen(PANEL)]).toEqual([[true, true], [false, false]]);
});

// ----- in a window -----

const PLAN = { boardId: 'd-1', sectionId: 'own:plan' };
/** One alarm on the plan, on the floor and the place that are said. */
const alarmed = (partial: Parameters<typeof aSpot>[0] = {}) => onPlan([lamp('t-1', 'living-ceiling', { at: [aSpot({ x: 200 })] }), smoke('t-9', { at: [aSpot({ x: 700, ...partial })] })]);

test('a dashboard that is a floor plan has it in the window too, and not one that is hidden', async () => {
  const h = await home([usual()], PANEL);
  const p = await h.popup();
  await p.show({ boardId: 'd-1' });
  expect([p.window.querySelector('mh-empty-state'), pointsIn(p.section()).length, tileIds(p.section())]).toEqual([null, 2, ['t-3']]);
  const away = await home([usual({ show: NEVER } as Partial<SectionLayout>)], PANEL);
  const q = await away.popup();
  await q.show({ boardId: 'd-1' });
  expect(q.window.textContent!.trim()).toBe('Hier is nu niets te zien.');
});

test('a collapsed one without any tile opens all the same: for its rooms, for what is gone from it, and to come back from the list', async () => {
  const rooms = { floors: [aFloor('f-in', { rooms: [{ id: 'r-1', name: 'Keuken', zone: 'kitchen', shape: { x: 0, y: 0, w: 500, h: 400 } }] })] };
  const lost = lamp('t-gone', 'no-such-device', { at: [aSpot({ x: 500 })] });
  const opened = async (section: SectionLayout, more: Partial<UiContext> = {}) => {
    const p = await (await home([section], {}, more)).popup();
    await p.show(PLAN);
    return p;
  };
  const names = [...planIn((await opened(onPlan([], { plan: rooms, folded: true }))).section())!.shadowRoot!.querySelectorAll('mh-plan-place')].map((place) => place.shadowRoot!.textContent!.trim());
  expect(names).toEqual(['Keuken, kamer, 1 lamp aan']);
  expect(pointsIn((await opened(onPlan([lost], { folded: true }))).section()).map(({ dataset }) => dataset['id'])).toEqual(['t-gone@0']);
  const plans = { asList: () => true, setList: () => {} } as UiContext['plans'];
  expect((await opened(onPlan([], { folded: true }), { plans })).section().shadowRoot!.querySelector('button.as')!.getAttribute('aria-label')).toBe(nl('plan.asPlan'));
  // where only tiles are drawn there is nothing, and neither is there while conditions hide every tile, as on the page
  const safe = { boards: () => [], openBoard: () => {}, own: () => [], safe: () => true } as unknown as UiContext['widgets'];
  for (const p of [await opened(onPlan([], { folded: true }), { widgets: safe }), await opened(onPlan([lamp('t-1', 'living-ceiling', { at: [aSpot()], show: NEVER })], { folded: true }))]) {
    expect([p.window.querySelector('mh-section'), p.window.textContent!.trim()]).toEqual([null, 'Hier is nu niets te zien.']);
  }
});

test('nor is it one row there, also when its section was collapsed before it became the whole of a dashboard', async () => {
  const h = await home([usual({ folded: true })], PANEL);
  const [{ section }, p] = [await h.page(), await h.popup()];
  await p.show({ boardId: 'd-1' });
  expect([section(), p.section()].map((one) => [one.folded, pointsIn(one).length])).toEqual([[false, 2], [false, 2]]);
});

test('an alarm on the plan that is in sight has no label under the head of the window', async () => {
  const sight = fakeSight();
  const h = await home([alarmed()]);
  const p = await h.popup();
  await p.show(PLAN);
  await h.report('kitchen-smoke', 'alarm_smoke', true);
  // it is looked at by its label on the plan, and the browser said nothing of it yet
  expect([marks(p.section()).length, sight.watched(p.body()), p.labels()]).toEqual([1, marks(p.section()), []]);
  sight.tell(p.body(), marks(p.section())[0]!, 1);
  await h.drawn();
  expect(p.labels()).toEqual([]);
});

test('nor has one that goes on already when the window opens', async () => {
  const sight = fakeSight();
  const h = await home([alarmed()]);
  await h.report('kitchen-smoke', 'alarm_smoke', true);
  const p = await h.popup();
  await p.show(PLAN);
  expect([sight.watched(p.body()), p.labels()]).toEqual([marks(p.section()), []]);
  sight.tell(p.body(), marks(p.section())[0]!, 0);
  await h.drawn();
  // the window is scrolled away from it
  expect(p.labels()).toEqual([SMOKE]);
});

test('one on the other floor has a label there, that stays when somebody goes up the stairs to it, until it is over', async () => {
  const sight = fakeSight();
  const h = await home([alarmed({ floor: 'f-up' })]);
  const p = await h.popup();
  await p.show(PLAN);
  await h.report('kitchen-smoke', 'alarm_smoke', true);
  expect([p.labels(), sight.watched(p.body())]).toEqual([[SMOKE], []]);
  climb(p.section(), 'i-up');
  await h.drawn();
  expect([floorOf(p.section()), sight.watched(p.body())]).toEqual(['Boven', marks(p.section())]);
  sight.tell(p.body(), marks(p.section())[0]!, 1);
  await h.drawn();
  expect(p.labels()).toEqual([SMOKE]);
  await h.report('kitchen-smoke', 'alarm_smoke', false);
  expect([p.labels(), sight.watched(p.body())]).toEqual([[], []]);
});

test('one that goes out of sight on the plan gets a label: another floor, or beyond the edge of what is zoomed in', async () => {
  const sight = fakeSight();
  const h = await home([alarmed({ x: 980, y: 20 })]);
  const p = await h.popup();
  await p.show(PLAN, { density: 'phone' });
  await h.report('kitchen-smoke', 'alarm_smoke', true);
  sight.tell(p.body(), marks(p.section())[0]!, 1);
  await h.drawn();
  expect(p.labels()).toEqual([]);
  for (let i = 0; i < 4; i += 1) await zoomIn(p.section(), h.drawn);
  expect([marks(p.section()), p.labels()]).toEqual([[], [SMOKE]]);
  const other = await home([alarmed()]);
  const q = await other.popup();
  await q.show(PLAN);
  await other.report('kitchen-smoke', 'alarm_smoke', true);
  sight.tell(q.body(), marks(q.section())[0]!, 1);
  await other.drawn();
  climb(q.section(), 'i-up');
  await other.drawn();
  expect(q.labels()).toEqual([SMOKE]);
});

test('one of a tile beneath the plan has a label as long as that tile is below the edge', async () => {
  const sight = fakeSight();
  const h = await home([onPlan([smoke('t-1', { at: [aSpot()] }), leak('t-2')])]);
  const p = await h.popup();
  await p.show(PLAN);
  await h.report('kitchen-leak', 'alarm_water', true);
  const tile = p.section().shadowRoot!.querySelector('[data-tile-id="t-2"]')!;
  expect([sight.watched(p.body()), p.labels()]).toEqual([[tile], []]);
  sight.tell(p.body(), tile, 0);
  await h.drawn();
  expect(p.labels()).toEqual([LEAK]);
});

test('where nothing says how large the plan is, every alarm on it has a label', async () => {
  fakeSight();
  planRoom({ w: 0, h: 0 });
  const h = await home([alarmed()]);
  await h.report('kitchen-smoke', 'alarm_smoke', true);
  const p = await h.popup();
  await p.show(PLAN);
  expect(p.labels()).toEqual([SMOKE]);
});

test('a tile is seen by its label on the plan it stands on, and by nothing where that is not in sight; any other by itself', () => {
  const [one, two, three, mark] = [0, 1, 2, 3].map(() => document.createElement('i')) as unknown as [Element, Element, Element, Element];
  const tiles = [{ kind: 'sensor', id: 't-1' }, { kind: 'sensor', id: 't-2' }, { kind: 'sensor', id: 't-3' }] as TileSpec[];
  const section = { id: 'own:plan', kind: 'own', titleKey: 'section.own', tiles, plan: { view: HOUSE, spots: { 't-1': [aSpot()], 't-2': [aSpot({ floor: 'f-up' })] }, gone: [] } } as unknown as MhPlanSection['section'];
  // of the first two there is still an element from when they were drawn as tiles
  const seen = placesOf(new Map([['t-1', one], ['t-2', two], ['t-3', three]]), [{ section, alarmPlaces: () => new Map([['t-1', mark]]) }]);
  expect([...seen]).toEqual([['t-1', mark], ['t-3', three]]);
});

// ----- on the page -----

test('a collapsed one is one row, and stands whole in the window that it opens', async () => {
  const h = await home([usual({ folded: true })]);
  const { section } = await h.page();
  expect([section().folded, planIn(section()), section().hasAttribute('panel')]).toEqual([true, null, false]);
  section().shadowRoot!.querySelector<HTMLElement>('button.row')!.click();
  expect(h.opened).toEqual([PLAN]);
  const p = await h.popup();
  await p.show(h.opened[0]!);
  expect([p.section().folded, pointsIn(p.section()).length]).toEqual([false, 2]);
});

test('the stairs change only the plan that they are on, also while it stands there twice', async () => {
  const h = await home([usual()]);
  const [{ section }, p] = [await h.page(), await h.popup()];
  await p.show(PLAN);
  climb(section(), 'i-up');
  await h.drawn();
  expect([floorOf(section()), floorOf(p.section())]).toEqual(['Boven', 'Beneden']);
  climb(p.section(), 'i-up');
  climb(section(), 'i-down');
  await h.drawn();
  expect([floorOf(section()), floorOf(p.section())]).toEqual(['Beneden', 'Boven']);
});

test('the name of a room opens that as the rooms open here: as a page, or in a window', async () => {
  const [openBoard, open] = [vi.fn(), vi.fn()];
  const widgets = { boards: () => [{ id: ROOMS_ID, name: 'Kamers', icon: 'meeting_room' }, { id: 'd-2', name: 'Buiten', icon: 'deck' }], openBoard, own: () => [] } as unknown as UiContext['widgets'];
  const plan = { floors: [aFloor('f-in', { rooms: [
    { id: 'r-1', name: 'Keuken', zone: 'kitchen', shape: { x: 0, y: 0, w: 500, h: 400 } }, { id: 'r-2', name: 'Tuin', shape: { x: 500, y: 0, w: 500, h: 400 }, tap: { do: 'board', boardId: 'd-2' } },
  ] })] };
  for (const rooms of [undefined, () => false, () => true]) {
    const h = await home([onPlan([], { plan })], {}, { widgets, popups: { name: () => null, open, rooms } as unknown as UiContext['popups'] });
    const { section } = await h.page();
    for (const id of ['r-1', 'r-2']) [...planIn(section())!.shadowRoot!.querySelectorAll<HTMLElement>('mh-plan-place')].find(({ dataset }) => dataset['id'] === id)!.shadowRoot!.querySelector<HTMLElement>('button')!.click();
    document.body.replaceChildren();
  }
  expect(openBoard.mock.calls).toEqual([[roomBoardId('kitchen')], ['d-2'], [roomBoardId('kitchen')], ['d-2'], ['d-2']]);
  expect(open.mock.calls).toEqual([[{ zoneId: 'kitchen' }]]);
});

test('under the rest screen it stands still, on the page, in a panel and in a window', async () => {
  const h = await home([usual()]);
  const { section, give } = await h.page();
  const quiet = (of: MhSection) => [planIn(of)!.still, ...pointsIn(of).map((point) => point.quiet)];
  expect(quiet(section())).toEqual([false, false, false]);
  await give({ resting: true });
  expect(quiet(section())).toEqual([true, true, true]);
  await give({ resting: false, board: h.viewOf(board('d-1', [usual()], PANEL)) });
  expect(quiet(section())).toEqual([false, false, false]);
  await give({ resting: true });
  expect(quiet(section())).toEqual([true, true, true]);
  const p = await h.popup();
  await p.show(PLAN);
  expect(quiet(p.section())).toEqual([false, false, false]);
  await p.show(PLAN, { resting: true });
  expect(quiet(p.section())).toEqual([true, true, true]);
  await p.show(null);
  vi.advanceTimersByTime(POPUP_CLOSE_MS);
});

test('what moves by itself on it stands still while it is not in sight, also in a window that is scrolled away from it', async () => {
  const sight = fakeSight();
  const h = await home([onPlan([generic('t-m', 'living-motion', 'alarm_motion', { at: [aSpot()] })])]);
  const [{ section }, p] = [await h.page(), await h.popup()];
  await p.show(PLAN);
  const quiet = () => [section(), p.section()].map((one) => pointsIn(one)[0]!.quiet);
  // a plan is looked at in the screen itself, wherever it stands
  const look = async (one: MhSection, part: number) => { sight.tell(undefined as unknown as Element, planIn(one)!, part); await h.drawn(); };
  expect(quiet()).toEqual([false, false]);
  await look(p.section(), 0);
  expect(quiet()).toEqual([false, true]);
  await look(section(), 0);
  await look(p.section(), 1);
  expect(quiet()).toEqual([true, false]);
});

test('ordinary tiles in the safe look, for whoever chose the list, and while widths are chosen on a phone; in a panel as well', async () => {
  const widgets = (safe: boolean) => ({ boards: () => [], openBoard: () => {}, own: () => [], safe: () => safe }) as unknown as UiContext['widgets'];
  const plans = { asList: (id: string) => id === 'own:plan', setList: () => {} } as UiContext['plans'];
  const EVERY = ['t-1', 't-2', 't-3'];
  for (const partial of [{}, PANEL]) {
    const safe = await home([usual()], partial, { widgets: widgets(true) });
    const one = await safe.page();
    expect([planIn(one.section()), tileIds(one.section())]).toEqual([null, EVERY]);
    const list = await home([usual()], partial, { widgets: widgets(false), plans });
    const two = await list.page();
    expect([planIn(two.section()), tileIds(two.section())]).toEqual([null, EVERY]);
    const three = await (await home([usual()], partial)).page({ density: 'phone', sizing: true });
    expect([planIn(three.section()), tileIds(three.section())]).toEqual([null, EVERY]);
    document.body.replaceChildren();
  }
});

for (const [where, partial] of [['on the page', {}], ['in a panel', PANEL]] as const) {
  test(`a finger over the whole plan ${where} goes to the next dashboard, and one over a plan that is zoomed in does not`, async () => {
    const [WIDTH, clock] = [390, 5_000_000 + (where === 'in a panel' ? 60_000 : 0)];
    vi.setSystemTime(clock);
    vi.stubGlobal('innerWidth', WIDTH);
    const h = await home([usual()], partial);
    const rail = (id: string, name: string) => ({ id, name, icon: 'dashboard', badge: false });
    const { root, section } = await h.page({ density: 'phone', swipe: true, boards: [rail('overview', 'Overzicht'), rail('d-1', 'Huis'), rail(ROOMS_ID, 'Kamers')], sketchOf: (id: string) => ({ name: id, heads: [] }) });
    const over = () => planIn(section())!.shadowRoot!.querySelector<HTMLElement>('.stage')!;
    const point = (type: string, x: number) => {
      const event = new PointerEvent(type, { clientX: x, clientY: 300, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, bubbles: true, composed: true, cancelable: true });
      Object.defineProperty(event, 'timeStamp', { value: Date.now() });
      over().dispatchEvent(event);
    };
    const sketched = async (): Promise<number> => {
      point('pointerdown', 350);
      for (let x = 340; x >= 150; x -= 10) { vi.advanceTimersByTime(20); point('pointermove', x); }
      await h.drawn();
      const { length } = root.querySelectorAll<MhBoardSketch>('mh-board-sketch');
      point('pointercancel', 150);
      vi.advanceTimersByTime(2000);
      await h.drawn();
      return length;
    };
    expect(await sketched()).toBe(1);
    await zoomIn(section(), h.drawn);
    expect([planIn(section())!.hasAttribute('data-own-swipe'), await sketched()]).toEqual([true, 0]);
  });
}
