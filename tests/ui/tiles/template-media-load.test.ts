// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { HistorySeries, HistorySource } from '../../../src/homey/client';
import type { MhTemplateChart } from '../../../src/ui/tiles/template-media';
import '../../../src/ui/tiles/template-media';
import { createTemplateRoom } from '../../../src/templates/room';
import { cap, device } from '../../helpers/build';
import { mount } from '../../helpers/mount';
import { templatesContext } from '../../helpers/templates';
import { fakeContext } from '../../helpers/ui-context';

// the drawing of a chart is fetched apart, and a page of before an update or without a connection does not get it
const network = vi.hoisted(() => ({ away: true, asked: 0 }));
vi.mock('../../../src/ui/parts/chart', async () => {
  network.asked += 1;
  if (network.away) throw new Error('away');
  customElements.define('mh-chart', class extends HTMLElement {});
  return {};
});

/** Watches as the browser does, and tells it what a test says. */
class Sight {
  static readonly all = new Set<Sight>();
  constructor(private readonly told: (entries: { target: Element; isIntersecting: boolean }[]) => void) {}
  observe(target: Element): void { Sight.all.add(this); this.target = target; }
  disconnect(): void { Sight.all.delete(this); }
  private target: Element | null = null;
  static sees(isIntersecting: boolean): void { for (const one of Sight.all) one.told([{ target: one.target!, isIntersecting }]); }
}

const NOW = Date.UTC(2026, 11, 25, 12);
const source: HistorySource = { log: 'homey:device:k:measure_temperature', kind: 'device', type: 'number', deviceId: 'k', capabilityId: 'measure_temperature' };
const series: HistorySeries = { start: NOW - 7_200_000, end: NOW, step: 300_000, updatesIn: null, points: [{ at: NOW - 7_200_000, value: 17 }, { at: NOW - 3_600_000, value: 23 }] };

beforeEach(() => { vi.stubGlobal('IntersectionObserver', Sight); });
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); });

test('a chart that cannot be fetched is its number, and is asked for again once it comes into view again', async () => {
  const { ctx } = fakeContext([device({ id: 'k', name: 'Klimaat', deviceClass: 'sensor', caps: [cap('measure_temperature', { value: 20.5, units: '°C' })] })]);
  Object.assign(ctx, { templates: templatesContext(undefined, { room: createTemplateRoom() }), history: { sources: async () => [source], series: async () => series, switches: async () => null } });
  const view = await mount<MhTemplateChart>('mh-template-chart', { ctx, chart: { deviceId: 'k', capabilityId: 'measure_temperature', fill: false }, number: '20,5 °C' } as never);
  Sight.sees(true);
  await vi.waitFor(() => { expect([view.drawn, view.shadowRoot!.textContent!.trim(), view.shadowRoot!.querySelector('mh-chart')]).toEqual([false, '20,5 °C', null]); });
  expect(network.asked).toBeGreaterThan(0);
  network.away = false;
  Sight.sees(false);
  Sight.sees(true);
  await vi.waitFor(() => { expect([view.drawn, view.shadowRoot!.querySelector('mh-chart') !== null]).toEqual([true, true]); });
});
