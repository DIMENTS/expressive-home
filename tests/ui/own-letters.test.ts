import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { SeenFile } from '../../src/files/types';
import type { FilesContext } from '../../src/ui/app/context';
import { createOwnLetters, type OwnLetters } from '../../src/ui/own-letters';
import { fakeFiles, filesContext } from '../helpers/files';

const RETRO = { name: 'retro-letter', kind: 'font' } satisfies Partial<SeenFile>;
const SIGN = { name: 'uithangbord', kind: 'font' } satisfies Partial<SeenFile>;

/** Fonts as a browser makes them; `tries` stands for each that is being loaded, and says how that ends. */
class Face {
  static tries: { face: Face; ends(works: boolean): void }[] = [];
  static auto = true;
  constructor(public family: string, readonly bytes: Uint8Array, readonly descriptors: Record<string, string> = {}) {}
  load(): Promise<Face> {
    if (Face.auto) return text(this) === 'broken' ? Promise.reject(new Error('no font')) : Promise.resolve(this);
    return new Promise((done, fail) => { Face.tries.push({ face: this, ends: (works) => { if (works) done(this); else fail(new Error('no font')); } }); });
  }
}
const text = (face: Face): string => new TextDecoder().decode(face.bytes);

/**
 * Draws as a browser does. A letter comes from the font on the page that is asked for, and else from one of the system, which
 * has a bold. A font of 'only wider: ab' has just those letters and no weight of its own, so what the page says it has is no
 * bolder than the plain one.
 */
function pen() {
  let ink = '';
  return {
    font: '',
    clearRect() { ink = ''; },
    fillText(letter: string) {
      const [, weight, family] = /^(\d+) \d+px (\S+)$/.exec(this.font)!;
      const face = [...page].find((one) => one.family === family);
      const plain = face && /^only wider: (.*)$/.exec(text(face))?.[1]?.includes(letter);
      ink = `${letter}${plain ? '' : weight}`;
    },
    getImageData: () => ({ data: new TextEncoder().encode(ink) }),
  };
}
let canvas: () => ReturnType<typeof pen> | null;

/** What is on the page, with how it was after every step of getting there. */
let page: Set<Face>;
let steps: string[][];
let letters: OwnLetters | null = null;

const later = (): Promise<void> => new Promise((done) => { setTimeout(done); });
const onPage = (): string[] => [...page].map((face) => `${face.family}: ${text(face)}`);

function lettersOf(files: () => FilesContext | undefined): OwnLetters {
  letters = createOwnLetters({ fonts: page, createElement: () => ({ getContext: canvas }) } as unknown as Document, files);
  return letters;
}
/** The fonts of a house with these files, and how often each question was asked. */
function house(files: Partial<SeenFile>[], bytes: Record<string, Uint8Array> = {}, off = false) {
  const source = fakeFiles(files, bytes);
  const context = filesContext(source, () => off);
  const own = lettersOf(() => context);
  const told = vi.fn();
  own.onChange(told);
  return { source, own, told };
}

beforeEach(() => {
  [Face.tries, Face.auto, steps] = [[], true, []];
  page = new Set();
  canvas = pen;
  const note = (): void => { steps.push(onPage()); };
  const [add, gone] = [page.add.bind(page), page.delete.bind(page)];
  page.add = (face) => { add(face); note(); return page; };
  page.delete = (face) => { const was = gone(face); note(); return was; };
  vi.stubGlobal('FontFace', Face);
});
afterEach(() => { letters?.stop(); letters = null; vi.unstubAllGlobals(); });

