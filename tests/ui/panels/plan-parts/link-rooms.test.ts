// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { toSnapshot } from '../../../../src/homey/map';
import type { HomeySnapshot, Zone } from '../../../../src/homey/types';
import { createTranslate } from '../../../../src/i18n';
import { houseRaw } from '../../../../src/mock/house';
import { startFrom } from '../../../../src/plan/starters';
import type { PlanFloor, PlanPoint, PlanRoom } from '../../../../src/plan/types';
import { deepActiveElement } from '../../../../src/ui/parts/focus-trap';
import { snapshot } from '../../../helpers/build';
import { renderedText } from '../../../helpers/deep';
import { aFloor } from '../../../helpers/plans';
import { DEVICES, FLOOR, nearlyFull, planEditor, type EditorWay } from '../../../helpers/plan-editor';

// The rooms of a plan that are called as those of the hub, linked in one go.

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const zone = (id: string, name: string): Zone => ({ id, name, parentId: null });
/** A house with something in each of these rooms; `empty`: rooms that nothing is in. */
const house = (names: Record<string, string>, empty: Record<string, string> = {}): HomeySnapshot => {
  const ids = Object.keys(names);
  const devices = [...DEVICES.map((one, i) => ({ ...one, zoneId: ids[i] ?? null })), ...ids.slice(DEVICES.length).map((zoneId) => ({ ...DEVICES[0]!, id: `in-${zoneId}`, zoneId }))];
  return snapshot(devices, { zones: Object.fromEntries(Object.entries({ ...names, ...empty }).map(([id, name]) => [id, zone(id, name)])) });
};
const HOUSE = { bed: 'slaapkamer', hall: 'Hal', attic: 'Zolder' };
const room = (id: string, name: string, partial: Partial<PlanRoom> = {}): PlanRoom => ({ id, name, shape: { x: 100, y: 40, w: 400, h: 320 }, ...partial });
const below = (...rooms: PlanRoom[]): PlanFloor => aFloor('f-in', { name: 'Beneden', rooms });
const above = (...rooms: PlanRoom[]): PlanFloor => aFloor('f-up', { name: 'Boven', w: 500, h: 1000, rooms });
const AT: PlanPoint = [350, 330];
const [OPEN, LINK, CANCEL, BACK, FITS] = ['Kamers koppelen…', 'Koppelen', 'Annuleren', 'Terug', 'past bij de naam'];

type Way = EditorWay & { hub?: HomeySnapshot; floors?: PlanFloor[]; on?: PlanPoint };
async function planOf({ hub = house(HOUSE), floors = [FLOOR()], on, context = (ctx) => ctx, ...way }: Way = {}) {
  const s = await planEditor({ plan: { floors }, ...way, context: (ctx) => { ctx.store.load(hub); return context(ctx); } });
  if (on) await s.tap(on);
  const words = (node: Node): string => renderedText(node).replace(/\s+/g, ' ').trim();
  const part = () => s.all('mh-plan-link-rooms')[0]!;
  const fields = () => [...part().shadowRoot!.querySelectorAll<HTMLElement>('.field')];
  const selectOf = (name: string, nth = 0) => fields().filter((field) => field.querySelector('label')!.textContent!.trim() === name)[nth]!.querySelector('select')!;
  const button = (label: string) => [...part().shadowRoot!.querySelectorAll<HTMLElement>('mh-button')].find((one) => (one.getAttribute('label') || words(one)) === label);
  return {
    ...s, part, selectOf,
    /** Something changed in the hub. */
    reload: async (to: HomeySnapshot) => { s.store.load(to); s.flush(); await s.settled(); },
    says: () => [...part().shadowRoot!.querySelectorAll('p, mh-button')].map(words).join(' '),
    focused: () => { const active = deepActiveElement(); return active?.getAttribute('aria-label') ?? (active ? words(active) : null); },
    press: async (label: string) => { await s.click(button(label)!.shadowRoot!.querySelector('button')!); },
    /** Each room with what it is linked to, and what is said of that. */
    rows: () => fields().map((field) => {
      const select = field.querySelector('select')!;
      const about = (select.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean).map((id) => words(part().shadowRoot!.getElementById(id)!));
      return [field.querySelector('label')!.textContent!.trim(), select.selectedOptions[0]?.textContent!.trim(), ...about];
    }),
    options: (name: string) => [...selectOf(name).options].map((option) => option.textContent!.trim()),
    choose: async (name: string, option: string, nth = 0) => {
      const select = selectOf(name, nth);
      select.value = [...select.options].find((one) => one.textContent!.trim() === option)!.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await s.settled();
    },
    zones: () => s.stored().plan!.floors.flatMap((floor) => floor.rooms.map((one) => one.zone ?? null)),
  };
}

