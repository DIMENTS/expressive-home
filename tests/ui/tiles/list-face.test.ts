// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import { createTranslate } from '../../../src/i18n';
import { generateDashboard } from '../../../src/dashboard/generate';
import { HOLD_MS } from '../../../src/smart/clock';
import type { ShownDensity } from '../../../src/theme/types';
import type { DashboardStatus, UiContext } from '../../../src/ui/app/context';
import { findPopup } from '../../../src/ui/model/popup-view';
import '../../../src/ui/parts/float-menu';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MhMenu } from '../../../src/ui/parts/menu';
import { LONG_PRESS_MS } from '../../../src/ui/parts/long-press';
import '../../../src/ui/parts/sheet';
import '../../../src/ui/screens/popup-screen';
import { POPUP_CLOSE_MS, type MhPopupScreen } from '../../../src/ui/screens/popup-screen';
import type { MhListFace } from '../../../src/ui/tiles/list-face';
import type { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import { FRESH_MS, rowKey } from '../../../src/widgets/list';
import type { StoreOp } from '../../../src/widgets/stores';
import { cap, device } from '../../helpers/build';
import { fakeLists, fakeStore, fakeStores, listSpec, LONG_AGO, type FakeStore, type Line } from '../../helpers/fake-stores';
import '../../helpers/shadow-focus';
import { deepAll } from '../../helpers/deep';
import { board, hubLayout, overview, ownSection } from '../../helpers/layout';
import { listTile, OTHER_STORE } from '../../helpers/lists';
import { inside, mount } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

/** Everything asked to be looked at, with what tells whether it is in view; in view at once unless a test says otherwise. */
const sights: { target: Element | null; tell(seen: boolean): void }[] = [];
let inView = true;
class Sight {
  private readonly own = { target: null as Element | null, tell: (seen: boolean) => { this.told([{ isIntersecting: seen }]); } };
  constructor(private readonly told: (entries: { isIntersecting: boolean }[]) => void) { sights.push(this.own); }
  observe(target: Element): void { this.own.target = target; if (inView) queueMicrotask(() => { if (this.own.target) this.told([{ isIntersecting: true }]); }); }
  disconnect(): void { this.own.target = null; }
}

/** How high each part is, as the browser would lay it out; what is not named here is no part of the count. */
const HIGH: Record<string, number> = { head: 48, add: 48, item: 48, offer: 48, more: 48, checked: 49, foot: 17, say: 40, revive: 48 };
let room = 0;
beforeEach(() => {
  // also the clock that measures how long looking through a list takes: on a busy computer it would now and then be long
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance', 'requestAnimationFrame'] });
  vi.setSystemTime(new Date('2026-12-21T19:08:00Z'));
  sights.length = 0;
  inView = true;
  vi.stubGlobal('IntersectionObserver', Sight);
  room = 0;
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: HTMLElement) {
    if (this.classList.contains('rows') || this.classList.contains('offers')) return [...this.children].reduce((sum, row) => sum + (row as HTMLElement).offsetHeight, 0) / (this.classList.contains('two') ? 2 : 1);
    return [...this.classList].reduce((high, name) => HIGH[name] ?? high, 0);
  } });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get(this: HTMLElement) { return this.localName === 'mh-list-face' ? room : 0; } });
});
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const name of ['offsetHeight', 'clientHeight']) Reflect.deleteProperty(HTMLElement.prototype, name);
});

interface How { spec?: WidgetTileSpec; density?: ShownDensity; editing?: boolean; panel?: boolean; status?: Partial<DashboardStatus>; store?: FakeStore; safe?: boolean; lang?: 'nl' | 'en' }

async function setup(lines: (string | Line)[], { spec = listSpec(), density = 'comfortable', editing = false, panel = false, status = {}, store = fakeStore(), safe = false, lang = 'nl' }: How = {}) {
  store.lines(...lines);
  const fake = fakeContext([device({ id: 'air', name: 'Lucht', deviceClass: 'sensor', caps: [cap('measure_co2', { value: 1200 })] })], status);
  const lists = fakeLists();
  const stores = fakeStores(store);
  Object.assign(fake.ctx, { t: createTranslate(lang) });
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, stores: stores.client, lists: lists.access, safe: () => safe };
  const heights: { px: number; inside?: boolean }[] = [];
  const tile = createTile(spec, fake.ctx, density) as MhWidgetTile;
  Object.assign(tile, { editing, panel });
  tile.addEventListener('widget-height', (event) => { heights.push((event as CustomEvent<{ px: number; inside?: boolean }>).detail); });
  document.body.append(tile);
  await tile.updateComplete;
  const face = tile.shadowRoot!.querySelector<MhListFace>('mh-list-face')!;
  const settle = async () => { for (let i = 0; i < 4; i += 1) { await vi.advanceTimersByTimeAsync(0); await tile.updateComplete; await face?.updateComplete; } };
  await settle();
  const root = face?.shadowRoot;
  const all = <E extends HTMLElement = HTMLElement>(selector: string): E[] => [...root!.querySelectorAll<E>(selector)];
  const texts = (selector: string): string[] => all(selector).map((node) => node.textContent!.replace(/\s+/g, ' ').trim());
  const boxes = () => all<HTMLButtonElement>('.open [role="checkbox"]');
  const names = (within = '.open') => texts(`${within} [role="checkbox"] .text`);
  const box = (text: string) => all<HTMLButtonElement>('[role="checkbox"]').find((one) => one.querySelector('.text')!.textContent!.trim() === text)!;
  const tap = async (target: HTMLElement) => { target.click(); await settle(); };
  const focused = () => root!.activeElement?.querySelector('.text')?.textContent?.trim() ?? root!.activeElement?.className ?? null;
  const said = () => texts('[role="status"]').join(' ').trim();
  return { ...fake, tile, face, root: root!, all, texts, boxes, names, box, tap, focused, said, settle, store, hub: fake.store, heights, lists, stores };
}

const eight = ['Melk', 'Brood', 'Appels', 'Koffiebonen', 'Wc-papier', 'Rijst', 'Tomaten', 'Kaas'];
const many = (count: number): string[] => Array.from({ length: count }, (_, index) => `Regel ${index + 1}`);

test('a list: its title with how many are open, and every line a real list item with a box to tick', async () => {
  const s = await setup(['Melk', 'Brood', { text: 'Kaas', done: true }]);
  expect(s.stores.opened).toEqual([`list ${s.store.face.id}`]);
  expect([s.texts('.head .name'), s.texts('.head .count')]).toEqual([['Boodschappen'], ['2 open']]);
  expect(s.names()).toEqual(['Melk', 'Brood']);
  const list = inside(s.face, 'ul.open');
  expect([list.getAttribute('role'), list.getAttribute('aria-label')]).toEqual(['list', 'Boodschappen']);
  expect([...list.children].every((row) => row.localName === 'li' && row.getAttribute('part') === 'list-item')).toBe(true);
  // a button by itself: a tap, Space and a screen reader all press it
  expect(s.boxes().map((box) => [box.localName, box.type, box.getAttribute('aria-checked'), box.getAttribute('aria-label')])).toEqual([['button', 'button', 'false', 'Melk'], ['button', 'button', 'false', 'Brood']]);
  expect(inside(s.face, '.list').getAttribute('part')).toBe('list');
  expect(s.tile.shadowRoot!.querySelector('mh-list-face')!.getAttribute('exportparts')).toBe('list, list-item');
});

test('a tap ticks a line off, and one right after it on another line does the same for that one', async () => {
  const s = await setup(['Melk', 'Brood', 'Appels']);
  s.box('Melk').click();
  s.box('Appels').click();
  await s.settle();
  expect(s.names()).toEqual(['Brood']);
  expect(s.texts('.checked')).toEqual(['Afgevinkt (2) Wissen']);
  expect(s.store.change).toHaveBeenCalledTimes(2);
  // and back again
  await s.tap(inside(s.face, '.checked .fold'));
  await s.tap(s.box('Melk'));
  expect([s.names(), s.names('.done')]).toEqual([['Melk', 'Brood'], ['Appels']]);
  expect(s.said()).toBe('Melk weer open');
});

test('after ticking the focus goes to the next open line, without scrolling, and what was done is said', async () => {
  const s = await setup(['Melk', 'Brood', 'Appels']);
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  s.box('Brood').focus();
  await s.tap(s.box('Brood'));
  expect(s.focused()).toBe('Appels');
  expect(focus.mock.lastCall).toEqual([{ preventScroll: true }]);
  expect(s.said()).toBe('Brood afgevinkt');
  // the last one: to the one before it
  await s.tap(s.box('Appels'));
  expect(s.focused()).toBe('Melk');
  focus.mockRestore();
});

test('the focus stays on its line when the list changes elsewhere, and goes to the line in its place when that is gone', async () => {
  const s = await setup(['Melk', 'Brood', 'Appels']);
  s.box('Brood').focus();
  s.store.elsewhere([{ remove: rowKey('r1') }]);
  await s.settle();
  expect(s.focused()).toBe('Brood');
  s.store.elsewhere([{ remove: rowKey('r2') }]);
  await s.settle();
  expect(s.focused()).toBe('Appels');
});

test('clearing is one change, after which a message puts back what really went, as the list is then', async () => {
  const s = await setup(['Melk', { text: 'Kaas', done: true }, { text: 'Boter', done: true }, { text: 'Jam', done: true }]);
  // of one of them somebody else changed something meanwhile, and one waits for a connection
  s.store.answer((op) => ('remove' in op ? ({ [rowKey('r2')]: 'conflict', [rowKey('r3')]: 'waiting' } as const)[op.remove] : undefined));
  expect(inside(s.face, '.clear').getAttribute('aria-label')).toBe('Wis wat is afgevinkt op Boodschappen');
  await s.tap(inside(s.face, '.clear'));
  expect(s.store.change).toHaveBeenCalledTimes(1);
  expect(s.said()).toBe('2 weggehaald');
  const message = s.lists.told.at(-1)!;
  expect([message.text, message.action?.label]).toEqual(['2 weggehaald', 'Ongedaan maken']);
  expect(Object.keys(s.store.kept()).filter((key) => key.startsWith('item:'))).toEqual([rowKey('r1'), rowKey('r2')]);
  // while it was gone something else came on the list
  s.store.answer(() => undefined);
  s.store.elsewhere([{ set: rowKey('zz'), value: { text: 'Eieren', done: false, order: '0' + '9' } }]);
  message.action!.run();
  await s.settle();
  expect(s.names()).toEqual(['Melk', 'Eieren']);
  expect(s.texts('.checked .fold')).toEqual(['Afgevinkt (3)']);
  expect(s.said()).toBe('Ongedaan gemaakt');
});

test('clearing one, and one of which nothing went: said as it is', async () => {
  const s = await setup(['Melk', { text: 'Kaas', done: true }]);
  s.store.answer(() => 'conflict');
  await s.tap(inside(s.face, '.clear'));
  expect(s.lists.told.map(({ text, action }) => [text, action === undefined])).toEqual([['Kaas was intussen op een ander apparaat veranderd; jouw wijziging is niet doorgevoerd.', true]]);
  s.store.answer(null);
  await s.tap(inside(s.face, '.clear'));
  expect(s.lists.told.at(-1)!.text).toBe('1 weggehaald');
});

test('undoing works after the tile is gone from the page', async () => {
  const s = await setup([{ text: 'Kaas', done: true }]);
  await s.tap(inside(s.face, '.clear'));
  s.tile.remove();
  s.lists.told.at(-1)!.action!.run();
  await vi.advanceTimersByTimeAsync(0);
  expect(s.store.kept()[rowKey('r1')]).toMatchObject({ text: 'Kaas', done: true });
});

