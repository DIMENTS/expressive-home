// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import '../../../src/ui/screens/section';
import '../../../src/ui/screens/hero';
import '../../../src/ui/screens/dashboard-screen';
import type { MhSection } from '../../../src/ui/screens/section';
import type { MhHero } from '../../../src/ui/screens/hero';
import type { MhDashboard } from '../../../src/ui/screens/dashboard-screen';
import type { MhMenu } from '../../../src/ui/parts/menu';
import type { Section, TileSpec, WidgetTileSpec } from '../../../src/dashboard/types';
import type { HomeySnapshot } from '../../../src/homey/types';
import { boardFromLayout, type BoardView } from '../../../src/layout/board';
import type { LayoutEdit } from '../../../src/layout/edit';
import { OVERVIEW_ID, type DashboardLayout, type HubLayout } from '../../../src/layout/types';
import { createLayouts } from '../../../src/ui/app/layouts';
import { createDefaultConfig } from '../../../src/storage/config';
import { createTranslate } from '../../../src/i18n';
import { parseWidgetFile, type WidgetFile } from '../../../src/widgets/widget-file';
import { createSmartClock, HOLD_MS } from '../../../src/smart/clock';
import type { ScreenKind } from '../../../src/smart/screens';
import { camper } from '../../helpers/camper';
import { cap, device, snapshot as snapshotOf } from '../../helpers/build';
import { board, flowTile, heroSection, ownSection, sensorTile, tileLayout } from '../../helpers/layout';
import { deepText } from '../../helpers/deep';
import { inside, mount, record, settle } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

afterEach(() => { document.body.replaceChildren(); });

const makeSection = (partial: Partial<Section> = {}): Section => ({
  id: 'own:a', kind: 'own', titleKey: 'section.own', tiles: [], name: 'Woonkamer', icon: null, ...partial,
});

const viewOf = (layout: DashboardLayout, snapshot?: HomeySnapshot): BoardView =>
  boardFromLayout(layout, snapshot ?? camper().snapshot, 'nl');

// ----- section: frameless & heading hidden -----

test('a frameless section reflects frameless, combines part names and uses frameless tokens in CSS', async () => {
  const fake = camper();
  const el = await mount<MhSection>('mh-section', { section: makeSection({ frame: false }), ctx: fake.ctx, density: 'comfortable', note: '' });
  expect(el.hasAttribute('frameless')).toBe(true);
  expect(inside(el, 'section').getAttribute('part')).toBe('section frameless');

  el.seed = '#3a5ba9';
  await settle(el);
  expect(inside(el, 'section').getAttribute('part')).toBe('section own-colour frameless');

  el.section = makeSection();
  el.seed = null;
  await settle(el);
  expect(el.hasAttribute('frameless')).toBe(false);
  expect(inside(el, 'section').getAttribute('part')).toBe('section');

  const css = (el.constructor as unknown as { styles: { cssText?: string }[] }).styles.map((s) => s.cssText ?? '').join('\n');
  expect(css).toContain(':host([frameless]) section');
  expect(css).toContain('var(--section-frameless-pad)');
  expect(css).toContain('var(--tile-frameless-bg)');
  expect(css).toContain('var(--tile-frameless-inner-bg)');
  expect(css).toContain(':host([frameless][editing]) section');
});

test('heading: false hides the head outside editing with aria-label, and shows edit bar with badge while editing', async () => {
  const fake = camper();
  const el = await mount<MhSection>('mh-section', {
    section: makeSection({ name: 'Lampen', heading: false }),
    ctx: fake.ctx,
    density: 'comfortable',
    note: 'Geen rechten.',
  });
  const sec = inside(el, 'section');
  expect(el.shadowRoot!.querySelector('.head')).toBeNull();
  expect(sec.getAttribute('aria-labelledby')).toBeNull();
  expect(sec.getAttribute('aria-label')).toBe('Lampen');
  expect(inside(el, '.note').classList.contains('no-head')).toBe(true);

  el.editing = true;
  await settle(el);
  const head = inside(el, '.head');
  expect(head.querySelector('.grip')).not.toBeNull();
  expect(head.querySelector('mh-section-menu')).not.toBeNull();
  expect(head.textContent).toContain('Lampen');
  expect(head.textContent).toContain('Kop verborgen');
  expect(sec.getAttribute('aria-labelledby')).toBe(inside(el, 'h2').id);
  expect(sec.getAttribute('aria-label')).toBeNull();
  expect(inside(el, '.note').classList.contains('no-head')).toBe(false);
});

