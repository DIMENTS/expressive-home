import { expect, test } from 'vitest';
import { slideAt, slidesOf, type FramePhoto, type Slide } from '../../src/wall/frame';

const at = (time: string): number => Date.parse(`2026-12-23T${time}Z`);
const MINUTE = 60_000;
/** Photos by their names: a name with a capital is upright. */
const photos = (...names: string[]): FramePhoto[] => names.map((name) => ({ file: name, upright: name !== name.toLowerCase() }));
const LYING = { upright: false, pairs: true };
const STANDING = { upright: true, pairs: true };
const alone = (...names: string[]): Slide[] => slidesOf(photos(...names), { upright: false, pairs: false });
type How = Parameters<typeof slideAt>[2];
const IN_ORDER: How = { every: 5, order: 'order', seed: 'zomer' };
const SHUFFLED: How = { every: 5, order: 'shuffle', seed: 'zomer' };
/** What is shown one after the other, from a moment on. */
const row = (slides: Slide[], how: How, count: number, from = at('12:00:00')): string[] =>
  Array.from({ length: count }, (_, turn) => slideAt(from + turn * how.every * MINUTE, slides, how)!.now.photos.join('+'));

// ----- what is shown together -----

test('every photo on its own, with its place in the album', () => {
  expect(slidesOf(photos('a', 'b', 'c'), LYING)).toEqual([{ photos: ['a'], place: 1 }, { photos: ['b'], place: 2 }, { photos: ['c'], place: 3 }]);
  expect(slidesOf([], LYING)).toEqual([]);
});

test('on a screen that lies, two upright photos after each other stand side by side; one alone does not', () => {
  expect(slidesOf(photos('a', 'B', 'C', 'd', 'E', 'f'), LYING)).toEqual([
    { photos: ['a'], place: 1 }, { photos: ['B', 'C'], place: 2 }, { photos: ['d'], place: 4 }, { photos: ['E'], place: 5 }, { photos: ['f'], place: 6 },
  ]);
  // of three the last is alone, and none is in two of them
  expect(slidesOf(photos('A', 'B', 'C'), LYING).map((slide) => slide.photos)).toEqual([['A', 'B'], ['C']]);
  expect(slidesOf(photos('A', 'B', 'C', 'D'), LYING).map((slide) => slide.photos)).toEqual([['A', 'B'], ['C', 'D']]);
});

test('on an upright screen it is the other way round', () => {
  expect(slidesOf(photos('a', 'b', 'C', 'D', 'e'), STANDING).map((slide) => slide.photos)).toEqual([['a', 'b'], ['C'], ['D'], ['e']]);
});

test('where two at a time is too much, every photo is alone', () => {
  expect(slidesOf(photos('A', 'B', 'c'), { upright: false, pairs: false }).map((slide) => slide.photos)).toEqual([['A'], ['B'], ['c']]);
});

// ----- when -----

test('another one exactly on the border, by the clock and not by when it began', () => {
  const slides = alone('a', 'b', 'c');
  const look = (time: string) => slideAt(at(time), slides, IN_ORDER)!;
  const first = look('12:00:00').now;
  expect([look('12:00:00.001').now, look('12:04:59.999').now, look('11:59:59.999').now === first]).toEqual([first, first, false]);
  expect(look('12:05:00').now).toBe(look('12:00:00').next);
  expect(['12:00:00', '12:04:59.999', '12:05:00'].map((time) => look(time).until)).toEqual([at('12:05:00'), at('12:05:00'), at('12:10:00')]);
});

test.each([[1, '12:07:00', '12:08:00'], [5, '12:05:00', '12:10:00'], [15, '12:00:00', '12:15:00'], [60, '12:00:00', '13:00:00']])('every %s minutes: from %s to %s', (every, from, to) => {
  const how = { ...IN_ORDER, every };
  const slides = alone('a', 'b');
  const now = slideAt(at('12:07:30'), slides, how)!;
  expect(now.until).toBe(at(to));
  expect([slideAt(at(from), slides, how)!.now, slideAt(at(from) - 1, slides, how)!.now, slideAt(at(to), slides, how)!.now]).toEqual([now.now, now.next, now.next]);
});

// ----- in which order -----

test('in order it goes round the album', () => {
  const shown = row(alone('a', 'b', 'c'), IN_ORDER, 7);
  const start = shown.indexOf('a');
  expect(shown.slice(start, start + 4)).toEqual(['a', 'b', 'c', 'a']);
  expect(shown.slice(3, 6)).toEqual(shown.slice(0, 3));
});

