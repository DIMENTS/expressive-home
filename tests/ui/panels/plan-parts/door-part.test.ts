// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { PlanDoor, PlanPoint, PlanRoom } from '../../../../src/plan/types';
import type { ChoiceBase } from '../../../../src/ui/parts/choice-group';
import { cap, device } from '../../../helpers/build';
import { renderedText } from '../../../helpers/deep';
import { aFloor } from '../../../helpers/plans';
import { FLOOR, planEditor, type EditorWay } from '../../../helpers/plan-editor';

// What can be set of a door or a window: which of the two it is, how wide, where in its wall and which way it opens.

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const [WIDE, ALONG] = ['Breedte', 'Plek langs de muur'];
const LOOSE = 'Hier zit geen muur meer. Sleep naar een muur, of schuif met de pijltjes, om de breedte en de plek weer te kunnen kiezen.';
const DOOR = FLOOR().doors[0]!;
const contact = (open: boolean) => device({ id: 'front', name: 'Contact voordeur', deviceClass: 'sensor', caps: [cap('alarm_contact', { type: 'boolean', value: open })] });
/** The editor with a door in these rooms chosen, and nothing else on the plan. */
async function chosen(door: Partial<PlanDoor> = {}, { rooms = FLOOR().rooms, ...way }: EditorWay & { rooms?: PlanRoom[] } = {}) {
  const one: PlanDoor = { ...DOOR, ...door };
  const s = await planEditor({ plan: { floors: [FLOOR({ rooms, shapes: [], items: [], texts: [], doors: [one] })] }, tiles: [], ...way });
  await s.tap([(one.x1 + one.x2) / 2, (one.y1 + one.y2) / 2] as PlanPoint);
  expect(s.chosen()).toEqual([one.id]);
  const field = (label: string) => s.all('mh-text-field').find((part) => (part as HTMLElement & { label: string }).label === label)!;
  const input = (label: string) => field(label).shadowRoot!.querySelector('input')!;
  const group = (label: string) => s.all('mh-choice-group, mh-radio-list').find((part) => (part as ChoiceBase).label === label) as ChoiceBase | undefined;
  return {
    ...s, group,
    door: () => s.floor().doors[0]!,
    ends: () => { const { x1, y1, x2, y2 } = s.floor().doors[0]!; return [x1, y1, x2, y2]; },
    value: (label: string) => input(label).value,
    off: (label: string) => input(label).disabled,
    type: async (label: string, ...texts: string[]) => {
      for (const text of texts) { input(label).value = text; input(label).dispatchEvent(new InputEvent('input', { bubbles: true, composed: true })); await s.settled(); }
    },
    leave: async (label: string) => { field(label).dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true })); await s.settled(); },
    pick: (label: string, option: string) => s.click([...group(label)!.shadowRoot!.querySelectorAll<HTMLElement>('[role="radio"]')].find((radio) => renderedText(radio).trim() === option)),
    /** The way it opens, as it lights up in the drawing. */
    lit: () => s.all('.outline.marked').map((path) => [...path.getAttribute('d')!.matchAll(/-?[\d.]+/g)].map(([number]) => Math.round(Number(number)))),
  };
}

describe('which of the two it is', () => {
  test('is chosen on top of the rest, and its name goes along', async () => {
    const s = await chosen({ hinge: 'end', contact: { deviceId: 'front', capabilityId: 'alarm_contact' } }, { devices: [contact(false)] });
    expect([s.group('Soort')!.options.map(({ label }) => label), s.group('Soort')!.value]).toEqual([['Deur', 'Raam'], 'door']);
    await s.pick('Soort', 'Raam');
    expect(s.door()).toEqual({ ...DOOR, kind: 'window', hinge: 'end', contact: { deviceId: 'front', capabilityId: 'alarm_contact' } });
    expect([s.edits.length, s.one('.head .title b').textContent, s.chosen()]).toEqual([1, 'Raam 1', ['o-1']]);
    await s.pick('Soort', 'Deur');
    expect(s.door()).toEqual({ ...DOOR, hinge: 'end', contact: { deviceId: 'front', capabilityId: 'alarm_contact' } });
  });

  test('a door that becomes a window leads nowhere any more, also when it is a door again', async () => {
    const floors = [FLOOR({ rooms: FLOOR().rooms, shapes: [], items: [], texts: [], doors: [{ ...DOOR, to: 'f-up' }] }), aFloor('f-up', { name: 'Boven' })];
    const s = await chosen({ to: 'f-up' }, { plan: { floors } });
    expect(s.group('Naar verdieping')!.options.map(({ label }) => label)).toEqual(['Nergens heen', 'Boven']);
    await s.pick('Soort', 'Raam');
    expect([s.door().to, s.group('Naar verdieping')]).toEqual([undefined, undefined]);
    await s.pick('Soort', 'Deur');
    expect([s.door().to, s.group('Naar verdieping')!.value]).toEqual([undefined, '']);
  });
});

