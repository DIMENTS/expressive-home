import { createHash, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { BACK_AGAIN_MS, createIncoming, tooMuch, type Incoming } from '../../src/files/incoming';
import { FILE_LIMITS, INCOMING_LIMITS } from '../../src/files/limits';
import { createOwnFiles } from '../../src/files/own-files';
import type { PrepareTools } from '../../src/files/prepare';
import type { FileSource } from '../../src/files/source';
import type { FilesNo, NewFile, SeenFile } from '../../src/files/types';
import { jpegOf, pngOf, woff2Of } from '../helpers/file-bytes';
import { fakeDrawing, said, type Way } from '../helpers/fake-drawing';
import { fakeFiles } from '../helpers/files';
import { filesBrowser, memoryUrls } from '../helpers/memory-files';

// What somebody else's package brings with it stays in this browser until somebody of the house allows it.

const stops: (() => void)[] = [];
/** Whatever could take something out of the page, or keep it in the browser. */
const outside = { fetch: vi.fn(), open: vi.fn(), setItem: vi.fn(), socket: vi.fn(), beacon: vi.fn() };
beforeEach(() => {
  for (const spy of Object.values(outside)) spy.mockClear();
  vi.stubGlobal('fetch', outside.fetch);
  vi.stubGlobal('XMLHttpRequest', outside.socket);
  vi.stubGlobal('WebSocket', outside.socket);
  vi.stubGlobal('navigator', { sendBeacon: outside.beacon });
  vi.stubGlobal('indexedDB', { open: outside.open });
  vi.stubGlobal('caches', { open: outside.open });
  for (const store of ['localStorage', 'sessionStorage']) vi.stubGlobal(store, { setItem: outside.setItem, getItem: () => null });
});
afterEach(() => { stops.splice(0).forEach((stop) => { stop(); }); vi.unstubAllGlobals(); });
const nothingLeft = (): void => { for (const [name, spy] of Object.entries(outside)) expect(spy, name).not.toHaveBeenCalled(); };

const letters = (text: string): Uint8Array => new TextEncoder().encode(text);
const svg = (inside: string): Uint8Array => letters(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${inside}</svg>`);
const PATH = '<path d="M4 4h16v16H4z"/>';
const SUN = svg(PATH);
const FONT = woff2Of([1, 47]);
const PHOTO = jpegOf(1600, 1000);

function toolsOf(way: Partial<Way> = {}, font: PrepareTools['font'] = async () => {}) {
  const fake = fakeDrawing({ width: 1600, height: 1000, ...way });
  stops.push(fake.stop);
  return { drawing: fake.drawing, colours: vi.fn(async () => ({ colours: ['#c81e28', '#2050a0'], average: '#aa1111' })), font: vi.fn(font) };
}
const photo = (name = 'avondmeer', bytes = PHOTO, more: Partial<Incoming> = {}): Incoming => ({ name, kind: 'photo', bytes, for: ['Achtergrond'], ...more });
const icon = (name = 'zon', bytes = SUN): Incoming => ({ name, kind: 'icon', bytes, for: ['Tegel Lamp'] });
const font = (name = 'krul', bytes = FONT): Incoming => ({ name, kind: 'font', bytes, for: ['Letters'] });

/** A house with these files, and what waits in front of it. */
function door(files: Partial<SeenFile>[] = [], bytes: Record<string, Uint8Array> = {}, tools: PrepareTools = toolsOf()) {
  const source = fakeFiles(files.map((file) => ({ ...file, ...(bytes[file.name!] ? { bytes: bytes[file.name!]!.length } : {}) })), bytes);
  return { source, gate: createIncoming(source, tools), names: () => source.view().files.map(({ name }) => name) };
}
const sentTo = (source: ReturnType<typeof fakeFiles>): NewFile[] => source.add.mock.calls.map(([file]) => file);

/** As a library does it: what goes is thrown away first, and forgotten by the key it has there. */
function throwsAway(source: ReturnType<typeof fakeFiles>): void {
  source.change.mockImplementation(async (ops) => {
    const { files, trash } = source.view();
    for (const op of ops) {
      if (op.do === 'remove') source.put(files.filter(({ name }) => !ops.some((one) => one.do === 'remove' && one.name === name)), [...trash, ...files.filter(({ name }) => ops.some((one) => one.do === 'remove' && one.name === name)).map((file) => ({ ...file, key: `k-${file.name}` }))]);
      if (op.do === 'forget') source.put(source.view().files, source.view().trash.filter(({ key }) => key !== op.key));
    }
    return null;
  });
}

describe('before somebody says yes', () => {
  test('nothing goes to the house, into the browser, or anywhere else', async () => {
    const { gate, source } = door();
    expect(await gate.look([photo(), icon(), font()])).toHaveLength(3);
    gate.renamed();
    gate.short();
    expect([source.add.mock.calls, source.change.mock.calls]).toEqual([[], []]);
    nothingLeft();
  });

  test('of every file is said what it is, how large, what it is for and what it looks like, made anew', async () => {
    const { gate } = door();
    const [first, second, third] = await gate.look([photo(), icon('zon', svg(`<script>go()</script>${PATH}`)), font()]);
    expect(first).toMatchObject({ asked: 'avondmeer', name: 'avondmeer', kind: 'photo', for: ['Achtergrond'], why: null });
    // the small version that was drawn here, not what came in
    const small = new Uint8Array(Buffer.from(first!.preview!.replace(/^data:image\/webp;base64,/, ''), 'base64'));
    expect(said(small)).toBe('image/webp 480x300');
    expect(second).toEqual({ asked: 'zon', name: 'zon', kind: 'icon', bytes: SUN.length, for: ['Tegel Lamp'], preview: `data:image/svg+xml,${encodeURIComponent(new TextDecoder().decode(SUN))}`, colours: ['#c81e28', '#2050a0'], why: null });
    expect(third).toEqual({ asked: 'krul', name: 'krul', kind: 'font', bytes: FONT.length, for: ['Letters'], preview: null, why: null });
  });

  test('the colour of all of a picture together is told by its name in the package, for whoever checks what it looks like', async () => {
    const { gate } = door([{ name: 'zon', kind: 'icon' }]);
    await gate.look([icon(), font()]);
    expect(gate.waiting().map(({ name }) => name)).toEqual(['zon-2', 'krul']);
    expect([gate.average('zon'), gate.average('krul'), gate.average('weg')]).toEqual([expect.stringMatching(/^#[0-9a-f]{6}$/), undefined, undefined]);
    gate.drop();
    expect(gate.average('zon')).toBeUndefined();
  });

  test('a font is tried first, and a drawing that is no good says why and shows nothing', async () => {
    const tools = toolsOf({}, async () => { throw new Error('no'); });
    const { gate } = door([], {}, tools);
    const all = await gate.look([font(), icon('kwaad', letters('<!DOCTYPE svg [<!ENTITY a "b">]><svg/>')), icon('leeg', svg('<script>go()</script>')), photo('kapot', letters('niets'))]);
    expect(all.map(({ why, preview }) => [why, preview])).toEqual([['font-broken', null], ['svg', null], ['svg-empty', null], ['other', null]]);
    expect(tools.font).toHaveBeenCalledTimes(1);
  });

  test('what is not of the kind that the package says is no good either', async () => {
    const { gate } = door();
    const all = await gate.look([photo('a', SUN), icon('b', PHOTO), font('c', PHOTO)]);
    expect(all.map(({ kind, why, preview }) => [kind, why, preview])).toEqual([['photo', 'broken', null], ['icon', 'svg', null], ['font', 'font', null]]);
    expect(await gate.accept()).toEqual({ added: [], failed: [] });
  });

  test('of one that is too large is said how large it may be', async () => {
    const [large] = await door().gate.look([font('krul', new Uint8Array(Buffer.concat([FONT, new Uint8Array(FILE_LIMITS.font)])))]);
    expect(large).toMatchObject({ why: 'big', limit: FILE_LIMITS.font, preview: null });
  });
});

describe('a name that somebody of the house gave to a file already', () => {
  test('with the same bytes, as they came in, that file is meant; with others it gets a name of its own', async () => {
    const other = jpegOf(1601, 1000);
    const { gate, source, names } = door([{ name: 'avondmeer' }, { name: 'meer' }, { name: 'zon', kind: 'icon' }], { avondmeer: PHOTO, meer: other, zon: SUN });
    const all = await gate.look([photo('avondmeer'), photo('meer'), icon('zon'), font('krul')]);
    expect(all.map(({ asked, name }) => [asked, name])).toEqual([['avondmeer', 'avondmeer'], ['meer', 'meer-2'], ['zon', 'zon'], ['krul', 'krul']]);
    // this is there before anybody is asked something
    expect([...gate.renamed()]).toEqual([['meer', 'meer-2']]);
    expect(await gate.accept()).toEqual({ added: ['meer-2', 'krul'], failed: [] });
    expect(sentTo(source).map(({ name, from }) => [name, from])).toEqual([['meer-2', 'package'], ['krul', 'package']]);
    expect(names()).toEqual(['avondmeer', 'meer', 'zon', 'meer-2', 'krul']);
  });

  test('only what can be the same is read, and nothing at all of a file with another size or of another kind', async () => {
    const { gate, source } = door([{ name: 'avondmeer', bytes: PHOTO.length + 1 }, { name: 'zon', bytes: SUN.length }]);
    expect((await gate.look([photo(), icon()])).map(({ name }) => name)).toEqual(['avondmeer-2', 'zon-2']);
    expect(source.bytes).not.toHaveBeenCalled();
  });

  test('a package that comes in twice in this browser brings the same files, also when they were made anew or got a number', async () => {
    const { gate, source, names } = door([{ name: 'avondmeer' }], { avondmeer: jpegOf(1601, 1000) });
    await gate.look([photo(), icon()]);
    expect((await gate.accept()).added).toEqual(['avondmeer-2', 'zon']);
    source.add.mockClear();
    await gate.look([photo(), icon()]);
    expect([...gate.renamed()]).toEqual([['avondmeer', 'avondmeer-2']]);
    expect(await gate.accept()).toEqual({ added: [], failed: [] });
    expect([source.add.mock.calls, names()]).toEqual([[], ['avondmeer', 'avondmeer-2', 'zon']]);
  });

  test('a name of before counts as well, and leads to what the file is called now', async () => {
    const { gate } = door([{ name: 'meer', aliases: ['avondmeer'] }, { name: 'ster', kind: 'icon', aliases: ['zon'] }], { meer: PHOTO, ster: svg('<path d="M1 1h2v2z"/>') });
    await gate.look([photo('avondmeer'), icon('zon')]);
    expect([...gate.renamed()]).toEqual([['avondmeer', 'meer'], ['zon', 'zon-2']]);
  });

  test('the name of what was thrown away is not free either, and a second time that is known', async () => {
    const { source, gate, names } = door();
    source.put([], [{ name: 'avondmeer' }]);
    expect((await gate.look([photo()])).map(({ name }) => name)).toEqual(['avondmeer-2']);
    expect([...gate.renamed()]).toEqual([['avondmeer', 'avondmeer-2']]);
    await gate.accept();
    expect(names()).toEqual(['avondmeer-2']);
    expect(await gate.look([photo()])).toMatchObject([{ name: 'avondmeer-2', there: true }]);
  });

  test('two files of the package never get one name, nor the name of another one in it', async () => {
    const { gate } = door([{ name: 'meer' }]);
    const all = await gate.look([photo('meer'), photo('meer-2', jpegOf(1700, 1000)), photo('meer-3', jpegOf(1800, 1000))]);
    expect(all.map(({ name }) => name)).toEqual(['meer-4', 'meer-2', 'meer-3']);
  });

  test('what does not come in never means a file of the house', async () => {
    const { gate } = door([{ name: 'zon', kind: 'icon' }]);
    await gate.look([icon('zon', svg('<script>go()</script>'))]);
    expect([...gate.renamed()]).toEqual([['zon', 'zon-2']]);
  });

  test('a file whose contents are lost, or cannot be read now, is not taken for the same', async () => {
    const { gate, source } = door([{ name: 'avondmeer', lost: 'missing' }, { name: 'zon', kind: 'icon' }], { avondmeer: PHOTO, zon: SUN });
    source.bytes.mockResolvedValue(null);
    expect((await gate.look([photo(), icon()])).map(({ name }) => name)).toEqual(['avondmeer-2', 'zon-2']);
  });

  test('a name that no file can have becomes one', async () => {
    const { gate } = door();
    expect((await gate.look([photo('../Mijn Foto.JPG'), icon('42')])).map(({ asked, name }) => [asked, name])).toEqual([['../Mijn Foto.JPG', 'mijn-foto'], ['42', 'icon-42']]);
    expect(gate.renamed().get('42')).toBe('icon-42');
  });

  test('while the list of the house is not here it waits for that, so that the names are right', async () => {
    const { gate, source } = door();
    source.say({ why: 'wait' });
    const looked = gate.look([icon()]);
    await new Promise((done) => { setTimeout(done, 20); });
    source.put([{ name: 'zon' }]);
    source.say({ why: null });
    expect((await looked)[0]!.name).toBe('zon-2');
    expect(source.heard()).toBe(0);
  });
});

describe('after the yes', () => {
  test('it goes to the house as it was made anew, one after the other, as what came from a package', async () => {
    const { gate, source } = door();
    await gate.look([photo(), icon('zon', svg(`<script>go()</script>${PATH}`)), font()]);
    let open = 0;
    const real = source.add.getMockImplementation()!;
    source.add.mockImplementation(async (file) => {
      open += 1;
      expect(open).toBe(1);
      await new Promise((done) => { setTimeout(done, 1); });
      open -= 1;
      return real(file);
    });
    expect(await gate.accept()).toEqual({ added: ['avondmeer', 'zon', 'krul'], failed: [] });
    const [first, second, third] = sentTo(source);
    expect([said(first!.whole), said(first!.small!), first!.from]).toEqual(['image/webp 1600x1000', 'image/webp 480x300', 'package']);
    expect(first).toMatchObject({ width: 1600, height: 1000, colours: ['#646464'] });
    expect([new TextDecoder().decode(second!.whole), second!.from, second!.colours]).toEqual([new TextDecoder().decode(SUN), 'package', ['#c81e28', '#2050a0']]);
    expect([third!.whole, third!.from]).toEqual([FONT, 'package']);
    nothingLeft();
  });

  test('what is no good stays out, and the rest comes in', async () => {
    const { gate, names } = door();
    await gate.look([icon('kwaad', letters('<svg')), icon()]);
    expect(await gate.accept()).toEqual({ added: ['zon'], failed: [] });
    expect(names()).toEqual(['zon']);
  });

  test('a second yes brings in nothing twice, and one at the same time is the same yes', async () => {
    const { gate, source } = door();
    await gate.look([icon()]);
    const [one, other] = await Promise.all([gate.accept(), gate.accept()]);
    expect([one, other]).toEqual([{ added: ['zon'], failed: [] }, { added: ['zon'], failed: [] }]);
    expect(await gate.accept()).toEqual({ added: [], failed: [] });
    expect(source.add).toHaveBeenCalledTimes(1);
  });

  test('when the house changed since the question, the new name is there afterwards', async () => {
    const { gate, source } = door([{ name: 'zon', kind: 'icon' }], { zon: SUN });
    await gate.look([photo(), icon()]);
    expect([...gate.renamed()]).toEqual([]);
    // somebody took the one away, and gave the other name to something else
    source.put([{ name: 'avondmeer', id: 'f'.repeat(32) }]);
    expect(await gate.accept()).toEqual({ added: ['avondmeer-2', 'zon'], failed: [] });
    expect([...gate.renamed()]).toEqual([['avondmeer', 'avondmeer-2']]);
  });

  test('without an answer of the house what came in stays, and the rest can be tried again', async () => {
    const { gate, source, names } = door();
    await gate.look([photo(), icon(), font()]);
    const real = source.add.getMockImplementation()!;
    source.add.mockImplementationOnce(real).mockImplementationOnce(async () => ({ no: 'unreachable' }));
    expect(await gate.accept()).toEqual({ added: ['avondmeer'], failed: [{ name: 'zon', no: 'unreachable' }, { name: 'krul', no: 'unreachable' }] });
    expect(source.add).toHaveBeenCalledTimes(2);
    expect(await gate.accept()).toEqual({ added: ['zon', 'krul'], failed: [] });
    expect(names()).toEqual(['avondmeer', 'zon', 'krul']);
  });

  test('one file that the house refuses for what it is does not hold up the others', async () => {
    const { gate, source } = door();
    await gate.look([photo(), icon()]);
    source.add.mockImplementationOnce(async () => ({ no: 'kind' }));
    expect(await gate.accept()).toEqual({ added: ['zon'], failed: [{ name: 'avondmeer', no: 'kind' }] });
  });
});

describe('where it cannot come in', () => {
  test('without enough room nothing is even tried, and how much too little there is, is known before the yes', async () => {
    const { gate, source } = door([{ name: 'groot', bytes: FILE_LIMITS.bytes - 40_000 - 1500 }]);
    await gate.look([photo(), icon('zon')]);
    // both versions of the photo take 1000 bytes each
    expect(gate.short()).toEqual({ bytes: 2000 + SUN.length - 1500, files: 0 });
    expect(await gate.accept()).toEqual({ added: [], failed: [{ name: 'avondmeer', no: 'full' }, { name: 'zon', no: 'full' }] });
    expect(source.add).not.toHaveBeenCalled();
    source.put([]);
    expect(gate.short()).toEqual({ bytes: 0, files: 0 });
    expect((await gate.accept()).failed).toEqual([]);
  });

  test('neither with too many files there', async () => {
    const { gate, source } = door(Array.from({ length: FILE_LIMITS.files - 1 }, (_, n) => ({ name: `f-${n}`, bytes: 1, small: 0 })));
    await gate.look([icon(), font()]);
    expect(gate.short()).toEqual({ bytes: 0, files: 1 });
    expect((await gate.accept()).failed.map(({ no }) => no)).toEqual(['count', 'count']);
    expect(source.add).not.toHaveBeenCalled();
  });

  test('what is there already takes no room', async () => {
    const { gate } = door([{ name: 'groot', bytes: FILE_LIMITS.bytes - 40_000 - 40_000 - SUN.length }, { name: 'zon', kind: 'icon' }], { zon: SUN });
    await gate.look([icon()]);
    expect(gate.short()).toEqual({ bytes: 0, files: 0 });
  });

  test.each(['disk', 'full', 'count'] as const)('when there turns out to be no room halfway (%s), what came in is taken back for good', async (no: FilesNo) => {
    const { gate, source, names } = door([{ name: 'meer' }]);
    const real = source.add.getMockImplementation()!;
    throwsAway(source);
    await gate.look([photo(), icon(), font()]);
    source.add.mockImplementationOnce(real).mockImplementationOnce(real).mockImplementationOnce(async () => ({ no }));
    expect(await gate.accept()).toEqual({ added: [], failed: ['avondmeer', 'zon', 'krul'].map((name) => ({ name, no })) });
    expect([names(), source.view().trash]).toEqual([['meer'], []]);
    // with room after all it can come in
    expect((await gate.accept()).added).toEqual(['avondmeer', 'zon', 'krul']);
  });

  test('what was taken back can come in again, also when the house has its contents under another name', async () => {
    const { gate, source, names } = door([{ name: 'ster', kind: 'icon' }], { ster: SUN });
    await gate.look([icon(), font()]);
    const real = source.add.getMockImplementation()!;
    source.add.mockImplementationOnce(real).mockImplementationOnce(async () => ({ no: 'disk' }));
    source.change.mockImplementationOnce(async () => { source.put([{ name: 'ster', kind: 'icon', bytes: SUN.length }]); return null; });
    expect((await gate.accept()).added).toEqual([]);
    expect((await gate.accept()).added).toEqual(['zon', 'krul']);
    expect(names()).toEqual(['ster', 'zon', 'krul']);
  });

  test('what cannot be taken back is told as what it is: it came in', async () => {
    const { gate, source, names } = door();
    const real = source.add.getMockImplementation()!;
    await gate.look([photo(), icon()]);
    source.add.mockImplementationOnce(real).mockImplementationOnce(async () => ({ no: 'disk' }));
    source.change.mockResolvedValue({ no: 'unreachable' });
    expect(await gate.accept()).toEqual({ added: ['avondmeer'], failed: [{ name: 'zon', no: 'disk' }] });
    expect(names()).toEqual(['avondmeer']);
  });

  test('where nothing may be changed it can be done at home, or on a device that may', async () => {
    for (const [way, no] of [[{ where: 'door', mayChange: false }, 'away'], [{ where: 'home', mayChange: false }, 'role'], [{ why: 'update', mayChange: false }, 'update']] as const) {
      const { gate, source } = door();
      source.say(way);
      expect((await gate.look([icon()]))[0]!.why).toBeNull();
      expect(await gate.accept()).toEqual({ added: [], failed: [{ name: 'zon', no }] });
      expect(source.add).not.toHaveBeenCalled();
    }
  });

  test('more than 8 MB or 200 files together is refused as a whole, and nothing of it is opened', async () => {
    const tools = toolsOf();
    const { gate, source } = door([], {}, tools);
    const half = new Uint8Array(INCOMING_LIMITS.bytes / 2);
    const [large, many] = [[photo('a', half), photo('b', half), photo('c', new Uint8Array(1))], Array.from({ length: INCOMING_LIMITS.files + 1 }, (_, n) => icon(`i-${n}`))];
    expect([INCOMING_LIMITS, tooMuch(large), tooMuch(large.slice(0, 2)), tooMuch(many), tooMuch(many.slice(1))]).toEqual([{ bytes: 8 * 1024 * 1024, files: 200 }, true, false, true, false]);
    for (const files of [large, many]) {
      const all = await gate.look(files);
      expect([all.length, all.every(({ why, preview, limit }) => why === 'big' && preview === null && limit === INCOMING_LIMITS.bytes)]).toEqual([files.length, true]);
      expect(await gate.accept()).toEqual({ added: [], failed: [] });
    }
    expect([tools.colours.mock.calls, source.add.mock.calls]).toEqual([[], []]);
  });
});

describe('letting go', () => {
  test('after a no nothing is left: no names, no room it takes, and a yes brings in nothing', async () => {
    const { gate, source } = door([{ name: 'zon', kind: 'icon' }]);
    await gate.look([icon()]);
    expect(gate.renamed().size).toBe(1);
    gate.drop();
    expect([gate.renamed().size, gate.short(), await gate.accept()]).toEqual([0, { bytes: 0, files: 0 }, { added: [], failed: [] }]);
    expect(source.add).not.toHaveBeenCalled();
  });

  test('another package takes the place of the one before, also while that is still being looked at', async () => {
    const { gate, names } = door();
    const before = gate.look([photo('oud'), icon('ouder')]);
    const now = await gate.look([icon('nieuw')]);
    expect([await before, now.map(({ name }) => name)]).toEqual([[], ['nieuw']]);
    await gate.accept();
    expect(names()).toEqual(['nieuw']);
  });

  test('a no while it looks ends that, also when it only waits for the list', async () => {
    const { gate, source } = door();
    const looked = gate.look([photo(), icon()]);
    gate.drop();
    expect(await looked).toEqual([]);
    source.say({ why: 'wait' });
    const waiting = gate.look([icon()]);
    gate.drop();
    expect([await waiting, source.heard()]).toEqual([[], 0]);
  });

  test('a no while it comes in: nothing more goes to the house, and what went is taken back', async () => {
    const { gate, source } = door();
    await gate.look([photo(), icon(), font()]);
    const real = source.add.getMockImplementation()!;
    source.add.mockImplementationOnce(async (file) => { const done = await real(file); gate.drop(); return done; });
    expect(await gate.accept()).toEqual({ added: [], failed: [] });
    expect(source.add).toHaveBeenCalledTimes(1);
    // only as long as it is claimed by nobody else
    const { claim } = sentTo(source)[0]!;
    expect(claim).toMatch(/^[0-9a-z]{12}$/);
    expect(source.change.mock.calls[0]).toEqual([[{ do: 'remove', name: 'avondmeer', claim }]]);
  });
});

describe('a yes that only half succeeded', () => {
  /** The first of the package came in, and then the house did not go on. */
  async function halfway(no: FilesNo = 'unreachable', files: Partial<SeenFile>[] = [{ name: 'meer' }]) {
    const made = door(files);
    throwsAway(made.source);
    await made.gate.look([photo(), icon(), font()]);
    const real = made.source.add.getMockImplementation()!;
    made.source.add.mockImplementationOnce(real).mockImplementationOnce(async () => ({ no }));
    expect((await made.gate.accept()).added).toEqual(['avondmeer']);
    return { ...made, real };
  }
  const settled = (): Promise<void> => new Promise((done) => { setTimeout(done, 5); });

  test.each(['disk', 'full', 'count'] as const)('and then no room (%s): what the yes before it brought in goes as well', async (no: FilesNo) => {
    const { gate, source, names, real } = await halfway();
    expect(gate.halfway()).toBe(true);
    source.add.mockImplementationOnce(real).mockImplementationOnce(async () => ({ no }));
    expect(await gate.accept()).toEqual({ added: [], failed: ['avondmeer', 'zon', 'krul'].map((name) => ({ name, no })) });
    expect([names(), source.view().trash, gate.halfway()]).toEqual([['meer'], [], false]);
    expect((await gate.accept()).added).toEqual(['avondmeer', 'zon', 'krul']);
  });

  test('and then the room was taken by something else: the same, and nothing more is tried', async () => {
    const { gate, source, names } = await halfway('busy');
    source.add.mockClear();
    source.put([...source.view().files, { name: 'groot', bytes: FILE_LIMITS.bytes }]);
    expect(await gate.accept()).toEqual({ added: [], failed: ['avondmeer', 'zon', 'krul'].map((name) => ({ name, no: 'full' })) });
    expect([names(), source.view().trash, source.add.mock.calls]).toEqual([['meer', 'groot'], [], []]);
  });

  test('and once more: it stays for the next yes, and is halfway until all of it is in', async () => {
    const { gate, source, names } = await halfway();
    source.refuse('unreachable');
    expect(await gate.accept()).toEqual({ added: [], failed: [{ name: 'zon', no: 'unreachable' }, { name: 'krul', no: 'unreachable' }] });
    expect([names(), gate.halfway()]).toEqual([['meer', 'avondmeer'], true]);
    source.refuse(null);
    expect((await gate.accept()).added).toEqual(['zon', 'krul']);
    expect(gate.halfway()).toBe(false);
  });

  test('and then a no: nothing of it stays in the house', async () => {
    const { gate, source, names } = await halfway();
    gate.drop();
    await settled();
    expect([names(), source.view().trash, gate.halfway()]).toEqual([['meer'], [], false]);
  });

  test('and then another package, also in another window: it finds the house without it', async () => {
    for (const other of [false, true]) {
      const { gate, source, names } = await halfway();
      const real = source.change.getMockImplementation()!;
      let go!: () => void;
      const slow = new Promise<void>((done) => { go = done; });
      source.change.mockImplementation(async (ops) => { await slow; return real(ops); });
      if (other) gate.drop();
      const next = other ? createIncoming(source, toolsOf()) : gate;
      const looked = next.look([icon('avondmeer'), icon('meer')]);
      const early = await Promise.race([looked, new Promise((done) => { setTimeout(done, 60, 'waits'); })]);
      go();
      expect(early).toBe('waits');
      expect((await looked).map(({ name }) => name)).toEqual(['avondmeer', 'meer-2']);
      expect((await next.accept()).added).toEqual(['avondmeer', 'meer-2']);
      expect(names()).toEqual(['meer', 'avondmeer', 'meer-2']);
    }
  });

  test('when all of it came in after all, it is of the house: a no afterwards leaves it there', async () => {
    const { gate, source, names } = await halfway();
    await gate.accept();
    gate.drop();
    await settled();
    expect([names(), source.change.mock.calls]).toEqual([['meer', 'avondmeer', 'zon', 'krul'], []]);
  });

  test('neither is it halfway when the house refuses one for what it is: the others came in without it', async () => {
    const { gate, source, names } = door();
    throwsAway(source);
    await gate.look([photo(), icon()]);
    source.add.mockImplementationOnce(async () => ({ no: 'kind' }));
    await gate.accept();
    expect(gate.halfway()).toBe(false);
    gate.drop();
    await settled();
    expect([names(), source.change.mock.calls]).toEqual([['zon'], []]);
  });

  test('what somebody of the house gave another name since is left alone, and so is another file with that name', async () => {
    const { gate, source, names } = await halfway();
    const [meer, own] = source.view().files;
    source.put([meer!, { ...own!, name: 'vakantie', aliases: ['avondmeer'] }]);
    gate.drop();
    await settled();
    expect([names(), source.change.mock.calls]).toEqual([['meer', 'vakantie'], []]);
    const second = await halfway();
    second.source.put([{ name: 'avondmeer', id: 'e'.repeat(32) }]);
    second.gate.drop();
    await settled();
    expect([second.names(), second.source.change.mock.calls]).toEqual([['avondmeer'], []]);
  });

  test('what somebody of the house added themselves since is left alone as well, though it is the same', async () => {
    const { gate, source, names } = await halfway();
    const own = sentTo(source)[0]!;
    expect(await source.add({ name: 'avondmeer', kind: 'photo', whole: own.whole })).toMatchObject({ file: { name: 'avondmeer' }, same: true });
    gate.drop();
    await settled();
    expect([names(), source.change.mock.calls]).toEqual([['meer', 'avondmeer'], []]);
  });

  test('what came in although no answer came back goes with it', async () => {
    const { gate, source, names } = door([{ name: 'meer' }]);
    throwsAway(source);
    const real = source.add.getMockImplementation()!;
    const unheard = async (file: NewFile): Promise<{ no: FilesNo }> => { await real(file); return { no: 'unreachable' }; };
    await gate.look([photo(), icon()]);
    source.add.mockImplementationOnce(unheard);
    expect(await gate.accept()).toEqual({ added: [], failed: [{ name: 'avondmeer', no: 'unreachable' }, { name: 'zon', no: 'unreachable' }] });
    expect(names()).toEqual(['meer', 'avondmeer']);
    gate.drop();
    await settled();
    expect([names(), source.view().trash]).toEqual([['meer'], []]);
    // the same when the next yes finds it there, and then has no room for the rest
    await gate.look([photo(), icon()]);
    source.add.mockImplementationOnce(unheard);
    await gate.accept();
    source.add.mockImplementationOnce(real).mockImplementationOnce(async () => ({ no: 'disk' }));
    expect((await gate.accept()).failed.map(({ name }) => name)).toEqual(['avondmeer', 'zon']);
    expect([names(), source.view().trash]).toEqual([['meer'], []]);
  });

  /** One that reached the house, but of which the answer did not come back. */
  const unheard = (source: ReturnType<typeof fakeFiles>) => {
    const real = source.add.getMockImplementation()!;
    return async (file: NewFile): Promise<{ no: FilesNo }> => { await real(file); return { no: 'unreachable' }; };
  };

  test('also when the house gave it another name, because somebody took its own since the question', async () => {
    const { gate, source, names } = door();
    throwsAway(source);
    await gate.look([photo(), icon()]);
    source.put([{ name: 'avondmeer' }]);
    source.add.mockImplementationOnce(unheard(source));
    expect((await gate.accept()).added).toEqual([]);
    expect(names()).toEqual(['avondmeer', 'avondmeer-2']);
    gate.drop();
    await settled();
    expect([names(), source.view().trash]).toEqual([['avondmeer'], []]);
  });

  test('two that wait under one name do not hold each other up: both go', async () => {
    const other = svg('<path d="M5 5h15v15H5z"/>');
    expect(other).toHaveLength(SUN.length);
    const { gate, source, names } = door();
    throwsAway(source);
    const change = source.change.getMockImplementation()!;
    // as a library does it: all of them or none, and what went a moment ago is not there any more
    source.change.mockImplementation(async (ops) => {
      const removed = ops.flatMap((op) => (op.do === 'remove' ? [op.name] : []));
      return new Set(removed).size < removed.length ? { no: 'gone' } : change(ops);
    });
    await gate.look([icon('zon'), icon('zon-2', other)]);
    const [real, second] = [source.add.getMockImplementation()!, unheard(source)];
    source.add.mockImplementationOnce(async (file) => { source.put([{ name: 'zon', kind: 'icon' }]); return real(file); }).mockImplementationOnce(second);
    expect(await gate.accept()).toEqual({ added: ['zon-2'], failed: [{ name: 'zon-2', no: 'unreachable' }] });
    expect(names()).toEqual(['zon', 'zon-2', 'zon-2-2']);
    gate.drop();
    await settled();
    expect([names(), source.view().trash]).toEqual([['zon'], []]);
  });

  test('what only looks like it stays: one of a package before it with these contents, and one that somebody named since', async () => {
    const { gate, source, names } = door([{ name: 'ster', kind: 'icon', from: 'package' }], { ster: SUN });
    throwsAway(source);
    // it never got there
    await gate.look([icon()]);
    source.add.mockImplementationOnce(async () => ({ no: 'unreachable' }));
    await gate.accept();
    gate.drop();
    await settled();
    expect(names()).toEqual(['ster']);
    await gate.look([icon()]);
    source.add.mockImplementationOnce(unheard(source));
    await gate.accept();
    source.put(source.view().files.map((file) => (file.name === 'zon' ? { ...file, name: 'maan', aliases: ['zon'] } : file)));
    gate.drop();
    await settled();
    expect([names(), source.view().trash]).toEqual([['ster', 'maan'], []]);
  });
});

describe('a no while the house does not answer', () => {
  afterEach(() => { vi.useRealTimers(); });
  /** The first two of the package are in, and then nothing comes back from the house any more. */
  async function silent(way: 'arrives' | 'lost' = 'lost') {
    const made = door([{ name: 'meer' }]);
    throwsAway(made.source);
    const [real, change] = [made.source.add.getMockImplementation()!, made.source.change.getMockImplementation()!];
    await made.gate.look([photo(), icon(), font()]);
    vi.useFakeTimers();
    let away = false;
    made.source.change.mockImplementation(async (ops) => (away ? { no: 'unreachable' } : change(ops)));
    /** What the house has got, and this page does not hear of before the house answers again. */
    let later: () => Promise<unknown> = async () => {};
    made.source.add.mockImplementationOnce(real).mockImplementationOnce(async (file) => {
      away = true;
      if (way === 'arrives') later = () => real(file);
      return { no: 'unreachable' };
    });
    expect((await made.gate.accept()).added).toEqual(['avondmeer']);
    const back = async (): Promise<void> => { away = false; await later(); };
    const passes = (ms: number) => vi.advanceTimersByTimeAsync(ms);
    /** What is looked at while the clock goes on a little at a time. */
    const look = async (files: Incoming[]) => {
      let all: Awaited<ReturnType<typeof made.gate.look>> | null = null;
      void made.gate.look(files).then((done) => { all = done; });
      for (let step = 0; step < 100 && !all; step += 1) await passes(1);
      return all!;
    };
    return { ...made, back, passes, look };
  }

  test('what came in goes as soon as the house answers again, without anybody asking for it', async () => {
    const { gate, source, names, back, passes } = await silent();
    gate.drop();
    await passes(3 * BACK_AGAIN_MS);
    expect(names()).toEqual(['meer', 'avondmeer']);
    await back();
    await passes(BACK_AGAIN_MS);
    expect([names(), source.view().trash]).toEqual([['meer'], []]);
    // and then it is over: nothing is asked any more, and nobody listens
    source.change.mockClear();
    await passes(10 * BACK_AGAIN_MS);
    expect([source.change.mock.calls, source.heard()]).toEqual([[], 0]);
  });

  test('sooner when something is heard of the house', async () => {
    const { gate, source, names, back, passes } = await silent();
    gate.drop();
    await passes(1);
    await back();
    source.say({});
    await passes(1);
    expect([names(), source.heard()]).toEqual([['meer'], 0]);
  });

  test('also one that got there without an answer, and that this page only hears of later', async () => {
    const { gate, source, names, back, passes } = await silent('arrives');
    gate.drop();
    await passes(BACK_AGAIN_MS);
    await back();
    expect(names()).toEqual(['meer', 'avondmeer', 'zon']);
    await passes(BACK_AGAIN_MS);
    expect([names(), source.view().trash, source.heard()]).toEqual([['meer'], [], 0]);
  });

  test('also when the no came while the first of them was on its way', async () => {
    const { gate, source, names } = door();
    throwsAway(source);
    await gate.look([photo(), icon()]);
    vi.useFakeTimers();
    const [real, change] = [source.add.getMockImplementation()!, source.change.getMockImplementation()!];
    source.add.mockImplementationOnce(async (file) => { const done = await real(file); gate.drop(); return done; });
    source.change.mockImplementation(async () => ({ no: 'unreachable' }));
    expect(await gate.accept()).toEqual({ added: ['avondmeer'], failed: [] });
    source.change.mockImplementation(change);
    await vi.advanceTimersByTimeAsync(BACK_AGAIN_MS);
    expect([names(), source.view().trash]).toEqual([[], []]);
  });

  test('what the house did with it in the meantime is known first: what got another name stays', async () => {
    const { gate, source, names, back, passes } = await silent();
    gate.drop();
    await passes(1);
    await back();
    const change = source.change.getMockImplementation()!;
    // this page has not heard of it yet: the first answer brings the list of now
    source.change.mockImplementationOnce(async (ops) => {
      source.put(source.view().files.map((file) => (file.name === 'avondmeer' ? { ...file, name: 'vakantie', aliases: ['avondmeer'] } : file)));
      return change(ops);
    });
    await passes(BACK_AGAIN_MS);
    expect([names(), source.view().trash, source.heard()]).toEqual([['meer', 'vakantie'], [], 0]);
  });

  test('another package that is looked at then finds the house without it, or has it when it is a yes to the same', async () => {
    const first = await silent();
    first.gate.drop();
    await first.passes(1);
    await first.back();
    expect((await first.look([icon('avondmeer')])).map(({ name }) => name)).toEqual(['avondmeer']);
    expect(first.names()).toEqual(['meer']);
    vi.useRealTimers();

    const second = await silent();
    second.gate.drop();
    await second.passes(1);
    expect((await second.look([photo()])).map(({ there }) => there)).toEqual([true]);
    // the house has all of it already, so this yes asks nothing of it
    expect(await second.gate.accept()).toEqual({ added: [], failed: [] });
    await second.back();
    await second.passes(3 * BACK_AGAIN_MS);
    expect([second.names(), second.source.heard()]).toEqual([['meer', 'avondmeer'], 0]);
  });
});

describe('a no on one page and a yes to the same package on another', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const MOON = svg('<path d="M5 5h15v15H5z"/>');
  const both = [icon('zon'), icon('maan', MOON)];
  const passes = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  /** What comes of it while the clock goes on a little at a time. */
  async function done<T>(asked: Promise<T>): Promise<T> {
    let over = false;
    void asked.then(() => { over = true; });
    for (let step = 0; step < 100 && !over; step += 1) await passes(1);
    return asked;
  }

  /** What became of a question: it was answered, the house had no time for it, it never got there, or it got there and the answer did not come back. */
  type Fate = 'answered' | 'busy' | 'lost' | 'unheard';
  /** Every page has a line of its own to one real library, and hears of what another page changed unless it is `deaf`. */
  function house() {
    const [own, pages] = [filesBrowser(), new Set<() => void>()];
    return {
      left: () => { const { files, trash } = own.kept()['list'] as { files: SeenFile[]; trash: SeenFile[] }; return [files.map(({ name }) => name), trash.length]; },
      async page() {
        const line = { next: [] as Fate[], then: 'answered' as Fate, deaf: false };
        let hear: () => void = () => {};
        const files = createOwnFiles({
          library: own.tab().own, urls: memoryUrls(), now: () => Date.parse('2026-02-03T04:05:06.000Z'),
          later: (fn, ms) => { const timer = setTimeout(fn, ms); return () => { clearTimeout(timer); }; },
          digest: async (bytes) => new Uint8Array(createHash('sha256').update(bytes).digest()).buffer,
          random: (size) => new Uint8Array(randomBytes(size)), left: async () => null, held: async () => new Set(), persist: async () => {},
          others: {
            tell: () => { for (const other of pages) if (other !== hear) other(); },
            on: (listener) => { hear = () => { if (!line.deaf) listener(); }; pages.add(hear); return () => { pages.delete(hear); }; },
          },
        });
        stops.push(() => files.stop());
        const asks = async <T>(ask: () => Promise<T>): Promise<T | { no: FilesNo }> => {
          const fate = line.next.shift() ?? line.then;
          if (fate === 'busy') return { no: fate };
          const answer = fate === 'lost' ? null : await ask();
          return fate === 'answered' ? answer! : { no: 'unreachable' };
        };
        const source: FileSource = { ...files, add: (file) => asks(() => files.add(file)), change: (ops) => asks(() => files.change(ops)) as ReturnType<FileSource['change']> };
        await passes(20);
        const gate = createIncoming(source, toolsOf());
        return { line, files, gate, look: (all: Incoming[] = both) => done(gate.look(all)), yes: () => done(gate.accept()) };
      },
    };
  }

  /** On the first page the house stops after the first file; what became of the second is said. */
  async function halfway(second: 'lost' | 'unheard') {
    const home = house();
    const [one, other] = [await home.page(), await home.page()];
    await one.look();
    Object.assign(one.line, { next: ['answered', second], then: 'lost' });
    expect(await one.yes()).toEqual({ added: ['zon'], failed: [{ name: 'maan', no: 'unreachable' }] });
    await passes(20);
    return { home, one, other };
  }

  test('what the other page said yes to stays, when the house is back after the no', async () => {
    const { home, one, other } = await halfway('lost');
    one.gate.drop();
    await passes(20);
    expect((await other.look()).map(({ there }) => there)).toEqual([true, undefined]);
    expect(await other.yes()).toEqual({ added: ['maan'], failed: [] });
    one.line.then = 'answered';
    await passes(3 * BACK_AGAIN_MS);
    expect(home.left()).toEqual([['zon', 'maan'], 0]);
    // and the other page can still say no to the next package without taking these along
    other.gate.drop();
    await passes(3 * BACK_AGAIN_MS);
    expect(home.left()).toEqual([['zon', 'maan'], 0]);
  });

  test('also when all of it was there already, so that this yes brought nothing in', async () => {
    const { home, one, other } = await halfway('unheard');
    one.gate.drop();
    await passes(20);
    expect((await other.look()).map(({ there }) => there)).toEqual([true, true]);
    expect(await other.yes()).toEqual({ added: [], failed: [] });
    one.line.then = 'answered';
    await passes(3 * BACK_AGAIN_MS);
    expect(home.left()).toEqual([['zon', 'maan'], 0]);
  });

  test.each(['hears of it', 'has heard nothing of it yet'])('also when the no only comes after that yes, on a page that %s', async (way) => {
    const { home, one, other } = await halfway('unheard');
    one.line.deaf = way !== 'hears of it';
    await other.look();
    expect(await other.yes()).toEqual({ added: [], failed: [] });
    one.line.then = 'answered';
    one.gate.drop();
    await passes(3 * BACK_AGAIN_MS);
    expect(home.left()).toEqual([['zon', 'maan'], 0]);
  });

  test('also when the house answered all of the first yes, and its page has heard nothing of the other yet', async () => {
    const home = house();
    const [one, other] = [await home.page(), await home.page()];
    await one.look();
    Object.assign(one.line, { next: ['answered', 'busy'], deaf: true });
    expect(await one.yes()).toEqual({ added: ['zon'], failed: [{ name: 'maan', no: 'busy' }] });
    await passes(20);
    await other.look([icon('zon')]);
    expect(await other.yes()).toEqual({ added: [], failed: [] });
    one.gate.drop();
    await passes(3 * BACK_AGAIN_MS);
    expect(home.left()).toEqual([['zon'], 0]);
  });

  test('what neither of them wanted in the end goes, also when the other page brought in the rest of it', async () => {
    const { home, one, other } = await halfway('lost');
    one.gate.drop();
    await other.look([...both, icon('ster', svg('<path d="M6 6h14v14H6z"/>'))]);
    other.line.next = ['answered', 'lost'];
    expect(await other.yes()).toEqual({ added: ['maan'], failed: [{ name: 'ster', no: 'unreachable' }] });
    other.gate.drop();
    one.line.then = 'answered';
    await passes(3 * BACK_AGAIN_MS);
    expect(home.left()).toEqual([[], 0]);
  });

  test('what the no took away just before the other yes comes in again from there', async () => {
    const { home, one, other } = await halfway('unheard');
    await other.look();
    other.line.deaf = true;
    one.line.then = 'answered';
    one.gate.drop();
    await passes(BACK_AGAIN_MS);
    expect(home.left()).toEqual([[], 0]);
    expect(await other.yes()).toEqual({ added: ['zon', 'maan'], failed: [] });
    await passes(3 * BACK_AGAIN_MS);
    expect(home.left()).toEqual([['zon', 'maan'], 0]);
  });

  test('a yes that the house does not hear of is not over, and can be given again', async () => {
    const { home, one, other } = await halfway('unheard');
    one.gate.drop();
    await other.look();
    other.line.next = ['lost'];
    expect(await other.yes()).toEqual({ added: [], failed: [{ name: 'zon', no: 'unreachable' }, { name: 'maan', no: 'unreachable' }] });
    expect(await other.yes()).toEqual({ added: [], failed: [] });
    one.line.then = 'answered';
    await passes(3 * BACK_AGAIN_MS);
    expect(home.left()).toEqual([['zon', 'maan'], 0]);
  });

  test('without another yes all of it still goes', async () => {
    const { home, one, other } = await halfway('unheard');
    await other.look();
    one.gate.drop();
    one.line.then = 'answered';
    await passes(3 * BACK_AGAIN_MS);
    expect(home.left()).toEqual([[], 0]);
  });

  test.each(['yes', 'no'])('with what was thrown away under one of the names, that is still there under its own after a %s on the other page', async (answer) => {
    const home = house();
    const [one, other] = [await home.page(), await home.page()];
    const old = svg('<path d="M7 7h13v13H7z"/>');
    await done(one.files.add({ name: 'zon', kind: 'icon', whole: old }));
    await done(one.files.change([{ do: 'remove', name: 'zon' }]));
    expect((await one.look()).map(({ asked, name }) => [asked, name])).toEqual([['zon', 'zon-2'], ['maan', 'maan']]);
    Object.assign(one.line, { next: ['answered', 'unheard'], then: 'lost' });
    expect(await one.yes()).toEqual({ added: ['zon-2'], failed: [{ name: 'maan', no: 'unreachable' }] });
    await passes(20);
    expect((await other.look()).map(({ name, there }) => [name, there])).toEqual([['zon-2', true], ['maan', true]]);
    if (answer === 'yes') expect(await other.yes()).toEqual({ added: [], failed: [] });
    one.gate.drop();
    one.line.then = 'answered';
    await passes(3 * BACK_AGAIN_MS);
    const stays = answer === 'yes' ? ['zon-2', 'maan'] : [];
    expect(home.left()).toEqual([stays, 1]);
    expect(await done(other.files.change([{ do: 'restore', key: other.files.view().trash[0]!.key }]))).toBeNull();
    expect(home.left()).toEqual([[...stays, 'zon'], 0]);
    expect(await done(other.files.bytes(other.files.view().files.at(-1)!.id))).toEqual(old);
  });
});

describe('what the house has already', () => {
  test('is told of every file that is there, under whatever name, before the yes and after it', async () => {
    const { gate, source } = door([{ name: 'avondmeer' }, { name: 'avondmeer-2' }, { name: 'ster', kind: 'icon', aliases: ['zon'] }], { avondmeer: jpegOf(1601, 1000), 'avondmeer-2': PHOTO, ster: SUN });
    const all = await gate.look([photo(), icon(), font()]);
    expect(all.map(({ name, there }) => [name, there])).toEqual([['avondmeer-2', true], ['ster', true], ['krul', undefined]]);
    await gate.accept();
    expect(gate.waiting().map(({ there }) => there)).toEqual([true, true, true]);
    source.put([]);
    expect(gate.waiting().map(({ there }) => there)).toEqual([undefined, undefined, undefined]);
  });
});

test('looking with the jpeg of a picture that can be seen through, a png, works as anywhere else', async () => {
  const { gate } = door([], {}, toolsOf({ width: 64, height: 40, solid: 100 }));
  expect((await gate.look([photo('png', pngOf(64, 40))]))[0]).toMatchObject({ why: null, kind: 'photo' });
});
