// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import { MhWidgetPanel, type WidgetPicks } from '../../../src/ui/panels/widget-panel';
import type { WidgetSettingValue, WidgetTileSpec } from '../../../src/dashboard/types';
import type { Device, Zone } from '../../../src/homey/types';
import { t } from '../../../src/i18n';
import type { TileLayout } from '../../../src/layout/types';
import { roomPicks } from '../../../src/ui/model/widget-picks';
import type { MhFoldRow } from '../../../src/ui/parts/fold-row';
import type { ChoiceOption } from '../../../src/ui/parts/choice-group';
import { builtInSettings, ownSettings } from '../../../src/widgets/settings';
import { chosenOf } from '../../../src/widgets/chosen';
import { normalizeWidgetSettings } from '../../../src/widgets/widget-ref';
import { pickedValue } from '../../../src/widgets/picked';
import { parseWidgetFile, spanOf, type WidgetFile } from '../../../src/widgets/widget-file';
import type { PickFileDetail } from '../../../src/ui/panels/pick-file';
import { climate, plainLamp, plug } from '../../dashboard/samples';
import { busyTime } from '../../helpers/busy-for';
import { fakeFiles, filesContext } from '../../helpers/files';
import { inside, key, mount, record, settle } from '../../helpers/mount';
import { asPicked } from '../../helpers/picked';
import { fakeContext } from '../../helpers/ui-context';

// The settings that a widget of the second version can have: a room, a kind, a few devices, and the sizes it can have.

afterEach(() => { document.body.replaceChildren(); });

const file = (settings: Record<string, unknown>[], more: Record<string, unknown> = {}): WidgetFile => {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'card', name: 'Kamerkaart', html: '', css: '', js: '', settings, permissions: ['devices', 'boards', 'assets', 'storage'], ...more });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
};
const ROOM = { id: 'room', type: 'zone', title: 'Kamer' };
const LAMPS = { id: 'lamps', type: 'class', title: 'Welke lampen', kind: 'lights', zone: 'room' };
const SOME = { id: 'some', type: 'devices', title: 'Apparaten' };

const zone = (id: string, name: string, parentId: string | null, order: number): Zone => ({ id, name, parentId, order });
const lamp = (id: string, name: string, zoneId: string | null): Device => ({ ...plainLamp, id, name, zoneId });
const socket = (id: string, name: string, zoneId: string | null): Device => ({ ...plug, id, name, zoneId });
const houseOf = (devices: Device[], zones: Zone[]) => ({ devices: Object.fromEntries(devices.map((one) => [one.id, one])), zones: Object.fromEntries(zones.map((one) => [one.id, one])) });
// by its name the attic comes first, in the order of the house last
const HOUSE = houseOf([
  lamp('l-1', 'Leeslamp', 'living'), lamp('l-2', 'Hanglamp', 'living'), lamp('l-3', 'Spot', 'living'), socket('p-1', 'Televisie', 'living'),
  lamp('l-4', 'Werkblad', 'kitchen'), socket('p-2', 'Oven', 'kitchen'), lamp('l-5', 'Voorraadlamp', 'pantry'), { ...climate, id: 's-1', name: 'Meter', zoneId: 'hall' }, socket('p-3', 'Los', null),
], [zone('home', 'Thuis', null, 0), zone('living', 'Woonkamer', 'home', 1), zone('kitchen', 'Keuken', 'home', 2), zone('pantry', 'Voorraadkast', 'kitchen', 3), zone('hall', 'Gang', 'home', 4), zone('attic', 'Atelier', 'home', 5)]);
type House = typeof HOUSE;

const tile = (settings: Record<string, WidgetSettingValue>, more: Partial<TileLayout> = {}): TileLayout =>
  ({ id: 't-1', spec: { kind: 'widget', id: 't-1', size: 'single', widget: 'own:card', settings }, size: 'single', label: null, icon: null, source: 'device', ...more });
const picksOf = (house: House): WidgetPicks => ({
  boards: [{ id: 'd-1', name: 'Slaapkamer', icon: 'bed' }], devices: Object.values(house.devices).map(({ id, name }) => ({ id, title: name })), switchable: [], capabilities: () => [], flows: [],
  rooms: roomPicks(house, 'nl-NL'), house,
});

type Panel = HTMLElement & { tile: TileLayout; updateComplete: Promise<unknown> };
type Patch = { patch: Partial<TileLayout> };

