// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import '../../../src/ui/screens/hero';
import type { MhHero } from '../../../src/ui/screens/hero';
import type { HeroSpec } from '../../../src/dashboard/types';
import { inside, mount, record, settle } from '../../helpers/mount';
import { cap, device } from '../../helpers/build';
import { camper } from '../../helpers/camper';
import { structure } from '../../helpers/structure';
import { fakeContext } from '../../helpers/ui-context';
import { NOTHING_FREE, type FreePlaces } from '../../../src/theme/css/free-places';
import type { BoxContext } from '../../../src/ui/app/context';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import { guards } from '../../helpers/devices';

afterEach(() => { document.body.replaceChildren(); });

async function setup() {
  const fake = camper();
  const hero = fake.dashboard.hero!;
  const element = await mount<MhHero>('mh-hero', { hero, ctx: fake.ctx });
  return { ...fake, hero, element };
}

test('the hero shows its title, number and stats', async () => {
  const { element } = await setup();
  expect(inside(element, 'h2').textContent).toContain('Accu');
  expect(element.shadowRoot!.querySelectorAll('.stat')).toHaveLength(4);
  expect(inside(element, '.main').getAttribute('aria-label')).toMatch(/^Accu, .+\. Meer over Accu$/);
});

test('the hero follows a device it only reads a stat from', async () => {
  const { element, hero, store, flush } = await setup();
  const consumption = hero.stats.find((s) => s.role === 'consumption');
  if (!consumption || consumption.role === 'net') throw new Error('the camper has a consumption stat');
  const statText = () => [...element.shadowRoot!.querySelectorAll('.stat')].map((s) => s.textContent).join('|');
  const before = statText();
  store.apply({ type: 'capability', deviceId: consumption.ref.deviceId, capabilityId: consumption.ref.capabilityId, value: 186, at: null });
  flush();
  await settle(element);
  expect(statText()).not.toBe(before);
  expect(statText()).toContain('186 W');
});

test('tapping the hero number opens the battery and a stat opens its own device', async () => {
  const { element, hero, actions } = await setup();
  inside(element, '.main').click();
  expect(actions.openDevice).toHaveBeenLastCalledWith(hero.primary.deviceId);
  const solar = hero.stats.find((s) => s.role === 'solar');
  if (!solar || solar.role === 'net') throw new Error('the camper has a solar stat');
  (element.shadowRoot!.querySelector('button.stat') as HTMLElement).click();
  expect(actions.openDevice).toHaveBeenLastCalledWith(solar.ref.deviceId);
});

test('the computed net stat is not a button', async () => {
  const { element } = await setup();
  const stats = [...element.shadowRoot!.querySelectorAll('.stat')];
  expect(stats.at(-1)!.tagName).toBe('DIV');
});

test('the wave follows the width of the hero, also after it went away and came back', async () => {
  const observers: { callback: ResizeObserverCallback; targets: Set<Element> }[] = [];
  class FakeResizeObserver {
    private entry: { callback: ResizeObserverCallback; targets: Set<Element> };
    constructor(callback: ResizeObserverCallback) { this.entry = { callback, targets: new Set() }; observers.push(this.entry); }
    observe(target: Element) { this.entry.targets.add(target); }
    unobserve(target: Element) { this.entry.targets.delete(target); }
    disconnect() { this.entry.targets.clear(); }
  }
  /** Reports a new width for an element, to the observers that watch it. */
  const resize = (target: Element, width: number) => {
    for (const o of observers) if (o.targets.has(target)) o.callback([{ target, contentRect: { width } } as unknown as ResizeObserverEntry], {} as ResizeObserver);
  };
  const original = globalThis.ResizeObserver;
  globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
  try {
    const { element, hero, store } = await setup();
    const viewBoxWidth = () => element.shadowRoot!.querySelector('svg')?.getAttribute('viewBox')?.split(' ')[2];
    resize(inside(element, '.main'), 480);
    await settle(element);
    expect(viewBoxWidth()).toBe('480');
    const panel = store.getDevices().find((d) => d.deviceClass === 'solarpanel')!;
    element.hero = { kind: 'solar', deviceIds: [panel.id], primary: { deviceId: panel.id, capabilityId: 'measure_power' }, timeToGo: null, stats: [] };
    await settle(element);
    expect(element.shadowRoot!.querySelector('svg')).toBeNull();
    resize(inside(element, '.main'), 620);
    element.hero = hero;
    await settle(element);
    expect(viewBoxWidth()).toBe('620');
    // a hero that had nothing to show draws another area; its width is followed too
    element.hero = null;
    await settle(element);
    element.hero = hero;
    await settle(element);
    resize(inside(element, '.main'), 333);
    await settle(element);
    expect(viewBoxWidth()).toBe('333');
  } finally {
    globalThis.ResizeObserver = original;
  }
});

test('the hero has a menu too, and keeps its colour under hero:main', async () => {
  const { HERO_SECTION_ID } = await import('../../../src/dashboard/types');
  expect(HERO_SECTION_ID).toBe('hero:main');
  const { element } = await setup();
  const menu = element.shadowRoot!.querySelector('mh-section-menu')!;
  expect(menu.shadowRoot!.querySelector('button.trigger')!.getAttribute('aria-label')).toBe('Menu van Accu');
  const seeds: { sectionId: string; seed: string | null }[] = [];
  element.addEventListener('section-seed', (e) => seeds.push((e as CustomEvent).detail));
  menu.shadowRoot!.querySelector('mh-menu')!.dispatchEvent(new CustomEvent('select', { detail: { group: 'seed', id: '#a6422a' }, bubbles: true, composed: true }));
  expect(seeds).toEqual([{ sectionId: 'hero:main', seed: '#a6422a' }]);
  element.seed = '#a6422a';
  await settle(element);
  expect(element.hasAttribute('data-own-seed')).toBe(true);
});