describe('beside a plan with nothing chosen', () => {
  test('it says how many rooms have the name of one of the hub, on all floors together', async () => {
    const s = await planOf({ floors: [FLOOR(), above(room('r-3', 'Zolder'), room('r-4', 'Kelder'))] });
    expect(s.says()).toBe(`3 kamers heten zoals een ruimte in Homey. ${OPEN}`);
    expect(s.edits).toEqual([]);
  });

  test('it says one of one', async () => {
    const s = await planOf({ hub: house({ bed: 'Slaapkamer', attic: 'Zolder' }) });
    expect(s.says()).toBe(`1 kamer heet zoals een ruimte in Homey. ${OPEN}`);
  });

  test('it says nothing when nothing fits, when all that fit are linked, and in a house without rooms', async () => {
    const nothing = [
      await planOf({ hub: house({ attic: 'Zolder' }) }),
      await planOf({ floors: [below(room('r-1', 'Slaapkamer', { zone: 'bed' }))] }),
      await planOf({ hub: snapshot(DEVICES) }),
      // nothing is in that room, so the dashboard does not have it either
      await planOf({ hub: house({ attic: 'Zolder' }, { hall: 'Hal' }) }),
    ];
    for (const s of nothing) expect(s.part().shadowRoot!.querySelector('*:not(style)')).toBeNull();
  });

  test('it follows the rooms of the hub that come and go while it is open, and no longer than that', async () => {
    const listening = { on: 0 };
    const s = await planOf({ hub: house({ attic: 'Zolder' }), context: (ctx) => {
      const { subscribeStructure } = ctx.store;
      ctx.store.subscribeStructure = (listener) => { const stop = subscribeStructure(listener); listening.on += 1; return () => { listening.on -= 1; stop(); }; };
      return ctx;
    } });
    expect(s.says()).toBe('');
    await s.reload(house({ bed: 'Slaapkamer', attic: 'Zolder' }));
    expect(s.says()).toBe(`1 kamer heet zoals een ruimte in Homey. ${OPEN}`);
    await s.reload(house({ bed: 'Logeerkamer', attic: 'Zolder' }));
    expect(s.says()).toBe('');
    // put back in the page it still does
    const parent = s.element.parentNode!;
    s.element.remove();
    expect(listening.on).toBe(0);
    parent.append(s.element);
    await s.settled();
    await s.reload(house(HOUSE));
    expect(s.says()).toBe(`2 kamers heten zoals een ruimte in Homey. ${OPEN}`);
  });
});