test.each([1, 2, 3, 4, 5, 24, 100])('shuffled, %s of them: every round has each of them once, and none comes twice in a row', (count) => {
  const names = Array.from({ length: count }, (_, i) => `p${i}`);
  const slides = alone(...names);
  for (const seed of ['zomer', 'winter', '']) {
    // from where a round begins
    const from = Math.floor(at('12:00:00') / (5 * MINUTE * count)) * 5 * MINUTE * count;
    const shown = row(slides, { ...SHUFFLED, seed }, count * 40, from);
    for (let round = 0; round < 40; round += 1) expect(shown.slice(round * count, (round + 1) * count).sort()).toEqual([...names].sort());
    if (count > 1) expect(shown.filter((name, turn) => name === shown[turn - 1])).toEqual([]);
  }
});

test('shuffled is not the order of the album, not the same every round, and favours none', () => {
  const names = ['a', 'b', 'c', 'd', 'e'];
  const from = Math.floor(at('12:00:00') / (25 * MINUTE)) * 25 * MINUTE;
  const shown = row(alone(...names), SHUFFLED, 5 * 400, from);
  const rounds = Array.from({ length: 400 }, (_, round) => shown.slice(round * 5, round * 5 + 5).join(''));
  // all 120 orders there are come by at some time, or nearly
  expect(new Set(rounds).size).toBeGreaterThan(100);
  for (const place of [0, 2, 4]) {
    for (const name of names) {
      const often = rounds.filter((round) => round[place] === name).length;
      expect([place, name, often > 50 && often < 110]).toEqual([place, name, true]);
    }
  }
});

test('two devices with the same album show the same at the same time; another album has an order of its own', () => {
  const names = ['a', 'b', 'c', 'd', 'e', 'f'];
  expect(row(alone(...names), { ...SHUFFLED }, 30)).toEqual(row(alone(...names), { ...SHUFFLED }, 30));
  expect(row(alone(...names), { ...SHUFFLED, seed: 'winter' }, 30)).not.toEqual(row(alone(...names), SHUFFLED, 30));
});

test('two that stand together stay together, however it is shuffled', () => {
  const slides = slidesOf(photos('a', 'B', 'C', 'd', 'E', 'F'), LYING);
  expect(new Set(row(slides, SHUFFLED, 40))).toEqual(new Set(['a', 'B+C', 'd', 'E+F']));
  expect(slides).toContain(slideAt(at('12:00:00'), slides, SHUFFLED)!.now);
});

// ----- what comes next -----

test.each([['order', IN_ORDER], ['shuffle', SHUFFLED]])('what comes next is what is shown then, also over the end of a round: %s', (_name, how) => {
  const slides = alone('a', 'b', 'c', 'd');
  for (let turn = 0; turn < 20; turn += 1) {
    const now = slideAt(at('12:02:00') + turn * 5 * MINUTE, slides, how)!;
    expect(slideAt(now.until, slides, how)!.now).toBe(now.next);
  }
});

test.each([['order', IN_ORDER], ['shuffle', SHUFFLED]])('one further than the clock says: the next one, for as long as this one would stay: %s', (_name, how) => {
  const slides = alone('a', 'b', 'c', 'd');
  for (let turn = 0; turn < 10; turn += 1) {
    const now = at('12:02:00') + turn * 5 * MINUTE;
    const [plain, further] = [slideAt(now, slides, how)!, slideAt(now, slides, { ...how, skip: 1 })!];
    expect([further.now, further.until]).toEqual([plain.next, plain.until]);
    expect(slideAt(plain.until, slides, { ...how, skip: 1 })!.now).toBe(further.next);
  }
});

test('one photo stays, with nothing after it, and an empty album shows nothing', () => {
  for (const how of [IN_ORDER, SHUFFLED, { ...SHUFFLED, skip: 3 }]) {
    expect(slideAt(at('12:02:00'), alone('a'), how)).toEqual({ now: { photos: ['a'], place: 1 }, next: null, until: at('12:05:00') });
    expect(slideAt(at('12:02:00'), [], how)).toBeNull();
  }
});

test('a clock that goes back shows what it did then, also before 1970', () => {
  const slides = alone('a', 'b', 'c');
  for (const how of [IN_ORDER, SHUFFLED]) {
    const before = slideAt(at('12:00:00'), slides, how);
    slideAt(at('15:00:00'), slides, how);
    expect(slideAt(at('12:00:00'), slides, how)).toEqual(before);
    for (const now of [0, -1, -7 * MINUTE, -1e12]) {
      const seen = slideAt(now, slides, how)!;
      expect([slides.includes(seen.now), slides.includes(seen.next!), seen.until > now, seen.until - now <= 5 * MINUTE]).toEqual([true, true, true, true]);
      expect(slideAt(seen.until, slides, how)!.now).toBe(seen.next);
    }
  }
});