/** The panel as the app has it: what it reports is kept, and given back. */
async function open(widget: WidgetFile, settings: Record<string, WidgetSettingValue> = {}, { house = HOUSE, ...more }: { house?: House } & Record<string, unknown> = {}) {
  const panel = await mount<Panel>('mh-widget-panel', {
    open: true, t, tile: tile(asPicked(widget, settings)), settings: ownSettings(widget, 'nl'), sectionName: 'Woonkamer', widgetTitle: 'Kamerkaart', picks: picksOf(house), span: spanOf(widget), ...more,
  });
  const patches = record<Patch>(panel, 'set-tile');
  panel.addEventListener('set-tile', (event) => { panel.tile = { ...panel.tile, ...(event as CustomEvent<Patch>).detail.patch }; });
  const wait = async () => { for (let i = 0; i < 3; i += 1) await settle(panel); };
  const spec = () => panel.tile.spec as WidgetTileSpec;
  return {
    panel, patches, wait, settings: () => spec().settings,
    given: () => chosenOf(widget, spec(), house),
    ...at(panel, wait),
  };
}
const text = (element: Element | null | undefined): string => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
function at(panel: Panel, wait: () => Promise<void>) {
  const section = (title: string): HTMLElement => {
    const found = [...panel.shadowRoot!.querySelectorAll('section')].find((one) => text(one.querySelector('h3')) === title);
    if (!found) throw new Error(`no ${title}`);
    return found;
  };
  const row = (title: string): MhFoldRow => section(title).querySelector<MhFoldRow>('mh-fold-row')!;
  const lists = (title: string) => [...section(title).querySelectorAll<HTMLElement & { options: ChoiceOption[]; value: string; label: string }>('mh-radio-list')];
  return {
    section, row, lists,
    said: (title: string): string[] => [row(title).heading, row(title).sub],
    unfold: async (title: string) => { inside(row(title), 'summary').click(); await wait(); await wait(); },
    option: async (title: string, id: string, list = 0) => { const parts = lists(title)[list]!; await settle(parts as never); return inside(parts, [id, pickedValue('class', id), pickedValue('board', id)].map((one) => `[data-id="${CSS.escape(one)}"]`).join()); },
    options: (title: string, list = 0): string[] => lists(title)[list]!.options.map(({ label, disabled }) => (disabled ? `${label} (uit)` : label)),
    ticks: (title: string) => [...section(title).querySelectorAll<HTMLElement>('[role="checkbox"]')],
  };
}

test('a room is chosen from the rooms of the house in its order, with how many devices there are; those inside it come along', async () => {
  const p = await open(file([ROOM]));
  expect(p.said('Kamer')).toEqual(['Nog niets gekozen', '']);
  expect([p.row('Kamer').label, p.row('Kamer').open]).toEqual(['Kamer', false]);
  // what can be chosen is only drawn once it is asked for
  expect(p.lists('Kamer')).toEqual([]);
  await p.unfold('Kamer');
  expect(p.options('Kamer')).toEqual(['Thuis · 8 apparaten', 'Woonkamer · 4 apparaten', 'Keuken · 3 apparaten', 'Voorraadkast · 1 apparaat', 'Gang · 1 apparaat', 'Atelier']);
  (await p.option('Kamer', 'kitchen')).click();
  await p.wait();
  expect(p.settings()).toEqual({ room: 'kitchen/*' });
  expect(p.given().devices.sort()).toEqual(['l-4', 'l-5', 'p-2']);
  expect(p.said('Kamer')).toEqual(['Keuken', '3 apparaten · ook wat er later bij komt']);
  // choosing folds it, with the focus on the row
  expect([p.row('Kamer').open, p.panel.shadowRoot!.activeElement]).toEqual([false, p.row('Kamer')]);
  expect(p.patches).toHaveLength(1);
});

test('the rooms inside a room can be left out, and only a room that has them asks', async () => {
  const p = await open(file([ROOM]), { room: 'kitchen/*' });
  const inner = () => p.section('Kamer').querySelector<HTMLElement & { checked: boolean; label: string }>('mh-switch');
  expect([inner()!.checked, inner()!.label]).toEqual([true, 'Ook de kamers daarbinnen']);
  inner()!.dispatchEvent(new CustomEvent('change', { detail: { checked: false } }));
  await p.wait();
  expect(p.settings()).toEqual({ room: 'kitchen' });
  expect(p.said('Kamer')).toEqual(['Keuken', '2 apparaten · ook wat er later bij komt']);
  expect(inner()!.checked).toBe(false);
  inner()!.dispatchEvent(new CustomEvent('change', { detail: { checked: true } }));
  await p.wait();
  expect(p.settings()).toEqual({ room: 'kitchen/*' });
  await p.unfold('Kamer');
  (await p.option('Kamer', 'hall')).click();
  await p.wait();
  expect(p.settings()).toEqual({ room: 'hall' });
  expect(p.said('Kamer')).toEqual(['Gang', '1 apparaat · ook wat er later bij komt']);
  expect(inner()).toBeNull();
  await p.unfold('Kamer');
  (await p.option('Kamer', 'attic')).click();
  await p.wait();
  expect(p.said('Kamer')).toEqual(['Atelier', 'Nog geen apparaten · ook wat er later bij komt']);
});

