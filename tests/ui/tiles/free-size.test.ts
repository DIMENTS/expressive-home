// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import type { FlowTileSpec, TileSpec, WidgetTileSpec } from '../../../src/dashboard/types';
import type { HistorySeries, HistorySource } from '../../../src/homey/client';
import type { ShownDensity } from '../../../src/theme/types';
import type { Slot } from '../../../src/ui/model/drop';
import { attachDrag, type DragHost, type DropResult } from '../../../src/ui/parts/drag';
import { createTile } from '../../../src/ui/tiles/registry';
import type { MhAppWidget } from '../../../src/ui/tiles/app-widget';
import type { MhFlowTile } from '../../../src/ui/tiles/flow-tile';
import type { MhOwnWidget } from '../../../src/ui/tiles/own-widget';
import type { TileElement, TileResizeDetail, TileResizeMeasureDetail } from '../../../src/ui/tiles/tile-base';
import type { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import { cap, device } from '../../helpers/build';
import { inside, record } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const lamp = device({
  id: 'l1', name: 'Woonkamer', deviceClass: 'light',
  caps: [cap('onoff', { type: 'boolean', setable: true, value: true }), cap('dim', { type: 'number', setable: true, value: 0.6, min: 0, max: 1 })],
});

const multiSensor = device({
  id: 'm1', name: 'Klimaat', deviceClass: 'sensor',
  caps: [
    cap('measure_temperature', { title: 'Temperatuur', units: '°C', value: 21 }),
    cap('measure_humidity', { title: 'Vochtigheid', units: '%', value: 50 }),
    cap('measure_co2', { title: 'CO2', units: 'ppm', value: 650 }),
  ],
});

const lampSpec = (extra: Partial<Extract<TileSpec, { kind: 'light' }>> = {}): TileSpec => ({
  kind: 'light', id: 'tile-1', deviceId: 'l1', size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim', ...extra,
});

const multiSpec = (extra: Partial<Extract<TileSpec, { kind: 'multi' }>> = {}): TileSpec => ({
  kind: 'multi', id: 'tile-m', deviceId: 'm1', size: 'wide', capabilityIds: ['measure_temperature', 'measure_humidity', 'measure_co2'], ...extra,
});

const flowSpec = (extra: Partial<FlowTileSpec> = {}): FlowTileSpec => ({
  kind: 'flow', id: 'flow-1', flowId: 'f1', flowKind: 'flow', size: 'single', ...extra,
});

const widgetSpec = (widget: string, extra: Partial<WidgetTileSpec> = {}): WidgetTileSpec => ({
  kind: 'widget', id: 'w-1', size: 'single', widget, settings: {}, ...extra,
});

async function mountTile(spec: TileSpec, opts: { density?: ShownDensity; editing?: boolean; sizing?: boolean; panel?: boolean; devices?: Parameters<typeof fakeContext>[0] } = {}) {
  const fake = fakeContext(opts.devices ?? [lamp, multiSensor]);
  const tile = createTile(spec, fake.ctx, opts.density ?? 'comfortable') as TileElement;
  tile.editing = opts.editing ?? false;
  tile.sizing = opts.sizing ?? false;
  tile.panel = opts.panel ?? false;
  document.body.append(tile);
  await tile.updateComplete;
  return { ...fake, tile };
}

function pointer(target: EventTarget, type: string, x: number, y: number, init: PointerEventInit = {}) {
  const event = new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: x, clientY: y, bubbles: true, composed: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

test('zero-pixel identity: data-cols and data-rows are absent when spec omits cols and rows', async () => {
  const { tile } = await mountTile(lampSpec());
  expect(tile.hasAttribute('data-cols')).toBe(false);
  expect(tile.hasAttribute('data-rows')).toBe(false);
  expect(tile.wide).toBe(true);
});

test('data-cols and data-rows reflect spec cols/rows and wide follows effectiveCols and panel', async () => {
  const { tile } = await mountTile(lampSpec({ size: 'wide', cols: 3, rows: 2 }));
  expect(tile.dataset['cols']).toBe('3');
  expect(tile.dataset['rows']).toBe('2');
  expect(tile.wide).toBe(true);

  const narrowPanel = await mountTile(lampSpec({ size: 'single' }), { panel: true });
  expect(narrowPanel.tile.wide).toBe(true);
  expect(narrowPanel.tile.hasAttribute('panel')).toBe(true);
});

test('resize handle is shown on comfortable editing tiles and tall compact tiles, but never on 1-row compact, phone, panel, sizing, or flow tiles', async () => {
  const comfy = await mountTile(lampSpec(), { density: 'comfortable', editing: true });
  expect(comfy.tile.shadowRoot!.querySelector('[data-resize]')).not.toBeNull();

  const compactOne = await mountTile(lampSpec(), { density: 'compact', editing: true });
  expect(compactOne.tile.shadowRoot!.querySelector('[data-resize]')).toBeNull();

  const compactTall = await mountTile(lampSpec({ rows: 2 }), { density: 'compact', editing: true });
  expect(compactTall.tile.shadowRoot!.querySelector('[data-resize]')).not.toBeNull();

  const phone = await mountTile(lampSpec({ rows: 2 }), { density: 'phone', editing: true });
  expect(phone.tile.shadowRoot!.querySelector('[data-resize]')).toBeNull();

  const sizing = await mountTile(lampSpec(), { density: 'comfortable', editing: true, sizing: true });
  expect(sizing.tile.shadowRoot!.querySelector('[data-resize]')).toBeNull();

  const panel = await mountTile(lampSpec(), { density: 'comfortable', editing: true, panel: true });
  expect(panel.tile.shadowRoot!.querySelector('[data-resize]')).toBeNull();

  const flow = await mountTile(flowSpec(), { density: 'comfortable', editing: true });
  expect(flow.tile.shadowRoot!.querySelector('[data-resize]')).toBeNull();
});

test('dragging the resize handle measures the section, shows live preview badge, emits tile-resize, and never opens tile-menu', async () => {
  const { tile } = await mountTile(lampSpec({ size: 'single' }), { density: 'comfortable', editing: true });
  const menus = record(tile, 'tile-menu');
  const resizes = record<TileResizeDetail>(tile, 'tile-resize');
  tile.addEventListener('tile-resize-measure', (event) => {
    (event as CustomEvent<TileResizeMeasureDetail>).detail.reply({ colWidth: 120, rowHeight: 112, gap: 10, maxCols: 4 });
  });

  const handle = inside(tile, '[data-resize]');
  pointer(handle, 'pointerdown', 100, 100);
  await tile.updateComplete;
  expect(inside(tile, '.resize-badge').textContent).toBe('1 × 1');

  pointer(window, 'pointermove', 360, 222);
  await tile.updateComplete;
  expect(tile.dataset['cols']).toBe('3');
  expect(tile.dataset['rows']).toBe('2');
  expect(inside(tile, '.resize-badge').textContent).toBe('3 × 2');

  pointer(window, 'pointerup', 360, 222);
  handle.click();
  await tile.updateComplete;
  expect(resizes).toEqual([{ tileId: 'tile-1', cols: 3, rows: 2 }]);
  expect(menus).toEqual([]);
  expect(tile.shadowRoot!.querySelector('.resize-badge')).toBeNull();
});

test('Escape and pointercancel revert resize preview without firing tile-resize', async () => {
  const { tile } = await mountTile(lampSpec({ size: 'single' }), { density: 'comfortable', editing: true });
  const resizes = record<TileResizeDetail>(tile, 'tile-resize');
  tile.addEventListener('tile-resize-measure', (event) => {
    (event as CustomEvent<TileResizeMeasureDetail>).detail.reply({ colWidth: 120, rowHeight: 112, gap: 10, maxCols: 4 });
  });

  const handle = inside(tile, '[data-resize]');
  pointer(handle, 'pointerdown', 100, 100);
  pointer(window, 'pointermove', 230, 222);
  await tile.updateComplete;
  expect(tile.dataset['cols']).toBe('2');
  expect(tile.dataset['rows']).toBe('2');

  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await tile.updateComplete;
  expect(tile.hasAttribute('data-cols')).toBe(false);
  expect(tile.hasAttribute('data-rows')).toBe(false);
  expect(resizes).toEqual([]);

  pointer(handle, 'pointerdown', 100, 100);
  pointer(window, 'pointermove', 230, 222);
  pointer(window, 'pointercancel', 230, 222);
  await tile.updateComplete;
  expect(tile.hasAttribute('data-cols')).toBe(false);
  expect(resizes).toEqual([]);
});

test('arrow keys on the resize handle adjust cols and rows and respect minCols for multi tiles', async () => {
  const { tile } = await mountTile(multiSpec(), { density: 'comfortable', editing: true });
  const resizes = record<TileResizeDetail>(tile, 'tile-resize');
  const handle = inside(tile, '[data-resize]');
  expect(handle.getAttribute('aria-label')).toContain('Klimaat');

  handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
  expect(resizes).toEqual([]);

  handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
  expect(resizes).toEqual([
    { tileId: 'tile-m', cols: 3, rows: 1 },
    { tileId: 'tile-m', cols: 2, rows: 2 },
  ]);
});

test('drag.ts ignores pointerdown on [data-resize] and supports section-flow drops in flowGrid', () => {
  const slot = (id: string, left: number, top: number, width: number, height: number): Slot => ({ id, left, top, width, height });
  document.body.innerHTML = `<div id="root">
    <div data-section-id="s1"><button data-grip id="grip-s1">g</button><div data-tile-id="t1"><button data-resize id="res-t1"></button></div></div>
    <div data-section-id="s2"><button data-grip id="grip-s2">g</button></div>
    <div data-section-id="s3"><button data-grip id="grip-s3">g</button></div>
  </div>`;
  const root = document.getElementById('root')!;
  const sections = [{ id: 's1', rect: slot('s1', 0, 0, 200, 200), tiles: [slot('t1', 10, 40, 100, 80)] }];
  const flowSections = [slot('s1', 0, 0, 200, 200), slot('s2', 210, 0, 200, 200), slot('s3', 420, 0, 200, 200)];
  const drops: DropResult[] = [];
  const copies: HTMLElement[] = [];
  const host: DragHost = {
    measure: () => ({ sections, columns: [], flowGrid: { rect: slot('grid', 0, 0, 620, 200), sections: [...flowSections] } }),
    preview: () => {},
    lift: () => { const el = document.createElement('div'); copies.push(el); return el; },
  };
  const detach = attachDrag(root, host, (result) => drops.push(result));

  // grabbing a resize handle never starts a tile drag
  pointer(document.getElementById('res-t1')!, 'pointerdown', 90, 110);
  pointer(window, 'pointermove', 250, 110);
  pointer(window, 'pointerup', 250, 110);
  expect(copies).toHaveLength(0);
  expect(drops).toEqual([]);

  // dragging a section in flowGrid emits section-flow
  pointer(document.getElementById('grip-s1')!, 'pointerdown', 20, 20);
  pointer(window, 'pointermove', 580, 100);
  pointer(window, 'pointerup', 580, 100);
  expect(drops).toEqual([{ kind: 'section-flow', sectionId: 's1', index: 2 }]);
  detach();
});

test('widget-tile unifies effectiveRows via data-rows for 2..3, inline grid-row for >3, and clears both in panel', async () => {
  const { tile } = await mountTile(widgetSpec('note', { rows: 2 }));
  expect(tile.dataset['rows']).toBe('2');
  expect(tile.style.getPropertyValue('grid-row')).toBe('');

  tile.style.setProperty('--tile-height', '112px');
  tile.style.setProperty('--tile-gap', '10px');
  const ask = async (px: number) => {
    tile.shadowRoot!.querySelector('.tile')!.dispatchEvent(new CustomEvent('widget-height', { detail: { px }, bubbles: true, composed: true }));
    await tile.updateComplete;
  };
  // autoRows = 1 cannot shrink below spec.rows = 2
  await ask(100);
  expect(tile.dataset['rows']).toBe('2');
  expect(tile.style.getPropertyValue('grid-row')).toBe('');
  // autoRows = 3 wins over spec.rows = 2 using data-rows
  await ask(300);
  expect(tile.dataset['rows']).toBe('3');
  expect(tile.style.getPropertyValue('grid-row')).toBe('');
  // autoRows = 4 uses inline grid-row and deletes data-rows
  await ask(440);
  expect(tile.hasAttribute('data-rows')).toBe(false);
  expect(tile.style.getPropertyValue('grid-row')).toBe('span 4');
  // panel mode removes both
  tile.panel = true;
  await tile.updateComplete;
  expect(tile.hasAttribute('data-rows')).toBe(false);
  expect(tile.style.getPropertyValue('grid-row')).toBe('');
});

test('a widget that asks for rows by itself, with no rows chosen, spans them as before free sizes: no data-rows and no fill, also when compact', async () => {
  // the weather with days asks for a second row by its settings
  const { tile: weather } = await mountTile(widgetSpec('weather', { size: 'wide', settings: { days: true } }));
  expect(weather.hasAttribute('data-rows')).toBe(false);
  expect(weather.style.getPropertyValue('grid-row')).toBe('span 2');

  // an own widget that measures two rows
  const fake = fakeContext([]);
  fake.ctx.widgets = {
    boards: () => [],
    openBoard: () => {},
    own: () => [{
      format: 'expressive-home-widget', version: 1, id: 'custom-1', name: { nl: 'Mijn widget' }, description: {},
      icon: null, widgetVersion: '1.0.0', sizes: ['single', 'wide'], html: '<p>Hi</p>', css: '', js: '', settings: [], texts: {},
    }],
  };
  for (const density of ['comfortable', 'compact'] as const) {
    const own = createTile(widgetSpec('own:custom-1'), fake.ctx, density) as MhWidgetTile;
    document.body.append(own);
    await own.updateComplete;
    own.style.setProperty('--tile-height', '112px');
    own.style.setProperty('--tile-gap', '10px');
    own.shadowRoot!.querySelector('.tile')!.dispatchEvent(new CustomEvent('widget-height', { detail: { px: 200 }, bubbles: true, composed: true }));
    await own.updateComplete;
    expect([density, own.hasAttribute('data-rows'), own.style.getPropertyValue('grid-row')]).toEqual([density, false, 'span 2']);
    expect((inside(own, 'mh-own-widget') as MhOwnWidget).fill).toBe(false);
  }
});

test('widening a widget that asks for a second row by itself keeps its height unchosen; changing the height chooses it', async () => {
  const { tile } = await mountTile(widgetSpec('weather', { size: 'wide', settings: { days: true } }), { editing: true });
  const resizes = record<TileResizeDetail>(tile, 'tile-resize');
  const handle = inside(tile, '[data-resize]');

  handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
  expect(resizes).toEqual([
    { tileId: 'w-1', cols: 3, rows: 2, keepRows: true },
    { tileId: 'w-1', cols: 2, rows: 3 },
  ]);
  expect(resizes[1]).not.toHaveProperty('keepRows');

  // a tile whose rows were chosen keeps choosing them
  const { tile: chosen } = await mountTile(widgetSpec('weather', { id: 'w-2', size: 'wide', rows: 2, settings: { days: true } }), { editing: true });
  const chosenResizes = record<TileResizeDetail>(chosen, 'tile-resize');
  inside(chosen, '[data-resize]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  expect(chosenResizes).toEqual([{ tileId: 'w-2', cols: 3, rows: 2 }]);
  expect(chosenResizes[0]).not.toHaveProperty('keepRows');
});

test('widget-tile on phone becomes wide when spec.rows >= 2', async () => {
  const { tile } = await mountTile(widgetSpec('note', { rows: 2 }), { density: 'phone' });
  expect(tile.wide).toBe(true);
});

test('own-widget and app-widget receive fill in panel and rows >= 2, and keep existing behavior otherwise', async () => {
  const fake = fakeContext([]);
  fake.ctx.widgets = {
    boards: () => [],
    openBoard: () => {},
    own: () => [{
      format: 'expressive-home-widget', version: 1, id: 'custom-1', name: { nl: 'Mijn widget' }, description: {},
      icon: null, widgetVersion: '1.0.0', sizes: ['single', 'wide'], html: '<p>Hi</p>', css: '', js: '', settings: [], texts: {},
    }],
  };

  const normalOwn = createTile(widgetSpec('own:custom-1'), fake.ctx, 'comfortable') as MhWidgetTile;
  document.body.append(normalOwn);
  await normalOwn.updateComplete;
  expect((inside(normalOwn, 'mh-own-widget') as MhOwnWidget).fill).toBe(false);
  expect(inside(normalOwn, 'mh-own-widget').hasAttribute('fill')).toBe(false);

  const tallOwn = createTile(widgetSpec('own:custom-1', { rows: 3 }), fake.ctx, 'comfortable') as MhWidgetTile;
  document.body.append(tallOwn);
  await tallOwn.updateComplete;
  expect((inside(tallOwn, 'mh-own-widget') as MhOwnWidget).fill).toBe(true);
  expect(inside(tallOwn, 'mh-own-widget').hasAttribute('fill')).toBe(true);

  const panelApp = createTile(widgetSpec('app:com.example/card'), fake.ctx, 'comfortable') as MhWidgetTile;
  panelApp.panel = true;
  document.body.append(panelApp);
  await panelApp.updateComplete;
  expect((inside(panelApp, 'mh-app-widget') as MhAppWidget).fill).toBe(true);
  expect(inside(panelApp, 'mh-app-widget').hasAttribute('fill')).toBe(true);
});

test('sensor-tile shows trend chart in compact density when rows >= 2', async () => {
  class InView {
    constructor(private readonly told: (entries: { isIntersecting: boolean }[]) => void) {}
    observe(): void { queueMicrotask(() => this.told([{ isIntersecting: true }])); }
    disconnect(): void {}
  }
  vi.stubGlobal('IntersectionObserver', InView);
  const sensor = device({ id: 'k', name: 'Klimaatsensor', deviceClass: 'sensor', caps: [cap('measure_temperature', { title: 'Temperatuur', units: '°C', decimals: 1, value: 20.5 })] });
  const source: HistorySource = { log: 'homey:device:k:measure_temperature', kind: 'device', type: 'number', deviceId: 'k', capabilityId: 'measure_temperature' };
  const now = Date.now();
  const series: HistorySeries = { start: now - 86_400_000, end: now, step: 300_000, updatesIn: null, points: [{ at: now - 7_200_000, value: 18 }, { at: now - 3_600_000, value: 22 }] };
  const fake = fakeContext([sensor]);
  const history = { sources: vi.fn(async () => [source]), series: vi.fn(async () => series), switches: vi.fn(async () => null) };
  fake.ctx.history = history;

  const tile = createTile({ kind: 'sensor', id: 's-1', deviceId: 'k', size: 'wide', rows: 2, capabilityId: 'measure_temperature', showCapabilityTitle: false, trend: true }, fake.ctx, 'compact') as TileElement;
  document.body.append(tile);
  await tile.updateComplete;
  await vi.waitFor(() => expect(history.series).toHaveBeenCalled());
  await vi.waitFor(() => expect(tile.shadowRoot!.querySelector('mh-chart')).not.toBeNull());
});

test('flow-tile reflects data-cols only when spec.cols is set, keeps wide false by default, and never renders a resize handle', async () => {
  const autoFlow = await mountTile(flowSpec(), { editing: true });
  expect((autoFlow.tile as MhFlowTile).hasAttribute('data-cols')).toBe(false);
  expect((autoFlow.tile as MhFlowTile).wide).toBe(false);
  expect((autoFlow.tile as MhFlowTile).hasAttribute('wide')).toBe(false);
  expect(autoFlow.tile.shadowRoot!.querySelector('[data-resize]')).toBeNull();

  const narrowFlow = await mountTile(flowSpec({ cols: 1 }), { editing: true });
  expect((narrowFlow.tile as MhFlowTile).dataset['cols']).toBe('1');
  expect((narrowFlow.tile as MhFlowTile).wide).toBe(false);

  const twoColFlow = await mountTile(flowSpec({ cols: 2 }), { editing: true });
  expect((twoColFlow.tile as MhFlowTile).dataset['cols']).toBe('2');
  expect((twoColFlow.tile as MhFlowTile).wide).toBe(true);

  const sizedFlow = await mountTile(flowSpec({ cols: 3 }), { editing: true });
  expect((sizedFlow.tile as MhFlowTile).dataset['cols']).toBe('3');
  expect((sizedFlow.tile as MhFlowTile).wide).toBe(true);
  expect(sizedFlow.tile.shadowRoot!.querySelector('[data-resize]')).toBeNull();
});

test('releasing a corner resize drag over the tile does not trigger tile-menu on the trailing click', async () => {
  const { tile } = await mountTile(lampSpec({ size: 'wide' }), { density: 'comfortable', editing: true });
  const menus = record(tile, 'tile-menu');
  tile.addEventListener('tile-resize-measure', (event) => {
    (event as CustomEvent<TileResizeMeasureDetail>).detail.reply({ colWidth: 120, rowHeight: 112, gap: 10, maxCols: 4 });
  });

  const handle = inside(tile, '[data-resize]');
  pointer(handle, 'pointerdown', 200, 100);
  pointer(window, 'pointermove', 70, 100);
  pointer(window, 'pointerup', 70, 100);

  inside(tile, '.tile').dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }));
  await tile.updateComplete;
  expect(menus).toEqual([]);

  await new Promise((r) => setTimeout(r, 0));
  inside(tile, '.tile').dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }));
  await tile.updateComplete;
  expect(menus).toHaveLength(1);
});

