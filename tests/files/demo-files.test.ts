import { createHash, randomBytes } from 'node:crypto';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createDemoFiles, type DemoTools } from '../../src/files/demo-files';
import { BACK_AGAIN_MS, createIncoming, type Incoming } from '../../src/files/incoming';
import { FILE_LIMITS } from '../../src/files/limits';
import { createOwnFiles } from '../../src/files/own-files';
import { createFileLookup } from '../../src/files/resolve';
import { createNoFiles, type FileSource } from '../../src/files/source';
import type { NewFile } from '../../src/files/types';
import { jpegOf, pngOf } from '../helpers/file-bytes';
import { fakeDrawing } from '../helpers/fake-drawing';
import { fakeFiles } from '../helpers/files';
import { filesBrowser, memoryUrls } from '../helpers/memory-files';

// The files in the example house: what this page has can be seen there, everything can be tried, and nothing of it is kept.

const NOW = Date.parse('2026-02-03T04:05:06.000Z');
const photo = (n: number): Uint8Array => jpegOf(100 + n, 100);
const LIGHT = Buffer.alloc(2 + 6 * 24 * 16, 9).toString('base64');
const given = (name: string, n: number, more: Partial<NewFile> = {}): NewFile => ({ name, kind: 'photo', whole: photo(n), small: pngOf(48, 30 + n), light: LIGHT, ...more });

const stops: (() => void)[] = [];
afterEach(() => { for (const stop of stops.splice(0)) stop(); });
const settle = async (): Promise<void> => { for (let turn = 0; turn < 12; turn += 1) await new Promise((done) => { setTimeout(done, 0); }); };

const tools = (urls = memoryUrls(), held: ReadonlySet<string> = new Set()) => ({
  urls, now: () => NOW, later: (fn: () => void) => { const timer = setTimeout(fn, 0); return () => clearTimeout(timer); },
  digest: async (bytes: Uint8Array) => new Uint8Array(createHash('sha256').update(bytes).digest()).buffer, random: (size: number) => new Uint8Array(randomBytes(size)), held: async () => held,
}) satisfies DemoTools;

/** The library of a browser with these in it, and the example house over it. */
async function open(...files: NewFile[]) {
  const browser = filesBrowser();
  const persist = vi.fn(async () => {});
  const under = createOwnFiles({ library: browser.tab().own, ...tools(), left: async () => null, persist, others: { tell: () => {}, on: () => () => {} } });
  stops.push(() => under.stop());
  for (const file of files) await under.add(file);
  await settle();
  return { ...await over(under), under, browser, persist };
}
async function over(under: FileSource, held?: ReadonlySet<string>) {
  const urls = memoryUrls();
  const demo = createDemoFiles(under, tools(urls, held));
  const told = vi.fn();
  demo.onChange(told);
  stops.push(() => demo.stop());
  await settle();
  return { demo, urls, told, find: createFileLookup(demo) };
}
const names = (files: FileSource): string[] => files.view().files.map(({ name }) => name);

describe('what this browser had', () => {
  test('is there, with its contents, its names of before and what was thrown away', async () => {
    const { under } = await open(given('meer', 1), given('strand', 2), given('oud', 3));
    await under.change([{ do: 'rename', name: 'meer', to: 'avondmeer' }, { do: 'remove', name: 'oud' }]);
    const { demo, urls, find } = await over(under);
    expect([demo.where, demo.demo, demo.why(), demo.mayChange(), names(demo), demo.view().trash.map(({ name }) => name)]).toEqual(['browser', true, null, true, ['avondmeer', 'strand'], ['oud']]);
    const file = find('asset:meer', 'photo')!;
    expect(file.info).toEqual(under.view().files[0]);
    expect([await file.bytes(), await file.bytes('small'), await file.light()]).toEqual([photo(1), pngOf(48, 31), LIGHT]);
    expect(file.address()).toBeNull();
    await settle();
    expect(await urls.seen(file.address())).toEqual({ type: 'image/jpeg', bytes: photo(1) });
  });

  test('comes in when it is known, and what was asked before waits for that', async () => {
    const under = fakeFiles([{ name: 'strand' }]);
    under.say({ why: 'wait' });
    const { demo, told } = await over(under);
    expect([demo.why(), demo.mayChange()]).toEqual(['wait', true]);
    const adding = demo.add(given('nieuw', 4));
    await settle();
    expect(names(demo)).toEqual([]);
    under.say({ why: null });
    await adding;
    await settle();
    expect([demo.why(), names(demo), told.mock.calls.length > 0]).toEqual([null, ['strand', 'nieuw'], true]);
  });

  test('is that of the house where the page is paired: there it may be changed as well', async () => {
    const under = fakeFiles([{ name: 'strand', from: 'package', noTile: true, colours: ['#93000a'], average: '#93000a' }, { name: 'weg', lost: 'key' }]);
    under.say({ where: 'door', mayChange: false });
    const { demo } = await over(under);
    expect(demo.view().files.map(({ name, lost, noTile }) => [name, lost, noTile])).toEqual([['strand', undefined, true], ['weg', 'missing', undefined]]);
    expect(await demo.change([{ do: 'remove', name: 'strand' }])).toBeNull();
    expect([names(demo), names(under), under.change.mock.calls]).toEqual([['weg'], ['strand', 'weg'], []]);
  });

  test.each<[string, () => FileSource]>([
    ['a page that has no files', createNoFiles], ['an app on the hub that is too old for them', () => { const old = fakeFiles([]); old.say({ why: 'update', where: 'door', mayChange: false }); return old; }],
  ])('can be nothing: %s has an empty library there, to try it all in', async (_what, under) => {
    const { demo } = await over(under());
    expect([demo.why(), demo.mayChange(), names(demo), demo.view().limit]).toEqual([null, true, [], { bytes: FILE_LIMITS.bytes, files: FILE_LIMITS.files }]);
    expect(await demo.add(given('strand', 2))).toMatchObject({ same: false, file: { name: 'strand' } });
    expect(names(demo)).toEqual(['strand']);
  });
});

