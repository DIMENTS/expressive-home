// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import '../../../src/ui/panels/timeline-panel';
import type { MhTimelinePanel } from '../../../src/ui/panels/timeline-panel';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import type { ReadState } from '../../../src/widgets/live-reads';
import type { Notice } from '../../../src/widgets/timeline';
import { inside } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

const MINUTE = 60_000;
const NOW = new Date(2026, 11, 6, 14, 0, 10).getTime();
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const notice = (id: string, ago: number, text: string, owner = 'homey:manager:flow', ownerName = 'Flows'): Notice => ({ id, owner, ownerName, at: NOW - ago, text });
const NOTICES: Notice[] = [
  notice('n1', 3 * MINUTE, 'De **wasmachine** is klaar.'),
  notice('n3', 3 * 60 * MINUTE - 10_000, 'Batterij van Raamsensor bijna leeg (12%).', 'homey:system', 'Homey'),
  notice('n4', 17 * 60 * MINUTE - 10_000, 'Homey is bijgewerkt.', 'homey:system', 'Homey'),
  notice('n6', 48 * 60 * MINUTE, 'De vaatwasser is klaar.'),
];
const AT = new Date(2026, 11, 6, 13, 59).getTime();
const spec = (settings: Record<string, string | boolean> = {}, label?: string): WidgetTileSpec => ({ kind: 'widget', id: 'tl-1', size: 'wide', widget: 'timeline', settings, ...(label ? { label } : {}) });

async function setup(s: WidgetTileSpec | null, state: ReadState<Notice[]> = { value: NOTICES, at: AT, error: null }) {
  const fake = fakeContext([]);
  const listeners = new Set<(s: ReadState<Notice[]>) => void>();
  const source = { get: () => state, refresh: () => {}, clear: () => {}, listen: vi.fn((listener: (s: ReadState<Notice[]>) => void) => { listeners.add(listener); listener(state); return () => listeners.delete(listener); }) };
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, timeline: source as never };
  const panel = document.createElement('mh-timeline-panel') as MhTimelinePanel;
  panel.ctx = fake.ctx;
  panel.spec = s;
  document.body.append(panel);
  await panel.updateComplete;
  const root = panel.shadowRoot!;
  // each group as its title and its notifications, each as its text and the line under it
  const groups = () => [...root.querySelectorAll('section')].map((section) => [section.querySelector('h3')!.textContent!.trim(),
    ...[...section.querySelectorAll('.item')].map((item) => `${item.querySelector('.text')!.textContent!.trim()} | ${item.querySelector('.meta')!.textContent!.trim()}`)]);
  const texts = (selector: string) => [...root.querySelectorAll(selector)].map((node) => node.textContent!.trim());
  return { panel, root, groups, texts, listeners };
}
const sheet = (panel: HTMLElement) => inside(panel, 'mh-sheet') as HTMLElement & { open: boolean; heading: string; subheading: string; icon: string };

test('closed while no widget asks for it, and then it reads nothing', async () => {
  const s = await setup(null);
  expect(sheet(s.panel).open).toBe(false);
  expect(s.listeners.size).toBe(0);
});

test('the notifications of the widget in today and earlier, with when it was read, and where to clear them', async () => {
  const s = await setup(spec({}, 'Meldingen'));
  expect([sheet(s.panel).open, sheet(s.panel).heading, sheet(s.panel).icon, sheet(s.panel).subheading]).toEqual([true, 'Meldingen', 'notifications', 'Bijgewerkt om 13:59']);
  expect(s.groups()).toEqual([
    ['Vandaag', 'De wasmachine is klaar. | Flows · 3 min', 'Batterij van Raamsensor bijna leeg (12%). | Homey · 11:00'],
    ['Eerder', 'Homey is bijgewerkt. | Homey · gisteren 21:00', 'De vaatwasser is klaar. | Flows · vrijdag 14:00'],
  ]);
  expect([...s.root.querySelectorAll('.item')].every((item) => item.getAttribute('part') === 'timeline-item')).toBe(true);
  expect(s.texts('.help')).toEqual(['De laatste 50 meldingen. Wissen doe je in de Homey-app.']);
});

test('only those chosen, at most fifty; a group without any is not there', async () => {
  const s = await setup(spec({ from: 'homey:system' }));
  expect(sheet(s.panel).heading).toBe('Tijdlijn');
  expect(s.groups().map(([title, ...items]) => [title, items.length])).toEqual([['Vandaag', 1], ['Eerder', 1]]);
  s.panel.remove();
  const many = Array.from({ length: 70 }, (_, i) => notice(`m${i}`, i * MINUTE, `Melding ${i}`));
  const full = await setup(spec(), { value: many, at: AT, error: null });
  expect(full.root.querySelectorAll('.item').length).toBe(50);
  expect(full.groups().map(([title]) => title)).toEqual(['Vandaag']);
});

test('nothing to show: what it says instead', async () => {
  const empty = await setup(spec(), { value: [], at: AT, error: null });
  expect(empty.texts('.say')).toEqual(['Nog geen meldingen']);
  expect(empty.root.querySelectorAll('section').length).toBe(0);
  empty.panel.remove();
  const s = await setup(spec(), { value: null, at: null, error: 'no-right' });
  expect(s.texts('.say')).toEqual(['Deze sleutel mag geen meldingen zien.']);
  expect(sheet(s.panel).subheading).toBe('');
});

test('the other reasons, as the tile says them in full', async () => {
  for (const [error, text] of [['none', 'Nog geen meldingen'], ['home-only', 'Alleen thuis te zien'], ['app-may-not', 'Het appje op je Homey mag dit niet lezen.']] as const) {
    const s = await setup(spec(), { value: null, at: null, error });
    expect(s.texts('.say'), error).toEqual([text]);
    s.panel.remove();
  }
});

test('the hub out of reach after a read: the last notifications, faded', async () => {
  const s = await setup(spec(), { value: NOTICES, at: AT, error: 'failed' });
  expect(s.groups().length).toBe(2);
  expect(inside(s.panel, '.groups').classList.contains('stale')).toBe(true);
});

test('closing stops reading', async () => {
  const s = await setup(spec());
  expect(s.listeners.size).toBe(1);
  s.panel.spec = null;
  await s.panel.updateComplete;
  expect(s.listeners.size).toBe(0);
});

test('while it is read it says so; and "3 min" moves on with the minute while it is open', async () => {
  const reading = await setup(spec(), { value: null, at: null, error: null });
  expect(reading.texts('.say')).toEqual(['Even geduld…']);
  reading.panel.remove();
  const s = await setup(spec());
  expect(s.groups()[0]![1]).toBe('De wasmachine is klaar. | Flows · 3 min');
  await vi.advanceTimersByTimeAsync(2 * MINUTE);
  await s.panel.updateComplete;
  expect(s.groups()[0]![1]).toBe('De wasmachine is klaar. | Flows · 5 min');
});
