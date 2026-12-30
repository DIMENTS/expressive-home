// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { toSnapshot } from '../../../src/homey/map';
import type { LayoutEdit } from '../../../src/layout/edit';
import { panelSectionId, type DashboardLayout, type SectionLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import { REBUILD_QUIET_MS, type Controller } from '../../../src/ui/app/controller';
import type { Wall } from '../../../src/ui/app/wall';
import type { WindowScripts } from '../../../src/ui/app/windows';
import type { MhAddPanel } from '../../../src/ui/panels/add-panel';
import type { MhPlanEditor } from '../../../src/ui/panels/plan-editor';
import type { PlanAskDetail } from '../../../src/ui/panels/plan-floors';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MhDashboard } from '../../../src/ui/screens/dashboard-screen';
import type { MhSection } from '../../../src/ui/screens/section';
import type { WallAction } from '../../../src/wall/message';
import { defaultWall } from '../../../src/wall/settings';
import { loadApp } from '../../helpers/app';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { board, flowTile, hubLayout, overview, ownSection, tileLayout } from '../../helpers/layout';
import { aFloor, aSpot } from '../../helpers/plans';
import '../../helpers/quick-style';
import '../../helpers/shadow-focus';

// Making a floor plan in the whole app: the ways to it, the editor in the place of the dashboard, what it is asked, and back.

