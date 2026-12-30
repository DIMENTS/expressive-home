// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import { applyEdit, type LayoutEdit } from '../../../src/layout/edit';
import type { HubLayout, SectionLayout } from '../../../src/layout/types';
import { STARTERS } from '../../../src/plan/starters';
import { PLAN_LIMITS, type PlanFloor, type PlanSpot, type PlanView } from '../../../src/plan/types';
import {
  freshIds, planAnswer, type MhPlanFloors, type MhPlanStarters, type PlanAsk, type PlanAskDetail, type PlanEditDetail,
} from '../../../src/ui/panels/plan-floors';
import '../../../src/ui/panels/plan-floors';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import type { MenuItem, MhMenu } from '../../../src/ui/parts/menu';
import type { MhPlanDrawing } from '../../../src/ui/parts/plan-drawing';
import { deepAll, renderedText } from '../../helpers/deep';
import { board, hubLayout, ownSection, sensorTile } from '../../helpers/layout';
import { inside, key, mount, record } from '../../helpers/mount';
import { aFloor, aPlan, aSpot } from '../../helpers/plans';
import { fakeContext } from '../../helpers/ui-context';

// The floors of a plan that is being changed, and beginning one of them again.

afterEach(() => { document.body.replaceChildren(); });

const { ctx } = fakeContext([]);
const NL = createTranslate('nl');
const EN = createTranslate('en');
const WHERE = { dashboardId: 'd-1', sectionId: 'own:plan' };
const floorsOf = (count: number): PlanFloor[] => Array.from({ length: count }, (_, i) => aFloor(`f-${i + 1}`, { name: i === 0 ? 'Binnen' : `Verdieping ${i + 1}` }));
const says = (element: Node): string => renderedText(element).replace(/\s+/g, ' ').trim();

/** The section of a layout, with these places of its tiles. */
const layoutOf = (plan: PlanView, places: Record<string, PlanSpot[]> = {}): HubLayout => hubLayout([
  board(WHERE.dashboardId, [ownSection(WHERE.sectionId, Object.entries(places).map(([id, at]) => sensorTile(id, `device-${id}`, 'measure_temperature', { at })), { plan })]),
]);
const sectionOf = (layout: HubLayout): SectionLayout => layout.dashboards[0]!.sections![0]!;
const spotsOf = (section: SectionLayout): Record<string, PlanSpot[]> => Object.fromEntries(section.tiles.flatMap(({ id, at }) => (at ? [[id, at]] : [])));

/** What the element reports is done to a layout, as whoever holds it does, and that is what it shows next. */
async function atWork<E extends MhPlanFloors | MhPlanStarters>(tag: string, plan: PlanView, places: Record<string, PlanSpot[]> = {}, props: Partial<E> = {}) {
  let layout = layoutOf(plan, places);
  const shown = () => { const section = sectionOf(layout); return { plan: section.plan!, ...(tag === 'mh-plan-floors' ? { spots: spotsOf(section) } : {}) }; };
  const element = await mount<E>(tag, { ...shown(), floor: plan.floors[0]!.id, where: WHERE, ctx, ...props });
  const settled = async () => { for (let turn = 0; turn < 8; turn += 1) { await Promise.resolve(); await element.updateComplete; } };
  const edits = record<PlanEditDetail>(element, 'plan-edit');
  const asks = record<PlanAskDetail>(element, 'plan-ask');
  const goes = record<{ id: string }>(element, 'plan-floor');
  const happened: string[] = [];
  const act = (edit: LayoutEdit) => { layout = applyEdit(layout, edit); Object.assign(element, shown()); };
  element.addEventListener('plan-edit', (event) => { happened.push('edit'); act((event as CustomEvent<PlanEditDetail>).detail.edit); });
  element.addEventListener('plan-floor', (event) => { happened.push('floor'); element.floor = (event as CustomEvent<{ id: string }>).detail.id; });
  await settled();
  return {
    element, settled, edits, asks, goes, happened, plan: () => sectionOf(layout).plan!, places: () => spotsOf(sectionOf(layout)), names: () => sectionOf(layout).plan!.floors.map(({ name }) => name),
    yes: async (ask: PlanAsk) => { act(planAnswer(ask, sectionOf(layout).plan!, WHERE, NL)!); await settled(); },
  };
}

