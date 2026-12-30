import { describe, expect, test } from 'vitest';
import { createTranslate } from '../../../src/i18n';
import { applyEdit } from '../../../src/layout/edit';
import type { HubLayout, SectionLayout } from '../../../src/layout/types';
import { PLAN_LIMITS } from '../../../src/plan/types';
import { firstPlan, noPlanFor, keepFor, noRoomFor, planAdded, planRemoval, planSection, plansToKeep, planTitle } from '../../../src/ui/model/new-plan';
import { planChoices, plansElsewhere } from '../../../src/ui/model/plan-choices';
import { board, deepFreeze, hubLayout, overview, ownSection, sensorTile } from '../../helpers/layout';
import { aFloor, aSpot } from '../../helpers/plans';

const nl = createTranslate('nl');
const en = createTranslate('en');

const PLAN = { floors: [aFloor('f-in')] };
const tiles = (count: number) => Array.from({ length: count }, (_, i) => sensorTile(`t-${i}`, `dev-${i}`, 'measure_temperature', { at: [aSpot({ x: i })] }));
/** One that takes this many bytes, or a few more. */
const weighing = (bytes: number) => ({ floors: [aFloor('f-in', { name: 'x'.repeat(bytes - 100) })] });
const planned = (id: string, partial: Partial<SectionLayout> = {}) => ownSection(id, [], { plan: PLAN, ...partial });
const house = (count: number, partial: Partial<SectionLayout> = {}): HubLayout => hubLayout([overview(null), board('d-1', Array.from({ length: count }, (_, i) => planned(`own:${i}`, partial)))]);

test('a new plan is one floor with nothing on it, called as the language of the app says', () => {
  expect(firstPlan(nl)).toEqual({ floors: [{ id: 'f-1', name: 'Binnen', w: 1000, h: 640, rooms: [], shapes: [], items: [], doors: [], texts: [] }] });
  expect(firstPlan(en).floors[0]!.name).toBe('Inside');
});

test('it is kept as it is, on a section with tiles', () => {
  const layout = deepFreeze(hubLayout([overview(null), board('d-1', [ownSection('own:a', tiles(2).map(({ at: _at, ...tile }) => tile))])]));
  const next = applyEdit(layout, { type: 'set-plan', dashboardId: 'd-1', sectionId: 'own:a', plan: firstPlan(nl) });
  expect(next.dashboards[1]!.sections![0]!.plan).toEqual(firstPlan(nl));
});

describe('no room for another plan', () => {
  test('with fewer than eight, that are not full together, there is', () => {
    expect([noRoomFor(house(0)), noRoomFor(house(PLAN_LIMITS.plans - 1))]).toEqual([null, null]);
  });

  test('is because there are eight of them, or because they are full together', () => {
    expect(noRoomFor(house(PLAN_LIMITS.plans))).toBe('plan.limit.plans');
    // what is there can weigh more than it may: somebody else saved it, or an earlier version did
    expect(noRoomFor(house(PLAN_LIMITS.plans - 1, { plan: weighing(PLAN_LIMITS.houseBytes / 7) }))).toBe('plan.limit.house');
    // a new one weighs something too
    expect(new TextEncoder().encode(JSON.stringify(firstPlan(nl))).length).toBeLessThan(200);
    expect([200, 600].map((free) => noRoomFor(house(1, { plan: weighing(PLAN_LIMITS.houseBytes - free) })))).toEqual(['plan.limit.house', null]);
  });

  test('is what the layout says of it as well', () => {
    const at = (count: number) => { const layout = house(count); return applyEdit(layout, { type: 'add-section', dashboardId: 'd-1', section: planned('own:new'), index: Infinity }) !== layout; };
    expect([at(PLAN_LIMITS.plans - 1), at(PLAN_LIMITS.plans)]).toEqual([true, false]);
  });

  test('is also so for a copy of one that does not fit beside what there is', () => {
    const layout = house(7, { plan: weighing(PLAN_LIMITS.bytes) });
    expect([noRoomFor(layout), noRoomFor(layout, planned('own:x', { plan: weighing(PLAN_LIMITS.bytes - 1024) })), noRoomFor(layout, planned('own:x', { plan: weighing(PLAN_LIMITS.bytes + 1024) }))]).toEqual([null, null, 'plan.limit.house']);
    const spots = tiles(PLAN_LIMITS.tiles);
    expect(noRoomFor(layout, planned('own:x', { tiles: spots, plan: weighing(PLAN_LIMITS.bytes - 1024) }))).toBe('plan.limit.house');
  });

  test('on a section is also because it has more tiles than can stand on one', () => {
    const with150 = hubLayout([board('d-1', [ownSection('own:a', tiles(PLAN_LIMITS.tiles)), ownSection('own:b', tiles(PLAN_LIMITS.tiles + 1))])]);
    expect([noPlanFor(with150, 'd-1', 'own:a'), noPlanFor(with150, 'd-1', 'own:b')]).toEqual([null, 'plan.limit.tiles']);
    // that comes last: with a house that is full nothing helps
    const layout = { ...with150, dashboards: [...with150.dashboards, board('d-2', house(PLAN_LIMITS.plans).dashboards[1]!.sections)] };
    expect(noPlanFor(layout, 'd-1', 'own:b')).toBe('plan.limit.plans');
  });
});

