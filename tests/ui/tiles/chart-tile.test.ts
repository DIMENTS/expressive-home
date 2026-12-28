// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import type { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import type { MhChartFace } from '../../../src/ui/tiles/chart-face';
import { UpdateNeededError, type HistoryPeriod, type HistorySeries, type HistorySource } from '../../../src/homey/client';
import type { Density } from '../../../src/theme/types';
import { HISTORY_FRESH_MS } from '../../../src/ui/app/history';
import { inside } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';
import { cap, device } from '../../helpers/build';

afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.useRealTimers(); });

/** A tile in view at once, as on a dashboard that is looked at. */
class InView {
  constructor(private readonly told: (entries: { isIntersecting: boolean }[]) => void) {}
  observe(): void { queueMicrotask(() => this.told([{ isIntersecting: true }])); }
  disconnect(): void {}
}

const room = (id: string, name: string, value: number) => device({ id, name, deviceClass: 'sensor', caps: [cap('measure_temperature', { title: 'Temperatuur', units: '°C', decimals: 1, value })] });
const house = () => [
  room('woon', 'Woonkamer', 21.2), room('slaap', 'Slaapkamer', 17.6), room('werk', 'Werkkamer', 23.8), room('buiten', 'Buiten', 11.4),
  device({ id: 'bad', name: 'Badkamer', deviceClass: 'sensor', caps: [cap('measure_humidity', { title: 'Luchtvochtigheid', units: '%', value: 60 })] }),
];
const log = (deviceId: string, capabilityId = 'measure_temperature'): HistorySource => ({ log: `homey:device:${deviceId}:${capabilityId}`, kind: 'device', type: 'number', deviceId, capabilityId });
const sources = [log('woon'), log('slaap'), log('werk'), log('buiten'), log('bad', 'measure_humidity')];
const now = Date.now();
const DAY = 86_400_000;
/** Low and high of each value over the period. */
const lows: Record<string, [number, number]> = { woon: [19.4, 21.6], slaap: [16.8, 18.4], werk: [19, 24.1], buiten: [6.2, 12], bad: [55, 71] };
const seriesOf = (source: HistorySource): HistorySeries => {
  const [low, high] = lows[source.deviceId]!;
  return { start: now - DAY, end: now, step: 300_000, updatesIn: null, points: [{ at: now - 20 * 3_600_000, value: low }, { at: now - 8 * 3_600_000, value: high }] };
};
const spec = (size: 'single' | 'wide', settings: WidgetTileSpec['settings'] = {}, label?: string): WidgetTileSpec =>
  ({ kind: 'widget', id: 'g-1', size, widget: 'chart', settings, ...(label ? { label } : {}) });
const four = 'woon/measure_temperature,slaap/measure_temperature,werk/measure_temperature,buiten/measure_temperature';

async function setup(s: WidgetTileSpec, density: Density = 'comfortable', read: (source: HistorySource, period: HistoryPeriod) => Promise<HistorySeries | null> = async (source) => seriesOf(source)) {
  vi.stubGlobal('IntersectionObserver', InView);
  const fake = fakeContext(house());
  let back: (() => void) | null = null;
  let online = true;
  const history = {
    sources: vi.fn(async () => (online ? sources : [])), listed: vi.fn(async () => (online ? sources : null)),
    series: vi.fn(read), switches: vi.fn(async () => null), onBack: (fn: () => void) => { back = fn; return () => { back = null; }; },
  };
  fake.ctx.history = history;
  const openChart = vi.fn();
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, openChart };
  const tile = createTile(s, fake.ctx, density) as MhWidgetTile;
  document.body.append(tile);
  await tile.updateComplete;
  const face = inside(tile, 'mh-chart-face') as MhChartFace;
  /** Waits until everything asked has come and is drawn. */
  const settled = async () => {
    for (let i = 0; i < 5; i += 1) { await new Promise((done) => { setTimeout(done, 0); }); await face.updateComplete; }
  };
  await settled();
  return { tile, face, history, openChart, settled, offline: (off: boolean) => { online = !off; }, back: () => back?.(), ...fake };
}

const texts = (face: HTMLElement, selector: string) => [...face.shadowRoot!.querySelectorAll(selector)].map((node) => node.textContent?.trim().replace(/\s+/g, ' '));
const label = (face: HTMLElement) => inside(face, 'button.open').getAttribute('aria-label');