async function floors(plan: PlanView = { floors: floorsOf(2) }, places: Record<string, PlanSpot[]> = {}, props: Partial<MhPlanFloors> = {}) {
  const s = await atWork<MhPlanFloors>('mh-plan-floors', plan, places, props);
  const tabs = () => deepAll(s.element, '[role="tab"]');
  const menu = () => deepAll(s.element, 'mh-menu')[0] as MhMenu;
  const items = (): MenuItem[] => menu().groups.flatMap((group) => (group.kind === 'items' ? group.items : []));
  return {
    ...s, tabs, menu, items, add: () => deepAll(s.element, 'mh-button')[0] as HTMLElement & { disabled: boolean; label: string },
    open: async () => { deepAll(s.element, '[aria-haspopup="menu"]')[0]!.click(); await s.settled(); },
    choose: async (label: string) => {
      deepAll(s.element, '[aria-haspopup="menu"]')[0]!.click();
      await s.settled();
      [...menu().shadowRoot!.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => renderedText(item).includes(label))!.click();
      await s.settled();
    },
    field: () => deepAll(s.element, 'mh-text-field')[0] as (HTMLElement & { value: string; label: string; maxlength: number }) | undefined,
    type: async (value: string) => { deepAll(s.element, 'mh-text-field')[0]!.dispatchEvent(new CustomEvent('input', { detail: { value }, bubbles: true, composed: true })); await s.settled(); },
  };
}

