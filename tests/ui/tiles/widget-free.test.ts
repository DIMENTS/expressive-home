// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import { NOTHING_FREE, type FreePlaces } from '../../../src/theme/css/free-places';
import type { BoxContext } from '../../../src/ui/app/context';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import { widgetInsideStyles } from '../../../src/ui/tiles/widget-inside';
import { loadInside, type MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import { inside, settle } from '../../helpers/mount';
import { structure } from '../../helpers/structure';
import { BEHIND_WIDGETS, WHOLE_WIDGETS, WIDGETS_NOW, widgetTile } from '../../helpers/every-widget';

beforeAll(loadInside);
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); vi.setSystemTime(WIDGETS_NOW); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

const ALL = [...WHOLE_WIDGETS, ...BEHIND_WIDGETS];
/** What a widget drew, with what stands in a shadow tree of its own. */
const drawnBy = (tile: HTMLElement): string => [structure(tile), ...[...tile.shadowRoot!.querySelectorAll('*')].filter((own) => own.shadowRoot && /-face$/.test(own.localName)).map(structure)].join('\n');

test('without own CSS every widget is what it always was', async () => {
  const lines: string[] = [];
  for (const widget of ALL) for (const [name, how] of [['small', {}], ['wide', { spec: { size: 'wide' } }], ['row', { density: 'compact' }], ['arranged', { props: { editing: true } }]] as const) {
    lines.push(`## ${widget}, ${name}`, drawnBy((await widgetTile(widget, how)).tile));
    document.body.replaceChildren();
  }
  await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('fixtures/plain-widgets.snap.txt');
});

const freeing = (tile: FreePlaces['tile'], more: Partial<BoxContext> = {}): BoxContext => ({ ...PLAIN_BOX, version: 2, cssKey: 'css', house: true, free: { ...NOTHING_FREE, tile }, ...more });
const parts = (element: Element): string[] => (element.getAttribute('part') ?? '').split(' ').filter(Boolean);
/** Every element with a name, also in a face with a shadow tree of its own. */
const named = (root: ParentNode): Element[] => [...root.querySelectorAll('*')].flatMap((own) => [...(own.hasAttribute('part') ? [own] : []), ...(own.shadowRoot && /-face$/.test(own.localName) ? named(own.shadowRoot) : [])]);
const insideOf = (tile: HTMLElement): HTMLElement | null => tile.shadowRoot!.querySelector('.inside');

test('own CSS of version 1 comes to nothing of a widget, and that of version 2 can name its box', async () => {
  for (const widget of ALL) {
    const plain = drawnBy((await widgetTile(widget)).tile);
    const before = await widgetTile(widget, { box: freeing('all', { version: 1 }) });
    expect(drawnBy(before.tile)).toBe(plain);
    const { tile } = await widgetTile(widget, { box: freeing([]) });
    const box = inside(tile, '.tile');
    expect([widget, parts(box)]).toEqual([widget, ['tile', widget === 'group' ? 'on' : widget === 'care' ? 'warn' : 'off', ...(widget === 'list' ? ['wide'] : []), 'kind-widget']]);
    box.removeAttribute('part');
    expect(drawnBy(tile)).toBe(plain);
    document.body.replaceChildren();
  }
});

const PIECES: Record<(typeof WHOLE_WIDGETS)[number], string[]> = {
  clock: ['tile-value', 'tile-state'], note: ['tile-head', 'tile-icon', 'tile-name', 'tile-state'], gauge: ['tile-value', 'tile-name'],
  countdown: ['tile-head', 'tile-icon', 'tile-name', 'tile-value', 'tile-state'], board: ['tile-icon', 'tile-text', 'tile-name', 'tile-state'],
  group: ['tile-head', 'tile-icon', 'tile-text', 'tile-name', 'tile-state'], weather: ['tile-head', 'tile-icon', 'tile-value', 'tile-state'],
  energy: ['tile-head', 'tile-icon', 'tile-value', 'tile-state'], calendar: ['tile-icon', 'tile-state', 'tile-name'], care: ['tile-head', 'tile-icon', 'tile-name', 'tile-value'],
  people: ['tile-head', 'tile-icon', 'tile-name', 'person', 'person'], timeline: ['tile-head', 'tile-icon', 'tile-name', 'timeline-item'],
};