test('Escape during resize captures the key, suppresses trailing click after late pointerup, and allows a fresh drag right away', async () => {
  const { tile } = await mountTile(lampSpec({ size: 'single' }), { density: 'comfortable', editing: true });
  const menus = record(tile, 'tile-menu');
  const resizes = record<TileResizeDetail>(tile, 'tile-resize');
  tile.addEventListener('tile-resize-measure', (event) => {
    (event as CustomEvent<TileResizeMeasureDetail>).detail.reply({ colWidth: 120, rowHeight: 112, gap: 10, maxCols: 4 });
  });

  const bubbleEscapes: string[] = [];
  const onBubbleKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') bubbleEscapes.push(event.key); };
  window.addEventListener('keydown', onBubbleKey);
  try {
    const handle = inside(tile, '[data-resize]');
    pointer(handle, 'pointerdown', 100, 100);
    pointer(window, 'pointermove', 230, 222);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await tile.updateComplete;
    expect(bubbleEscapes).toEqual([]);
    expect(tile.shadowRoot!.querySelector('.resize-badge')).toBeNull();

    pointer(window, 'pointerup', 120, 110);
    inside(tile, '.tile').dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }));
    await tile.updateComplete;
    expect(menus).toEqual([]);
    expect(resizes).toEqual([]);

    pointer(handle, 'pointerdown', 100, 100);
    await tile.updateComplete;
    expect(inside(tile, '.resize-badge').textContent).toBe('1 × 1');
    pointer(window, 'pointermove', 360, 100);
    await tile.updateComplete;
    expect(tile.dataset['cols']).toBe('3');
    pointer(window, 'pointerup', 360, 100);
    expect(resizes).toEqual([{ tileId: 'tile-1', cols: 3, rows: 1 }]);
  } finally {
    window.removeEventListener('keydown', onBubbleKey);
  }
});