test('while editing a tap on the hero opens its settings instead of a device', async () => {
  const fake = camper();
  const element = await mount<MhHero>('mh-hero', { hero: fake.dashboard.hero, ctx: fake.ctx, sectionId: 'hero:d-1', editing: true });
  const opens = record(element, 'open-hero');
  inside(element, '.main').click();
  expect(opens).toEqual([{ sectionId: 'hero:d-1' }]);
  expect(inside(element, '.main').getAttribute('aria-label')).toBe('Accu, blikvanger instellen');
  expect(inside(element, '.head .grip').getAttribute('aria-label')).toBe('Verplaats Accu');
  // the stats are no buttons now, and a tap on one goes to the settings as well
  expect(element.shadowRoot!.querySelector('button.stat')).toBeNull();
  inside(element, '.stat').click();
  expect(opens).toHaveLength(2);
  expect(fake.actions.openDevice).not.toHaveBeenCalled();
  element.editing = false;
  await settle(element);
  inside(element, '.main').click();
  expect(fake.actions.openDevice).toHaveBeenCalledTimes(1);
  expect(opens).toHaveLength(2);
});

test('while tiles are made wider or narrower the hero opens nothing and the keyboard passes it', async () => {
  const fake = camper();
  const element = await mount<MhHero>('mh-hero', { hero: fake.dashboard.hero, ctx: fake.ctx, sectionId: 'hero:d-1', sizing: true });
  const opens = record(element, 'open-hero');
  inside(element, '.main').click();
  for (const stat of element.shadowRoot!.querySelectorAll<HTMLElement>('.stat')) stat.click();
  expect([fake.actions.openDevice.mock.calls.length, opens.length]).toEqual([0, 0]);
  expect(inside(element, '.grid').hasAttribute('inert')).toBe(true);
  element.sizing = false;
  await settle(element);
  expect(inside(element, '.grid').hasAttribute('inert')).toBe(false);
  inside(element, '.main').click();
  expect(fake.actions.openDevice).toHaveBeenCalledTimes(1);
});

test('the colour of a hero is kept under its own section id', async () => {
  const fake = camper();
  const element = await mount<MhHero>('mh-hero', { hero: fake.dashboard.hero, ctx: fake.ctx, sectionId: 'hero:d-1' });
  const seeds = record(element, 'section-seed');
  inside(element, 'mh-section-menu').dispatchEvent(new CustomEvent('select', { detail: { group: 'seed', id: '#a6422a' } }));
  expect(seeds).toEqual([{ sectionId: 'hero:d-1', seed: '#a6422a' }]);
});

test('a value that is a word is told apart from a number, so it stands smaller', async () => {
  const { element, store, flush } = await setup();
  const kinds = () => [...element.shadowRoot!.querySelectorAll('.stat')].map((stat) => [stat.querySelector('b')!.textContent, stat.classList.contains('long')]);
  const stats = () => [...element.shadowRoot!.querySelector('.stats')!.classList].join(' ');
  expect(kinds().map(([, long]) => long)).toEqual([false, false, false, false]);
  const report = async (value: string) => {
    store.apply({ type: 'capability', deviceId: 'device-23', capabilityId: 'ac_input_source', value, at: null });
    flush();
    await settle(element);
  };
  await report('none');
  expect([kinds()[2], stats()]).toEqual([['Off-grid', true], 'stats word label']);
  await report('grid');
  expect([kinds()[2], stats()]).toEqual([['Net', false], 'stats label']);
});

test('a garage door that opens or shuts keeps its size, as the big number and in a box, and so do the boxes', async () => {
  const { garage, lock } = guards;
  const door = { deviceId: garage.id, capabilityId: 'garagedoor_closed' };
  const hero: HeroSpec = { kind: 'own', deviceIds: [garage.id], primary: door, timeToGo: null, stats: [{ role: 'value', ref: door }, { role: 'value', ref: { deviceId: lock.id, capabilityId: 'locked' } }], name: null, line: null };
  const { ctx, store, flush } = fakeContext([garage, lock]);
  const element = await mount<MhHero>('mh-hero', { hero, ctx });
  const report = async (value: boolean | null) => {
    store.apply({ type: 'capability', deviceId: garage.id, capabilityId: 'garagedoor_closed', value, at: null });
    flush();
    await settle(element);
    return ['.number', '.stat', '.stats'].map((which) => { const { classList, textContent } = inside(element, which); return [which === '.stats' ? '' : textContent!.trim(), [...classList].join(' ')]; });
  };
  expect(await report(true)).toEqual([['Dicht', 'number long'], ['DichtGarage', 'stat long'], ['', 'stats words']]);
  expect(await report(false)).toEqual([['Open', 'number long'], ['OpenGarage', 'stat long'], ['', 'stats words']]);
  // a dash is no word
  expect(await report(null)).toEqual([['–', 'number'], ['–Garage', 'stat'], ['', 'stats word']]);
});

test('while tiles are made wider or narrower on a phone the hero has no menu', async () => {
  const { element } = await setup();
  expect(element.shadowRoot!.querySelector('mh-section-menu')).not.toBeNull();
  (element as MhHero & { sizing: boolean }).sizing = true;
  await element.updateComplete;
  expect(element.shadowRoot!.querySelector('mh-section-menu')).toBeNull();
});

/** A hero of the owner, on a battery, and a sensor that only its texts can name. */
async function ownHero(partial: Partial<HeroSpec> = {}) {
  const fake = fakeContext([
    device({ id: 'accu', name: 'Accu', deviceClass: 'battery', caps: [cap('measure_battery', { units: '%', value: 78 }), cap('measure_power', { units: 'W', value: 412 })] }),
    device({ id: 'yard', name: 'Buiten', deviceClass: 'sensor', caps: [cap('measure_temperature', { units: '°C', value: 11.4 })] }),
  ]);
  const hero: HeroSpec = { kind: 'own', deviceIds: ['accu'], primary: { deviceId: 'accu', capabilityId: 'measure_battery' }, timeToGo: null, stats: [], name: 'Boordaccu', line: { deviceId: 'accu', capabilityId: 'measure_power' }, ...partial };
  const listen = vi.spyOn(fake.store, 'subscribeDevice');
  const element = await mount<MhHero>('mh-hero', { hero, ctx: fake.ctx });
  const report = async (deviceId: string, capabilityId: string, value: number) => {
    fake.store.apply({ type: 'capability', deviceId, capabilityId, value, at: null });
    fake.flush();
    await settle(element);
  };
  const line = () => element.shadowRoot!.querySelector('.line');
  return { ...fake, element, report, listen, title: () => inside(element, 'h2').textContent, line };
}
const yard = { out: { deviceId: 'yard' } };

