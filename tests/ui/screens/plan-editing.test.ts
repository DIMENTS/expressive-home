// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import { toSnapshot } from '../../../src/homey/map';
import { createTranslate } from '../../../src/i18n';
import { boardFromLayout } from '../../../src/layout/board';
import { applyEdit, type LayoutEdit } from '../../../src/layout/edit';
import type { DashboardLayout, HubLayout, SectionLayout, TileLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import { PLAN_LIMITS } from '../../../src/plan/types';
import type { DashboardStatus, UiContext } from '../../../src/ui/app/context';
import { firstPlan, type PlanRemoval } from '../../../src/ui/model/new-plan';
import type { MhPlanEditor } from '../../../src/ui/panels/plan-editor';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MenuGroup, MhMenu } from '../../../src/ui/parts/menu';
import type { MhPlanPoint } from '../../../src/ui/parts/plan-point';
import type { MhDashboard, PlanEditing } from '../../../src/ui/screens/dashboard-screen';
import type { MhPlanSection } from '../../../src/ui/screens/plan-section';
import type { MhSection } from '../../../src/ui/screens/section';
import '../../../src/ui/panels/plan-editor';
import '../../../src/ui/screens/dashboard-screen';
import '../../../src/ui/tiles/index';
import '../../helpers/shadow-focus';
import { deepAll, deepText } from '../../helpers/deep';
import { board, heroSection, hubLayout, overview, ownSection, tileLayout } from '../../helpers/layout';
import { mount, record } from '../../helpers/mount';
import { planRoom } from '../../helpers/plan-section';
import { aFloor, aSpot } from '../../helpers/plans';
import { fakeContext } from '../../helpers/ui-context';

// Making, changing and taking away a floor plan on a dashboard: what the menus of it say, and the editor in its place.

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

