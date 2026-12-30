// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Device, Flow, Zone } from '../../../src/homey/types';
import { ROOMS_ID, type TileLayout } from '../../../src/layout/types';
import type { PlanFloor, PlanPoint, PlanSpot } from '../../../src/plan/types';
import type { UiContext } from '../../../src/ui/app/context';
import type { MhGesturePart } from '../../../src/ui/panels/smart-parts';
import type { ChoiceBase, MhChoiceGroup } from '../../../src/ui/parts/choice-group';
import { cap, device, snapshot } from '../../helpers/build';
import { renderedText } from '../../helpers/deep';
import { flowTile, ownSection, sensorTile, tileLayout } from '../../helpers/layout';
import { aFloor, aSpot, biggestPlan } from '../../helpers/plans';
import { FLOOR, lamp, lampTile, nearlyFull, planEditor, type EditorWay } from '../../helpers/plan-editor';

// What can be set of the one thing that is chosen on a floor plan: how a point looks, which room it is, what draws a door open.

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const zone = (id: string, name: string): Zone => ({ id, name, parentId: null });
const ZONES: Record<string, Zone> = { bed: zone('bed', 'Slaapkamer boven'), hall: zone('hall', 'Gang'), attic: zone('attic', 'Zolder') };
const FLOWS: Flow[] = [{ id: 'f1', name: 'Goedenacht', kind: 'flow', startable: true }];
const yes = (id: string, value: boolean, setable = false) => cap(id, { type: 'boolean', value, setable });
const HOUSE = (): Device[] => [
  { ...lamp('left', 'Leeslamp links'), zoneId: 'bed' },
  device({ id: 'boiler', name: 'Boiler', zoneId: 'hall', caps: [cap('measure_temperature', { value: 48, units: '°C' })] }),
  device({ id: 'plug', name: 'Waterkoker', zoneId: 'hall', deviceClass: 'socket', caps: [yes('onoff', true, true)] }),
  device({ id: 'lock', name: 'Voordeur', zoneId: 'hall', deviceClass: 'lock', caps: [yes('locked', true, true)] }),
  device({ id: 'garage', name: 'Garagedeur', deviceClass: 'garagedoor', caps: [yes('garagedoor_closed', true, true)] }),
  device({ id: 'smoke', name: 'Rookmelder', deviceClass: 'sensor', caps: [yes('alarm_smoke', false)] }),
  device({ id: 'front', name: 'Contact voordeur', zoneId: 'hall', deviceClass: 'sensor', caps: [yes('alarm_contact', false)] }),
  device({ id: 'shed', name: 'Contact schuur', deviceClass: 'sensor', caps: [yes('alarm_contact', false)] }),
];
const TILES = {
  lamp: (at: Partial<PlanSpot> = {}) => lampTile('t-1', 'left', [aSpot({ x: 228, y: 60, look: 'dot', ...at })]),
  boiler: () => sensorTile('t-1', 'boiler', 'measure_temperature', { at: [aSpot({ x: 228, y: 60, look: 'value' })] }),
  plug: () => tileLayout({ kind: 'switch', id: 't-1', deviceId: 'plug', size: 'single', onoffCapabilityId: 'onoff', detailCapabilityId: null }, { at: [aSpot({ x: 228, y: 60 })] }),
  lock: () => tileLayout({ kind: 'guard', id: 't-1', deviceId: 'lock', size: 'single' }, { at: [aSpot({ x: 228, y: 60 })] }),
  garage: () => tileLayout({ kind: 'guard', id: 't-1', deviceId: 'garage', size: 'single' }, { at: [aSpot({ x: 228, y: 60 })] }),
  smoke: () => sensorTile('t-1', 'smoke', 'alarm_smoke', { at: [aSpot({ x: 228, y: 60 })] }),
  flow: (): TileLayout => ({ ...flowTile('t-1', 'f1'), at: [aSpot({ x: 228, y: 60 })] }),
};
/** The middle of what there is on the floor. */
const AT = { point: [228, 60], room: [350, 200], bed: [200, 170], door: [500, 190], text: [820, 200], shape: [900, 300] } satisfies Record<string, PlanPoint>;
const UP: PlanFloor = aFloor('f-up', { name: 'Boven', w: 500, h: 1000 });