test('a change the hub did not take is told: by the name of the line, by their number, and never for the words of before', async () => {
  const s = await setup(['Melk', 'Brood']);
  const told = () => s.lists.told.map(({ text }) => text);
  s.store.tell({ keys: ['words'], by: 'elsewhere', reason: 'conflict' });
  expect(told()).toEqual([]);
  s.store.tell({ keys: [rowKey('r1'), 'words'], by: 'elsewhere', reason: 'conflict' });
  s.store.tell({ keys: [rowKey('r1'), rowKey('r2')], by: 'elsewhere', reason: 'conflict' });
  s.store.tell({ keys: [rowKey('r1')], by: 'here', reason: 'full' });
  s.store.tell({ keys: [rowKey('r1')], by: 'here', reason: 'house-full' });
  s.store.tell({ keys: [rowKey('r1')], by: 'here', reason: 'not-allowed' });
  expect(told()).toEqual([
    'Melk was intussen op een ander apparaat veranderd; jouw wijziging is niet doorgevoerd.',
    '2 regels waren intussen op een ander apparaat veranderd; die zijn gebleven zoals ze daar zijn.',
    'De lijst is vol. Wis wat afgevinkt is.',
    'Er is op je Homey geen plek meer voor nog een lijst. Haal er een weg bij Instellingen.',
    'Dat mag hier niet meer; de lijst staat weer zoals op je Homey.',
  ]);
  // refused at once, before it went anywhere: the store tells nobody, so the answer does
  s.lists.told.length = 0;
  s.store.answer(() => 'not-allowed');
  await s.tap(s.box('Melk'));
  expect(told()).toEqual(['Dat mag hier niet meer; de lijst staat weer zoals op je Homey.']);
  // told by the store as well: said once
  s.lists.told.length = 0;
  s.store.answer((op) => { s.store.tell({ keys: ['set' in op ? op.set : op.remove], by: 'elsewhere', reason: 'conflict' }); return 'conflict'; });
  await s.tap(s.box('Melk'));
  expect(told()).toHaveLength(1);
});

test('what somebody else added is new for ten minutes, and then only the mark goes', async () => {
  const s = await setup(['Melk', { text: 'Koffiebonen', own: false, made: Date.now() - 60_000 }]);
  const row = () => s.box('Koffiebonen').closest('li')!;
  expect(s.texts('.badge')).toEqual(['Nieuw']);
  expect(row().hasAttribute('data-fresh')).toBe(true);
  // the name is the text alone; that it is new is said with it
  const box = s.box('Koffiebonen');
  expect(box.getAttribute('aria-label')).toBe('Koffiebonen');
  expect(s.root.getElementById(box.getAttribute('aria-describedby')!)!.textContent!.trim()).toBe('Nieuw');
  const drawn = s.names();
  await vi.advanceTimersByTimeAsync(FRESH_MS - 60_000 - 1000);
  await s.settle();
  expect(s.texts('.badge')).toEqual(['Nieuw']);
  await vi.advanceTimersByTimeAsync(2000);
  await s.settle();
  expect([s.texts('.badge'), row().hasAttribute('data-fresh'), s.box('Koffiebonen') === box, s.names()]).toEqual([[], false, true, drawn]);
});

test('the clock of the hub counts for what is new, not that of this device', async () => {
  const store = fakeStore();
  store.set({ ahead: -3 * FRESH_MS });
  const s = await setup([{ text: 'Eieren', own: false, made: Date.now() - 3 * FRESH_MS - 1000 }, { text: 'Melk', own: false, made: Date.now() - 1000 }], { store });
  expect(s.box('Eieren').closest('li')!.hasAttribute('data-fresh')).toBe(true);
  expect(s.box('Melk').closest('li')!.hasAttribute('data-fresh')).toBe(false);
});

test('empty, and reading for the first time', async () => {
  const s = await setup([]);
  expect(s.texts('.say')).toEqual(['Nog niets op de lijst. Typ hierboven wat je nodig hebt.']);
  expect([s.texts('.count'), s.all('ul, .checked').length]).toEqual([[], 0]);
  const wall = await setup([], { status: { wall: true } });
  expect(wall.texts('.say')).toEqual(['Nog niets op de lijst. Tik op + om iets toe te voegen.']);
  const store = fakeStore();
  store.set({ stand: 'reading', readAt: null });
  const reading = await setup([], { store });
  expect([reading.all('.loading').length, reading.texts('.say'), reading.texts('.head .name')]).toEqual([1, [], ['Boodschappen']]);
  // everything ticked off is not empty
  const ticked = await setup([{ text: 'Melk', done: true }]);
  expect([ticked.texts('.say'), ticked.texts('.count'), ticked.texts('.fold')]).toEqual([[], ['0 open'], ['Afgevinkt (1)']]);
});

test('without a connection: a clock at each line that waits, and how many there are', async () => {
  const store = fakeStore();
  store.set({ stand: 'offline' });
  const s = await setup([{ text: 'Melk', waiting: true }, 'Brood', { text: 'Kaas', waiting: true }], { store });
  // the words wait as well, and are no line
  store.waits.add('words');
  store.elsewhere([{ set: 'words', value: ['Melk'] }], { quiet: true });
  store.tell();
  await s.settle();
  expect(s.all('li').map((row) => row.querySelector('mh-icon[name="schedule"]') !== null)).toEqual([true, false, true]);
  expect(s.boxes().map((box) => box.getAttribute('aria-label'))).toEqual(['Melk, wacht op verbinding', 'Brood', 'Kaas, wacht op verbinding']);
  expect(s.texts('.foot')).toEqual(['Geen verbinding · 2 wachten']);
  await s.tap(s.box('Brood'));
  expect(s.names()).toEqual(['Melk', 'Kaas']);
  // too little room on the hub: the same clocks, with why
  store.waits.delete(rowKey('r1'));
  store.set({ stand: 'ready', disk: true });
  await s.settle();
  expect(s.texts('.foot')).toEqual(['Te weinig ruimte op je Homey · 1 wacht']);
  store.waits.clear();
  store.set({ disk: false });
  await s.settle();
  expect(s.texts('.foot')).toEqual([]);
  store.set({ stand: 'offline' });
  await s.settle();
  expect(s.texts('.foot')).toEqual(['Geen verbinding']);
  // never read here, so nobody knows that it is empty
  const never = fakeStore();
  never.set({ stand: 'offline', readAt: null });
  const unread = await setup([], { store: never });
  expect([unread.texts('.say'), unread.texts('.foot')]).toEqual([['Geen verbinding'], []]);
});

test('full: the line that says so', async () => {
  const s = await setup(many(300), { spec: listSpec({}, { rows: 3, cols: 2 }) });
  expect(s.texts('.full')).toEqual(['De lijst is vol. Wis wat afgevinkt is.']);
});

test('taken away, not to be read, not chosen yet, unknown to the hub, and an app on the hub that is too old', async () => {
  for (const [stand, text] of [
    ['gone', 'Deze lijst is weggehaald. Zet hem terug bij Instellingen.'],
    ['unreadable', 'Deze lijst is niet meer te lezen. Haal hem weg bij Instellingen en begin een nieuwe.'],
    ['none', 'Kies een lijst bij Bewerken.'],
    ['update', 'Werk het appje op je Homey bij'],
  ] as const) {
    const store = fakeStore();
    store.set({ stand });
    const s = await setup(['Melk'], { store });
    expect([stand, s.texts('.say'), s.all('button, input, li').length]).toEqual([stand, [text], 0]);
  }
  const none = await setup([], { spec: listSpec({ store: '' }) });
  expect([none.texts('.say'), none.stores.opened]).toEqual([['Kies een lijst bij Bewerken.'], []]);
});

test('on this device only, with what Safari does with it, except from the home screen; and an example', async () => {
  const store = fakeStore();
  store.set({ where: 'here' });
  const vendor = vi.spyOn(navigator, 'vendor', 'get');
  vendor.mockReturnValue('Google Inc.');
  expect((await setup(['Melk'], { store })).texts('.foot span')).toEqual(['Alleen op dit apparaat']);
  vendor.mockReturnValue('Apple Computer, Inc.');
  expect((await setup([], { store })).texts('.foot span')).toEqual(['Alleen op dit apparaat', 'Safari kan dit na een week zonder bezoek wissen.']);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('standalone'), addEventListener: () => {}, removeEventListener: () => {} }));
  expect((await setup([], { store })).texts('.foot span')).toEqual(['Alleen op dit apparaat']);
  vendor.mockRestore();
  store.set({ where: 'demo' });
  expect((await setup([], { store })).texts('.foot')).toEqual(['Voorbeeld: dit wordt niet bewaard']);
});

test('away from home: when it was read, in the clock of the language', async () => {
  const store = fakeStore();
  store.set({ where: 'away', readAt: Date.parse('2026-12-21T19:08:00Z') });
  const at = (locale: string) => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(Date.parse('2026-12-21T19:08:00Z'));
  expect((await setup(['Melk'], { store })).texts('.foot')).toEqual([`Onderweg · bijgewerkt om ${at('nl-NL')}`]);
  expect((await setup([], { store, lang: 'en' })).texts('.foot')).toEqual([`Away · updated at ${at('en-GB')}`]);
});

test('away and only to look at: grey boxes that do nothing, and nothing to clear', async () => {
  const store = fakeStore();
  store.set({ where: 'away', may: false });
  const s = await setup(['Melk', { text: 'Kaas', done: true }], { store });
  expect(s.texts('.foot')).toEqual(['Onderweg: alleen kijken']);
  expect(s.boxes().map((box) => box.getAttribute('aria-disabled'))).toEqual(['true']);
  await s.tap(s.box('Melk'));
  expect(s.store.change).not.toHaveBeenCalled();
  expect(s.all('.clear, input, .add').length).toBe(0);
  // what is ticked off can still be looked at
  await s.tap(inside(s.face, '.fold'));
  expect(s.names('.done')).toEqual(['Kaas']);
  const empty = fakeStore();
  empty.set({ where: 'away', may: false });
  expect((await setup([], { store: empty })).texts('.say')).toEqual(['Nog niets op de lijst.']);
  // never read here: nobody knows yet whether it may be changed
  const never = fakeStore();
  never.set({ where: 'away', may: false, stand: 'offline', readAt: null });
  const unread = await setup([], { store: never });
  expect([unread.texts('.say'), unread.texts('.foot')]).toEqual([['Geen verbinding'], []]);
});

test('gone from the hub: what is still here, grey, with one button that puts it back', async () => {
  const store = fakeStore();
  store.set({ stand: 'missing' });
  const s = await setup(['Melk', 'Brood'], { store });
  expect(s.texts('.say')).toEqual(['De inhoud van deze lijst is weg van je Homey.']);
  expect([s.names(), s.boxes().map((box) => box.getAttribute('aria-disabled'))]).toEqual([['Melk', 'Brood'], ['true', 'true']]);
  expect(s.all('.add, .clear').length).toBe(0);
  expect(s.texts('button.revive')).toEqual(['Zet terug wat hier nog staat']);
  await s.tap(inside(s.face, 'button.revive'));
  expect(s.store.revive).toHaveBeenCalledTimes(1);
  s.store.revive.mockResolvedValueOnce('house-full');
  await s.tap(inside(s.face, 'button.revive'));
  expect(s.lists.told.map(({ text }) => text)).toEqual(['Er is op je Homey geen plek meer voor nog een lijst. Haal er een weg bij Instellingen.']);
  // that nothing can be written from away only shows by the answer; the list is not as on the hub, as that has none
  s.lists.told.length = 0;
  const refused = (where: 'away' | 'home') => s.store.revive.mockImplementationOnce(async () => {
    s.store.set({ where, may: false });
    return 'not-allowed';
  });
  refused('away');
  await s.tap(inside(s.face, 'button.revive'));
  expect([s.lists.told, s.all('button.revive').length, s.names()]).toEqual([[{ text: 'Onderweg: alleen kijken', icon: 'visibility', tone: 'info' }], 0, ['Melk', 'Brood']]);
  s.lists.told.length = 0;
  s.store.set({ may: true });
  await s.settle();
  refused('home');
  await s.tap(inside(s.face, 'button.revive'));
  expect([s.lists.told, s.all('button.revive').length]).toEqual([[], 0]);
  // nothing of it is left here either
  const other = fakeStore();
  other.set({ stand: 'missing' });
  const bare = await setup([], { store: other });
  expect(bare.texts('button.revive')).toEqual(['Leeg beginnen']);
  await bare.tap(inside(bare.face, 'button.revive'));
  expect(other.revive).toHaveBeenCalledTimes(1);
  // without the right to write there is nothing to press
  other.set({ may: false });
  await bare.settle();
  expect(bare.all('button').length).toBe(0);
});

