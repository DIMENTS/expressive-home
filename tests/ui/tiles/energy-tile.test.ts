// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import type { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import type { Density } from '../../../src/theme/types';
import { readEnergyReport, type EnergyPeriod, type EnergyReport } from '../../../src/widgets/energy';
import type { ReadState } from '../../../src/widgets/live-reads';
import { inside, settle } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';
import { cap, device } from '../../helpers/build';

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 10, 25, 20, 8)); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const hourKey = (h: number) => new Date(2026, 10, 25, h).toISOString();
const sub = (consumed: number | null, generated: number | null) => ({ electricity: { consumedPeriod: consumed, generatedPeriod: generated } });
const day = {
  electricity: { consumedPeriod: 4.82, generatedPeriod: 6.2, batteryChargedPeriod: 2.5, batteryDischargedPeriod: 1.3, importedPeriod: null, exportedPeriod: null,
    devices: { consumed: { fridge: 1.1, boiler: 0.9, hob: 0.7, heater: 0.6, charger: 0.3 } } },
  subReports: Object.fromEntries(Array.from({ length: 24 }, (_, h) => [hourKey(h), sub(h === 18 ? 0.6 : 0.2, h === 13 ? 0.9 : h >= 8 && h <= 16 ? 0.5 : 0)])),
};

function fakeSources(state: ReadState<EnergyReport>) {
  const listening: Record<string, number> = {};
  const listeners = new Set<(s: ReadState<EnergyReport>) => void>();
  const make = (period: EnergyPeriod) => ({
    get: () => state, refresh: () => {},
    listen: (listener: (s: ReadState<EnergyReport>) => void) => {
      listening[period] = (listening[period] ?? 0) + 1;
      listeners.add(listener);
      listener(state);
      return () => { listening[period]! -= 1; listeners.delete(listener); };
    },
  });
  const sources = { day: make('day'), week: make('week'), month: make('month') };
  /** The hub has another report: every listener hears it. */
  const tell = (next: ReadState<EnergyReport>) => { state = next; for (const listener of listeners) listener(next); };
  return { energy: (period: EnergyPeriod) => sources[period], listening, tell };
}

const spec = (size: 'single' | 'wide', settings: WidgetTileSpec['settings'] = {}): WidgetTileSpec => ({ kind: 'widget', id: 'e-1', size, widget: 'energy', settings });

async function setup(s: WidgetTileSpec, state: ReadState<EnergyReport> = { value: readEnergyReport(day), at: Date.now(), error: null }, density: Density = 'comfortable') {
  const devices = [['fridge', 'Koelkast'], ['boiler', 'Boiler'], ['hob', 'Inductie'], ['heater', 'Verwarming'], ['charger', 'Lader']]
    .map(([id, name]) => device({ id: id!, name: name!, deviceClass: 'socket', caps: [cap('measure_power', { value: 10 })] }));
  const fake = fakeContext(devices);
  const sources = fakeSources(state);
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, energy: sources.energy as never };
  const tile = createTile(s, fake.ctx, density) as MhWidgetTile;
  document.body.append(tile);
  await tile.updateComplete;
  return { tile, sources };
}

const texts = (tile: HTMLElement, selector: string) => [...tile.shadowRoot!.querySelectorAll(selector)].map((node) => node.textContent?.trim().replace(/\s+/g, ' '));

test('narrow: what was used today, and what else the hub knows: sun and battery, no grid where it has none', async () => {
  const { tile } = await setup(spec('single'));
  expect(inside(tile, '.energy .kwh').textContent).toBe('4,8');
  // narrow: only the period under the number, so it fits; the line with the rest has a name of its own
  expect(inside(tile, '.energy .used').textContent).toBe('vandaag');
  expect(inside(tile, '.energy .extra').textContent?.replace(/\s+/g, ' ').trim()).toBe('zon 6,2 · accu +1,2');
  expect(tile.shadowRoot!.querySelector('.energy .more')).toBeNull();
  expect(inside(tile, '.energy').getAttribute('aria-label')).toBe('Energie vandaag: 4,8 kilowattuur verbruikt, 6,2 van de zon, accu +1,2');
  expect(tile.shadowRoot!.querySelector('svg')).toBeNull();
});

test('wide: the bars per hour, sun above and use below, said in words', async () => {
  const { tile } = await setup(spec('wide'));
  const svg = inside(tile, '.energy svg');
  expect(svg.querySelectorAll('rect.sun').length).toBe(9);
  expect(svg.querySelectorAll('rect.use').length).toBe(24);
  expect(svg.getAttribute('aria-hidden')).toBe('true');
  expect(inside(tile, '.energy .chart-say').textContent).toBe('Meeste verbruik om 18:00, meeste zon om 13:00');
  expect(tile.hasAttribute('data-rows')).toBe(false);
  expect(tile.style.getPropertyValue('grid-row')).toBe('');
});