test('a widget that only shows something is there twice: for own CSS to draw, and unseen over that, as it is touched and heard', async () => {
  for (const widget of WHOLE_WIDGETS) for (const free of ['all', ['widget']] as const) for (const editing of [false, true]) {
    const plain = (await widgetTile(widget, { props: { editing } })).tile;
    const { tile } = await widgetTile(widget, { box: freeing(free), props: { editing } });
    const [own, keep] = [insideOf(tile)!, inside(tile, '.keep')];
    const state = widget === 'group' ? 'on' : widget === 'care' ? 'warn' : 'off';
    expect([widget, own.className, own.getAttribute('aria-hidden'), own.querySelectorAll('button').length]).toEqual([widget, 'outer inside', 'true', 0]);
    expect([widget, [own, ...named(own)].map((piece) => parts(piece)[0])]).toEqual([widget, ['tile-inside', 'tile-backdrop', ...PIECES[widget]]]);
    for (const piece of [own, ...named(own)]) if (parts(piece)[0]!.startsWith('tile-')) expect([widget, parts(piece).slice(1)]).toEqual([widget, [state, 'free', 'kind-widget']]);
    // the plain one, and all that is heard of it, is what it was
    const was = [...plain.shadowRoot!.querySelector('.tile')!.children].filter((child) => !child.matches('.grip, .resize')).map((child) => child.outerHTML).join('');
    expect([widget, [...keep.children].map((child) => child.outerHTML).join('').replace(/<!--.*?-->/g, '')]).toEqual([widget, was.replace(/<!--.*?-->/g, '')]);
    document.body.replaceChildren();
  }
});

test('a widget that is a button stays the one button it is, with the same name, over what own CSS draws', async () => {
  for (const [widget, asked] of [['calendar', 'openCalendar'], ['care', 'openCare'], ['people', 'openPeople'], ['timeline', 'openTimeline'], ['board', 'openBoard']] as const) {
    const { tile, did } = await widgetTile(widget, { box: freeing('all') });
    const buttons = tile.shadowRoot!.querySelectorAll('button');
    expect([widget, buttons.length, buttons[0]!.closest('.keep') !== null]).toEqual([widget, 1, true]);
    buttons[0]!.click();
    expect([widget, did[asked].mock.calls.length]).toEqual([widget, 1]);
    document.body.replaceChildren();
  }
  const { tile, actions } = await widgetTile('group', { box: freeing('all') });
  inside(tile, 'button').click();
  expect(actions.lamps).toHaveBeenCalledWith(['lamp'], false);
});