test('choosing the room again that is chosen folds the list and changes nothing', async () => {
  const p = await open(file([ROOM]), { room: 'kitchen' });
  await p.unfold('Kamer');
  (await p.option('Kamer', 'kitchen')).click();
  await p.wait();
  expect([p.row('Kamer').open, p.patches]).toEqual([false, []]);
});

test('a room that is gone says so, and gives nothing', async () => {
  const p = await open(file([ROOM]), { room: 'cellar/*' });
  expect(p.said('Kamer')).toEqual(['(weg)', '']);
  expect(p.section('Kamer').querySelector('mh-switch')).toBeNull();
  await p.unfold('Kamer');
  expect(p.lists('Kamer')[0]!.value).toBe('');
});

test('more devices in a room than a widget gets is said beside it', async () => {
  const many = houseOf(Array.from({ length: 240 }, (_, i) => lamp(`l-${i}`, `Lamp ${i}`, 'living')), [zone('living', 'Woonkamer', null, 0)]);
  const p = await open(file([ROOM]), { room: 'living' }, { house: many });
  expect(p.said('Kamer')[1]).toBe('240 apparaten · ook wat er later bij komt');
  expect(text(p.section('Kamer').querySelector('.help'))).toBe('Deze kamer heeft 240 apparaten; de widget krijgt de eerste 200.');
});

test('with the arrows one goes past the rooms with the list open; Enter and space choose and fold it', async () => {
  const p = await open(file([ROOM]), { room: 'living' });
  await p.unfold('Kamer');
  key(await p.option('Kamer', 'living'), 'ArrowDown');
  await p.wait();
  expect([p.settings(), p.row('Kamer').open]).toEqual([{ room: 'kitchen/*' }, true]);
  key(await p.option('Kamer', 'kitchen'), 'Enter');
  await p.wait();
  expect([p.settings(), p.row('Kamer').open, p.panel.shadowRoot!.activeElement]).toEqual([{ room: 'kitchen/*' }, false, p.row('Kamer')]);
  await p.unfold('Kamer');
  key(await p.option('Kamer', 'hall'), ' ');
  await p.wait();
  expect([p.settings(), p.row('Kamer').open]).toEqual([{ room: 'hall' }, false]);
});

test('a kind is chosen in the room or in the whole house, with what it is now', async () => {
  const p = await open(file([ROOM, LAMPS]));
  expect(p.said('Welke lampen')).toEqual(['Nog niets gekozen', '']);
  await p.unfold('Welke lampen');
  // without a room the first cannot be chosen, and says why
  expect(p.options('Welke lampen')).toEqual(['Alle lampen in deze kamer · Kies eerst een kamer. (uit)', 'Alle lampen in huis']);
  (await p.option('Welke lampen', 'lights@here')).click();
  await p.wait();
  expect([p.settings(), p.row('Welke lampen').open]).toEqual([{}, true]);
  (await p.option('Welke lampen', 'lights')).click();
  await p.wait();
  expect([p.settings(), p.row('Welke lampen').open]).toEqual([{ lamps: pickedValue('class', 'lights') }, false]);
  expect(p.said('Welke lampen')).toEqual(['Alle lampen in huis', 'Nu 5: Hanglamp, Leeslamp en nog 3']);
  await p.unfold('Kamer');
  (await p.option('Kamer', 'kitchen')).click();
  await p.wait();
  await p.unfold('Welke lampen');
  expect(p.options('Welke lampen')).toEqual(['Alle lampen in deze kamer', 'Alle lampen in huis']);
  (await p.option('Welke lampen', 'lights@here')).click();
  await p.wait();
  expect(p.said('Welke lampen')).toEqual(['Alle lampen in deze kamer', 'Nu 2: Werkblad, Voorraadlamp']);
  expect(p.settings()).toEqual({ room: 'kitchen/*', lamps: pickedValue('class', 'lights@here') });
  // what stands there is what the widget gets
  expect(p.given().groups['lamps']).toEqual(['l-4', 'l-5']);
});

test('a kind says when there is none now, and when the room it keeps to is not there', async () => {
  const none = await open(file([ROOM, LAMPS]), { room: 'hall', lamps: 'lights@here' });
  expect(none.said('Welke lampen')).toEqual(['Alle lampen in deze kamer', 'Nu geen']);
  const gone = await open(file([ROOM, LAMPS]), { room: 'cellar', lamps: 'lights@here' });
  expect(gone.said('Welke lampen')).toEqual(['Alle lampen in deze kamer', 'Kies eerst een kamer.']);
});

