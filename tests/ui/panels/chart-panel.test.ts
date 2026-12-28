// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import '../../../src/ui/panels/chart-panel';
import type { MhChartPanel } from '../../../src/ui/panels/chart-panel';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import type { HistoryPeriod, HistorySeries, HistorySource } from '../../../src/homey/client';
import { inside } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';
import { cap, device } from '../../helpers/build';

afterEach(() => { document.body.replaceChildren(); });

const room = (id: string, name: string, value: number) => device({ id, name, deviceClass: 'sensor', caps: [cap('measure_temperature', { title: 'Temperatuur', units: '°C', decimals: 1, value })] });
const house = () => [
  room('woon', 'Woonkamer', 21.2), room('slaap', 'Slaapkamer', 17.6), room('werk', 'Werkkamer', 23.8), room('buiten', 'Buiten', 11.4),
  device({ id: 'bad', name: 'Badkamer', deviceClass: 'sensor', caps: [cap('measure_humidity', { title: 'Luchtvochtigheid', units: '%', value: 60 })] }),
];
const log = (deviceId: string, capabilityId = 'measure_temperature'): HistorySource => ({ log: `homey:device:${deviceId}:${capabilityId}`, kind: 'device', type: 'number', deviceId, capabilityId });
const sources = [log('woon'), log('slaap'), log('werk'), log('buiten'), log('bad', 'measure_humidity')];
const now = Date.now();
const seriesOf = (low: number, high: number): HistorySeries => ({ start: now - 86_400_000, end: now, step: 300_000, updatesIn: null, points: [{ at: now - 20 * 3_600_000, value: low }, { at: now - 8 * 3_600_000, value: high }] });
const spec = (settings: WidgetTileSpec['settings'] = {}): WidgetTileSpec => ({ kind: 'widget', id: 'g-1', size: 'single', widget: 'chart', settings });
const four = 'woon/measure_temperature,slaap/measure_temperature,werk/measure_temperature,buiten/measure_temperature';

async function setup(s: WidgetTileSpec | null) {
  const fake = fakeContext(house());
  let back: (() => void) | null = null;
  let online = true;
  const history = {
    sources: vi.fn(async () => (online ? sources : [])), listed: vi.fn(async () => (online ? sources : null)),
    series: vi.fn(async (_source: HistorySource, _period: HistoryPeriod) => seriesOf(19.4, 21.6)), switches: vi.fn(async () => null),
    onBack: (fn: () => void) => { back = fn; return () => { back = null; }; },
  };
  fake.ctx.history = history;
  const panel = document.createElement('mh-chart-panel') as MhChartPanel;
  panel.ctx = fake.ctx;
  panel.spec = s;
  document.body.append(panel);
  const settled = async () => {
    for (let i = 0; i < 5; i += 1) { await new Promise((done) => { setTimeout(done, 0); }); await panel.updateComplete; }
  };
  await settled();
  return { panel, history, settled, offline: (off: boolean) => { online = !off; }, back: () => back?.(), ...fake };
}

const texts = (panel: HTMLElement, selector: string) => [...panel.shadowRoot!.querySelectorAll(selector)].map((node) => node.textContent?.trim().replace(/\s+/g, ' '));
const sheet = (panel: HTMLElement) => inside(panel, 'mh-sheet') as HTMLElement & { open: boolean; heading: string; subheading: string };
const periods = (panel: HTMLElement) => inside(panel, 'mh-choice-group') as HTMLElement & { value: string; options: { id: string; label: string }[] };

test('closed while there is no chart to show, and nothing is read', async () => {
  const { panel, history } = await setup(null);
  expect(sheet(panel).open).toBe(false);
  expect(history.sources).not.toHaveBeenCalled();
});

test('every chosen value large, each a chart to read, with its value of now and from low to high', async () => {
  const { panel, history } = await setup(spec({ values: four }));
  expect(sheet(panel).open).toBe(true);
  expect(sheet(panel).heading).toBe('Grafiek');
  expect(history.series).toHaveBeenCalledTimes(4);
  expect(texts(panel, '.card .what')).toEqual(['Woonkamer', 'Slaapkamer', 'Werkkamer', 'Buiten']);
  expect(texts(panel, '.card .now')).toEqual(['21,2 °C', '17,6 °C', '23,8 °C', '11,4 °C']);
  expect(texts(panel, '.card .range')[0]).toBe('19,4 – 21,6 °C');
  const charts = [...panel.shadowRoot!.querySelectorAll<HTMLElement & { readable: boolean; steady: boolean; name: string; period: string }>('.card mh-chart')];
  expect(charts.length).toBe(4);
  expect(charts.every((chart) => chart.readable)).toBe(true);
  // as narrow as a phone, still one line
  expect(charts.every((chart) => chart.steady)).toBe(true);
  expect(charts.map((chart) => chart.name)).toEqual(['Woonkamer', 'Slaapkamer', 'Werkkamer', 'Buiten']);
});