describe('the floors', () => {
  test('are tabs, of which the one that is shown is chosen; another one is reported', async () => {
    const s = await floors({ floors: [aFloor('f-in'), aFloor('f-up', { name: 'Dak' }), aFloor('f-x', { name: '' })] });
    expect(inside(s.element, '[role="tablist"]').getAttribute('aria-label')).toBe('Verdiepingen');
    // one without a name is called after its place
    expect(s.tabs().map((tab) => [says(tab), tab.getAttribute('aria-selected'), tab.tabIndex])).toEqual([['Binnen', 'true', 0], ['Dak', 'false', -1], ['Verdieping 3', 'false', -1]]);
    s.tabs()[1]!.click();
    s.tabs()[0]!.click();
    await s.settled();
    expect(s.goes).toEqual([{ id: 'f-up' }, { id: 'f-in' }]);
    expect(s.edits).toEqual([]);
  });

  test('are gone through with the arrow keys, and those keys go no further', async () => {
    const s = await floors({ floors: floorsOf(3) });
    const heard = record(document.body, 'keydown');
    s.tabs()[0]!.focus();
    for (const [name, now] of [['ArrowRight', 1], ['ArrowRight', 2], ['ArrowRight', 0], ['ArrowLeft', 2], ['Home', 0], ['End', 2]] as const) {
      key(deepActiveElement(document)!, name);
      await s.settled();
      expect([s.goes.at(-1), deepActiveElement(document)]).toEqual([{ id: `f-${now + 1}` }, s.tabs()[now]]);
    }
    expect(heard).toEqual([]);
    key(deepActiveElement(document)!, 'x');
    expect(heard).toHaveLength(1);
  });

  test('one that is not there any more leaves the first one chosen', async () => {
    const s = await floors(undefined, {}, { floor: 'f-gone' });
    expect(s.tabs().map((tab) => tab.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    await s.choose('Later');
    expect(s.names()).toEqual(['Verdieping 2', 'Binnen']);
  });

  test('an added one is empty, as large as the first, called after its number, and is shown', async () => {
    const s = await floors({ floors: [aFloor('f-in', { h: 700, rooms: aPlan().floors[0]!.rooms })] });
    expect([says(s.add()), s.add().label]).toEqual(['Verdieping', 'Verdieping toevoegen']);
    s.add().click();
    await s.settled();
    const [first, second] = s.plan().floors;
    expect(second).toEqual({ id: expect.any(String) as string, name: 'Verdieping 2', w: 1000, h: 700, rooms: [], shapes: [], items: [], doors: [], texts: [] });
    expect(first!.rooms).toHaveLength(3);
    // it is there before it is asked for
    expect([s.happened, s.goes]).toEqual([['edit', 'floor'], [{ id: second!.id }]]);
    expect(s.edits).toEqual([{ edit: { type: 'set-plan', ...WHERE, plan: { floors: [first, second] } } }]);
    expect(s.tabs()[1]!.getAttribute('aria-selected')).toBe('true');
  });

  test('no two get the same number', async () => {
    const s = await floors({ floors: [aFloor('f-1'), aFloor('f-2', { name: 'Verdieping 3' })] });
    s.add().click();
    await s.settled();
    expect(s.names()).toEqual(['Binnen', 'Verdieping 3', 'Verdieping 4']);
  });

  test('with six of them none can be added, and why is there to read', async () => {
    const s = await floors({ floors: floorsOf(5) });
    expect([s.add().disabled, says(s.element).includes('hooguit 6')]).toEqual([false, false]);
    s.add().click();
    await s.settled();
    expect([s.names().length, s.add().disabled]).toEqual([6, true]);
    expect(says(s.element)).toContain('Er kunnen hooguit 6 verdiepingen zijn.');
    s.add().click();
    await s.settled();
    expect(s.names()).toHaveLength(6);
  });

  test('the last one that can be added gets the focus, as the button that had it goes off; until then it stays there', async () => {
    const s = await floors({ floors: floorsOf(4) });
    // it is always there, as only then what comes in it is read out
    const why = inside(s.element, '[role="status"]');
    expect(why.textContent!.trim()).toBe('');
    for (const host of [() => s.add(), () => s.element]) {
      s.add().focus();
      s.add().click();
      await s.settled();
      expect((deepActiveElement(document)!.getRootNode() as ShadowRoot).host).toBe(host());
    }
    expect([deepActiveElement(document), inside(s.element, '[role="status"]') === why, why.textContent!.trim()]).toEqual([s.tabs()[5], true, 'Er kunnen hooguit 6 verdiepingen zijn.']);
    // only once: from then on it stays wherever somebody goes
    (deepActiveElement(document) as HTMLElement).blur();
    await s.choose('Eerder');
    expect(deepActiveElement(document)).not.toBe(s.tabs()[4]);
  });
});

describe('the menu of a floor', () => {
  test('is that of the one that is shown, with what can be done with it', async () => {
    const s = await floors({ floors: floorsOf(3) });
    await s.open();
    expect(s.menu().label).toBe('Menu van Binnen');
    expect(s.items().map(({ label, disabled }) => [label, disabled ?? false])).toEqual([['Naam…', false], ['Eerder', true], ['Later', false], ['Weggooien', false]]);
    s.element.floor = 'f-3';
    await s.settled();
    expect(s.items().map(({ disabled }) => disabled ?? false)).toEqual([false, false, true, false]);
  });

  test('moves it, and it stays the one that is shown', async () => {
    const s = await floors({ floors: floorsOf(3), turn: 'never' });
    await s.choose('Later');
    expect([s.names(), s.goes]).toEqual([['Verdieping 2', 'Binnen', 'Verdieping 3'], []]);
    await s.choose('Eerder');
    expect(s.plan()).toEqual({ floors: floorsOf(3), turn: 'never' });
    expect(s.edits).toHaveLength(2);
  });

  test('gives it a name, that is there as it is typed and is one step to undo', async () => {
    const s = await floors();
    expect(s.field()).toBeUndefined();
    await s.choose('Naam');
    expect([s.field()!.value, s.field()!.label, s.field()!.maxlength, (deepActiveElement(document)!.getRootNode() as ShadowRoot).host]).toEqual(['Binnen', 'Naam', PLAN_LIMITS.text, s.field()]);
    await s.type('Be');
    await s.type('Beneden ');
    // a space at the end is still being typed
    expect([s.names(), s.field()!.value, says(s.tabs()[0]!)]).toEqual([['Beneden', 'Verdieping 2'], 'Beneden ', 'Beneden']);
    expect(new Set(s.edits.map(({ group }) => group))).toEqual(new Set(['plan:name:f-1']));
    // without a name it keeps the last one
    await s.type(' ');
    expect(s.names()[0]).toBe('Beneden');
  });

  test('the field for the name goes with Enter, with Escape and with another floor, and gives the focus back', async () => {
    const s = await floors();
    const heard = record(document.body, 'keydown');
    for (const name of ['Enter', 'Escape']) {
      await s.choose('Naam');
      key(s.field()!, name);
      await s.settled();
      expect([s.field(), (deepActiveElement(document) as HTMLElement).getAttribute('aria-haspopup')]).toEqual([undefined, 'menu']);
    }
    expect(heard).toEqual([]);
    await s.choose('Naam');
    s.tabs()[1]!.click();
    await s.settled();
    expect(s.field()).toBeUndefined();
  });

  test('the field for the name stays while something else is pressed, so that nothing moves away from under that, and goes with the click', async () => {
    const s = await floors();
    const beside = document.body.appendChild(document.createElement('button'));
    const clicked: boolean[] = [];
    beside.addEventListener('click', () => { clicked.push(s.field() !== undefined); });
    await s.choose('Naam');
    await s.type('Beneden');
    // as a mouse does it: down, and the focus goes there
    beside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    beside.focus();
    await s.settled();
    expect([deepActiveElement(document), s.field()?.value]).toEqual([beside, 'Beneden']);
    beside.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true }));
    beside.click();
    await s.settled();
    expect([clicked, s.field(), s.names()[0]]).toEqual([[true], undefined, 'Beneden']);
    // a click in the field itself is no going away
    await s.choose('Naam');
    inside(s.field()!, 'input').click();
    await s.settled();
    expect(s.field()).toBeDefined();
    // and one that is gone listens no more
    s.element.remove();
    beside.click();
    document.body.append(s.element);
    await s.settled();
    expect(s.field()).toBeDefined();
  });

  test('a name that is typed is only ever of the floor it was begun for', async () => {
    const s = await floors({ floors: [aFloor('f-1'), aFloor('f-2', { name: 'Dak' })] }, {}, { floor: 'f-2' });
    await s.choose('Naam');
    // thrown away on another screen, while it is typed here
    s.element.plan = { floors: [aFloor('f-1')] };
    await s.settled();
    expect([s.field(), s.tabs().map(says), s.edits]).toEqual([undefined, ['Binnen'], []]);
    // the same floor in another place, or drawn otherwise, is still that one
    const t = await floors(undefined, {}, { floor: 'f-2' });
    await t.choose('Naam');
    t.element.plan = { floors: [aFloor('f-2', { name: 'Dak', h: 900 }), aFloor('f-1')] };
    await t.settled();
    expect(t.field()).toBeDefined();
  });

  test('throws nothing away by itself, and never the last one', async () => {
    const s = await floors();
    await s.choose('Weggooien');
    expect([s.asks, s.edits]).toEqual([[expect.objectContaining({ what: 'remove-floor', floorId: 'f-1' })], []]);
    const one = await floors({ floors: floorsOf(1) });
    await one.open();
    expect(one.items().at(-1)).toMatchObject({ label: 'Weggooien', disabled: true, reason: 'Er blijft altijd één verdieping.' });
  });
});