test('a kind that keeps to no room is only of the whole house', async () => {
  const p = await open(file([{ ...LAMPS, zone: undefined }]));
  await p.unfold('Welke lampen');
  expect(p.options('Welke lampen')).toEqual(['Alle lampen in huis']);
});

test('where the file leaves the kind open, the kind comes first; then where', async () => {
  const p = await open(file([ROOM, { ...LAMPS, id: 'kind', kind: undefined, title: 'Soort' }]), { room: 'living' });
  await p.unfold('Soort');
  expect(p.lists('Soort').map(({ label }) => label)).toEqual(['Welke soort']);
  expect(p.options('Soort').slice(0, 3)).toEqual(['Lampen', 'Stekkers en schakelaars', 'Klimaatapparaten']);
  expect(p.options('Soort')).toHaveLength(10);
  (await p.option('Soort', 'switches')).click();
  await p.wait();
  // half a choice is no choice yet: the widget gets nothing before it is whole
  expect([p.patches, p.row('Soort').open, p.row('Soort').heading]).toEqual([[], true, 'Nog niets gekozen']);
  expect(p.options('Soort', 1)).toEqual(['Alle stekkers en schakelaars in deze kamer', 'Alle stekkers en schakelaars in huis']);
  (await p.option('Soort', 'switches@here', 1)).click();
  await p.wait();
  expect([p.settings(), p.row('Soort').open]).toEqual([{ room: 'living', kind: pickedValue('class', 'switches@here') }, false]);
  expect(p.said('Soort')).toEqual(['Alle stekkers en schakelaars in deze kamer', 'Nu 1: Televisie']);
  // another kind stays where it was
  await p.unfold('Soort');
  (await p.option('Soort', 'lights')).click();
  await p.wait();
  expect([p.settings(), p.row('Soort').open]).toEqual([{ room: 'living', kind: pickedValue('class', 'lights@here') }, true]);
});

test('a kind left open that keeps to no room is chosen at once', async () => {
  const p = await open(file([{ id: 'kind', type: 'class', title: 'Soort' }]));
  await p.unfold('Soort');
  (await p.option('Soort', 'lights')).click();
  await p.wait();
  expect([p.settings(), p.row('Soort').open, p.said('Soort')[0]]).toEqual([{ kind: pickedValue('class', 'lights') }, false, 'Alle lampen in huis']);
});

test('devices are ticked per room, with how many of how many; at the most the others are off', async () => {
  const p = await open(file([{ ...SOME, max: 3 }]));
  expect(p.said('Apparaten')).toEqual(['Nog niets gekozen', '0 van 3 gekozen']);
  await p.unfold('Apparaten');
  expect([...p.section('Apparaten').querySelectorAll('h4')].map(text)).toEqual(['Woonkamer', 'Keuken', 'Voorraadkast', 'Gang', 'Zonder kamer']);
  expect(p.ticks('Apparaten').map(text)).toEqual(['Hanglamp', 'Leeslamp', 'Spot', 'Televisie', 'Oven', 'Werkblad', 'Voorraadlamp', 'Meter', 'Los']);
  // each room is a group with a name of its own
  expect([...p.section('Apparaten').querySelectorAll('[role="group"]')].map((group) => group.getAttribute('aria-label'))[1]).toBe('Keuken');
  // nine need no search
  expect(p.section('Apparaten').querySelector('mh-text-field')).toBeNull();
  for (const name of ['Televisie', 'Los', 'Leeslamp']) {
    p.ticks('Apparaten').find((one) => text(one) === name)!.click();
    await p.wait();
  }
  expect(p.settings()).toEqual({ some: 'p-1,p-3,l-1' });
  // ticking leaves the list open: more can follow
  expect([p.row('Apparaten').open, ...p.said('Apparaten')]).toEqual([true, 'Televisie, Los, Leeslamp', '3 van 3 gekozen']);
  const shut = () => p.ticks('Apparaten').filter((one) => one.getAttribute('aria-disabled') === 'true').map(text);
  expect(shut()).toEqual(['Hanglamp', 'Spot', 'Oven', 'Werkblad', 'Voorraadlamp', 'Meter']);
  p.ticks('Apparaten')[0]!.click();
  await p.wait();
  expect(p.patches).toHaveLength(3);
  p.ticks('Apparaten').find((one) => text(one) === 'Los')!.click();
  await p.wait();
  expect([p.settings(), shut()]).toEqual([{ some: 'p-1,l-1' }, []]);
});