test('a change of elsewhere is said, at most once in ten seconds, and never of the words alone', async () => {
  const s = await setup(['Melk']);
  const add = (id: string, text: string) => s.store.elsewhere([{ set: rowKey(id), value: { text, done: false, order: `0001${id}h` } }, { set: 'words', value: [text] }]);
  add('a', 'Eieren');
  await s.settle();
  expect(s.said()).toBe('Lijst bijgewerkt: Eieren toegevoegd');
  add('b', 'Kaas');
  await vi.advanceTimersByTimeAsync(5000);
  await s.settle();
  expect(s.said()).toBe('Lijst bijgewerkt: Eieren toegevoegd');
  add('c', 'Boter');
  await vi.advanceTimersByTimeAsync(5001);
  await s.settle();
  // two together have no name
  expect(s.said()).toBe('Lijst bijgewerkt');
  await vi.advanceTimersByTimeAsync(20_000);
  s.store.elsewhere([{ set: 'words', value: ['Zout'] }]);
  await s.settle();
  expect(s.said()).toBe('Lijst bijgewerkt');
  const before = s.root.querySelector('[role="status"]')!.textContent;
  s.store.elsewhere([{ set: rowKey('r1'), value: { text: 'Melk', done: true, order: '0001h' } }]);
  await s.settle();
  // the same words again are another text, or nobody would hear them
  expect(s.said()).toBe('Lijst bijgewerkt');
  expect(s.root.querySelector('[role="status"]')!.textContent).not.toBe(before);
});

test('out of view nothing of elsewhere is said, and nobody looks; in view somebody does, until the tile goes', async () => {
  inView = false;
  const s = await setup(['Melk']);
  expect(s.store.looking()).toBe(0);
  s.store.elsewhere([{ set: rowKey('a'), value: { text: 'Eieren', done: false, order: '0001ah' } }]);
  await s.settle();
  expect([s.said(), s.names()]).toEqual(['', ['Eieren', 'Melk']]);
  const sight = sights.find(({ target }) => target === s.face)!;
  sight.tell(true);
  expect(s.store.looking()).toBe(1);
  sight.tell(true);
  expect(s.store.looking()).toBe(1);
  sight.tell(false);
  expect(s.store.looking()).toBe(0);
  sight.tell(true);
  s.tile.remove();
  expect([s.store.looking(), s.store.listeners.size]).toEqual([0, 0]);
  // and again when it comes back
  document.body.append(s.tile);
  await s.settle();
  expect(s.store.listeners.size).toBe(1);
});

test('hidden by a condition it listens to nothing and nobody looks', async () => {
  const spec = listSpec({}, { show: [{ value: { deviceId: 'air', capabilityId: 'measure_co2' }, above: 1000 }] });
  const s = await setup(['Melk'], { spec });
  s.smart.watch({ tiles: [{ spec, sectionId: 'own:a' }], sections: [{ id: 'own:a', tileIds: [spec.id] }] });
  expect([s.store.listeners.size, s.store.looking()]).toEqual([1, 1]);
  s.hub.apply({ type: 'capability', deviceId: 'air', capabilityId: 'measure_co2', value: 900, at: null });
  s.flush();
  await vi.advanceTimersByTimeAsync(HOLD_MS + 1000);
  await s.settle();
  expect([s.tile.hidden, s.store.listeners.size, s.store.looking()]).toEqual([true, 0, 0]);
});

test('in a pop-up a list works the same, and closing that stops the listening', async () => {
  const store = fakeStore();
  store.lines('Melk', 'Brood');
  const fake = fakeContext([]);
  const ctx: UiContext = { ...fake.ctx, widgets: { boards: () => [], openBoard: () => {}, stores: fakeStores(store).client, lists: fakeLists().access } };
  const layout = hubLayout([overview(null), board('d-2', [ownSection('own:c', [listTile('t-1')], { name: 'Lijst' })], { name: 'Keuken' })]);
  const screen = await mount<MhPopupScreen>('mh-popup-screen', { ctx });
  const drawn = async () => { for (let i = 0; i < 8; i += 1) { await vi.advanceTimersByTimeAsync(0); await screen.updateComplete; } };
  const snapshot = fake.store.getSnapshot()!;
  screen.view = findPopup({ layout, dashboard: generateDashboard(snapshot, { grouping: 'type', locale: 'nl-NL' }), snapshot, t: fake.ctx.t }, { boardId: 'd-2', sectionId: 'own:c' });
  await drawn();
  const rows = () => deepAll(screen, '.open [role="checkbox"]');
  expect(rows().map((row) => row.getAttribute('aria-label'))).toEqual(['Melk', 'Brood']);
  rows()[0]!.click();
  await drawn();
  expect(rows().map((row) => row.getAttribute('aria-label'))).toEqual(['Brood']);
  expect(store.listeners.size).toBe(1);
  screen.view = null;
  await vi.advanceTimersByTimeAsync(POPUP_CLOSE_MS);
  await drawn();
  expect([store.listeners.size, store.looking()]).toEqual([0, 0]);
});

test('another store is another list', async () => {
  const s = await setup(['Melk']);
  const other = fakeStore(OTHER_STORE);
  other.lines('Lamp vervangen');
  s.ctx.widgets!.stores = fakeStores(s.store, other).client;
  s.tile.spec = listSpec({ store: OTHER_STORE, title: 'Klusjes' });
  await s.settle();
  expect([s.names(), s.texts('.head .name')]).toEqual([['Lamp vervangen'], ['Klusjes']]);
  expect([s.store.listeners.size, s.store.looking(), other.listeners.size, other.looking()]).toEqual([0, 0, 1, 1]);
});

test('without a chosen height it asks for as much as it needs, up to eight lines, and the rest is in the whole list', async () => {
  const s = await setup([...eight.slice(0, 3), { text: 'Boter', done: true }]);
  // title, field, three lines and what was ticked off
  expect(s.heights.at(-1)).toEqual({ px: 48 + 3 * 48 + 49 + (s.all('.add').length ? 48 : 0), inside: true });
  expect(s.all('.more').length).toBe(0);
  const long = await setup(many(20));
  expect(long.names()).toEqual(many(8));
  const more = inside<HTMLButtonElement>(long.face, 'button.more');
  expect([more.textContent!.trim(), more.getAttribute('aria-label')]).toEqual(['Nog 12 …', 'Open de hele lijst Boodschappen, nog 12 regels']);
  await long.tap(more);
  expect(long.lists.access.open).toHaveBeenCalledWith(long.tile.spec);
  // never for one line alone
  expect((await setup(many(9))).texts('.more')).toEqual(['Nog 2 …']);
  expect((await setup(many(8))).texts('.more')).toEqual([]);
});

test('with a chosen height as many lines as fit, and with less room fewer', async () => {
  room = 48 + 48 + 49 + 4 * 48 + 20;
  const s = await setup([...many(9), { text: 'Kaas', done: true }], { spec: listSpec({}, { rows: 3, cols: 2 }) });
  const fixed = 48 + (s.all('.add').length ? 48 : 0);
  room = fixed + 49 + 4 * 48 + 20;
  s.face.requestUpdate();
  await s.settle();
  expect([s.names(), s.texts('.more'), s.texts('.fold')]).toEqual([many(3), ['Nog 6 …'], ['Afgevinkt (1)']]);
  // the tile only grows when not even a line and the way to the rest would fit
  expect(s.heights.at(-1)).toEqual({ px: fixed + 2 * 48, inside: true });
  room = fixed + 2 * 48;
  s.face.requestUpdate();
  await s.settle();
  // what was ticked off gives way to the lines
  expect([s.names(), s.texts('.more'), s.all('.fold').length]).toEqual([many(1), ['Nog 8 …'], 0]);
  room = fixed + 49 + 9 * 48;
  s.face.requestUpdate();
  await s.settle();
  expect([s.names().length, s.all('.more').length, s.all('.fold').length]).toEqual([9, 0, 1]);
});

test('space and a border that own CSS gives the list count in what it asks for and in what fits', async () => {
  const s = await setup(many(3));
  const before = s.heights.at(-1)!.px;
  const list = inside(s.face, '.list');
  Object.assign(list.style, { paddingTop: '20px', paddingBottom: '30px', borderTopWidth: '4px', borderBottomWidth: '6px', borderStyle: 'solid' });
  s.face.requestUpdate();
  await s.settle();
  expect(s.heights.at(-1)!.px).toBe(before + 60);
  room = 48 * 6;
  const tall = await setup(many(9), { spec: listSpec({}, { rows: 3, cols: 2 }) });
  const shown = tall.names().length;
  Object.assign(inside(tall.face, '.list').style, { paddingTop: '48px' });
  tall.face.requestUpdate();
  await tall.settle();
  expect(tall.names().length).toBe(shown - 1);
});

test('in a Panel as many lines as fit', async () => {
  room = 48 * 6;
  const s = await setup(many(20), { panel: true });
  const fixed = 1 + (s.all('.add').length ? 1 : 0);
  expect(s.names().length).toBe(6 - fixed - 1);
  expect(s.face.fill).toBe(true);
});

test('what was ticked off unfolds in the tile when all of it fits, and otherwise opens the whole list with it unfolded', async () => {
  const s = await setup([...many(6), { text: 'Kaas', done: true }, { text: 'Boter', done: true }]);
  const fold = () => inside<HTMLButtonElement>(s.face, '.fold');
  expect([fold().getAttribute('aria-expanded'), s.all('.done').length]).toEqual(['false', 0]);
  await s.tap(fold());
  expect([fold().getAttribute('aria-expanded'), s.names('.done'), s.all('.done [role="checkbox"]').map((box) => box.getAttribute('aria-checked'))]).toEqual(['true', ['Kaas', 'Boter'], ['true', 'true']]);
  await s.tap(fold());
  expect(s.all('.done').length).toBe(0);
  const long = await setup([...many(7), { text: 'Kaas', done: true }, { text: 'Boter', done: true }]);
  const opens = inside<HTMLButtonElement>(long.face, '.fold');
  expect([opens.hasAttribute('aria-expanded'), opens.getAttribute('aria-haspopup')]).toEqual([false, 'dialog']);
  await long.tap(opens);
  expect([long.all('.done').length, long.lists.access.open.mock.lastCall]).toEqual([0, [long.tile.spec, { done: true }]]);
});

test('on a wall tablet the lines are higher, and from three columns on they stand in two columns', async () => {
  const s = await setup(many(20), { spec: listSpec({}, { cols: 4 }), status: { wall: true } });
  expect([s.face.hasAttribute('wall'), s.all('ul.two').length]).toEqual([true, 1]);
  // eight rows of two, read from left to right
  expect([s.names(), s.texts('.more')]).toEqual([many(16), ['Nog 4 …']]);
  expect((await setup(many(3), { status: { wall: true } })).all('ul.two').length).toBe(0);
  const laptop = await setup(many(3), { spec: listSpec({}, { cols: 4 }) });
  expect([laptop.face.hasAttribute('wall'), laptop.all('ul.two').length]).toEqual([false, 0]);
});