describe('throwing a floor away', () => {
  const plan: PlanView = aPlan();
  const ask = (floorId: string): PlanAsk => ({ what: 'remove-floor', floorId });
  const up = (partial: Partial<PlanSpot> = {}) => aSpot({ floor: 'f-up', ...partial });

  test('is asked first, with how many devices stand nowhere else', async () => {
    const asked = async (spots: Record<string, PlanSpot[]>) => {
      const s = await floors(plan, {}, { floor: 'f-up', spots });
      await s.choose('Weggooien');
      expect(s.edits).toEqual([]);
      return s.asks;
    };
    expect(await asked({ a: [up()], b: [up(), up()], c: [up()], d: [up()], both: [aSpot(), up()], other: [aSpot()], none: [] })).toEqual([{
      what: 'remove-floor', floorId: 'f-up', question: { heading: 'Verdieping Dak weggooien?', text: '4 apparaten gaan naar Nog niet op de plattegrond.', ok: 'Weggooien' },
    }]);
    expect((await asked({ a: [up()] }))[0]!.question.text).toBe('1 apparaat gaat naar Nog niet op de plattegrond.');
    expect((await asked({ a: [aSpot(), up()] }))[0]!.question.text).toBe('Er staan geen apparaten op die nergens anders staan.');
  });

  test('takes its places along, and stairs that led there lead nowhere', async () => {
    const s = await floors(plan, { alone: [up()], both: [aSpot(), up()] });
    await s.yes(ask('f-up'));
    expect(s.names()).toEqual(['Binnen']);
    expect(s.places()).toEqual({ both: [aSpot()] });
    expect(s.plan().floors[0]!.items.map(({ id, to }) => [id, to])).toEqual([['i-1', undefined], ['i-2', undefined]]);
  });

  test('is nothing where the floor is gone, or the only one left', () => {
    expect([planAnswer(ask('f-gone'), plan, WHERE, NL), planAnswer(ask('f-1'), { floors: floorsOf(1) }, WHERE, NL)]).toEqual([null, null]);
  });
});

