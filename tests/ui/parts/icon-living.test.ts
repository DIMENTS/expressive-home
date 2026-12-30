// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { iconSetState, useIconSet } from '../../../src/ui/icons/active';
import { ICONS } from '../../../src/ui/icons/icons';
import * as drawings from '../../../src/ui/icons/living/drawings';
import { livingNow, setLiving } from '../../../src/ui/icons/living/state';
import type { IconSet } from '../../../src/ui/icons/sets/types';
import '../../../src/ui/parts/icon';
import type { MhIcon } from '../../../src/ui/parts/icon';
import { FakeImage } from '../../helpers/fake-image';

// An icon that moves for as long as what it stands for is on, once somebody chose that.

/** Each time the drawings were asked for, and how that ends. */
const loads = vi.hoisted((): { came(all: unknown): void; failed(): void }[] => []);
vi.mock('../../../src/ui/icons/living/index', async (original) => ({
  ...await original<object>(),
  readLiving: () => new Promise((resolve, reject) => { loads.push({ came: resolve, failed: () => { reject(new Error('no such file')); } }); }),
}));

/** What the browser would say of what is in view, told by the test. */
class Sight {
  static all: Sight[] = [];
  readonly targets = new Set<Element>();
  constructor(readonly told: (entries: IntersectionObserverEntry[]) => void) { Sight.all.push(this); }
  observe(target: Element): void { this.targets.add(target); }
  unobserve(target: Element): void { this.targets.delete(target); }
  disconnect(): void { this.targets.clear(); Sight.all = Sight.all.filter((one) => one !== this); }
}
const watched = (): Element[] => Sight.all.flatMap(({ targets }) => [...targets]);
const see = (target: Element, isIntersecting: boolean): void => { for (const one of Sight.all) one.told([{ target, isIntersecting } as unknown as IntersectionObserverEntry]); };

beforeEach(() => { Sight.all = []; vi.stubGlobal('IntersectionObserver', Sight); });
afterEach(() => { document.body.replaceChildren(); setLiving(false); useIconSet(null); vi.unstubAllGlobals(); vi.useRealTimers(); });

async function mount(props: Partial<MhIcon>): Promise<MhIcon> {
  const icon = Object.assign(document.createElement('mh-icon') as MhIcon, props);
  document.body.append(icon);
  await icon.updateComplete;
  return icon;
}
/** It is chosen, and its drawings are in. */
async function chosen(): Promise<void> {
  setLiving(true);
  loads.splice(0).forEach(({ came }) => { came(drawings); });
  await vi.waitFor(() => { expect(livingNow()).not.toBeNull(); });
}
const drawn = (icon: MhIcon): string => icon.shadowRoot!.innerHTML.replace(/<!--.*?-->/g, '');
/** The same as the browser writes it. */
const written = (markup: string): string => {
  const box = document.createElement('div');
  box.innerHTML = markup;
  return box.innerHTML;
};
const plain = (name: keyof typeof ICONS): string => written(`<span class="outline">${ICONS[name].outline}</span><span class="fill">${ICONS[name].fill}</span>`);
const motion = drawings.livingStyles.styleSheet!;
const moves = (icon: MhIcon): boolean => icon.shadowRoot!.adoptedStyleSheets.includes(motion);
const styles = (icon: MhIcon): number => icon.shadowRoot!.adoptedStyleSheets.length - (icon.constructor as typeof MhIcon).elementStyles.length;
const classes = (icon: MhIcon): string[] => [...icon.shadowRoot!.children].map(({ className }) => className);

test('as long as nobody chose it an icon is what it was, also of what is on, and nothing is loaded for it', async () => {
  for (const name of ['mode_fan', 'lightbulb', 'sunny'] as const) {
    const icon = await mount({ name, filled: true, living: true });
    expect(drawn(icon)).toBe(plain(name));
    expect(icon.getAttributeNames().sort()).toEqual(['aria-hidden', 'filled']);
    expect([styles(icon), watched()]).toEqual([0, []]);
  }
  expect(loads).toEqual([]);
});

test('until the drawings are in it is the ordinary icon; they are asked for again when they do not come', async () => {
  vi.useFakeTimers();
  const icon = await mount({ name: 'mode_fan', living: true });
  setLiving(true);
  setLiving(true);
  await icon.updateComplete;
  expect([loads.length, livingNow(), drawn(icon)]).toEqual([1, null, plain('mode_fan')]);
  loads[0]!.failed();
  await vi.advanceTimersByTimeAsync(4_900);
  expect(loads).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(200);
  expect(loads).toHaveLength(2);
  loads[1]!.failed();
  // twice as long each time
  await vi.advanceTimersByTimeAsync(9_900);
  expect(loads).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(200);
  loads[2]!.came(drawings);
  await vi.advanceTimersByTimeAsync(0);
  await icon.updateComplete;
  expect(drawn(icon)).toBe(written(`<span>${drawings.LIVING.fan}</span>`));
  // they stay: off and on again asks for nothing
  setLiving(false);
  expect(livingNow()).toBeNull();
  setLiving(true);
  expect([loads.splice(0).length, livingNow()]).toEqual([3, drawings]);
});

