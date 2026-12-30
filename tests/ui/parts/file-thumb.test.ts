// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { SeenFile } from '../../../src/files/types';
import type { MhFileThumb } from '../../../src/ui/parts/file-thumb';
import '../../../src/ui/parts/file-thumb';
import type { MhIcon } from '../../../src/ui/parts/icon';
import type { MhPhoto } from '../../../src/ui/parts/photo';
import { fakeFiles, filesContext } from '../../helpers/files';
import { mount, settle } from '../../helpers/mount';

/** What the browser would say of what is in sight, told by the test. */
class Sight {
  static all: Sight[] = [];
  readonly targets = new Set<Element>();
  constructor(readonly told: (entries: IntersectionObserverEntry[]) => void) { Sight.all.push(this); }
  observe(target: Element): void { this.targets.add(target); }
  unobserve(target: Element): void { this.targets.delete(target); }
  disconnect(): void { this.targets.clear(); Sight.all = Sight.all.filter((one) => one !== this); }
}
const look = async (thumb: MhFileThumb, isIntersecting: boolean): Promise<void> => {
  for (const one of Sight.all) if (one.targets.has(thumb)) one.told([{ target: thumb, isIntersecting } as unknown as IntersectionObserverEntry]);
  await later();
  await settle(thumb);
};
const later = () => new Promise((done) => { setTimeout(done, 0); });

/** The fonts on the page, and what each was made of. */
const page = new Set<Face>();
class Face {
  constructor(readonly family: string, readonly bytes: Uint8Array) {}
  async load(): Promise<this> {
    if (new TextDecoder().decode(this.bytes).startsWith('broken')) throw new Error('no font');
    return this;
  }
}
const onPage = (): string[] => [...page].map(({ family, bytes }) => `${family}: ${new TextDecoder().decode(bytes)}`);

beforeEach(() => {
  Sight.all = [];
  page.clear();
  vi.stubGlobal('IntersectionObserver', Sight);
  vi.stubGlobal('FontFace', Face);
  Object.defineProperty(document, 'fonts', { configurable: true, value: page });
});
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); delete (document as { fonts?: unknown }).fonts; });

async function show(file: Partial<SeenFile>, props: Partial<MhFileThumb> = {}) {
  const source = fakeFiles([file]);
  const thumb = await mount<MhFileThumb>('mh-file-thumb', { info: source.view().files[0], files: filesContext(source), ...props });
  const own = <E extends Element>(selector: string) => thumb.shadowRoot!.querySelector<E>(selector);
  return { source, thumb, photo: () => own<MhPhoto>('mh-photo'), icon: () => own<MhIcon>('mh-icon'), letters: () => own<HTMLElement>('.letters') };
}

test('a photo is asked for in its small version, and only once it is in sight', async () => {
  const s = await show({ name: 'avondmeer', id: '0a' });
  expect([s.source.address.mock.calls, s.icon()!.name]).toEqual([[], 'image']);
  await look(s.thumb, true);
  expect(s.source.address.mock.calls).toEqual([['0a', 'small']]);
  expect(s.photo()!.src).toBe('/api/file/0a?size=small');
  for (const asked of [s.source.bytes, s.source.light]) expect(asked).not.toHaveBeenCalled();
});

test('the icon of its kind stands there until the photo does, and again when it cannot be shown', async () => {
  const s = await show({ id: '0a' });
  await look(s.thumb, true);
  expect(s.icon()!.name).toBe('image');
  s.photo()!.dispatchEvent(new CustomEvent('photo-shown', { detail: { src: '/api/file/0a?size=small' } }));
  await settle(s.thumb);
  expect(s.icon()).toBeNull();
  s.photo()!.dispatchEvent(new CustomEvent('photo-failed', { detail: { src: '/api/file/0a?size=small' } }));
  await settle(s.thumb);
  expect(s.icon()!.name).toBe('image');
});

test('one without a small version is shown whole, and one that is not here yet comes when the files say so', async () => {
  const s = await show({ id: '0a', small: 0 });
  s.source.address.mockReturnValue(null);
  await look(s.thumb, true);
  expect([s.source.address.mock.lastCall, s.photo()]).toEqual([['0a', 'whole'], null]);
  s.source.address.mockReturnValue('blob:here');
  s.thumb.files = filesContext(s.source);
  await settle(s.thumb);
  expect(s.photo()!.src).toBe('blob:here');
});

test('an icon is drawn in its own colours, and one of a single colour in that of the text, so that it is seen in the dark as well', async () => {
  for (const [colours, own] of [[['#c81e28', '#112233'], true], [['#000000'], false], [undefined, false]] as const) {
    const s = await show({ kind: 'icon', id: '0c', ...(colours ? { colours: [...colours] } : {}) });
    expect([s.icon()!.name, s.icon()!.file]).toEqual(['interests', null]);
    await look(s.thumb, true);
    expect(s.icon()!.file).toEqual({ address: '/api/file/0c', colours: own });
  }
});

test('a font shows two of its letters, and is on the page for only as long as that', async () => {
  const s = await show({ kind: 'font', name: 'retro', id: '0f' });
  expect([s.icon()!.name, s.letters(), s.source.bytes.mock.calls]).toEqual(['text_fields', null, []]);
  await look(s.thumb, true);
  expect([s.letters()!.textContent, s.icon(), s.source.address.mock.calls]).toEqual(['Aa', null, []]);
  expect(onPage()).toEqual(['seen-0f: retro whole']);
  expect(s.thumb.style.getPropertyValue('--_letters')).toBe('seen-0f');
  s.thumb.remove();
  expect(onPage()).toEqual([]);
});

test('a font that came after nobody looked any more never comes on the page, and one that cannot be loaded shows its icon', async () => {
  const s = await show({ kind: 'font', name: 'retro', id: '0f' });
  for (const one of Sight.all) one.told([{ target: s.thumb, isIntersecting: true } as unknown as IntersectionObserverEntry]);
  await settle(s.thumb);
  s.thumb.remove();
  await later();
  expect(onPage()).toEqual([]);
  const broken = await show({ kind: 'font', name: 'broken', id: '0b' });
  await look(broken.thumb, true);
  expect([broken.letters(), broken.icon()!.name, onPage()]).toEqual([null, 'text_fields', []]);
});

test('without examples, as in the safe look, there is only the icon of the kind, and nothing is asked for', async () => {
  for (const [kind, icon] of [['photo', 'image'], ['font', 'text_fields'], ['icon', 'interests']] as const) {
    const s = await show({ kind }, { off: true });
    await look(s.thumb, true);
    expect([s.icon()!.name, s.icon()!.file, s.photo(), s.letters()]).toEqual([icon, null, null, null]);
    for (const asked of [s.source.address, s.source.bytes, s.source.light]) expect(asked).not.toHaveBeenCalled();
  }
});

test('one whose contents are lost says so with its icon, and asks for nothing', async () => {
  const s = await show({ lost: 'missing' });
  await look(s.thumb, true);
  expect([s.icon()!.name, s.photo(), s.source.address.mock.calls]).toEqual(['warning', null, []]);
});

test('it says nothing to a screen reader: whoever draws it says what it is', async () => {
  const s = await show({});
  expect(s.thumb.getAttribute('aria-hidden')).toBe('true');
});