describe('taking a plan away', () => {
  const of = (count: number, panel: boolean, t = nl) => {
    const layout = hubLayout([overview(null), board('d-1', [planned('own:a', { name: 'Camper', tiles: tiles(count) })], panel ? { arrangement: { kind: 'panel' } } : {})]);
    return { layout, ...planRemoval(layout, { dashboardId: 'd-1', sectionId: 'own:a' }, t) };
  };

  test('is asked first, and says that what is in the section stays', () => {
    const { layout, edit, question } = of(3, false);
    expect(question).toEqual({ heading: 'Plattegrond weghalen?', text: 'De sectie en haar tegels blijven.', ok: 'Weghalen' });
    const [section] = applyEdit(layout, edit).dashboards[1]!.sections!;
    expect([section!.plan, section!.tiles.map(({ id, at }) => [id, at])]).toEqual([undefined, [['t-0', undefined], ['t-1', undefined], ['t-2', undefined]]]);
  });

  test('says of a panel that it becomes an ordinary dashboard, when it has more than one tile', () => {
    const many = of(2, true);
    expect(many.question.text).toBe('De sectie en haar tegels blijven. In een paneel past maar één tegel, dus dit wordt een gewoon dashboard.');
    expect(of(2, true, en).question.text).toBe('The section and its tiles stay. A panel only has room for one tile, so this becomes an ordinary dashboard.');
    expect(applyEdit(many.layout, many.edit).dashboards[1]!.arrangement).toBeUndefined();
    const one = of(1, true);
    expect(one.question.text).toBe('De sectie en haar tegels blijven.');
    expect(applyEdit(one.layout, one.edit).dashboards[1]!.arrangement).toEqual({ kind: 'panel' });
  });
});

test('a new section for a plan is as wide as a flowing grid, and has a name and an icon', () => {
  const section = planSection('own:new', nl);
  expect(section).toEqual({ id: 'own:new', kind: 'own', column: 'left', name: 'Plattegrond', icon: 'map', tiles: [], hero: null, span: 'full', plan: firstPlan(nl) });
  const layout = hubLayout([overview(null), board('d-1', [], { arrangement: { kind: 'grid', columns: 3 } })]);
  expect(applyEdit(layout, { type: 'add-section', dashboardId: 'd-1', section, index: Infinity }).dashboards[1]!.sections).toEqual([section]);
});

test('a plan is called after its section, and one that has no other name is called that once', () => {
  expect([planTitle('Camper', nl), planTitle('Plattegrond', nl), planTitle('Floor plan', en), planTitle('Van', en)]).toEqual(['Plattegrond Camper', 'Plattegrond', 'Floor plan', 'Floor plan Van']);
});

test('the plans on the other dashboards, with the name of their dashboard where two are called the same', () => {
  const layout = hubLayout([
    overview([planned('own:a', { name: 'Camper' }), ownSection('own:b', [], { name: 'Buiten' })]),
    board('d-1', [planned('own:c', { name: 'Huis' })], { name: 'Wand' }), board('d-2', [planned('own:d', { name: 'Camper' })], { name: 'Tablet' }), board('d-3', [planned('own:e', { name: null })], { name: 'Boot' }),
  ]);
  expect(plansElsewhere(layout, 'd-1', nl).map(({ section, name, on }) => [section.id, name, on])).toEqual([
    ['own:a', 'Plattegrond Camper', 'Overzicht'], ['own:d', 'Plattegrond Camper', 'Tablet'], ['own:e', 'Plattegrond Nieuwe sectie', null],
  ]);
  expect(plansElsewhere(layout, 'd-9', nl)).toHaveLength(4);
});

