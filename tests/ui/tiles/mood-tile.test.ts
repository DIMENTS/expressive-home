// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import type { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import { MOOD_EVERY_MS, MOOD_DONE_MS, type MhMoodFace } from '../../../src/ui/tiles/mood-face';
import type { Density } from '../../../src/theme/types';
import type { DashboardStatus } from '../../../src/ui/app/context';
import type { ReadState } from '../../../src/widgets/live-reads';
import type { Mood } from '../../../src/widgets/moods';
import { inside } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';
import { cap, device, snapshot } from '../../helpers/build';

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const lamp = (id: string, name: string, zoneId: string) => device({ id, name, zoneId, deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: false })] });
const house = () => [
  lamp('ceiling', 'Plafond', 'living'), lamp('reading', 'Leeslamp', 'living'), lamp('hall-lamp', 'Ganglamp', 'hall'),
  device({ id: 'lock', name: 'Voordeur', zoneId: 'hall', deviceClass: 'lock', caps: [cap('locked', { type: 'boolean', setable: true, value: true })] }),
];
const mood = (id: string, name: string, zone: string, devices: Mood['devices']): Mood => ({ id, name, zone, devices });
const MOODS: Mood[] = [
  mood('evening', 'Avond', 'living', { ceiling: ['onoff'], reading: ['onoff'] }),
  mood('movie', 'Film', 'living', { ceiling: ['onoff'] }),
  mood('night', 'Nacht', 'hall', { 'hall-lamp': ['onoff'], lock: ['locked'] }),
  mood('reading', 'Lezen', 'living', { reading: ['onoff'] }),
];
const ROOMS = { living: { id: 'living', name: 'Woonkamer', parentId: null }, hall: { id: 'hall', name: 'Gang', parentId: null } };

function fakeSource(state: ReadState<Mood[]>) {
  return { get: () => state, refresh: () => {}, clear: () => {}, listen: vi.fn((listener: (s: ReadState<Mood[]>) => void) => { listener(state); return () => {}; }) };
}
const spec = (size: 'single' | 'wide', settings: WidgetTileSpec['settings'] = {}, label?: string): WidgetTileSpec =>
  ({ kind: 'widget', id: 'm-1', size, widget: 'mood', settings, ...(label ? { label } : {}) });

async function setup(s: WidgetTileSpec, state: ReadState<Mood[]> = { value: MOODS, at: 1, error: null }, density: Density = 'comfortable', editing = false, status: Partial<DashboardStatus> = {}) {
  const fake = fakeContext(house(), status);
  fake.store.load(snapshot(house(), { zones: ROOMS }));
  fake.flush();
  const setMood = vi.fn(async (_mood: Mood, _how: { held: boolean }) => true);
  const openMoods = vi.fn();
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, moods: fakeSource(state) as never, setMood, openMoods };
  const tile = createTile(s, fake.ctx, density) as MhWidgetTile;
  tile.editing = editing;
  document.body.append(tile);
  await tile.updateComplete;
  const face = inside(tile, 'mh-mood-face') as MhMoodFace;
  await face.updateComplete;
  const root = face.shadowRoot!;
  const texts = (selector: string) => [...root.querySelectorAll(selector)].map((node) => node.textContent!.replace(/\s+/g, ' ').trim());
  // the pills, without the copy of the first that is there to be measured only
  const pills = () => [...root.querySelectorAll<HTMLElement & { text: string; label: string; guarded: boolean; icon: string }>('mh-hold-button.pill:not(.copy)')];
  const settle = async () => { await vi.advanceTimersByTimeAsync(0); await face.updateComplete; };
  return { tile, face, root, texts, pills, setMood, openMoods, settle, ...fake };
}

test('narrow: the room in the head, and a pill as wide as its name for each mood of that room, in the order of Homey', async () => {
  const s = await setup(spec('single', { zone: 'living' }));
  expect(s.texts('.head .name')).toEqual(['Woonkamer']);
  expect(inside(s.face, '.head mh-icon').getAttribute('name')).toBe('palette');
  // the name and what it is share a line that wraps: without room for both, "Moods" goes, not the name of the room
  expect([...inside(s.face, '.head .titles').children].map((node) => node.className)).toEqual(['name', 'kind']);
  expect(s.pills().map((pill) => pill.text)).toEqual(['Avond', 'Film', 'Lezen']);
  expect(s.pills().every((pill) => pill.hasAttribute('fit'))).toBe(true);
  expect(s.pills().map((pill) => pill.label)).toEqual(['Mood Avond, Woonkamer', 'Mood Film, Woonkamer', 'Mood Lezen, Woonkamer']);
  expect(s.pills().some((pill) => pill.guarded)).toBe(false);
  expect(inside(s.tile, 'mh-mood-face').getAttribute('exportparts')).toContain('mood');
  expect(s.pills()[0]!.getAttribute('part')).toBe('mood');
});