test('devices of one kind are the only ones to choose from; what is gone can still be unticked', async () => {
  const p = await open(file([{ ...SOME, kind: 'switches' }]), { some: 'gone,p-2' });
  expect(p.said('Apparaten')).toEqual(['(weg), Oven', '2 van 12 gekozen']);
  await p.unfold('Apparaten');
  expect(p.ticks('Apparaten').map(text)).toEqual(['Televisie', 'Oven', 'Los', '(weg)']);
  p.ticks('Apparaten').at(-1)!.click();
  await p.wait();
  expect(p.settings()).toEqual({ some: 'p-2' });
  expect(p.ticks('Apparaten').map(text)).not.toContain('(weg)');
});

test('from thirteen devices on there is a field to find one, by its name or its room', async () => {
  const count = (n: number) => houseOf([...Array.from({ length: n - 1 }, (_, i) => lamp(`l-${i}`, `Lamp ${i + 1}`, 'living')), socket('p-1', 'Oven', 'kitchen')], Object.values(HOUSE.zones));
  const few = await open(file([SOME]), {}, { house: count(12) });
  await few.unfold('Apparaten');
  expect(few.section('Apparaten').querySelector('mh-text-field')).toBeNull();
  const p = await open(file([SOME]), { some: 'l-1' }, { house: count(13) });
  await p.unfold('Apparaten');
  const field = p.section('Apparaten').querySelector<HTMLElement & { label: string }>('mh-text-field')!;
  expect(field.label).toBe('Zoek een apparaat');
  // on the background of a row it would not be seen
  expect([MhWidgetPanel.styles].flat(9).map((one) => (one as { cssText?: string }).cssText ?? '').join(' ')).toMatch(/\.folded \{[^}]*--field-bg: var\(--sheet-bg\)/);
  const find = async (value: string) => { field.dispatchEvent(new CustomEvent('input', { detail: { value } })); await p.wait(); return p.ticks('Apparaten').map(text); };
  expect(await find('ove')).toEqual(['Oven']);
  expect(await find('KEUK')).toEqual(['Oven']);
  expect(await find('lamp 1')).toEqual(['Lamp 1', 'Lamp 10', 'Lamp 11', 'Lamp 12']);
  // what is looked for changes nothing of what is chosen
  expect([p.said('Apparaten')[1], p.patches]).toEqual(['1 van 12 gekozen', []]);
  expect(await find('zolder')).toEqual([]);
  const nothing = p.section('Apparaten').querySelector('.none')!;
  expect([text(nothing), nothing.getAttribute('role')]).toEqual(['Geen apparaat met die naam', 'status']);
});

test('a setting may be called like something that every object has', async () => {
  const p = await open(file([ROOM, { ...SOME, id: 'constructor' }, { id: 'valueOf', type: 'class', title: 'Soort', zone: 'room' }]), { room: 'living' },
    { house: houseOf(Array.from({ length: 13 }, (_, i) => lamp(`l-${i}`, `Lamp ${i + 1}`, 'living')), Object.values(HOUSE.zones)) });
  await p.unfold('Apparaten');
  expect(p.ticks('Apparaten')).toHaveLength(13);
  p.ticks('Apparaten')[0]!.click();
  await p.wait();
  expect(p.settings()).toEqual({ room: 'living', constructor: 'l-0' });
  // no kind was chosen yet, so it is not asked where
  expect(p.row('Soort').icon).toBe('category');
  await p.unfold('Soort');
  expect(p.lists('Soort')).toHaveLength(1);
});

test('nor has a search list found anything before it was asked, whatever its setting is called', async () => {
  const panel = await mount<Panel>('mh-widget-panel', { open: true, t, tile: tile({}), settings: [{ id: 'constructor', type: 'autocomplete', title: 'Kanaal' }], picks: picksOf(HOUSE) });
  expect(panel.shadowRoot!.querySelector('mh-text-field')).not.toBeNull();
  expect(panel.shadowRoot!.querySelectorAll('[data-choice]')).toHaveLength(0);
});

test('a house without rooms, or without such devices, has nothing to choose', async () => {
  const p = await open(file([ROOM, SOME]), {}, { house: houseOf([], []) });
  for (const title of ['Kamer', 'Apparaten']) expect([...p.section(title).children].map(text)).toEqual([title, 'Nog niets gekozen']);
});

test('a dashboard is chosen as for a link, and what cannot be chosen yet says that nothing is', async () => {
  const p = await open(file([{ id: 'board', type: 'board', title: 'Dashboard' }, { id: 'store', type: 'store', title: 'Notitie' }, { id: 'photo', type: 'asset', title: 'Achtergrond' }]));
  expect(p.options('Dashboard')).toEqual(['Slaapkamer']);
  for (const title of ['Notitie', 'Achtergrond']) expect([...p.section(title).children].map(text)).toEqual([title, 'Nog niets gekozen']);
  (await p.option('Dashboard', 'd-1')).click();
  await p.wait();
  expect(p.settings()).toEqual({ board: pickedValue('board', 'd-1') });
});

