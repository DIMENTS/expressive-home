import { afterEach, expect, test, vi } from 'vitest';
import { luminance } from '../../../src/theme/legible';
import { lightMapOf } from '../../../src/theme/photo-light';
import { onPhotoGround, photoGround, setPhotoGround, spotsOf } from '../../../src/ui/model/photo-ground';
import { drawn, whiteBeach } from '../../helpers/light-photos';

const [page, one, other] = [{}, {}, {}];
const stops: (() => void)[] = [];
afterEach(() => { for (const who of [page, one, other]) setPhotoGround(who, null); for (const stop of stops.splice(0)) stop(); });
const hears = () => { const listener = vi.fn(); stops.push(onPhotoGround(listener)); return listener; };

test('without a photo behind a text there is no name; with one it says what is drawn', () => {
  expect(photoGround()).toBe('');
  setPhotoGround(page, 'a1 40 light');
  const [first] = [photoGround()];
  expect(first).not.toBe('');
  // another file, another veil, and a photo of which it is known only now how light it is
  const names = ['b2 40 light', 'a1 44 light', 'a1 40'].map((what) => { setPhotoGround(page, what); return photoGround(); });
  expect(new Set([first, ...names]).size).toBe(4);
  setPhotoGround(page, 'a1 40 light');
  expect(photoGround()).toBe(first);
  setPhotoGround(page, null);
  expect(photoGround()).toBe('');
});

test('the order in which photos came does not matter, nor how many lie behind the same one', () => {
  setPhotoGround(page, 'a1 40');
  setPhotoGround(one, 'b2 30');
  const together = photoGround();
  setPhotoGround(page, null);
  setPhotoGround(page, 'a1 40');
  expect(photoGround()).toBe(together);
  setPhotoGround(other, 'b2 30');
  expect(photoGround()).toBe(together);
  // who leaves no longer counts
  setPhotoGround(other, null);
  expect(photoGround()).toBe(together);
  setPhotoGround(one, null);
  expect(photoGround()).not.toBe(together);
  // two photos never read as one
  setPhotoGround(page, 'a1');
  setPhotoGround(one, '40 b2 30');
  expect(photoGround()).not.toBe(together);
});

test('it is told when the name becomes another one, and only then', () => {
  const listener = hears();
  setPhotoGround(page, null);
  expect(listener).not.toHaveBeenCalled();
  setPhotoGround(page, 'a1 40');
  setPhotoGround(page, 'a1 40');
  setPhotoGround(one, 'a1 40');
  expect(listener).toHaveBeenCalledTimes(1);
  setPhotoGround(page, null);
  expect(listener).toHaveBeenCalledTimes(1);
  setPhotoGround(one, null);
  expect(listener).toHaveBeenCalledTimes(2);
  stops.splice(0)[0]!();
  setPhotoGround(page, 'a1 40');
  expect(listener).toHaveBeenCalledTimes(2);
});

test('of a photo a few colours count: its lightest and its darkest, as they are', () => {
  const { pixels, width, height } = drawn(whiteBeach);
  const map = lightMapOf(pixels, width, height);
  const found = spotsOf(map);
  expect([found.length, spotsOf(map) === found]).toEqual([16, true]);
  const all = Array.from({ length: map.cells.length / 3 }, (_, at) => luminance({ r: map.cells[at * 3]! / 255, g: map.cells[at * 3 + 1]! / 255, b: map.cells[at * 3 + 2]! / 255, a: 1 }));
  const own = found.map(luminance);
  expect([Math.max(...own), Math.min(...own)]).toEqual([Math.max(...all), Math.min(...all)]);
  // one that has fewer says each of them
  expect(spotsOf({ cols: 1, rows: 1, cells: Uint8Array.from([255, 0, 0, 0, 0, 51]) })).toEqual([{ r: 1, g: 0, b: 0, a: 1 }, { r: 0, g: 0, b: 0.2, a: 1 }]);
});