test('in one column how many are open stands under the title, so that both can be read beside the buttons', async () => {
  const head = (s: Shown) => inside(s.face, '.head').classList.contains('narrow');
  const [one, two] = [await setup(['Melk'], { spec: listSpec({}, { size: 'single' }) }), await setup(['Melk'])];
  expect([head(one), head(two), one.texts('.head .name'), one.texts('.head .count')]).toEqual([true, false, ['Boodschappen'], ['1 open']]);
});

test('where the title and how many are open do not fit beside each other, the title wins and the number goes under it; its digits and space are as wide as elsewhere', () => {
  const { styles } = customElements.get('mh-list-face') as typeof MhListFace;
  const css = [styles].flat(9).map((part) => ('cssText' in part ? part.cssText : '')).join('\n').replace(/\/\*.*?\*\//g, '').replace(/\s+/g, ' ');
  const rule = (selector: string): string => css.split(`} ${selector} { `)[1]?.split('}')[0] ?? '';
  expect(rule('.title')).toMatch(/display: flex; flex-wrap: wrap; .*gap: 0 var\(--space-8\);/);
  // as wide as it is written, so that the row knows when there is no room for both; and never wider than the row
  expect(rule('.name')).toMatch(/^flex: 1 1 auto; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;/);
  // on the wall one column can be hardly wider than the two buttons: they go under both, and only where the title does not fit beside them
  expect([rule(':host([wall]) .narrow'), rule(':host([wall]) .narrow .title'), rule(':host([wall]) .narrow .does')]).toEqual([
    expect.stringContaining('flex-wrap: wrap;'), 'flex: 999 0 auto; max-width: 100%; ', expect.stringContaining('flex: 1 0 auto;')]);
  // numbers of one width make the space after them wide as well
  expect(rule('.count')).not.toContain('font-variant-numeric');
});

test('the hint to add something and the button that takes away what is ticked have colours of a list, as they lie on a tile; in a window those of a field and a button', () => {
  const { styles } = customElements.get('mh-list-face') as typeof MhListFace;
  const css = [styles].flat(9).map((part) => ('cssText' in part ? part.cssText : '')).join('\n').replace(/\/\*.*?\*\//g, '').replace(/\s+/g, ' ');
  const colour = (selector: string): string | undefined => /(?:^|; )color: ([^;]+);/.exec(css.split(`} ${selector} { `)[1]?.split('}')[0] ?? '')?.[1];
  expect(['input::placeholder', ':host([whole]) input::placeholder', '.clear', ':host([whole]) .clear'].map(colour)).toEqual([
    'var(--list-hint-fg)', 'var(--field-label-fg)', 'var(--list-clear-fg)', 'var(--button-text-fg)']);
});

test('in one column the mark of a new line gives way to its words, and a screen reader still hears it', async () => {
  const fresh = { text: 'Koffiebonen', made: Date.now(), own: false };
  const [one, two] = [await setup([fresh], { spec: listSpec({}, { size: 'single' }) }), await setup([fresh])];
  expect([one, two].map((s) => s.all('ul.open.one').length)).toEqual([1, 0]);
  for (const s of [one, two]) {
    const mark = inside(s.face, '.words > .badge');
    expect([s.texts('.words > .text'), mark.textContent, s.box('Koffiebonen').getAttribute('aria-describedby')]).toEqual([['Koffiebonen'], 'Nieuw', mark.id]);
  }
  const { styles } = customElements.get('mh-list-face') as typeof MhListFace;
  const css = [styles].flat(9).map((part) => ('cssText' in part ? part.cssText : '')).join('\n').replace(/\/\*.*?\*\//g, '').replace(/\s+/g, ' ');
  // what does not fit beside the words goes to a second line, and only the first one can be seen
  expect(css).toContain('.one .words { flex-wrap: wrap; align-content: flex-start; row-gap: 0; height: calc(var(--type-body-l-size) * var(--type-body-l-line)); overflow: hidden; }');
  expect(css).toContain('.one .text { flex: 1 1 auto; max-width: 100%; }');
});

test('a list with a height of its own that lacks room for a line gets another row at once: there nothing gives way', async () => {
  const rows = async (more: object, px: number): Promise<string> => {
    const { tile } = await setup(many(9), { spec: listSpec({}, more) });
    tile.style.setProperty('--tile-height', '100px');
    tile.style.setProperty('--tile-gap', '10px');
    tile.dispatchEvent(new CustomEvent('widget-height', { detail: { px } }));
    return tile.dataset['rows'] ?? tile.style.getPropertyValue('grid-row');
  };
  expect([await rows({ rows: 2 }, 210), await rows({ rows: 2 }, 211)]).toEqual(['2', '3']);
  // without one a little more is still the same
  expect([await rows({}, 210), await rows({}, 211), await rows({}, 240)]).toEqual(['span 2', 'span 2', 'span 3']);
});

test('pressing a line moves that line alone, not the whole tile as with one that is a button', () => {
  const { styles } = customElements.get('mh-widget-tile') as typeof MhWidgetTile;
  expect([styles].flat(9).map((part) => ('cssText' in part ? part.cssText : '')).join('\n')).toMatch(/:host \.tile\.list:active \{ transform: none;/);
});

test('on a phone a list always takes the whole width', async () => {
  const s = await setup(['Melk'], { spec: listSpec({}, { size: 'single' }), density: 'phone' });
  expect([s.tile.wide, s.tile.hasAttribute('wide')]).toEqual([true, true]);
});

test('while editing the tile is one button and nothing on the list answers', async () => {
  const s = await setup([...many(20), { text: 'Kaas', done: true }], { editing: true });
  expect(inside(s.tile, 'button.face').getAttribute('aria-label')).toBe('Boodschappen, menu openen');
  expect(inside(s.face, '.list').hasAttribute('inert')).toBe(true);
  expect(s.names()).toEqual(many(8));
  for (const button of s.all<HTMLButtonElement>('button')) button.click();
  await s.settle();
  expect([s.store.change.mock.calls.length, s.lists.access.open.mock.calls.length, s.all('.done').length, s.said()]).toEqual([0, 0, 0, '']);
  const menus: string[] = [];
  s.tile.addEventListener('tile-menu', (event) => { menus.push((event as CustomEvent<{ tileId: string }>).detail.tileId); });
  inside(s.tile, 'button.face').click();
  expect(menus).toEqual(['w-1']);
});

test('in the safe look a list works as always', async () => {
  const s = await setup(['Melk', 'Brood'], { safe: true });
  await s.tap(s.box('Melk'));
  expect(s.names()).toEqual(['Brood']);
});

test('in the window with the whole list there is no limit, no title and every text in full', async () => {
  const store = fakeStore();
  store.lines(...many(40), { text: 'Kaas', done: true });
  const fake = fakeContext([]);
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, stores: fakeStores(store).client, lists: fakeLists().access };
  const face = document.createElement('mh-list-face') as MhListFace;
  Object.assign(face, { ctx: fake.ctx, spec: listSpec(), whole: true, unfolded: true });
  document.body.append(face);
  await face.updateComplete;
  await face.updateComplete;
  const root = face.shadowRoot!;
  expect([root.querySelectorAll('.open li').length, root.querySelectorAll('.more').length, root.querySelectorAll('.done li').length, root.querySelectorAll('.head .name').length]).toEqual([40, 0, 1, 0]);
  store.set({ where: 'here' });
  await face.updateComplete;
  expect(root.querySelector('.foot')!.textContent).toContain('Koppel met je Homey om hem overal gelijk te hebben.');
});

test('a very long list in the window is drawn in parts: what fills the screen first, and the rest right after it', async () => {
  const s = await setup([]);
  const whole = async (store: FakeStore) => {
    s.ctx.widgets = { ...s.ctx.widgets!, stores: fakeStores(store).client };
    const face = document.createElement('mh-list-face') as MhListFace;
    Object.assign(face, { ctx: s.ctx, spec: s.tile.spec, whole: true, unfolded: true });
    document.body.append(face);
    await face.updateComplete;
    const count = () => [face.shadowRoot!.querySelectorAll('.open li').length, face.shadowRoot!.querySelectorAll('.done li').length];
    return { face, count, root: face.shadowRoot!, frame: async () => { await vi.advanceTimersByTimeAsync(16); await face.updateComplete; } };
  };
  const store = fakeStore();
  store.lines(...many(100), ...many(30).map((text) => ({ text: `Af ${text}`, done: true })));
  const long = await whole(store);
  const counts: number[] = [];
  // where what was ticked off stands is not known before every open line is there, and nothing says that there is more elsewhere
  expect([long.count()[0]! < 40, long.count()[0]! * 48 > window.innerHeight, long.root.querySelectorAll('.checked, .more').length]).toEqual([true, true, 0]);
  for (let i = 0; i < 40 && long.count()[1]! < 30; i += 1) {
    counts.push(long.count()[0]!);
    await long.frame();
  }
  expect([long.count(), counts, long.root.querySelectorAll('.checked, .more').length]).toEqual([[100, 30], [...counts].sort((a, b) => a - b), 1]);
  // from then on every change is there at once
  store.elsewhere(Array.from({ length: 40 }, (_, index) => ({ set: rowKey(`n${index}`), value: { text: `Nieuw ${index}`, done: false, order: `0000${index}h` } })));
  await long.face.updateComplete;
  expect(long.count()).toEqual([140, 30]);
  // gone while it was being drawn: it goes on when it is back
  const other = fakeStore();
  other.lines(...many(100));
  const away = await whole(other);
  away.face.remove();
  await vi.advanceTimersByTimeAsync(500);
  const [then] = away.count();
  expect(then).toBeLessThan(100);
  document.body.append(away.face);
  for (let i = 0; i < 20; i += 1) await away.frame();
  expect(away.count()).toEqual([100, 0]);
});

test('of a long list in the window the browser lays out only what is in sight', () => {
  const { styles } = customElements.get('mh-list-face') as typeof MhListFace;
  const css = [styles].flat(9).map((part) => ('cssText' in part ? part.cssText : '')).join('\n');
  expect(css).toMatch(/:host\(\[whole\]\) \.item \{ content-visibility: auto; contain-intrinsic-block-size: auto var\(--_row\); \}/);
});

test('a line slides to its new place, and stands there at once for who wants less motion', async () => {
  const at: Record<string, number> = {};
  Object.defineProperty(HTMLElement.prototype, 'offsetTop', { configurable: true, get(this: HTMLElement) { const row = this.closest('li'); return row ? [...row.parentElement!.children].indexOf(row) * 48 : at['x'] ?? 0; } });
  try {
    const s = await setup(['Melk', 'Brood', 'Appels']);
    await s.tap(s.box('Melk'));
    const moving = () => s.all('li[data-moving]').map((row) => [row.textContent!.trim(), row.style.getPropertyValue('--_dy')]);
    expect(moving()).toEqual([['Brood', '48px'], ['Appels', '48px']]);
    await vi.advanceTimersByTimeAsync(50);
    expect(moving()).toEqual([]);
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), addEventListener: () => {}, removeEventListener: () => {} }));
    await s.tap(s.box('Brood'));
    expect(moving()).toEqual([]);
  } finally {
    Reflect.deleteProperty(HTMLElement.prototype, 'offsetTop');
  }
});

