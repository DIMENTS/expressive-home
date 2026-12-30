import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { picturesHere } from '../../src/ui/pictures-here';

// Whether a picture came in on this page: asked before it cuts something, because nothing is left of that without it.

class FakeImage {
  static made: FakeImage[] = [];
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  crossOrigin: string | null = null;
  /** How it was asked for: what is said after the address comes too late. */
  asked: string | null = null;
  #src = '';
  get src(): string { return this.#src; }
  set src(address: string) { [this.#src, this.asked] = [address, this.crossOrigin]; }
  constructor() { FakeImage.made.push(this); }
}
beforeEach(() => { FakeImage.made = []; vi.stubGlobal('Image', FakeImage); });
afterEach(() => { vi.unstubAllGlobals(); });

function page() {
  const changed = vi.fn();
  const waits: { run: () => void; ms: number }[] = [];
  const here = picturesHere(changed, (run, ms) => { waits.push({ run, ms }); });
  return { here, changed, waits };
}
const asked = () => FakeImage.made.map(({ src }) => src);
const [SUN, MOON] = ['http://192.0.2.1:8790/api/file/0a', 'http://192.0.2.1:8790/api/file/0b?size=small'];

test('nothing is fetched before somebody asks, and then once; it is there when it came in, and the page hears of that', () => {
  const { here, changed } = page();
  expect(asked()).toEqual([]);
  expect([here(SUN), here(SUN), here(MOON)]).toEqual([false, false, false]);
  expect(asked()).toEqual([SUN, MOON]);
  expect(changed).not.toHaveBeenCalled();
  FakeImage.made[0]!.onload!();
  expect(changed).toHaveBeenCalledTimes(1);
  expect([here(SUN), here(MOON)]).toEqual([true, false]);
  expect(asked()).toHaveLength(2);
});

test('it is asked for the way a browser asks for a mask: another way would be fetched once more, and that one can fail', () => {
  const { here, waits } = page();
  here(SUN);
  FakeImage.made[0]!.onerror!();
  waits[0]!.run();
  expect(FakeImage.made.map(({ asked: how }) => how)).toEqual(['anonymous', 'anonymous']);
});

test('the picture stays for as long as the page does: a browser would fetch what nothing holds again for a mask that is drawn later', async () => {
  setFlagsFromString('--expose_gc');
  const collect = runInNewContext('gc') as () => void;
  const { here } = page();
  here(SUN);
  const came = new WeakRef(FakeImage.made[0]!);
  const other = new WeakRef(new FakeImage());
  came.deref()!.onload!();
  FakeImage.made = [];
  // what a WeakRef was asked for stays until the turn is over
  await new Promise((done) => { setTimeout(done, 0); });
  collect();
  expect([here(SUN), other.deref() === undefined, came.deref()?.src]).toEqual([true, true, SUN]);
});

test('one that does not come in is asked for again by itself, each time later, and never more than an hour', () => {
  const { here, changed, waits } = page();
  here(SUN);
  for (let i = 0; i < 20; i += 1) {
    FakeImage.made.at(-1)!.onerror!();
    expect([here(SUN), asked().length, waits.length]).toEqual([false, i + 1, i + 1]);
    waits.at(-1)!.run();
  }
  expect(new Set(asked())).toEqual(new Set([SUN]));
  expect(waits.slice(0, 4).map(({ ms }) => ms)).toEqual([5_000, 10_000, 20_000, 40_000]);
  // a wait that is too long for a browser would be none at all
  expect(waits.at(-1)!.ms).toBe(3_600_000);
  expect(changed).not.toHaveBeenCalled();
  FakeImage.made.at(-1)!.onload!();
  expect([here(SUN), changed.mock.calls.length]).toEqual([true, 1]);
});