test('nothing own CSS draws of a widget catches a tap, and the plain one is cut away, not hidden: it is still heard', () => {
  const css = widgetInsideStyles.cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  expect(css).toMatch(/\.outer \{[^}]*pointer-events: none !important/);
  expect(css).toMatch(/\.keep > \.face > \* \{ clip-path: inset\(50%\); \}/);
  expect(css).toMatch(/\.keep > \* \{ z-index: var\(--layer-box-hit\); \}/);
  expect(css).not.toMatch(/\.keep[^{]*\{[^}]*(visibility|opacity)/);
});

test('of a widget that is used own CSS draws what lies behind it and its head, in the room of that; the rest keeps its own names', async () => {
  const pieces: Record<(typeof BEHIND_WIDGETS)[number], string[]> = {
    chart: ['tile-head', 'tile-icon', 'tile-name', 'tile-state', 'chart-strip'], mood: ['tile-head', 'tile-icon', 'tile-name', 'tile-state', 'mood', 'mood'],
    logic: ['tile-head', 'tile-icon', 'tile-name', 'variable', 'variable'], list: ['tile-head', 'tile-name', 'tile-state', 'list-item', 'list-item'],
  };
  for (const widget of BEHIND_WIDGETS) {
    const { tile } = await widgetTile(widget, { box: freeing('all') });
    const [own, face] = [insideOf(tile)!, inside(tile, `mh-${widget}-face`)];
    expect([widget, own.hasAttribute('part'), [...own.children].map((child) => parts(child)[0])]).toEqual([widget, false, ['tile-backdrop']]);
    expect([widget, tile.shadowRoot!.querySelectorAll(`mh-${widget}-face`).length, own.contains(face)]).toEqual([widget, 1, false]);
    const all = named(face.shadowRoot!).filter((piece) => parts(piece)[0] !== 'list' && !piece.matches('.copy'));
    expect([widget, all.map((piece) => parts(piece)[0])]).toEqual([widget, pieces[widget]]);
    // in a place it cannot get out of, with nothing in it to touch
    for (const piece of all.filter((one) => parts(one)[0]!.startsWith('tile-'))) expect([widget, piece.closest('.drawn')?.getAttribute('aria-hidden'), piece.querySelectorAll('button').length]).toEqual([widget, 'true', 0]);
    const passed = face.getAttribute('exportparts')!.split(', ');
    for (const piece of all) for (const name of parts(piece)) expect([widget, name, passed.includes(name)]).toEqual([widget, name, true]);
    // without own CSS the same face goes on
    tile.ctx = { ...tile.ctx, box: PLAIN_BOX };
    for (let i = 0; i < 3; i += 1) await settle(tile);
    expect([widget, inside(tile, `mh-${widget}-face`) === face, face.shadowRoot!.querySelector('.drawn')]).toEqual([widget, true, null]);
    document.body.replaceChildren();
  }
});

test('that something asks for attention the dashboard says itself, over what own CSS draws, and there it keeps no colours of a plain tile', async () => {
  for (const [size, words] of [['single', '.reasons'], ['wide', '.need']] as const) {
    const { tile } = await widgetTile('care', { box: freeing('all'), spec: { size } });
    const layer = inside(tile, '.layer.warned');
    expect([layer.getAttribute('aria-hidden'), layer.querySelector(words)!.textContent!.trim() !== '', named(layer).length]).toEqual(['true', true, 0]);
    expect([tile.state, parts(inside(tile, '.tile'))[1]]).toEqual(['neutral', 'warn']);
    document.body.replaceChildren();
  }
  // what cannot be switched now has a veil over it
  const { tile } = await widgetTile('group', { box: freeing('all'), status: { canControl: false } });
  expect(inside(tile, '.layer').matches('.veiled')).toBe(true);
});

/** Something to read that a test changes. */
function reading(state: object) {
  const heard = new Set<(state: object) => void>();
  return {
    get: () => state, refresh: () => {}, clear: () => {},
    listen: (listener: (state: object) => void) => { heard.add(listener); listener(state); return () => { heard.delete(listener); }; },
    tell: (next: object) => { state = next; for (const listener of [...heard]) listener(state); },
  };
}
const FAILED = { value: null, at: WIDGETS_NOW, error: 'failed' };

test.each([['weather', 'weather', '.none'], ['calendar', 'calendar', '.none'], ['energy', 'energy', '.none'], ['people', 'people', '.say'], ['timeline', 'timeline', '.say'], ['mood', 'moods', '.say'], ['logic', 'variables', '.say']] as const)(
  'what went wrong in %s is said by the plain widget, where own CSS cannot hide it, and own CSS draws again after that', async (widget, reads, line) => {
    const fine = (await widgetTile(widget)).ctx.widgets as unknown as Record<string, { get(): object } | (() => { get(): object })>;
    const value = typeof fine[reads] === 'function' ? fine[reads]().get() : fine[reads]!.get();
    document.body.replaceChildren();
    for (const size of ['single', 'wide'] as const) {
      const source = reading(value);
      const { tile } = await widgetTile(widget, { box: freeing('all'), spec: { size }, widgets: { [reads]: widget === 'energy' ? () => source : source } });
      const settled = async () => { for (let i = 0; i < 6; i += 1) await settle(tile); };
      expect([size, insideOf(tile) !== null]).toEqual([size, true]);
      source.tell(FAILED);
      await settled();
      expect([size, insideOf(tile), tile.shadowRoot!.querySelector('.keep')]).toEqual([size, null, null]);
      const root = tile.shadowRoot!.querySelector(`mh-${widget}-face`)?.shadowRoot ?? tile.shadowRoot!;
      expect(root.querySelector(line)!.textContent!.trim()).not.toBe('');
      source.tell(value);
      await settled();
      expect([size, insideOf(tile) !== null]).toEqual([size, true]);
      document.body.replaceChildren();
    }
  });

test('so it is with weather of a while ago, and with a calendar of which one could not be read', async () => {
  const fine = (await widgetTile('weather')).ctx.widgets as unknown as { weather: { get(): { value: object } }; calendar: { get(): { value: { calendars: object[] } } } };
  const weather = reading({ value: { ...fine.weather.get().value, at: WIDGETS_NOW - 3 * 3_600_000 }, at: WIDGETS_NOW, error: null });
  const { value } = fine.calendar.get();
  const calendar = reading({ value: { ...value, calendars: value.calendars.map((one) => ({ ...one, updatedAt: WIDGETS_NOW - 3_600_000, problem: 'unreachable' })) }, at: WIDGETS_NOW, error: null });
  for (const [widget, line, widgets] of [['weather', '.when-old', { weather }], ['calendar', '.more', { calendar }]] as const) {
    const { tile } = await widgetTile(widget, { box: freeing('all'), widgets });
    expect([widget, insideOf(tile), tile.shadowRoot!.querySelector(line) !== null]).toEqual([widget, null, true]);
  }
});

test('that there is nothing to show went wrong nowhere', async () => {
  for (const [widget, reads] of [['people', 'people'], ['timeline', 'timeline'], ['mood', 'moods'], ['logic', 'variables']] as const) {
    const { tile } = await widgetTile(widget, { box: freeing('all'), widgets: { [reads]: reading({ value: [], at: WIDGETS_NOW, error: null }) } });
    expect([widget, insideOf(tile) !== null]).toEqual([widget, true]);
  }
});

test('a widget that is hidden while the dashboard is arranged, one whose own file is gone, and one that fills the screen are the plain one', async () => {
  const gone = await widgetTile('own:nergens', { box: freeing('all'), props: { editing: true } });
  expect(insideOf(gone.tile)).toBeNull();
  const full = await widgetTile('app:com.example/klok', { box: freeing('all'), props: { full: true } });
  expect([insideOf(full.tile), parts(inside(full.tile, '.tile'))]).toEqual([null, []]);
  const other = await widgetTile('app:com.example/klok', { box: freeing('all') });
  expect([insideOf(other.tile)!.childElementCount, parts(insideOf(other.tile)!.children[0]!)[0]]).toEqual([1, 'tile-backdrop']);
});

test('a widget that fell back is the plain one again, only there, and its button keeps the focus', async () => {
  const { tile } = await widgetTile('people', { box: freeing('all') });
  inside(tile, 'button').focus();
  const key = (tile as unknown as { insideKey: string }).insideKey;
  tile.ctx = { ...tile.ctx, box: freeing('all', { fell: new Set([key]) }) };
  await settle(tile);
  expect([insideOf(tile), tile.shadowRoot!.activeElement?.localName]).toEqual([null, 'button']);
  // another widget, or as wide as two, is another one to measure
  const clock = await widgetTile('clock', { box: freeing('all', { fell: new Set([key]) }) });
  expect(insideOf(clock.tile)).not.toBeNull();
});

test('a widget tells once what comes of its words: right, out of the tile, or not to be read where the theme came from elsewhere', async () => {
  let low = 40;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [left, top, width, height] = this.closest('.inside') && this.matches('.time') ? [10, low, 90, 30] : this.matches('.time, .date') ? [10, 40, 90, 20] : [0, 0, 212, 112];
    return { left, top, width, height, right: left + width, bottom: top + height } as DOMRect;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(212);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(112);
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  const found = async (css: Record<string, string> = {}, editing = false): Promise<unknown[]> => {
    const report = vi.fn();
    const { tile } = await widgetTile('clock', { box: freeing(['widget'], { report, house: false }), props: { editing } });
    for (const words of tile.shadowRoot!.querySelectorAll<HTMLElement>('.time, .date')) for (const [property, value] of Object.entries({ color: 'rgb(0, 0, 0)', 'background-color': 'rgb(240, 240, 240)', ...(words.closest('.inside') ? css : {}) })) words.style.setProperty(property, value);
    for (const run of frames.splice(0)) run(0);
    tile.remove();
    return report.mock.calls.map(([key, kind, was]) => [key === (tile as unknown as { insideKey: string }).insideKey, kind, was]);
  };
  expect(await found()).toEqual([[true, 'widget', 'ok']]);
  low = 100;
  expect(await found()).toEqual([[true, 'widget', 'outside']]);
  low = 40;
  expect(await found({ color: 'rgb(10, 10, 10)', 'background-color': 'rgb(12, 12, 12)' })).toEqual([[true, 'widget', 'unreadable']]);
  expect(await found({ color: 'rgb(10, 10, 10)', 'background-color': 'rgb(12, 12, 12)' }, true)).toEqual([]);
});