test('another period: the week, per day', async () => {
  const week = { electricity: { consumedPeriod: 28 }, subReports: Object.fromEntries(['2026-11-23', '2026-11-24', '2026-11-25'].map((d, i) => [d, sub(4 + i, null)])) };
  const { tile, sources } = await setup(spec('wide', { period: 'week' }), { value: readEnergyReport(week), at: Date.now(), error: null });
  expect(sources.listening).toEqual({ week: 1 });
  // wide: room for the whole word
  expect(inside(tile, '.energy .used').textContent).toBe('verbruikt deze week');
  expect(inside(tile, '.energy svg').querySelectorAll('rect.use').length).toBe(3);
  expect(inside(tile, '.energy .chart-say').textContent).toBe('Meeste verbruik op woensdag');
});

/** A day of a house with a smart meter: the hub also knows the grid in and out. */
const meter = (sun: boolean) => ({ ...day, electricity: { ...day.electricity, importedPeriod: 890.2, exportedPeriod: 456.7,
  ...(sun ? {} : { generatedPeriod: null, batteryChargedPeriod: null, batteryDischargedPeriod: null }) } });
const known = (raw: unknown): ReadState<EnergyReport> => ({ value: readEnergyReport(raw), at: Date.now(), error: null });

test('wide with a smart meter: sun and battery on one line, the grid on a line of its own, so the bars keep their room', async () => {
  const camper = await setup(spec('wide'));
  expect(texts(camper.tile, '.energy .main .extra')).toEqual(['zon 6,2 · accu +1,2']);
  document.body.replaceChildren();
  const house = await setup(spec('wide', { devices: true }), known(meter(true)));
  expect(texts(house.tile, '.energy .main .extra')).toEqual(['zon 6,2 · accu +1,2', 'net 890 · terug 457']);
  // what is shown is also said
  expect(inside(house.tile, '.energy').getAttribute('aria-label')).toBe('Energie vandaag: 4,8 kilowattuur verbruikt, 6,2 van de zon, accu +1,2, 890 van het net, 457 terug aan het net');
  document.body.replaceChildren();
  const gridOnly = await setup(spec('wide'), known(meter(false)));
  expect(texts(gridOnly.tile, '.energy .main .extra')).toEqual(['net 890 · terug 457']);
});

test('the lines under the number are held to their share only with a line for the grid and bars beside them', async () => {
  const held = (tile: HTMLElement) => tile.shadowRoot!.querySelector('.energy .top')?.classList.contains('with-grid') ?? null;
  const camper = await setup(spec('wide'));
  expect(held(camper.tile)).toBe(false);
  document.body.replaceChildren();
  const house = await setup(spec('wide'), known(meter(true)));
  expect(held(house.tile)).toBe(true);
  document.body.replaceChildren();
  const noBars = await setup(spec('wide'), known({ electricity: { consumedPeriod: 4.82, importedPeriod: 890.2, exportedPeriod: 456.7 } }));
  expect([held(noBars.tile), noBars.tile.shadowRoot!.querySelector('.energy svg')]).toEqual([false, null]);
});

test('narrow and compact with a smart meter: still everything on one line', async () => {
  const narrow = await setup(spec('single'), known(meter(true)));
  expect(texts(narrow.tile, '.energy .extra')).toEqual(['zon 6,2 · accu +1,2 · net 890 · terug 457']);
  document.body.replaceChildren();
  const compact = await setup(spec('wide'), known(meter(true)), 'compact');
  expect(texts(compact.tile, '.energy.line .used')).toEqual(['kWh verbruikt vandaag · zon 6,2 · accu +1,2 · net 890 · terug 457']);
});

test('wide with per device: a second row with the four largest and the rest', async () => {
  const { tile } = await setup(spec('wide', { devices: true }));
  expect(texts(tile, '.devices .name')).toEqual(['Koelkast', 'Boiler', 'Inductie', 'Verwarming', 'Overig']);
  expect(texts(tile, '.devices .num')).toEqual(['1,1 kWh', '0,9 kWh', '0,7 kWh', '0,6 kWh', '1,5 kWh']);
  expect(tile.hasAttribute('data-rows')).toBe(false);
  expect(tile.style.getPropertyValue('grid-row')).toBe('span 2');
});