test('a text that is typed is kept, but never as a choice of the window itself', async () => {
  const p = await open(file([{ id: 'title', type: 'text', title: 'Titel' }]));
  const type = async (value: string): Promise<void> => {
    p.panel.shadowRoot!.querySelector('mh-text-field')!.dispatchEvent(new CustomEvent('input', { detail: { value } }));
    await p.wait();
  };
  await type('lights');
  await type(pickedValue('class', 'lights'));
  expect(p.settings()).toEqual({ title: 'lights' });
});

describe('what an earlier version of the widget kept', () => {
  const STORE = '0123456789abcdef'.repeat(2);
  const old = (n: number): Record<string, WidgetSettingValue> => Object.fromEntries(Array.from({ length: n }, (_, i) => [`old${i}`, i]));
  const choose = async (settings: Record<string, WidgetSettingValue>, files = [ROOM]) => {
    const p = await open(file(files), settings);
    await p.unfold('Kamer');
    (await p.option('Kamer', 'hall')).click();
    await p.wait();
    // as it is read again from what was kept
    return normalizeWidgetSettings(p.settings());
  };

  test('makes room for a new choice, the oldest first: what was chosen is still there when the page opens again', async () => {
    expect(await choose(old(12))).toEqual({ ...Object.fromEntries(Object.entries(old(12)).slice(1)), room: 'hall' });
    expect(await choose({ title: 'x', ...old(11) }, [{ id: 'title', type: 'text', title: 'Titel' }, ROOM])).toEqual({ title: 'x', ...Object.fromEntries(Object.entries(old(11)).slice(1)), room: 'hall' });
  });

  test('stays while there is room, for when that version comes back', async () => {
    expect(await choose(old(11))).toEqual({ ...old(11), room: 'hall' });
  });

  test('what keeps the things of the widget goes last', async () => {
    expect(await choose({ store: STORE, ...old(11) })).toEqual({ store: STORE, ...Object.fromEntries(Object.entries(old(11)).slice(1)), room: 'hall' });
  });
});

test('its size is one row, with the two choices of always in it, within what the widget can have', async () => {
  const widget = file([], { sizes: { cols: [2, 3], rows: [1, 2] } });
  const p = await open(widget, {}, { tile: tile({}, { size: 'wide', cols: 2, rows: 2 }) });
  expect(p.said('Grootte')).toEqual(['2\u00a0×\u00a02 tegels', 'Breedte 2, hoogte 2']);
  await p.unfold('Grootte');
  const groups = [...p.section('Grootte').querySelectorAll<HTMLElement & { options: ChoiceOption[]; label: string; value: string }>('mh-choice-group')];
  expect(groups.map(({ label, value, options }) => [label, value, options.filter(({ disabled }) => !disabled).map(({ id }) => id)])).toEqual([['Breedte', '2', ['2', '3']], ['Hoogte', '2', ['1', '2']]]);
  groups[0]!.dispatchEvent(new CustomEvent('change', { detail: { value: '3' } }));
  await p.wait();
  expect(p.patches.map(({ patch }) => patch)).toEqual([{ cols: 3 }]);
  expect([p.row('Grootte').open, ...p.said('Grootte')]).toEqual([true, '3\u00a0×\u00a02 tegels', 'Breedte 3, hoogte 2']);
});

test('in a panel there is no size, and any other widget has the two choices as they were', async () => {
  const panel = await open(file([]), {}, { inPanel: true });
  expect(() => panel.section('Grootte')).toThrow();
  const clock = await mount<Panel>('mh-widget-panel', { open: true, t, tile: { ...tile({}), spec: { ...tile({}).spec, widget: 'clock' } }, settings: builtInSettings('clock', t), picks: picksOf(HOUSE) });
  expect(clock.shadowRoot!.querySelector('mh-fold-row')).toBeNull();
  expect(clock.shadowRoot!.querySelectorAll('mh-choice-group')).toHaveLength(2);
});

test('another tile begins with every row folded', async () => {
  const p = await open(file([ROOM, SOME]));
  await p.unfold('Kamer');
  await p.unfold('Apparaten');
  expect([p.row('Kamer').open, p.row('Apparaten').open]).toEqual([true, true]);
  p.panel.tile = { ...tile({}), id: 't-2', spec: { ...tile({}).spec, id: 't-2' } };
  await p.wait();
  expect([p.row('Kamer').open, p.row('Apparaten').open]).toEqual([false, false]);
});

