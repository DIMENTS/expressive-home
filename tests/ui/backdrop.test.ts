// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { fadePage, type MhBackdrop } from '../../src/ui/backdrop';
import { BACKDROP_PARTS, DASHBOARD_PARTS } from '../../src/ui/part-names';
import { lightMapOf } from '../../src/theme/photo-light';
import { onPhotoGround, photoGround, spotsOf } from '../../src/ui/model/photo-ground';
import type { MhPhoto } from '../../src/ui/parts/photo';
import { drawn, eveningLake } from '../helpers/light-photos';
import { mount, settle } from '../helpers/mount';

// a photo is on its way until the test says what came of it
beforeEach(() => { vi.spyOn(HTMLImageElement.prototype, 'decode').mockReturnValue(new Promise(() => {})); });
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

const css = (): string => (customElements.get('mh-backdrop') as unknown as { styles: { cssText?: string }[] }).styles.map((own) => own.cssText ?? '').join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
/** What the rules with exactly this selector say. */
const rule = (selector: string): string => [...css().matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.trim() === selector).map((m) => m[2]!).join('\n');

test('what own CSS draws under the page is one layer, that nobody hears', async () => {
  const backdrop = await mount<MhBackdrop>('mh-backdrop');
  expect([...backdrop.shadowRoot!.children].filter((child) => child.localName !== 'style').map((child) => [child.className, child.getAttribute('part'), child.childNodes.length])).toEqual([['outer', 'page-backdrop free', 0]]);
  expect(backdrop.getAttribute('aria-hidden')).toBe('true');
});

test('it lies under everything of the page, as large as the window and cut off there, and is never touched', () => {
  const own = rule(':host');
  for (const said of ['position: fixed', 'inset: 0', 'z-index: var(--layer-page-backdrop)', 'overflow: clip', 'pointer-events: none']) expect([said, own.includes(said)]).toEqual([said, true]);
  // the layer itself is held as that of every inside
  expect(rule('.outer')).toMatch(/position: absolute !important;[^}]*inset: 0 !important;[^}]*pointer-events: none !important/);
});

test('its name goes up to the app', () => {
  const listed = (list: string): string[] => list.split(', ');
  expect(listed(BACKDROP_PARTS)).toEqual(['page-backdrop', 'free']);
  expect(listed(DASHBOARD_PARTS)).toEqual(expect.arrayContaining(listed(BACKDROP_PARTS)));
});

// ----- a photo behind the page -----

const [LAKE, BEACH] = ['/api/file/1', '/api/file/2'];
const { pixels, width, height } = drawn(eveningLake);
const LIGHT = lightMapOf(pixels, width, height);
const LAKE_PHOTO: NonNullable<MhBackdrop['photo']> = { src: LAKE, focus: [50, 50], from: 'theme' };
/** What it draws, from below. */
const layers = (backdrop: MhBackdrop): string[] => [...backdrop.shadowRoot!.children].filter((child) => child.localName !== 'style' && !child.hasAttribute('hidden')).map((child) => child.getAttribute('part') ?? (child.className || child.localName));
const photo = (backdrop: MhBackdrop): MhPhoto => backdrop.shadowRoot!.querySelector('mh-photo')!;
const veil = (backdrop: MhBackdrop): string => backdrop.shadowRoot!.querySelector<HTMLElement>('.veil')!.style.getPropertyValue('--_veil');
/** The photo itself says that it is there, or cannot be. */
async function tells(backdrop: MhBackdrop, what: 'photo-shown' | 'photo-failed', src: string | null = photo(backdrop).src): Promise<void> {
  photo(backdrop).dispatchEvent(new CustomEvent(what, { detail: { src } }));
  await settle(backdrop);
}
const change = async (backdrop: MhBackdrop, props: Partial<MhBackdrop>): Promise<void> => { Object.assign(backdrop, props); await settle(backdrop); };
const show = (props: Partial<MhBackdrop> = {}) => mount<MhBackdrop>('mh-backdrop', { free: false, photo: LAKE_PHOTO, veil: 66, ...props });

test('a photo lies under what own CSS draws, and its veil over both; without such CSS that layer is not there', async () => {
  const backdrop = await show({ free: true });
  await tells(backdrop, 'photo-shown');
  expect(layers(backdrop)).toEqual(['mh-photo', 'page-backdrop free', 'veil']);
  await change(backdrop, { free: false });
  expect(layers(backdrop)).toEqual(['mh-photo', 'veil']);
  await change(backdrop, { photo: null });
  expect(layers(backdrop)).toEqual([]);
  // the whole of it is hidden from who does not see, and is never touched
  expect(backdrop.getAttribute('aria-hidden')).toBe('true');
  expect(rule('.veil')).not.toContain('pointer-events');
});