test('the name and the line of a hero are filled in, and what is named after it keeps the plain name', async () => {
  const s = await ownHero({ nameText: { text: 'Accu, buiten {out}', slots: yard }, lineText: { text: '{if value > 50}Ruim genoeg{else}Bijna leeg{end}: {line}' } });
  expect([s.title(), s.line()!.textContent]).toEqual(['Accu, buiten 11,4 °C', 'Ruim genoeg: 412 W']);
  expect(inside(s.element, '.main').getAttribute('aria-label')).toBe('Boordaccu, 78%. Meer over Boordaccu');
  expect(inside(s.element, 'mh-section-menu').getAttribute('label')).toBe('Boordaccu');
  s.element.editing = true;
  await settle(s.element);
  expect(inside(s.element, '.grip').getAttribute('aria-label')).toBe('Verplaats Boordaccu');
  expect(inside(s.element, '.main').getAttribute('aria-label')).not.toContain('buiten');
});

test('only a hero with values in its name or its line has a most of lines, for a value can be of any length', async () => {
  const filled = async (partial: Partial<HeroSpec>) => (await ownHero(partial)).element.hasAttribute('filled');
  expect([await filled({}), await filled({ nameText: { text: '{value}' } }), await filled({ lineText: { text: '{line}' } })]).toEqual([false, true, true]);
});

test('a hero follows its big number and the devices of its texts', async () => {
  const s = await ownHero({ nameText: { text: 'Buiten {out}', slots: yard }, lineText: { text: 'Nog {value}' } });
  await s.report('yard', 'measure_temperature', 9);
  await s.report('accu', 'measure_battery', 40);
  expect([s.title(), s.line()!.textContent]).toEqual(['Buiten 9 °C', 'Nog 40%']);
});

test('a line with values is read out with the number; an ordinary line leaves the page as it was', async () => {
  const s = await ownHero({ lineText: { text: 'Nu {line}' } });
  expect(inside(s.element, '.main').getAttribute('aria-describedby')).toBe('hero-line');
  expect(s.element.shadowRoot!.getElementById('hero-line')!.textContent).toBe('Nu 412 W');
  const plain = await ownHero();
  expect(plain.line()!.outerHTML.replace(/<!--.*?-->/g, '')).toBe('<p class="line">412 W</p>');
  expect(inside(plain.element, '.main').getAttributeNames()).toEqual(['class', 'aria-label']);
});

test('a hero without a text of its own listens to nothing more than it reads', async () => {
  // once as it comes on the page and once as it is drawn
  expect((await ownHero()).listen.mock.calls.map(([id]) => id)).toEqual(['accu', 'accu']);
});

test('a line that says nothing now is not there; a name that says nothing is the plain one', async () => {
  const s = await ownHero({ nameText: { text: '{if value < 20}Bijna leeg{end}' }, lineText: { text: '{if value < 20}Zuinig aan{end}' } });
  expect([s.title(), s.line(), inside(s.element, '.main').hasAttribute('aria-describedby')]).toEqual(['Boordaccu', null, false]);
  await s.report('accu', 'measure_battery', 12);
  expect([s.title(), s.line()!.textContent]).toEqual(['Bijna leeg', 'Zuinig aan']);
});

test('a text of a hero that cannot be read gives the plain name and the usual line', async () => {
  const s = await ownHero({ nameText: { text: '{value' }, lineText: { text: '{if' } });
  expect([s.title(), s.line()!.textContent]).toEqual(['Boordaccu', '412 W']);
});

test('a hero that tells the time goes on with the minute', async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(2026, 10, 24, 11, 8, 30));
    const s = await ownHero({ lineText: { text: 'Om {time}: {value}' } });
    expect(s.line()!.textContent).toBe('Om 11:08: 78%');
    vi.advanceTimersByTime(30_000);
    await settle(s.element);
    expect(s.line()!.textContent).toBe('Om 11:09: 78%');
  } finally { vi.useRealTimers(); }
});

test('a hero nothing is changed of has no menu and opens its devices as ever', async () => {
  const fake = camper();
  const element = await mount<MhHero>('mh-hero', { hero: fake.dashboard.hero, ctx: fake.ctx, fixed: true });
  expect(element.shadowRoot!.querySelector('mh-section-menu')).toBeNull();
  inside(element, '.main').click();
  expect(fake.actions.openDevice).toHaveBeenCalled();
});

const battery = { deviceId: 'accu', capabilityId: 'measure_battery' };
const power = { deviceId: 'accu', capabilityId: 'measure_power' };
/** Every way a hero can stand on the page, by name: what of it differs, and what it is given. */
const STANDS: readonly (readonly [name: string, partial: Partial<HeroSpec> | null, props?: Record<string, unknown>])[] = [
  ['by itself', {}],
  ['with boxes', { stats: [{ role: 'value', ref: power }, { role: 'value', ref: { deviceId: 'yard', capabilityId: 'measure_temperature' } }, { role: 'net' }], net: { solar: power, consumption: power } }],
  ['with values in its name and its line', { nameText: { text: 'Accu, buiten {out}', slots: yard }, lineText: { text: 'Nu {line}' } }],
  ['without a line', { line: null }],
  ['a number that is no share', { primary: power, line: null }],
  ['with a colour of its own', {}, { seed: '#3a5ba9' }],
  ['in a window', {}, { fixed: true }],
  ['its tiles made wider', { stats: [{ role: 'value', ref: power }] }, { sizing: true }],
  ['editing', { stats: [{ role: 'value', ref: power }] }, { editing: true }],
  ['editing, with nothing to show', null, { editing: true }],
];

