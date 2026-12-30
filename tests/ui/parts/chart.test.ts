// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import '../../../src/ui/parts/chart';
import type { MhChart } from '../../../src/ui/parts/chart';
import type { HistorySeries } from '../../../src/homey/client';
import { createTranslate } from '../../../src/i18n';
import { inside, key, mount, record, settle } from '../../helpers/mount';

afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const NOW = Date.parse('2026-11-25T14:20:00Z');
const STEP = 300_000;
/** A day of temperatures every five minutes, with one empty point an hour ago. */
const day = (): HistorySeries => {
  const points = Array.from({ length: 289 }, (_, i) => {
    const at = NOW - (288 - i) * STEP;
    return { at, value: i === 276 ? null : Math.round((20 + 2 * Math.sin(i / 40)) * 10) / 10 };
  });
  return { start: NOW - 24 * 3_600_000, end: NOW, step: STEP, updatesIn: null, points };
};
const base = () => ({
  series: day(), kind: { baseId: 'measure_temperature', units: '°C' }, period: 'last24Hours', zone: 'Europe/Amsterdam', name: 'Temperatuur',
  now: NOW, nowValue: 21.5, format: (value: number) => `${String(value).replace('.', ',')} °C`, t: createTranslate('nl'), area: true, variant: 'window',
});

test('without a series there is nothing: no drawing and no height', async () => {
  const chart = await mount<MhChart>('mh-chart', { ...base(), series: null });
  expect(chart.shadowRoot!.querySelector('svg')).toBeNull();
  expect(chart.hasAttribute('empty')).toBe(true);
});

test('a line, an area under it, times under it, and the dot of now', async () => {
  const chart = await mount<MhChart>('mh-chart', base());
  expect(chart.hasAttribute('empty')).toBe(false);
  expect(inside(chart, 'path.line').getAttribute('d')).toMatch(/^M/);
  expect(inside(chart, 'path.area').getAttribute('d')).toMatch(/Z$/);
  // the gap an hour ago breaks the line
  expect((inside(chart, 'path.line').getAttribute('d')!.match(/M/g) ?? []).length).toBe(2);
  expect([...chart.shadowRoot!.querySelectorAll('.times span')].map((span) => span.textContent)).toEqual(['18:00', '00:00', '06:00', '12:00', 'nu']);
  expect(chart.shadowRoot!.querySelector('.now')).not.toBeNull();
});

test('the chart is a sentence and a slider over time', async () => {
  const chart = await mount<MhChart>('mh-chart', base());
  const slider = inside(chart, '[role="slider"]');
  const described = inside(chart, `#${slider.getAttribute('aria-describedby')!}`);
  expect(described.textContent).toMatch(/^Temperatuur, laatste 24 uur: nu 21,5 °C, laagste [\d,]+ °C om \d\d:\d\d, hoogste [\d,]+ °C om \d\d:\d\d\.$/);
  expect(slider.getAttribute('aria-label')).toBe('Temperatuur');
  expect(slider.getAttribute('tabindex')).toBe('0');
});

test('keys read point by point, an hour with Page keys, the ends with Home and End; Escape stops only what it reads', async () => {
  const chart = await mount<MhChart>('mh-chart', base());
  const reads = record<{ reading: boolean }>(chart, 'chart-read');
  const slider = inside(chart, '[role="slider"]');
  expect(key(slider, 'Escape').defaultPrevented).toBe(false);
  key(slider, 'Home');
  await settle(chart);
  expect(slider.getAttribute('aria-valuetext')).toMatch(/^15:20, [\d,]+ °C$/);
  expect(inside(chart, '.tip').textContent!.trim()).toMatch(/^15:20 · [\d,]+ °C$/);
  key(slider, 'ArrowRight');
  await settle(chart);
  expect(slider.getAttribute('aria-valuetext')).toMatch(/^15:25, /);
  key(slider, 'PageUp');
  await settle(chart);
  expect(slider.getAttribute('aria-valuetext')).toMatch(/^16:25, /);
  key(slider, 'End');
  await settle(chart);
  expect(slider.getAttribute('aria-valuetext')).toBe('15:20, 21,5 °C');
  key(slider, 'Home');
  for (let i = 0; i < 276; i++) key(slider, 'ArrowRight');
  await settle(chart);
  expect(slider.getAttribute('aria-valuetext')).toBe('14:20, geen meting');
  const escape = key(slider, 'Escape');
  await settle(chart);
  expect(escape.defaultPrevented).toBe(true);
  expect(chart.shadowRoot!.querySelector('.tip')).toBeNull();
  expect(reads.at(-1)).toEqual({ reading: false });
  expect(reads[0]).toEqual({ reading: true });
});