test('every text of a line comes from the list as it is, never as markup', async () => {
  const s = await setup(['<b>Melk</b>', { text: 'Kaas', made: LONG_AGO }]);
  expect(s.names()).toEqual(['<b>Melk</b>', 'Kaas']);
  expect(s.all('b').length).toBe(0);
  const ops: StoreOp[] = [];
  s.store.answer((op) => { ops.push(op); return undefined; });
  await s.tap(s.box('Kaas'));
  expect(ops).toHaveLength(1);
});

// ----- typing -----

const WALL = { wall: true } as const;
type Shown = Awaited<ReturnType<typeof setup>>;
const field = (s: Shown) => s.root.querySelector<HTMLInputElement>('.add input');
const type = async (s: Shown, text: string) => {
  const input = field(s)!;
  input.focus();
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await s.settle();
};
/** Presses a key in the field; whether the page around it may still do something with that key. */
const press = async (s: Shown, name: string, more: KeyboardEventInit = {}): Promise<boolean> => {
  let heard = false;
  const hear = () => { heard = true; };
  document.body.addEventListener('keydown', hear);
  field(s)!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, composed: true, cancelable: true, ...more }));
  document.body.removeEventListener('keydown', hear);
  await s.settle();
  return heard;
};
const offers = (s: Shown) => s.texts('.offers [role="option"]');
/** A store that knows these words from before. */
const knowing = (...words: string[]): FakeStore => {
  const store = fakeStore();
  store.elsewhere([{ set: 'words', value: words }], { quiet: true });
  return store;
};
const texts = (store: FakeStore) => Object.entries(store.kept()).filter(([key]) => key.startsWith(rowKey(''))).map(([, value]) => (value as { text: string }).text);
/** A tap with a finger or a mouse, which has a count, unlike a press with a key. */
const point = async (s: Shown, target: HTMLElement) => {
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 1 }));
  await s.settle();
};

test('Enter and the plus add what is typed on top; the field is empty again and keeps the focus', async () => {
  const s = await setup(['Brood']);
  expect([field(s)!.getAttribute('aria-label'), field(s)!.placeholder]).toEqual(['Toevoegen aan Boodschappen', 'Toevoegen…']);
  await type(s, 'Melk');
  await press(s, 'Enter');
  expect([s.names(), field(s)!.value, s.said()]).toEqual([['Melk', 'Brood'], '', 'Melk toegevoegd']);
  expect(s.root.activeElement).toBe(field(s));
  await type(s, 'Appels');
  const plus = inside(s.face, '.add button');
  expect(plus.getAttribute('aria-label')).toBe('Toevoegen');
  // the focus stays in the field while it is pressed, or the keyboard would go away and come back
  expect(plus.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))).toBe(false);
  await point(s, plus);
  expect([s.names(), field(s)!.value]).toEqual([['Appels', 'Melk', 'Brood'], '']);
  expect(s.root.activeElement).toBe(field(s));
  expect(s.store.change).toHaveBeenCalledTimes(2);
});

test('nothing but spaces adds nothing, and more than fits in a line cannot be typed', async () => {
  const s = await setup([]);
  await type(s, '   ');
  await press(s, 'Enter');
  await point(s, inside(s.face, '.add button'));
  expect(s.store.change).not.toHaveBeenCalled();
  expect(field(s)!.getAttribute('maxlength')).toBe('200');
  // words, as in a message
  expect(['spellcheck', 'autocapitalize', 'autocomplete'].map((name) => field(s)!.getAttribute(name))).toEqual(['true', 'sentences', 'off']);
});

test('Enter that only finishes a word the keyboard is still composing adds nothing', async () => {
  const s = await setup([]);
  await type(s, 'Mel');
  await press(s, 'Enter', { isComposing: true });
  expect([s.names(), field(s)!.value]).toEqual([[], 'Mel']);
});

test('what was refused is back in the field, unless something else is typed meanwhile', async () => {
  const s = await setup(['Brood']);
  s.store.answer(() => 'house-full');
  await type(s, 'Melk');
  await press(s, 'Enter');
  expect([s.names(), field(s)!.value]).toEqual([['Brood'], 'Melk']);
  expect(s.lists.told).toHaveLength(1);
  // the next one is typed before the answer is there
  field(s)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await type(s, 'Appels');
  expect([s.lists.told.length, field(s)!.value]).toEqual([2, 'Appels']);
});

test('what was on the list before is offered: the arrows choose, Enter takes it, Escape closes that first', async () => {
  const s = await setup(['Melk', 'Brood'], { store: knowing('Eieren', 'Eierkoeken', 'Melk') });
  const input = field(s)!;
  expect([input.getAttribute('role'), input.getAttribute('aria-expanded'), input.getAttribute('aria-autocomplete'), input.hasAttribute('aria-controls')]).toEqual(['combobox', 'false', 'list', false]);
  await type(s, 'Eie');
  expect(offers(s)).toEqual(['Eieren stond eerder op de lijst', 'Eierkoeken stond eerder op de lijst']);
  expect(s.said()).toBe('2 voorstellen');
  const list = inside(s.face, '.offers');
  expect([list.getAttribute('role'), list.getAttribute('aria-label')]).toEqual(['listbox', 'Toevoegen aan Boodschappen']);
  expect([input.getAttribute('aria-expanded'), input.getAttribute('aria-controls')]).toEqual(['true', list.id]);
  expect(input.hasAttribute('aria-activedescendant')).toBe(false);
  const chosen = () => s.all('.offers [aria-selected="true"]').map((one) => [one.id === input.getAttribute('aria-activedescendant'), one.querySelector('.text')!.textContent!.trim()]);
  await press(s, 'ArrowDown');
  expect(chosen()).toEqual([[true, 'Eieren']]);
  await press(s, 'ArrowDown');
  expect(chosen()).toEqual([[true, 'Eierkoeken']]);
  // past the last one what is typed is chosen again, and the other way round
  await press(s, 'ArrowDown');
  expect(chosen()).toEqual([]);
  await press(s, 'ArrowUp');
  expect(chosen()).toEqual([[true, 'Eierkoeken']]);
  await press(s, 'ArrowUp');
  await press(s, 'Enter');
  expect([s.names(), input.value, offers(s)]).toEqual([['Eieren', 'Melk', 'Brood'], '', []]);
  expect(s.root.activeElement).toBe(input);
  // Escape is for the suggestions first, and then for what the list is in
  await type(s, 'Eie');
  expect(await press(s, 'Escape')).toBe(false);
  expect([offers(s), input.value, input.getAttribute('aria-expanded')]).toEqual([[], 'Eie', 'false']);
  expect(await press(s, 'Escape')).toBe(true);
  // without a choice Enter adds what was typed
  await press(s, 'Enter');
  expect(s.names()[0]).toBe('Eie');
});

test('a tap takes a suggestion too, and the part that was typed stands out', async () => {
  const s = await setup([], { store: knowing('Eieren') });
  await type(s, 'eie');
  expect(s.said()).toBe('1 voorstel');
  const [option] = s.all('.offers [role="option"]');
  expect([option!.querySelector('.text b')!.textContent, option!.querySelector('.text')!.textContent!.trim()]).toEqual(['Eie', 'Eieren']);
  expect(option!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))).toBe(false);
  await point(s, option!);
  expect([s.names(), field(s)!.value, s.said()]).toEqual([['Eieren'], '', 'Eieren toegevoegd']);
});

test('at most three suggestions, in the place of the first lines and over nothing', async () => {
  const s = await setup(eight, { store: knowing('Kip', 'Kiwi', 'Kikkererwten', 'Kippenbouillon') });
  const high = s.heights.at(-1)!.px;
  await type(s, 'ki');
  expect(offers(s)).toHaveLength(3);
  expect(s.names()).toEqual(eight.slice(3));
  expect(s.heights.at(-1)!.px).toBe(high);
  await type(s, 'kiw');
  expect(s.names()).toEqual(eight.slice(1));
  await type(s, '');
  expect([offers(s), s.names()]).toEqual([[], eight]);
  // in two columns a suggestion has the whole width: that of two lines
  room = 1000;
  const wall = await setup(eight, { store: knowing('Kip'), status: WALL, panel: true });
  await point(wall, inside(wall.face, '.plus'));
  await type(wall, 'ki');
  expect(wall.names()).toEqual(eight.slice(2));
});

test('a low tile offers no more than there is room for', async () => {
  room = 48 + 48 + 2 * 48;
  const s = await setup(eight, { store: knowing('Kip', 'Kiwi', 'Kikkererwten'), spec: listSpec({}, { rows: 2 }) });
  expect(s.texts('.more')).toHaveLength(1);
  await type(s, 'ki');
  expect([offers(s).length, s.names(), s.texts('.more').length]).toEqual([1, [], 1]);
});

test('where looking through the list takes long, the suggestions wait until nobody types for a moment', async () => {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => (now += 5));
  const s = await setup([], { store: knowing('Eieren') });
  await type(s, 'E');
  expect(offers(s)).toEqual([]);
  await vi.advanceTimersByTimeAsync(100);
  await type(s, 'Ei');
  await vi.advanceTimersByTimeAsync(149);
  await s.settle();
  expect(offers(s)).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  await s.settle();
  expect(offers(s)).toHaveLength(1);
  // added before that: nothing comes after it
  await type(s, 'Eie');
  await press(s, 'Enter');
  await vi.advanceTimersByTimeAsync(200);
  await s.settle();
  expect(offers(s)).toEqual([]);
  vi.mocked(performance.now).mockRestore();
});

test('on a wall tablet the plus in the title opens the field, and leaving it empty or Escape closes it', async () => {
  const s = await setup([], { status: WALL });
  const plus = () => s.root.querySelector<HTMLButtonElement>('.plus');
  expect([field(s), plus()!.getAttribute('aria-label'), s.texts('.say')]).toEqual([null, 'Toevoegen aan Boodschappen', ['Nog niets op de lijst. Tik op + om iets toe te voegen.']]);
  // at once, within the tap: a keyboard on the screen comes for nothing else
  plus()!.click();
  expect(s.root.activeElement).toBe(field(s));
  await s.settle();
  expect([s.root.activeElement === field(s), plus(), s.texts('.say')]).toEqual([true, null, ['Nog niets op de lijst. Typ hierboven wat je nodig hebt.']]);
  expect(await press(s, 'Escape')).toBe(false);
  expect([field(s), s.root.activeElement === plus()]).toEqual([null, true]);
  await s.tap(plus()!);
  field(s)!.blur();
  await s.settle();
  expect([field(s), s.root.activeElement === plus()]).toEqual([null, true]);
  // while something stands in it, it stays
  await s.tap(plus()!);
  await type(s, 'Mel');
  field(s)!.blur();
  await s.settle();
  expect(field(s)!.value).toBe('Mel');
  field(s)!.focus();
  await press(s, 'Enter');
  expect([s.names(), s.root.activeElement === field(s)]).toEqual([['Mel'], true]);
});

test('a field that closes moves no line while a finger is on it, and takes the focus from nothing', async () => {
  const s = await setup(['Melk', 'Brood'], { status: WALL });
  await s.tap(inside(s.face, '.plus'));
  const brood = s.box('Brood');
  brood.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
  brood.focus();
  await s.settle();
  expect(field(s)).not.toBeNull();
  window.dispatchEvent(new Event('pointerup'));
  brood.click();
  await s.settle();
  expect([field(s), s.names(), s.focused()]).toEqual([null, ['Melk'], 'Melk']);
});