test('narrow: one value, named in the head with the period in short; its value now, from low to high, a strip and three times', async () => {
  const { face, history } = await setup(spec('single', { values: four }));
  expect(history.series).toHaveBeenCalledTimes(1);
  expect(history.series).toHaveBeenCalledWith(sources[0], 'last24Hours');
  expect(texts(face, '.head .name')).toEqual(['Woonkamer']);
  expect(texts(face, '.head .period')).toEqual(['Dag']);
  expect(texts(face, '.value .now')).toEqual(['21,2 °C']);
  expect(texts(face, '.value .what')).toEqual([]);
  // the unit once, at the value of now: the room is small
  expect(texts(face, '.value .range')).toEqual(['19,4 – 21,6']);
  const strips = face.shadowRoot!.querySelectorAll<HTMLElement & { variant: string; steady: boolean; nowValue: number | null }>('.strip mh-chart');
  expect(strips.length).toBe(1);
  // the chart is loaded once one is shown
  await vi.waitFor(() => expect(strips[0]!.variant).toBe('tile'));
  expect(strips[0]!.nowValue).toBe(21.2);
  expect(strips[0]!.steady).toBe(true);
  expect(inside(face, '.strip').getAttribute('part')).toBe('chart-strip');
  // at most three times, never running into each other, whatever the hour: a third apart, only those at an edge held to it
  const times = [...face.shadowRoot!.querySelectorAll<HTMLElement>('.times span')].map((span) => [Number(span.dataset['x']), span.dataset['edge'] ?? 'middle'] as const);
  expect(times.length).toBeGreaterThanOrEqual(2);
  expect(times.length).toBeLessThanOrEqual(3);
  expect(times.at(-1)).toEqual([100, 'end']);
  for (let i = 1; i < times.length; i += 1) expect(times[i]![0] - times[i - 1]![0]).toBeGreaterThanOrEqual(100 / 3);
  for (const [x, edge] of times.slice(0, -1)) expect([x, edge]).toEqual([x, x < 10 ? 'start' : 'middle']);
  expect(label(face)).toBe('Woonkamer, laatste 24 uur: Woonkamer 21,2 °C, tussen 19,4 °C en 21,6 °C');
});

test('wide: two values under each other, each with its name; the name of the widget and the period in full', async () => {
  const { face, history } = await setup(spec('wide', { values: four }));
  expect(history.series).toHaveBeenCalledTimes(2);
  expect(texts(face, '.head .name')).toEqual(['Grafiek']);
  expect(texts(face, '.head .period')).toEqual(['Afgelopen dag']);
  expect(texts(face, '.value .what')).toEqual(['Woonkamer', 'Slaapkamer']);
  expect(texts(face, '.value .range')).toEqual(['19,4 – 21,6 °C', '16,8 – 18,4 °C']);
  expect(face.shadowRoot!.querySelectorAll('.strip mh-chart').length).toBe(2);
  // one time axis for all, with more times where there is room
  expect(face.shadowRoot!.querySelectorAll('.times').length).toBe(1);
  expect(texts(face, '.times span').length).toBeGreaterThan(3);
});

test('taller shows four; compact at most two; an own name is the name in the head', async () => {
  const taller = await setup(spec('wide', { values: four, taller: true }, 'Temperaturen'));
  expect(texts(taller.face, '.value .what')).toEqual(['Woonkamer', 'Slaapkamer', 'Werkkamer', 'Buiten']);
  expect(texts(taller.face, '.head .name')).toEqual(['Temperaturen']);
  taller.tile.remove();
  const compact = await setup(spec('wide', { values: four, taller: true }), 'compact');
  expect(texts(compact.face, '.value .what')).toEqual(['Woonkamer', 'Slaapkamer']);
});

test('another period is read and named so', async () => {
  const week = async (source: HistorySource): Promise<HistorySeries> => ({ ...seriesOf(source), start: now - 7 * DAY, step: 3_600_000 });
  const { face, history } = await setup(spec('wide', { values: 'buiten/measure_temperature', period: 'last7Days' }), 'comfortable', week);
  expect(history.series).toHaveBeenCalledWith(sources[3], 'last7Days');
  expect(texts(face, '.head .period')).toEqual(['Afgelopen week']);
  // a wide chart has room for every day
  expect(texts(face, '.times span').length).toBeGreaterThan(5);
  expect(label(face)).toBe('Grafiek, laatste 7 dagen: Buiten 11,4 °C, tussen 6,2 °C en 12 °C');
});

