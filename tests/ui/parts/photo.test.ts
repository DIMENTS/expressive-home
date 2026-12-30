// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import '../../../src/ui/parts/photo';
import { MhPhoto } from '../../../src/ui/parts/photo';
import { inside, mount, settle } from '../../helpers/mount';

/** What the browser would say of what is near, told by the test. */
class Sight {
  static all: Sight[] = [];
  readonly targets = new Set<Element>();
  constructor(readonly told: (entries: IntersectionObserverEntry[]) => void, readonly options: IntersectionObserverInit = {}) { Sight.all.push(this); }
  observe(target: Element): void { this.targets.add(target); }
  unobserve(target: Element): void { this.targets.delete(target); }
  disconnect(): void { this.targets.clear(); Sight.all = Sight.all.filter((one) => one !== this); }
}
const tell = async (photo: MhPhoto, near: boolean): Promise<void> => {
  for (const one of Sight.all) if (one.targets.has(photo)) one.told([{ target: photo, isIntersecting: near } as unknown as IntersectionObserverEntry]);
  await settle(photo);
};
const watched = (): Element[] => Sight.all.flatMap((one) => [...one.targets]);

/** Every photo the browser was asked to decode, oldest first; the test says when each is done. */
let asked: { src: string | null; done(ok?: boolean): Promise<void> }[] = [];