// ----- section: data-tall, placeholder cols/rows, resize measure & phone ordered -----

test('section sets data-tall only when a shown tile or placeholder has rows > 1, and reflects cols/rows on placeholder', async () => {
  const fake = camper();
  const plain: TileSpec = { kind: 'sensor', id: 't-1', deviceId: 'device-13', size: 'single', capabilityId: 'measure_temperature', showCapabilityTitle: false };
  const tall: TileSpec = { ...plain, id: 't-2', cols: 3, rows: 2 };
  const el = await mount<MhSection>('mh-section', { section: makeSection({ tiles: [plain] }), ctx: fake.ctx, density: 'comfortable', note: '' });
  expect(inside(el, '.tiles').hasAttribute('data-tall')).toBe(false);

  el.dropAt = { index: 0, wide: true, cols: 3, rows: 2, height: 220 };
  await settle(el);
  expect(inside(el, '.tiles').hasAttribute('data-tall')).toBe(true);
  const placeholder = inside(el, '.placeholder');
  expect(placeholder.getAttribute('data-cols')).toBe('3');
  expect(placeholder.getAttribute('data-rows')).toBe('2');

  el.dropAt = null;
  el.section = makeSection({ tiles: [plain, tall] });
  await settle(el);
  expect(inside(el, '.tiles').hasAttribute('data-tall')).toBe(true);
});

test('a section with a widget that asks for a second row by itself keeps the rows of its other tiles as before free sizes', async () => {
  const fake = camper();
  const weather: WidgetTileSpec = { kind: 'widget', id: 'w-1', size: 'wide', widget: 'weather', settings: { days: true } };
  const flow = flowTile('f-1', 'flow-1').spec as TileSpec;
  const el = await mount<MhSection>('mh-section', { section: makeSection({ tiles: [weather, flow] }), ctx: fake.ctx, density: 'comfortable', note: '' });
  await settle(el);
  expect(inside(el, 'mh-widget-tile').style.getPropertyValue('grid-row')).toBe('span 2');
  expect(inside(el, '.tiles').hasAttribute('data-tall')).toBe(false);
});

test('section replies to tile-resize-measure with colWidth, rowHeight, gap and maxCols', async () => {
  const fake = camper();
  const el = await mount<MhSection>('mh-section', { section: makeSection(), ctx: fake.ctx, density: 'comfortable', note: '' });
  const grid = inside(el, '.tiles');
  grid.getBoundingClientRect = () => ({ width: 830, height: 200, left: 0, top: 0, right: 830, bottom: 200, x: 0, y: 0, toJSON: () => ({}) });

  let measured: { colWidth: number; rowHeight: number; gap: number; maxCols: 2 | 4 } | null = null;
  grid.dispatchEvent(new CustomEvent('tile-resize-measure', {
    detail: { reply: (m: { colWidth: number; rowHeight: number; gap: number; maxCols: 2 | 4 }) => { measured = m; } },
    bubbles: true,
    composed: true,
  }));
  expect(measured).toEqual({ colWidth: 200, rowHeight: 112, gap: 10, maxCols: 4 });

  grid.getBoundingClientRect = () => ({ width: 410, height: 200, left: 0, top: 0, right: 410, bottom: 200, x: 0, y: 0, toJSON: () => ({}) });
  grid.dispatchEvent(new CustomEvent('tile-resize-measure', {
    detail: { reply: (m: { colWidth: number; rowHeight: number; gap: number; maxCols: 2 | 4 }) => { measured = m; } },
    bubbles: true,
    composed: true,
  }));
  expect(measured).toEqual({ colWidth: 200, rowHeight: 112, gap: 10, maxCols: 2 });
});

test('section forwards span and display menu actions as section-action', async () => {
  const fake = camper();
  const el = await mount<MhSection>('mh-section', { section: makeSection(), ctx: fake.ctx, editing: true });
  const actions = record<{ sectionId: string; action: string }>(el, 'section-action');
  const menu = inside(el, 'mh-section-menu');
  menu.dispatchEvent(new CustomEvent('select', { detail: { group: 'span', id: 'span:full' }, bubbles: true, composed: true }));
  menu.dispatchEvent(new CustomEvent('select', { detail: { group: 'display', id: 'toggle-frame' }, bubbles: true, composed: true }));
  menu.dispatchEvent(new CustomEvent('select', { detail: { group: 'display', id: 'toggle-heading' }, bubbles: true, composed: true }));
  expect(actions).toEqual([
    { sectionId: 'own:a', action: 'span:full' },
    { sectionId: 'own:a', action: 'toggle-frame' },
    { sectionId: 'own:a', action: 'toggle-heading' },
  ]);
});

