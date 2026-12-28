// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import '../../../src/ui/panels/calendar-panel';
import { createTile } from '../../../src/ui/tiles/registry';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import type { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import type { MhCalendarPanel } from '../../../src/ui/panels/calendar-panel';
import type { Density } from '../../../src/theme/types';
import { readCalendar, type Calendar } from '../../../src/widgets/calendar';
import type { ReadState } from '../../../src/widgets/live-reads';
import { mockCalendar } from '../../../src/mock/calendar';
import { fakeContext } from '../../helpers/ui-context';
import { mount, settle } from '../../helpers/mount';

// The calendar on a tile and in its window: the example house's calendar, at 11:08 on Monday 30 November 2026 in Amsterdam.

const ZONE = 'Europe/Amsterdam';
const NOW = Date.UTC(2026, 10, 30, 10, 8);
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const calendar = (): Calendar => readCalendar(mockCalendar(NOW, 'nl', ZONE))!;

function fakeSource(state: ReadState<Calendar>) {
  return { get: () => state, refresh: () => {}, listen: vi.fn((listener: (s: ReadState<Calendar>) => void) => { listener(state); return () => {}; }) };
}

const spec = (size: 'single' | 'wide', settings: WidgetTileSpec['settings'] = {}): WidgetTileSpec => ({ kind: 'widget', id: 'w-1', size, widget: 'calendar', settings });

async function setup(s: WidgetTileSpec, state: ReadState<Calendar> = { value: calendar(), at: NOW, error: null }, density: Density = 'comfortable') {
  const fake = fakeContext([]);
  const openCalendar = vi.fn();
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, calendar: fakeSource(state) as never, openCalendar };
  const tile = createTile(s, fake.ctx, density) as MhWidgetTile;
  document.body.append(tile);
  await tile.updateComplete;
  const root = tile.shadowRoot!;
  const texts = (selector: string) => [...root.querySelectorAll(selector)].map((el) => el.textContent!.replace(/\s+/g, ' ').trim());
  return { tile, root, texts, openCalendar, fake };
}

test('narrow: the next appointment, when, and how many more today', async () => {
  const s = await setup(spec('single'));
  expect(s.texts('.narrow > span')).toEqual(['Vandaag 12:00', 'Tandarts', 'nog 1 vandaag']);
  expect(s.root.querySelector('.face')!.getAttribute('aria-label')).toBe('Vandaag 12:00, Tandarts, nog 1 vandaag');
});

test('wide: today from now, what lasts all day as a label, the first one on its own surface; the place only when chosen', async () => {
  const s = await setup(spec('wide'));
  expect(s.texts('.chip')).toEqual(['Hele dag: Oud papier buiten zetten']);
  expect(s.texts('li.event .time')).toEqual(['12:00', '19:00']);
  expect(s.texts('li.event .title')).toEqual(['Tandarts', 'Voetbaltraining']);
  expect(s.root.querySelector('li.event.first .title')!.textContent).toContain('Tandarts');
  document.body.replaceChildren();
  const where = await setup(spec('wide', { location: true }));
  expect(where.texts('li.event .title small')).toEqual(['Dorpsstraat 12']);
});

test('only "busy": no title anywhere on the screen, also not for a screen reader', async () => {
  const s = await setup(spec('wide', { busy: true, location: true }));
  expect(s.texts('li.event .title')).toEqual(['Bezet', 'Bezet']);
  expect(s.root.innerHTML).not.toContain('Tandarts');
  expect(s.root.innerHTML).not.toContain('Dorpsstraat');
});

test('with the days ahead it takes two rows, and shows the days that have something', async () => {
  const s = await setup(spec('wide', { days: true }));
  expect(s.tile.hasAttribute('data-rows')).toBe(false);
  expect(s.tile.style.getPropertyValue('grid-row')).toBe('span 2');
  expect(s.texts('.day')).toEqual(['Vandaag', 'Morgen', 'Woensdag 2 december', 'Donderdag 3 december']);
});