test('together: one chart with a line each, the numbers at the guides and a legend with the value of now', async () => {
  const { face } = await setup(spec('wide', { values: four, taller: true, form: 'together' }));
  expect(face.shadowRoot!.querySelectorAll('.strip mh-chart').length).toBe(0);
  const chart = inside(face, 'mh-chart.together') as HTMLElement & { lines: { name: string; value?: string; nowValue: number | null }[]; guides: boolean; readable: boolean };
  expect(chart.lines.map((line) => [line.name, line.value, line.nowValue])).toEqual([
    ['Woonkamer', '21,2 °C', 21.2], ['Slaapkamer', '17,6 °C', 17.6], ['Werkkamer', '23,8 °C', 23.8], ['Buiten', '11,4 °C', 11.4],
  ]);
  expect(chart.guides).toBe(true);
  // the tile is one button; the chart is not read on its own
  expect(chart.readable).toBe(false);
});

test('together needs one unit: with another unit among them, they stand under each other', async () => {
  const { face } = await setup(spec('wide', { values: 'woon/measure_temperature,bad/measure_humidity', form: 'together' }));
  expect(face.shadowRoot!.querySelector('mh-chart.together')).toBeNull();
  expect(texts(face, '.value .what')).toEqual(['Woonkamer', 'Badkamer']);
  expect(texts(face, '.value .range')).toEqual(['19,4 – 21,6 °C', '55 – 71%']);
});

test('the value of now is live, and counts for low and high', async () => {
  const { face, store, flush } = await setup(spec('single', { values: 'woon/measure_temperature' }));
  store.apply({ type: 'capability', deviceId: 'woon', capabilityId: 'measure_temperature', value: 22.4, at: null });
  flush();
  await face.updateComplete;
  expect(texts(face, '.value .now')).toEqual(['22,4 °C']);
  expect(texts(face, '.value .range')).toEqual(['19,4 – 22,4']);
  expect((inside(face, '.strip mh-chart') as HTMLElement & { nowValue: number }).nowValue).toBe(22.4);
});

test('nothing chosen: "Kies waarden"; and nothing is read', async () => {
  const { face, history } = await setup(spec('wide'));
  expect(texts(face, '.say')).toEqual(['Kies waarden']);
  expect(history.series).not.toHaveBeenCalled();
  expect(label(face)).toBe('Grafiek, Kies waarden');
});

test('a value that is gone or has no history is left out; with none left: "Geen geschiedenis te zien"', async () => {
  const left = await setup(spec('wide', { values: 'weg/measure_temperature,woon/measure_temperature,woon/onbekend' }));
  expect(texts(left.face, '.value .what')).toEqual(['Woonkamer']);
  left.tile.remove();
  const none = await setup(spec('wide', { values: 'weg/measure_temperature' }));
  expect(texts(none.face, '.say')).toEqual(['Geen geschiedenis te zien']);
});

test('nothing measured in the period says so', async () => {
  const empty = async (source: HistorySource): Promise<HistorySeries> => ({ ...seriesOf(source), points: [{ at: now - 3_600_000, value: null }] });
  const fake = await setup(spec('single', { values: 'buiten/measure_temperature' }), 'comfortable', empty);
  fake.store.apply({ type: 'capability', deviceId: 'buiten', capabilityId: 'measure_temperature', value: null, at: null });
  fake.flush();
  await fake.face.updateComplete;
  expect(texts(fake.face, '.say')).toEqual(['Geen metingen in deze periode.']);
});

test('an app on the hub too old for the last hour says to update it', async () => {
  const old = async (): Promise<HistorySeries> => { throw new UpdateNeededError(); };
  const { face } = await setup(spec('single', { values: 'woon/measure_temperature', period: 'lastHour' }), 'comfortable', old);
  expect(texts(face, '.say')).toEqual(['Werk het appje op je Homey bij']);
});

test('a tap opens the window of the chart; while editing it opens the menu of the tile', async () => {
  const { tile, face, openChart } = await setup(spec('wide', { values: four }));
  inside(face, 'button.open').click();
  expect(openChart).toHaveBeenCalledWith(tile.spec);
  tile.editing = true;
  await tile.updateComplete;
  await face.updateComplete;
  const editing = inside(tile, 'mh-chart-face') as MhChartFace;
  expect(editing.shadowRoot!.querySelector('button.open')).toBeNull();
  expect(inside(tile, 'button.face').getAttribute('aria-label')).toBe('Grafiek, menu openen');
});