test('a mouse reads where it points', async () => {
  const chart = await mount<MhChart>('mh-chart', base());
  const plot = inside(chart, '.plot');
  plot.getBoundingClientRect = () => ({ left: 0, width: 1000, right: 1000, top: 0, bottom: 150, height: 150, x: 0, y: 0, toJSON: () => ({}) });
  plot.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 10, pointerType: 'mouse', bubbles: true, composed: true }));
  await settle(chart);
  expect(inside(chart, '.tip').textContent).toMatch(/^15:20 · /);
  plot.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse', bubbles: true, composed: true }));
  await settle(chart);
  expect(chart.shadowRoot!.querySelector('.tip')).toBeNull();
});

test('on a tile only a soft area, nothing to read; while loading a calm placeholder; while editing no reading', async () => {
  const tile = await mount<MhChart>('mh-chart', { ...base(), variant: 'tile' });
  expect(tile.shadowRoot!.querySelector('path.line')).toBeNull();
  expect(tile.shadowRoot!.querySelector('[role="slider"]')).toBeNull();
  expect(inside(tile, 'svg').getAttribute('aria-hidden')).toBe('true');
  expect(tile.shadowRoot!.querySelector('.times')).toBeNull();
  const loading = await mount<MhChart>('mh-chart', { ...base(), series: null, loading: true });
  expect(loading.hasAttribute('empty')).toBe(false);
  expect(loading.shadowRoot!.querySelector('.loading')).not.toBeNull();
  const editing = await mount<MhChart>('mh-chart', { ...base(), readable: false });
  expect(editing.shadowRoot!.querySelector('[role="slider"]')).toBeNull();
});

test('a month and a year draw a plain line, without an area', async () => {
  const chart = await mount<MhChart>('mh-chart', { ...base(), period: 'last31Days', area: false });
  expect(chart.shadowRoot!.querySelector('path.area')).toBeNull();
  expect(chart.shadowRoot!.querySelector('path.line')).not.toBeNull();
});

/** The same day as another value: lower by so much, with names. */
const shifted = (by: number): HistorySeries => {
  const one = day();
  return { ...one, points: one.points.map((point) => ({ at: point.at, value: point.value === null ? null : Math.round((point.value - by) * 10) / 10 })) };
};
const together = () => ({
  ...base(), series: null, nowValue: null, area: false, guides: true,
  lines: [
    { name: 'Woonkamer', series: day(), nowValue: 21.5 },
    { name: 'Werkkamer', series: shifted(1.5), nowValue: 20 },
    { name: 'Zolder', series: shifted(4), nowValue: 17.5 },
  ],
});

test('more lines in one chart: one scale, each its own colour and kind of line, the names in a legend', async () => {
  const chart = await mount<MhChart>('mh-chart', together());
  expect(chart.hasAttribute('empty')).toBe(false);
  const lines = [...chart.shadowRoot!.querySelectorAll('svg[part="chart"] path.line')];
  expect(lines.map((line) => line.getAttribute('class'))).toEqual(['line l1', 'line l2', 'line l3']);
  expect(lines.every((line) => /^M/.test(line.getAttribute('d')!))).toBe(true);
  expect(chart.shadowRoot!.querySelector('path.area')).toBeNull();
  // the legend: a piece of each line beside its name
  expect([...chart.shadowRoot!.querySelectorAll('.legend li')].map((item) => item.textContent!.trim())).toEqual(['Woonkamer', 'Werkkamer', 'Zolder']);
  expect([...chart.shadowRoot!.querySelectorAll('.legend li path')].map((path) => path.getAttribute('class'))).toEqual(['line l1', 'line l2', 'line l3']);
  // the numbers of the scale at its guides, in the format of the value
  const labels = [...chart.shadowRoot!.querySelectorAll('.guide-label')].map((label) => label.textContent!.trim());
  expect(labels.length).toBeGreaterThan(1);
  expect(labels.every((label) => /^-?[\d,]+ °C$/.test(label))).toBe(true);
  expect(chart.shadowRoot!.querySelectorAll('path.guide').length).toBe(labels.length);
  // a line that runs through a number does not cross it out: the number stands on the ground of the chart
  const css = (customElements.get('mh-chart') as unknown as { styles: { cssText: string }[] }).styles.map((part) => part.cssText).join('');
  expect(css).toMatch(/\.guide-label \{[^}]*background: var\(--sheet-row-bg\)/);
  // a dot of now for each line
  expect(chart.shadowRoot!.querySelectorAll('.now').length).toBe(3);
});