type Way = EditorWay & { on?: PlanPoint | undefined; with?: Partial<UiContext>; zones?: Record<string, Zone> };
/** The editor of a house with rooms and flows, with something chosen. */
async function chosen({ on = AT.point, with: more = {}, zones = ZONES, tiles = [TILES.lamp()], devices = HOUSE(), ...way }: Way = {}) {
  const s = await planEditor({
    tiles, devices, ...way,
    context: (ctx) => {
      ctx.store.load(snapshot(devices, { zones, flows: FLOWS }));
      return { ...ctx, widgets: { boards: () => [{ id: 'd-1', name: 'Camper' }, { id: ROOMS_ID, name: 'Kamers' }] } as unknown as NonNullable<UiContext['widgets']>, ...more };
    },
  });
  await s.tap(on);
  const labelled = (tag: string, label: string) => s.all(tag).find((part) => (part as ChoiceBase).label === label);
  const group = (label: string) => (labelled('mh-choice-group', label) ?? labelled('mh-radio-list', label)) as ChoiceBase | undefined;
  const optionOf = (label: string, option: string) => [...group(label)!.shadowRoot!.querySelectorAll<HTMLElement>('[role="radio"]')].find((one) => renderedText(one).trim() === option);
  const input = (label: string) => labelled('mh-text-field', label)!.shadowRoot!.querySelector('input')!;
  const panel = () => s.all('mh-plan-props')[0];
  return {
    ...s, group, input, panel,
    options: (label: string) => group(label)?.options.map((option) => option.label),
    picked: (label: string) => { const one = group(label); return one?.options.find(({ id }) => id === one.value)?.label; },
    pick: (label: string, option: string) => s.click(optionOf(label, option)),
    fieldThere: (label: string) => labelled('mh-text-field', label) !== undefined,
    type: async (label: string, ...texts: string[]) => {
      const field = input(label);
      field.focus();
      for (const text of texts) { field.value = text; field.dispatchEvent(new Event('input', { bubbles: true, composed: true })); await s.settled(); }
    },
    leave: async (label: string) => { input(label).blur(); await s.settled(); },
    toggle: (label: string) => s.click(labelled('mh-switch', label)!.shadowRoot!.querySelector<HTMLElement>('[role="switch"]')!),
    isOn: (label: string) => (labelled('mh-switch', label) as { checked?: boolean } | undefined)?.checked,
    /** The rows of a list that is open. */
    rows: () => s.all('mh-plan-list .row-main').map((row) => renderedText(row).replace(/\s+/g, ' ').trim()),
    row: (name: string) => s.click(s.all('.row-main').find((row) => renderedText(row).replace(/\s+/g, ' ').trim() === name)),
    headings: () => [...panel()?.shadowRoot!.querySelectorAll('h3') ?? []].map((heading) => heading.textContent!.trim()),
    reads: () => (panel() ? renderedText(panel()!).replace(/\s+/g, ' ').trim() : ''),
    spot: (place = 0) => s.stored().tiles[0]!.at?.[place],
    groups: () => s.edits.map((edit) => edit.group),
  };
}

describe('how a point looks', () => {
  test('gives each of many choices as much room as its text asks, and a few the same', async () => {
    const s = await chosen();
    const groups = s.all('mh-choice-group') as MhChoiceGroup[];
    expect(['Toon als', 'Grootte', 'Tekst eronder'].map((name) => { const { options, fit } = groups.find(({ label }) => label === name)!; return [options.length, fit]; })).toEqual([[4, false], [3, false], [5, true]]);
  });

  test('is chosen in the order of the design, and every choice is told at once', async () => {
    const s = await chosen();
    expect(s.headings()).toEqual(['Toon als', 'Grootte', 'Tekst eronder', 'Plek', 'Licht']);
    expect([s.options('Toon als'), s.picked('Toon als')]).toEqual([['Punt', 'Icoon', 'Vlak', 'Waarde'], 'Punt']);
    await s.pick('Toon als', 'Icoon');
    expect([s.spot()!.look, s.edits.length, s.picked('Toon als')]).toEqual(['icon', 1, 'Icoon']);
    expect(s.options('Grootte')).toEqual(['Klein', 'Gewoon', 'Groot']);
    await s.pick('Grootte', 'Groot');
    expect([s.options('Tekst eronder'), s.picked('Tekst eronder')]).toEqual([['Naam', 'Waarde', 'Naam en waarde', 'Niets', 'Eigen tekst'], 'Naam']);
    await s.pick('Tekst eronder', 'Naam en waarde');
    expect(s.spot()).toEqual({ floor: 'f-in', x: 228, y: 60, look: 'icon', size: 'large', text: 'both' });
    // what is as it was without a choice is not kept
    await s.pick('Grootte', 'Gewoon');
    await s.pick('Tekst eronder', 'Naam');
    expect(s.spot()).toEqual({ floor: 'f-in', x: 228, y: 60, look: 'icon' });
    expect(s.edits.length).toBe(5);
  });

  test('has a dot only for a lamp and a value only where there is one, above the name and under it', async () => {
    const looks: [TileLayout, string[], string[]][] = [
      [TILES.boiler(), ['Icoon', 'Vlak', 'Waarde'], ['Naam', 'Niets', 'Eigen tekst']],
      [TILES.plug(), ['Icoon', 'Vlak', 'Waarde'], ['Naam', 'Waarde', 'Naam en waarde', 'Niets', 'Eigen tekst']],
      [TILES.lock(), ['Icoon', 'Vlak'], ['Naam', 'Niets', 'Eigen tekst']],
      [TILES.flow(), ['Icoon', 'Vlak'], ['Naam', 'Niets', 'Eigen tekst']],
    ];
    for (const [tile, look, text] of looks) {
      const s = await chosen({ tiles: [tile] });
      expect([tile.spec.kind, s.options('Toon als'), s.options('Tekst eronder')]).toEqual([tile.spec.kind, look, text]);
      expect([s.isOn('Gloed in de eigen kleur'), s.group('Vorm van de lamp')]).toEqual([undefined, undefined]);
      document.body.replaceChildren();
    }
  });

  test('keeps a choice that was made already, whatever it is of', async () => {
    const s = await chosen({ tiles: [{ ...TILES.plug(), at: [aSpot({ x: 228, y: 60, look: 'dot', text: 'value' })] }] });
    expect([s.options('Toon als'), s.picked('Toon als'), s.picked('Tekst eronder')]).toEqual([['Punt', 'Icoon', 'Vlak', 'Waarde'], 'Punt', 'Waarde']);
  });

  test('is the same to choose from while its device is out of reach', async () => {
    for (const [tile, id] of [[TILES.lamp(), 'left'], [TILES.lock(), 'lock']] as const) {
      const there = await chosen({ tiles: [tile] });
      const now = [there.options('Toon als'), there.options('Tekst eronder'), there.headings()];
      expect(now[0]).toContain('Icoon');
      document.body.replaceChildren();
      const away = await chosen({ tiles: [tile], devices: HOUSE().map((one) => (one.id === id ? { ...one, available: false } : one)) });
      expect([away.options('Toon als'), away.options('Tekst eronder'), away.headings()]).toEqual(now);
      document.body.replaceChildren();
    }
  });

  test('says of a lock, a garage door and an alarm that the real state is always there', async () => {
    const REAL = 'Van een slot, garagedeur of alarm staat de echte stand er altijd bij.';
    for (const tile of [TILES.lock(), TILES.garage(), TILES.smoke()]) {
      const s = await chosen({ tiles: [tile] });
      expect([tile.spec.id, s.reads().includes(REAL)]).toEqual([tile.spec.id, true]);
      document.body.replaceChildren();
    }
    for (const tile of [TILES.lamp(), TILES.boiler(), TILES.plug()]) {
      const s = await chosen({ tiles: [tile] });
      expect(s.reads()).not.toContain(REAL);
      document.body.replaceChildren();
    }
  });
});

