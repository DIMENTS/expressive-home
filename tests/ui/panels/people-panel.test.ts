// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import '../../../src/ui/panels/people-panel';
import type { MhPeoplePanel } from '../../../src/ui/panels/people-panel';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import type { ReadState } from '../../../src/widgets/live-reads';
import type { Person } from '../../../src/widgets/people';
import { inside } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

afterEach(() => { document.body.replaceChildren(); });

const person = (id: string, name: string, present: boolean | null, asleep: boolean | null = false, enabled = true): Person => ({ id, name, enabled, present, asleep });
const PEOPLE: Person[] = [
  person('u1', 'Sanne', true), person('u2', 'Joris', false), person('u3', 'Mila', true, true), person('u4', 'Oma Wil', null, null), person('u5', 'Logé', false, false, false),
];
const AT = new Date(2026, 11, 7, 13, 35).getTime();
const spec = (settings: Record<string, string | boolean> = {}, label?: string): WidgetTileSpec => ({ kind: 'widget', id: 'p-1', size: 'single', widget: 'people', settings, ...(label ? { label } : {}) });

async function setup(s: WidgetTileSpec | null, state: ReadState<Person[]> = { value: PEOPLE, at: AT, error: null }) {
  const fake = fakeContext([]);
  const listeners = new Set<(s: ReadState<Person[]>) => void>();
  const source = { get: () => state, refresh: () => {}, clear: () => {}, listen: vi.fn((listener: (s: ReadState<Person[]>) => void) => { listeners.add(listener); listener(state); return () => listeners.delete(listener); }) };
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, people: source as never };
  const panel = document.createElement('mh-people-panel') as MhPeoplePanel;
  panel.ctx = fake.ctx;
  panel.spec = s;
  document.body.append(panel);
  await panel.updateComplete;
  const rows = () => [...panel.shadowRoot!.querySelectorAll('.row')].map((row) => [row.querySelector('.letters')!.textContent!.trim(), ...[...row.querySelectorAll('.name, .word')].map((node) => node.textContent!.trim())].join(' '));
  const help = () => [...panel.shadowRoot!.querySelectorAll('.help')].map((node) => node.textContent!.trim());
  return { panel, rows, help, listeners };
}
const sheet = (panel: HTMLElement) => inside(panel, 'mh-sheet') as HTMLElement & { open: boolean; heading: string; icon: string };

test('closed while no widget asks for it, and then it reads nothing', async () => {
  const s = await setup(null);
  expect(sheet(s.panel).open).toBe(false);
  expect(s.listeners.size).toBe(0);
});

test('everyone of the widget, each with their circle, name and word, and when that was read', async () => {
  const s = await setup(spec({}, 'Thuis'));
  expect([sheet(s.panel).open, sheet(s.panel).heading, sheet(s.panel).icon]).toEqual([true, 'Thuis', 'group']);
  expect(s.rows()).toEqual(['S Sanne Thuis', 'J Joris Weg', 'M Mila Slaapt', 'OW Oma Wil Onbekend']);
  expect(s.help()).toEqual(['Bijgewerkt om 13:35']);
});

test('those chosen, and asleep as home when asleep is not shown', async () => {
  const s = await setup(spec({ who: 'u3,u2', sleep: false }));
  expect(sheet(s.panel).heading).toBe('Wie is thuis');
  expect(s.rows()).toEqual(['M Mila Thuis', 'J Joris Weg']);
});

test('the hub out of reach: what it says instead', async () => {
  const s = await setup(spec(), { value: null, at: null, error: 'no-right' });
  expect(s.rows()).toEqual([]);
  expect(s.panel.shadowRoot!.querySelector('.say')!.textContent!.trim()).toBe('Deze sleutel mag de gebruikers niet zien.');
});

test('the other reasons, as the tile says them in full', async () => {
  const said = async (error: ReadState<Person[]>['error']) => {
    const s = await setup(spec(), { value: null, at: null, error });
    const text = s.panel.shadowRoot!.querySelector('.say')!.textContent!.trim();
    s.panel.remove();
    return text;
  };
  expect(await said('none')).toBe('Je Homey heeft nog geen gebruikers.');
  expect(await said('home-only')).toBe('Alleen thuis te zien');
  expect(await said('app-may-not')).toBe('Het appje op je Homey mag dit niet lezen.');
});

test('closing stops reading', async () => {
  const s = await setup(spec());
  expect(s.listeners.size).toBe(1);
  s.panel.spec = null;
  await s.panel.updateComplete;
  expect(s.listeners.size).toBe(0);
});

test('while it is read it says so; with no one to show, it says why, as the tile does', async () => {
  const reading = await setup(spec(), { value: null, at: null, error: null });
  expect(reading.panel.shadowRoot!.querySelector('.say')!.textContent!.trim()).toBe('Even geduld…');
  reading.panel.remove();
  const nobody = await setup(spec(), { value: [], at: AT, error: null });
  expect(nobody.panel.shadowRoot!.querySelector('.say')!.textContent!.trim()).toBe('Je Homey heeft nog geen gebruikers.');
  nobody.panel.remove();
  const gone = await setup(spec({ who: 'gone' }));
  expect(gone.panel.shadowRoot!.querySelector('.say')!.textContent!.trim()).toBe('Kies wie');
});