test('it reads again while it is seen: an hour every minute, the other periods every five minutes', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const hour = await setup(spec('single', { values: 'woon/measure_temperature', period: 'lastHour' }));
  expect(hour.history.series).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(60_000);
  await hour.settled();
  expect(hour.history.series).toHaveBeenCalledTimes(2);
  hour.tile.remove();
  const day = await setup(spec('single', { values: 'woon/measure_temperature' }));
  vi.advanceTimersByTime(60_000);
  await day.settled();
  expect(day.history.series).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(HISTORY_FRESH_MS);
  await day.settled();
  expect(day.history.series).toHaveBeenCalledTimes(2);
});

test('a moment without a connection keeps what it shows; once the hub is back it is read again at once', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const day = await setup(spec('single', { values: 'woon/measure_temperature' }));
  day.offline(true);
  vi.advanceTimersByTime(HISTORY_FRESH_MS);
  await day.settled();
  expect(texts(day.face, '.say')).toEqual([]);
  expect(texts(day.face, '.value .range')).toEqual(['19,4 – 21,6']);
  expect(day.history.series).toHaveBeenCalledTimes(1);
  day.offline(false);
  day.back();
  await day.settled();
  expect(day.history.series).toHaveBeenCalledTimes(2);
  // gone from sight, it waits until it is seen
  day.tile.remove();
  day.back();
  await day.settled();
  expect(day.history.series).toHaveBeenCalledTimes(2);
});

test('how high it is: what it holds, with each strip as high as the theme says, however much the tile stretches them', async () => {
  let told: ResizeObserverCallback = () => {};
  vi.stubGlobal('ResizeObserver', class { constructor(callback: ResizeObserverCallback) { told = callback; } observe(): void {} disconnect(): void {} });
  const { face } = await setup(spec('wide', { values: four }));
  face.style.setProperty('--widget-chart-strip-height', '36px');
  const height = (element: Element, px: number) => Object.defineProperty(element, 'offsetHeight', { configurable: true, value: px });
  height(inside(face, '.head'), 19);
  height(inside(face, '.values'), 150);
  height(inside(face, '.times'), 16);
  for (const strip of face.shadowRoot!.querySelectorAll('.strip')) height(strip, 60);
  const asked: { px: number; inside: boolean }[] = [];
  face.addEventListener('widget-height', (event) => asked.push((event as CustomEvent<{ px: number; inside: boolean }>).detail));
  told([], {} as ResizeObserver);
  expect(asked).toEqual([{ px: 19 + 150 + 16 - 2 * (60 - 36), inside: true }]);
  // the same again is not told again
  told([], {} as ResizeObserver);
  expect(asked.length).toBe(1);
});

test('compact, a chart that asks for a second row by itself keeps its compact face; rows chosen give it the full face', async () => {
  const { tile, face } = await setup(spec('wide', { values: four }), 'compact');
  tile.style.setProperty('--tile-height', '112px');
  tile.style.setProperty('--tile-gap', '10px');
  face.dispatchEvent(new CustomEvent('widget-height', { detail: { px: 180, inside: true }, bubbles: true, composed: true }));
  await tile.updateComplete;
  expect(tile.style.getPropertyValue('grid-row')).toBe('span 2');
  expect((inside(tile, 'mh-chart-face') as MhChartFace).compact).toBe(true);

  tile.spec = { ...tile.spec, rows: 2 };
  await tile.updateComplete;
  expect((inside(tile, 'mh-chart-face') as MhChartFace).compact).toBe(false);
});

test('the chart says how high it is, and the tile spans as many rows as that needs with its own padding', async () => {
  const { tile } = await setup(spec('wide', { values: four }));
  tile.style.setProperty('--tile-height', '112px');
  tile.style.setProperty('--tile-gap', '10px');
  const ask = async (px: number) => { inside(tile, 'mh-chart-face').dispatchEvent(new CustomEvent('widget-height', { detail: { px, inside: true }, bubbles: true, composed: true })); await tile.updateComplete; };
  await ask(80);
  expect(tile.hasAttribute('data-rows')).toBe(false);
  expect(tile.style.getPropertyValue('grid-row')).toBe('');
  await ask(180);
  expect(tile.hasAttribute('data-rows')).toBe(false);
  expect(tile.style.getPropertyValue('grid-row')).toBe('span 2');
  // the setting Hoger does not decide it: what is shown does
  tile.spec = { ...tile.spec, settings: { ...tile.spec.settings, taller: true } };
  await tile.updateComplete;
  expect(tile.hasAttribute('data-rows')).toBe(false);
  expect(tile.style.getPropertyValue('grid-row')).toBe('span 2');
});