describe('in the panel of a room', () => {
  test('the way to it is always there, whatever fits', async () => {
    for (const way of [{}, { hub: house({ attic: 'Zolder' }) }, { floors: [below(room('r-1', 'Slaapkamer', { zone: 'attic' }))] }]) {
      const s = await planOf({ on: AT, ...way });
      expect(s.says()).toBe(OPEN);
      s.element.remove();
    }
  });

  test('but not in a house without rooms', async () => {
    const s = await planOf({ on: AT, hub: snapshot(DEVICES) });
    expect([s.chosen(), s.says()]).toEqual([['r-1'], '']);
  });

  test('it opens the list in the place of the rest, and gives the focus back', async () => {
    const s = await planOf({ on: AT });
    await s.press(OPEN);
    expect([s.rows().length, s.all('mh-plan-props mh-text-field').length, s.focused()]).toEqual([2, 0, BACK]);
    await s.press(BACK);
    expect([s.rows().length, s.chosen(), s.focused(), s.edits]).toEqual([0, ['r-1'], OPEN, []]);
    await s.press(OPEN);
    await s.press(LINK);
    expect([s.zones(), s.edits.length, s.chosen(), s.focused(), s.said()]).toEqual([['bed', 'hall'], 1, ['r-1'], OPEN, '2 kamers gekoppeld.']);
  });

  test('it says there too how many were linked, for as long as that is so and until something is chosen', async () => {
    const s = await planOf({ on: AT });
    const before = structuredClone(s.stored().plan!);
    await s.press(OPEN);
    await s.press(LINK);
    expect([s.says(), s.focused()]).toEqual([`2 kamers gekoppeld. ${OPEN}`, OPEN]);
    await s.press(OPEN);
    await s.press(CANCEL);
    expect(s.says()).toBe(`2 kamers gekoppeld. ${OPEN}`);
    await s.elsewhere({ type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', plan: before });
    expect([s.chosen(), s.says()]).toEqual([['r-1'], OPEN]);
    await s.press(OPEN);
    await s.press(LINK);
    expect(s.says()).toBe(`2 kamers gekoppeld. ${OPEN}`);
    for (const [on, id] of [[[600, 330], 'r-2'], [AT, 'r-1']] as [PlanPoint, string][]) {
      await s.tap(on);
      expect([s.chosen(), s.says()]).toEqual([[id], OPEN]);
    }
  });
});

describe('the list', () => {
  test('has every room of all floors with what it was linked to, what fits or none', async () => {
    const s = await planOf({
      hub: house(HOUSE, { shed: 'Schuur' }),
      floors: [below(room('r-1', 'Slaapkamer'), room('r-2', 'Gang', { zone: 'hall' }), room('r-3', 'Hal', { zone: 'attic' }), room('r-4', '')), aFloor('f-roof', { name: 'Dak' }), above(room('r-1', 'Zolder'), room('r-5', 'Hok', { zone: 'shed' }))],
    });
    await s.press(OPEN);
    expect(s.rows()).toEqual([['Slaapkamer', 'slaapkamer', FITS], ['Gang', 'Hal'], ['Hal', 'Zolder'], ['Kamer', 'Geen'], ['Zolder', 'Zolder', FITS], ['Hok', 'Schuur']]);
    // under the floor that they are on; one without rooms is not there
    expect([...s.part().shadowRoot!.querySelectorAll('h3')].map((title) => title.textContent!.trim())).toEqual(['Kamers koppelen aan Homey', 'Beneden', 'Boven']);
    expect([s.options('Slaapkamer'), s.options('Hok')]).toEqual([['Geen', 'Hal', 'slaapkamer', 'Zolder'], ['Geen', 'Hal', 'slaapkamer', 'Zolder', 'Schuur']]);
    expect([s.edits, s.all('.chip'), s.focused()]).toEqual([[], [], BACK]);
  });

  test('names the floor of a room, for two can have the same name', async () => {
    const s = await planOf({ floors: [below(room('r-1', 'Slaapkamer')), above(room('r-2', 'Slaapkamer'))] });
    await s.press(OPEN);
    const root = s.part().shadowRoot!;
    const groups = [...root.querySelectorAll<HTMLElement>('section')].map((group) => [group.getAttribute('role'), root.getElementById(group.getAttribute('aria-labelledby') ?? '')?.textContent, group.querySelectorAll('select').length]);
    expect(groups).toEqual([['group', 'Beneden', 1], ['group', 'Boven', 1]]);
  });

  test('of a plan with one floor does not name that', async () => {
    const s = await planOf();
    await s.press(OPEN);
    const root = s.part().shadowRoot!;
    expect([root.querySelectorAll('h3').length, root.querySelectorAll('section[role], section[aria-labelledby]').length]).toEqual([1, 0]);
  });

  test('links them all in one step that can be undone, and says how many', async () => {
    const s = await planOf({ floors: [below(room('r-1', 'Slaapkamer'), room('r-2', 'Gang', { zone: 'hall', tap: { do: 'nothing' } }), room('r-3', 'Kelder')), above(room('r-4', 'Zolder'))] });
    const before = structuredClone(s.stored().plan!);
    await s.press(OPEN);
    await s.press(LINK);
    expect([s.edits.length, s.edits[0]!.group, s.zones(), s.said()]).toEqual([1, undefined, ['bed', 'hall', null, 'attic'], '2 kamers gekoppeld.']);
    // nothing else of them is another
    const now = structuredClone(s.stored().plan!);
    for (const floor of now.floors) for (const one of floor.rooms) if (one.id === 'r-1' || one.id === 'r-4') delete one.zone;
    expect(now).toEqual(before);
    // what somebody who sees it reads, with a way back to the list that has the focus
    expect([s.says(), s.focused()]).toEqual([`2 kamers gekoppeld. ${OPEN}`, OPEN]);
    await s.elsewhere({ type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:plan', plan: before });
    expect(s.says()).toBe(`2 kamers heten zoals een ruimte in Homey. ${OPEN}`);
  });

  test('says how many are linked no more when that is all that was done, to who sees it and to who hears it', async () => {
    for (const on of [undefined, AT]) {
      const s = await planOf({ on, floors: [below(room('r-1', 'Slaapkamer', { zone: 'bed' }), room('r-2', 'Gang', { zone: 'hall', shape: { x: 520, y: 40, w: 100, h: 320 } })), above(room('r-3', 'Zolder'))] });
      const none = async (...names: string[]) => {
        await s.press(OPEN);
        for (const name of names) await s.choose(name, 'Geen');
        await s.press(LINK);
      };
      await none('Slaapkamer', 'Gang', 'Zolder');
      expect([s.zones(), s.edits.length, s.said(), s.says(), s.focused()]).toEqual([[null, null, null], 1, '2 kamers losgekoppeld.', `2 kamers losgekoppeld. ${OPEN}`, OPEN]);
      await none('Zolder');
      expect([s.zones(), s.said()]).toEqual([['bed', null, null], '1 kamer gekoppeld.']);
      await none('Slaapkamer', 'Zolder');
      expect([s.said(), s.says()]).toEqual(['1 kamer losgekoppeld.', `1 kamer losgekoppeld. ${OPEN}`]);
      // one that is linked in the same go is what is said
      await none('Zolder');
      await none('Slaapkamer');
      expect([s.zones(), s.said(), s.says()]).toEqual([[null, null, 'attic'], '1 kamer gekoppeld.', `1 kamer gekoppeld. ${OPEN}`]);
      s.element.remove();
      vi.restoreAllMocks();
    }
  });

  test('takes another choice for each of them', async () => {
    const s = await planOf({ floors: [below(room('r-1', 'Slaapkamer'), room('r-2', 'Hal'), room('r-3', 'Berging', { zone: 'attic' }), room('r-4', 'Kelder'))] });
    await s.press(OPEN);
    await s.choose('Slaapkamer', 'Zolder');
    await s.choose('Hal', 'Geen');
    await s.choose('Berging', 'Geen');
    await s.choose('Kelder', 'Hal');
    expect([s.rows(), s.edits]).toEqual([[['Slaapkamer', 'Zolder'], ['Hal', 'Geen'], ['Berging', 'Geen'], ['Kelder', 'Hal']], []]);
    // what fits is still said to fit when it is chosen again
    await s.choose('Slaapkamer', 'slaapkamer');
    expect(s.rows()[0]).toEqual(['Slaapkamer', 'slaapkamer', FITS]);
    await s.press(LINK);
    expect([s.zones(), s.edits.length, s.said()]).toEqual([['bed', null, null, 'hall'], 1, '2 kamers gekoppeld.']);
    // a room without one keeps nothing of it
    expect(Object.keys(s.floor().rooms[2]!)).not.toContain('zone');
  });

  test('changes nothing when it is left, and has forgotten what was chosen the next time', async () => {
    const s = await planOf();
    for (const leave of [() => s.press(CANCEL), () => s.press(BACK)]) {
      await s.press(OPEN);
      await s.choose('Slaapkamer', 'Zolder');
      await leave();
      expect([s.edits, s.zones(), s.rows(), s.focused(), s.all('.chip').length > 0]).toEqual([[], [null, null], [], OPEN, true]);
    }
    await s.press(OPEN);
    await s.choose('Hal', 'Geen');
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
    s.selectOf('Hal').dispatchEvent(event);
    await s.settled();
    expect([event.defaultPrevented, s.edits, s.rows(), s.focused()]).toEqual([true, [], [], OPEN]);
    await s.press(OPEN);
    expect(s.rows()).toEqual([['Slaapkamer', 'slaapkamer', FITS], ['Hal', 'Hal', FITS]]);
  });

  test('leaves the way to it, which has the focus, when nothing is left that fits', async () => {
    const s = await planOf({ floors: [below(room('r-1', 'Slaapkamer'))] });
    await s.press(OPEN);
    await s.press(LINK);
    await s.press(OPEN);
    expect(s.rows()).toEqual([['Slaapkamer', 'slaapkamer']]);
    await s.press(LINK);
    expect([s.edits.length, s.rows(), s.says(), s.focused()]).toEqual([1, [], OPEN, OPEN]);
  });

  test('closes too when nothing in it was another choice', async () => {
    const s = await planOf();
    await s.press(OPEN);
    await s.choose('Slaapkamer', 'Geen');
    await s.choose('Hal', 'Geen');
    await s.press(LINK);
    expect([s.edits, s.rows(), s.focused(), s.says()]).toEqual([[], [], OPEN, `2 kamers heten zoals een ruimte in Homey. ${OPEN}`]);
  });

  test('says of a room whose own one is gone what that means, and leaves it alone', async () => {
    const GONE = 'Bestaat niet meer; een tik doet nu niets.';
    const s = await planOf({ floors: [below(room('r-1', 'Slaapkamer'), room('r-2', 'Hal', { zone: 'was' }), room('r-3', 'Zolder', { zone: 'was', tap: { do: 'board', boardId: 'd-1' } }))] });
    await s.press(OPEN);
    // a tap that goes elsewhere does that still
    expect(s.rows()).toEqual([['Slaapkamer', 'slaapkamer', FITS], ['Hal', 'Deze kamer bestaat niet meer.', GONE], ['Zolder', 'Deze kamer bestaat niet meer.']]);
    await s.choose('Zolder', 'Zolder');
    await s.press(LINK);
    expect([s.zones(), s.said()]).toEqual([['bed', 'was', 'attic'], '2 kamers gekoppeld.']);
  });

  test('does not link to a room of the hub that is gone since the list was opened', async () => {
    const s = await planOf({ floors: [below(room('r-1', 'Slaapkamer'), room('r-2', 'Hal'), room('r-3', 'Berging'), room('r-4', 'Bijkeuken', { zone: 'attic' }))] });
    await s.press(OPEN);
    await s.choose('Hal', 'slaapkamer');
    await s.choose('Berging', 'slaapkamer');
    await s.choose('Bijkeuken', 'Hal');
    await s.reload(house({ hall: 'Hal', attic: 'Zolder', shed: 'Berging' }));
    expect(s.rows()).toEqual([['Slaapkamer', 'Geen'], ['Hal', 'Hal', FITS], ['Berging', 'Berging', FITS], ['Bijkeuken', 'Hal']]);
    expect(s.options('Slaapkamer')).toEqual(['Geen', 'Berging', 'Hal', 'Zolder']);
    await s.press(LINK);
    expect([s.zones(), s.said()]).toEqual([[null, 'hall', 'shed', 'hall'], '3 kamers gekoppeld.']);
  });

  test('stays open, with what was chosen, when there is no room left for it', async () => {
    const { plan, tiles } = nearlyFull(10);
    const s = await planOf({ floors: plan.floors, tiles });
    await s.press(OPEN);
    await s.choose('Hal', 'Zolder');
    await s.press(LINK);
    expect([s.edits, s.rows()[1], s.bar()]).toEqual([[], ['Hal', 'Zolder'], expect.stringContaining('vol')]);
    await s.press(CANCEL);
    expect(s.focused()).toBe(OPEN);
  });

  test('is gone when something on the plan is chosen', async () => {
    const s = await planOf();
    await s.press(OPEN);
    await s.tap(AT);
    expect([s.chosen(), s.rows(), s.says()]).toEqual([['r-1'], [], OPEN]);
  });

  test('is gone too when what lies under the plan is looked at, and does not come back after that', async () => {
    const s = await planOf();
    await s.press(OPEN);
    await s.choose('Hal', 'Zolder');
    await s.click(s.button('Ondergrond'));
    expect(s.all('mh-plan-link-rooms')).toEqual([]);
    await s.click(s.all('.head button, .head mh-button').at(-1));
    expect([s.rows(), s.says(), s.focused()]).toEqual([[], `2 kamers heten zoals een ruimte in Homey. ${OPEN}`, 'Ondergrond']);
  });
});

test('the plan of a house with two floors is linked to the example house with two taps', async () => {
  let n = 0;
  const s = await planOf({ hub: toSnapshot(houseRaw('nl')), floors: startFrom('house', createTranslate('nl'), () => `n-${(n += 1)}`), tiles: [] });
  await s.press(OPEN);
  await s.press(LINK);
  const linked = s.stored().plan!.floors.flatMap(({ rooms }) => rooms.flatMap(({ name, zone: to }) => (to === undefined ? [] : [[name, to]])));
  expect(linked).toEqual([['Woonkamer', 'living'], ['Keuken', 'kitchen'], ['Hal', 'hall'], ['Slaapkamer', 'bedroom'], ['Badkamer', 'bathroom'], ['Werkkamer', 'study']]);
  expect([s.edits.length, s.said()]).toEqual([1, '6 kamers gekoppeld.']);
});