test('the photo fills the window around the point that has to stay in view, whether or not the page is scrolled', async () => {
  const backdrop = await show({ photo: { ...LAKE_PHOTO, focus: [20, 80] } });
  expect([photo(backdrop).src, photo(backdrop).focusPoint, photo(backdrop).eager, photo(backdrop).fit]).toEqual([LAKE, [20, 80], true, 'cover']);
});

test('the veil is the colour of the page, as strong as it is told', async () => {
  const backdrop = await show();
  await tells(backdrop, 'photo-shown');
  expect([veil(backdrop), backdrop.shadowRoot!.querySelector('.veil')!.childNodes.length]).toEqual(['0.66', 0]);
  await change(backdrop, { veil: 0 });
  expect(veil(backdrop)).toBe('0');
  for (const said of ['position: absolute', 'inset: 0', 'background: var(--page-bg)', 'opacity: var(--_veil)']) expect([said, rule('.veil').includes(said)]).toEqual([said, true]);
});

test('without the photo there is no veil: not before it is there, not when it cannot be, not when it is let go of', async () => {
  const backdrop = await show({ free: true });
  expect(layers(backdrop)).toEqual(['mh-photo', 'page-backdrop free']);
  await tells(backdrop, 'photo-failed');
  expect(layers(backdrop)).toEqual(['mh-photo', 'page-backdrop free']);
  await tells(backdrop, 'photo-shown');
  expect(layers(backdrop)).toEqual(['mh-photo', 'page-backdrop free', 'veil']);
  // another one is waited for itself; what is still told of the one before is late
  await change(backdrop, { photo: { ...LAKE_PHOTO, src: BEACH } });
  expect([photo(backdrop).src, layers(backdrop)]).toEqual([BEACH, ['mh-photo', 'page-backdrop free']]);
  await tells(backdrop, 'photo-shown', LAKE);
  expect(layers(backdrop)).toEqual(['mh-photo', 'page-backdrop free']);
  await tells(backdrop, 'photo-shown');
  expect(layers(backdrop)).toEqual(['mh-photo', 'page-backdrop free', 'veil']);
  // and one whose address is not known (any more)
  await change(backdrop, { photo: { ...LAKE_PHOTO, src: null } });
  expect([photo(backdrop).src, layers(backdrop)]).toEqual([null, ['mh-photo', 'page-backdrop free']]);
});

test('while nobody sees the page its photo is let go of, and it comes back after that with its veil', async () => {
  const backdrop = await show();
  await tells(backdrop, 'photo-shown');
  const own = photo(backdrop);
  await change(backdrop, { away: true });
  expect([own.away, layers(backdrop)]).toEqual([true, ['mh-photo']]);
  await change(backdrop, { away: false });
  expect([photo(backdrop) === own, own.away, layers(backdrop)]).toEqual([true, false, ['mh-photo']]);
  await tells(backdrop, 'photo-shown');
  expect(layers(backdrop)).toEqual(['mh-photo', 'veil']);
});

test('a photo that did not come is asked for again on request; one that is there, or on its way, stays', async () => {
  const backdrop = await show();
  const first = photo(backdrop);
  const again = async (): Promise<MhPhoto> => { backdrop.askAgain(); await settle(backdrop); return photo(backdrop); };
  expect(await again()).toBe(first);
  await tells(backdrop, 'photo-failed');
  const second = await again();
  expect([second === first, second.src]).toEqual([false, LAKE]);
  expect(await again()).toBe(second);
  await tells(backdrop, 'photo-shown');
  expect([await again() === second, layers(backdrop)]).toEqual([true, ['mh-photo', 'veil']]);
});

test('the same photo told once more draws nothing again', async () => {
  const backdrop = await show();
  await tells(backdrop, 'photo-shown');
  let drawn = 0;
  const { render } = backdrop as unknown as { render(): unknown };
  Object.assign(backdrop, { render() { drawn += 1; return render.call(backdrop); } });
  await change(backdrop, { photo: { ...LAKE_PHOTO, focus: [50, 50] } });
  expect(drawn).toBe(0);
  await change(backdrop, { photo: { ...LAKE_PHOTO, focus: [50, 51] } });
  expect([drawn, photo(backdrop).focusPoint]).toEqual([1, [50, 51]]);
});