describe('a font that is wanted', () => {
  test('is asked for once, and comes on the page under a name of its own', async () => {
    const { source, own, told } = house([RETRO]);
    own.want(['retro-letter']);
    expect(own.state('retro-letter')).toBe('loading');
    expect(onPage()).toEqual([]);
    await later();
    expect(source.bytes).toHaveBeenCalledTimes(1);
    expect(source.address).not.toHaveBeenCalled();
    expect(onPage()).toEqual(['own-retro-letter: retro-letter whole']);
    expect(own.state('retro-letter')).toBe('ready');
    expect(told).toHaveBeenCalledTimes(1);
  });

  test('the same question again does nothing, on its way or there', async () => {
    const { source, own, told } = house([RETRO]);
    own.want(['retro-letter']);
    own.want(['retro-letter', 'retro-letter']);
    await later();
    own.want(['retro-letter']);
    await later();
    expect(source.bytes).toHaveBeenCalledTimes(1);
    expect(steps).toHaveLength(1);
    expect(told).toHaveBeenCalledTimes(1);
  });

  test('is on the page only when the browser has loaded it', async () => {
    Face.auto = false;
    const { own } = house([RETRO]);
    own.want(['retro-letter']);
    await later();
    expect(Face.tries).toHaveLength(1);
    expect(onPage()).toEqual([]);
    expect(own.state('retro-letter')).toBe('loading');
    Face.tries[0]!.ends(true);
    await later();
    expect(onPage()).toHaveLength(1);
  });

  test('can be as bold as asked when it knows every weight; of another one the browser makes the bold itself', async () => {
    const { own } = house([{ ...RETRO, variable: true }, SIGN]);
    own.want(['retro-letter', 'uithangbord']);
    await later();
    expect([...page].map((face) => [face.family, face.descriptors])).toEqual([['own-retro-letter', { weight: '1 1000' }], ['own-uithangbord', {}]]);
  });

  test('one that can only become wider by degrees does not say that it knows every weight, or nothing would be bold', async () => {
    for (const has of ['an0', '0']) {
      const { own } = house([{ ...RETRO, variable: true }], { 'retro-letter': new TextEncoder().encode(`only wider: ${has}`) });
      own.want(['retro-letter']);
      await later();
      expect([...page].map((face) => [face.family, face.descriptors]), has).toEqual([['own-retro-letter', {}]]);
      own.stop();
    }
  });

  test('where nothing can be drawn it counts as one that knows every weight, as most of them do', async () => {
    canvas = () => null;
    const { own } = house([{ ...RETRO, variable: true }], { 'retro-letter': new TextEncoder().encode('only wider: an0') });
    own.want(['retro-letter']);
    await later();
    expect([...page].map((face) => face.descriptors)).toEqual([{ weight: '1 1000' }]);
  });

  test('it is looked at under a name that nothing asks for, and only one without a weight of its own is loaded once more', async () => {
    Face.auto = false;
    const knows = house([{ ...RETRO, variable: true }]);
    knows.own.want(['retro-letter']);
    await later();
    expect(steps).toEqual([]);
    Face.tries[0]!.ends(true);
    await later();
    expect(steps).toEqual([['trial-letters: retro-letter whole'], [], ['own-retro-letter: retro-letter whole']]);
    expect(Face.tries).toHaveLength(1);
    knows.own.stop();

    [steps, Face.tries] = [[], []];
    const { own, told } = house([{ ...RETRO, variable: true }], { 'retro-letter': new TextEncoder().encode('only wider: an0') });
    own.want(['retro-letter']);
    await later();
    Face.tries[0]!.ends(true);
    await later();
    expect(steps).toEqual([['trial-letters: only wider: an0'], []]);
    expect(own.state('retro-letter')).toBe('loading');
    Face.tries[1]!.ends(true);
    await later();
    expect(onPage()).toEqual(['own-retro-letter: only wider: an0']);
    expect(own.state('retro-letter')).toBe('ready');
    expect(told).toHaveBeenCalledTimes(1);
  });

  test('newer contents are looked at while the old ones stay on the page', async () => {
    const { source, own } = house([{ ...RETRO, variable: true }], { 'retro-letter': new TextEncoder().encode('only wider: an0') });
    own.want(['retro-letter']);
    await later();
    const [old] = page;
    steps = [];
    source.put([{ ...RETRO, variable: true, id: 'f'.repeat(32) }]);
    await later();
    expect(page.size).toBe(1);
    expect(page.has(old!)).toBe(false);
    expect(steps.flat()).toContain('trial-letters: only wider: an0');
    expect(steps.every((step) => step.some((face) => face.startsWith('own-retro-letter')))).toBe(true);
  });

  test('is found under a name it had before, and keeps that name on the page', async () => {
    const { own } = house([{ ...RETRO, aliases: ['oud'] }]);
    own.want(['oud']);
    await later();
    expect(onPage()).toEqual(['own-oud: retro-letter whole']);
  });
});