describe('what is tried', () => {
  test('is only in the memory of this page: the browser keeps not one thing of it, and is asked for nothing', async () => {
    const { demo, under, browser, persist, urls, find } = await open(given('meer', 1), given('strand', 2));
    const [kept, view] = [structuredClone(browser.kept()), under.view()];
    persist.mockClear();
    expect(await demo.add(given('nieuw', 4))).toMatchObject({ same: false, file: { name: 'nieuw' } });
    expect(await demo.change([{ do: 'rename', name: 'meer', to: 'avondmeer' }, { do: 'remove', name: 'strand' }])).toBeNull();
    await settle();
    expect(names(demo)).toEqual(['avondmeer', 'nieuw']);
    // both what was there and what came in can be shown
    for (const [name, n] of [['meer', 1], ['nieuw', 4]] as const) {
      find(name, 'photo')!.address();
      await settle();
      expect(await urls.seen(find(name, 'photo')!.address())).toEqual({ type: 'image/jpeg', bytes: photo(n) });
    }
    expect([browser.kept(), under.view() === view, persist.mock.calls]).toEqual([kept, true, []]);
  });

  test('can be thrown away for good and put back, as in a library that is kept', async () => {
    const { demo, under } = await open(given('meer', 1), given('strand', 2));
    await demo.change([{ do: 'remove', name: 'meer' }, { do: 'remove', name: 'strand' }]);
    const [first, second] = demo.view().trash;
    await demo.change([{ do: 'restore', key: first!.key }, { do: 'forget', key: second!.key }]);
    await settle();
    expect([names(demo), demo.view().trash]).toEqual([['meer'], []]);
    expect([await demo.bytes(demo.view().files[0]!.id), await demo.bytes(second!.id)]).toEqual([photo(1), null]);
    expect(names(under)).toEqual(['meer', 'strand']);
  });

  test('keeps off the names that a widget of the example house still has, as in a library that is kept', async () => {
    const { under } = await open(given('meer', 1), given('strand', 2));
    const { demo } = await over(under, new Set(['meer']));
    await demo.change([{ do: 'remove', name: 'meer' }]);
    await demo.change([{ do: 'forget', key: demo.view().trash[0]!.key }]);
    expect(await demo.change([{ do: 'rename', name: 'strand', to: 'meer' }])).toEqual({ no: 'name' });
    expect(await demo.add(given('meer', 3))).toMatchObject({ file: { name: 'meer-2' } });
  });

  test('stays when the library itself becomes another one', async () => {
    const { demo, under } = await open(given('meer', 1));
    await demo.add(given('nieuw', 4));
    await under.add(given('later', 5));
    await settle();
    expect(names(demo)).toEqual(['meer', 'nieuw']);
  });

  test('is gone after leaving: no address, no contents, nobody who hears of it, and another visit begins with what is kept', async () => {
    const { demo, under, urls, told, find } = await open(given('meer', 1));
    await demo.add(given('nieuw', 4));
    find('nieuw', 'photo')!.address();
    find('meer', 'photo')!.address();
    await settle();
    expect(urls.there.size).toBe(2);
    const { id } = find('nieuw', 'photo')!.info;
    demo.stop();
    told.mockClear();
    await under.add(given('later', 5));
    await settle();
    expect([urls.there.size, await demo.bytes(id), told.mock.calls]).toEqual([0, null, []]);
    expect([names((await over(under)).demo), names(under)]).toEqual([['meer', 'later'], ['meer', 'later']]);
  });

  test('has an end too when a package was just being brought in: nothing goes on to take that back', async () => {
    const { demo, under } = await open(given('meer', 1));
    const icon = (name: string, d: string): Incoming => ({ name, kind: 'icon', bytes: new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${d}"/></svg>`), for: [] });
    const { drawing, stop } = fakeDrawing({ width: 24, height: 24 });
    stops.push(stop);
    const change = vi.fn(demo.change);
    // it is left as soon as the first of them is in, and so the window with the question goes
    const add: FileSource['add'] = async (file) => {
      const answer = await demo.add(file);
      demo.stop();
      gate.drop();
      return answer;
    };
    const gate = createIncoming({ ...demo, change, add }, { drawing, colours: async () => ({ colours: ['#c81e28'], average: '#aa1111' }), font: async () => {} });
    expect((await gate.look([icon('zon', 'M4 4h16v16H4z'), icon('maan', 'M5 5h15v15H5z')])).map(({ name, why }) => [name, why])).toEqual([['zon', null], ['maan', null]]);
    stop();
    vi.useFakeTimers();
    stops.push(() => { vi.useRealTimers(); });
    await gate.accept();
    await vi.advanceTimersByTimeAsync(5 * BACK_AGAIN_MS);
    expect([change.mock.calls, vi.getTimerCount(), names(demo), names(under)]).toEqual([[], 0, [], ['meer']]);
  });
});
