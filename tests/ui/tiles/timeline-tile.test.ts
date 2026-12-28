// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import type { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import type { MhTimelineFace } from '../../../src/ui/tiles/timeline-face';
import type { Density } from '../../../src/theme/types';
import type { ReadState } from '../../../src/widgets/live-reads';
import type { Notice } from '../../../src/widgets/timeline';
import { inside, settle } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

const MINUTE = 60_000;
const NOW = new Date(2026, 11, 6, 14, 0, 10).getTime();
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const FLOW = 'homey:manager:flow';
const notice = (id: string, ago: number, text: string, owner = FLOW, ownerName = 'Flows'): Notice => ({ id, owner, ownerName, at: NOW - ago, text });
const NOTICES: Notice[] = [
  notice('n2', 18 * MINUTE, 'Voordeur is 10 minuten open.'),
  notice('n1', 3 * MINUTE, 'De **wasmachine** is klaar.'),
  notice('n3', 3 * 60 * MINUTE - 10_000, 'Batterij van Raamsensor bijna leeg (12%).', 'homey:system', 'Homey'),
  notice('n4', 17 * 60 * MINUTE - 10_000, 'Homey is bijgewerkt.', 'homey:system', 'Homey'),
  notice('n5', 24 * 60 * MINUTE - 10_000, 'Goedemorgen is gestart.'),
  notice('n6', 48 * 60 * MINUTE, 'De vaatwasser is klaar.'),
];
const spec = (size: 'single' | 'wide', settings: Record<string, string | boolean> = {}, label?: string): WidgetTileSpec =>
  ({ kind: 'widget', id: 'tl-1', size, widget: 'timeline', settings, ...(label ? { label } : {}) });

async function setup(s: WidgetTileSpec, state: ReadState<Notice[]> = { value: NOTICES, at: NOW, error: null }, { density = 'comfortable' as Density, editing = false } = {}) {
  const fake = fakeContext([]);
  const listeners = new Set<(s: ReadState<Notice[]>) => void>();
  const source = { get: () => state, refresh: vi.fn(), clear: () => {}, listen: vi.fn((listener: (s: ReadState<Notice[]>) => void) => { listeners.add(listener); listener(state); return () => listeners.delete(listener); }) };
  const openTimeline = vi.fn();
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, timeline: source as never, openTimeline };
  const tile = createTile(s, fake.ctx, density) as MhWidgetTile;
  tile.editing = editing;
  document.body.append(tile);
  await tile.updateComplete;
  const face = inside(tile, 'mh-timeline-face') as MhTimelineFace;
  await face.updateComplete;
  const root = face.shadowRoot!;
  const texts = (selector: string) => [...root.querySelectorAll(selector)].map((node) => node.textContent!.replace(/\s+/g, ' ').trim());
  // a notification as its text and the line under it
  const items = () => [...root.querySelectorAll('.item')].map((item) => [item.querySelector('.text')!.textContent!.trim(), item.querySelector('.meta')!.textContent!.replace(/\s+/g, ' ').trim()]);
  return { tile, face, root, texts, items, openTimeline, listeners };
}

test('narrow: the newest, its text and from whom and when; the head says the widget', async () => {
  const s = await setup(spec('single'));
  expect(s.texts('.head .name')).toEqual(['Tijdlijn']);
  expect(inside(s.face, '.head mh-icon').getAttribute('name')).toBe('notifications');
  expect(s.items()).toEqual([['De wasmachine is klaar.', 'Flows · 3 min']]);
  expect([...s.root.querySelectorAll('.item')].every((item) => item.getAttribute('part') === 'timeline-item')).toBe(true);
});

test('wide: the newest two; with more lines five, also yesterday', async () => {
  const wide = await setup(spec('wide'));
  expect(wide.items()).toEqual([['De wasmachine is klaar.', 'Flows · 3 min'], ['Voordeur is 10 minuten open.', 'Flows · 18 min']]);
  wide.tile.remove();
  const more = await setup(spec('wide', { more: true }));
  expect(more.items()).toEqual([
    ['De wasmachine is klaar.', 'Flows · 3 min'],
    ['Voordeur is 10 minuten open.', 'Flows · 18 min'],
    ['Batterij van Raamsensor bijna leeg (12%).', 'Homey · 11:00'],
    ['Homey is bijgewerkt.', 'Homey · gisteren 21:00'],
    ['Goedemorgen is gestart.', 'Flows · gisteren 14:00'],
  ]);
  // narrow, more lines does nothing
  const narrow = await setup(spec('single', { more: true }));
  expect(narrow.items().length).toBe(1);
});