test('a tap sets the mood, shows a tick for a moment and says so; a second one within two seconds does nothing', async () => {
  const s = await setup(spec('single', { zone: 'living' }));
  s.pills()[0]!.dispatchEvent(new CustomEvent('go'));
  expect(s.setMood).toHaveBeenCalledTimes(1);
  expect(s.setMood.mock.calls[0]![0].id).toBe('evening');
  expect(s.setMood.mock.calls[0]![1]).toEqual({ held: false });
  await s.settle();
  expect([s.pills()[0]!.icon, s.pills()[0]!.hasAttribute('main')]).toEqual(['check', true]);
  expect(s.texts('[role="status"]')).toEqual(['Avond is gezet.']);
  s.pills()[1]!.dispatchEvent(new CustomEvent('go'));
  expect(s.setMood).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(MOOD_EVERY_MS);
  await s.face.updateComplete;
  s.pills()[1]!.dispatchEvent(new CustomEvent('go'));
  expect(s.setMood).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(MOOD_DONE_MS);
  await s.face.updateComplete;
  expect(s.pills().map((pill) => pill.icon)).toEqual(['', '', '']);
});

test('a mood that did not go shows no tick', async () => {
  const s = await setup(spec('single', { zone: 'living' }));
  s.setMood.mockResolvedValueOnce(false);
  s.pills()[0]!.dispatchEvent(new CustomEvent('go'));
  await s.settle();
  expect(s.pills()[0]!.icon).toBe('');
  expect(s.texts('[role="status"]')).toEqual(['']);
});

test('a mood that sets a lock is guarded: held it is set at once, a short tap goes to the question', async () => {
  const s = await setup(spec('single', { zone: 'hall' }));
  const [night] = s.pills();
  expect([night!.guarded, night!.icon, night!.label]).toEqual([true, 'lock', 'Mood Nacht, Gang, houd vast of tik om te bevestigen']);
  night!.dispatchEvent(new CustomEvent('go'));
  expect(s.setMood.mock.calls[0]![1]).toEqual({ held: true });
  await vi.advanceTimersByTimeAsync(MOOD_EVERY_MS);
  night!.dispatchEvent(new CustomEvent('ask'));
  expect(s.setMood.mock.calls[1]![1]).toEqual({ held: false });
});

test('all rooms: each mood says its own room; the widget is named as it is', async () => {
  const s = await setup(spec('wide', { zone: '*' }));
  expect(s.texts('.head .name')).toEqual(['Moods']);
  expect(s.pills().map((pill) => pill.label)).toEqual(['Mood Avond, Woonkamer', 'Mood Film, Woonkamer', 'Mood Nacht, Gang, houd vast of tik om te bevestigen', 'Mood Lezen, Woonkamer']);
  const named = await setup(spec('wide', { zone: 'living' }, 'Sfeer'));
  expect(named.texts('.head .name')).toEqual(['Sfeer']);
});

test('compact: no head; the pills fill the tile and still say the room', async () => {
  const s = await setup(spec('single', { zone: 'living' }), undefined, 'compact');
  expect(s.root.querySelector('.head')).toBeNull();
  expect(s.pills()[0]!.label).toBe('Mood Avond, Woonkamer');
});

test('more than fit: the last pill is "+N" and opens the window with all of them', async () => {
  const widths = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('pills') ? 200 : this.classList.contains('plus') ? 48 : 80;
  });
  try {
    const s = await setup(spec('single', { zone: 'living' }));
    s.face.requestUpdate();
    await s.face.updateComplete;
    await s.face.updateComplete;
    // 80 + 8 + 48 fit in 200; 80 + 8 + 80 + 8 + 48 do not
    expect(s.pills().filter((pill) => !pill.classList.contains('spare')).map((pill) => pill.text)).toEqual(['Avond']);
    const plus = inside<HTMLButtonElement>(s.face, 'button.plus');
    expect(plus.textContent!.trim()).toBe('+2');
    expect(plus.getAttribute('aria-label')).toBe('Alle 3 moods van Woonkamer');
    plus.click();
    expect(s.openMoods).toHaveBeenCalledWith(s.tile.spec);
    // what does not fit cannot be reached by the keys either; nor can the copy that measures the first
    expect(s.pills().filter((pill) => pill.classList.contains('spare')).length).toBe(2);
    expect([...s.root.querySelectorAll<HTMLElement & { text: string }>('.pill.copy')].map((pill) => [pill.text, pill.classList.contains('spare'), pill.getAttribute('aria-hidden')])).toEqual([['Avond', true, 'true']]);
  } finally {
    widths.mockRestore();
  }
});