describe('a font that is no longer wanted', () => {
  test('goes off the page, and another one stays untouched', async () => {
    const { source, own } = house([RETRO, SIGN]);
    own.want(['retro-letter', 'uithangbord']);
    await later();
    const sign = [...page][1];
    own.want(['uithangbord']);
    expect([...page]).toEqual([sign]);
    await later();
    expect(source.bytes).toHaveBeenCalledTimes(2);
  });

  test('does not come any more when it was still on its way', async () => {
    Face.auto = false;
    const { own, told } = house([RETRO, SIGN]);
    own.want(['retro-letter', 'uithangbord']);
    own.want(['uithangbord']);
    await later();
    own.want([]);
    for (const { ends } of Face.tries) ends(true);
    await later();
    expect(Face.tries.map(({ face }) => face.family)).toEqual(['own-uithangbord']);
    expect(steps).toEqual([]);
    expect(told).not.toHaveBeenCalled();
  });

  test('with none wanted nobody listens to the files', async () => {
    const source = fakeFiles([RETRO]);
    const own = lettersOf(() => ({ find: () => null, source, version: () => 0 }));
    expect(source.heard()).toBe(0);
    own.want(['retro-letter']);
    own.want(['retro-letter']);
    expect(source.heard()).toBe(1);
    own.want([]);
    expect(source.heard()).toBe(0);
  });
});

describe('the file changes', () => {
  const NEW = new TextEncoder().encode('other letters');

  test('other contents under the same name take its place, and it is never gone meanwhile', async () => {
    const { source, own, told } = house([RETRO]);
    own.want(['retro-letter']);
    await later();
    Face.auto = false;
    await source.add({ name: 'retro-letter', kind: 'font', whole: NEW, replace: 'retro-letter' });
    await later();
    expect(onPage()).toEqual(['own-retro-letter: retro-letter whole']);
    expect(own.state('retro-letter')).toBe('ready');
    Face.tries[0]!.ends(true);
    await later();
    expect(onPage()).toEqual(['own-retro-letter: other letters']);
    expect(steps.every((step) => step.length > 0)).toBe(true);
    expect(source.bytes).toHaveBeenCalledTimes(2);
    expect(told).toHaveBeenCalledTimes(2);
  });

  test('it says of which contents the letters on the page are, and not which are wanted', async () => {
    const { source, own } = house([RETRO, SIGN]);
    const idOf = (name: string): string => source.view().files.find((file) => file.name === name)!.id;
    own.want(['retro-letter', 'uithangbord']);
    expect(own.shown('retro-letter')).toBeNull();
    await later();
    const old = idOf('retro-letter');
    expect([own.shown('retro-letter'), own.shown('uithangbord')]).toEqual([old, idOf('uithangbord')]);
    Face.auto = false;
    await source.add({ name: 'retro-letter', kind: 'font', whole: NEW, replace: 'retro-letter' });
    await later();
    expect(idOf('retro-letter')).not.toBe(old);
    expect(own.shown('retro-letter')).toBe(old);
    Face.tries[0]!.ends(true);
    await later();
    expect(own.shown('retro-letter')).toBe(idOf('retro-letter'));
    await source.add({ name: 'retro-letter', kind: 'font', whole: new TextEncoder().encode('no letters'), replace: 'retro-letter' });
    await later();
    Face.tries[1]!.ends(false);
    await later();
    expect([own.state('retro-letter'), own.shown('retro-letter')]).toEqual(['broken', null]);
    own.want(['retro-letter']);
    expect(own.shown('uithangbord')).toBeNull();
  });

  test('contents that were still on their way do not come after newer ones', async () => {
    Face.auto = false;
    const { source, own } = house([RETRO]);
    own.want(['retro-letter']);
    await later();
    await source.add({ name: 'retro-letter', kind: 'font', whole: NEW, replace: 'retro-letter' });
    await later();
    Face.tries[1]!.ends(true);
    await later();
    Face.tries[0]!.ends(true);
    await later();
    expect(onPage()).toEqual(['own-retro-letter: other letters']);
  });

  test('new contents that cannot be loaded take the old ones off the page: that is no longer what the name stands for', async () => {
    const { source, own } = house([RETRO]);
    own.want(['retro-letter']);
    await later();
    await source.add({ name: 'retro-letter', kind: 'font', whole: new TextEncoder().encode('broken'), replace: 'retro-letter' });
    await later();
    expect(onPage()).toEqual([]);
    expect(own.state('retro-letter')).toBe('broken');
  });

  test('thrown away it goes off the page, and put back it comes again', async () => {
    const { source, own, told } = house([RETRO]);
    own.want(['retro-letter']);
    await later();
    source.put([]);
    expect(onPage()).toEqual([]);
    expect(own.state('retro-letter')).toBe('missing');
    expect(told).toHaveBeenCalledTimes(2);
    source.put([RETRO]);
    expect(own.state('retro-letter')).toBe('loading');
    await later();
    expect(onPage()).toHaveLength(1);
  });

  test('a change of another file is no news', async () => {
    const { source, own, told } = house([RETRO]);
    own.want(['retro-letter']);
    await later();
    source.put([RETRO, { name: 'avondmeer' }]);
    await later();
    expect(source.bytes).toHaveBeenCalledTimes(1);
    expect(told).toHaveBeenCalledTimes(1);
    expect(steps).toHaveLength(1);
  });

  test('a page that gets its files from somewhere else lets the old ones go and listens there', async () => {
    const [one, other] = [fakeFiles([RETRO]), fakeFiles([{ ...RETRO, id: 'f'.repeat(32) }])];
    let context = filesContext(one);
    const own = lettersOf(() => context);
    own.want(['retro-letter']);
    await later();
    const before = one.heard();
    context = filesContext(other);
    own.want(['retro-letter']);
    await later();
    expect(one.heard()).toBe(before - 1);
    expect(other.bytes).toHaveBeenCalledTimes(1);
    expect(page.size).toBe(1);
    other.put([]);
    expect(page.size).toBe(0);
  });
});