describe('the light of a lamp', () => {
  test('glows unless that is switched off', async () => {
    const s = await chosen();
    expect(s.isOn('Gloed in de eigen kleur')).toBe(true);
    await s.toggle('Gloed in de eigen kleur');
    expect([s.spot()!.glow, s.isOn('Gloed in de eigen kleur')]).toEqual([false, false]);
    await s.toggle('Gloed in de eigen kleur');
    expect(s.spot()).toEqual({ floor: 'f-in', x: 228, y: 60, look: 'dot' });
  });

  test('is a round one, or a strip as long as somebody says and no longer than the floor', async () => {
    const s = await chosen();
    expect([s.options('Vorm van de lamp'), s.picked('Vorm van de lamp'), s.fieldThere('Lengte van de strip')]).toEqual([['Rondje', 'Strip liggend', 'Strip staand'], 'Rondje', false]);
    await s.pick('Vorm van de lamp', 'Strip liggend');
    expect(s.spot()!.strip).toEqual({ length: 200, turn: 0 });
    await s.type('Lengte van de strip', '4', '42', '420');
    expect([s.spot()!.strip, new Set(s.groups().slice(1)).size]).toEqual([{ length: 420, turn: 0 }, 1]);
    // upright there is less room on this floor
    await s.pick('Vorm van de lamp', 'Strip staand');
    expect(s.spot()!.strip).toEqual({ length: 400, turn: 90 });
    await s.pick('Vorm van de lamp', 'Rondje');
    expect([s.spot(), s.fieldThere('Lengte van de strip')]).toEqual([{ floor: 'f-in', x: 228, y: 60, look: 'dot' }, false]);
  });

  test('has a shape only as a dot', async () => {
    const s = await chosen({ tiles: [TILES.lamp({ look: 'icon' })] });
    expect([s.isOn('Gloed in de eigen kleur'), s.group('Vorm van de lamp')]).toEqual([true, undefined]);
  });
});