test('on a phone ordered() treats a tall widget (rows > 1) as wide before first mount', async () => {
  const fake = camper();
  const a: TileSpec = { kind: 'sensor', id: 't-a', deviceId: 'device-13', size: 'single', phoneSize: 'single', capabilityId: 'measure_temperature', showCapabilityTitle: false };
  const tallWidget: TileSpec = { kind: 'widget', id: 't-w', widget: 'clock', settings: {}, size: 'single', phoneSize: 'single', rows: 2 };
  const b: TileSpec = { kind: 'sensor', id: 't-b', deviceId: 'device-13', size: 'single', phoneSize: 'single', capabilityId: 'measure_temperature', showCapabilityTitle: false };
  const el = await mount<MhSection>('mh-section', { section: makeSection({ tiles: [a, tallWidget, b] }), ctx: fake.ctx, density: 'phone' });
  const ids = [...el.shadowRoot!.querySelectorAll('.tiles > *')].map((node) => (node as HTMLElement).dataset['tileId']);
  // b fills the gap after a before the tall widget
  expect(ids).toEqual(['t-a', 't-b', 't-w']);
});

// ----- hero: narrow container query & span action -----

test('hero defines narrow container query for number size and forwards span actions', async () => {
  const fake = camper();
  const el = await mount<MhHero>('mh-hero', { hero: fake.dashboard.hero, ctx: fake.ctx, editing: true, sectionId: 'hero:main' });
  const css = (el.constructor as unknown as { styles: { cssText?: string }[] }).styles.map((s) => s.cssText ?? '').join('\n');
  expect(css).toContain('width < 360px');
  expect(css).toContain('var(--hero-narrow-number-size)');
  const actions = record<{ sectionId: string; action: string }>(el, 'section-action');
  inside(el, 'mh-section-menu').dispatchEvent(new CustomEvent('select', { detail: { group: 'span', id: 'span:2' }, bubbles: true, composed: true }));
  expect(actions).toEqual([{ sectionId: 'hero:main', action: 'span:2' }]);
});

// ----- dashboard-screen: flow grid -----

test('flow grid renders .flow-grid with data-columns, data-span, wide-page for >= 3 cols and one add-slot while editing', async () => {
  const fake = camper();
  const layout: DashboardLayout = {
    ...board('d-grid', [
      heroSection('hero:d-grid', null, 'left'),
      { ...ownSection('own:a', [sensorTile('t-1', 'device-13')], { name: 'Eerste' }), span: 2 },
      { ...ownSection('own:b', [flowTile('t-2', 'flow-1')], { name: 'Tweede' }), span: 'full' },
    ]),
    arrangement: { kind: 'grid', columns: 4 },
  };
  const el = await mount<MhDashboard>('mh-dashboard', {
    ctx: fake.ctx, board: viewOf(layout, fake.snapshot), phase: 'ready', emptyReason: 'none', banner: 'none', density: 'comfortable', editing: true,
  });
  const app = inside(el, '.app');
  expect(app.classList.contains('wide-page')).toBe(true);
  expect(el.shadowRoot!.querySelector('.cols')).toBeNull();
  const grid = inside(el, '.flow-grid');
  expect(grid.getAttribute('data-columns')).toBe('4');
  const children = [...grid.children];
  expect(children.map((c) => c.tagName.toLowerCase())).toEqual(['mh-hero', 'mh-section', 'mh-section', 'button']);
  expect(children[0]!.getAttribute('data-span')).toBe('1');
  expect(children[1]!.getAttribute('data-span')).toBe('2');
  expect(children[2]!.getAttribute('data-span')).toBe('full');

  const secA = children[1] as MhSection;
  expect(secA.place.flow).toEqual({ columns: 4, span: 2 });

  const opens = record<{ sectionId: string | null; column: string }>(el, 'open-section-dialog');
  (children[3] as HTMLButtonElement).click();
  expect(opens).toEqual([{ sectionId: null, column: 'left' }]);

  // 2 columns should NOT have wide-page
  el.board = viewOf({ ...layout, arrangement: { kind: 'grid', columns: 2 } }, fake.snapshot);
  await settle(el);
  expect(inside(el, '.app').classList.contains('wide-page')).toBe(false);
});