test('without own CSS a hero is built as it always was', async () => {
  const lines: string[] = [];
  for (const [name, partial, props] of STANDS) {
    const { element } = await ownHero(partial ?? {});
    Object.assign(element, partial ? {} : { hero: null }, props);
    await settle(element);
    lines.push(`${name}: ${structure(element)}`);
  }
  const { hero, element } = await setup();
  lines.push(`of the house: ${structure(element)}`);
  Object.assign(element, { chart: 'battery', sources: [{ log: 'b', kind: 'device', type: 'number', ...hero.primary }] });
  await settle(element);
  lines.push(`with a chart: ${structure(element)}`);
  // the file beside this test holds what stands on every dashboard now: when it differs, the code changed that; do not write it anew
  await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('fixtures/plain-hero.snap.txt');
});

// ----- what own CSS draws -----

/** What own CSS of version 2 frees; by itself the inside of the hero. */
const freeing = (places: Partial<FreePlaces> = { hero: true }, extra: Partial<BoxContext> = {}): BoxContext => ({ ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, ...places }, ...extra });
/** The same hero twice: as own CSS draws it, and as it always was. */
async function bothHeroes(partial: Partial<HeroSpec> | null = {}, props: Record<string, unknown> = {}) {
  const [free, plain] = [await ownHero(partial ?? {}), await ownHero(partial ?? {})];
  for (const { element } of [free, plain]) Object.assign(element, partial ? {} : { hero: null }, props);
  free.element.ctx = { ...free.ctx, box: freeing() };
  await settle(free.element);
  await settle(plain.element);
  return { ...free, plain: plain.element };
}
const partsOf = (element: Element): string[] => (element.getAttribute('part') ?? '').split(' ').filter(Boolean);
const cssOf = (element: MhHero) => (element.constructor as unknown as { styles: { cssText?: string }[] }).styles.map((s) => s.cssText ?? '').join('\n');
const boxes: HeroSpec['stats'] = [{ role: 'value', ref: power }, { role: 'value', ref: { deviceId: 'yard', capabilityId: 'measure_temperature' } }, { role: 'net' }];
const withBoxes: Partial<HeroSpec> = { stats: boxes, net: { solar: power, consumption: power } };

test('a free hero: under everything its inside, with a backdrop, its name, its number and its line', async () => {
  const { element, plain } = await bothHeroes({ ...withBoxes, nameText: { text: 'Accu, buiten {out}', slots: yard } });
  const [first, ...rest] = inside(element, 'section').children;
  expect([first!.className, first!.getAttribute('aria-hidden'), partsOf(first!)]).toEqual(['outer', 'true', ['hero-inside', 'free']]);
  expect(rest.map((child) => child.className)).toEqual(['head', 'grid']);
  const drawn = [...first!.querySelectorAll('[part]')];
  expect(drawn.map((part) => [partsOf(part)[0], part.textContent!.trim()])).toEqual([['hero-backdrop', ''], ['hero-title', 'Accu, buiten 11,4 °C'], ['hero-number', '78%'], ['hero-unit', '%'], ['hero-line', '']]);
  for (const part of drawn) expect(partsOf(part).slice(1)).toEqual(['free']);
  // its icon goes where its name goes; the line under the number has no name of its own
  expect(inside(element, '[part~="hero-title"] > mh-icon').getAttribute('name')).toBe(inside(plain, '.head > mh-icon').getAttribute('name'));
  expect([...first!.querySelectorAll('.line')].map((line) => [line.textContent, line.getAttribute('part')])).toEqual([['412 W', null]]);
  // nothing that is touched is in it, and what own CSS sets on it is grown from the same size of letters
  expect(first!.querySelector('button, mh-section-menu, [part~="hero-stat"]')).toBeNull();
  expect(cssOf(element)).toMatch(/\.sized\s*\{[^}]*display: contents;/);
});

test('one button lies over all of the number, called what it always was called', async () => {
  const { element, plain, actions } = await bothHeroes({ lineText: { text: 'Nu {line}' } });
  const said = (hero: Element) => Object.fromEntries([...inside(hero, '.main').attributes].map(({ name, value }) => [name, value]));
  expect(said(element)).toEqual(said(plain));
  expect(element.shadowRoot!.querySelectorAll('.grid button')).toHaveLength(1);
  // what describes it is there for who does not see the screen, once
  expect(element.shadowRoot!.querySelectorAll('#hero-line')).toHaveLength(1);
  expect(inside(element, '#hero-line').closest('.main')!.textContent).toContain('Nu 412 W');
  inside(element, '.main').click();
  expect(actions.openDevice).toHaveBeenLastCalledWith('accu');
  expect(cssOf(element)).toMatch(/\.free \.main\s*\{[^}]*position: relative;[^}]*z-index: var\(--layer-box-hit\)/);
  // unseen, and still what a finger finds: large letters reach a little past their button
  expect(cssOf(element)).toMatch(/\.free \.main > \*\s*\{[^}]*opacity: 0;/);
});

test('what own CSS draws is all that is new: the heading, the button and the boxes are those of the plain hero', async () => {
  for (const [name, partial, props] of STANDS) {
    const { element, plain } = await bothHeroes(partial, props);
    const drawn = element.shadowRoot!.querySelectorAll('.outer');
    // without anything to show there is nothing to draw another way
    expect(drawn.length, name).toBe(partial ? 1 : 0);
    for (const layer of drawn) layer.remove();
    for (const marked of element.shadowRoot!.querySelectorAll('.free')) marked.removeAttribute('class');
    // the boxes stand over a copy that keeps their place
    const place = element.shadowRoot!.querySelector('.place');
    expect(place !== null, name).toBe(plain.shadowRoot!.querySelector('.stats') !== null);
    place?.replaceWith(place.querySelector('.held > .stats')!);
    for (const box of element.shadowRoot!.querySelectorAll('.stat')) box.setAttribute('part', 'hero-stat');
    // the wave that is unseen does not move
    const built = structure(plain);
    expect(structure(element), name).toBe(built.replace(/<svg[^>]* part="hero-line"[\s\S]*?<\/svg>/, '<svg aria-hidden="true" part="hero-line"></svg>'));
  }
});