const lamp = (id: string, deviceId: string, partial: Partial<TileLayout> = {}) => tileLayout({ kind: 'light', id, deviceId, size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' } as TileSpec, partial);
const smoke = (id: string) => tileLayout({ kind: 'generic', id, deviceId: 'kitchen-smoke', size: 'single', capabilityId: 'alarm_smoke' } as TileSpec);
const PLAN = { floors: [aFloor('f-in', { name: 'Beneden' }), aFloor('f-up', { name: 'Boven' })] };
const planned = (id = 'own:plan', partial: Partial<SectionLayout> = {}): SectionLayout =>
  ownSection(id, [lamp(`${id}-1`, 'living-ceiling', { at: [aSpot({ x: 200 })] }), lamp(`${id}-2`, 'living-mood', { at: [aSpot({ x: 700 })] })], { name: 'Huis', plan: PLAN, ...partial });
const plain = (partial: Partial<SectionLayout> = {}): SectionLayout => ownSection('own:plain', [lamp('t-p', 'kitchen-ceiling')], { name: 'Keuken', ...partial });
const PANEL: Partial<DashboardLayout> = { arrangement: { kind: 'panel' } };

interface Way { sections?: SectionLayout[]; dashboard?: Partial<DashboardLayout>; others?: DashboardLayout[]; status?: Partial<DashboardStatus>; props?: Record<string, unknown> }

/** The example house with a dashboard of these sections, held as the app holds it: what is asked of the layout is done. */
async function home({ sections = [planned(), plain()], dashboard = {}, others = [], status = {}, props = {} }: Way = {}) {
  const snapshot = toSnapshot(houseRaw('nl'));
  const fake = fakeContext(Object.values(snapshot.devices), status, snapshot.flows);
  fake.store.load(snapshot);
  fake.flush();
  const ctx: UiContext = { ...fake.ctx, t: nl };
  let layout: HubLayout = hubLayout([overview(null), board('d-1', sections, { name: 'Huis', ...dashboard }), ...others]);
  const element = document.createElement('mh-dashboard') as MhDashboard;
  const drawn = async (): Promise<void> => {
    for (let round = 0; round < 14; round += 1) {
      await Promise.resolve();
      await Promise.all(deepAll(document.body, '*').map((one) => (one as { updateComplete?: Promise<unknown> }).updateComplete));
    }
  };
  const boardOf = () => boardFromLayout(layout.dashboards[1]!, snapshot, 'nl');
  const happened: [type: string, detail: unknown][] = [];
  element.addEventListener('layout-edit', (event) => {
    const { detail } = event as CustomEvent<{ edit: LayoutEdit }>;
    happened.push(['layout-edit', detail]);
    layout = applyEdit(layout, detail.edit);
    Object.assign(element, { layout, board: boardOf() });
  });
  for (const type of ['open-plan', 'remove-plan', 'plan-edit', 'plan-ask', 'plan-undo', 'plan-done']) element.addEventListener(type, (event) => { happened.push([type, (event as CustomEvent).detail]); });
  Object.assign(element, {
    ctx, layout, board: boardOf(), boardName: 'Huis', phase: 'ready', emptyReason: 'none', banner: 'none', density: 'comfortable', connecting: false, activePanel: 'none', canPlan: true, ...props,
  });
  document.body.append(element);
  await drawn();
  const root = element.shadowRoot!;
  const section = (id = 'own:plan') => [...root.querySelectorAll<MhSection>('mh-section')].find(({ dataset }) => dataset['sectionId'] === id)!;
  const menuOf = (id?: string): MenuGroup[] => (section(id).shadowRoot!.querySelector('mh-section-menu') as unknown as { groups: MenuGroup[] }).groups;
  const give = async (next: Partial<MhDashboard>) => { Object.assign(element, next); await drawn(); };
  return {
    ...fake, ctx, element, root, happened, drawn, give, section, menuOf,
    /** What of the plan is in the menu of a section, or null without any. */
    planMenu: (id?: string): string[] | null => {
      const group = menuOf(id).find((one) => one.id === 'plan');
      return group?.kind === 'items' ? group.items.map((item) => `${item.label}${item.disabled ? ` (${item.reason ?? ''})` : ''}`) : null;
    },
    choose: async (choice: string, id?: string, group = 'plan') => {
      section(id).shadowRoot!.querySelector('mh-section-menu')!.dispatchEvent(new CustomEvent('select', { detail: { group, id: choice } }));
      await drawn();
    },
    editor: () => root.querySelector('mh-plan-editor') as MhPlanEditor | null,
    draw: (planEditing: PlanEditing | null = { sectionId: 'own:plan' }) => give({ planEditing }),
    layout: () => layout,
    change: async (edit: LayoutEdit) => { layout = applyEdit(layout, edit); await give({ layout, board: boardOf() }); },
  };
}

const pointsIn = (section: MhSection): MhPlanPoint[] => [...(section.shadowRoot!.querySelector('mh-plan-section') as MhPlanSection).shadowRoot!.querySelectorAll('mh-plan-point')];
const touch = (section: MhSection, id: string): HTMLElement => pointsIn(section).find(({ dataset }) => dataset['id'] === id)!.shadowRoot!.querySelector<HTMLElement>('.touch')!;

describe('the menu of a section', () => {
  test('without an app that can open the editor is as it was, with a plan and without', async () => {
    const h = await home({ props: { canPlan: undefined, editing: true } });
    expect([h.planMenu(), h.planMenu('own:plain')]).toEqual([null, null]);
    expect(h.menuOf('own:plain').map(({ id }) => id)).toEqual(['layout', 'display', 'colour', 'seed']);
    expect(h.menuOf().map(({ id }) => id)).toEqual(['layout', 'display', 'plan-turn', 'colour', 'seed']);
  });

  test('has a plan to make, or to change and to take away, while the dashboard is arranged', async () => {
    const type = { ...plain({ id: 'type:lights', tiles: [lamp('t-l', 'kitchen-counter')] }), kind: 'lights' as const, name: null };
    const h = await home({ sections: [planned(), plain(), type, heroSection()], props: { editing: true } });
    expect([h.planMenu(), h.planMenu('own:plain'), h.planMenu('type:lights')]).toEqual([['Plattegrond bewerken', 'Plattegrond weghalen'], ['Plattegrond maken'], null]);
    const hero = h.root.querySelector('mh-hero')!.shadowRoot!.querySelector('mh-section-menu') as unknown as { groups: MenuGroup[] };
    expect(hero.groups.some(({ id }) => id === 'plan')).toBe(false);
    await h.give({ editing: false });
    expect([h.planMenu(), h.planMenu('own:plain')]).toEqual([['Plattegrond bewerken'], null]);
  });

  test('says why there cannot be another plan', async () => {
    const eight = board('d-2', Array.from({ length: PLAN_LIMITS.plans }, (_, i) => planned(`own:${i}`)));
    const h = await home({ others: [eight], props: { editing: true } });
    expect([h.planMenu('own:plain'), h.planMenu()]).toEqual([['Plattegrond maken (Er kunnen hooguit 8 plattegronden in huis zijn.)'], ['Plattegrond bewerken', 'Plattegrond weghalen']]);
    // also the tiles of what is not there now
    const many = await home({ sections: [plain({ tiles: Array.from({ length: PLAN_LIMITS.tiles + 1 }, (_, i) => lamp(`t-${i}`, i === 0 ? 'kitchen-ceiling' : `gone-${i}`)) })], props: { editing: true } });
    expect(many.planMenu('own:plain')).toEqual(['Plattegrond maken (Een plattegrond kan hooguit 150 apparaten hebben.)']);
  });

  test('makes one with a floor, and opens it with what that can begin with', async () => {
    const h = await home({ props: { editing: true } });
    await h.choose('make-plan', 'own:plain');
    expect(h.happened).toEqual([
      ['layout-edit', { edit: { type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plain', plan: firstPlan(nl) } }],
      ['open-plan', { sectionId: 'own:plain', start: 'starters' }],
    ]);
    expect(h.planMenu('own:plain')).toEqual(['Plattegrond bewerken', 'Plattegrond weghalen']);
  });

  test('opens the one there is, and asks before it goes', async () => {
    const h = await home({ props: { editing: true } });
    await h.choose('edit');
    await h.choose('remove-plan');
    expect(h.happened).toEqual([['open-plan', { sectionId: 'own:plan' }], ['remove-plan', {
      edit: { type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', plan: null }, question: { heading: 'Plattegrond weghalen?', text: 'De sectie en haar tegels blijven.', ok: 'Weghalen' },
    }]]);
    const panel = await home({ sections: [planned()], dashboard: PANEL, props: { editing: true } });
    expect(panel.planMenu()).toEqual(['Plattegrond bewerken', 'Plattegrond weghalen']);
    await panel.choose('remove-plan');
    expect((panel.happened[0]![1] as PlanRemoval).question.text).toContain('dus dit wordt een gewoon dashboard.');
  });
});

describe('a point of something that is gone from the house', () => {
  const GONE = planned('own:plan', { tiles: [lamp('t-gone', 'no-such-device', { label: 'Lamp hal', at: [aSpot({ x: 500 })] }), lamp('t-1', 'living-ceiling', { at: [aSpot({ x: 200 })] })] });

  test('has a menu while the dashboard is arranged, with only a way to take it away', async () => {
    const h = await home({ sections: [GONE, plain()], props: { editing: true } });
    touch(h.section(), 't-gone@0').click();
    await h.drawn();
    const menu = h.root.querySelector<MhMenu>('mh-menu.tile-menu')!;
    expect([menu.open, menu.label, menu.anchor]).toEqual([true, 'Menu van Lamp hal', touch(h.section(), 't-gone@0')]);
    expect(menu.groups).toEqual([{ kind: 'items', id: 'remove', title: 'Lamp hal', items: [{ id: 'remove', label: 'Weghalen', checked: null, icon: 'delete' }] }]);
    menu.dispatchEvent(new CustomEvent('select', { detail: { group: 'remove', id: 'remove' } }));
    await h.drawn();
    expect(h.happened).toEqual([['layout-edit', { edit: { type: 'remove-tile', dashboardId: 'd-1', tileId: 't-gone' }, name: 'Lamp hal' }]]);
    expect([h.root.querySelector<MhMenu>('mh-menu.tile-menu')!.open, pointsIn(h.section()).map(({ dataset }) => dataset['id'])]).toEqual([false, ['t-1@0']]);
    // the point that had the focus is not there any more
    expect((deepActiveElement()!.getRootNode() as ShadowRoot).host.localName).toBe('mh-section-menu');
  });

  test('is called by the name that was kept of it, and its menu closes when it goes by itself', async () => {
    const h = await home({ sections: [planned('own:plan', { tiles: [lamp('t-gone', 'no-such-device', { at: [aSpot({ x: 500 })] })] })], props: { editing: true } });
    touch(h.section(), 't-gone@0').click();
    await h.drawn();
    const menu = h.root.querySelector<MhMenu>('mh-menu.tile-menu')!;
    expect(menu.label).toBe(`Menu van ${nl('tile.gone')}`);
    await h.give({ ctx: { ...h.ctx, names: () => ({ 'no-such-device': 'Lamp schuur' }) } });
    expect(h.root.querySelector<MhMenu>('mh-menu.tile-menu')!.label).toBe('Menu van Lamp schuur');
    await h.change({ type: 'remove-tile', dashboardId: 'd-1', tileId: 't-gone' });
    expect(h.root.querySelector<MhMenu>('mh-menu.tile-menu')!.open).toBe(false);
  });
});

describe('drawing on it', () => {
  test('stands in the place of the dashboard, with the bar beside it', async () => {
    const h = await home({ props: { editing: true, canUndo: true, dashboard: null } });
    const before = h.section();
    await h.draw();
    const editor = h.editor()!;
    expect([...h.root.querySelector('main')!.children].map(({ localName }) => localName)).toEqual(['h1', 'mh-plan-editor', 'p']);
    expect([h.root.querySelector('mh-rail') !== null, before.isConnected]).toEqual([true, false]);
    expect([editor.section!.id, editor.layout, editor.ctx, editor.canUndo, editor.phone, editor.start, editor.floor]).toEqual(['own:plan', h.layout(), h.ctx, true, false, null, '']);
    // it is wide, and no panel
    expect(h.root.querySelector('.app')!.className.split(' ')).toEqual(['app', 'wide-page']);
  });

  test('begins with what a new one can be, and on the floor that was shown', async () => {
    const h = await home();
    h.section().shadowRoot!.querySelector('mh-plan-tabs')!.dispatchEvent(new CustomEvent('plan-floor', { detail: { id: 'f-up' }, bubbles: true, composed: true }));
    await h.drawn();
    await h.draw({ sectionId: 'own:plan', start: 'starters' });
    expect([h.editor()!.start, h.editor()!.floor]).toEqual(['starters', 'f-up']);
  });

  test('has nothing of a dashboard that is a panel, and keeps its alarms', async () => {
    const h = await home({ sections: [planned('own:plan', { tiles: [...planned().tiles, smoke('t-s')] })], dashboard: PANEL, props: { editing: true } });
    h.store.apply({ type: 'capability', deviceId: 'kitchen-smoke', capabilityId: 'alarm_smoke', value: true, at: null });
    h.flush();
    await h.draw();
    expect([h.root.querySelector('.panel-bar'), h.root.querySelector('.panel-stage'), h.root.querySelector('.app')!.classList.contains('panel')]).toEqual([null, null, false]);
    expect(deepText(h.root.querySelector('.panel-alarms')!)).toContain('Rookmelder');
  });

  test('tells the app what it did, also what was still open when it had to leave the page', async () => {
    const h = await home();
    await h.draw();
    const editor = h.editor()!;
    const tell = (type: string, detail: unknown) => { editor.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); };
    const edit = { type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', plan: firstPlan(nl) };
    tell('plan-edit', { edit });
    tell('plan-undo', null);
    await h.draw(null);
    tell('plan-edit', { edit, group: 'name' });
    tell('plan-ask', { what: 'remove-floor', floorId: 'f-up' });
    expect(h.happened).toEqual([['plan-edit', { edit }], ['plan-undo', null], ['plan-edit', { edit, group: 'name' }], ['plan-ask', { what: 'remove-floor', floorId: 'f-up' }]]);
  });

  test('gives what comes after a yes, to the plan as it is by then', async () => {
    const h = await home();
    const ask = { what: 'remove-floor', floorId: 'f-up' } as const;
    expect(h.element.planAnswer(ask)).toBeNull();
    await h.draw();
    expect(h.element.planAnswer(ask)).toEqual({ type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', plan: { floors: [PLAN.floors[0]] } });
    await h.change({ type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', plan: { floors: [PLAN.floors[0]!] } });
    expect(h.element.planAnswer(ask)).toBeNull();
  });

  test('shows what was changed, and closes when the section or its plan is gone', async () => {
    const h = await home();
    await h.draw();
    const editor = h.editor()!;
    await h.change({ type: 'set-section', dashboardId: 'd-1', sectionId: 'own:plan', name: 'Boot', icon: null });
    expect([h.editor(), editor.section!.name]).toEqual([editor, 'Boot']);
    await h.change({ type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', plan: null });
    expect([h.editor(), h.section().isConnected, h.root.querySelector('mh-header') !== null]).toEqual([null, true, true]);
  });

  test('is drawn again in the other colours when the day goes over in the night', async () => {
    const h = await home();
    await h.draw();
    const asked = vi.spyOn(h.editor()!, 'requestUpdate');
    await h.give({ mode: 'dark' });
    expect(asked).toHaveBeenCalled();
  });

  test('is for who may, on a dashboard: not on a tablet that is locked, nor where only somebody else arranges', async () => {
    for (const status of [{ kiosk: true }, { canArrange: false }]) {
      const h = await home({ status });
      await h.draw();
      expect([h.editor(), h.section().isConnected]).toEqual([null, true]);
      document.body.replaceChildren();
    }
    const h = await home();
    await h.draw({ sectionId: 'own:plain' });
    expect(h.editor()).toBeNull();
    await h.give({ planEditing: { sectionId: 'own:plan' }, phase: 'loading' });
    expect(h.editor()).toBeNull();
  });

  test('is there on a phone too, without arranging, above the bar at the bottom', async () => {
    const h = await home({ props: { density: 'phone', swipe: true, boards: [{ id: 'd-1', name: 'Huis' }, { id: 'd-2', name: 'Boot' }] } });
    await h.draw();
    expect([h.editor()!.phone, h.root.querySelector('mh-nav-bar') !== null, h.root.querySelector('mh-edit-bar')]).toEqual([true, true, null]);
  });

  test('no finger goes to another dashboard from it, and no tip says that one can', async () => {
    const boards = [{ id: 'd-1', name: 'Huis', icon: 'home', hidden: false }, { id: 'd-2', name: 'Boot', icon: 'home', hidden: false }];
    const h = await home({ props: { density: 'phone', swipe: true, swipeTip: true, boards } });
    expect(h.root.querySelector('mh-swipe-tip')).not.toBeNull();
    await h.draw();
    expect(h.root.querySelector('mh-swipe-tip')).toBeNull();
    await h.draw(null);
    expect(h.root.querySelector('mh-swipe-tip')).not.toBeNull();
  });

  test('a menu of a tile closes when it opens', async () => {
    const h = await home({ props: { editing: true } });
    touch(h.section(), 'own:plan-1@0').click();
    await h.drawn();
    expect(h.root.querySelector<MhMenu>('mh-menu.tile-menu')!.open).toBe(true);
    await h.draw();
    await h.draw(null);
    expect(h.root.querySelector<MhMenu>('mh-menu.tile-menu')!.open).toBe(false);
  });
});

describe('coming back from it', () => {
  const scrolls = (from: number) => {
    let top = from;
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => top);
    const scrolled = vi.spyOn(window, 'scrollTo').mockImplementation(((_x: number, y: number) => { top = y; }) as typeof window.scrollTo);
    return { at: () => top, scrolled };
  };
  const focused = () => { const at = deepActiveElement(); return at && at !== document.body ? (at.getRootNode() as ShadowRoot).host?.localName ?? at.localName : null; };

  test('is to the same place on the page, with the focus on the menu it was opened from', async () => {
    const page = scrolls(420);
    const h = await home();
    const before = h.section();
    before.focusMenu();
    const from = deepActiveElement();
    await h.draw();
    expect([page.at(), h.root.activeElement?.localName]).toEqual([0, 'main']);
    await h.draw(null);
    expect([page.at(), h.section() === before, deepActiveElement() === from]).toEqual([420, true, true]);
  });

  test('is to the button in a plan with nothing on it, for as long as that is there', async () => {
    const h = await home({ sections: [planned('own:plan', { tiles: [] })] });
    const button = deepAll(h.section().shadowRoot!, '.empty mh-button')[0]!;
    button.focus();
    const from = deepActiveElement();
    expect(from).not.toBeNull();
    await h.draw();
    await h.draw(null);
    expect(deepActiveElement()).toBe(from);
    await h.draw();
    await h.change({ type: 'add-tiles', dashboardId: 'd-1', sectionId: 'own:plan', tiles: [lamp('t-n', 'living-ceiling')] });
    await h.change({ type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', at: { 't-n': [aSpot()] } });
    await h.draw(null);
    expect(focused()).toBe('mh-section-menu');
  });

  test('is to the menu of a section that was not there before, and to the page when it went meanwhile', async () => {
    const h = await home({ props: { editing: true } });
    h.root.querySelector<HTMLElement>('.add-slot')!.focus();
    await h.draw();
    await h.draw(null);
    expect((deepActiveElement()!.getRootNode() as ShadowRoot).host.getRootNode()).toBe(h.section().shadowRoot);
    await h.draw();
    await h.change({ type: 'remove-section', dashboardId: 'd-1', sectionId: 'own:plan' });
    expect(h.root.activeElement?.localName).toBe('main');
  });

  test('leaves the focus where somebody has it meanwhile, and another dashboard at its own place', async () => {
    const page = scrolls(420);
    const h = await home();
    await h.draw();
    const other = document.createElement('button');
    document.body.append(other);
    other.focus();
    await h.draw(null);
    expect([deepActiveElement(), page.at()]).toEqual([other, 420]);
    await h.draw();
    page.scrolled.mockClear();
    await h.give({ planEditing: null, board: { ...h.element.board!, id: 'd-2' } });
    expect(page.scrolled).not.toHaveBeenCalled();
  });
});

test('nothing of it is on a page that no app gave the editor to', async () => {
  const bare = await mount<MhDashboard>('mh-dashboard', { ctx: fakeContext([]).ctx, board: null, phase: 'loading' });
  expect([bare.canPlan, bare.planEditing, bare.layout]).toEqual([false, null, null]);
  expect(record(bare, 'open-plan')).toEqual([]);
});