describe('in its wall', () => {
  test('it is as wide as is typed, around its middle and as one step back', async () => {
    const s = await chosen();
    expect(s.value(WIDE)).toBe('60');
    await s.type(WIDE, '1', '12', '120');
    expect([s.ends(), s.value(WIDE), new Set(s.edits.map(({ group }) => group)).size]).toEqual([[500, 130, 500, 250], '120', 1]);
    // no narrower than a door can be
    await s.type(WIDE, '5');
    await s.leave(WIDE);
    expect([s.ends(), s.value(WIDE)]).toEqual([[500, 175, 500, 205], '30']);
  });

  test('its place is counted from the left or the upper end of the wall, whichever way the wall and the door go', async () => {
    const ways: [door: Partial<PlanDoor>, was: string, to: number[]][] = [
      [{}, '120', [500, 50, 500, 110]],
      [{ y1: 220, y2: 160 }, '120', [500, 110, 500, 50]],
      // under the room, where its wall goes from right to left
      [{ x1: 300, y1: 360, x2: 240, y2: 360 }, '140', [170, 360, 110, 360]],
      [{ x1: 240, y1: 360, x2: 300, y2: 360 }, '140', [110, 360, 170, 360]],
    ];
    for (const [door, was, to] of ways) {
      const s = await chosen(door);
      expect([door, s.value(ALONG)]).toEqual([door, was]);
      await s.type(ALONG, '1', '10');
      expect([door, s.ends(), s.value(ALONG)]).toEqual([door, to, '10']);
      document.body.replaceChildren();
    }
  });

  test('goes no further than the corner, and then the field says where that is', async () => {
    const s = await chosen();
    await s.type(ALONG, '999');
    expect([s.ends(), s.value(ALONG)]).toEqual([[500, 300, 500, 360], '999']);
    await s.leave(ALONG);
    expect(s.value(ALONG)).toBe('260');
    // what is no number changes nothing
    await s.type(ALONG, '');
    expect(s.ends()).toEqual([500, 300, 500, 360]);
  });

  /** As upstairs in the house to begin with: two rooms below, three above, and no wall goes all the way. */
  const UPSTAIRS: PlanRoom[] = [
    { id: 'r-1', name: 'Overloop', shape: { x: 460, y: 190, w: 510, h: 180 } }, { id: 'r-2', name: 'Kinderkamer', shape: { x: 30, y: 190, w: 420, h: 180 } },
    { id: 'r-3', name: 'Slaapkamer', shape: { x: 30, y: 30, w: 520, h: 150 } }, { id: 'r-4', name: 'Badkamer', shape: { x: 560, y: 30, w: 200, h: 150 } },
    { id: 'r-5', name: 'Werkkamer', shape: { x: 770, y: 30, w: 200, h: 150 } },
  ];

  test('is counted from one end of all the walls that it can go along, whichever of them it is in', async () => {
    const s = await chosen({ x1: 600, y1: 185, x2: 680, y2: 185 }, { rooms: UPSTAIRS });
    expect(s.value(ALONG)).toBe('570');
    for (const place of [0, 0, 450, 20, 430, 440, 860, 130, 570]) {
      await s.type(ALONG, String(place));
      await s.leave(ALONG);
      expect([s.ends(), s.value(ALONG)]).toEqual([[30 + place, 185, 110 + place, 185], String(place)]);
    }
    // past the last corner there is nothing
    await s.type(ALONG, '900');
    await s.leave(ALONG);
    expect([s.ends(), s.value(ALONG)]).toEqual([[890, 185, 970, 185], '860']);
  });

  test('is still the same number when it gets too wide for the piece that two walls share, and goes as near as it can', async () => {
    const s = await chosen({ x1: 600, y1: 185, x2: 680, y2: 185 }, { rooms: UPSTAIRS });
    await s.type(WIDE, '120');
    await s.leave(WIDE);
    expect([s.ends(), s.value(ALONG)]).toEqual([[580, 185, 700, 185], '550']);
    for (let turn = 0; turn < 2; turn += 1) {
      await s.type(ALONG, '0');
      await s.leave(ALONG);
      expect([s.ends(), s.value(ALONG)]).toEqual([[460, 185, 580, 185], '430']);
    }
  });

  test('is not counted from a wall on the same line that it cannot get into', async () => {
    const s = await chosen({ x1: 600, y1: 190, x2: 680, y2: 190 }, { rooms: UPSTAIRS });
    expect(s.value(ALONG)).toBe('140');
    await s.type(ALONG, '0');
    await s.leave(ALONG);
    expect([s.ends(), s.value(ALONG)]).toEqual([[460, 190, 540, 190], '0']);
  });

  test('is counted along all the walls that lie over each other, for so far it can go', async () => {
    const rooms: PlanRoom[] = [{ id: 'r-1', name: 'Berging', shape: { x: 100, y: 100, w: 400, h: 140 } }, { id: 'r-2', name: 'Hal', shape: { x: 500, y: 20, w: 200, h: 360 } }];
    const s = await chosen({}, { rooms });
    expect(s.value(ALONG)).toBe('140');
    await s.type(ALONG, '290');
    expect(s.ends()).toEqual([500, 310, 500, 370]);
  });

  test('a slanting wall is measured along itself', async () => {
    const rooms: PlanRoom[] = [{ id: 'r-1', name: 'Erker', shape: { points: [[100, 100], [400, 300], [100, 300]] } }];
    const s = await chosen({ x1: 208, y1: 172, x2: 292, y2: 228 }, { rooms });
    // 360 and a half long: half of what is left beside a door of 101
    expect([s.value(WIDE), s.value(ALONG)]).toEqual(['101', '130']);
    await s.type(ALONG, '0');
    expect(s.ends()).toEqual([100, 100, 184, 156]);
  });
});