test('a first mood too long for the row stands cut short beside "+N", never "+N" alone', async () => {
  const widths = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains('pills')) return 200;
    if (this.classList.contains('plus')) return 48;
    return (this as HTMLElement & { text?: string }).text === 'Avond' ? 400 : 80;
  });
  try {
    const s = await setup(spec('single', { zone: 'living' }));
    for (let i = 0; i < 3; i += 1) { s.face.requestUpdate(); await s.face.updateComplete; }
    expect(s.pills().filter((pill) => !pill.classList.contains('spare')).map((pill) => pill.text)).toEqual(['Avond']);
    expect(inside(s.face, '.pills').classList.contains('squeeze')).toBe(true);
    expect(inside(s.face, 'button.plus').textContent!.trim()).toBe('+2');
  } finally {
    widths.mockRestore();
  }
});

test('what it says when there is nothing to tap', async () => {
  const say = async (state: ReadState<Mood[]>, settings: WidgetTileSpec['settings'] = { zone: 'living' }) => {
    const s = await setup(spec('single', settings), state);
    const said = s.texts('.say');
    const loading = s.root.querySelector('.loading') !== null;
    s.tile.remove();
    return [said, loading];
  };
  expect(await say({ value: null, at: null, error: null })).toEqual([[], true]);
  expect(await say({ value: [], at: 1, error: null }, {})).toEqual([['Nog geen moods. Maak ze in de Homey-app.'], false]);
  expect(await say({ value: MOODS, at: 1, error: null }, { zone: 'attic' })).toEqual([['Nog geen moods in deze kamer.'], false]);
  expect(await say({ value: null, at: null, error: 'no-right' })).toEqual([['Geen recht op moods'], false]);
  expect(await say({ value: null, at: null, error: 'update' })).toEqual([['Werk het appje op je Homey bij'], false]);
  expect(await say({ value: null, at: null, error: 'home-only' })).toEqual([['Alleen thuis te zien'], false]);
  // a hub without moods at all, as one without moods yet
  expect(await say({ value: null, at: null, error: 'none' })).toEqual([['Nog geen moods. Maak ze in de Homey-app.'], false]);
  expect(await say({ value: null, at: null, error: 'failed' })).toEqual([['Geen verbinding'], false]);
  const refused = await setup(spec('single', { zone: 'living' }), { value: null, at: null, error: 'no-right' });
  expect(refused.texts('p.unseen')).toEqual(['Deze sleutel mag geen moods zien.']);
});

test('the hub out of reach after a read: the last moods, faded, still to tap', async () => {
  const s = await setup(spec('single', { zone: 'living' }), { value: MOODS, at: 1, error: 'failed' });
  expect(s.pills().map((pill) => pill.text)).toEqual(['Avond', 'Film', 'Lezen']);
  expect(inside(s.face, '.pills').classList.contains('stale')).toBe(true);
});

test('while editing nothing is set: the pills are only to look at', async () => {
  const s = await setup(spec('single', { zone: 'living' }), undefined, 'comfortable', true);
  expect(s.pills()).toEqual([]);
  expect(s.texts('.pill:not(.copy)')).toEqual(['Avond', 'Film', 'Lezen']);
});