test('compact is one line; nothing yet, not allowed and empty are said', async () => {
  const compact = await setup(spec('wide', { devices: true }), undefined, 'compact');
  expect(compact.tile.shadowRoot!.querySelector('.energy.line')).not.toBeNull();
  expect([compact.tile.shadowRoot!.querySelector('svg'), compact.tile.hasAttribute('data-rows'), compact.tile.style.getPropertyValue('grid-row')]).toEqual([null, false, '']);
  document.body.replaceChildren();
  const empty = await setup(spec('single'), { value: readEnergyReport({ electricity: {} }), at: Date.now(), error: null });
  const said = (tile: HTMLElement) => [inside(tile, '.energy .none').textContent, inside(tile, '.energy').getAttribute('aria-label')];
  expect(said(empty.tile)).toEqual(['Nog niets', 'Nog geen energie van de Homey voor deze periode']);
  document.body.replaceChildren();
  const refused = await setup(spec('single'), { value: null, at: null, error: 'no-right' });
  expect(said(refused.tile)).toEqual(['Geen recht op Energy', 'Geen energie: deze sleutel mag Homey Energy niet lezen']);
  document.body.replaceChildren();
  const none = await setup(spec('single'), { value: null, at: null, error: 'none' });
  expect(said(none.tile)).toEqual(['Geen Homey Energy', 'Geen energie: deze Homey heeft geen Homey Energy']);
  document.body.replaceChildren();
  const away = await setup(spec('single'), { value: null, at: null, error: 'failed' }, 'compact');
  expect(away.tile.shadowRoot!.querySelector('.energy.line .none')?.textContent).toBe('Geen antwoord');
  document.body.replaceChildren();
  const loading = await setup(spec('single'), { value: null, at: null, error: null });
  expect(inside(loading.tile, '.energy').getAttribute('aria-label')).toBe('Energie wordt opgehaald');
});

test('a period chosen anew listens to that period instead', async () => {
  const { tile, sources } = await setup(spec('single'));
  tile.spec = spec('single', { period: 'month' });
  await settle(tile);
  expect(sources.listening).toEqual({ day: 0, month: 1 });
});

test('compact and narrow: only the number of kWh', async () => {
  const { tile } = await setup(spec('single'), undefined, 'compact');
  expect(tile.shadowRoot!.querySelector('.energy.line .used')).toBeNull();
  expect(inside(tile, '.energy.line .kwh').textContent).toBe('4,8');
});

/**
 * Lays out an energy face by a rule instead of a browser: the bolt takes 3, a character of a large number 2 and of a
 * small one 1 (on one line the number is small), kWh 3. A face with less room sticks out sideways; on one line its kWh
 * is cut short instead. The tile's width and the letters of the page change as a test says.
 */
function fakeLayout() {
  const observers: { callback: ResizeObserverCallback; targets: Set<Element> }[] = [];
  vi.stubGlobal('ResizeObserver', class {
    private entry: { callback: ResizeObserverCallback; targets: Set<Element> };
    constructor(callback: ResizeObserverCallback) { this.entry = { callback, targets: new Set() }; observers.push(this.entry); }
    observe(target: Element) { this.entry.targets.add(target); }
    unobserve(target: Element) { this.entry.targets.delete(target); }
    disconnect() { this.entry.targets.clear(); }
  });
  const fonts = new EventTarget();
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
  const layout = { room: 12 };
  const need = (face: Element, kwh: Element) => (face.querySelector('mh-icon') ? 3 : 0) + kwh.textContent!.length * (kwh.closest('.small, .line') ? 1 : 2) + 3;
  const said = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollWidth');
  Object.defineProperty(Element.prototype, 'scrollWidth', { configurable: true, get(this: Element) {
    const face = this.closest('.face.energy');
    const kwh = face?.querySelector('.kwh');
    if (!face || !kwh || need(face, kwh) <= layout.room) return 0;
    return (face.classList.contains('line') ? this.matches('.unit') : this === face) ? 2 : 0;
  } });
  const settleAll = async (tile: MhWidgetTile) => { for (let i = 0; i < 4; i += 1) await tile.updateComplete; };
  return {
    layout, settleAll,
    /** The tile has another width: the observers that watch it hear so, and it tries anew in the next frame. */
    resize: async (tile: MhWidgetTile, width: number) => {
      layout.room = width;
      for (const o of observers) if (o.targets.has(tile)) o.callback([{ target: tile, contentRect: { width } } as unknown as ResizeObserverEntry], {} as ResizeObserver);
      vi.advanceTimersToNextFrame();
      await settleAll(tile);
    },
    /** Other letters are in: the page hears so, and the tile tries anew in the next frame. */
    lettersIn: async (tile: MhWidgetTile) => {
      fonts.dispatchEvent(new Event('loadingdone'));
      vi.advanceTimersToNextFrame();
      await settleAll(tile);
    },
    restore: () => {
      if (said) Object.defineProperty(Element.prototype, 'scrollWidth', said);
      delete (document as { fonts?: unknown }).fonts;
      vi.unstubAllGlobals();
    },
  };
}