test('a full list has no field and no plus, and says why', async () => {
  const lines = Array.from({ length: 299 }, (_, index) => ({ text: `Regel ${index + 1}`, done: index > 0 }));
  const s = await setup(lines);
  expect([field(s) !== null, s.texts('.full')]).toEqual([true, []]);
  await type(s, 'De laatste');
  await press(s, 'Enter');
  expect([field(s), s.texts('.full')]).toEqual([null, ['De lijst is vol. Wis wat afgevinkt is.']]);
  // what helps has the focus now
  expect(s.root.activeElement).toBe(inside(s.face, '.clear'));
  const wall = await setup([...lines, 'De laatste'], { status: WALL });
  expect([field(wall), wall.root.querySelector('.plus'), wall.texts('.full').length]).toEqual([null, null, 1]);
});

test('who may not change the list, and a list that is not there, have no field', async () => {
  for (const facts of [{ may: false }, { stand: 'missing' }, { stand: 'gone' }, { stand: 'reading' }, { stand: 'update' }] as const) {
    for (const status of [{}, WALL]) {
      const store = fakeStore();
      store.set(facts);
      const s = await setup(['Melk'], { store, status });
      expect([field(s), s.root.querySelector('.plus')], JSON.stringify(facts)).toEqual([null, null]);
    }
  }
});

test('after the last line is ticked off the focus goes on: with a key to the field, with a finger to the plus, so that no keyboard comes', async () => {
  const s = await setup(['Melk']);
  s.box('Melk').focus();
  await s.tap(s.box('Melk'));
  expect(s.root.activeElement).toBe(field(s));
  const other = await setup(['Melk']);
  other.box('Melk').focus();
  await point(other, other.box('Melk'));
  expect(other.root.activeElement).toBe(inside(other.face, '.add button'));
  const wall = await setup(['Melk'], { status: WALL });
  wall.box('Melk').focus();
  await wall.tap(wall.box('Melk'));
  expect(wall.root.activeElement).toBe(inside(wall.face, '.plus'));
});

test('what goes while it has the focus asks for the field only when a key did that, so that no keyboard comes by itself', async () => {
  const key = (target: HTMLElement) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true, cancelable: true }));
  // the button that clears, with a finger and with a key
  const s = await setup([{ text: 'Kaas', done: true }]);
  inside(s.face, '.clear').focus();
  await point(s, inside(s.face, '.clear'));
  expect([s.all('.item, .clear').length, s.root.activeElement]).toEqual([0, inside(s.face, '.put')]);
  const other = await setup([{ text: 'Kaas', done: true }]);
  inside(other.face, '.clear').focus();
  key(inside(other.face, '.clear'));
  await other.tap(inside(other.face, '.clear'));
  expect(other.root.activeElement).toBe(field(other));
  // the last line, gone elsewhere after somebody touched the one before it
  const last = await setup(['Melk', 'Brood']);
  last.box('Melk').focus();
  await point(last, last.box('Melk'));
  expect(last.focused()).toBe('Brood');
  last.store.elsewhere([{ remove: rowKey('r2') }]);
  await last.settle();
  expect(last.root.activeElement).toBe(inside(last.face, '.put'));
  const wall = await setup([{ text: 'Kaas', done: true }], { status: WALL });
  inside(wall.face, '.clear').focus();
  await point(wall, inside(wall.face, '.clear'));
  expect(wall.root.activeElement).toBe(inside(wall.face, '.plus'));
});

test('while the keyboard is on the screen the field stands above it, also in a sheet, and all goes back after it', async () => {
  const view = Object.assign(new EventTarget(), { height: 800, offsetTop: 0, scale: 1 });
  vi.stubGlobal('visualViewport', view);
  vi.stubGlobal('innerHeight', 800);
  const s = await setup(['Melk']);
  const sheet = await mount('mh-sheet', { heading: 'Boodschappen' });
  const face = document.createElement('mh-list-face');
  Object.assign(face, { ctx: s.ctx, spec: s.tile.spec, whole: true });
  sheet.append(face);
  await s.settle();
  await face.updateComplete;
  const panel = inside(sheet, '.panel');
  const keyboard = () => panel.style.getPropertyValue('--_keyboard');
  const input = inside<HTMLInputElement>(face, '.add input');
  view.height = 500;
  view.dispatchEvent(new Event('resize'));
  expect(keyboard()).toBe('');
  input.focus();
  expect(keyboard()).toBe('300px');
  input.blur();
  await s.settle();
  expect(keyboard()).toBe('');
  input.focus();
  face.remove();
  expect(keyboard()).toBe('');
});

// ----- the menu of a line and of the list -----

/** The page, with the menu that hangs over everything; `off`: without a right to the settings. */
async function page(lines: (string | Line)[], how: How = {}) {
  const s = await setup(lines, how);
  const menu = await mount<HTMLElementTagNameMap['mh-float-menu']>('mh-float-menu');
  s.lists.access.menu.mockImplementation((anchor, label, groups) => menu.ask(anchor, label, groups));
  const inner = () => menu.shadowRoot!.querySelector<MhMenu>('mh-menu');
  const settle = async () => { for (let i = 0; i < 2; i += 1) { await s.settle(); await menu.updateComplete; await inner()?.updateComplete; } };
  await settle();
  const item = (text: string) => s.all('.item').find((one) => one.querySelector('.text')?.textContent!.trim() === text)!;
  const dots = (text: string) => item(text).querySelector<HTMLButtonElement>('.dots')!;
  const choices = () => [...inner()?.shadowRoot!.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []];
  const labels = () => choices().map((one) => `${one.textContent!.trim()}${one.getAttribute('aria-disabled') === 'true' ? ' (off)' : ''}`);
  const label = () => inner()?.shadowRoot!.querySelector('[role="menu"]')?.getAttribute('aria-label') ?? null;
  const tap = async (target: HTMLElement) => { target.click(); await settle(); };
  const choose = async (text: string, name: string) => {
    await tap(dots(text));
    await tap(choices().find((one) => one.textContent!.trim() === name)!);
  };
  const event = async (target: HTMLElement, type: string) => {
    target.dispatchEvent(type === 'contextmenu' ? new MouseEvent(type, { bubbles: true, composed: true, cancelable: true }) : new PointerEvent(type, { bubbles: true, composed: true, cancelable: true }));
    await settle();
  };
  const hold = async (target: HTMLElement) => {
    await event(target, 'pointerdown');
    await vi.advanceTimersByTimeAsync(LONG_PRESS_MS);
    await settle();
  };
  const arrow = async (name: 'ArrowUp' | 'ArrowDown', target = s.root.activeElement as HTMLElement) => {
    const press = new KeyboardEvent('keydown', { key: name, altKey: true, bubbles: true, composed: true, cancelable: true });
    target.dispatchEvent(press);
    await settle();
    return press.defaultPrevented;
  };
  /** The field a line has become, with the text in it. */
  const edit = () => s.root.querySelector<HTMLElementTagNameMap['mh-text-field']>('.item mh-text-field');
  const write = async (text: string) => {
    const input = inside<HTMLInputElement>(edit()!, 'input');
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await settle();
  };
  const hit = async (name: string) => {
    const press = new KeyboardEvent('keydown', { key: name, bubbles: true, composed: true, cancelable: true });
    inside(edit()!, 'input').dispatchEvent(press);
    await settle();
  };
  return { ...s, menu, settle, item, dots, choices, labels, label, tap, choose, event, hold, arrow, edit, write, hit };
}
const rowOf = (store: FakeStore, id: string) => store.kept()[rowKey(id)] as { text: string; done: boolean; order: string } | undefined;

test('every line has a menu of its own, beside its box: what can be done with it, and nothing is ticked off', async () => {
  const s = await page(['Melk', 'Brood', 'Appels', { text: 'Kaas', done: true }]);
  const dots = s.dots('Brood');
  expect([dots.localName, dots.getAttribute('aria-label'), dots.getAttribute('aria-haspopup'), dots.getAttribute('aria-expanded')]).toEqual(['button', 'Menu van Brood', 'menu', 'false']);
  expect(dots.closest('[role="checkbox"]')).toBeNull();
  await s.tap(dots);
  expect([s.label(), s.labels(), s.dots('Brood').getAttribute('aria-expanded')]).toEqual(['Menu van Brood', ['Wijzigen', 'Omhoog', 'Omlaag', 'Weghalen'], 'true']);
  s.menu.dismiss();
  await s.settle();
  expect([s.dots('Brood').getAttribute('aria-expanded'), deepActiveElement() === s.dots('Brood')]).toEqual(['false', true]);
  await s.tap(s.dots('Melk'));
  expect(s.labels()).toEqual(['Wijzigen', 'Omhoog (off)', 'Omlaag', 'Weghalen']);
  s.menu.dismiss();
  await s.settle();
  await s.tap(s.dots('Appels'));
  expect(s.labels()).toEqual(['Wijzigen', 'Omhoog', 'Omlaag (off)', 'Weghalen']);
  s.menu.dismiss();
  await s.settle();
  // one that is ticked off has it as well
  await s.tap(inside(s.face, '.fold'));
  await s.tap(s.dots('Kaas'));
  expect(s.labels()).toEqual(['Wijzigen', 'Omhoog (off)', 'Omlaag (off)', 'Weghalen']);
  expect(s.store.change).not.toHaveBeenCalled();
});

test('above the choices stands which line it is about, of a long text only its beginning', async () => {
  const s = await page(['Melk', 'x'.repeat(200)]);
  const titles = () => [...inside(s.menu, 'mh-menu').shadowRoot!.querySelectorAll('.title')].map((title) => title.textContent);
  await s.tap(s.dots('Melk'));
  expect(titles()).toEqual(['Melk']);
  s.menu.dismiss();
  await s.settle();
  await s.tap(s.all('.item .dots')[1]!);
  expect(titles()).toEqual([`${'x'.repeat(40)}…`]);
});

test('holding a line, or a right click on it, opens the same menu at the same place and ticks nothing off', async () => {
  const s = await page(['Melk', 'Brood']);
  await s.hold(s.box('Brood'));
  expect(s.label()).toBe('Menu van Brood');
  // Android tells of its own menu as well: that is the same one, and the finger that is lifted ticks nothing off
  await s.event(s.box('Brood'), 'contextmenu');
  await s.event(s.box('Brood'), 'pointerup');
  await s.tap(s.box('Brood'));
  expect([s.label(), s.lists.access.menu.mock.calls.length, s.store.change.mock.calls.length]).toEqual(['Menu van Brood', 1, 0]);
  s.menu.dismiss();
  await s.settle();
  await s.event(s.box('Melk'), 'contextmenu');
  expect([s.label(), s.lists.access.menu.mock.calls.map(([anchor]) => anchor)]).toEqual(['Menu van Melk', [s.dots('Brood'), s.dots('Melk')]]);
  s.menu.dismiss();
  await s.settle();
  // a short press ticks it off, as always
  await s.event(s.box('Melk'), 'pointerdown');
  await s.event(s.box('Melk'), 'pointerup');
  await s.tap(s.box('Melk'));
  expect([s.names(), s.label()]).toEqual([['Brood'], null]);
});

test('changing a line makes it a field: Enter keeps what is typed, and the focus goes back to the line', async () => {
  const s = await page(['Melk', 'Brood', 'Appels']);
  await s.choose('Brood', 'Wijzigen');
  const field = s.edit()!;
  expect([field.value, field.label, field.words, field.maxlength]).toEqual(['Brood', 'Tekst van Brood', true, 200]);
  expect(deepActiveElement()).toBe(inside(field, 'input'));
  // the other lines are as they were
  expect(s.names()).toEqual(['Melk', 'Appels']);
  await s.write('Volkorenbrood ');
  expect(s.store.change).not.toHaveBeenCalled();
  await s.hit('Enter');
  expect([s.edit(), s.names(), s.said()]).toEqual([null, ['Melk', 'Volkorenbrood', 'Appels'], 'Gewijzigd in Volkorenbrood']);
  expect(s.store.change).toHaveBeenCalledTimes(1);
  expect(s.focused()).toBe('Volkorenbrood');
});