describe('a font that is not there', () => {
  test('contents that did not come are asked for as soon as the files say something, and not before', async () => {
    const { source, own } = house([RETRO]);
    source.bytes.mockResolvedValueOnce(null);
    own.want(['retro-letter']);
    await later();
    own.want(['retro-letter']);
    await later();
    expect(source.bytes).toHaveBeenCalledTimes(1);
    expect(own.state('retro-letter')).toBe('loading');
    source.say({});
    await later();
    expect(source.bytes).toHaveBeenCalledTimes(2);
    expect(onPage()).toEqual(['own-retro-letter: retro-letter whole']);
  });

  test('asking for the contents goes wrong: the same as when they did not come', async () => {
    const { source, own } = house([RETRO]);
    source.bytes.mockRejectedValueOnce(new Error('away'));
    own.want(['retro-letter']);
    await later();
    expect(own.state('retro-letter')).toBe('loading');
    source.say({});
    await later();
    expect(own.state('retro-letter')).toBe('ready');
  });

  test('news while it is on its way asks for nothing twice', async () => {
    const { source, own } = house([RETRO]);
    own.want(['retro-letter']);
    source.say({});
    source.say({});
    await later();
    expect(source.bytes).toHaveBeenCalledTimes(1);
  });

  test('one that cannot be loaded says so, is not on the page and is not tried again', async () => {
    const { source, own, told } = house([RETRO], { 'retro-letter': new TextEncoder().encode('broken') });
    own.want(['retro-letter']);
    await later();
    expect(own.state('retro-letter')).toBe('broken');
    expect(onPage()).toEqual([]);
    expect(told).toHaveBeenCalledTimes(1);
    source.say({});
    own.want(['retro-letter']);
    await later();
    expect(source.bytes).toHaveBeenCalledTimes(1);
  });

  test('a name with no file behind it is missing; a photo of that name does not count, nor one whose contents are lost', async () => {
    const { source, own } = house([{ name: 'avondmeer' }, { ...RETRO, lost: 'key' }]);
    own.want(['nergens', 'avondmeer', 'retro-letter']);
    await later();
    for (const name of ['nergens', 'avondmeer', 'retro-letter']) expect(own.state(name), name).toBe('missing');
    expect(source.bytes).not.toHaveBeenCalled();
    source.put([{ name: 'nergens', kind: 'font' }]);
    await later();
    expect(own.state('nergens')).toBe('ready');
  });

  test('as long as the list itself has not come, nobody can say that it is missing', async () => {
    const { source, own, told } = house([]);
    source.say({ why: 'wait' });
    own.want(['retro-letter']);
    expect(own.state('retro-letter')).toBe('loading');
    expect(told).not.toHaveBeenCalled();
    source.say({ why: null });
    expect(own.state('retro-letter')).toBe('missing');
    expect(told).toHaveBeenCalledTimes(1);
    source.say({});
    expect(told).toHaveBeenCalledTimes(1);
    source.put([RETRO]);
    await later();
    expect(own.state('retro-letter')).toBe('ready');
  });

  test('one that nobody wanted is missing too', () => {
    expect(house([RETRO]).own.state('retro-letter')).toBe('missing');
  });
});