describe('what can be added', () => {
  const van = planned('own:a', { name: 'Camper', tiles: tiles(2) });
  const layout = deepFreeze(hubLayout([overview([van]), board('d-1', [ownSection('own:b', [])]), board('d-p', [planned('own:panel', { name: 'Wand' })], { arrangement: { kind: 'panel' } })]));

  test('to a dashboard is a new plan, and to a panel also a copy of each one that stands elsewhere, those first', () => {
    expect(planChoices(layout, { dashboardId: 'd-1', panel: false }, nl)).toEqual([{ from: null, name: 'Plattegrond', about: 'Een tekening van je huis, met je apparaten erop.', no: null }]);
    expect(planChoices(layout, { dashboardId: 'd-p', panel: true }, nl)).toEqual([
      { from: van, name: 'Plattegrond Camper', about: 'Vult het scherm, met alle apparaten erop.', no: null }, { from: null, name: 'Plattegrond', about: 'Een tekening van je huis, met je apparaten erop.', no: null },
    ]);
  });

  test('says where a plan stands when two are called the same, and why one cannot be had', () => {
    const twice = hubLayout([overview([van]), board('d-2', [planned('own:d', { name: 'Camper' })], { name: 'Tablet' }), board('d-p', [], { arrangement: { kind: 'panel' } })]);
    expect(planChoices(twice, { dashboardId: 'd-p', panel: true }, nl).map(({ about }) => about)).toEqual(['Overzicht · Vult het scherm, met alle apparaten erop.', 'Tablet · Vult het scherm, met alle apparaten erop.', 'Een tekening van je huis, met je apparaten erop.']);
    expect(planChoices(house(PLAN_LIMITS.plans), { dashboardId: 'overview', panel: true }, nl).map(({ no }) => no)).toEqual(Array(PLAN_LIMITS.plans + 1).fill('plan.limit.plans'));
  });

  test('to a panel counts without the plan that it takes the place of', () => {
    const full = hubLayout([overview(null), board('d-1', Array.from({ length: PLAN_LIMITS.plans - 1 }, (_, i) => planned(`own:${i}`))), board('d-p', [planned('own:panel')], { arrangement: { kind: 'panel' } })]);
    expect(planChoices(full, { dashboardId: 'd-p', panel: true }, nl).every(({ no }) => no === null)).toBe(true);
    expect(planChoices(full, { dashboardId: 'd-1', panel: false }, nl)[0]!.no).toBe('plan.limit.plans');
  });

  test('is a new section at the end, or the whole of the panel; only a new one is opened with what it can begin with', () => {
    const added = planAdded({ dashboardId: 'd-1', panel: false, newId: 'own:new' }, null, nl);
    expect(added).toEqual({ edit: { type: 'add-section', dashboardId: 'd-1', section: planSection('own:new', nl), index: Infinity }, open: { sectionId: 'own:new', start: 'starters' } });
    expect(applyEdit(layout, added.edit).dashboards[1]!.sections!.at(-1)!.id).toBe('own:new');
    const alone = planAdded({ dashboardId: 'd-p', panel: true, newId: 'own:new' }, null, nl);
    const whole = applyEdit(layout, alone.edit).dashboards[2]!.sections!;
    expect([whole.map(({ id, plan }) => [id, plan]), alone.open]).toEqual([[[alone.open!.sectionId, firstPlan(nl)]], { sectionId: whole[0]!.id, start: 'starters' }]);
  });

  test('a copy for a panel has tiles of its own, each in its place, and is not opened', () => {
    const { edit, open } = planAdded({ dashboardId: 'd-p', panel: true, newId: 'own:new' }, van, nl);
    const [copy, ...more] = applyEdit(layout, edit).dashboards[2]!.sections!;
    expect([open, more, copy!.name, copy!.plan]).toEqual([null, [], 'Camper', PLAN]);
    expect(copy!.tiles.map(({ at }) => at)).toEqual(van.tiles.map(({ at }) => at));
    expect(copy!.tiles.some(({ id }) => van.tiles.some((tile) => tile.id === id))).toBe(false);
  });
});

describe('what stays when a dashboard becomes a panel', () => {
  test('can be each of its plans, by name; without one there is nothing to choose of them', () => {
    const layout = hubLayout([overview(null), board('d-1', [ownSection('own:b', tiles(1)), planned('own:a', { name: 'Camper' }), planned('own:c', { name: 'Boot' })])]);
    expect(plansToKeep(layout, 'd-1', nl)).toEqual({ options: [{ id: 'plan:own:a', label: 'Plattegrond Camper' }, { id: 'plan:own:c', label: 'Plattegrond Boot' }], alone: false });
    expect([plansToKeep(layout, 'overview', nl), plansToKeep(layout, 'd-9', nl)]).toEqual([{ options: [], alone: false }, { options: [], alone: false }]);
  });

  test('is not asked of a dashboard that is a plan and nothing else, also with tiles on that', () => {
    const layout = hubLayout([overview(null), board('d-1', [planned('own:a', { tiles: tiles(3) })])]);
    expect(plansToKeep(layout, 'd-1', nl).alone).toBe(true);
  });

  test('is a whole plan, or one tile', () => {
    expect([keepFor('plan:own:a'), keepFor('t-1'), keepFor(null)]).toEqual([{ keepPlanId: 'own:a' }, { keepTileId: 't-1' }, { keepTileId: null }]);
    const layout = hubLayout([overview(null), board('d-1', [ownSection('own:b', tiles(1)), planned('own:a')])]);
    const next = applyEdit(layout, { type: 'set-arrangement', dashboardId: 'd-1', arrangement: { kind: 'panel' }, ...keepFor('plan:own:a') });
    expect(next.dashboards[1]!.sections!.map(({ id }) => id)).toEqual(['own:a']);
  });
});