test('Escape changes nothing and closes only the field, and an empty field keeps the text that was there', async () => {
  const s = await page(['Melk', 'Brood']);
  const heard = vi.fn();
  document.body.addEventListener('keydown', heard);
  await s.choose('Brood', 'Wijzigen');
  await s.write('Bro');
  await s.hit('Escape');
  document.body.removeEventListener('keydown', heard);
  expect([s.edit(), s.names(), s.focused(), heard.mock.calls.length]).toEqual([null, ['Melk', 'Brood'], 'Brood', 0]);
  await s.choose('Brood', 'Wijzigen');
  await s.write('   ');
  await s.hit('Enter');
  expect([s.edit(), s.names(), s.focused()]).toEqual([null, ['Melk', 'Brood'], 'Brood']);
  expect(s.store.change).not.toHaveBeenCalled();
});

test('leaving the field keeps what is typed, and takes the focus from nothing', async () => {
  const s = await page(['Melk', 'Brood']);
  await s.choose('Brood', 'Wijzigen');
  await s.write('Volkorenbrood');
  s.box('Melk').focus();
  await s.settle();
  expect([s.edit(), s.names(), s.focused()]).toEqual([null, ['Melk', 'Volkorenbrood'], 'Melk']);
  // with a finger that is still down nothing moves under it
  await s.choose('Melk', 'Wijzigen');
  await s.write('Halfvolle melk');
  await s.event(s.box('Volkorenbrood'), 'pointerdown');
  inside(s.edit()!, 'input').blur();
  await s.settle();
  expect(s.edit()).not.toBeNull();
  await s.event(s.box('Volkorenbrood'), 'pointerup');
  await s.tap(s.box('Volkorenbrood'));
  expect([s.edit(), s.names(), rowOf(s.store, 'r2')!.done]).toEqual([null, ['Halfvolle melk'], true]);
});

test('leaving the field of a line without typing changes nothing, also when its text changed elsewhere meanwhile', async () => {
  const s = await page(['Melk', 'Brood']);
  const elsewhere = async (id: string, text: string) => {
    s.store.elsewhere([{ set: rowKey(id), value: { ...rowOf(s.store, id)!, text } }]);
    await s.settle();
  };
  await s.choose('Melk', 'Wijzigen');
  await elsewhere('r1', 'Halfvolle melk');
  // as long as nobody types it is the text of the line
  expect(s.edit()!.value).toBe('Halfvolle melk');
  await s.hit('Enter');
  expect([s.edit(), s.names(), rowOf(s.store, 'r1')!.text]).toEqual([null, ['Halfvolle melk', 'Brood'], 'Halfvolle melk']);
  await s.choose('Brood', 'Wijzigen');
  await elsewhere('r2', 'Volkoren');
  inside(s.edit()!, 'input').blur();
  await s.settle();
  expect([s.edit(), rowOf(s.store, 'r2')!.text]).toEqual([null, 'Volkoren']);
  // typed, and put back as it was: nothing was meant either
  await s.choose('Volkoren', 'Wijzigen');
  await s.write('Volkorenb');
  await elsewhere('r2', 'Speltbrood');
  expect(s.edit()!.value).toBe('Volkorenb');
  await s.write('Volkoren ');
  s.tile.remove();
  expect(rowOf(s.store, 'r2')!.text).toBe('Speltbrood');
  expect(s.store.change).not.toHaveBeenCalled();
});

test('what is typed in the field of a line counts, also when its text changed elsewhere meanwhile', async () => {
  const s = await page(['Melk']);
  await s.choose('Melk', 'Wijzigen');
  s.store.elsewhere([{ set: rowKey('r1'), value: { ...rowOf(s.store, 'r1')!, text: 'Halfvolle melk' } }]);
  await s.settle();
  await s.write('Melk');
  await s.hit('Enter');
  expect([s.names(), s.said()]).toEqual([['Melk'], 'Gewijzigd in Melk']);
  expect(s.store.change).toHaveBeenCalledTimes(1);
});

test('from one line to the next: the first is kept before the second becomes a field', async () => {
  const s = await page(['Melk', 'Brood']);
  await s.choose('Melk', 'Wijzigen');
  await s.write('Karnemelk');
  await s.choose('Brood', 'Wijzigen');
  expect([s.names(), s.edit()!.value]).toEqual([['Karnemelk'], 'Brood']);
});

test('a line that was ticked off elsewhere meanwhile stays a field, and stays ticked off when it is kept', async () => {
  const s = await page(['Melk', 'Brood', 'Appels']);
  await s.choose('Brood', 'Wijzigen');
  await s.write('Volkoren');
  s.store.elsewhere([{ set: rowKey('r2'), value: { ...rowOf(s.store, 'r2')!, done: true } }]);
  await s.settle();
  expect(s.edit()!.value).toBe('Volkoren');
  expect(deepActiveElement()).toBe(inside(s.edit()!, 'input'));
  expect(s.all('.open .item').map((item) => item.dataset['id'])).toEqual(['r1', 'r2', 'r3']);
  await s.hit('Enter');
  expect(rowOf(s.store, 'r2')).toMatchObject({ text: 'Volkoren', done: true });
  expect([s.edit(), s.names(), s.texts('.fold'), s.focused()]).toEqual([null, ['Melk', 'Appels'], ['Afgevinkt (1)'], 'Appels']);
});

test('a line that was taken away elsewhere meanwhile does not come back', async () => {
  const s = await page(['Melk', 'Brood', 'Appels']);
  await s.choose('Brood', 'Wijzigen');
  await s.write('Volkoren');
  s.store.elsewhere([{ remove: rowKey('r2') }]);
  await s.settle();
  expect([s.edit(), s.names(), rowOf(s.store, 'r2')]).toEqual([null, ['Melk', 'Appels'], undefined]);
  expect(s.store.change).not.toHaveBeenCalled();
  expect(s.focused()).toBe('Appels');
});

test('a line that is being changed stays in sight when others come in above it', async () => {
  const s = await page(many(10));
  expect(s.names()).toHaveLength(8);
  await s.choose('Regel 8', 'Wijzigen');
  s.store.elsewhere([{ set: rowKey('zz'), value: { text: 'Kaas', done: false, order: '0000h' } }]);
  await s.settle();
  expect([s.edit()!.value, s.all('.open .item').length]).toEqual(['Regel 8', 8]);
  await s.hit('Escape');
  expect(s.names()).toEqual(['Kaas', ...many(7)]);
});

test('a ticked-off line that is being changed stays a field when others come in, with as many open lines fewer as that takes', async () => {
  const add = async (s: Awaited<ReturnType<typeof page>>, ...ids: string[]) => {
    for (const id of ids) s.store.elsewhere([{ set: rowKey(id), value: { text: `Nieuw ${id}`, done: false, order: `0000${id}` } }]);
    await s.settle();
  };
  const s = await page([...many(6), { text: 'Kaas', done: true }, { text: 'Eieren', done: true }]);
  await s.tap(inside(s.face, '.fold'));
  await s.choose('Kaas', 'Wijzigen');
  await s.write('Oude k');
  await add(s, 'a');
  // seven and two are more than eight rows
  expect([s.edit()?.value, deepActiveElement() === inside(s.edit()!, 'input'), s.store.change.mock.calls.length]).toEqual(['Oude k', true, 0]);
  expect([s.all('.open .item').length, s.texts('.more'), s.all('.done .item').length]).toEqual([5, ['Nog 2 …'], 2]);
  await s.write('Oude kaas');
  await s.hit('Enter');
  expect(rowOf(s.store, 'r7')).toMatchObject({ text: 'Oude kaas', done: true });
  expect([s.edit(), s.all('.open .item').length, s.texts('.more'), s.all('.done .item').length]).toEqual([null, 7, [], 0]);

  // in a height that is given: room for four rows beside that of what was ticked off
  room = 48 + 48 + 49 + 4 * 48;
  const low = await page(['Melk', { text: 'Kaas', done: true }, { text: 'Eieren', done: true }], { spec: listSpec({}, { rows: 2 }) });
  await low.tap(inside(low.face, '.fold'));
  await low.choose('Eieren', 'Wijzigen');
  await low.write('Twaalf ei');
  await add(low, 'a', 'b');
  expect([low.edit()?.value, low.all('.open .item').length, low.texts('.more'), low.all('.done .item').length]).toEqual(['Twaalf ei', 1, ['Nog 2 …'], 2]);
  // with less room yet, the one that is being changed is still there
  room -= 2 * 48;
  await add(low, 'c');
  expect([low.edit()?.value, low.all('.open .item').length, low.texts('.more'), low.all('.done .item').length]).toEqual(['Twaalf ei', 0, ['Nog 4 …'], 1]);
  expect(low.store.change).not.toHaveBeenCalled();
});

test('folding what was ticked off keeps what is typed in it, also in a browser that leaves the focus in the field', async () => {
  const s = await page(['Melk', { text: 'Kaas', done: true }]);
  await s.tap(inside(s.face, '.fold'));
  await s.choose('Kaas', 'Wijzigen');
  await s.write('Oude kaas');
  await s.tap(inside(s.face, '.fold'));
  expect([s.edit(), s.all('.done .item').length, inside(s.face, '.fold').getAttribute('aria-expanded'), rowOf(s.store, 'r2')!.text]).toEqual([null, 0, 'false', 'Oude kaas']);
});

test('a line that is being changed stays a field where there is room for no more than one', async () => {
  room = 48 + 48 + 48;
  const s = await page(['Melk'], { spec: listSpec({}, { rows: 2 }) });
  await s.choose('Melk', 'Wijzigen');
  await s.write('Karnem');
  s.store.elsewhere([{ set: rowKey('zz'), value: { text: 'Kaas', done: false, order: '0000h' } }]);
  await s.settle();
  expect([s.edit()?.value, s.all('.open .item').length, s.store.change.mock.calls.length]).toEqual(['Karnem', 1, 0]);
});

test('a line that is being changed is kept when the tile goes, or when arranging begins', async () => {
  const s = await page(['Melk', 'Brood']);
  await s.choose('Brood', 'Wijzigen');
  await s.write('Volkoren');
  s.tile.editing = true;
  await s.settle();
  expect(rowOf(s.store, 'r2')!.text).toBe('Volkoren');
  const other = await page(['Melk', 'Brood']);
  await other.choose('Melk', 'Wijzigen');
  await other.write('Karnemelk');
  other.tile.remove();
  expect(rowOf(other.store, 'r1')!.text).toBe('Karnemelk');
});

test('a change of text that is refused is told, and the line is as it was', async () => {
  const s = await page(['Melk']);
  s.store.answer(() => 'not-allowed');
  await s.choose('Melk', 'Wijzigen');
  await s.write('Karnemelk');
  await s.hit('Enter');
  expect([s.names(), s.lists.told.map(({ text }) => text)]).toEqual([['Melk'], ['Dat mag hier niet meer; de lijst staat weer zoals op je Homey.']]);
});

test('Alt and an arrow move a line, with the focus along with it, and its new place is said', async () => {
  const s = await page(['Melk', 'Brood', 'Appels']);
  s.box('Brood').focus();
  expect(await s.arrow('ArrowDown')).toBe(true);
  expect([s.names(), s.focused(), s.said()]).toEqual([['Melk', 'Appels', 'Brood'], 'Brood', 'Brood naar plek 3']);
  await s.arrow('ArrowUp');
  await s.arrow('ArrowUp');
  expect([s.names(), s.focused(), s.said()]).toEqual([['Brood', 'Melk', 'Appels'], 'Brood', 'Brood naar plek 1']);
  s.store.change.mockClear();
  // at the top there is nowhere to go, and the page does not scroll for it either
  expect(await s.arrow('ArrowUp')).toBe(true);
  expect(s.store.change).not.toHaveBeenCalled();
  // an arrow alone is for the page
  const plain = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true, cancelable: true });
  s.box('Brood').dispatchEvent(plain);
  expect(plain.defaultPrevented).toBe(false);
});

