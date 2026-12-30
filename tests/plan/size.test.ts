import { expect, test } from 'vitest';
import { housePlans, planBytes, planSpace } from '../../src/plan/size';
import { PLAN_LIMITS } from '../../src/plan/types';
import { board, hubLayout, overview, ownSection, sensorTile } from '../helpers/layout';
import { aFloor, aPlan, aPlanSection, aSpot, biggestPlan } from '../helpers/plans';

const kB = 1024;

test('a plan is measured in bytes and not in letters, with the places of its tiles', () => {
  const named = (name: string) => planBytes({ floors: [aFloor('f-in', { name })] }, []);
  expect([named('Garage') - named('Garag'), named('Garagé') - named('Garag'), named('Garag🚐') - named('Garag')]).toEqual([1, 2, 4]);
  expect(named('Garage')).toBe(JSON.stringify({ floors: [aFloor('f-in', { name: 'Garage' })] }).length);
  const alone = planBytes(aPlan(), []);
  expect(planBytes(aPlan(), [[aSpot()]])).toBe(alone + JSON.stringify([aSpot()]).length);
  expect(planBytes(aPlan(), [[aSpot(), aSpot({ x: 1 })], [aSpot()]])).toBe(alone + JSON.stringify([aSpot(), aSpot({ x: 1 })]).length + JSON.stringify([aSpot()]).length);
  // a tile without a place weighs nothing
  expect(planBytes(aPlan(), [[], []])).toBe(alone);
});

test('it is fine up to nine tenths, then almost full, and full as soon as one byte does not fit', () => {
  expect(planSpace(0)).toEqual({ state: 'fine', used: 0, most: 64 });
  expect(planSpace(57 * kB)).toEqual({ state: 'fine', used: 57, most: 64 });
  expect(planSpace(57.6 * kB - 1)).toMatchObject({ state: 'fine' });
  expect(planSpace(Math.ceil(57.6 * kB))).toEqual({ state: 'almost', used: 58, most: 64 });
  expect(planSpace(64 * kB)).toEqual({ state: 'almost', used: 64, most: 64 });
  expect(planSpace(64 * kB + 1)).toEqual({ state: 'full', used: 65, most: 64 });
});

test('the plans of a house are counted over all of its dashboards', () => {
  const one = aPlanSection('own:plan');
  const bytes = planBytes(one.plan!, one.tiles.map((tile) => tile.at ?? []));
  const plain = ownSection('own:a', [sensorTile('t-1', 'd1')]);
  expect(housePlans(hubLayout([overview(null), board('d-1', [plain])]))).toEqual({ plans: 0, bytes: 0 });
  expect(housePlans(hubLayout([overview([plain, one]), board('d-1', [])]))).toEqual({ plans: 1, bytes });
  expect(housePlans(hubLayout([overview([one]), board('d-1', [plain, aPlanSection('own:other')])]))).toEqual({ plans: 2, bytes: bytes * 2 });
});

test('the largest plan there is to try things with is almost full', () => {
  const plan = biggestPlan();
  const { state, used } = planSpace(planBytes(plan, []));
  expect([state, used, plan.floors.length, plan.floors.map((floor) => floor.rooms.length)]).toEqual(['almost', 64, PLAN_LIMITS.floors, plan.floors.map(() => PLAN_LIMITS.rooms)]);
});