beforeEach(() => {
  Sight.all = [];
  asked = [];
  vi.stubGlobal('IntersectionObserver', Sight);
  vi.spyOn(HTMLImageElement.prototype, 'decode').mockImplementation(function (this: HTMLImageElement) {
    return new Promise<void>((resolve, reject) => {
      asked.push({
        src: this.getAttribute('src'),
        done: async (ok = true) => {
          if (ok) resolve(); else reject(new DOMException('', 'EncodingError'));
          await new Promise((next) => setTimeout(next));
        },
      });
    });
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const [LAKE, BEACH] = ['/api/file/1', '/api/file/2'];
/** A photo with what it tells, in order. */
async function show(props: Partial<MhPhoto> = {}) {
  const heard: string[] = [];
  const photo = document.createElement('mh-photo');
  for (const type of ['photo-shown', 'photo-failed']) photo.addEventListener(type, (event) => heard.push(`${type} ${(event as CustomEvent<{ src: string }>).detail.src}`));
  Object.assign(photo, { src: LAKE, eager: true, ...props });
  document.body.append(photo);
  await settle(photo);
  return { photo, heard };
}
const img = (photo: MhPhoto): HTMLImageElement => inside<HTMLImageElement>(photo, 'img');
const src = (photo: MhPhoto): string | null => img(photo).getAttribute('src');
const seen = (photo: MhPhoto): boolean => img(photo).classList.contains('shown');
const change = async (photo: MhPhoto, props: Partial<MhPhoto>): Promise<void> => { Object.assign(photo, props); await settle(photo); };
const cssText = MhPhoto.styles.map((part) => part.cssText).join('\n').replace(/\s+/g, ' ');

// ----- one photo -----

test('a photo is seen once it is decoded, and not before', async () => {
  const { photo, heard } = await show();
  expect([src(photo), asked.map((one) => one.src), seen(photo), heard]).toEqual([LAKE, [LAKE], false, []]);
  await asked[0]!.done();
  expect([src(photo), seen(photo), heard]).toEqual([LAKE, true, [`photo-shown ${LAKE}`]]);
  expect(cssText).toMatch(/ img \{[^}]*opacity: 0;/);
  expect(cssText).toMatch(/ img\.shown \{ opacity: 1; transition: opacity var\(--motion-effects\); \}/);
  // for who asked for less motion at once
  expect(cssText).toMatch(/prefers-reduced-motion: reduce\) \{ \*, \*::before, \*::after \{ transition: none !important;/);
});

test('when it tells that it is there, it is', async () => {
  const { photo } = await show();
  const then: boolean[] = [];
  photo.addEventListener('photo-shown', () => then.push(seen(photo)));
  await asked[0]!.done();
  expect(then).toEqual([true]);
});

test('it is a picture nobody hears, drags or touches, with no name for own CSS', async () => {
  const { photo } = await show();
  expect(['alt', 'draggable', 'decoding'].map((name) => img(photo).getAttribute(name))).toEqual(['', 'false', 'async']);
  expect(photo.shadowRoot!.querySelectorAll('[part], [exportparts]')).toHaveLength(0);
  expect(photo.shadowRoot!.querySelectorAll('img')).toHaveLength(1);
  expect(cssText).toMatch(/:host \{[^}]*pointer-events: none;/);
});

test('the point that stays in view is measured, not written: another one moves the photo and loads nothing', async () => {
  const { photo } = await show({ focusPoint: [80, 35] });
  const at = (): string[] => ['--_x', '--_y'].map((name) => img(photo).style.getPropertyValue(name));
  expect(at()).toEqual(['80%', '35%']);
  expect(cssText).toContain('object-position: var(--_x) var(--_y);');
  await asked[0]!.done();
  await change(photo, { focusPoint: [0, 100] });
  expect([at(), asked.length, seen(photo)]).toEqual([['0%', '100%'], 1, true]);
  // the policy of the page allows no style in what is written
  const written = JSON.stringify(photo.render());
  expect(written).toContain('<img ');
  expect(written).not.toContain('style');
});

test('it is in the middle and fills its frame, unless it has to be seen whole', async () => {
  const photo = await mount<MhPhoto>('mh-photo');
  expect([photo.focusPoint, photo.fit, photo.away, photo.eager, src(photo)]).toEqual([[50, 50], 'cover', false, false, null]);
  expect(cssText).toMatch(/ img \{[^}]*object-fit: cover;/);
  expect(cssText).toContain(':host([fit="contain"]) img { object-fit: contain; }');
  await change(photo, { fit: 'contain' });
  expect(photo.getAttribute('fit')).toBe('contain');
});

test('without a photo nothing is asked and nothing is told', async () => {
  for (const none of [null, '']) {
    const { photo, heard } = await show({ src: none });
    expect([src(photo), seen(photo), asked, heard]).toEqual([null, false, [], []]);
  }
});

// ----- another one, or one that cannot be shown -----

test('another photo while the first is still coming: only the last is ever seen', async () => {
  const { photo, heard } = await show();
  await change(photo, { src: BEACH });
  expect([src(photo), asked.map((one) => one.src)]).toEqual([BEACH, [LAKE, BEACH]]);
  // the browser lets go of the first, or was just done with it
  await asked[0]!.done();
  expect([seen(photo), heard]).toEqual([false, []]);
  await asked[1]!.done();
  expect([seen(photo), heard]).toEqual([true, [`photo-shown ${BEACH}`]]);
});

test('another photo in the place of one that is seen: unseen until that one is decoded too', async () => {
  const { photo, heard } = await show();
  await asked[0]!.done();
  await change(photo, { src: BEACH });
  expect([src(photo), seen(photo)]).toEqual([BEACH, false]);
  await asked[1]!.done();
  expect([seen(photo), heard]).toEqual([true, [`photo-shown ${LAKE}`, `photo-shown ${BEACH}`]]);
  await change(photo, { src: null });
  expect([src(photo), seen(photo), asked.length]).toEqual([null, false, 2]);
});

test('one that cannot be shown is told, and nothing is seen of it; another one is tried again', async () => {
  const { photo, heard } = await show();
  await asked[0]!.done(false);
  expect([seen(photo), heard]).toEqual([false, [`photo-failed ${LAKE}`]]);
  await change(photo, { src: BEACH });
  await asked[1]!.done();
  expect([seen(photo), heard.at(-1)]).toEqual([true, `photo-shown ${BEACH}`]);
});

test('one that went before it failed is not told of', async () => {
  const { photo, heard } = await show();
  await change(photo, { src: BEACH });
  await asked[0]!.done(false);
  await change(photo, { src: null });
  await asked[1]!.done(false);
  expect(heard).toEqual([]);
});

/**
 * A browser that keeps to the letter of the standard: on an element that has a photo already, a new address is only
 * waiting, and decode() answers for the photo that is still there.
 */
function answersForTheOldOne(): void {
  const mock = vi.mocked(HTMLImageElement.prototype.decode);
  const ask = mock.getMockImplementation()!;
  const has = new WeakSet<HTMLImageElement>();
  mock.mockImplementation(function (this: HTMLImageElement) {
    return has.has(this) ? Promise.resolve() : ask.call(this).then(() => { has.add(this); });
  });
}

test('another photo in the place of one that is seen is waited for itself, also where decode() answers for the old one', async () => {
  answersForTheOldOne();
  const { photo, heard } = await show();
  await asked[0]!.done();
  await change(photo, { src: BEACH });
  await new Promise((next) => setTimeout(next));
  expect([src(photo), asked.map((one) => one.src), seen(photo), heard]).toEqual([BEACH, [LAKE, BEACH], false, [`photo-shown ${LAKE}`]]);
  await asked[1]!.done();
  expect([seen(photo), heard]).toEqual([true, [`photo-shown ${LAKE}`, `photo-shown ${BEACH}`]]);
});

test('one that is missing in the place of one that is seen is told, and nothing of the old one stays', async () => {
  answersForTheOldOne();
  const { photo, heard } = await show();
  await asked[0]!.done();
  await change(photo, { src: BEACH });
  await asked[1]?.done(false);
  expect([seen(photo), heard]).toEqual([false, [`photo-shown ${LAKE}`, `photo-failed ${BEACH}`]]);
});

test('every photo starts anew, with the point that stays in view, and the one before it is not fetched or held any longer', async () => {
  const { photo } = await show({ focusPoint: [80, 35] });
  const first = img(photo);
  await change(photo, { src: BEACH });
  expect(photo.shadowRoot!.querySelectorAll('img')).toHaveLength(1);
  expect(img(photo)).not.toBe(first);
  expect([first.isConnected, first.getAttribute('src')]).toEqual([false, null]);
  expect(['--_x', '--_y'].map((name) => img(photo).style.getPropertyValue(name))).toEqual(['80%', '35%']);
  const second = img(photo);
  await change(photo, { away: true });
  expect(second.getAttribute('src')).toBeNull();
});

// ----- not held for longer than it is needed -----

test('away, the photo is let go of, and comes back afterwards', async () => {
  const { photo, heard } = await show();
  await asked[0]!.done();
  await change(photo, { away: true });
  expect([src(photo), seen(photo)]).toEqual([null, false]);
  await change(photo, { away: false });
  expect([src(photo), seen(photo), asked.length]).toEqual([LAKE, false, 2]);
  await asked[1]!.done();
  expect([seen(photo), heard]).toEqual([true, [`photo-shown ${LAKE}`, `photo-shown ${LAKE}`]]);
});

test('away while it is still coming: it is not seen after all', async () => {
  const { photo, heard } = await show();
  await change(photo, { away: true });
  await asked[0]!.done();
  expect([src(photo), seen(photo), heard]).toEqual([null, false, []]);
});

test('off the page the photo is let go of; back on it, it is there again', async () => {
  const { photo } = await show();
  await asked[0]!.done();
  photo.remove();
  await settle(photo);
  expect([src(photo), seen(photo)]).toEqual([null, false]);
  document.body.append(photo);
  await settle(photo);
  await asked[1]!.done();
  expect([src(photo), seen(photo)]).toEqual([LAKE, true]);
});

test('moved to another place on the page it stays as it is', async () => {
  const { photo } = await show({ eager: false });
  await tell(photo, true);
  await asked[0]!.done();
  document.body.append(document.createElement('hr'), photo);
  await settle(photo);
  expect([src(photo), seen(photo), asked.length, watched()]).toEqual([LAKE, true, 1, [photo]]);
});

test('it is loaded only when it is at most the height of a screen away, and let go of when it is further', async () => {
  const { photo } = await show({ eager: false });
  expect([src(photo), asked, Sight.all.map((one) => one.options.rootMargin)]).toEqual([null, [], ['100% 0px']]);
  await tell(photo, true);
  await asked[0]!.done();
  expect([src(photo), seen(photo)]).toEqual([LAKE, true]);
  await tell(photo, false);
  expect([src(photo), seen(photo)]).toEqual([null, false]);
  await tell(photo, true);
  await asked[1]!.done();
  expect([src(photo), seen(photo)]).toEqual([LAKE, true]);
});

test('in what scrolls by itself, such as a window over the page, it is as near as it is on the page', async () => {
  await show({ eager: false });
  expect(Sight.all.map(({ options }) => options.scrollMargin)).toEqual(['100% 0px']);
});

test('one that is back on the page waits until it is known whether it is near', async () => {
  const { photo } = await show({ eager: false });
  await tell(photo, true);
  photo.remove();
  await settle(photo);
  document.body.append(photo);
  await settle(photo);
  expect(src(photo)).toBeNull();
  await tell(photo, true);
  expect(src(photo)).toBe(LAKE);
});

test('one observer for the whole page, which goes with the last photo', async () => {
  const [a, b] = [(await show({ eager: false })).photo, (await show({ eager: false, src: BEACH })).photo];
  expect([Sight.all.length, watched()]).toEqual([1, [a, b]]);
  const [observer] = Sight.all;
  await tell(a, true);
  expect([src(a), src(b)]).toEqual([LAKE, null]);
  a.remove();
  await settle(a);
  expect(watched()).toEqual([b]);
  // seen just before it went
  observer!.told([{ target: a, isIntersecting: true } as unknown as IntersectionObserverEntry]);
  await settle(a);
  expect(src(a)).toBeNull();
  b.remove();
  await settle(b);
  expect(Sight.all).toEqual([]);
});

test('one that fills the screen is not looked for, and one that no longer does is', async () => {
  const { photo } = await show();
  expect([watched(), src(photo)]).toEqual([[], LAKE]);
  await change(photo, { eager: false });
  expect([watched(), src(photo)]).toEqual([[photo], null]);
  await tell(photo, true);
  expect(src(photo)).toBe(LAKE);
  await change(photo, { eager: true });
  expect([watched(), src(photo)]).toEqual([[], LAKE]);
});

// ----- an older browser -----

test('a browser that cannot say what is near shows it', async () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  const { photo } = await show({ eager: false });
  await asked[0]!.done();
  expect([src(photo), seen(photo)]).toEqual([LAKE, true]);
  photo.remove();
  await settle(photo);
  expect(src(photo)).toBeNull();
});

test('a browser that cannot decode one beforehand shows it when it is loaded, or tells that it was not', async () => {
  vi.restoreAllMocks();
  const { decode } = HTMLImageElement.prototype;
  Object.defineProperty(HTMLImageElement.prototype, 'decode', { value: undefined, configurable: true, writable: true });
  try {
    const { photo, heard } = await show();
    const says = async (type: string): Promise<void> => { img(photo).dispatchEvent(new Event(type)); await new Promise((next) => setTimeout(next)); };
    expect(seen(photo)).toBe(false);
    await says('load');
    expect([seen(photo), heard]).toEqual([true, [`photo-shown ${LAKE}`]]);
    const first = img(photo);
    await change(photo, { src: BEACH });
    expect(seen(photo)).toBe(false);
    // what the one before it still had to say
    first.dispatchEvent(new Event('load'));
    await new Promise((next) => setTimeout(next));
    expect([seen(photo), heard.length]).toEqual([false, 1]);
    await says('error');
    expect([seen(photo), heard.at(-1)]).toEqual([false, `photo-failed ${BEACH}`]);
  } finally {
    HTMLImageElement.prototype.decode = decode;
  }
});