test('the menu moves a line too, and the focus stays on its menu for the next step', async () => {
  const s = await page(['Melk', 'Brood', 'Appels']);
  await s.choose('Appels', 'Omhoog');
  expect([s.names(), s.said()]).toEqual([['Melk', 'Appels', 'Brood'], 'Appels naar plek 2']);
  expect(deepActiveElement()).toBe(s.dots('Appels'));
  await s.choose('Melk', 'Omlaag');
  expect([s.names(), s.said()]).toEqual([['Appels', 'Melk', 'Brood'], 'Melk naar plek 2']);
  // from there Alt and an arrow go on
  await s.arrow('ArrowDown');
  expect(s.names()).toEqual(['Appels', 'Brood', 'Melk']);
  expect(deepActiveElement()).toBe(s.dots('Melk'));
});

test('taking a line away can be undone, and the focus goes to the line after it', async () => {
  const s = await page(['Melk', 'Brood', 'Appels']);
  await s.choose('Brood', 'Weghalen');
  expect([s.names(), s.focused(), s.said()]).toEqual([['Melk', 'Appels'], 'Appels', 'Brood weggehaald']);
  expect(s.lists.told.map(({ text, action }) => [text, action?.label])).toEqual([['Brood weggehaald', 'Ongedaan maken']]);
  s.lists.told[0]!.action!.run();
  await s.settle();
  expect([s.names(), s.said()]).toEqual([['Melk', 'Brood', 'Appels'], 'Ongedaan gemaakt']);
  // refused, there is nothing to undo
  s.store.answer(() => 'not-allowed');
  await s.choose('Melk', 'Weghalen');
  expect([s.names(), s.lists.told.slice(1).map(({ text }) => text)]).toEqual([['Melk', 'Brood', 'Appels'], ['Dat mag hier niet meer; de lijst staat weer zoals op je Homey.']]);
});

test('after the last line was taken away with its menu the focus goes to the field only when that was done with keys', async () => {
  const key = (target: Element) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true, cancelable: true }));
  const s = await page(['Melk']);
  await s.event(s.dots('Melk'), 'pointerdown');
  await s.choose('Melk', 'Weghalen');
  expect([s.names(), s.root.activeElement]).toEqual([[], inside(s.face, '.put')]);
  const other = await page(['Melk']);
  key(other.dots('Melk'));
  await other.choose('Melk', 'Weghalen');
  expect(other.root.activeElement).toBe(field(other));
  // gone elsewhere while its menu was open
  const gone = await page(['Melk']);
  await gone.event(gone.dots('Melk'), 'pointerdown');
  await gone.tap(gone.dots('Melk'));
  gone.store.elsewhere([{ remove: rowKey('r1') }]);
  await gone.settle();
  gone.menu.dismiss();
  await gone.settle();
  expect(gone.root.activeElement).toBe(inside(gone.face, '.put'));
  // the keyboard of a touch screen has keys as well: what is typed with it tells nothing
  const typed = await page(['Melk']);
  await typed.event(typed.dots('Melk'), 'pointerdown');
  await typed.choose('Melk', 'Wijzigen');
  await typed.write('Karnemelk');
  await typed.hit('Enter');
  expect(typed.focused()).toBe('Karnemelk');
  typed.store.elsewhere([{ remove: rowKey('r1') }]);
  await typed.settle();
  expect(typed.root.activeElement).toBe(inside(typed.face, '.put'));
});

test('what was chosen for a line that is gone by then does nothing', async () => {
  const s = await page(['Melk', 'Brood']);
  await s.tap(s.dots('Brood'));
  s.store.elsewhere([{ remove: rowKey('r2') }]);
  await s.settle();
  await s.tap(s.choices().at(-1)!);
  expect([s.names(), s.lists.told, s.store.change.mock.calls.length]).toEqual([['Melk'], [], 0]);
  // the focus is on the list, not on nothing
  expect(s.focused()).toBe('Melk');
});

test('in kiosk mode ticking, adding and clearing work, and nothing else: no menus, no holding, no moving', async () => {
  const s = await page(['Melk', 'Brood', { text: 'Kaas', done: true }], { status: { kiosk: true } });
  expect(s.all('.dots').length).toBe(0);
  await s.hold(s.box('Melk'));
  await s.event(s.box('Melk'), 'pointerup');
  await s.event(s.box('Melk'), 'contextmenu');
  s.box('Brood').focus();
  await s.arrow('ArrowUp');
  expect([s.lists.access.menu.mock.calls.length, s.store.change.mock.calls.length, s.names()]).toEqual([0, 0, ['Melk', 'Brood']]);
  await s.tap(s.box('Melk'));
  await type(s, 'Rijst');
  await press(s, 'Enter');
  await s.tap(inside(s.face, '.clear'));
  expect([s.names(), s.lists.told.map(({ text }) => text)]).toEqual([['Rijst', 'Brood'], ['2 weggehaald']]);
});

test('the menu in the title opens the whole list, and its settings where that can be', async () => {
  const s = await page(['Melk', 'Brood']);
  const head = inside(s.face, '.head .dots');
  expect([head.getAttribute('aria-label'), head.getAttribute('aria-haspopup')]).toEqual(['Menu van Boodschappen', 'menu']);
  await s.tap(head);
  expect([s.label(), s.labels()]).toEqual(['Menu van Boodschappen', ['Hele lijst openen', 'Lijst instellen']]);
  await s.tap(s.choices()[0]!);
  expect(s.lists.access.open.mock.calls).toEqual([[s.tile.spec]]);
  // the window gives the focus back to where it was
  expect(deepActiveElement()).toBe(inside(s.face, '.head .dots'));
  await s.tap(inside(s.face, '.head .dots'));
  await s.tap(s.choices()[1]!);
  expect(s.lists.access.settings.mock.calls).toEqual([[s.tile.spec]]);
  Reflect.deleteProperty(s.lists.access, 'settings');
  await s.tap(inside(s.face, '.head .dots'));
  expect(s.labels()).toEqual(['Hele lijst openen']);
});

test('who may only look, and a list that is gone from the hub, have no menu on any line', async () => {
  const store = fakeStore();
  store.set({ where: 'away', may: false });
  const s = await page(['Melk', 'Brood'], { store });
  expect(s.all('.dots').length).toBe(0);
  await s.hold(s.box('Melk'));
  s.box('Melk').focus();
  await s.arrow('ArrowDown');
  expect([s.lists.access.menu.mock.calls.length, s.store.change.mock.calls.length]).toEqual([0, 0]);
  store.set({ where: 'home', may: true, stand: 'missing' });
  await s.settle();
  expect(s.all('.dots').length).toBe(0);
  store.set({ stand: 'ready' });
  await s.settle();
  expect(s.all('.dots').length).toBe(3);
});

test('without the app around it a list has no menus', async () => {
  const s = await page(['Melk']);
  Reflect.deleteProperty(s.ctx.widgets!, 'lists');
  s.face.requestUpdate();
  await s.settle();
  expect(s.all('.dots').length).toBe(0);
});

test('what the field of the list still held goes before the menu gets its place', async () => {
  const s = await page(['Melk', 'Brood'], { status: { wall: true } });
  await s.tap(inside(s.face, '.plus'));
  expect(s.root.activeElement).toBe(field(s));
  let open: boolean | null = null;
  s.lists.access.menu.mockImplementation(async () => { open = field(s) !== null; return null; });
  await s.event(s.dots('Brood'), 'pointerdown');
  await s.event(s.dots('Brood'), 'pointerup');
  await s.tap(s.dots('Brood'));
  expect(open).toBe(false);
});

test('in a sheet a line changes the same way, and Escape in its field or its menu leaves the sheet open', async () => {
  const s = await page(['Melk']);
  const sheet = await mount<HTMLElementTagNameMap['mh-sheet']>('mh-sheet', { heading: 'Boodschappen', open: true });
  const closes = vi.fn();
  sheet.addEventListener('close', closes);
  const face = document.createElement('mh-list-face');
  Object.assign(face, { ctx: s.ctx, spec: s.tile.spec, whole: true });
  sheet.append(face);
  const root = face.shadowRoot!;
  const settle = async () => { await s.settle(); await face.updateComplete; await s.settle(); };
  await settle();
  // the whole list is open already, so the list itself has no menu here
  expect([root.querySelectorAll('.head .dots').length, root.querySelectorAll('.item .dots').length]).toEqual([0, 1]);
  root.querySelector<HTMLElement>('.item .dots')!.click();
  await settle();
  const menu = s.choices()[0]!;
  menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }));
  await settle();
  expect([s.menu.open, closes.mock.calls.length]).toEqual([false, 0]);
  expect(deepActiveElement()).toBe(root.querySelector('.item .dots'));
  root.querySelector<HTMLElement>('.item .dots')!.click();
  await settle();
  s.choices()[0]!.click();
  await settle();
  const input = inside<HTMLInputElement>(root.querySelector('mh-text-field')!, 'input');
  expect(deepActiveElement()).toBe(input);
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }));
  await settle();
  expect([root.querySelector('mh-text-field'), closes.mock.calls.length]).toEqual([null, 0]);
});

test('in a pop-up a line has the same menu and the same field, and Escape in them leaves the pop-up open', async () => {
  const store = fakeStore();
  store.lines('Melk', 'Brood');
  const fake = fakeContext([]);
  const lists = fakeLists();
  const menu = await mount<HTMLElementTagNameMap['mh-float-menu']>('mh-float-menu');
  lists.access.menu.mockImplementation((anchor, label, groups) => menu.ask(anchor, label, groups));
  const ctx: UiContext = { ...fake.ctx, widgets: { boards: () => [], openBoard: () => {}, stores: fakeStores(store).client, lists: lists.access } };
  const layout = hubLayout([overview(null), board('d-2', [ownSection('own:c', [listTile('t-1')], { name: 'Lijst' })], { name: 'Keuken' })]);
  const screen = await mount<MhPopupScreen>('mh-popup-screen', { ctx });
  const closes = vi.fn();
  document.body.addEventListener('close', closes);
  const drawn = async () => { for (let i = 0; i < 8; i += 1) { await vi.advanceTimersByTimeAsync(0); await screen.updateComplete; } };
  const snapshot = fake.store.getSnapshot()!;
  screen.view = findPopup({ layout, dashboard: generateDashboard(snapshot, { grouping: 'type', locale: 'nl-NL' }), snapshot, t: fake.ctx.t }, { boardId: 'd-2', sectionId: 'own:c' });
  await drawn();
  const dots = () => deepAll(screen, '.item .dots');
  const choices = () => deepAll(menu, '[role="menuitem"]');
  const escape = async () => {
    deepActiveElement()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }));
    await drawn();
  };
  dots()[1]!.click();
  await drawn();
  expect([choices().length, deepActiveElement() === choices()[0]]).toEqual([4, true]);
  await escape();
  expect([menu.open, deepActiveElement() === dots()[1]]).toEqual([false, true]);
  dots()[1]!.click();
  await drawn();
  choices()[0]!.click();
  await drawn();
  const input = inside<HTMLInputElement>(deepAll(screen, '.item mh-text-field')[0]!, 'input');
  expect(deepActiveElement()).toBe(input);
  input.value = 'Volkoren';
  input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  await escape();
  expect(deepAll(screen, '.open .text').map((text) => text.textContent)).toEqual(['Melk', 'Brood']);
  document.body.removeEventListener('close', closes);
  expect(closes).not.toHaveBeenCalled();
});