test('it says which photo the texts of the page lie on, from the moment that one is on its way until it is gone or cannot come', async () => {
  const names: string[] = [];
  const stop = onPhotoGround(() => names.push(photoGround()));
  try {
    const backdrop = await show({ known: { id: 'a1', light: null } });
    const first = photoGround();
    expect([first === '', backdrop.photoGrounds()]).toEqual([false, null]);
    // how light it is comes in later
    await change(backdrop, { known: { id: 'a1', light: LIGHT } });
    const whole = photoGround();
    expect(new Set(['', first, whole]).size).toBe(3);
    expect(backdrop.photoGrounds()).toEqual(spotsOf(LIGHT));
    // once it is there, and while nobody sees the page, nothing about it is new
    await tells(backdrop, 'photo-shown');
    await change(backdrop, { away: true });
    await change(backdrop, { away: false });
    expect([names, photoGround()]).toEqual([[first, whole], whole]);
    await change(backdrop, { veil: 20 });
    expect([photoGround() === whole, photoGround() === '']).toEqual([false, false]);
    await change(backdrop, { veil: 66 });
    expect(photoGround()).toBe(whole);
    await change(backdrop, { known: { id: 'b2', light: LIGHT }, photo: { ...LAKE_PHOTO, src: BEACH } });
    expect(photoGround()).not.toBe(whole);
    await tells(backdrop, 'photo-failed');
    expect([photoGround(), backdrop.photoGrounds()]).toEqual(['', []]);
    backdrop.askAgain();
    await backdrop.updateComplete;
    expect(photoGround()).not.toBe('');
    // one whose address is not known is not there, and what left the page is not either
    await change(backdrop, { photo: { ...LAKE_PHOTO, src: null } });
    expect(photoGround()).toBe('');
    await change(backdrop, { known: { id: 'a1', light: LIGHT }, photo: LAKE_PHOTO });
    expect(photoGround()).toBe(whole);
    backdrop.remove();
    expect(photoGround()).toBe('');
    document.body.append(backdrop);
    expect(photoGround()).toBe(whole);
  } finally { stop(); }
});

test('one on a card to choose from says nothing: no text of the page lies on it', async () => {
  const backdrop = await show();
  await tells(backdrop, 'photo-shown');
  expect([photoGround(), backdrop.photoGrounds()]).toEqual(['', []]);
});

test('a photo that somebody chose for the dashboard goes before what own CSS draws under the page: that is not there with it, not while it is on its way either', async () => {
  const chosen: NonNullable<MhBackdrop['photo']> = { ...LAKE_PHOTO, from: 'layout' };
  const backdrop = await show({ free: true, photo: { ...chosen, src: null } });
  expect(layers(backdrop)).toEqual(['mh-photo']);
  await change(backdrop, { photo: chosen });
  await tells(backdrop, 'photo-shown');
  expect(layers(backdrop)).toEqual(['mh-photo', 'veil']);
  // one of the theme goes together with its CSS
  await change(backdrop, { photo: LAKE_PHOTO });
  expect(layers(backdrop)).toEqual(['mh-photo', 'page-backdrop free', 'veil']);
  await change(backdrop, { photo: chosen });
  expect(layers(backdrop)).toEqual(['mh-photo', 'veil']);
  await change(backdrop, { photo: null });
  expect(layers(backdrop)).toEqual(['page-backdrop free']);
});

test('one that somebody chose, with a veil that was set by hand, counts for the texts of the page as well, and no longer once it is gone', async () => {
  const backdrop = await show({ photo: { ...LAKE_PHOTO, from: 'layout' }, veil: 35, known: { id: 'a1', light: LIGHT } });
  const at35 = photoGround();
  expect([at35 === '', backdrop.photoGrounds()]).toEqual([false, spotsOf(LIGHT)]);
  await change(backdrop, { veil: 60 });
  expect([photoGround() === '', photoGround() === at35]).toEqual([false, false]);
  await change(backdrop, { photo: null, known: null });
  expect([photoGround(), backdrop.photoGrounds()]).toEqual(['', []]);
});

// ----- in the box of a section -----

test('in the box of a section it is let go of far from the window, and its veil is the colour of that section on the one of the page, with one strength for both', async () => {
  const backdrop = await show({ section: 'own:a' });
  await tells(backdrop, 'photo-shown');
  expect(photo(backdrop).eager).toBe(false);
  const own = backdrop.shadowRoot!.querySelector<HTMLElement>('.veil')!;
  expect([layers(backdrop), veil(backdrop), [...own.children].map((plane) => [plane.className, plane.childNodes.length])]).toEqual([['mh-photo', 'veil'], '0.66', [['own', 0]]]);
  for (const said of ['position: absolute', 'inset: 0', 'background: var(--section-bg)']) expect([said, rule('.veil > .own').includes(said)]).toEqual([said, true]);
  // it covers just as much as the plane under it: the strength is that of the two together
  expect(rule('.veil > .own')).not.toContain('opacity');
});

test('the same photo behind the page and in one section or another are three grounds, and twice in the same section it is one', async () => {
  const known = { id: 'a1', light: LIGHT };
  const names: string[] = [];
  for (const section of [null, 'own:a', 'own:b']) {
    const backdrop = await show({ section, known });
    names.push(photoGround());
    if (section === 'own:b') {
      await show({ section, known });
      expect(photoGround()).toBe(names[2]);
    }
    document.body.replaceChildren();
    expect([backdrop.isConnected, photoGround()]).toEqual([false, '']);
  }
  expect(new Set(names).size).toBe(3);
});