const sees = { narrow: false };
const PHONE = '(width < 600px)';
beforeAll(loadApp, 60_000);
beforeEach(() => {
  sees.narrow = false;
  vi.stubGlobal('matchMedia', (query: string) => ({ media: query, get matches() { return query === PHONE && sees.narrow; }, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  window.localStorage.clear();
});
afterEach(() => { document.body.replaceChildren(); document.adoptedStyleSheets = []; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const settle = async (app: MhApp) => { for (let i = 0; i < 8; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };
const lamp = (id: string, deviceId = 'living-ceiling', at = [aSpot()]) => tileLayout({ kind: 'light', id, deviceId, size: 'single', dimCapabilityId: 'dim', onoffCapabilityId: 'onoff' }, { at });
const PLAN = { floors: [aFloor('f-in', { name: 'Beneden' }), aFloor('f-up', { name: 'Boven' })] };
const planned = (id = 'own:plan', partial: Partial<SectionLayout> = {}): SectionLayout => ownSection(id, [lamp('t-1'), lamp('t-2', 'kitchen-ceiling')], { name: 'Camper', plan: PLAN, ...partial });
const plain = (): SectionLayout => ownSection('own:plain', [tileLayout({ kind: 'light', id: 't-p', deviceId: 'kitchen-ceiling', size: 'single', dimCapabilityId: 'dim', onoffCapabilityId: 'onoff' })], { name: 'Keuken' });
const PANEL: Partial<DashboardLayout> = { arrangement: { kind: 'panel' } };

type Can = readonly string[] | null;
interface Options { sections?: SectionLayout[]; dashboard?: Partial<DashboardLayout>; others?: DashboardLayout[]; phone?: boolean; editing?: boolean; kiosk?: boolean; can?: Can; role?: 'edit' | 'use' }

async function launch({ sections = [planned(), plain()], dashboard = {}, others = [], phone = false, editing = true, kiosk = false, can, role }: Options = {}) {
  sees.narrow = phone;
  const hub = fakeHub({ ...toSnapshot(houseRaw('nl')), homeyId: HOMEY_ID, scopes: ['homey'] });
  const config = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  config.stored().layouts = { [HOMEY_ID]: hubLayout([overview(null), board('d-1', sections, dashboard), ...others]) };
  if (kiosk) config.stored().wall = { ...defaultWall(), on: true, kiosk: true };
  const rights = { role };
  let act: (action: WallAction) => boolean = () => false;
  const app = document.createElement('mh-app') as MhApp;
  const environment = {
    configStore: config, createRealClient: () => hub, createDemoClient: () => hub, browserLanguages: ['nl-NL'],
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms === REBUILD_QUIET_MS ? 0 : ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    ...(can !== undefined || role ? { served: {
      pair: async () => 'ok' as const, scanned: () => null, onScanned: () => {}, kind: () => 'tablet' as const, mayArrange: () => rights.role !== 'use', knownRole: () => rights.role ?? 'edit',
      onConflict: () => {}, onUnsaved: () => {}, onNight: () => {}, onNewBuild: () => {}, settled: () => true, reload: () => {}, can: () => can as never,
      wall: { onAction: (listener: (action: WallAction) => boolean) => { act = listener; }, onName: () => {}, set: () => {} },
    } } : {}),
  } as AppEnvironment;
  app.environment = environment;
  document.body.append(app);
  await settle(app);
  const inside = app as unknown as { controller: Controller; wall: Wall; scripts: WindowScripts; overlaid(): boolean };
  const screen = () => deep(app, 'mh-dashboard') as MhDashboard;
  const send = async (from: Element, type: string, detail?: unknown): Promise<void> => {
    from.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
    await settle(app);
  };
  await send(screen(), 'navigate', { to: 'board:d-1' });
  if (editing) await send(screen(), 'toggle-edit');
  const layout = () => app.state.layout.dashboards.find(({ id }) => id === 'd-1')!;
  const press = async (root: ParentNode, selector: string, text: string): Promise<void> => {
    const found = deepAll(root, selector).find((one) => one.textContent!.trim() === text);
    if (!found) throw new Error(`no ${selector} "${text}"`);
    found.click();
    await settle(app);
  };
  const section = (id = 'own:plan') => (deepAll(app, 'mh-section') as MhSection[]).find(({ dataset }) => dataset['sectionId'] === id)!;
  const menuButton = (id?: string) => deep(section(id).shadowRoot!, 'mh-section-menu').shadowRoot!.querySelector('button')!;
  const bar = () => deep(app, 'mh-snackbar');
  const dialog = () => deep(app, 'mh-dialog.confirm') as HTMLElement & { open: boolean; heading: string };
  const add = () => deep(app, 'mh-add-panel') as MhAddPanel;
  return {
    app, inside, screen, send, layout, press, section, menuButton, rights, hub, config,
    act: async (action: WallAction) => { const did = act(action); await settle(app); return did; },
    editor: () => deepAll(app, 'mh-plan-editor')[0] as MhPlanEditor | undefined,
    /** What is chosen from the menu of a section, as somebody does it. */
    choose: async (text: string, id?: string) => {
      const button = menuButton(id);
      button.focus();
      button.click();
      await settle(app);
      await press(section(id).shadowRoot!, '[role="menuitem"]', text);
    },
    planOf: (id: string) => layout().sections!.find((one) => one.id === id)?.plan,
    said: () => bar().shadowRoot!.textContent!.replace(/\s+/g, ' ').trim(),
    undoBySnackbar: () => press(bar(), 'mh-button', 'Ongedaan maken'),
    dialog,
    answer: (text: string) => press(dialog(), 'mh-button', text),
    add,
    planRows: () => deepAll(add(), '[data-plan]').map((row) => deepText(row).replace(/\s+/g, ' ').trim()),
    addPlan: async (at: number) => { deepAll(add(), '[data-plan] mh-button')[at]!.click(); await settle(app); },
    settle: () => settle(app),
  };
}
type Launched = Awaited<ReturnType<typeof launch>>;

/** A change of the plan, as the editor tells it. */
const renamed = (name: string): LayoutEdit => ({ type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', plan: { floors: [aFloor('f-in', { name })] } });

describe('making one', () => {
  test('from the menu of a section: it gets one floor, and the editor stands in the place of the dashboard with what it can begin with', async () => {
    const s = await launch();
    await s.choose('Plattegrond maken', 'own:plain');
    expect([s.planOf('own:plain')!.floors.map(({ name }) => name), s.editor()!.section!.id, s.editor()!.start]).toEqual([['Binnen'], 'own:plain', 'starters']);
    expect(deepAll(s.app, 'mh-section')).toEqual([]);
  });

  test('from "Toevoegen": a section of its own with a floor plan, as wide as the grid, and drawing begins', async () => {
    const s = await launch({ sections: [plain()], dashboard: { arrangement: { kind: 'grid', columns: 3 } } });
    await s.send(s.screen(), 'open-add', { sectionId: 'own:plain' });
    expect(s.planRows()).toEqual([expect.stringContaining('Een tekening van je huis')]);
    await s.addPlan(0);
    const [, made] = s.layout().sections!;
    expect([made!.kind, made!.name, made!.span, made!.plan!.floors.length, made!.id.startsWith('own:s-')]).toEqual(['own', 'Plattegrond', 'full', 1, true]);
    expect([s.editor()!.section!.id, s.editor()!.start, s.add().open]).toEqual([made!.id, 'starters', false]);
  });

  test('a panel with a floor plan has no second one: a tile that is added there goes on the plan', async () => {
    const s = await launch({ sections: [planned(panelSectionId('d-1'))], dashboard: PANEL });
    await s.send(s.screen(), 'open-add', { sectionId: panelSectionId('d-1') });
    expect([s.add().open, s.planRows()]).toEqual([true, []]);
  });

  test('is not there where the app on the hub would not keep it, nor for who may only look', async () => {
    const old = await launch({ can: ['widgets-2'] });
    expect(old.screen().canPlan).toBe(false);
    document.body.replaceChildren();
    const now = await launch({ can: ['widgets-2', 'panel-full'] });
    expect(now.screen().canPlan).toBe(true);
    document.body.replaceChildren();
    const guest = await launch({ can: ['panel-full'], role: 'use', editing: false });
    expect(guest.screen().canPlan).toBe(false);
  });
});

describe('drawing on it', () => {
  const open = async (options: Options = {}): Promise<Launched> => {
    const s = await launch(options);
    await s.choose('Plattegrond bewerken');
    return s;
  };

  test('what is told of it is a change that can be undone, one step for each row of letters', async () => {
    const s = await open();
    expect(s.editor()!.canUndo).toBe(false);
    for (const name of ['B', 'Be', 'Bed']) await s.send(s.editor()!, 'plan-edit', { edit: renamed(name), group: 'name' });
    expect([s.planOf('own:plan')!.floors[0]!.name, s.editor()!.canUndo, s.editor()!.section!.plan!.view.floors[0]!.name]).toEqual(['Bed', true, 'Bed']);
    await s.send(s.editor()!, 'plan-undo');
    expect(s.planOf('own:plan')).toEqual(PLAN);
    expect(deepText(s.app)).toContain('Ongedaan gemaakt.');
  });

  test('"Klaar" brings back the dashboard, still being arranged, with the focus on what it was opened from', async () => {
    const s = await open();
    await s.press(s.editor()!, 'mh-button', 'Klaar');
    expect([s.editor(), s.app.state.editing, deepActiveElement()]).toEqual([undefined, true, s.menuButton()]);
  });

  test('a floor to throw away is asked first, and can be put back', async () => {
    const s = await open();
    const ask: PlanAskDetail = { what: 'remove-floor', floorId: 'f-up', question: { heading: 'Verdieping Boven weggooien?', text: 'Er staan geen apparaten op die nergens anders staan.', ok: 'Weggooien' } };
    await s.send(s.editor()!, 'plan-ask', ask);
    expect([s.dialog().open, s.dialog().heading, s.dialog().textContent]).toEqual([true, ask.question.heading, expect.stringContaining(ask.question.text)]);
    await s.answer('Annuleren');
    expect(s.planOf('own:plan')!.floors.length).toBe(2);
    await s.send(s.editor()!, 'plan-ask', ask);
    await s.answer('Weggooien');
    expect([s.planOf('own:plan')!.floors.map(({ id }) => id), s.said()]).toEqual([['f-in'], expect.stringContaining('Verdieping Boven is weggegooid.')]);
    await s.undoBySnackbar();
    expect([s.planOf('own:plan')!.floors.length, s.editor() !== undefined]).toEqual([2, true]);
  });

  test('beginning anew is asked first too, and what was asked of a floor that went meanwhile does nothing', async () => {
    const s = await open();
    const question = { heading: 'Opnieuw beginnen?', text: 'Wat er getekend is, gaat weg.', ok: 'Opnieuw beginnen' };
    await s.send(s.editor()!, 'plan-ask', { what: 'start-over', floorId: 'f-in', starter: 'van', question });
    await s.answer('Opnieuw beginnen');
    expect(s.planOf('own:plan')!.floors[0]!.rooms.length).toBeGreaterThan(0);
    await s.send(s.editor()!, 'plan-ask', { what: 'remove-floor', floorId: 'f-up', question });
    await s.send(s.editor()!, 'plan-edit', { edit: renamed('Alleen') });
    const before = s.app.state.layout;
    await s.answer('Opnieuw beginnen');
    expect(s.app.state.layout).toBe(before);
  });

  test('closes when its section is gone, and says that what was drawn last is not kept', async () => {
    const s = await open();
    s.inside.controller.edit({ type: 'remove-section', dashboardId: 'd-1', sectionId: 'own:plan' });
    await s.settle();
    expect([s.app.planEdit, s.editor(), s.said()]).toEqual([null, undefined, expect.stringContaining('Deze plattegrond is er niet meer.')]);
    expect(deepAll(s.app, 'mh-section').length).toBe(1);
  });

  test('closes with the plan that somebody made just before and takes back, without a word about it', async () => {
    const s = await launch();
    await s.choose('Plattegrond maken', 'own:plain');
    await s.send(s.editor()!, 'plan-undo');
    expect([s.editor(), s.planOf('own:plain'), s.said()]).toEqual([undefined, undefined, expect.not.stringContaining('niet meer')]);
  });

  test('says so when this device may not arrange any more', async () => {
    const s = await open({ can: ['panel-full'], role: 'edit' });
    s.rights.role = 'use';
    await s.inside.controller.reloadStored();
    await s.settle();
    expect([s.editor(), s.app.planEdit, s.said()]).toEqual([undefined, null, expect.stringContaining('Dit apparaat mag de plattegrond niet meer bewerken.')]);
  });

  test('a change that is not taken is said, never left out quietly', async () => {
    const s = await open();
    await s.send(s.editor()!, 'plan-edit', { edit: { type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:gone', plan: PLAN } });
    expect(s.said()).toContain('Wat je net tekende, is niet bewaard.');
  });

  test('another dashboard closes it, and what was still being typed is kept', async () => {
    const s = await open();
    const editor = s.editor()!;
    const flush = vi.spyOn(editor as unknown as { flush(): void }, 'flush').mockImplementation(() => { editor.dispatchEvent(new CustomEvent('plan-edit', { detail: { edit: renamed('Later') }, bubbles: true, composed: true })); });
    await s.send(s.screen(), 'navigate', { to: 'board:overview' });
    flush.mockRestore();
    expect([s.app.planEdit, s.app.state.boardId === 'd-1', s.planOf('own:plan')!.floors[0]!.name]).toEqual([null, false, 'Later']);
  });

  test('the button to arrange, in the bar beside it, takes it away', async () => {
    const s = await open({ editing: false });
    await s.send(s.screen(), 'toggle-edit');
    expect([s.editor(), s.app.state.editing]).toEqual([undefined, true]);
    await s.choose('Plattegrond bewerken');
    await s.send(s.screen(), 'toggle-edit');
    expect([s.editor(), s.app.state.editing]).toEqual([undefined, false]);
  });

  test('no rest screen comes over it, no flow takes it away, and nothing swipes under it', async () => {
    const s = await open({ can: ['panel-full'], role: 'edit', editing: false });
    const may = () => (s.app as unknown as { mayRest(): boolean }).mayRest();
    expect([may(), s.inside.overlaid()]).toEqual([false, true]);
    expect(await s.act({ do: 'show', board: 'overview' })).toBe(true);
    expect([s.app.state.boardId, s.editor() !== undefined]).toEqual(['d-1', true]);
    await s.press(s.editor()!, 'mh-button', 'Klaar');
    expect([may(), s.inside.overlaid()]).toEqual([true, false]);
  });

  test('on a phone it needs no arranging', async () => {
    const s = await open({ phone: true, editing: false });
    expect([s.editor()!.phone, s.app.state.editing]).toEqual([true, false]);
    await s.press(s.editor()!, 'mh-button', 'Klaar');
    expect(deepAll(s.app, 'mh-section').length).toBe(2);
  });

  test('is not there on a tablet that is locked', async () => {
    const s = await launch({ kiosk: true, editing: false });
    await s.send(s.screen(), 'open-plan', { sectionId: 'own:plan' });
    expect([s.editor(), s.app.planEdit, s.screen().canPlan]).toEqual([undefined, null, false]);
  });

  test('a file for it goes to the plan that asked, and to no other one', async () => {
    const s = await open();
    const done = vi.fn();
    s.editor()!.dispatchEvent(new CustomEvent('pick-file', { detail: { kind: 'photo', done }, bubbles: true, composed: true, cancelable: true }));
    await s.settle();
    expect(s.app.filesOpen).not.toBeNull();
    await s.press(s.editor()!, 'mh-button', 'Klaar');
    expect([s.app.filesOpen, done.mock.calls]).toEqual([null, [[null]]]);
  });

  test('waits for its script, and until then the dashboard is there', async () => {
    const s = await launch();
    const { isThere, load } = s.inside.scripts;
    let come: () => void = () => {};
    const coming = new Promise<void>((done) => { come = done; });
    const known = { there: false };
    Object.assign(s.inside.scripts, { isThere: (tag: string) => (tag === 'mh-plan-editor' ? known.there : isThere(tag as never)), load: (tag: string) => (tag === 'mh-plan-editor' ? coming : load(tag as never)) });
    await s.choose('Plattegrond bewerken');
    expect([s.editor(), deepAll(s.app, 'mh-section').length]).toEqual([undefined, 2]);
    known.there = true;
    come();
    await s.settle();
    expect(s.editor()!.section!.id).toBe('own:plan');
  });
});

describe('taking it away', () => {
  test('is asked first, says that the tiles stay, and can be undone', async () => {
    const s = await launch();
    await s.choose('Plattegrond weghalen');
    expect([s.dialog().open, s.dialog().heading, s.dialog().textContent]).toEqual([true, 'Plattegrond weghalen?', expect.stringContaining('De sectie en haar tegels blijven.')]);
    await s.answer('Weghalen');
    expect([s.planOf('own:plan'), s.layout().sections![0]!.tiles.length, s.said()]).toEqual([undefined, 2, expect.stringContaining('De plattegrond is weggehaald.')]);
    await s.undoBySnackbar();
    expect(s.planOf('own:plan')).toEqual(PLAN);
  });

  test('of a panel with more than one tile says that it becomes an ordinary dashboard, and it does', async () => {
    const id = panelSectionId('d-1');
    const s = await launch({ sections: [planned(id)], dashboard: PANEL });
    await s.choose('Plattegrond weghalen', id);
    expect(s.dialog().textContent).toContain('dit wordt een gewoon dashboard');
    await s.answer('Weghalen');
    expect([s.layout().arrangement, s.layout().sections![0]!.tiles.length]).toEqual([undefined, 2]);
  });

  test('a point of what is gone from the house goes by the name it had, and can be put back', async () => {
    const s = await launch({ sections: [planned('own:plan', { tiles: [lamp('t-1'), lamp('t-gone', 'nobody')] }), plain()] });
    const tiles = () => s.layout().sections![0]!.tiles.map(({ id }) => id);
    const was = tiles();
    await s.send(s.screen(), 'layout-edit', { edit: { type: 'remove-tile', dashboardId: 'd-1', tileId: 't-gone' }, name: 'Lamp hal' });
    expect([tiles(), s.said()]).toEqual([['t-1'], expect.stringContaining('Lamp hal is van dit dashboard gehaald.')]);
    await s.undoBySnackbar();
    expect(tiles()).toEqual(was);
  });
});

describe('as a panel', () => {
  const setPanel = async (s: Launched) => {
    await s.send(s.screen(), 'board-action', { id: 'layout' });
    await s.send(deep(s.app, 'mh-board-layout-panel'), 'set-arrangement', { arrangement: { kind: 'panel' } });
  };
  const question = (s: Launched) => deep(s.app, 'mh-dialog.panel-confirm-dialog') as HTMLElement & { open: boolean };

  test('a dashboard with a floor plan asks what stays: the plan first, or one of the tiles', async () => {
    const s = await launch();
    await setPanel(s);
    const list = deep(question(s), 'mh-radio-list') as HTMLElement & { options: { id: string; label: string }[]; value: string };
    expect([question(s).open, deepAll(question(s), 'h3').map((h) => h.textContent!.trim()), list.options[0], list.options.length]).toEqual([true, ['Wat blijft er in beeld?'], { id: 'plan:own:plan', label: 'Plattegrond Camper' }, 4]);
    await s.press(question(s), 'mh-button', 'Paneel maken');
    const [only, ...more] = s.layout().sections!;
    expect([only!.plan, only!.tiles.length, more, s.layout().arrangement]).toEqual([PLAN, 2, [], { kind: 'panel' }]);
  });

  test('a tile that is chosen there is all that stays', async () => {
    const s = await launch();
    await setPanel(s);
    await s.send(deep(question(s), 'mh-radio-list'), 'change', { value: 't-p' });
    await s.press(question(s), 'mh-button', 'Paneel maken');
    expect(s.layout().sections!.map(({ plan, tiles }) => [plan, tiles.map(({ id }) => id)])).toEqual([[undefined, ['t-p']]]);
  });

  test('a dashboard that is one plan becomes the panel with it at once', async () => {
    const s = await launch({ sections: [planned()] });
    await setPanel(s);
    expect([question(s).open, s.layout().sections![0]!.plan, s.layout().sections![0]!.tiles.length]).toEqual([false, PLAN, 2]);
  });

  test('an empty panel gets a copy of a plan that stands elsewhere, or a new one', async () => {
    const s = await launch({ sections: [], dashboard: PANEL, others: [board('d-2', [planned('own:there')])] });
    await s.send(s.screen(), 'open-panel-pick');
    expect(s.planRows()).toEqual([expect.stringMatching(/^Plattegrond Camper/), expect.stringMatching(/^PlattegrondEen tekening/)]);
    await s.addPlan(0);
    const [copy] = s.layout().sections!;
    const ids = copy!.tiles.map(({ id }) => id);
    expect([copy!.id, copy!.plan, ids.length, ids.includes('t-1'), s.editor(), s.add().open]).toEqual([panelSectionId('d-1'), PLAN, 2, false, undefined, false]);
    expect(s.said()).toContain('Plattegrond Camper staat nu in Paneel.');
    await s.undoBySnackbar();
    expect(s.layout().sections).toEqual([]);
    await s.send(s.screen(), 'open-panel-pick');
    await s.addPlan(1);
    expect([s.layout().sections!.map(({ id }) => id), s.editor()!.start]).toEqual([[panelSectionId('d-1')], 'starters']);
  });

  test('emptying a panel with a floor plan can be undone from the notice', async () => {
    const s = await launch({ sections: [planned(panelSectionId('d-1'))], dashboard: PANEL });
    await s.send(s.screen(), 'layout-edit', { edit: { type: 'set-panel-tile', dashboardId: 'd-1', tile: null } });
    expect([s.layout().sections!.some(({ plan }) => plan), s.said()]).toEqual([false, expect.stringContaining('Plattegrond Camper is van dit dashboard gehaald.')]);
    await s.undoBySnackbar();
    expect(s.layout().sections![0]!.plan).toEqual(PLAN);
  });
});

test('a flow on a plan is told by its own name when it goes', async () => {
  const s = await launch({ sections: [planned('own:plan', { tiles: [{ ...flowTile('t-f', 'nobody'), at: [aSpot()] }] })] });
  await s.send(s.screen(), 'layout-edit', { edit: { type: 'remove-tile', dashboardId: 'd-1', tileId: 't-f' }, name: 'Alles uit' });
  expect(s.said()).toContain('Alles uit is van dit dashboard gehaald.');
});