test('the boxes are buttons over the inside; what keeps their place is there for nobody', async () => {
  const { element, plain, actions } = await bothHeroes(withBoxes);
  const [copy, held] = inside(element, '.place').children as unknown as [HTMLElement, HTMLElement];
  expect([copy!.className.includes('stats'), copy!.hasAttribute('inert'), copy!.getAttribute('aria-hidden')]).toEqual([true, true, 'true']);
  // it has the names it always had, so what makes a box larger makes its place larger
  expect([...copy!.children].map(partsOf)).toEqual([['hero-stat'], ['hero-stat'], ['hero-stat']]);
  const stats = [...held!.querySelectorAll('.stat')];
  expect(stats.map((stat) => [stat.localName, partsOf(stat)])).toEqual([['button', ['hero-stat', 'free']], ['button', ['hero-stat', 'free']], ['div', ['hero-stat', 'free']]]);
  expect(stats.map((stat) => stat.textContent)).toEqual([...plain.shadowRoot!.querySelectorAll('.stat')].map((stat) => stat.textContent));
  (stats[1] as HTMLElement).click();
  expect(actions.openDevice).toHaveBeenLastCalledWith('yard');
  const css = cssOf(element);
  expect(css).toMatch(/\.held\s*\{[^}]*contain: size;/);
  expect(css).toMatch(/\.held \.stat\s*\{[^}]*z-index: var\(--layer-box-controls\)/);
});

test('a hero that says whether something is locked is the plain one; one that says it in a box is not', async () => {
  const lock = { deviceId: guards.lock.id, capabilityId: 'locked' };
  const hero: HeroSpec = { kind: 'own', deviceIds: ['accu'], primary: battery, timeToGo: null, stats: [{ role: 'value', ref: lock }], name: 'Boordaccu', line: null };
  const fake = fakeContext([guards.lock, device({ id: 'accu', name: 'Accu', deviceClass: 'battery', caps: [cap('measure_battery', { units: '%', value: 78 })] })]);
  const slots = { lock: { deviceId: guards.lock.id } };
  for (const [partial, free] of [
    [{}, true], [{ primary: lock }, false], [{ line: lock }, false], [{ nameText: { text: 'Deur {lock}', slots } }, false], [{ lineText: { text: '{if lock.locked}Dicht{end}', slots } }, false],
  ] as [Partial<HeroSpec>, boolean][]) {
    const shown = async (box: typeof PLAIN_BOX) => mount<MhHero>('mh-hero', { hero: { ...hero, ...partial }, ctx: { ...fake.ctx, box } });
    const [element, plain] = [await shown(freeing()), await shown(PLAIN_BOX)];
    expect(element.shadowRoot!.querySelector('.outer') !== null, JSON.stringify(partial)).toBe(free);
    if (!free) expect(structure(element)).toBe(structure(plain));
  }
});

test('its parts say that it has a colour of its own; own CSS that draws only tiles or sections leaves a hero as it is', async () => {
  const { element, ctx } = await bothHeroes(withBoxes, { seed: '#3a5ba9' });
  expect(partsOf(inside(element, 'section'))).toEqual(['hero', 'own-colour']);
  for (const part of element.shadowRoot!.querySelectorAll('.outer, .outer [part], .held [part]')) expect(partsOf(part).slice(1)).toEqual(['own-colour', 'free']);
  element.ctx = { ...ctx, box: freeing({ tile: 'all', section: true, page: true, rest: true, popup: true }) };
  await settle(element);
  expect(element.shadowRoot!.querySelector('.outer, .free, .place')).toBeNull();
});