test('a house of two hundred devices is drawn within a tenth of a second', async () => {
  const rooms = Array.from({ length: 24 }, (_, i) => zone(`z-${i}`, `Kamer ${i}`, i % 4 === 0 ? null : `z-${i - (i % 4)}`, i));
  const large = houseOf(Array.from({ length: 200 }, (_, i) => (i % 2 ? lamp : socket)(`d-${i}`, `Apparaat ${i}`, `z-${i % 24}`)), rooms);
  const widget = file([ROOM, LAMPS, { ...LAMPS, id: 'kind', kind: undefined, title: 'Soort' }, SOME]);
  const once = async (): Promise<number> => {
    const start = busyTime();
    await open(widget, { room: 'z-0/*', lamps: 'lights@here', kind: 'switches', some: 'd-1,d-2' }, { house: large });
    const took = busyTime() - start;
    document.body.replaceChildren();
    return took;
  };
  // the best of a few: what runs for the first time is slower
  let quickest = Infinity;
  for (let i = 0; i < 10 && quickest >= 100; i += 1) quickest = Math.min(quickest, await once());
  expect(quickest).toBeLessThan(100);
  // the long list only comes once it is asked for
  const p = await open(widget, {}, { house: large });
  expect(p.ticks('Apparaten')).toHaveLength(0);
  await p.unfold('Apparaten');
  expect(p.ticks('Apparaten')).toHaveLength(200);
});