test('a pill that changes width, as with its tick, has the pills measured again, not only a tile that does', async () => {
  const observed = new Set<Element>();
  vi.stubGlobal('ResizeObserver', class { observe(element: Element): void { observed.add(element); } disconnect(): void { observed.clear(); } });
  try {
    const s = await setup(spec('wide', { zone: 'living' }));
    s.face.requestUpdate();
    await s.face.updateComplete;
    const watched = [...observed].map((element) => element.className);
    expect(watched).toContain('pills');
    expect(s.pills().every((pill) => observed.has(pill))).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('put somewhere else on the page the pills are measured again when the tile changes width', async () => {
  const watching = new Map<{ told(): void }, Set<Element>>();
  vi.stubGlobal('ResizeObserver', class {
    constructor(readonly told: () => void) { watching.set(this, new Set()); }
    observe(element: Element): void { watching.get(this)!.add(element); }
    disconnect(): void { watching.get(this)!.clear(); }
  });
  let room = 600;
  const widths = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('pills') ? room : this.classList.contains('plus') ? 48 : 80;
  });
  try {
    const s = await setup(spec('single', { zone: 'living' }));
    const fits = () => s.pills().filter((pill) => !pill.classList.contains('spare')).map((pill) => pill.text);
    expect(fits()).toEqual(['Avond', 'Film', 'Lezen']);
    document.body.appendChild(document.createElement('div')).append(s.tile);
    await s.tile.updateComplete;
    await s.face.updateComplete;
    room = 200;
    for (const [observer, elements] of watching) if (elements.has(inside(s.face, '.pills'))) observer.told();
    await s.face.updateComplete;
    expect(fits()).toEqual(['Avond']);
  } finally {
    widths.mockRestore();
    vi.unstubAllGlobals();
  }
});

test('the face takes the whole tile, also where the tile lays out in a row, as on a phone: else the pills measure a box of their own width', async () => {
  const s = await setup(spec('single', { zone: 'living' }));
  expect(getComputedStyle(s.face).flexGrow).toBe('1');
});

test('a key that may read moods but not set them: the pills grey, a tap does nothing, and it says why', async () => {
  const s = await setup(spec('wide', { zone: 'living' }), undefined, 'comfortable', false, { missingWidgets: ['setMood'] });
  expect(s.pills().length).toBeGreaterThan(0);
  expect(s.pills().every((pill) => pill.hasAttribute('disabled'))).toBe(true);
  expect(s.texts('.note')).toEqual(['Deze sleutel mag geen moods zetten']);
  s.pills()[0]!.dispatchEvent(new CustomEvent('go'));
  s.pills()[0]!.dispatchEvent(new CustomEvent('ask'));
  expect(s.setMood).not.toHaveBeenCalled();
  s.tile.remove();
  // with the right, nothing of that
  const may = await setup(spec('wide', { zone: 'living' }));
  expect(may.pills().some((pill) => pill.hasAttribute('disabled'))).toBe(false);
  expect(may.texts('.note')).toEqual([]);
});

test('the same mood set again is said again: what a screen reader hears goes empty first', async () => {
  const s = await setup(spec('single', { zone: 'living' }));
  s.pills()[0]!.dispatchEvent(new CustomEvent('go'));
  await s.settle();
  await vi.advanceTimersByTimeAsync(MOOD_EVERY_MS);
  await s.face.updateComplete;
  const status = s.root.querySelector('[role="status"]')!;
  const heard: string[] = [];
  new MutationObserver(() => heard.push(status.textContent!.trim())).observe(status, { childList: true, characterData: true, subtree: true });
  s.pills()[0]!.dispatchEvent(new CustomEvent('go'));
  for (let i = 0; i < 3; i += 1) await s.settle();
  expect(heard).toEqual(['', 'Avond is gezet.']);
});

test('measuring settles: a pill made anew, without its width yet, does not set the pills going back and forth', async () => {
  let measured = 0;
  const proto = customElements.get('mh-mood-face')!.prototype as unknown as { measure(): void };
  const measure = proto.measure;
  const counted = vi.spyOn(proto, 'measure').mockImplementation(function (this: unknown) {
    measured += 1;
    if (measured > 50) throw new Error('measured without end');
    measure.call(this);
  });
  const widths = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains('pills')) return 150;
    if (this.classList.contains('plus')) return 48;
    // drawn only after the face measured: until then without a width
    return (this as HTMLElement & { hasUpdated?: boolean }).hasUpdated ? 80 : 0;
  });
  try {
    const s = await setup(spec('single', { zone: 'living' }));
    for (let i = 0; i < 5; i += 1) { s.face.requestUpdate(); await s.face.updateComplete; }
    expect(measured).toBeLessThan(20);
    expect(s.pills().filter((pill) => !pill.classList.contains('spare')).map((pill) => pill.text)).toEqual(['Avond']);
  } finally {
    widths.mockRestore();
    counted.mockRestore();
  }
});