test('what is on moves by the drawing of its own; what is off, and what has none, is the ordinary icon', async () => {
  await chosen();
  const [fan, off, lock] = [await mount({ name: 'mode_fan', filled: true, living: true }), await mount({ name: 'mode_fan' }), await mount({ name: 'lock', living: true })];
  expect([drawn(fan), moves(fan)]).toEqual([written(`<span>${drawings.LIVING.fan}</span>`), true]);
  expect([drawn(off), moves(off)]).toEqual([plain('mode_fan'), false]);
  expect([drawn(lock), moves(lock)]).toEqual([plain('lock'), false]);
  // a screen reader hears nothing of it
  expect(fan.getAttribute('aria-hidden')).toBe('true');
  expect(fan.getAttributeNames().sort()).toEqual(['aria-hidden', 'filled']);

  fan.living = false;
  await fan.updateComplete;
  expect([drawn(fan), styles(fan)]).toEqual([plain('mode_fan'), 0]);
  fan.living = true;
  await fan.updateComplete;
  setLiving(false);
  await fan.updateComplete;
  expect([drawn(fan), styles(fan)]).toEqual([plain('mode_fan'), 0]);
});

test('a file of the house never moves, nor the ordinary icon that stands in its place until it is there', async () => {
  vi.stubGlobal('Image', FakeImage);
  await chosen();
  const icon = await mount({ name: 'mode_fan', living: true, file: { address: 'data:image/svg+xml,<svg/>#fan', colours: false } });
  // not yet there: the ordinary icon stands still in its place
  expect([drawn(icon), moves(icon)]).toEqual([plain('mode_fan'), false]);
  FakeImage.made.at(-1)!.onload?.();
  await icon.updateComplete;
  expect([classes(icon), moves(icon), styles(icon), watched()]).toEqual([['mask'], false, 1, []]);
  icon.file = null;
  await icon.updateComplete;
  expect([moves(icon), styles(icon)]).toEqual([true, 1]);
});

test.each(['phosphor', 'lucide', 'tabler'] as const satisfies readonly IconSet[])('with the icons of %s the whole icon turns or fades, of two of them each; all others stand still', async (set) => {
  await chosen();
  const names = ['mode_fan', 'local_laundry_service', 'lightbulb', 'ev_station', 'dishwasher', 'cleaning_services', 'mode_heat', 'sunny', 'rainy', 'weather_snowy', 'air', 'speaker', 'music_note'];
  const [still, moving] = [await Promise.all(names.map((name) => mount({ name }))), await Promise.all(names.map((name) => mount({ name, living: true })))];
  useIconSet(set);
  await vi.waitFor(() => { expect(iconSetState(set)).toBe('ready'); });
  await Promise.all([...still, ...moving].map((icon) => icon.updateComplete));
  const how: Record<string, string> = { mode_fan: 'turn', local_laundry_service: 'turn', lightbulb: 'glow', ev_station: 'glow' };
  for (const [nth, name] of names.entries()) {
    const [own, ordinary] = [moving[nth]!, drawn(still[nth]!)];
    expect([name, drawn(own), moves(own)]).toEqual([name, how[name] ? `<span class="${how[name]}">${ordinary}</span>` : ordinary, how[name] !== undefined]);
  }
  // one that keeps to the drawings of the app has the parts that move
  const kept = await mount({ name: 'mode_fan', living: true, set: 'material' });
  expect(drawn(kept)).toBe(written(`<span>${drawings.LIVING.fan}</span>`));
  // back to those of the app
  useIconSet(null);
  await moving[0]!.updateComplete;
  expect(drawn(moving[0]!)).toBe(written(`<span>${drawings.LIVING.fan}</span>`));
});

test('only what moves is watched, and it is held while it is out of view', async () => {
  await chosen();
  const play = (icon: MhIcon): string => icon.style.getPropertyValue('--own-play');
  const [fan, home] = [await mount({ name: 'mode_fan', living: true }), await mount({ name: 'home', living: true })];
  expect(watched()).toEqual([fan]);
  see(fan, false);
  expect([play(fan), play(home)]).toEqual(['paused', '']);
  see(fan, true);
  // it follows the page again, which can hold everything
  expect(play(fan)).toBe('');
  see(fan, false);
  fan.remove();
  expect([play(fan), watched()]).toEqual(['', []]);
  document.body.append(fan);
  expect(watched()).toEqual([fan]);
  see(fan, false);
  fan.living = false;
  await fan.updateComplete;
  expect([play(fan), watched()]).toEqual(['', []]);
  // what became other while it was off the page
  fan.remove();
  fan.living = true;
  await fan.updateComplete;
  expect(watched()).toEqual([]);
  document.body.append(fan);
  await fan.updateComplete;
  expect(watched()).toEqual([fan]);
});