test('without the app it says the calendar is only shown at home; without calendars where to add one', async () => {
  const away = await setup(spec('single'), { value: null, at: null, error: 'none' });
  expect(away.texts('.none')).toEqual(['Alleen thuis te zien']);
  document.body.replaceChildren();
  // the app on the hub has no key for the calendar: as it was
  const noKey = await setup(spec('single'), { value: null, at: null, error: 'app-may-not' });
  expect(noKey.texts('.none')).toEqual(['Alleen thuis te zien']);
  document.body.replaceChildren();
  // paired from outside with an app of before
  const old = await setup(spec('single'), { value: null, at: null, error: 'update' });
  expect(old.texts('.none')).toEqual(['Werk het appje op je Homey bij']);
  document.body.replaceChildren();
  const empty = await setup(spec('single'), { value: { timeZone: ZONE, calendars: [], events: [] }, at: NOW, error: null });
  expect(empty.texts('.none')).toEqual(['Voeg een agenda toe in de instellingen van het appje']);
});

test('a tap opens its window', async () => {
  const s = await setup(spec('wide'));
  s.root.querySelector<HTMLButtonElement>('button.open')!.click();
  expect(s.openCalendar).toHaveBeenCalledWith(expect.objectContaining({ widget: 'calendar' }));
});

test('the window: seven days with the whole of today, what is over dimmed, and the calendars to leave out', async () => {
  const fake = fakeContext([]);
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, calendar: fakeSource({ value: calendar(), at: NOW, error: null }) as never };
  const panel = await mount<MhCalendarPanel>('mh-calendar-panel', { ctx: fake.ctx, spec: spec('wide') });
  await settle(panel);
  const root = panel.shadowRoot!;
  const days = [...root.querySelectorAll('.day')].map((el) => el.textContent!.trim());
  expect(days).toHaveLength(7);
  expect(days[0]).toBe('Vandaag · Maandag 30 november');
  const over = [...root.querySelectorAll('li.event.over .title')].map((el) => el.textContent!.trim());
  expect(over).toEqual(['Overleg']);
  expect([...root.querySelectorAll('.filters button')].map((b) => b.textContent!.trim())).toEqual(['Gezin', 'Werk', 'Sport']);
  root.querySelector<HTMLButtonElement>('.filters button:nth-child(2)')!.click();
  await settle(panel);
  expect(root.innerHTML).not.toContain('Overleg');
});

test('away from home the calendars have no names: no buttons without a name in the window, and none to choose in the settings', async () => {
  const nameless = calendar();
  const away = { ...nameless, calendars: nameless.calendars.map((info) => ({ ...info, name: '' })) };
  const fake = fakeContext([]);
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, calendar: fakeSource({ value: away, at: NOW, error: null }) as never };
  const panel = await mount<MhCalendarPanel>('mh-calendar-panel', { ctx: fake.ctx, spec: spec('wide') });
  await settle(panel);
  expect(panel.shadowRoot!.querySelectorAll('.filters button')).toHaveLength(0);
  expect(panel.shadowRoot!.querySelectorAll('.day')).toHaveLength(7);
  const { builtInSettings } = await import('../../../src/widgets/settings');
  const choice = builtInSettings('calendar', fake.ctx.t, away.calendars).find((def) => def.id === 'calendar') as { values: { id: string }[] };
  expect(choice.values.map((value) => value.id)).toEqual(['']);
});

test('what lasts all day is a list for a screen reader, with its title read out', async () => {
  const s = await setup(spec('wide'));
  const whole = s.root.querySelector('.whole')!;
  expect(whole.getAttribute('role')).toBe('list');
  const [chip] = [...whole.querySelectorAll('[role="listitem"]')];
  expect(chip!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Hele dag: Oud papier buiten zetten');
  expect(chip!.querySelector('[aria-hidden="true"]')?.textContent ?? '').not.toContain('Oud papier');
});

test('narrow, with only what lasts all day: that is shown', async () => {
  const only = readCalendar({ timeZone: ZONE, calendars: [{ id: 'a', name: 'Gezin', colour: 1, source: 'link', updatedAt: NOW, problem: null }], events: [{ calendar: 'a', title: 'Verjaardag', location: null, startDate: '2026-11-30', endDate: '2026-12-01' }] })!;
  const s = await setup(spec('single'), { value: only, at: NOW, error: null });
  expect(s.texts('.narrow > span')).toEqual(['Vandaag', 'Verjaardag']);
});

test('the appointment that is over leaves the tile on the minute, without asking the hub again', async () => {
  const s = await setup(spec('wide'));
  expect(s.texts('li.event .title')).toEqual(['Tandarts', 'Voetbaltraining']);
  vi.setSystemTime(Date.UTC(2026, 10, 30, 11, 31));
  vi.advanceTimersByTime(60_000);
  await s.tile.updateComplete;
  expect(s.texts('li.event .title')).toEqual(['Voetbaltraining']);
});