test('a screen reader hears its heading; the button it had the focus on is the same one when own CSS starts to draw it', async () => {
  const s = await ownHero(withBoxes);
  const kept = () => ['h2', 'mh-section-menu', '.main'].map((which) => inside(s.element, which));
  const before = kept();
  inside(s.element, '.main').focus();
  s.element.ctx = { ...s.ctx, box: freeing() };
  await settle(s.element);
  expect(kept()).toEqual(before);
  expect(s.element.shadowRoot!.activeElement).toBe(before[2]);
  expect([inside(s.element, 'h2').textContent, inside(s.element, 'h2').closest('[aria-hidden], [inert]'), inside(s.element, 'section').getAttribute('aria-labelledby')]).toEqual(['Boordaccu', null, 'hero-title']);
  expect(cssOf(s.element)).toMatch(/\.free > \.head > :is\(mh-icon, h2\)\s*\{\s*opacity: 0;/);
});

test('the inside follows the boxes: where those are higher than the number, that stands as low as the plain one', async () => {
  const observers: { callback: ResizeObserverCallback; targets: Set<Element> }[] = [];
  vi.stubGlobal('ResizeObserver', class {
    private readonly own: (typeof observers)[number];
    constructor(callback: ResizeObserverCallback) { observers.push(this.own = { callback, targets: new Set() }); }
    observe(target: Element) { this.own.targets.add(target); }
    disconnect() { this.own.targets.clear(); }
  });
  try {
    const { element, ctx } = await bothHeroes(withBoxes);
    const [main, grid, section] = ['.main', '.grid', 'section'].map((which) => inside(element, which)) as [HTMLElement, HTMLElement, HTMLElement];
    const wave = () => inside(element, '.outer > svg');
    const at = (own: HTMLElement, top: number) => Object.defineProperty(own, 'offsetTop', { configurable: true, value: top });
    const tell = (...told: [Element, number][]) => { for (const { callback, targets } of observers) if (told.every(([target]) => targets.has(target))) callback(told.map(([target, width]) => ({ target, contentRect: { width } }) as unknown as ResizeObserverEntry), {} as ResizeObserver); };
    at(grid, 60);
    at(main, 96);
    tell([grid, 900], [main, 480], [wave(), 480]);
    await settle(element);
    expect(section.style.getPropertyValue('--_rise')).toBe('36px');
    expect(wave().getAttribute('viewBox')).toBe('0 0 480 20');
    at(main, 60);
    // the wave is as wide as own CSS makes it, whatever the button is
    tell([main, 500], [wave(), 860]);
    await settle(element);
    expect([section.style.getPropertyValue('--_rise'), wave().getAttribute('viewBox')]).toEqual(['0px', '0 0 860 20']);
    at(main, 96);
    tell([grid, 900]);
    element.ctx = { ...ctx, box: PLAIN_BOX };
    await settle(element);
    expect(section.getAttribute('style') ?? '').toBe('');
    expect(cssOf(element)).toMatch(/\.outer\s*\{[^}]*grid-template-rows: auto var\(--_rise, 0px\)/);
  } finally { vi.unstubAllGlobals(); }
});

test('a number too long for the letters that own CSS gives it is as much smaller as it takes to end before the boxes beside it', async () => {
  const observers: ResizeObserverCallback[] = [];
  vi.stubGlobal('ResizeObserver', class { constructor(callback: ResizeObserverCallback) { observers.push(callback); } observe() {} disconnect() {} });
  try {
    const { element } = await bothHeroes(withBoxes);
    const number = inside(element, '.outer > .number');
    const at: { number: DOMRect; boxes: DOMRect[] } = { number: new DOMRect(20, 60, 500, 100), boxes: [] };
    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockImplementation(() => at.number);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.matches('.outer')) return new DOMRect(0, 0, 700, 300);
      return this.matches('.held .stat') ? at.boxes[[...this.parentElement!.children].indexOf(this)]! : new DOMRect(0, 0, 0, 0);
    });
    const fit = (boxes: DOMRect[], own = new DOMRect(20, 60, 500, 100)): string => {
      Object.assign(at, { boxes, number: own });
      for (const told of observers) told([], {} as ResizeObserver);
      return number.style.getPropertyValue('--_fit');
    };
    const row = (left: number, top: number) => [0, 1, 2].map((place) => new DOMRect(left + 100 * place, top, 90, 80));
    // 12 clear of the first of them
    expect(fit(row(432, 70))).toBe('0.8');
    expect(fit(row(540, 70))).toBe('');
    // on a phone they are under it
    expect(fit(row(20, 150))).toBe('');
    // and it never goes out of the hero
    expect(Number(fit(row(20, 250), new DOMRect(20, 60, 1000, 100)))).toBeCloseTo(0.668, 3);
    expect(cssOf(element)).toMatch(/\.outer > \.number\s*\{[^}]*zoom: var\(--_fit, 1\)/);
  } finally { vi.unstubAllGlobals(); vi.restoreAllMocks(); }
});

test('what is over the inside: the number to tap, then the boxes, the button and the grip, and nothing of it over the next section', async () => {
  const css = cssOf((await bothHeroes()).element);
  expect(css).toMatch(/section\.free\s*\{[^}]*position: relative;[^}]*isolation: isolate;/);
  expect(css).toMatch(/\.free > \.head > :is\(\.grip, mh-section-menu\)\s*\{[^}]*z-index: var\(--layer-box-controls\)/);
  expect(css).toMatch(/\.free > mh-hero-chart\s*\{[^}]*position: relative;[^}]*z-index: var\(--layer-box-hit\)/);
  // a box can be put anywhere in it; the open menu reaches past it
  expect(css).toMatch(/:host\(:not\(\[menu-open\]\)\) section\.free\s*\{[^}]*overflow: clip;/);
  // a finger gets no blue square on it, but the shade of what is pressed
  expect(css).toMatch(/\.free \.main\s*\{[^}]*-webkit-tap-highlight-color: transparent/);
  expect(css).toMatch(/\.free \.main:active\s*\{[^}]*var\(--state-pressed\)/);
});

// ----- how it comes out -----

type Place = [left: number, top: number, width: number, height: number];
/** Where the plain drawing has its three boxes, in a hero of 600 by 240: beside the number, two in a row. */
const PLAIN: readonly Place[] = [[320, 60, 126, 72], [454, 60, 126, 72], [320, 140, 126, 72]];
/** The button of its menu, smaller than what a finger needs. */
const MENU: Place = [548, 12, 40, 40];
/** A screen where all of that stands there, and what own CSS moves where the test says. Pictures come when they are asked for. */
function screen() {
  const own: { box: Place; stats: Place[] } = { box: [0, 0, 600, 240], stats: [...PLAIN] };
  const placeOf = (element: Element): Place => {
    if (element.matches('section, .outer, .backdrop')) return own.box;
    if (element.matches('.trigger')) return MENU;
    if (element.matches('.stat')) return (element.closest('.held') ? own.stats : PLAIN)[[...element.parentElement!.children].indexOf(element)]!;
    if (element.matches('.stats')) return [320, 60, 260, own.stats.reduce((all, [, , , height]) => all + height, 0)];
    return element.matches('.title, .number, .unit, .line') ? [20, 20, 200, 40] : [0, 0, 0, 0];
  };
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [left, top, width, height] = placeOf(this);
    return { left, top, width, height, right: left + width, bottom: top + height } as DOMRect;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return placeOf(this)[2]; });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return placeOf(this)[3]; });
  const frames = new Map<number, FrameRequestCallback>();
  let last = 0;
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => { last += 1; frames.set(last, run); return last; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
  const observers: { told: ResizeObserverCallback; seen: Set<Element> }[] = [];
  vi.stubGlobal('ResizeObserver', class {
    private one: { told: ResizeObserverCallback; seen: Set<Element> };
    constructor(told: ResizeObserverCallback) { this.one = { told, seen: new Set() }; observers.push(this.one); }
    observe(target: Element) { this.one.seen.add(target); }
    unobserve(target: Element) { this.one.seen.delete(target); }
    disconnect() { this.one.seen.clear(); }
  });
  return {
    own, frames,
    frame: (): void => { const now = [...frames.values()]; frames.clear(); for (const run of now) run(0); },
    watched: (): string[] => observers.flatMap(({ seen }) => [...seen]).map((element) => element.className || element.localName),
    resized: (target: Element): void => { for (const { told, seen } of observers) if (seen.has(target)) told([], {} as ResizeObserver); },
  };
}
const turns = async (): Promise<void> => { for (let turn = 0; turn < 5; turn += 1) await Promise.resolve(); };
/** What was told, without the key it was told under. */
const told = (report: ReturnType<typeof vi.fn>): unknown[] => report.mock.calls.map(([, kind, found]) => `${kind as string} ${found as string}`);
/** A hero with three boxes, of which the last opens nothing. */
async function heroWith(box: BoxContext, props: Record<string, unknown> = {}, partial: Partial<HeroSpec> = withBoxes): Promise<Awaited<ReturnType<typeof ownHero>>> {
  const own = await ownHero(partial);
  Object.assign(own.element, props, { ctx: { ...own.ctx, box } });
  await settle(own.element);
  return own;
}
const isFree = (element: Element): boolean => element.shadowRoot!.querySelector('.outer') !== null;