test('flow grid handles reorder, span, frame/heading toggle and tile-resize events', async () => {
  const fake = camper();
  const layout: DashboardLayout = {
    ...board('d-grid', [
      ownSection('own:a', [sensorTile('t-1', 'device-13')], { name: 'Eerste' }),
      ownSection('own:b', [flowTile('t-2', 'flow-1')], { name: 'Tweede' }),
    ]),
    arrangement: { kind: 'grid', columns: 3 },
  };
  const el = await mount<MhDashboard>('mh-dashboard', {
    ctx: fake.ctx, board: viewOf(layout, fake.snapshot), phase: 'ready', emptyReason: 'none', banner: 'none', density: 'comfortable', editing: true,
  });
  const edits = record<{ edit: LayoutEdit }>(el, 'layout-edit');
  const grid = inside(el, '.flow-grid');

  grid.dispatchEvent(new CustomEvent('section-action', { detail: { sectionId: 'own:a', action: 'down' }, bubbles: true, composed: true }));
  grid.dispatchEvent(new CustomEvent('section-action', { detail: { sectionId: 'own:a', action: 'span:2' }, bubbles: true, composed: true }));
  grid.dispatchEvent(new CustomEvent('section-action', { detail: { sectionId: 'own:a', action: 'span:full' }, bubbles: true, composed: true }));
  grid.dispatchEvent(new CustomEvent('section-action', { detail: { sectionId: 'own:a', action: 'toggle-frame' }, bubbles: true, composed: true }));
  grid.dispatchEvent(new CustomEvent('section-action', { detail: { sectionId: 'own:a', action: 'toggle-heading' }, bubbles: true, composed: true }));
  grid.dispatchEvent(new CustomEvent('tile-resize', { detail: { tileId: 't-1', cols: 3, rows: 2 }, bubbles: true, composed: true }));

  expect(edits.map((e) => e.edit)).toEqual([
    { type: 'reorder-section', dashboardId: 'd-grid', sectionId: 'own:a', index: 1 },
    { type: 'set-section-display', dashboardId: 'd-grid', sectionId: 'own:a', span: 2 },
    { type: 'set-section-display', dashboardId: 'd-grid', sectionId: 'own:a', span: 'full' },
    { type: 'set-section-display', dashboardId: 'd-grid', sectionId: 'own:a', frame: false },
    { type: 'set-section-display', dashboardId: 'd-grid', sectionId: 'own:a', heading: false },
    { type: 'set-tile', dashboardId: 'd-grid', tileId: 't-1', patch: { cols: 3, rows: 2 } },
  ]);
  await settle(el);
  expect(inside(el, 'p.unseen').textContent).toContain('3');
  expect(inside(el, 'p.unseen').textContent).toContain('2');

  // a height the tile asks for itself is announced but not stored as chosen
  grid.dispatchEvent(new CustomEvent('tile-resize', { detail: { tileId: 't-1', cols: 4, rows: 2, keepRows: true }, bubbles: true, composed: true }));
  expect(edits.at(-1)!.edit).toStrictEqual({ type: 'set-tile', dashboardId: 'd-grid', tileId: 't-1', patch: { cols: 4 } });
  await settle(el);
  expect(inside(el, 'p.unseen').textContent).toContain('4');
  expect(inside(el, 'p.unseen').textContent).toContain('2');
});

// ----- dashboard-screen: panel mode -----

test('panel mode mounts the single tile with panel=true, wide=true and exportparts, and never shows news-card', async () => {
  const fake = camper();
  const layout: DashboardLayout = {
    ...board(OVERVIEW_ID, [ownSection('own:panel:overview', [sensorTile('t-1', 'device-13')])]),
    arrangement: { kind: 'panel' },
  };
  const el = await mount<MhDashboard>('mh-dashboard', {
    ctx: fake.ctx,
    board: viewOf(layout, fake.snapshot),
    boardName: 'Overzicht',
    phase: 'ready',
    emptyReason: 'none',
    banner: 'none',
    density: 'comfortable',
    news: [{ ref: 'dev-new', kind: 'device', name: 'Nieuw', zone: null, suggest: 'other' }],
  });
  const app = inside(el, '.app');
  expect(app.classList.contains('panel')).toBe(true);
  expect(app.getAttribute('part')).toBe('page panel');
  expect(el.shadowRoot!.querySelector('mh-header')).not.toBeNull();
  expect(el.shadowRoot!.querySelector('mh-news-card')).toBeNull();

  const stage = inside(el, '.panel-stage');
  const tile = stage.firstElementChild as HTMLElement & { panel?: boolean; wide: boolean };
  expect(tile.dataset['tileId']).toBe('t-1');
  expect(tile.panel).toBe(true);
  expect(tile.wide).toBe(true);
  expect(tile.getAttribute('exportparts')).toContain('tile');
});