// ----- the page goes over into its new background -----

const OLD = 'linear-gradient(rgb(11, 29, 69) 0%, rgb(238, 238, 238) 100%)';
const FADE = 1200;

describe('a page that fades from its old background', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.documentElement.style.setProperty('--motion-live', '1.2s cubic-bezier(.4,0,.2,1)');
    document.body.innerHTML = '<main>the page</main>';
  });
  afterEach(() => { vi.runAllTimers(); vi.useRealTimers(); document.documentElement.removeAttribute('style'); });

  const layer = (): HTMLElement[] => [...document.body.children].filter((one) => one.localName !== 'main') as HTMLElement[];
  /** How high the page is, and the window it is seen through. */
  const tall = (page: number, view: number): void => {
    vi.spyOn(document.documentElement, 'getBoundingClientRect').mockReturnValue({ height: page } as DOMRect);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(view);
  };

  test('one layer has the old background, under the page and under a photo or a drawing behind it, and nobody hears or touches it', () => {
    tall(2400, 844);
    fadePage(document, OLD);
    expect(layer()).toHaveLength(1);
    const [own] = layer();
    // before the page itself: of two at the same depth the last lies on top
    expect(own).toBe(document.body.firstElementChild);
    expect([own!.getAttribute('aria-hidden'), own!.childNodes.length]).toEqual(['true', 0]);
    expect([own!.style.pointerEvents, own!.style.zIndex]).toEqual(['none', 'var(--layer-page-backdrop)']);
    expect(own!.style.backgroundImage).toBe(OLD);
  });

  test('it is as high as the whole page and goes along with it, so that it begins the same at every point', () => {
    tall(2400.5, 844);
    fadePage(document, OLD);
    const { position, top, left, right, height, paddingBottom, backgroundOrigin } = layer()[0]!.style;
    expect([position, top, left, right].map((said) => said.replace('0px', '0'))).toEqual(['absolute', '0', '0', '0']);
    expect([height, paddingBottom, backgroundOrigin]).toEqual(['2400.5px', '0px', 'content-box']);
  });

  test('under a page that is lower than the window it goes on as the background of the page does', () => {
    tall(500, 844);
    fadePage(document, OLD);
    const { height, paddingBottom, backgroundOrigin } = layer()[0]!.style;
    expect([height, paddingBottom, backgroundOrigin]).toEqual(['500px', '344px', 'content-box']);
  });

  test('only how much it is seen through moves, from all of it to nothing', () => {
    const seen: string[] = [];
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { seen.push(this.style.opacity); return 0; });
    fadePage(document, OLD);
    // drawn whole before it is told to go
    expect(seen).toEqual(['1']);
    const { opacity, transition } = layer()[0]!.style;
    expect([opacity, transition]).toEqual(['0', 'opacity var(--motion-live)']);
  });

  test('it is gone when it has faded', () => {
    fadePage(document, OLD);
    layer()[0]!.dispatchEvent(new Event('transitionend'));
    expect(layer()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  test('it is gone as well when nobody ever tells that it has, and not before it could have', () => {
    fadePage(document, OLD);
    vi.advanceTimersByTime(FADE);
    expect(layer()).toHaveLength(1);
    vi.advanceTimersByTime(FADE / 4);
    expect(layer()).toEqual([]);
  });

  test('without a time to take it is gone at once', () => {
    document.documentElement.style.removeProperty('--motion-live');
    fadePage(document, OLD);
    expect(layer()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  test('a next step takes away the layer of the one before, and starts a time of its own', () => {
    fadePage(document, OLD);
    const [first] = layer();
    vi.advanceTimersByTime(1000);
    fadePage(document, 'rgb(1, 2, 3)');
    expect(layer()).toHaveLength(1);
    expect(layer()[0]).not.toBe(first);
    expect(layer()[0]!.style.backgroundColor).toBe('rgb(1, 2, 3)');
    vi.advanceTimersByTime(1000);
    expect(layer()).toHaveLength(1);
    vi.advanceTimersByTime(1000);
    expect(layer()).toEqual([]);
  });

  test('what it gives back clears it away at once, and never that of a later step', () => {
    const first = fadePage(document, OLD);
    first();
    expect(layer()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    const second = fadePage(document, OLD);
    first();
    expect(layer()).toHaveLength(1);
    second();
    second();
    expect(layer()).toEqual([]);
  });

  test('a page that never does it is built as it was, and so is one that did', () => {
    const plain = document.body.outerHTML;
    expect(layer()).toEqual([]);
    fadePage(document, OLD)();
    expect(document.body.outerHTML).toBe(plain);
  });
});