test('a line may bring its value of now for the legend, written after its name', async () => {
  const shown = together();
  const chart = await mount<MhChart>('mh-chart', { ...shown, lines: shown.lines.map((line, i) => (i === 1 ? line : { ...line, value: `${String(line.nowValue).replace('.', ',')} °C` })) });
  expect([...chart.shadowRoot!.querySelectorAll('.legend li')].map((item) => item.textContent!.trim().replace(/\s+/g, ' '))).toEqual(['Woonkamer 21,5 °C', 'Werkkamer', 'Zolder 17,5 °C']);
  expect([...chart.shadowRoot!.querySelectorAll('.legend li .value')].map((item) => item.textContent)).toEqual(['21,5 °C', '17,5 °C']);
});

test('more lines read together: the slider says every line at a moment, the sentence each line', async () => {
  const chart = await mount<MhChart>('mh-chart', together());
  const slider = inside(chart, '[role="slider"]');
  expect(slider.getAttribute('aria-valuetext')).toBe('15:20, Woonkamer 21,5 °C, Werkkamer 20 °C, Zolder 17,5 °C');
  key(slider, 'Home');
  await settle(chart);
  expect(slider.getAttribute('aria-valuetext')).toMatch(/^15:20, Woonkamer [\d,]+ °C, Werkkamer [\d,]+ °C, Zolder [\d,]+ °C$/);
  expect(inside(chart, '.tip').textContent!.trim()).toMatch(/^15:20 · Woonkamer [\d,]+ °C · Werkkamer [\d,]+ °C · Zolder [\d,]+ °C$/);
  expect(chart.shadowRoot!.querySelectorAll('.mark').length).toBe(3);
  const sentence = inside(chart, `#${slider.getAttribute('aria-describedby')!}`).textContent!;
  expect(sentence).toMatch(/^Woonkamer, laatste 24 uur: nu 21,5 °C.*\. Werkkamer, laatste 24 uur: nu 20 °C.*\. Zolder, laatste 24 uur: nu 17,5 °C.*\.$/);
});

test('steady: a day as narrow as a strip is one line and one area too, not pieces; without it, it draws as it did', async () => {
  const points = Array.from({ length: 289 }, (_, i) => ({ at: NOW - (288 - i) * 300_000, value: Math.round((18 + 3 * Math.sin(i / 30) + (i % 2) / 10) * 10) / 10 }));
  const whole: HistorySeries = { start: NOW - 86_400_000, end: NOW, step: 300_000, updatesIn: null, points };
  const pieces = async (steady: boolean) => {
    const chart = await mount<MhChart>('mh-chart', { ...base(), series: whole, nowValue: null, steady });
    (chart as unknown as { width: number }).width = 120;
    chart.requestUpdate();
    await settle(chart);
    const count = (selector: string) => (inside(chart, selector).getAttribute('d')!.match(/M/g) ?? []).length;
    return [count('path.line'), count('path.area')];
  };
  expect(await pieces(true)).toEqual([1, 1]);
  // what was there keeps its look
  expect((await pieces(false))[0]).toBeGreaterThan(1);
});

test('one value the old way draws as it did: no legend, no guides, no classes per line', async () => {
  const chart = await mount<MhChart>('mh-chart', base());
  expect(chart.shadowRoot!.querySelector('.legend')).toBeNull();
  expect(chart.shadowRoot!.querySelector('.guide-label, path.guide')).toBeNull();
  expect(inside(chart, 'path.line').getAttribute('class')).toBe('line');
});

test('an hour of points every five seconds is one line on a narrow chart, not pieces', async () => {
  const points = Array.from({ length: 721 }, (_, i) => ({ at: NOW - (720 - i) * 5_000, value: Math.round((20 + Math.sin(i / 9) + (i % 3) / 10) * 10) / 10 }));
  const hour: HistorySeries = { start: NOW - 3_600_000, end: NOW, step: 5_000, updatesIn: 5_000, points };
  const chart = await mount<MhChart>('mh-chart', { ...base(), series: hour, period: 'lastHour' });
  // as wide as a tile: fewer pixels than there are points twice over
  (chart as unknown as { width: number }).width = 300;
  chart.requestUpdate();
  await settle(chart);
  expect((inside(chart, 'path.line').getAttribute('d')!.match(/M/g) ?? []).length).toBe(1);
  expect([...chart.shadowRoot!.querySelectorAll('.times span')].map((span) => span.textContent)).toEqual(['14:30', '14:45', '15:00', '15:15', 'nu']);
});

test('a finger that goes across on a chart is for the chart, and on the soft area of a tile for what it lies on', async () => {
  const own = async (props: Record<string, unknown>) => inside(await mount<MhChart>('mh-chart', { ...base(), ...props }), '.plot').hasAttribute('data-own-swipe');
  expect([await own({}), await own({ variant: 'hero' }), await own({ series: null, loading: true }), await own(together())]).toEqual([true, true, true, true]);
  expect([await own({ variant: 'tile' }), await own({ variant: 'tile', series: null, loading: true }), await own({ ...together(), variant: 'tile' })]).toEqual([false, false, false]);
});