test('panel mode with hideHeader omits mh-header, keeps visually hidden h1 and shows alarm + more chips', async () => {
  const fake = camper();
  // activate 4 danger alarms so headerChips produces 3 alarm chips + 1 'more' chip
  const devices = { ...fake.snapshot.devices };
  for (let i = 1; i <= 4; i += 1) {
    devices[`smoke-${i}`] = device({
      id: `smoke-${i}`, name: `Rookmelder ${i}`, deviceClass: 'sensor',
      caps: [cap('alarm_smoke', { type: 'boolean', title: 'Rook', value: true })],
    });
  }
  const snapshot: HomeySnapshot = { ...fake.snapshot, devices };
  fake.store.load(snapshot);

  const layout: DashboardLayout = {
    ...board('d-panel', [ownSection('own:panel:d-panel', [sensorTile('t-1', 'device-13')])]),
    arrangement: { kind: 'panel', hideHeader: true },
  };
  const el = await mount<MhDashboard>('mh-dashboard', {
    ctx: fake.ctx, board: viewOf(layout, snapshot), boardName: 'Kiosk Paneel', phase: 'ready', emptyReason: 'none', banner: 'none', density: 'comfortable',
  });
  expect(el.shadowRoot!.querySelector('mh-header')).toBeNull();
  const h1 = inside(el, 'h1.unseen');
  expect(h1.textContent).toBe('Kiosk Paneel');
  const alarms = inside(el, '.panel-alarms');
  expect(alarms.getAttribute('role')).toBe('region');
  expect(alarms.getAttribute('aria-label')).toBe('Actieve alarmen');
  const chips = [...alarms.querySelectorAll('mh-chip')];
  expect(chips).toHaveLength(4);
  expect(chips[3]!.textContent).toContain('+1');
});

test('panel mode handles empty, missing and smart-hidden states, plus edit bar actions', async () => {
  const fake = camper();
  // empty panel
  const emptyLayout: DashboardLayout = { ...board('d-p', []), arrangement: { kind: 'panel' } };
  const el = await mount<MhDashboard>('mh-dashboard', {
    ctx: fake.ctx, board: viewOf(emptyLayout, fake.snapshot), phase: 'ready', emptyReason: 'none', banner: 'none', density: 'comfortable', editing: true,
  });
  expect(deepText(el)).toContain('Kies een tegel of widget');
  const picks = record(el, 'open-panel-pick');
  inside(el, '.panel-stage mh-button').click();
  expect(picks).toHaveLength(1);

  // missing panel tile
  const missingLayout: DashboardLayout = {
    ...board('d-p', [ownSection('own:panel:d-p', [sensorTile('t-gone', 'does-not-exist')])]),
    arrangement: { kind: 'panel' },
  };
  el.board = viewOf(missingLayout, fake.snapshot);
  await settle(el);
  expect(deepText(el)).toContain('Dit apparaat of deze widget bestaat niet meer');
  expect(deepText(el)).toContain('Vervangen');

  // filled panel in edit mode: settings, replace, clear
  const filledLayout: DashboardLayout = {
    ...board('d-p', [ownSection('own:panel:d-p', [sensorTile('t-1', 'device-13')])]),
    arrangement: { kind: 'panel' },
  };
  el.board = viewOf(filledLayout, fake.snapshot);
  await settle(el);
  const bar = inside(el, '.panel-bar');
  const buttons = [...bar.querySelectorAll('mh-button')];
  expect(buttons.map((b) => b.textContent!.trim())).toEqual(['Instellen', 'Vervangen', 'Leegmaken']);
  const openTiles = record<{ tileId: string }>(el, 'open-tile');
  const edits = record<{ edit: LayoutEdit }>(el, 'layout-edit');
  buttons[0]!.click();
  buttons[1]!.click();
  buttons[2]!.click();
  expect(openTiles).toEqual([{ tileId: 't-1' }]);
  expect(picks).toHaveLength(2);
  expect(edits.map((e) => e.edit)).toEqual([{ type: 'set-panel-tile', dashboardId: 'd-p', tile: null }]);

  // smart-hidden outside editing
  el.editing = false;
  el.ctx = {
    ...fake.ctx,
    smart: {
      tile: (id: string) => (id === 't-1' ? { hidden: true, elsewhere: false, level: null, levels: {} } : undefined),
      sectionHidden: () => false,
      sectionElsewhere: () => false,
      sectionOnly: () => null,
      refresh: () => {},
      pastLimits: () => [],
      subscribe: () => () => {},
      watch: () => {},
      dispose: () => {},
    },
  };
  await settle(el);
  expect(deepText(el)).toContain('Nu verborgen door een voorwaarde');
});