test('"3 min" moves on with the minute', async () => {
  const s = await setup(spec('single'));
  vi.setSystemTime(NOW + MINUTE);
  vi.advanceTimersByTime(MINUTE);
  await settle(s.tile);
  await s.face.updateComplete;
  expect(s.items()).toEqual([['De wasmachine is klaar.', 'Flows · 4 min']]);
});

test('from whom: only those chosen', async () => {
  const s = await setup(spec('wide', { from: 'homey:system' }));
  expect(s.items().map(([text]) => text)).toEqual(['Batterij van Raamsensor bijna leeg (12%).', 'Homey is bijgewerkt.']);
});

test('the whole tile is one button that opens the window; a screen reader hears one sentence, and no change is announced', async () => {
  const s = await setup(spec('wide', {}, 'Meldingen'));
  const button = inside<HTMLButtonElement>(s.tile, 'button.face');
  expect(button.contains(s.face)).toBe(true);
  button.click();
  expect(s.openTimeline).toHaveBeenCalledWith(s.tile.spec);
  expect(s.texts('.unseen')).toEqual(['Meldingen: De wasmachine is klaar. (Flows, 3 min); Voordeur is 10 minuten open. (Flows, 18 min)']);
  const shown = [...s.root.children].filter((node) => node.localName !== 'style' && !node.classList.contains('unseen'));
  expect(shown.length).toBeGreaterThan(0);
  expect(shown.every((node) => node.getAttribute('aria-hidden') === 'true')).toBe(true);
  expect(s.root.querySelector('[aria-live]')).toBeNull();
});

test('while editing a tap opens the menu of the tile, not the window', async () => {
  const s = await setup(spec('single'), undefined, { editing: true });
  expect(s.tile.shadowRoot!.querySelector('button.face.timeline')).toBeNull();
  inside<HTMLButtonElement>(s.tile, 'button.face').click();
  expect(s.openTimeline).not.toHaveBeenCalled();
  expect(s.items().length).toBe(1);
});

test('what it says when there is nothing to show', async () => {
  const say = async (state: ReadState<Notice[]>, settings: Record<string, string> = {}) => {
    const s = await setup(spec('single', settings), state);
    const said = s.texts('.say');
    const loading = s.root.querySelector('.loading') !== null;
    s.tile.remove();
    return [said, loading];
  };
  expect(await say({ value: null, at: null, error: null })).toEqual([[], true]);
  expect(await say({ value: [], at: NOW, error: null })).toEqual([['Nog geen meldingen'], false]);
  expect(await say({ value: NOTICES, at: NOW, error: null }, { from: 'homey:app:gone' })).toEqual([['Nog geen meldingen'], false]);
  expect(await say({ value: null, at: null, error: 'no-right' })).toEqual([['Geen recht op meldingen'], false]);
  expect(await say({ value: null, at: null, error: 'update' })).toEqual([['Werk het appje op je Homey bij'], false]);
  expect(await say({ value: null, at: null, error: 'home-only' })).toEqual([['Alleen thuis te zien'], false]);
  // a hub without notifications at all, as one without notifications yet
  expect(await say({ value: null, at: null, error: 'none' })).toEqual([['Nog geen meldingen'], false]);
  expect(await say({ value: null, at: null, error: 'failed' })).toEqual([['Geen verbinding'], false]);
  const refused = await setup(spec('single'), { value: null, at: null, error: 'no-right' });
  expect(refused.texts('.unseen')).toEqual(['Deze sleutel mag geen meldingen zien.']);
});

test('the hub out of reach after a read: the last notifications, faded', async () => {
  const s = await setup(spec('single'), { value: NOTICES, at: NOW, error: 'failed' });
  expect(s.items().length).toBe(1);
  expect(inside(s.face, '.items').classList.contains('stale')).toBe(true);
});

test('compact: no head; one line with the newest and when, narrow and wide', async () => {
  const narrow = await setup(spec('single'), undefined, { density: 'compact' });
  expect(narrow.root.querySelector('.head')).toBeNull();
  expect(narrow.items()).toEqual([['De wasmachine is klaar.', '3 min']]);
  expect(narrow.texts('.unseen')).toEqual(['Tijdlijn: De wasmachine is klaar. (Flows, 3 min)']);
  const wide = await setup(spec('wide', { more: true }), undefined, { density: 'compact' });
  expect(wide.items()).toEqual([['De wasmachine is klaar.', 'Flows · 3 min']]);
});
