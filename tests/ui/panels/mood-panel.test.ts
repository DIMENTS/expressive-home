// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import '../../../src/ui/panels/mood-panel';
import type { MhMoodPanel } from '../../../src/ui/panels/mood-panel';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import type { ReadState } from '../../../src/widgets/live-reads';
import type { Mood } from '../../../src/widgets/moods';
import type { DashboardStatus } from '../../../src/ui/app/context';
import { MOOD_DONE_MS } from '../../../src/ui/tiles/mood-face';
import { inside } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';
import { cap, device, snapshot } from '../../helpers/build';

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const lamp = (id: string, zoneId: string) => device({ id, name: id, zoneId, deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: false })] });
const house = () => [lamp('ceiling', 'living'), lamp('hall-lamp', 'hall'),
  device({ id: 'lock', name: 'Voordeur', zoneId: 'hall', deviceClass: 'lock', caps: [cap('locked', { type: 'boolean', setable: true, value: true })] })];
const ROOMS = { living: { id: 'living', name: 'Woonkamer', parentId: null }, hall: { id: 'hall', name: 'Gang', parentId: null } };
const MOODS: Mood[] = [
  { id: 'evening', name: 'Avond', zone: 'living', devices: { ceiling: ['onoff'] } },
  { id: 'night', name: 'Nacht', zone: 'hall', devices: { 'hall-lamp': ['onoff'], lock: ['locked'] } },
  { id: 'movie', name: 'Film', zone: 'living', devices: { ceiling: ['onoff'] } },
  { id: 'reading', name: 'Lezen', zone: 'living', devices: { ceiling: ['onoff'] } },
];
const spec = (settings: WidgetTileSpec['settings'], label?: string): WidgetTileSpec => ({ kind: 'widget', id: 'm-1', size: 'single', widget: 'mood', settings, ...(label ? { label } : {}) });

async function setup(s: WidgetTileSpec | null, state: ReadState<Mood[]> = { value: MOODS, at: 1, error: null }, status: Partial<DashboardStatus> = {}) {
  const fake = fakeContext(house(), status);
  fake.store.load(snapshot(house(), { zones: ROOMS }));
  fake.flush();
  const listeners = new Set<(s: ReadState<Mood[]>) => void>();
  const source = { get: () => state, refresh: () => {}, clear: () => {}, listen: vi.fn((listener: (s: ReadState<Mood[]>) => void) => { listeners.add(listener); listener(state); return () => listeners.delete(listener); }) };
  const setMood = vi.fn(async (_mood: Mood, _how: { held: boolean }) => true);
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, moods: source as never, setMood };
  const panel = document.createElement('mh-mood-panel') as MhMoodPanel;
  panel.ctx = fake.ctx;
  panel.spec = s;
  document.body.append(panel);
  await panel.updateComplete;
  const pills = () => [...panel.shadowRoot!.querySelectorAll<HTMLElement & { text: string; label: string; guarded: boolean; icon: string }>('mh-hold-button.pill')];
  return { panel, pills, setMood, source, listeners, ...fake };
}
const sheet = (panel: HTMLElement) => inside(panel, 'mh-sheet') as HTMLElement & { open: boolean; heading: string; subheading: string };

test('closed while no widget asks for it, and then it reads nothing', async () => {
  const s = await setup(null);
  expect(sheet(s.panel).open).toBe(false);
  expect(s.source.listen).not.toHaveBeenCalled();
});

test('all moods of the widget, each a pill of its own that wraps, under the name of the room', async () => {
  const s = await setup(spec({ zone: 'living' }));
  expect([sheet(s.panel).open, sheet(s.panel).heading, sheet(s.panel).subheading]).toEqual([true, 'Woonkamer', 'Moods']);
  expect(s.pills().map((pill) => pill.text)).toEqual(['Avond', 'Film', 'Lezen']);
  expect(s.pills().every((pill) => pill.hasAttribute('fit') && !pill.classList.contains('spare'))).toBe(true);
});

test('a tap sets the mood the same way as on the tile; a guarded one is held, or asked about', async () => {
  const s = await setup(spec({ zone: '*' }, 'Sfeer'));
  expect(sheet(s.panel).heading).toBe('Sfeer');
  const night = s.pills().find((pill) => pill.text === 'Nacht')!;
  expect([night.guarded, night.icon, night.label]).toEqual([true, 'lock', 'Mood Nacht, Gang, houd vast of tik om te bevestigen']);
  night.dispatchEvent(new CustomEvent('ask'));
  expect(s.setMood.mock.calls[0]![1]).toEqual({ held: false });
  await vi.advanceTimersByTimeAsync(0);
  await s.panel.updateComplete;
  expect(night.icon).toBe('check');
  expect(inside(s.panel, '[role="status"]').textContent).toBe('Nacht is gezet.');
  await vi.advanceTimersByTimeAsync(MOOD_DONE_MS);
  await s.panel.updateComplete;
  expect(night.icon).toBe('lock');
});

test('closing stops reading', async () => {
  const s = await setup(spec({ zone: 'living' }));
  expect(s.listeners.size).toBe(1);
  sheet(s.panel).dispatchEvent(new CustomEvent('close'));
  s.panel.spec = null;
  await s.panel.updateComplete;
  expect(s.listeners.size).toBe(0);
});

test('nothing to show: it says so', async () => {
  const s = await setup(spec({ zone: 'attic' }));
  expect(inside(s.panel, '.say').textContent).toBe('Nog geen moods in deze kamer.');
});

test('a key that may read moods but not set them: the pills grey, a tap does nothing, and it says why', async () => {
  const s = await setup(spec({ zone: 'living' }), undefined, { missingWidgets: ['setMood'] });
  expect(s.pills().every((pill) => pill.hasAttribute('disabled'))).toBe(true);
  expect([...s.panel.shadowRoot!.querySelectorAll('.help')].map((node) => node.textContent?.trim())).toEqual(['Deze sleutel mag geen moods zetten']);
  s.pills()[0]!.dispatchEvent(new CustomEvent('go'));
  expect(s.setMood).not.toHaveBeenCalled();
});