test('the period of the widget first; another one is read, but not kept for the widget', async () => {
  const { panel, history, settled } = await setup(spec({ values: 'woon/measure_temperature', period: 'last7Days' }));
  expect(periods(panel).value).toBe('last7Days');
  expect(periods(panel).options.map((option) => option.label)).toEqual(['Uur', 'Dag', 'Week', 'Maand']);
  expect(history.series).toHaveBeenLastCalledWith(sources[0], 'last7Days');
  const kept = vi.fn();
  panel.addEventListener('set-tile', kept);
  periods(panel).dispatchEvent(new CustomEvent('change', { detail: { value: 'lastHour' } }));
  await settled();
  expect(history.series).toHaveBeenLastCalledWith(sources[0], 'lastHour');
  expect(sheet(panel).subheading).toBe('Afgelopen uur');
  expect(kept).not.toHaveBeenCalled();
  // opened again: the period of the widget
  panel.spec = null;
  await settled();
  panel.spec = spec({ values: 'woon/measure_temperature', period: 'last7Days' });
  await settled();
  expect(periods(panel).value).toBe('last7Days');
});

test('together, as on the tile: one chart with all lines, when they share a unit', async () => {
  const together = await setup(spec({ values: four, form: 'together' }));
  const chart = inside(together.panel, '.card mh-chart') as HTMLElement & { lines: { name: string }[]; readable: boolean; guides: boolean };
  expect(chart.lines.map((line) => line.name)).toEqual(['Woonkamer', 'Slaapkamer', 'Werkkamer', 'Buiten']);
  expect(chart.readable).toBe(true);
  expect(chart.guides).toBe(true);
  together.panel.remove();
  const mixed = await setup(spec({ values: 'woon/measure_temperature,bad/measure_humidity', form: 'together' }));
  expect(mixed.panel.shadowRoot!.querySelectorAll('.card mh-chart').length).toBe(2);
});

test('it follows the values of now while it is open', async () => {
  const { panel, store, flush } = await setup(spec({ values: 'woon/measure_temperature' }));
  store.apply({ type: 'capability', deviceId: 'woon', capabilityId: 'measure_temperature', value: 22.4, at: null });
  flush();
  await panel.updateComplete;
  expect(texts(panel, '.card .now')).toEqual(['22,4 °C']);
});

test('nothing to show says why', async () => {
  const none = await setup(spec());
  expect(texts(none.panel, '.note')).toEqual(['Kies waarden']);
  none.panel.remove();
  const gone = await setup(spec({ values: 'weg/measure_temperature' }));
  expect(texts(gone.panel, '.note')).toEqual(['Geen geschiedenis te zien']);
});

test('a moment without a connection keeps what it shows; once the hub is back it is read again at once', async () => {
  const s = await setup(spec({ values: 'woon/measure_temperature' }));
  expect(s.history.series).toHaveBeenCalledTimes(1);
  s.offline(true);
  periods(s.panel).dispatchEvent(new CustomEvent('change', { detail: { value: 'last7Days' } }));
  await s.settled();
  // the value stays, with its value of now; no "no history"
  expect(texts(s.panel, '.note')).toEqual([]);
  expect(s.panel.shadowRoot!.querySelectorAll('.card')).toHaveLength(1);
  s.offline(false);
  s.back();
  await s.settled();
  expect(s.history.series).toHaveBeenLastCalledWith(expect.anything(), 'last7Days');
  // closed, it reads nothing
  s.panel.spec = null;
  await s.settled();
  const asked = s.history.series.mock.calls.length;
  s.back();
  await s.settled();
  expect(s.history.series).toHaveBeenCalledTimes(asked);
});

test('closing the sheet closes the window', async () => {
  const { panel } = await setup(spec({ values: four }));
  const close = vi.fn();
  panel.addEventListener('close', close);
  sheet(panel).dispatchEvent(new CustomEvent('close'));
  expect(close).toHaveBeenCalledTimes(1);
});
