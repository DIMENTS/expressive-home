// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Limits, TileSpec } from '../../../src/dashboard/types';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import type { ShownDensity } from '../../../src/theme/types';
import { cap, device } from '../../helpers/build';
import { inside } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const co2: Limits = { measure_co2: { warn: { above: 1000 }, alarm: { above: 2000 } } };
const air = (value: number) => device({ id: 'air', name: 'Lucht', caps: [
  cap('measure_co2', { title: 'CO₂', units: 'ppm', value }), cap('measure_pm25', { title: 'PM2,5', units: 'µg/m³', value: 4 }), cap('measure_humidity', { title: 'Vocht', units: '%', value: 50 }),
] });
const water = device({ id: 'w', name: 'Water', caps: [cap('volume', { value: 20, units: 'L' }), cap('capacity', { value: 100, units: 'L' })] });
const sensor: TileSpec = { kind: 'sensor', id: 't-1', deviceId: 'air', size: 'single', capabilityId: 'measure_co2', showCapabilityTitle: false, limits: co2 };
const multi: TileSpec = { kind: 'multi', id: 't-2', deviceId: 'air', size: 'wide', capabilityIds: ['measure_co2', 'measure_pm25', 'measure_humidity'], limits: co2 };
const tank: TileSpec = { kind: 'tank', id: 't-3', deviceId: 'w', size: 'single', levelCapabilityId: null, volumeCapabilityId: 'volume', capacityCapabilityId: 'capacity', limits: { level: { warn: { below: 30 } } } };

async function tile(spec: TileSpec, value: number, density: ShownDensity = 'comfortable') {
  const fake = fakeContext([air(value), water]);
  fake.smart.watch({ tiles: [{ spec, sectionId: 'own:a' }], sections: [] });
  const element = createTile(spec, fake.ctx, density) as TileElement;
  document.body.append(element);
  await element.updateComplete;
  return element;
}

const stateLine = (element: Element) => inside(element, '.state');

test('a sensor past its attention limit turns amber, with a triangle and why in its state line', async () => {
  const element = await tile(sensor, 1200);
  expect(element.getAttribute('state')).toBe('warn');
  expect(inside(element, '.tile').getAttribute('part')).toContain('warn');
  expect(stateLine(element).querySelector('mh-icon')!.getAttribute('name')).toBe('warning');
  expect(stateLine(element).textContent!.trim()).toBe('CO₂ · boven 1.000 ppm');
  expect(inside(element, '.face').getAttribute('aria-label')).toContain('let op, CO₂ · boven 1.000 ppm');
});

test('a state line too narrow for why says only the limit, and tries the whole again at another width', async () => {
  const observers: { callback: ResizeObserverCallback; targets: Set<Element> }[] = [];
  vi.stubGlobal('ResizeObserver', class {
    private entry: { callback: ResizeObserverCallback; targets: Set<Element> };
    constructor(callback: ResizeObserverCallback) { this.entry = { callback, targets: new Set() }; observers.push(this.entry); }
    observe(target: Element) { this.entry.targets.add(target); }
    unobserve(target: Element) { this.entry.targets.delete(target); }
    disconnect() { this.entry.targets.clear(); }
  });
  // a line holds this many characters; what is longer is cut off
  let room = 40;
  const said = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollWidth')!;
  Object.defineProperty(Element.prototype, 'scrollWidth', { configurable: true, get(this: Element) { return (this.textContent ?? '').trim().length > room ? 2 : 0; } });
  /** The tile has another width: the observers that watch it hear so. */
  const resize = async (target: Element, width: number) => {
    room = width;
    for (const o of observers) if (o.targets.has(target)) o.callback([{ target, contentRect: { width } } as unknown as ResizeObserverEntry], {} as ResizeObserver);
    // tried anew in the next frame, not while the browser measures
    vi.advanceTimersToNextFrame();
    for (let i = 0; i < 3; i += 1) await (target as TileElement).updateComplete;
  };
  try {
    const element = await tile(sensor, 1200);
    for (let i = 0; i < 3; i += 1) await element.updateComplete;
    expect(stateLine(element).textContent!.trim()).toBe('CO₂ · boven 1.000 ppm');
    await resize(element, 12);
    expect(stateLine(element).textContent!.trim()).toBe('boven 1.000 ppm');
    // the whole is still there for a screen reader
    expect(inside(element, '.face').getAttribute('aria-label')).toContain('let op, CO₂ · boven 1.000 ppm');
    await resize(element, 30);
    expect(stateLine(element).textContent!.trim()).toBe('CO₂ · boven 1.000 ppm');
  } finally {
    Object.defineProperty(Element.prototype, 'scrollWidth', said);
    vi.unstubAllGlobals();
  }
});

test('past its alarm limit it is red, with a filled circle', async () => {
  const element = await tile(sensor, 2500);
  expect(element.getAttribute('state')).toBe('danger');
  expect(inside(element, '.tile').getAttribute('part')).toContain('alert');
  const icon = stateLine(element).querySelector('mh-icon')!;
  expect([icon.getAttribute('name'), icon.hasAttribute('filled')]).toEqual(['error', true]);
});

test('a tank says its level; sensor and tank tiles name their parts as other tiles do', async () => {
  const element = await tile(tank, 0);
  expect(element.getAttribute('state')).toBe('warn');
  expect(stateLine(element).textContent!.trim()).toBe('Niveau · onder 30%');
  expect(inside(element, '.name').getAttribute('part')).toBe('tile-name warn');
  expect(stateLine(element).getAttribute('part')).toBe('tile-state warn');
  const plain = await tile({ ...sensor, limits: undefined } as TileSpec, 1200);
  expect([inside(plain, '.icon').getAttribute('part'), inside(plain, '.name').getAttribute('part')]).toEqual(['tile-icon off', 'tile-name off']);
});

test('three values: attention colours only the cell, with a triangle; an alarm the whole tile', async () => {
  const element = await tile(multi, 1200);
  expect(element.getAttribute('state')).not.toBe('warn');
  const cells = [...element.shadowRoot!.querySelectorAll('.cell')];
  expect(cells.map((cell) => cell.getAttribute('data-level'))).toEqual(['warn', null, null]);
  expect(cells[0]!.querySelector('mh-icon')!.getAttribute('name')).toBe('warning');
  expect(inside(element, '.face').getAttribute('aria-label')).toContain('let op, CO₂ · boven 1.000 ppm');
  const red = await tile(multi, 2500);
  expect(red.getAttribute('state')).toBe('danger');
  expect(red.shadowRoot!.querySelector('.cell')!.getAttribute('data-level')).toBe('alarm');
});

test('in compact a cell has no ground: the value gets a dot before it', async () => {
  const element = await tile(multi, 1200, 'compact');
  expect(element.shadowRoot!.querySelector('.cell[data-level="warn"] .dot')).not.toBeNull();
});
