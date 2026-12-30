import { expect, test } from 'vitest';
import { createTemplateRoom, type Seat } from '../../src/templates/room';
import { TEMPLATE_LIMITS } from '../../src/templates/types';

// How many charts and photos of templates a dashboard shows at a time: whoever comes into view asks for a place, and
// whoever waits is told when there is one.

function setup() {
  const room = createTemplateRoom();
  const told: string[] = [];
  const chart = (name: string): Seat => room.chart(() => { told.push(name); });
  const photo = (file: string, name = file): Seat => room.photo(file, () => { told.push(name); });
  return { told, chart, photo };
}
const has = (seats: Seat[]): boolean[] => seats.map((seat) => seat.has());

test('twelve charts get a place, the next does not', () => {
  const { told, chart } = setup();
  const seats = Array.from({ length: TEMPLATE_LIMITS.shownCharts + 1 }, (_, n) => chart(`c${n}`));
  expect(TEMPLATE_LIMITS.shownCharts).toBe(12);
  expect(has(seats)).toEqual([...Array(12).fill(true), false]);
  // whoever gets a place at once sees that for itself
  expect(told).toEqual([]);
});

test('when a chart goes out of view, the first that waits gets its place', () => {
  const { told, chart } = setup();
  const seats = Array.from({ length: 15 }, (_, n) => chart(`c${n}`));
  seats[3]!.leave();
  expect(told).toEqual(['c12']);
  expect([seats[3]!.has(), ...has(seats.slice(12))]).toEqual([false, true, false, false]);
  // one that waits and leaves gives nothing free, and is passed over
  seats[13]!.leave();
  expect(told).toEqual(['c12']);
  seats[0]!.leave();
  expect(told).toEqual(['c12', 'c14']);
});

test('leaving twice gives one place', () => {
  const { chart } = setup();
  const seats = Array.from({ length: 14 }, (_, n) => chart(`c${n}`));
  seats[0]!.leave();
  seats[0]!.leave();
  expect(has(seats.slice(12))).toEqual([true, false]);
});

test('twelve different photos get a place; one that is already shown counts once', () => {
  const { chart, photo } = setup();
  const seats = Array.from({ length: 12 }, (_, n) => photo(`asset:p${n}`));
  const again = photo('asset:p0', 'again');
  const more = photo('asset:p12');
  expect([...has(seats), again.has(), more.has()]).toEqual([...Array(13).fill(true), false]);
  // charts have places of their own
  expect(chart('c').has()).toBe(true);
});

test('the place of a photo is free when the last that shows it is gone, and everyone who waits for the next photo is told', () => {
  const { told, photo } = setup();
  const seats = Array.from({ length: 12 }, (_, n) => photo(`asset:p${n}`));
  const again = photo('asset:p0');
  const waiting = [photo('asset:new', 'new 1'), photo('asset:other', 'other'), photo('asset:new', 'new 2')];
  seats[0]!.leave();
  expect([again.has(), ...has(waiting), told.length]).toEqual([true, false, false, false, 0]);
  again.leave();
  expect([...has(waiting), ...told]).toEqual([true, false, true, 'new 1', 'new 2']);
});

test('one that leaves or asks while it is told of its place does no harm', () => {
  const room = createTemplateRoom();
  const seats = Array.from({ length: 12 }, () => room.chart(() => {}));
  const told: string[] = [];
  const first: Seat = room.chart(() => { told.push('first'); first.leave(); });
  const second = room.chart(() => { told.push('second'); room.chart(() => { told.push('late'); }); });
  seats[0]!.leave();
  expect([told, first.has(), second.has()]).toEqual([['first', 'second'], false, true]);
});