test('a tile that fills a panel and does not belong on this screen says so, and is there while arranging and in alarm', async () => {
  const fake = camper();
  const layout: DashboardLayout = { ...board('d-p', [ownSection('own:panel:d-p', [sensorTile('t-1', 'device-13')])]), arrangement: { kind: 'panel' } };
  const view = viewOf(layout, fake.snapshot);
  let screen: ScreenKind = 'laptop';
  const smart = createSmartClock({ store: fake.store, t: () => fake.ctx.t, screen: () => screen });
  const spec = view.panel!.tile!;
  const watch = (more: Partial<TileSpec>) => { smart.watch({ tiles: [{ spec: { ...spec, screens: ['phone'], ...more } as TileSpec, sectionId: 'own:panel:d-p' }], sections: [] }); };
  watch({});
  const el = await mount<MhDashboard>('mh-dashboard', { ctx: { ...fake.ctx, smart }, board: view, phase: 'ready', emptyReason: 'none', banner: 'none', density: 'comfortable' });
  const tile = () => el.shadowRoot!.querySelector('.panel-stage [data-tile-id]');
  const said = () => inside(el, '.panel-stage mh-empty-state');
  expect([tile(), said().getAttribute('heading'), said().textContent]).toEqual([null, 'Niet op dit apparaat', 'Hier is nu niets te zien.']);
  el.editing = true;
  await settle(el);
  expect(tile()).not.toBeNull();
  el.editing = false;
  screen = 'phone';
  smart.refresh();
  await settle(el);
  expect(tile()).not.toBeNull();
  // a limit that is an alarm is on every screen
  screen = 'laptop';
  watch({ limits: { measure_temperature: { alarm: { above: -100 } } } } as Partial<TileSpec>);
  await settle(el);
  expect(tile()).not.toBeNull();
  smart.dispose();
});

test('a tile that fills a panel is there again when its condition holds again, with what its device says by then', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  try {
    const house = [
      device({ id: 'air', name: 'Lucht', caps: [cap('measure_co2', { title: 'CO₂', units: 'ppm', value: 1200 })] }),
      device({ id: 'temp', name: 'Buiten', caps: [cap('measure_temperature', { title: 'Temperatuur', units: '°C', value: 20 })] }),
    ];
    const fake = fakeContext(house);
    const stored = sensorTile('t-1', 'temp');
    stored.show = [{ value: { deviceId: 'air', capabilityId: 'measure_co2' }, above: 1000 }];
    const view = viewOf({ ...board('d-p', [ownSection('own:panel:d-p', [stored])]), arrangement: { kind: 'panel' } }, snapshotOf(house));
    fake.smart.watch({ tiles: [{ spec: view.panel!.tile!, sectionId: 'own:panel:d-p' }], sections: [] });
    const el = await mount<MhDashboard>('mh-dashboard', { ctx: fake.ctx, board: view, phase: 'ready', emptyReason: 'none', banner: 'none', density: 'comfortable' });
    const tile = () => el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>('.panel-stage [data-tile-id]');
    const report = async (deviceId: string, capabilityId: string, value: number) => {
      fake.store.apply({ type: 'capability', deviceId, capabilityId, value, at: null });
      fake.flush();
      await vi.advanceTimersByTimeAsync(HOLD_MS);
      await settle(el);
      await tile()?.updateComplete;
    };
    const seen = () => { const there = tile(); return there && !there.hidden ? there.shadowRoot!.querySelector('.value')!.textContent!.replace(/\s+/g, ' ').trim() : null; };
    expect(seen()).toContain('20');
    for (const outside of [25, 31]) {
      await report('air', 'measure_co2', 900);
      expect([tile(), inside(el, '.panel-stage mh-empty-state').getAttribute('heading')]).toEqual([null, 'Nu verborgen door een voorwaarde']);
      await report('temp', 'measure_temperature', outside);
      await report('air', 'measure_co2', 1200);
      expect(seen()).toContain(String(outside));
    }
  } finally {
    vi.useRealTimers();
  }
});

