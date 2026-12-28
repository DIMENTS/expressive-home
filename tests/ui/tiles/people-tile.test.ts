// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import type { WidgetTileSpec } from '../../../src/dashboard/types';
import type { MhWidgetTile } from '../../../src/ui/tiles/widget-tile';
import type { MhPeopleFace } from '../../../src/ui/tiles/people-face';
import type { Density } from '../../../src/theme/types';
import type { ReadState } from '../../../src/widgets/live-reads';
import type { Person } from '../../../src/widgets/people';
import { inside } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

afterEach(() => { document.body.replaceChildren(); });

const person = (id: string, name: string, present: boolean | null, asleep: boolean | null = false, enabled = true): Person => ({ id, name, enabled, present, asleep });
const PEOPLE: Person[] = [
  person('u1', 'Sanne', true),
  person('u2', 'Joris', false),
  person('u3', 'Mila', true, true),
  person('u4', 'Oma Wil', null, null),
  person('u5', 'Daan', true),
  person('u6', 'Logé', false, false, false),
];
const spec = (size: 'single' | 'wide', settings: Record<string, string | boolean> = {}, label?: string): WidgetTileSpec =>
  ({ kind: 'widget', id: 'p-1', size, widget: 'people', settings, ...(label ? { label } : {}) });

async function setup(s: WidgetTileSpec, state: ReadState<Person[]> = { value: PEOPLE, at: 1, error: null }, { density = 'comfortable' as Density, editing = false } = {}) {
  const fake = fakeContext([]);
  const listeners = new Set<(s: ReadState<Person[]>) => void>();
  const source = { get: () => state, refresh: vi.fn(), clear: () => {}, listen: vi.fn((listener: (s: ReadState<Person[]>) => void) => { listeners.add(listener); listener(state); return () => listeners.delete(listener); }) };
  const openPeople = vi.fn();
  fake.ctx.widgets = { boards: () => [], openBoard: () => {}, people: source as never, openPeople };
  const tile = createTile(s, fake.ctx, density) as MhWidgetTile;
  tile.editing = editing;
  document.body.append(tile);
  await tile.updateComplete;
  const face = inside(tile, 'mh-people-face') as MhPeopleFace;
  await face.updateComplete;
  const root = face.shadowRoot!;
  const texts = (selector: string) => [...root.querySelectorAll(selector)].map((node) => node.textContent!.replace(/\s+/g, ' ').trim());
  // a person as their name and word, read apart
  const rows = () => [...root.querySelectorAll('.person')].map((row) => [...row.querySelectorAll('.name, .word')].map((part) => part.textContent!.trim()).join(' '));
  const avatars = (scope = '') => [...root.querySelectorAll(`${scope} .avatar`)].map((avatar) => [avatar.querySelector('.letters')!.textContent!.trim(), avatar.getAttribute('data-state'), avatar.querySelector('mh-icon')?.getAttribute('name') ?? null]);
  return { tile, face, root, texts, rows, avatars, openPeople, listeners };
}

test('narrow with two: each a circle with their letters, their name and their word, one under the other; the head says the widget', async () => {
  const s = await setup(spec('single', { who: 'u1,u2' }));
  expect(s.texts('.head .name')).toEqual(['Wie is thuis']);
  expect(inside(s.face, '.head mh-icon').getAttribute('name')).toBe('group');
  expect(s.rows()).toEqual(['Sanne Thuis', 'Joris Weg']);
  // home with a little house, away an empty ring: also to see without colour
  expect(s.avatars()).toEqual([['S', 'home', 'home'], ['J', 'away', null]]);
  expect([...s.root.querySelectorAll('.person')].every((row) => row.getAttribute('part') === 'person')).toBe(true);
});

test('wide with four: in two columns; asleep with a moon, unknown with a dashed ring', async () => {
  const s = await setup(spec('wide', { who: 'u1,u2,u3,u4' }));
  expect(inside(s.face, '.people').classList.contains('columns')).toBe(true);
  expect(s.rows()).toEqual(['Sanne Thuis', 'Joris Weg', 'Mila Slaapt', 'Oma Wil Onbekend']);
  expect(s.avatars()).toEqual([['S', 'home', 'home'], ['J', 'away', null], ['M', 'asleep', 'bedtime'], ['OW', 'unknown', null]]);
});

test('more than fit: how many are home, sleepers too, and a row of their circles; nobody home is said so', async () => {
  const narrow = await setup(spec('single', { who: 'u1,u2,u3' }));
  expect(narrow.root.querySelector('.people')).toBeNull();
  expect(narrow.texts('.summary .count')).toEqual(['2 van 3 thuis']);
  expect(narrow.avatars('.summary').map(([letters]) => letters)).toEqual(['S', 'J', 'M']);
  const wide = await setup(spec('wide'));
  expect(wide.texts('.summary .count')).toEqual(['3 van 5 thuis']);
  expect(wide.avatars('.summary').map(([letters]) => letters)).toEqual(['S', 'J', 'M', 'OW', 'D']);
  const nobody = await setup(spec('single', { who: 'u2,u4,u1' }), { value: PEOPLE.map((p) => ({ ...p, present: p.present === null ? null : false })), at: 1, error: null });
  expect(nobody.texts('.summary .count')).toEqual(['Niemand thuis']);
});