describe('which way it opens', () => {
  test('lights up in the drawing, also of one that is closed, and just as it is drawn when it is open', async () => {
    const s = await chosen({ contact: { deviceId: 'front', capabilityId: 'alarm_contact' } }, { devices: [contact(true)] });
    const [lit] = s.lit();
    const leaf = s.one('.door.open .leaf').getAttribute('d')!.match(/-?[\d.]+/g)!.map((number) => Math.round(Number(number)));
    // from the end that it turns around to where the other end comes, by way of where that is now
    expect([lit!.slice(0, 2), lit!.slice(2, 4), lit!.slice(-2)]).toEqual([[500, 160], [500, 220], leaf.slice(2)]);
    expect(leaf.slice(0, 2)).toEqual([500, 160]);
  });

  test('is turned with two buttons, each one step back, that a screen reader hears', async () => {
    const s = await chosen({ contact: { deviceId: 'front', capabilityId: 'alarm_contact' } }, { devices: [contact(true)] });
    const open = () => s.one('.door.open .leaf').getAttribute('d')!.match(/-?[\d.]+/g)!.map((number) => Math.round(Number(number)));
    const right = open()[2]! > 500;
    await s.click(s.button('Scharnier aan de andere kant'));
    expect([s.door().hinge, s.said(), open().slice(0, 2), open()[2]! > 500]).toEqual(['end', 'Scharnier aan de andere kant', [500, 220], right]);
    await s.click(s.button('Naar de andere kant open'));
    expect([s.door().side, s.said(), open().slice(0, 2), open()[2]! > 500]).toEqual([-1, 'Naar de andere kant open', [500, 220], !right]);
    expect([s.lit()[0]!.slice(-2), s.edits.length]).toEqual([open().slice(2), 2]);
    await s.click(s.button('Scharnier aan de andere kant'));
    await s.click(s.button('Naar de andere kant open'));
    expect(s.door()).toMatchObject({ hinge: 'start', side: 1 });
  });

  test('goes along with a door that moves, and is gone when it is let go of', async () => {
    const s = await chosen();
    await s.drag([500, 190], [500, 240]);
    expect(s.lit()[0]!.slice(0, 4)).toEqual([500, 210, 500, 270]);
    await s.drop([500, 240]);
    expect(s.lit()[0]!.slice(0, 4)).toEqual([500, 210, 500, 270]);
    await s.tap([950, 390]);
    expect([s.chosen(), s.lit()]).toEqual([[], []]);
  });
});

describe('its contact', () => {
  test('draws it open in the editor too, as soon as it says so', async () => {
    const s = await chosen({ contact: { deviceId: 'front', capabilityId: 'alarm_contact' } }, { devices: [contact(false)] });
    expect(s.all('.door.open')).toEqual([]);
    s.store.apply({ type: 'capability', deviceId: 'front', capabilityId: 'alarm_contact', value: true, at: null });
    s.flush();
    await s.settled();
    expect(s.all('.door.open').map((one) => one.dataset['id'])).toEqual(['o-1']);
  });
});

describe('without a wall', () => {
  test('it says so, what goes by a wall cannot be chosen, and dragging puts it in one again', async () => {
    const s = await chosen({ x1: 800, y1: 200, x2: 800, y2: 260 });
    expect([s.says().includes(LOOSE), s.off(WIDE), s.off(ALONG), s.value(WIDE), s.value(ALONG)]).toEqual([true, true, true, '60', '']);
    // the rest of it is as it is of every door
    await s.click(s.button('Naar de andere kant open'));
    await s.pick('Soort', 'Raam');
    expect(s.door()).toMatchObject({ kind: 'window', side: -1, x1: 800, y1: 200, x2: 800, y2: 260 });
    await s.drag([800, 230], [715, 230]);
    await s.drop([715, 230]);
    expect([s.ends(), s.says().includes(LOOSE), s.off(WIDE), s.off(ALONG), s.value(ALONG)]).toEqual([[700, 200, 700, 260], false, false, false, '160']);
  });

  test('so it is once the room that it stood in is gone', async () => {
    const s = await chosen();
    expect(s.says().includes(LOOSE)).toBe(false);
    await s.elsewhere({ type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', plan: { floors: [{ ...s.floor(), rooms: [] }] } });
    expect([s.chosen(), s.says().includes(LOOSE), s.off(ALONG)]).toEqual([['o-1'], true, true]);
  });
});