test('phone density ignores data-cols and keeps wide controlled solely by phoneWide', async () => {
  const lampPhone = await mountTile(lampSpec({ size: 'single', cols: 4 }), { density: 'phone' });
  expect(lampPhone.tile.hasAttribute('data-cols')).toBe(false);
  expect(lampPhone.tile.wide).toBe(false);

  const flowPhone = await mountTile(flowSpec({ cols: 3 }), { density: 'phone' });
  expect(flowPhone.tile.hasAttribute('data-cols')).toBe(false);
  expect(flowPhone.tile.wide).toBe(false);
});

test('compact 2-row tile keeps handle while dragging down to 1 row, restores focus on ArrowUp, and cleans up if editing ends mid-drag', async () => {
  const { tile } = await mountTile(lampSpec({ size: 'wide', rows: 2 }), { density: 'compact', editing: true });
  const resizes = record<TileResizeDetail>(tile, 'tile-resize');
  tile.addEventListener('tile-resize-measure', (event) => {
    (event as CustomEvent<TileResizeMeasureDetail>).detail.reply({ colWidth: 120, rowHeight: 56, gap: 10, maxCols: 4 });
  });

  // 1. Active drag shrinking rows 2 -> 1 keeps handle and preview badge until pointerup
  const handle = inside<HTMLButtonElement>(tile, '[data-resize]');
  pointer(handle, 'pointerdown', 100, 200);
  pointer(window, 'pointermove', 100, 100);
  await tile.updateComplete;
  expect(tile.hasAttribute('data-rows')).toBe(false);
  expect(tile.shadowRoot!.querySelector('[data-resize]')).not.toBeNull();
  expect(inside(tile, '.resize-badge').textContent).toBe('2 × 1');
  pointer(window, 'pointerup', 100, 100);
  await tile.updateComplete;
  expect(resizes).toEqual([{ tileId: 'tile-1', cols: 2, rows: 1 }]);

  // 2. ArrowUp from resize handle shrinking 2 -> 1 removes handle and restores focus to .face
  handle.focus();
  expect(tile.shadowRoot!.activeElement).toBe(handle);
  handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
  tile.spec = lampSpec({ size: 'wide' });
  await tile.updateComplete;
  await tile.updateComplete;
  expect(tile.shadowRoot!.querySelector('[data-resize]')).toBeNull();
  expect(tile.shadowRoot!.activeElement).toBe(inside(tile, '.face'));

  // 3. Leaving edit mode mid-drag disarms resize listeners so late pointerup emits nothing
  const { tile: aborted } = await mountTile(lampSpec({ size: 'wide', rows: 2 }), { density: 'compact', editing: true });
  const abortedResizes = record<TileResizeDetail>(aborted, 'tile-resize');
  aborted.addEventListener('tile-resize-measure', (event) => {
    (event as CustomEvent<TileResizeMeasureDetail>).detail.reply({ colWidth: 120, rowHeight: 56, gap: 10, maxCols: 4 });
  });
  pointer(inside(aborted, '[data-resize]'), 'pointerdown', 100, 200);
  pointer(window, 'pointermove', 230, 200);
  await aborted.updateComplete;
  aborted.editing = false;
  await aborted.updateComplete;
  pointer(window, 'pointerup', 230, 200);
  await aborted.updateComplete;
  expect(abortedResizes).toEqual([]);
});

test('vertical ArrowDown on a 4-column tile inside a 2-column section preserves cols: 4', async () => {
  const { tile } = await mountTile(lampSpec({ size: 'wide', cols: 4, rows: 1 }), { density: 'comfortable', editing: true });
  const resizes = record<TileResizeDetail>(tile, 'tile-resize');
  tile.addEventListener('tile-resize-measure', (event) => {
    (event as CustomEvent<TileResizeMeasureDetail>).detail.reply({ colWidth: 160, rowHeight: 112, gap: 10, maxCols: 2 });
  });
  inside(tile, '[data-resize]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
  expect(resizes).toEqual([{ tileId: 'tile-1', cols: 4, rows: 2 }]);
});


