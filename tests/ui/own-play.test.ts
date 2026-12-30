// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { NOTHING_FREE } from '../../src/theme/css/free-places';
import { PLAIN_BOX } from '../../src/ui/own-css';
import { watchPlay } from '../../src/ui/own-play';
import '../../src/ui/tiles/index';
import type { MhHero } from '../../src/ui/screens/hero';
import '../../src/ui/screens/hero';
import '../../src/ui/screens/section';
import { createTile } from '../../src/ui/tiles/registry';
import type { TileElement } from '../../src/ui/tiles/tile-base';
import { camper } from '../helpers/camper';
import { tileOf } from '../helpers/every-tile';
import { inside, mount } from '../helpers/mount';
import { fakeContext } from '../helpers/ui-context';

/** What the browser would say of what is in view, told by the test. */
class Sight {
  static all: Sight[] = [];
  readonly targets = new Set<Element>();
  constructor(readonly told: (entries: IntersectionObserverEntry[]) => void) { Sight.all.push(this); }
  observe(target: Element): void { this.targets.add(target); }
  unobserve(target: Element): void { this.targets.delete(target); }
  disconnect(): void { this.targets.clear(); Sight.all = Sight.all.filter((one) => one !== this); }
}
const tell = (...seen: [Element, boolean][]): void => {
  for (const one of Sight.all) one.told(seen.map(([target, isIntersecting]) => ({ target, isIntersecting }) as IntersectionObserverEntry));
};

beforeEach(() => { Sight.all = []; vi.stubGlobal('IntersectionObserver', Sight); });
afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); });

const play = (element: HTMLElement): string => element.style.getPropertyValue('--own-play');
const box = (): HTMLElement => document.body.appendChild(document.createElement('div'));

test('what is out of view is held; in view it follows the app again', () => {
  const [a, b] = [box(), box()];
  const stop = [watchPlay(a), watchPlay(b)];
  expect(Sight.all).toHaveLength(1);
  expect([play(a), play(b)]).toEqual(['', '']);
  tell([a, false], [b, true]);
  expect([play(a), play(b)]).toEqual(['paused', '']);
  // more than once in one report: the last counts
  tell([a, true], [b, true], [b, false]);
  expect([play(a), play(b)]).toEqual(['', 'paused']);
  stop.forEach((one) => one());
});

test('nothing is left when nobody watches any more', () => {
  const [a, b] = [box(), box()];
  const [stopA, stopB] = [watchPlay(a), watchPlay(b)];
  tell([a, false], [b, false]);
  const [observer] = Sight.all;
  stopA();
  stopA();
  expect([play(a), play(b)]).toEqual(['', 'paused']);
  expect([...observer!.targets]).toEqual([b]);
  // what was seen before it stopped
  observer!.told([{ target: a, isIntersecting: false } as unknown as IntersectionObserverEntry]);
  expect(play(a)).toBe('');
  stopB();
  expect([play(b), Sight.all.length]).toEqual(['', 0]);
});

test('the wave of the hero stands still while it is out of view, and an alarm or the night leaves it alone', async () => {
  const fake = camper();
  const element = await mount<MhHero>('mh-hero', { hero: fake.dashboard.hero!, ctx: fake.ctx });
  const wave = inside(element, '.active').closest<HTMLElement>('svg')!;
  const waves = (): string => wave.style.getPropertyValue('--wave-play');
  tell([wave, false]);
  expect([waves(), play(wave), play(element)]).toEqual(['paused', '', '']);
  element.requestUpdate();
  await element.updateComplete;
  expect(waves()).toBe('paused');
  tell([wave, true]);
  expect(waves()).toBe('');
  element.remove();
  expect(Sight.all).toEqual([]);
  document.body.append(element);
  tell([wave, false]);
  expect(waves()).toBe('paused');
});

test('without a browser that can tell, everything goes on', () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  const a = box();
  watchPlay(a)();
  expect(play(a)).toBe('');
});

test('a free tile is watched from when something moves in it, until it is plain or gone', async () => {
  const { device, spec } = tileOf('light');
  const fake = fakeContext([device!]);
  const free = { ...PLAIN_BOX, version: 2, cssKey: 'text', free: { ...NOTHING_FREE, tile: 'all' as const } };
  const tile = createTile(spec, { ...fake.ctx, box: free }, 'comfortable') as TileElement;
  document.body.append(tile);
  await tile.updateComplete;
  const moves = (): void => { inside(tile, '.icon').dispatchEvent(new Event('animationstart', { bubbles: true })); };
  expect(Sight.all).toEqual([]);
  moves();
  moves();
  expect(Sight.all.map((one) => [...one.targets])).toEqual([[tile]]);
  tell([tile, false]);
  expect(play(tile)).toBe('paused');

  tile.ctx = { ...fake.ctx, box: PLAIN_BOX };
  await tile.updateComplete;
  expect([play(tile), Sight.all.length]).toEqual(['', 0]);
  moves();
  expect(Sight.all).toEqual([]);

  tile.ctx = { ...fake.ctx, box: free };
  await tile.updateComplete;
  moves();
  tell([tile, false]);
  tile.remove();
  expect([play(tile), Sight.all.length]).toEqual(['', 0]);
  document.body.append(tile);
  await tile.updateComplete;
  moves();
  expect(Sight.all).toHaveLength(1);
});

test.each([
  ['a section', 'mh-section', '.head', { section: { id: 'own:a', kind: 'own', titleKey: 'section.own', name: 'Hal', icon: null, tiles: [] }, density: 'comfortable', note: '' }],
  ['a hero', 'mh-hero', '.outer', { hero: { kind: 'own', deviceIds: [], primary: { deviceId: 'gone', capabilityId: 'measure_power' }, timeToGo: null, stats: [], name: 'Zon', line: null } }],
] as const)('%s whose inside own CSS draws is watched in the same way', async (_, tag, within, props) => {
  const fake = fakeContext([]);
  const free = { ...fake.ctx, box: { ...PLAIN_BOX, version: 2, cssKey: 'text', free: { ...NOTHING_FREE, section: true, hero: true } } };
  const part = await mount<HTMLElement & { ctx: unknown }>(tag, { ...props, ctx: free });
  const moves = (which: string = within): void => { inside(part, which).dispatchEvent(new Event('animationstart', { bubbles: true })); };
  moves();
  moves();
  expect(Sight.all.map((one) => [...one.targets])).toEqual([[part]]);
  tell([part, false]);
  expect(play(part)).toBe('paused');
  part.ctx = fake.ctx;
  await part.updateComplete;
  moves('.head');
  expect([play(part), Sight.all.length]).toEqual(['', 0]);
  part.ctx = free;
  await part.updateComplete;
  moves();
  tell([part, false]);
  part.remove();
  expect([play(part), Sight.all.length]).toEqual(['', 0]);
});