describe('a file of the house', () => {
  const PHOTO = { id: 'photo', type: 'asset', title: 'Achtergrond' };
  const [LAKE, KB] = [{ name: 'avondmeer', bytes: 212 * 1024 }, 1024];
  const chose = (name: string): string => pickedValue('asset', `asset:${name}`);

  /** The panel of a widget with one such setting; whatever is asked for is given `answer`, by a window that notes what that was. */
  async function choosing(files: Parameters<typeof fakeFiles>[0], setting: Record<string, unknown> = PHOTO, settings: Record<string, WidgetSettingValue> = {}) {
    const source = fakeFiles(files);
    const { ctx } = fakeContext([]);
    const p = await open(file([setting]), settings, { ctx: { ...ctx, files: filesContext(source) } });
    source.onChange(() => { (p.panel as unknown as { ctx: typeof ctx }).ctx = { ...ctx, files: filesContext(source) }; });
    const asked: PickFileDetail[] = [];
    p.panel.addEventListener('pick-file', (event) => { event.preventDefault(); asked.push((event as CustomEvent<PickFileDetail>).detail); });
    const title = String(setting['title']);
    const row = (): HTMLElement => p.section(title).querySelector<HTMLElement>('button.file')!;
    return {
      ...p, source, asked, row,
      said: (): string[] => [text(row().querySelector('.text > :not(small, .unseen)')), text(row().querySelector('small'))],
      lines: (): string[] => [...p.section(title).querySelectorAll('.help')].map(text),
      nothing: () => p.section(title).querySelector<HTMLElement & { label: string }>('mh-button'),
      give: async (ref: string | null): Promise<void> => { asked.at(-1)!.done(ref); await p.wait(); },
    };
  }

  test('a tap asks for one in the window with the files, and what comes back is kept as a choice', async () => {
    const p = await choosing([LAKE]);
    expect(p.said()).toEqual(['Nog niets gekozen', 'Kies uit Bestanden']);
    expect([text(p.row()), p.row().getAttribute('aria-haspopup'), p.nothing()]).toEqual(['Achtergrond: Nog niets gekozen Kies uit Bestanden', 'dialog', null]);
    p.row().click();
    expect(p.asked.map(({ kind }) => kind)).toEqual(['photo']);
    await p.give('asset:avondmeer');
    expect(p.settings()).toEqual({ photo: chose('avondmeer') });
    expect(p.given().assets).toEqual({ photo: 'avondmeer' });
    expect(p.said()).toEqual(['avondmeer', 'Uit Bestanden · 212 kB']);
    expect(p.patches).toHaveLength(1);
  });

  test('without an answer, and with the one that was there, nothing changes', async () => {
    const p = await choosing([LAKE], PHOTO, { photo: 'asset:avondmeer' });
    for (const ref of [null, 'asset:avondmeer']) {
      p.row().click();
      await p.give(ref);
    }
    expect([p.patches, p.said()[0]]).toEqual([[], 'avondmeer']);
  });

  test('an answer that comes once the window is of another tile, or closed, is for nobody', async () => {
    const p = await choosing([LAKE]);
    p.row().click();
    p.panel.tile = { ...p.panel.tile, id: 't-2', spec: { ...p.panel.tile.spec, id: 't-2' } as WidgetTileSpec };
    await p.give('asset:avondmeer');
    p.row().click();
    Object.assign(p.panel, { open: false });
    await p.give('asset:avondmeer');
    expect(p.patches).toEqual([]);
  });

  test('what is chosen shows what it looks like: a photo in its small version, an icon, and of a font its kind', async () => {
    const files = [LAKE, { name: 'zon', kind: 'icon', colours: ['#112233', '#445566'] }, { name: 'rond', kind: 'font' }] as const;
    const [photo, icon, font] = [await choosing([...files] as never, PHOTO, { photo: 'asset:avondmeer' }),
      await choosing([...files] as never, { ...PHOTO, file: 'icon' }, { photo: 'asset:zon' }), await choosing([...files] as never, { ...PHOTO, file: 'font' }, { photo: 'asset:rond' })];
    const idOf = (p: typeof photo, name: string): string => p.source.view().files.find((one) => one.name === name)!.id;
    expect(photo.row().querySelector<HTMLElement & { src: string }>('mh-photo')!.src).toBe(`/api/file/${idOf(photo, 'avondmeer')}?size=small`);
    expect(icon.row().querySelector<HTMLElement & { file: unknown }>('.thumb mh-icon')!.file).toEqual({ address: `/api/file/${idOf(icon, 'zon')}`, colours: true });
    expect(font.row().querySelector('.thumb mh-icon')!.getAttribute('name')).toBe('text_fields');
    expect(font.row().querySelector('mh-photo')).toBeNull();
  });

  test('a setting for a font asks for a font, and one for an icon for an icon', async () => {
    for (const kind of ['font', 'icon'] as const) {
      const p = await choosing([LAKE], { ...PHOTO, file: kind });
      p.row().click();
      expect(p.asked.map((one) => one.kind)).toEqual([kind]);
    }
  });

  test('it can be nothing again, with the keyboard still on the row', async () => {
    const p = await choosing([LAKE], PHOTO, { photo: 'asset:avondmeer' });
    expect([text(p.nothing()), p.nothing()!.label]).toEqual(['Niets', 'Achtergrond: Niets']);
    p.nothing()!.click();
    await p.wait();
    expect([p.settings(), p.given().assets, p.nothing()]).toEqual([{ photo: null }, {}, null]);
    expect(p.panel.shadowRoot!.activeElement).toBe(p.row());
  });

  test('a file that is gone says so, and another one can be chosen; while the list is on its way it only has its name', async () => {
    const p = await choosing([LAKE], PHOTO, { photo: 'asset:avondmeer' });
    p.source.put([]);
    await p.wait();
    expect(p.said()).toEqual(['avondmeer', 'Dit bestand is er niet meer']);
    expect(p.nothing()).not.toBeNull();
    p.source.say({ why: 'wait' });
    await p.wait();
    expect(p.said()).toEqual(['avondmeer', 'Bestanden laden']);
  });

  test('in the safe look it is no less there, but it is not drawn', async () => {
    const p = await choosing([LAKE], PHOTO, { photo: 'asset:avondmeer' });
    Object.assign(p.panel, { ctx: { ...fakeContext([]).ctx, files: filesContext(p.source, () => true) } });
    await p.wait();
    expect([p.said(), p.row().querySelector('mh-photo'), p.source.address.mock.calls.length]).toEqual([['avondmeer', 'Uit Bestanden · 212 kB'], null, 1]);
  });

  test('what was chosen under a name of before is there under the one of now', async () => {
    const p = await choosing([{ ...LAKE, name: 'meer', aliases: ['avondmeer'] }], PHOTO, { photo: 'asset:avondmeer' });
    expect(p.said()).toEqual(['meer', 'Uit Bestanden · 212 kB']);
  });

  test('one that is too large for a page away from home says so, except where nobody is ever away', async () => {
    const LARGE = 'Te groot om onderweg te tonen';
    const setting = { ...PHOTO, file: 'font' };
    const p = await choosing([{ name: 'rond', kind: 'font', bytes: KB * KB + 1 }, { name: 'smal', kind: 'font', bytes: KB * KB }], setting, { photo: 'asset:rond' });
    expect([p.lines(), p.said()[1]]).toEqual([[LARGE], 'Uit Bestanden · 1.024 kB']);
    p.source.say({ where: 'door' });
    await p.wait();
    expect(p.lines()).toEqual([LARGE]);
    p.source.say({ where: 'browser' });
    await p.wait();
    expect(p.lines()).toEqual([]);
    expect((await choosing([{ name: 'smal', kind: 'font', bytes: KB * KB }], setting, { photo: 'asset:smal' })).lines()).toEqual([]);
  });

  test('where the app on the hub has no files yet it asks for the newer one, and a page without any has nothing to choose', async () => {
    const p = await choosing([]);
    p.source.say({ why: 'update' });
    await p.wait();
    expect([p.row(), p.lines()]).toEqual([null, ['Werk het appje op je Homey bij om eigen foto’s en letters te zien.']]);
    p.source.say({ why: 'none' });
    await p.wait();
    expect([p.row(), p.lines()]).toEqual([null, ['Nog niets gekozen']]);
  });
});