async function starters(plan: PlanView = { floors: [aFloor('f-in')] }, places: Record<string, PlanSpot[]> = {}, props: Partial<MhPlanStarters> = {}) {
  const s = await atWork<MhPlanStarters>('mh-plan-starters', plan, places, props);
  const cards = () => deepAll(s.element, 'button');
  return { ...s, cards, grounds: record(s.element, 'plan-ground'), press: async (name: string) => { cards().find((card) => says(card).startsWith(name))!.click(); await s.settled(); } };
}
const drawn: PlanFloor = aPlan().floors[0]!;

describe('beginning again', () => {
  test('there are five ways: four plans, each drawn small, and a file of one’s own', async () => {
    const s = await starters();
    expect(s.cards().map(says)).toEqual(['Bus', 'Caravan', 'Appartement', 'Huis met 2 lagen', 'Foto of tekening uit Bestanden']);
    expect(says(s.element)).toMatch(/^Begin met een voorbeeld of met een eigen ondergrond Bus/);
    // with something drawn that is what goes
    expect(says((await starters({ floors: [drawn] })).element)).toMatch(/^Opnieuw beginnen een voorbeeld om bij te werken, of een eigen ondergrond Bus/);
    const drawings = s.cards().map((card) => deepAll(card, 'mh-plan-drawing') as MhPlanDrawing[]);
    expect(drawings.map((all) => all.length)).toEqual([1, 1, 1, 2, 0]);
    expect(drawings.flat().every(({ mini, floor }) => mini && floor!.rooms.length > 0)).toBe(true);
    await s.press('Foto of tekening');
    expect([s.grounds.length, s.edits, s.asks]).toEqual([1, [], []]);
  });

  test('the drawings stay the same ones when something else of the plan changes', async () => {
    const s = await starters();
    const floors = () => (deepAll(s.element, 'mh-plan-drawing') as MhPlanDrawing[]).map(({ floor }) => floor);
    const before = floors();
    s.element.plan = { floors: [drawn] };
    await s.settled();
    expect(floors().every((floor, i) => floor === before[i])).toBe(true);
  });

  test('on an empty floor it begins at once, in one step, whatever stands on it or lies under it', async () => {
    const ground = drawn.ground!;
    const s = await starters({ floors: [aFloor('f-in', { ground })], turn: 'never' }, { a: [aSpot({ x: 900, y: 380 })] });
    await s.press('Bus');
    expect([s.asks, s.edits.length]).toEqual([[], 1]);
    const [floor] = s.plan().floors;
    expect([floor!.id, floor!.name, floor!.h, floor!.ground, floor!.rooms.length, floor!.items.length, s.plan().turn]).toEqual(['f-in', 'Binnen', 400, ground, 7, 12, 'never']);
    expect(s.places()).toEqual({ a: [aSpot({ x: 900, y: 380 })] });
  });

  test('where something is drawn it asks first', async () => {
    for (const part of ['rooms', 'shapes', 'items', 'doors', 'texts'] as const) {
      const s = await starters({ floors: [aFloor('f-in', { [part]: drawn[part] })] });
      await s.press('Bus');
      expect([s.edits, s.asks]).toEqual([[], [{ what: 'start-over', floorId: 'f-in', starter: 'van', question: {
        heading: 'Binnen opnieuw beginnen met Bus?', text: 'De kamers en vormen worden vervangen; de apparaten blijven waar ze staan.', ok: 'Opnieuw beginnen',
      } }]]);
    }
  });

  test('where the floor is not there any more the first one begins again, as that is the one that is shown', async () => {
    const s = await starters({ floors: [aFloor('f-1'), aFloor('f-2', { rooms: drawn.rooms })] }, {}, { floor: 'f-gone' });
    await s.press('Bus');
    expect([s.asks, s.plan().floors.map(({ id, rooms }) => [id, rooms.length])]).toEqual([[], [['f-1', 7], ['f-2', 3]]]);
    await s.press('Caravan');
    expect(s.asks).toEqual([expect.objectContaining({ what: 'start-over', floorId: 'f-1', starter: 'caravan' })]);
  });

  test('everything that was drawn is replaced; the devices stay where they are, on a lower floor at its edge', async () => {
    const plan: PlanView = { floors: [{ ...drawn, h: 1000 }, aPlan().floors[1]!] };
    const s = await starters(plan, { a: [aSpot({ x: 640, y: 120 }), aSpot({ floor: 'f-up', x: 20, y: 980 })], low: [aSpot({ y: 900 })] });
    await s.yes({ what: 'start-over', floorId: 'f-in', starter: 'caravan' });
    const [first, second] = s.plan().floors;
    expect([first!.h, first!.rooms.length, first!.texts, first!.ground]).toEqual([420, 4, [], drawn.ground]);
    // of what was there nothing is left, and the other floor still leads here
    expect(JSON.stringify(first)).not.toMatch(/"(?:r|s|i|o|x)-\d"/);
    expect([second!.items[0]!.to, s.places()]).toEqual(['f-in', { a: [aSpot({ x: 640, y: 120 }), aSpot({ floor: 'f-up', x: 20, y: 980 })], low: [aSpot({ y: 420 })] }]);
  });

  test('a house of two floors replaces this one and puts the other after it, and its stairs lead from one to the other', async () => {
    const s = await starters({ floors: [aFloor('f-in', { name: 'Schuur' }), aFloor('f-up', { name: 'Dak' })] }, {}, { floor: 'f-in' });
    await s.press('Huis');
    const [first, second, third] = s.plan().floors;
    // a name that somebody gave stays
    expect([first!.id, first!.name, second!.name, third!.id]).toEqual(['f-in', 'Schuur', 'Boven', 'f-up']);
    const leads = (floor: PlanFloor) => new Set([...floor.items, ...floor.doors].flatMap(({ to }) => (to ? [to] : [])));
    expect([leads(first!), leads(second!)]).toEqual([new Set([second!.id]), new Set(['f-in'])]);
    // one that still has the name every plan begins with is called as in the example
    const fresh = await starters();
    await fresh.press('Huis');
    expect(fresh.names()).toEqual(['Beneden', 'Boven']);
  });

  test('a house cannot begin where there is no room for its second floor, and why is there to read', async () => {
    const s = await starters({ floors: floorsOf(6) });
    const card = s.cards()[3]!;
    expect([card.getAttribute('aria-disabled'), inside(s.element, `#${card.getAttribute('aria-describedby')}`).textContent]).toEqual(['true', 'Er kunnen hooguit 6 verdiepingen zijn.']);
    expect(s.cards().filter((one) => one.getAttribute('aria-disabled') === 'true')).toHaveLength(1);
    await s.press('Huis');
    expect([s.edits, s.asks]).toEqual([[], []]);
    expect(planAnswer({ what: 'start-over', floorId: 'f-1', starter: 'house' }, { floors: floorsOf(6) }, WHERE, NL)).toBeNull();
    await s.press('Bus');
    expect(s.edits).toHaveLength(1);
  });

  test('every id is there once, also when one begins again and again', () => {
    let plan: PlanView = aPlan();
    for (const { id: starter } of [...STARTERS, ...STARTERS]) {
      const answer = planAnswer({ what: 'start-over', floorId: plan.floors.at(-1)!.id, starter }, plan, WHERE, NL) as Extract<LayoutEdit, { type: 'set-plan' }>;
      plan = sectionOf(applyEdit(layoutOf(plan), answer)).plan!;
      expect(plan).toEqual(answer.plan);
    }
    const next = freshIds(plan);
    const ids = plan.floors.flatMap((floor) => [floor.id, ...[floor.rooms, floor.shapes, floor.items, floor.doors, floor.texts].flat().map(({ id }) => id)]);
    expect(new Set([...ids, next(), next()]).size).toBe(ids.length + 2);
  });

  test('all of it is in the language of now', async () => {
    const s = await starters(undefined, {}, { ctx: { ...ctx, t: EN } });
    expect(says(s.cards()[2]!)).toBe(EN('plan.starter.flat'));
    await s.press(EN('plan.starter.van'));
    expect(s.plan().floors[0]!.rooms.map(({ name }) => name)).toContain('Garage');
    expect(s.plan().floors[0]!.rooms.map(({ name }) => name)).toContain('Bedroom');
  });
});