// ----- layouts.ts: resetOverview & placeNew -----

test('resetOverview strips arrangement and placeNew refuses when overview is a panel', () => {
  const fake = camper();
  const stored: Record<string, HubLayout> = {
    hub1: {
      dashboards: [{
        id: OVERVIEW_ID, name: null, icon: null,
        arrangement: { kind: 'panel', hideHeader: true },
        sections: [ownSection('own:panel:overview', [tileLayout(sensorTile('t-1', 'device-13').spec)])],
      }],
      known: Object.keys(fake.snapshot.devices).filter((id) => id !== 'device-1'),
      names: {},
    },
  };
  const layouts = createLayouts({
    snapshot: () => fake.snapshot,
    locale: () => 'nl',
    appearance: () => ({ theme: createDefaultConfig().theme, sectionSeeds: {} }),
    setAppearance: () => {},
    stored: (id) => stored[id],
    store: (id, next) => { stored[id] = next; },
    startBoard: () => null,
    publish: () => {},
  });
  layouts.use('hub1');
  expect(layouts.state().news.length).toBeGreaterThan(0);

  // placeNew must refuse when overview is a panel
  const before = layouts.state().layout;
  layouts.placeNew('device-1', null);
  expect(layouts.state().layout).toBe(before);

  // resetOverview must strip arrangement and set sections to null
  layouts.resetOverview();
  const overview = layouts.state().layout.dashboards.find((d) => d.id === OVERVIEW_ID)!;
  expect(overview.sections).toBeNull();
  expect(overview.arrangement).toBeUndefined();
});

test('dashboard-screen tile menu emits cols:3, cols:4 and cols:auto patches', async () => {
  const fake = camper();
  const layout = board('d-1', [ownSection('own:a', [sensorTile('t-1', 'device-13'), flowTile('t-2', 'flow-1')])]);
  const el = await mount<MhDashboard>('mh-dashboard', {
    ctx: fake.ctx, board: viewOf(layout, fake.snapshot), phase: 'ready', emptyReason: 'none', banner: 'none', density: 'comfortable', editing: true,
  });
  const edits = record<{ edit: LayoutEdit }>(el, 'layout-edit');
  const openMenu = async (tileId: string) => {
    inside(el, '.cols').dispatchEvent(new CustomEvent('tile-menu', { detail: { tileId }, bubbles: true, composed: true }));
    await settle(el);
    return inside(el, 'mh-menu.tile-menu');
  };
  const m1 = await openMenu('t-1');
  m1.dispatchEvent(new CustomEvent('select', { detail: { group: 'size', id: 'cols:3' }, bubbles: true, composed: true }));
  const m2 = await openMenu('t-1');
  m2.dispatchEvent(new CustomEvent('select', { detail: { group: 'size', id: 'cols:4' }, bubbles: true, composed: true }));
  const m3 = await openMenu('t-2');
  m3.dispatchEvent(new CustomEvent('select', { detail: { group: 'size', id: 'cols:auto' }, bubbles: true, composed: true }));

  expect(edits.map((e) => e.edit)).toEqual([
    { type: 'set-tile', dashboardId: 'd-1', tileId: 't-1', patch: { cols: 3 } },
    { type: 'set-tile', dashboardId: 'd-1', tileId: 't-1', patch: { cols: 4 } },
    { type: 'set-tile', dashboardId: 'd-1', tileId: 't-2', patch: { cols: null } },
  ]);
});