test('never more than four are on the page; the next one comes when there is room', async () => {
  const names = ['een', 'twee', 'drie', 'vier', 'vijf'];
  const { source, own } = house(names.map((name) => ({ name, kind: 'font' as const })));
  own.want(['nergens', ...names]);
  await later();
  expect(onPage()).toHaveLength(4);
  expect(source.bytes).toHaveBeenCalledTimes(4);
  expect(names.map((name) => own.state(name))).toEqual(['ready', 'ready', 'ready', 'ready', 'broken']);
  own.want(names.slice(1));
  await later();
  expect([...page].map((face) => face.family)).toEqual(['own-twee', 'own-drie', 'own-vier', 'own-vijf']);
});

test('the one there is no room for is thrown away: whoever listens hears that it is missing now, and once', async () => {
  const names = ['een', 'twee', 'drie', 'vier', 'vijf'];
  const files = names.map((name) => ({ name, kind: 'font' as const }));
  const { source, own, told } = house(files);
  own.want(names);
  await later();
  expect(own.state('vijf')).toBe('broken');
  told.mockClear();
  source.put(files.slice(0, 4));
  expect(own.state('vijf')).toBe('missing');
  expect(told).toHaveBeenCalledTimes(1);
  source.put(files);
  expect(own.state('vijf')).toBe('broken');
  expect(told).toHaveBeenCalledTimes(2);
});

test('what somebody finds out by asking for it is not told once more', async () => {
  const { source, own, told } = house([]);
  own.want(['retro-letter']);
  own.want(['nergens', 'retro-letter']);
  source.say({});
  await later();
  expect(told).not.toHaveBeenCalled();
});

test('who asks for the same again as soon as the files change does not keep the news from the others', async () => {
  const { source, own, told } = house([RETRO]);
  source.onChange(() => own.want(['retro-letter']));
  own.want(['retro-letter']);
  await later();
  told.mockClear();
  source.put([]);
  expect(own.state('retro-letter')).toBe('missing');
  expect(told).toHaveBeenCalledTimes(1);
});

describe('stopped', () => {
  test('nothing stays behind, also not what was still on its way', async () => {
    const { source, own, told } = house([RETRO, SIGN]);
    own.want(['retro-letter']);
    await later();
    Face.auto = false;
    own.want(['retro-letter', 'uithangbord']);
    await later();
    told.mockClear();
    const listening = source.heard();
    own.stop();
    expect(onPage()).toEqual([]);
    expect(source.heard()).toBe(listening - 1);
    Face.tries[0]!.ends(true);
    source.say({});
    own.want(['retro-letter']);
    await later();
    expect(onPage()).toEqual([]);
    expect(source.bytes).toHaveBeenCalledTimes(2);
    expect(told).not.toHaveBeenCalled();
  });
});

describe('nothing happens', () => {
  test('in the safe look', async () => {
    const { source, own } = house([RETRO], {}, true);
    own.want(['retro-letter']);
    source.say({});
    await later();
    expect(source.bytes).not.toHaveBeenCalled();
    expect(steps).toEqual([]);
    expect(own.state('retro-letter')).toBe('missing');
  });

  test('in a browser that cannot load a font from its contents', async () => {
    vi.stubGlobal('FontFace', undefined);
    const { source, own } = house([RETRO]);
    own.want(['retro-letter']);
    await later();
    expect(source.bytes).not.toHaveBeenCalled();
    expect(own.state('retro-letter')).toBe('broken');
    own.stop();
  });

  test('there it still hears that the list came, and that the file is gone', async () => {
    vi.stubGlobal('FontFace', undefined);
    const { source, own, told } = house([]);
    source.say({ why: 'wait' });
    own.want(['retro-letter']);
    expect(own.state('retro-letter')).toBe('loading');
    source.say({ why: null });
    expect(own.state('retro-letter')).toBe('missing');
    expect(told).toHaveBeenCalledTimes(1);
    source.put([RETRO]);
    expect(own.state('retro-letter')).toBe('broken');
    expect(told).toHaveBeenCalledTimes(2);
  });

  test('on a page that has no files', async () => {
    const own = lettersOf(() => undefined);
    own.want(['retro-letter']);
    await later();
    expect(steps).toEqual([]);
    expect(own.state('retro-letter')).toBe('missing');
  });
});

test('who no longer listens hears nothing', async () => {
  const { own } = house([RETRO]);
  const heard = vi.fn();
  own.onChange(heard)();
  own.want(['retro-letter']);
  await later();
  expect(heard).not.toHaveBeenCalled();
});