describe('a place in numbers', () => {
  test('is told with every key, and typing in one field is one step back', async () => {
    const s = await chosen();
    expect([s.input('x').value, s.input('y').value]).toEqual(['228', '60']);
    await s.type('x', '1', '16', '160');
    expect([s.spots('t-1'), s.edits.length, new Set(s.groups()).size, s.groups()[0]]).toEqual([[[160, 60]], 3, 1, expect.stringContaining('t-1@0')]);
    await s.type('y', '90');
    expect([s.spots('t-1'), new Set(s.groups()).size]).toEqual([[[160, 90]], 2]);
  });

  test('ends at the edge of the floor, which is seen once the field is left', async () => {
    const s = await chosen();
    await s.type('x', '4000');
    expect([s.spots('t-1'), s.input('x').value]).toEqual([[[1000, 60]], '4000']);
    await s.leave('x');
    expect(s.input('x').value).toBe('1000');
    await s.type('y', '-5');
    expect(s.spots('t-1')).toEqual([[1000, 0]]);
  });

  test('stays as it was with nothing in the field, or with what is no number', async () => {
    const s = await chosen();
    await s.type('x', '');
    expect([s.edits, s.input('x').value]).toEqual([[], '']);
    await s.type('x', 'ver');
    expect(s.edits).toEqual([]);
    expect(s.reads()).toContain('Dit is geen getal.');
    await s.leave('x');
    expect([s.input('x').value, s.reads().includes('Dit is geen getal.')]).toEqual(['228', false]);
  });

  test('follows what is moved on the plan', async () => {
    const s = await chosen();
    await s.drag([228, 60], [300, 200], { altKey: true });
    expect([s.input('x').value, s.input('y').value, s.edits]).toEqual(['300', '200', []]);
    await s.drop([300, 200], { altKey: true });
    // what the keys moved is there first, and then what is typed
    await s.press('ArrowRight', { shiftKey: true });
    await s.type('y', '220');
    expect([s.spots('t-1'), s.edits.length]).toEqual([[[Number(s.input('x').value), 220]], 3]);
    expect(Number(s.input('x').value)).toBeGreaterThan(300);
  });

  test('goes by the plan as it is now when that changed meanwhile', async () => {
    const s = await chosen();
    await s.type('x', '16');
    s.element.dispatchEvent(new CustomEvent('plan-edit', { detail: { edit: { type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', plan: { floors: [FLOOR({ texts: [] })] } } } }));
    await s.type('x', '160');
    expect([s.floor().texts, s.spots('t-1')]).toEqual([[], [[160, 60]]]);
  });

  test('says why when the plan is too full for more', async () => {
    const s = await chosen({ plan: biggestPlan(), tiles: [], devices: [] });
    await s.click(s.thing('r-0-1'));
    await s.type('Naam', 'Een kamer met een naam die veel langer is dan die hij had');
    expect([s.edits, s.bar().includes('De plattegrond is vol.'), s.said()]).toEqual([[], true, 'De plattegrond is vol. Haal vormen, meubels of tekst weg.']);
  });
});

describe('what the tile does', () => {
  test('is the same part as in the settings of the tile, and changes the tile itself', async () => {
    const s = await chosen();
    const part = s.one<MhGesturePart>('mh-gesture-part');
    expect([part.tapOnly, part.gesture, part.guard, part.canFlows]).toEqual([false, 'tap', null, true]);
    expect(s.reads()).toContain('Hetzelfde als in Tegel instellen.');
    await s.pick('Tik', 'Niets');
    expect(s.edits.map(({ edit }) => edit)).toEqual([{ type: 'set-tile', dashboardId: 'd-1', tileId: 't-1', patch: { tap: { do: 'nothing' } } }]);
    expect([s.stored().tiles[0]!.tap, s.picked('Tik')]).toEqual([{ do: 'nothing' }, 'Niets']);
    await s.pick('Welk gebaar', 'Vasthouden');
    await s.pick('Vasthouden', 'Niets');
    expect(s.stored().tiles[0]!.hold).toEqual({ do: 'nothing' });
  });

  test('a flow, a place and a pop-up come from a list of their own, and then the choice has the focus again', async () => {
    const s = await chosen({ others: [ownSection('own:lamps', [], { name: 'Lampen' })] });
    await s.pick('Tik', 'Een flow starten');
    expect([s.headings(), s.rows(), s.focused()]).toEqual([['Een flow kiezen'], [], 'Terug']);
    await s.click(s.one('mh-flow-picker').shadowRoot!.querySelector<HTMLElement>('.row-main')!);
    expect(s.stored().tiles[0]!.tap).toEqual({ do: 'flow', flowId: 'f1', flowKind: 'flow' });
    expect([s.reads().includes('Goedenacht'), s.focused()]).toEqual([true, 'flow']);
    await s.pick('Tik', 'Naar een dashboard of kamer');
    expect(s.one('mh-place-picker')).toBeDefined();
    await s.click(s.button('Terug'));
    expect([s.stored().tiles[0]!.tap!.do, s.picked('Tik'), s.focused()]).toEqual(['flow', 'Een flow starten', 'place']);
    await s.pick('Tik', 'Een pop-up openen');
    await s.click([...s.one('mh-popup-picker').shadowRoot!.querySelectorAll<HTMLElement>('.row-main')].find((row) => row.textContent!.includes('Lampen')));
    expect(s.stored().tiles[0]!.tap).toEqual({ do: 'popup', boardId: 'd-1', sectionId: 'own:lamps' });
    expect(s.reads()).toContain('Lampen');
  });

  test('does not go by an alarm of the moment, nor by a device that is out of reach', async () => {
    const gestures = async (change: Partial<Device>) => {
      const s = await chosen({ tiles: [{ ...TILES.smoke(), tap: { do: 'nothing' } }], devices: HOUSE().map((one) => (one.id === 'smoke' ? { ...one, ...change } : one)) });
      const { gestures: found } = s.one<MhGesturePart>('mh-gesture-part');
      document.body.replaceChildren();
      return found;
    };
    const quiet = await gestures({});
    expect(quiet.tap).toEqual({ do: 'nothing' });
    expect(await gestures({ capabilities: { alarm_smoke: yes('alarm_smoke', true) } })).toEqual(quiet);
    expect(await gestures({ available: false })).toEqual(quiet);
  });

  test('says what a guarded device is, and is not there for a flow', async () => {
    const lock = await chosen({ tiles: [TILES.lock()] });
    expect(lock.one<MhGesturePart>('mh-gesture-part').guard).toBe('lock');
    document.body.replaceChildren();
    const flow = await chosen({ tiles: [TILES.flow()] });
    expect(flow.all('mh-gesture-part')).toEqual([]);
  });

  test('says why no flow can be chosen', async () => {
    const s = await chosen({ with: { status: () => ({ route: 'local', canControl: true, canStartFlows: false, demo: false }) } });
    const part = s.one<MhGesturePart>('mh-gesture-part');
    expect([part.canFlows, part.flowsNote.length > 0]).toEqual([false, true]);
  });
});

describe('another place, and none', () => {
  test('the same tile stands beside it as well, looking the same, and is chosen there', async () => {
    const s = await chosen({ tiles: [TILES.lamp({ size: 'small', text: 'none' })] });
    await s.click(s.button('Nog een plek'));
    const [first, second, ...more] = s.stored().tiles[0]!.at!;
    expect([first, more]).toEqual([{ floor: 'f-in', x: 228, y: 60, look: 'dot', size: 'small', text: 'none' }, []]);
    expect(second).toEqual({ ...first, x: second!.x, y: second!.y });
    expect(Math.max(Math.abs(second!.x - 228), Math.abs(second!.y - 60))).toBeGreaterThanOrEqual(48);
    expect([s.chosen(), s.focused(), s.said()]).toEqual([['t-1@1'], 't-1@1', expect.stringContaining('Leeslamp links')]);
  });

  test('with four there is no other one, and it says so', async () => {
    const at = [[228, 60], [400, 60], [600, 60], [800, 60]].map(([x, y]) => aSpot({ x: x!, y: y!, look: 'dot' }));
    const s = await chosen({ tiles: [{ ...TILES.lamp(), at }] });
    const button = s.all('mh-button').find((one) => one.textContent!.trim() === 'Nog een plek') as HTMLElement & { disabled: boolean };
    expect([button.disabled, s.reads().includes('Een apparaat kan op hooguit 4 plekken staan.')]).toEqual([true, true]);
    await s.click(button);
    expect(s.edits).toEqual([]);
    await s.click(s.button('Van de plattegrond halen'));
    expect([s.stored().tiles[0]!.at!.length, s.stored().tiles.length]).toEqual([3, 1]);
  });

  test('with more floors it is asked on which one, and that is shown', async () => {
    const s = await chosen({ plan: { floors: [FLOOR(), UP] } });
    await s.click(s.button('Nog een plek'));
    expect([s.headings(), s.rows(), s.edits]).toEqual([['Nog een plek'], ['Binnen', 'Boven'], []]);
    await s.row('Boven');
    expect(s.spot(1)).toMatchObject({ floor: 'f-up', look: 'dot' });
    expect([s.element.floor, s.chosen(), s.spot()]).toEqual(['f-up', ['t-1@1'], aSpot({ x: 228, y: 60, look: 'dot' })]);
  });

  test('of a device that is gone there is only its place', async () => {
    const s = await chosen({ devices: HOUSE().filter(({ id }) => id !== 'left') });
    expect([s.headings(), s.all('mh-gesture-part'), s.button('Nog een plek')]).toEqual([['Plek'], [], undefined]);
    await s.type('x', '300');
    await s.click(s.button('Van de plattegrond halen'));
    expect([s.edits.length, s.stored().tiles[0]!.at]).toEqual([2, undefined]);
  });
});

describe('a room', () => {
  const room = (s: { floor(): PlanFloor }) => s.floor().rooms[0]!;

  test('has a name, typed in one step back, that keeps what is typed until the field is left', async () => {
    const s = await chosen({ on: AT.room });
    expect(s.headings()).toEqual(['Naam', 'Ruimte in Homey', 'Een tik op de naam', 'Plek']);
    expect(s.input('Naam').value).toBe('Slaapkamer');
    await s.type('Naam', 'Slaap', 'Slaap ', 'Slaap b');
    expect([room(s).name, new Set(s.groups()).size]).toEqual(['Slaap b', 1]);
    await s.type('Naam', 'Slaap ');
    expect([room(s).name, s.input('Naam').value]).toEqual(['Slaap', 'Slaap ']);
    await s.leave('Naam');
    expect(s.input('Naam').value).toBe('Slaap');
  });

  test('without a room of the hub a tap does nothing by itself, and with one it opens that room', async () => {
    const s = await chosen({ on: AT.room });
    const tap = 'Een tik op de naam';
    expect([s.options(tap), s.picked(tap), s.group(tap)!.options[0]!.disabled]).toEqual([['De kamer openen', 'Een pop-up openen', 'Naar een dashboard', 'Niets'], 'Niets', true]);
    await s.click(s.button('Ruimte in Homey · Wijzigen'));
    expect([s.headings(), s.rows(), s.focused()]).toEqual([['Ruimte in Homey'], ['Geen', 'Gang', 'Slaapkamer boven'], 'Terug']);
    await s.row('Slaapkamer boven');
    expect(room(s)).toEqual({ id: 'r-1', name: 'Slaapkamer', shape: { x: 100, y: 40, w: 400, h: 320 }, zone: 'bed' });
    expect([s.picked(tap), !!s.group(tap)!.options[0]!.disabled, s.reads().includes('Slaapkamer boven'), s.focused()]).toEqual(['De kamer openen', false, true, 'Ruimte in Homey · Wijzigen']);
    await s.pick(tap, 'Niets');
    expect(room(s).tap).toEqual({ do: 'nothing' });
    await s.pick(tap, 'De kamer openen');
    expect(room(s).tap).toBeUndefined();
    await s.click(s.button('Ruimte in Homey · Wijzigen'));
    await s.row('Geen');
    expect([room(s).zone, s.picked(tap)]).toEqual([undefined, 'Niets']);
  });

  test('a tap can go to a dashboard or open a pop-up, each from its list', async () => {
    const s = await chosen({ on: AT.room, others: [ownSection('own:lamps', [], { name: 'Lampen' })] });
    const tap = 'Een tik op de naam';
    await s.pick(tap, 'Naar een dashboard');
    expect(s.headings()).toEqual(['Een tik op de naam']);
    // the screen with the rooms is not one of them
    expect([...s.one('mh-place-picker').shadowRoot!.querySelectorAll('.row-main')].map((row) => renderedText(row).trim())).toEqual(['Camper']);
    await s.click(s.one('mh-place-picker').shadowRoot!.querySelector<HTMLElement>('.row-main')!);
    expect([room(s).tap, s.picked(tap), s.reads().includes('Camper')]).toEqual([{ do: 'board', boardId: 'd-1' }, 'Naar een dashboard', true]);
    await s.pick(tap, 'Een pop-up openen');
    await s.click(s.button('Terug'));
    expect([room(s).tap!.do, s.picked(tap)]).toEqual(['board', 'Naar een dashboard']);
    await s.pick(tap, 'Een pop-up openen');
    await s.click([...s.one('mh-popup-picker').shadowRoot!.querySelectorAll<HTMLElement>('.row-main')].find((row) => row.textContent!.includes('Lampen')));
    expect([room(s).tap, s.reads().includes('Lampen')]).toEqual([{ do: 'popup', boardId: 'd-1', sectionId: 'own:lamps' }, true]);
    await s.click(s.button('Een tik op de naam · Wijzigen'));
    expect(s.one('mh-popup-picker')).toBeDefined();
  });

  test('says so of what is gone', async () => {
    const GONE = 'Bestaat niet meer; een tik doet nu niets.';
    const withRoom = (more: object) => ({ on: AT.room, plan: { floors: [FLOOR({ rooms: [{ id: 'r-1', name: 'Slaapkamer', shape: { x: 100, y: 40, w: 400, h: 320 }, ...more }] })] } });
    for (const more of [{ zone: 'weg' }, { tap: { do: 'board', boardId: 'weg' } }, { tap: { do: 'popup', boardId: 'd-1', sectionId: 'weg' } }, { tap: { do: 'popup', zoneId: 'weg' } }]) {
      const s = await chosen(withRoom(more));
      expect([more, s.reads().includes(GONE)]).toEqual([more, true]);
      document.body.replaceChildren();
    }
    const lost = await chosen(withRoom({ zone: 'weg', tap: { do: 'nothing' } }));
    expect([lost.reads().includes('Deze kamer bestaat niet meer.'), lost.reads().includes(GONE)]).toEqual([true, false]);
    document.body.replaceChildren();
    // a room of the hub with nothing in it is still there
    const empty = await chosen(withRoom({ zone: 'attic' }));
    expect([empty.reads().includes('Zolder'), empty.reads().includes(GONE)]).toEqual([true, false]);
  });

  test('its floor can do what its name does', async () => {
    const s = await chosen({ on: AT.room });
    expect([s.isOn('Ook een tik op de vloer'), s.reads().includes('Dan doet de hele vloer wat de naam doet.')]).toEqual([false, true]);
    await s.toggle('Ook een tik op de vloer');
    expect(room(s).floorTap).toBe(true);
    await s.toggle('Ook een tik op de vloer');
    expect(room(s)).not.toHaveProperty('floorTap');
  });

  test('has a place and a size, and its doors are as wide as they were once the number is there', async () => {
    const s = await chosen({ on: AT.room });
    expect(['x', 'y', 'Breedte', 'Hoogte'].map((label) => s.input(label).value)).toEqual(['100', '40', '400', '320']);
    await s.type('Hoogte', '3', '30', '300');
    expect([room(s).shape, new Set(s.groups()).size]).toEqual([{ x: 100, y: 40, w: 400, h: 300 }, 1]);
    expect(s.floor().doors[0]).toMatchObject({ x1: 500, y1: 160, x2: 500, y2: 220 });
    await s.type('Hoogte', '250', '280', '300');
    expect(s.floor().doors[0]).toMatchObject({ x1: 500, y1: 160, x2: 500, y2: 220 });
    await s.type('x', '5', '50');
    expect(room(s).shape).toEqual({ x: 50, y: 40, w: 400, h: 300 });
    await s.click(s.button('Weghalen'));
    expect(s.floor().rooms.map(({ id }) => id)).toEqual(['r-2']);
  });

  test('with corners of its own has only a place', async () => {
    const s = await chosen({ on: [200, 100], plan: { floors: [aFloor('f-in', { rooms: [{ id: 'r-1', name: 'Punt', shape: { points: [[100, 40], [500, 40], [100, 360]] } }] })] } });
    expect([s.fieldThere('x'), s.fieldThere('Breedte')]).toEqual([true, false]);
  });
});

describe('a door or a window', () => {
  test('is drawn open by a contact of the house, said with its room', async () => {
    const s = await chosen({ on: AT.door });
    expect(s.headings()).toEqual(['Welk contact tekent hem open']);
    expect(s.reads()).toContain('Geen');
    await s.click(s.button('Welk contact tekent hem open · Wijzigen'));
    expect(s.rows()).toEqual(['Geen', 'Contact schuur', 'Contact voordeur Gang']);
    await s.row('Contact voordeur Gang');
    expect(s.floor().doors[0]!.contact).toEqual({ deviceId: 'front', capabilityId: 'alarm_contact' });
    expect([s.reads().includes('Contact voordeur · Gang'), s.focused()]).toEqual([true, 'Welk contact tekent hem open · Wijzigen']);
    await s.click(s.button('Welk contact tekent hem open · Wijzigen'));
    expect(s.all('.row-main[aria-current="true"]').map((row) => renderedText(row).replace(/\s+/g, ' ').trim())).toEqual(['Contact voordeur Gang']);
    await s.row('Geen');
    expect(s.floor().doors[0]).not.toHaveProperty('contact');
  });

  test('says which one of several contacts of one device it is, and when it is gone', async () => {
    const two = device({ id: 'gate', name: 'Hek', deviceClass: 'sensor', caps: [{ ...yes('alarm_contact.left', false), title: 'Links' }, { ...yes('alarm_contact.right', false), title: 'Rechts' }] });
    const s = await chosen({ on: AT.door, devices: [two] , tiles: [] });
    await s.click(s.button('Welk contact tekent hem open · Wijzigen'));
    expect(s.rows()).toEqual(['Geen', 'Hek · Links', 'Hek · Rechts']);
    document.body.replaceChildren();
    const door = { ...FLOOR().doors[0]!, contact: { deviceId: 'weg', capabilityId: 'alarm_contact' } };
    const gone = await chosen({ on: AT.door, plan: { floors: [FLOOR({ doors: [door] })] }, with: { names: () => ({ weg: 'Contact kelder' }) } });
    expect(gone.reads()).toContain('Contact kelder · Apparaat verdwenen');
  });

  test('a door leads to another floor, and a window never does', async () => {
    const s = await chosen({ on: AT.door, plan: { floors: [FLOOR(), UP] } });
    expect([s.options('Naar verdieping'), s.picked('Naar verdieping')]).toEqual([['Nergens heen', 'Boven'], 'Nergens heen']);
    await s.pick('Naar verdieping', 'Boven');
    expect(s.floor().doors[0]!.to).toBe('f-up');
    await s.pick('Naar verdieping', 'Nergens heen');
    expect(s.floor().doors[0]).not.toHaveProperty('to');
    document.body.replaceChildren();
    const window = await chosen({ on: AT.door, plan: { floors: [FLOOR({ doors: [{ ...FLOOR().doors[0]!, kind: 'window' }] }), UP] } });
    expect(window.group('Naar verdieping')).toBeUndefined();
  });
});

describe('furniture, a shape and a text', () => {
  test('furniture has a place, a size and a quarter turn', async () => {
    const s = await chosen({ on: AT.bed });
    expect([s.headings(), ['x', 'y', 'Breedte', 'Hoogte'].map((label) => s.input(label).value)]).toEqual([['Plek'], ['120', '120', '160', '100']]);
    await s.type('Breedte', '2', '20', '200');
    expect(s.floor().items[0]).toMatchObject({ x: 120, y: 120, w: 200, h: 100, turn: 0 });
    await s.click(s.button('Een kwartslag draaien'));
    expect(s.floor().items[0]).toMatchObject({ w: 100, h: 200, turn: 90 });
    expect(s.all('[role="status"]').map((said) => said.textContent!.trim())).toContain('Bed: 90 graden gedraaid.');
    // it stays chosen, so it can be turned on
    await s.click(s.button('Een kwartslag draaien'));
    expect([s.floor().items[0]!.turn, s.chosen()]).toEqual([180, ['i-1']]);
  });

  test('stairs lead to another floor', async () => {
    const stairs = { ...FLOOR().items[0]!, kind: 'stairs' as const };
    const s = await chosen({ on: AT.bed, plan: { floors: [FLOOR({ items: [stairs] }), UP] } });
    expect(s.headings()).toEqual(['Plek', 'Naar verdieping']);
    await s.pick('Naar verdieping', 'Boven');
    expect(s.floor().items[0]!.to).toBe('f-up');
    document.body.replaceChildren();
    const alone = await chosen({ on: AT.bed, plan: { floors: [FLOOR({ items: [stairs] })] } });
    expect(alone.headings()).toEqual(['Plek']);
  });

  test('a shape and a text have only a place', async () => {
    for (const [on, id] of [[AT.text, 'x-1'], [AT.shape, 's-1']] as const) {
      const s = await chosen({ on });
      expect([s.chosen(), s.headings(), s.fieldThere('Breedte')]).toEqual([[id], ['Plek'], false]);
      await s.type('x', '30');
      expect(s.input('x').value).toBe('30');
      await s.click(s.button('Weghalen'));
      expect([...s.floor().texts, ...s.floor().shapes].map((one) => one.id)).not.toContain(id);
      document.body.replaceChildren();
    }
  });
});

describe('on a plan that is full', () => {
  test('a choice that is not taken is not shown as chosen either, however often it is made', async () => {
    const floor = FLOOR({ rooms: [{ ...FLOOR().rooms[0]!, zone: 'bed' }], items: [{ ...FLOOR().items[0]!, kind: 'stairs' }] });
    const s = await chosen(nearlyFull(0, floor, [TILES.lamp()]));
    const refused = async (label: string, now: string | boolean, choose: () => Promise<void>) => {
      const shown = () => (typeof now === 'boolean' ? s.isOn(label) : s.picked(label));
      expect([label, shown()]).toEqual([label, now]);
      for (let i = 0; i < 2; i += 1) { await choose(); expect([label, i, shown(), s.edits]).toEqual([label, i, now, []]); }
      expect(s.bar()).toContain('De plattegrond is vol.');
    };
    for (const [label, now, other] of [['Toon als', 'Punt', 'Waarde'], ['Grootte', 'Gewoon', 'Groot'], ['Tekst eronder', 'Naam', 'Niets'], ['Vorm van de lamp', 'Rondje', 'Strip liggend']] as const) {
      await refused(label, now, () => s.pick(label, other));
    }
    await refused('Gloed in de eigen kleur', true, () => s.toggle('Gloed in de eigen kleur'));
    await s.tap(AT.room);
    await refused('Een tik op de naam', 'De kamer openen', () => s.pick('Een tik op de naam', 'Niets'));
    await refused('Ook een tik op de vloer', false, () => s.toggle('Ook een tik op de vloer'));
    await s.tap(AT.bed);
    await refused('Naar verdieping', 'Nergens heen', () => s.pick('Naar verdieping', 'Verdieping 2'));
  });

  test('nor is how the photo under it fits', async () => {
    const ground = { file: 'asset:camper', fit: 'cover', opacity: 1, dark: 'keep' } as const;
    const s = await chosen(nearlyFull(0, FLOOR({ ground }), [TILES.lamp()]));
    await s.click(s.button('Ondergrond'));
    for (let i = 0; i < 2; i += 1) { await s.pick('Hoe hij past', 'Passend'); expect([i, s.picked('Hoe hij past'), s.edits]).toEqual([i, 'Vullend', []]); }
    expect(s.bar()).toContain('De plattegrond is vol.');
  });

  test('furniture that is not turned is not said to be', async () => {
    // its new turn is a figure longer, and nothing else gets shorter
    const s = await chosen({ on: AT.bed, ...nearlyFull(0, FLOOR({ items: [{ ...FLOOR().items[0]!, y: 150 }] }), [TILES.lamp()]) });
    const said = () => s.all('[role="status"]').map((status) => status.textContent!.trim()).join(' ');
    await s.click(s.button('Een kwartslag draaien'));
    expect([s.edits, s.floor().items[0]!.turn, said().includes('gedraaid'), said().includes('De plattegrond is vol.')]).toEqual([[], 0, false, true]);
  });
});

describe('with the keyboard and a screen reader', () => {
  test('arrow keys choose, and Escape goes back from a list to what opened it', async () => {
    const s = await chosen({ on: AT.room });
    const back = 'Ruimte in Homey · Wijzigen';
    s.button(back)!.focus();
    await s.click(s.button(back));
    expect((await s.press('Escape')).defaultPrevented).toBe(true);
    expect([s.headings().length, s.focused(), s.chosen(), s.edits]).toEqual([4, back, ['r-1'], []]);
    await s.tap(AT.point);
    s.group('Grootte')!.focus();
    await s.press('ArrowRight');
    expect(s.spot()!.size).toBe('large');
  });

  test('everything that can be used has a name', async () => {
    for (const on of [AT.point, AT.room, AT.door, AT.bed, AT.text]) {
      const s = await chosen({ on, plan: { floors: [FLOOR(), UP] } });
      const inside = s.all('mh-plan-props *, mh-plan-props').length;
      const panel = s.panel()!;
      const parts = s.all('button, input, [role="radio"], [role="switch"], [role="radiogroup"]').filter((part) => {
        for (let host: Node | null = part; host; host = (host.getRootNode() as ShadowRoot).host ?? null) if (host === panel) return true;
        return false;
      });
      expect([inside > 0, parts.length > 0]).toEqual([true, true]);
      for (const part of parts) {
        const label = part.id ? (part.getRootNode() as ShadowRoot).querySelector(`label[for="${part.id}"]`)?.textContent : '';
        expect(`${part.getAttribute('aria-label') ?? ''}${label ?? ''}${renderedText(part)}`.trim()).not.toBe('');
      }
      document.body.replaceChildren();
    }
  });

  test('another thing that is chosen begins with all there is of it, not in a list', async () => {
    const s = await chosen({ on: AT.room });
    await s.click(s.button('Ruimte in Homey · Wijzigen'));
    await s.tap(AT.point);
    expect(s.headings()[0]).toBe('Toon als');
    await s.tap(AT.room);
    expect(s.headings()[0]).toBe('Naam');
  });
});