/** What the number of a face looks like: its text, with or without the bolt, and large or small. */
const shown = (tile: MhWidgetTile) => {
  const face = inside(tile, '.face.energy');
  return { kwh: face.querySelector('.kwh')!.textContent, bolt: face.querySelector('mh-icon') !== null, small: face.querySelector('.now.small') !== null };
};
const used = (consumed: number): ReadState<EnergyReport> => ({ value: readEnergyReport({ ...day, electricity: { ...day.electricity, consumedPeriod: consumed } }), at: Date.now(), error: null });

test('narrow: a number too long beside the bolt lets the bolt go, then gets smaller; another width or number tries the whole again', async () => {
  const { layout, settleAll, resize, restore } = fakeLayout();
  try {
    const { tile, sources } = await setup(spec('single'));
    await settleAll(tile);
    expect(shown(tile)).toEqual({ kwh: '4,8', bolt: true, small: false });
    await resize(tile, 10);
    expect(shown(tile)).toEqual({ kwh: '4,8', bolt: false, small: false });
    await resize(tile, 8);
    expect(shown(tile)).toEqual({ kwh: '4,8', bolt: false, small: true });
    // the whole is still there for a screen reader
    expect(inside(tile, '.energy').getAttribute('aria-label')).toBe('Energie vandaag: 4,8 kilowattuur verbruikt, 6,2 van de zon, accu +1,2');
    await resize(tile, 12);
    expect(shown(tile)).toEqual({ kwh: '4,8', bolt: true, small: false });
    // a month of a house with a heat pump: thousands
    sources.tell(used(1234));
    await settleAll(tile);
    expect(shown(tile)).toEqual({ kwh: '1.234', bolt: false, small: true });
    sources.tell(used(4.82));
    await settleAll(tile);
    expect(shown(tile)).toEqual({ kwh: '4,8', bolt: true, small: false });
    // compact for a while at a width without room; back at a width with room, it is tried whole again
    await resize(tile, 8);
    tile.density = 'compact';
    await settleAll(tile);
    layout.room = 12;
    tile.density = 'comfortable';
    await settleAll(tile);
    expect(shown(tile)).toEqual({ kwh: '4,8', bolt: true, small: false });
    // drawn once more while it was away, it still follows its width when it is back
    tile.remove();
    tile.requestUpdate();
    await settleAll(tile);
    document.body.append(tile);
    await settleAll(tile);
    await resize(tile, 8);
    expect(shown(tile)).toEqual({ kwh: '4,8', bolt: false, small: true });
  } finally {
    restore();
  }
});

test('compact and narrow: a kWh cut short lets the bolt go', async () => {
  const { layout, settleAll, restore } = fakeLayout();
  layout.room = 10;
  try {
    const { tile, sources } = await setup(spec('single'), used(4.82), 'compact');
    await settleAll(tile);
    expect(shown(tile)).toEqual({ kwh: '4,8', bolt: true, small: false });
    sources.tell(used(1234));
    await settleAll(tile);
    expect(shown(tile)).toEqual({ kwh: '1.234', bolt: false, small: false });
  } finally {
    restore();
  }
});

test('wide keeps its bolt and its large number: there its chart and its line give way', async () => {
  const { layout, settleAll, restore } = fakeLayout();
  layout.room = 4;
  try {
    const { tile } = await setup(spec('wide'), used(1234));
    await settleAll(tile);
    expect(shown(tile)).toEqual({ kwh: '1.234', bolt: true, small: false });
  } finally {
    restore();
  }
});

test('other letters that come in are tried whole again, at the same width', async () => {
  const { layout, settleAll, resize, lettersIn, restore } = fakeLayout();
  try {
    const { tile } = await setup(spec('single'));
    await resize(tile, 10);
    expect(shown(tile)).toEqual({ kwh: '4,8', bolt: false, small: false });
    // narrower letters: the bolt fits again
    layout.room = 12;
    await lettersIn(tile);
    expect(shown(tile)).toEqual({ kwh: '4,8', bolt: true, small: false });
    // wider letters: it gives way again
    await settleAll(tile);
    layout.room = 9;
    await lettersIn(tile);
    expect(shown(tile)).toEqual({ kwh: '4,8', bolt: false, small: false });
  } finally {
    restore();
  }
});