describe('a hero that own CSS draws measures itself', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  test('in the picture after it was drawn, and tells it once for all that are like it', async () => {
    const { frame } = screen();
    const report = vi.fn();
    const { element } = await heroWith(freeing({ hero: true }, { report }));
    expect(report).not.toHaveBeenCalled();
    frame();
    expect(told(report)).toEqual(['hero ok']);
    expect((report.mock.calls[0]![0] as string).split(' ')).toEqual(['text', 'comfortable', 'hero', expect.any(String)]);
    await heroWith(freeing({ hero: true }, { report }));
    element.requestUpdate();
    await settle(element);
    frame();
    expect(report).toHaveBeenCalledTimes(1);
    // one with other boxes is another one
    await heroWith(freeing({ hero: true }, { report }), {}, { stats: boxes.slice(0, 1) });
    frame();
    expect(told(report)).toEqual(['hero ok', 'hero ok']);
    // and so is one on a phone, or where everything stands closer together
    for (const density of ['phone', 'compact']) {
      await heroWith(freeing({ hero: true }, { report }), { density });
      frame();
    }
    expect(report.mock.calls.map(([key]) => (key as string).split(' ')[1])).toEqual(['comfortable', 'comfortable', 'phone', 'compact']);
  });

  test('a box of 47 wide, half out of the hero, over another one or over the button of the menu is told', async () => {
    const { own, frame } = screen();
    const found = async (at: number, place: Place): Promise<unknown> => {
      own.stats = PLAIN.map((plain, which) => (which === at ? place : plain));
      const report = vi.fn();
      const { element } = await heroWith(freeing({ hero: true }, { report }));
      frame();
      element.remove();
      return told(report);
    };
    expect(await found(0, [320, 60, 48, 48])).toEqual(['hero ok']);
    expect(await found(0, [320, 60, 47, 72])).toEqual(['hero small']);
    expect(await found(0, [320, 60, 126, 47])).toEqual(['hero small']);
    expect(await found(0, [-63, 60, 126, 72])).toEqual(['hero outside']);
    expect(await found(1, [454, 210, 126, 72])).toEqual(['hero outside']);
    expect(await found(1, [420, 60, 126, 72])).toEqual(['hero over-control']);
    expect(await found(1, [460, 0, 126, 72])).toEqual(['hero over-control']);
    // one that opens nothing lies over the others as well, and out of the hero while its menu is open
    expect(await found(2, [330, 70, 126, 72])).toEqual(['hero over-control']);
    expect(await found(2, [560, 140, 126, 72])).toEqual(['hero outside']);
  });

  test('again in other colours, and when it or its boxes get another size', async () => {
    const { own, frame, resized } = screen();
    const report = vi.fn();
    const { element, ctx } = await heroWith(freeing({ hero: true }, { report, house: false }));
    frame();
    const paint = (text: string): void => {
      inside(element, `.outer ${text}`).style.setProperty('color', 'rgb(0, 0, 0)');
      inside(element, '.outer > .backdrop').style.setProperty('background-color', 'rgb(10, 10, 10)');
    };
    paint('.title');
    document.documentElement.style.setProperty('--section-hero-bg', '#0a0a0a');
    await turns();
    frame();
    expect(told(report)).toEqual(['hero ok', 'hero unreadable']);
    document.documentElement.removeAttribute('style');
    for (const which of ['.title', '.backdrop']) inside(element, `.outer ${which}`).removeAttribute('style');
    await turns();

    for (const which of ['section', '.held > .stats']) {
      const next = vi.fn();
      own.stats = [...PLAIN];
      own.box = [0, 0, 600, 240];
      element.ctx = { ...ctx, box: freeing({ hero: true }, { report: next }) };
      await settle(element);
      frame();
      // in a narrower one a box goes elsewhere, as large as it was
      if (which === 'section') [own.box, own.stats[1]] = [[0, 0, 590, 240], [500, 60, 126, 72]];
      else own.stats[2] = [320, 140, 40, 90];
      resized(inside(element, which));
      frame();
      expect(told(next), which).toEqual(['hero ok', which === 'section' ? 'hero outside' : 'hero small']);
    }
  });

  test('its name and its line have to be read, its number is only warned of', async () => {
    const { frame } = screen();
    for (const [text, found] of [['.title', 'unreadable'], ['.line', 'unreadable'], ['.number', 'low'], ['.unit', 'low']] as const) {
      const report = vi.fn();
      const { element } = await heroWith(freeing({ hero: true }, { report, house: false }));
      inside(element, `.outer ${text}`).style.setProperty('color', 'rgb(0, 0, 0)');
      inside(element, '.outer > .backdrop').style.setProperty('background-color', 'rgb(10, 10, 10)');
      for (const other of ['.title', '.line', '.number', '.unit']) if (other !== text) inside(element, `.outer ${other}`).style.setProperty('color', 'rgb(255, 255, 255)');
      frame();
      expect(told(report), text).toEqual([`hero ${found}`]);
      element.remove();
    }
  });

  test('where that went wrong it is the plain one, from its first drawing on', async () => {
    const { own, frame, frames, watched } = screen();
    own.stats[0] = [320, 60, 47, 72];
    const report = vi.fn();
    const { element, ctx } = await heroWith(freeing({ hero: true }, { report }));
    expect(isFree(element)).toBe(true);
    frame();
    const fell = new Set([report.mock.calls[0]![0] as string]);
    element.ctx = { ...ctx, box: freeing({ hero: true }, { report, fell }) };
    await settle(element);
    expect([isFree(element), watched(), frames.size]).toEqual([false, ['main'], 0]);
    element.remove();
    const fresh = await mount<MhHero>('mh-hero', { hero: element.hero, ctx: element.ctx });
    expect([isFree(fresh), frames.size]).toEqual([false, 0]);
    fresh.remove();
    // one with fewer boxes, a colour of its own or in a window may be fine, and other CSS begins anew
    const like = async (box: Partial<BoxContext>, props: Record<string, unknown> = {}, partial?: Partial<HeroSpec>): Promise<boolean> => {
      const { element: other } = await heroWith(freeing({ hero: true }, { report, fell, ...box }), props, partial);
      other.remove();
      return isFree(other);
    };
    expect(await like({})).toBe(false);
    expect(await like({ cssKey: 'other' })).toBe(true);
    expect(await like({}, {}, { stats: boxes.slice(0, 1) })).toBe(true);
    expect(await like({}, { seed: '#3a5ba9' })).toBe(true);
    expect(await like({}, { fixed: true })).toBe(true);
    expect(await like({}, { place: { column: 'left', first: true, last: true, flow: { columns: 3, span: 2 } } })).toBe(true);
  });

  test('where that went wrong only with everything closer together, it is drawn again once that is over', async () => {
    const { own, frame } = screen();
    const report = vi.fn();
    const { element, ctx } = await heroWith(freeing({ hero: true }, { report }), { density: 'compact' });
    own.stats[0] = [320, 60, 47, 72];
    frame();
    expect(told(report)).toEqual(['hero small']);
    element.ctx = { ...ctx, box: freeing({ hero: true }, { report, fell: new Set([report.mock.calls[0]![0] as string]) }) };
    await settle(element);
    expect(isFree(element)).toBe(false);
    own.stats = [...PLAIN];
    element.density = 'comfortable';
    await settle(element);
    expect(isFree(element)).toBe(true);
    frame();
    expect(told(report)).toEqual(['hero small', 'hero ok']);
    element.density = 'compact';
    await settle(element);
    expect(isFree(element)).toBe(false);
  });

  test('a plain one never does: not one that own CSS leaves alone, one that says a real state, nor while it is arranged', async () => {
    const { frame, frames, watched } = screen();
    const report = vi.fn();
    const quiet = async (box: BoxContext, props: Record<string, unknown> = {}): Promise<void> => {
      const { element } = await heroWith(box, props);
      expect([watched().filter((name) => name === 'free' || name.startsWith('stats')), frames.size]).toEqual([[], 0]);
      frame();
      element.remove();
    };
    await quiet(PLAIN_BOX);
    await quiet(freeing({ tile: 'all', section: true }, { report }));
    await quiet(freeing({ hero: true }, { report }), { hero: null, editing: true });
    await quiet(freeing({ hero: true }, { report }), { editing: true });
    await quiet(freeing({ hero: true }, { report }), { sizing: true });
    const lock = { deviceId: guards.lock.id, capabilityId: 'locked' };
    const fake = fakeContext([guards.lock]);
    const locked: HeroSpec = { kind: 'own', deviceIds: [guards.lock.id], primary: lock, timeToGo: null, stats: [], name: 'Deur', line: null };
    const real = await mount<MhHero>('mh-hero', { hero: locked, ctx: { ...fake.ctx, box: freeing({ hero: true }, { report }) } });
    expect([watched(), frames.size]).toEqual([['main'], 0]);
    real.remove();
    expect(report).not.toHaveBeenCalled();
  });

  test('off the page nothing of it is watched or waited for, and back on it that begins anew', async () => {
    const { frame, frames, watched } = screen();
    const report = vi.fn();
    const { element } = await heroWith(freeing({ hero: true }, { report }));
    expect(watched()).toEqual(expect.arrayContaining(['free', expect.stringContaining('stats')]));
    expect(frames.size).toBe(1);
    element.remove();
    expect([watched(), frames.size]).toEqual([[], 0]);
    // drawn once more while it is away
    element.requestUpdate();
    await settle(element);
    expect(frames.size).toBe(0);
    expect(watched().filter((name) => name === 'free')).toEqual([]);
    document.body.append(element);
    frame();
    expect(told(report)).toEqual(['hero ok']);
    // own CSS went while it was away
    element.remove();
    const { box: _gone, ...ctx } = element.ctx;
    element.ctx = ctx;
    document.body.append(element);
    expect(frames.size).toBe(0);
    await settle(element);
    expect([watched(), frames.size]).toEqual([['main'], 0]);
  });
});

test('the line around the box of the hero is only there when it is asked for', async () => {
  const { element, ctx } = await ownHero({});
  const shown = async (box: BoxContext) => { element.ctx = { ...ctx, box }; await settle(element); return element.hasAttribute('boxes'); };
  expect([element.hasAttribute('boxes'), await shown({ ...PLAIN_BOX, boxes: true }), await shown(freeing({ hero: true }, { boxes: true })), await shown(freeing())]).toEqual([false, true, true, false]);
  expect(cssOf(element)).toMatch(/:host\(\[boxes\]\) section \{ outline: var\(--box-outline-width\) dashed var\(--box-outline-color\) !important; \}/);
});