test('the menu of a tile keeps to the sizes that the file of its own widget names; a file of version 1 names none', async () => {
  const read = (raw: Record<string, unknown>): WidgetFile => {
    const parsed = parseWidgetFile({ format: 'expressive-home-widget', name: 'Card', html: '', css: '', js: '', permissions: [], ...raw });
    if (!parsed.ok) throw new Error(parsed.reason);
    return parsed.widget;
  };
  const files = [read({ version: 2, id: 'new', sizes: { cols: [2, 3] } }), read({ version: 1, id: 'old', sizes: ['single'] })];
  const fake = camper();
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, own: () => files };
  const tile = (id: string, widget: string) => tileLayout({ kind: 'widget', id, size: 'wide', widget, settings: {} });
  const layout = board('d-1', [ownSection('own:a', [tile('t-new', 'own:new'), tile('t-old', 'own:old'), tile('t-gone', 'own:gone'), tile('t-clock', 'clock')])]);
  const el = await mount<MhDashboard>('mh-dashboard', {
    ctx: fake.ctx, board: viewOf(layout, fake.snapshot), phase: 'ready', emptyReason: 'none', banner: 'none', density: 'comfortable', editing: true,
  });
  const off = async (tileId: string): Promise<string[]> => {
    inside(el, '.cols').dispatchEvent(new CustomEvent('tile-menu', { detail: { tileId }, bubbles: true, composed: true }));
    await settle(el);
    const size = inside<MhMenu>(el, 'mh-menu.tile-menu').groups.find((group) => group.id === 'size');
    return size?.kind === 'items' ? size.items.filter((item) => item.disabled).map((item) => item.id) : ['no sizes'];
  };
  expect(await off('t-new')).toEqual(['single', 'cols:4']);
  expect([await off('t-old'), await off('t-gone'), await off('t-clock')]).toEqual([[], [], []]);
});

test('panel shows missing state when own widget or target board no longer exists', async () => {
  const fake = camper();
  const missingOwn: WidgetTileSpec = { kind: 'widget', id: 'w-own', size: 'wide', widget: 'own:deleted', settings: {} };
  const ownCtx = { ...fake.ctx, widgets: { boards: () => [], openBoard: () => {}, own: () => [] } };
  const ownBoard: BoardView = { id: 'p-own', left: [], right: [], arrangement: { kind: 'panel' }, panel: { hideHeader: false, sectionId: 's', tile: missingOwn, missing: false } };
  const el1 = await mount<MhDashboard>('mh-dashboard', { ctx: ownCtx, board: ownBoard, phase: 'ready', emptyReason: 'none', banner: 'none', density: 'comfortable' });
  expect(deepText(el1)).toContain('Dit apparaat of deze widget bestaat niet meer');

  document.body.replaceChildren();
  const missingLink: WidgetTileSpec = { kind: 'widget', id: 'w-link', size: 'wide', widget: 'board', settings: { board: 'gone-board' } };
  const linkCtx = { ...fake.ctx, widgets: { boards: () => [{ id: 'overview', name: 'Overzicht', icon: 'home' }], openBoard: () => {} } };
  const linkBoard: BoardView = { id: 'p-link', left: [], right: [], arrangement: { kind: 'panel' }, panel: { hideHeader: false, sectionId: 's', tile: missingLink, missing: false } };
  const el2 = await mount<MhDashboard>('mh-dashboard', { ctx: linkCtx, board: linkBoard, phase: 'ready', emptyReason: 'none', banner: 'none', density: 'comfortable' });
  expect(deepText(el2)).toContain('Dit apparaat of deze widget bestaat niet meer');
});

test('section activates data-tall live while a tile previews rows >= 2 during resize drag', async () => {
  const fake = camper();
  const el = await mount<MhSection>('mh-section', {
    section: makeSection({ tiles: [sensorTile('t-1', 'device-13').spec as TileSpec] }),
    ctx: fake.ctx,
    density: 'comfortable',
    editing: true,
    note: '',
  });
  expect(inside(el, '.tiles').hasAttribute('data-tall')).toBe(false);

  const tile = inside(el, 'mh-sensor-tile');
  const handle = tile.shadowRoot!.querySelector('[data-resize]')!;
  handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: 100, clientY: 100, bubbles: true, composed: true }));
  window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: 100, clientY: 222, bubbles: true, composed: true }));
  await settle(el);
  expect(tile.getAttribute('data-rows')).toBe('2');
  expect(inside(el, '.tiles').hasAttribute('data-tall')).toBe(true);

  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: 100, clientY: 222, bubbles: true, composed: true }));
  await settle(el);
  expect(inside(el, '.tiles').hasAttribute('data-tall')).toBe(false);
});