test('asleep not shown: who sleeps is home', async () => {
  const s = await setup(spec('single', { who: 'u3,u2', sleep: false }));
  expect(s.rows()).toEqual(['Mila Thuis', 'Joris Weg']);
  expect(s.avatars()[0]).toEqual(['M', 'home', 'home']);
});

test('the whole tile is one button that opens the window, also when everyone fits; a screen reader hears one sentence, and no change is announced', async () => {
  const s = await setup(spec('single', { who: 'u1,u2' }));
  const button = inside<HTMLButtonElement>(s.tile, 'button.face');
  expect(button.contains(s.face)).toBe(true);
  button.click();
  expect(s.openPeople).toHaveBeenCalledWith(s.tile.spec);
  expect(s.texts('.unseen')).toEqual(['Wie is thuis: Sanne thuis, Joris weg']);
  const shown = [...s.root.children].filter((node) => node.localName !== 'style' && !node.classList.contains('unseen'));
  expect(shown.length).toBeGreaterThan(0);
  expect(shown.every((node) => node.getAttribute('aria-hidden') === 'true')).toBe(true);
  expect(s.root.querySelector('[aria-live]')).toBeNull();
});

test('while editing a tap opens the menu of the tile, not the window', async () => {
  const s = await setup(spec('single', { who: 'u1,u2' }), undefined, { editing: true });
  expect(s.tile.shadowRoot!.querySelector('button.face.people')).toBeNull();
  inside<HTMLButtonElement>(s.tile, 'button.face').click();
  expect(s.openPeople).not.toHaveBeenCalled();
  expect(s.rows()).toEqual(['Sanne Thuis', 'Joris Weg']);
});

test('what it says when there is nobody to show', async () => {
  const say = async (state: ReadState<Person[]>, settings: Record<string, string> = {}) => {
    const s = await setup(spec('single', settings), state);
    const said = s.texts('.say');
    const loading = s.root.querySelector('.loading') !== null;
    s.tile.remove();
    return [said, loading];
  };
  expect(await say({ value: null, at: null, error: null })).toEqual([[], true]);
  expect(await say({ value: [], at: 1, error: null })).toEqual([['Je Homey heeft nog geen gebruikers.'], false]);
  expect(await say({ value: [person('x', 'Logé', true, false, false)], at: 1, error: null })).toEqual([['Je Homey heeft nog geen gebruikers.'], false]);
  expect(await say({ value: PEOPLE, at: 1, error: null }, { who: 'gone' })).toEqual([['Kies wie'], false]);
  expect(await say({ value: null, at: null, error: 'no-right' })).toEqual([['Geen recht op gebruikers'], false]);
  expect(await say({ value: null, at: null, error: 'update' })).toEqual([['Werk het appje op je Homey bij'], false]);
  expect(await say({ value: null, at: null, error: 'home-only' })).toEqual([['Alleen thuis te zien'], false]);
  // a hub without users to read, as one without users yet
  expect(await say({ value: null, at: null, error: 'none' })).toEqual([['Je Homey heeft nog geen gebruikers.'], false]);
  expect(await say({ value: null, at: null, error: 'failed' })).toEqual([['Geen verbinding'], false]);
  const refused = await setup(spec('single'), { value: null, at: null, error: 'no-right' });
  expect(refused.texts('.unseen')).toEqual(['Deze sleutel mag de gebruikers niet zien.']);
});

test('the hub out of reach after a read: the last words, faded', async () => {
  const s = await setup(spec('single', { who: 'u1,u2' }), { value: PEOPLE, at: 1, error: 'failed' });
  expect(s.rows()).toEqual(['Sanne Thuis', 'Joris Weg']);
  expect(inside(s.face, '.people').classList.contains('stale')).toBe(true);
});

test('compact: no head; narrow only the circles, wide how many are home beside them', async () => {
  const narrow = await setup(spec('single', { who: 'u1,u2' }), undefined, { density: 'compact' });
  expect(narrow.root.querySelector('.head')).toBeNull();
  expect(narrow.root.querySelector('.people')).toBeNull();
  expect(narrow.texts('.summary .count')).toEqual([]);
  expect(narrow.avatars('.summary').map(([letters]) => letters)).toEqual(['S', 'J']);
  expect(narrow.texts('.unseen')).toEqual(['Wie is thuis: Sanne thuis, Joris weg']);
  const wide = await setup(spec('wide', { who: 'u1,u2' }), undefined, { density: 'compact' });
  expect(wide.texts('.summary .count')).toEqual(['1 van 2 thuis']);
});

test('compact and narrow with more than three circles: two of them and "+N" for the others', async () => {
  const s = await setup(spec('single'), undefined, { density: 'compact' });
  const shown = PEOPLE.filter((one) => one.enabled);
  expect(shown.length).toBeGreaterThan(3);
  expect(s.avatars('.summary')).toHaveLength(2);
  expect(s.texts('.summary .more')).toEqual([`+${shown.length - 2}`]);
  // three or fewer: the circles alone
  const three = await setup(spec('single', { who: shown.slice(0, 3).map((one) => one.id).join(',') }), undefined, { density: 'compact' });
  expect(three.avatars('.summary')).toHaveLength(3);
  expect(three.texts('.summary .more')).toEqual([]);
});
