// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { FileSource } from '../../../src/files/source';
import { FILES_DB, openFileStore } from '../../../src/storage/file-store';
import { createLocalConfigStore } from '../../../src/storage/local-store';
import { createDefaultConfig } from '../../../src/storage/config';
import { browserFiles } from '../../../src/ui/app/browser-files';
import { pickedValue } from '../../../src/widgets/picked';
import { fakeIdb } from '../../helpers/fake-idb';
import { jpegOf } from '../../helpers/file-bytes';
import { fakeFiles } from '../../helpers/files';
import { board, hubLayout, overview, ownSection, tileLayout } from '../../helpers/layout';

// Which files a page has that the app on the hub did not serve, and what stays in its browser of a house it is not paired with.

const pages: FileSource[] = [];
afterEach(() => { for (const page of pages.splice(0)) page.stop(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const HUB = '5f2a00000000000000000c81';
const settled = () => new Promise((done) => { setTimeout(done, 20); });

function browser() {
  const { idb, state } = fakeIdb();
  vi.stubGlobal('indexedDB', idb);
  return { state, kept: () => Object.keys(state.kept(FILES_DB)) };
}

/** A page of this browser with only a key. */
function keyPage(): FileSource {
  const files = browserFiles({ storage: localStorage, homeyId: HUB });
  pages.push(files);
  return files;
}
const names = (files: FileSource): string[] => files.view().files.map(({ name }) => name);
const photo = (name: string, n = 0) => ({ name, kind: 'photo' as const, whole: jpegOf(100 + n, 100) });

test('a page that starts without a pairing leaves nothing of the house: it was taken away while the page was closed', async () => {
  const { kept } = browser();
  await openFileStore(localStorage).away.put(`${HUB}/list`, new Uint8Array(3));
  keyPage();
  await settled();
  expect(kept()).toEqual([]);
});

test('a browser that never had a file opens nothing, not even to clear it', async () => {
  const { state } = browser();
  keyPage();
  pages.push(browserFiles({ storage: localStorage, homeyId: null }));
  await settled();
  expect([state.opens, localStorage.length]).toEqual([0, 0]);
});

test('a paired page has the files of the house, and leaves those in this browser as they are', async () => {
  const { kept } = browser();
  await openFileStore(localStorage).away.put(`${HUB}/list`, new Uint8Array(3));
  const files = fakeFiles([]);
  expect(browserFiles({ synced: { files }, storage: localStorage, homeyId: HUB })).toBe(files);
  expect(browserFiles({ synced: {}, storage: localStorage, homeyId: HUB }).where).toBe('none');
  await settled();
  expect(kept()).toEqual([`${HUB}/list`]);
});

describe('a page with only a key', () => {
  test('has a library of its own in this browser, that is there again at the next start', async () => {
    const { kept } = browser();
    const files = keyPage();
    expect([files.where, files.why(), files.mayChange(), names(files)]).toEqual(['browser', null, true, []]);
    const answer = await files.add(photo('avondmeer'));
    if ('no' in answer) throw new Error(answer.no);
    expect(kept().sort()).toEqual([`${answer.file.id}/whole`, 'list']);
    const next = keyPage();
    expect(next.why()).toBe('wait');
    await settled();
    expect([next.why(), names(next), await next.bytes(answer.file.id)]).toEqual([null, ['avondmeer'], jpegOf(100, 100)]);
  });

  test('has none when it did not come over a safe connection: then nothing can tell contents apart', () => {
    const { state } = browser();
    vi.stubGlobal('crypto', { getRandomValues: () => { throw new Error('not needed'); } });
    expect([keyPage().where, state.opens]).toEqual(['none', 0]);
  });

  test('keeps it as it was while this browser is paired: a paired page never looks into it', async () => {
    const { state, kept } = browser();
    await keyPage().add(photo('avondmeer'));
    const before = [state.opens, kept()];
    const house = browserFiles({ synced: { files: fakeFiles([{ name: 'strand' }]) }, storage: localStorage, homeyId: HUB });
    await settled();
    expect([names(house), state.opens, kept()]).toEqual([['strand'], ...before]);
    const after = keyPage();
    await settled();
    expect(names(after)).toEqual(['avondmeer']);
  });

  test('a photo that was thrown away leaves its name to the widget it was chosen for: the next one with that name does not go there', async () => {
    browser();
    const tile = tileLayout({ kind: 'widget', id: 'w-1', widget: 'own:frame', settings: { photo: pickedValue('asset', 'asset:picture') }, size: 'single' });
    const config = { ...createDefaultConfig(), layouts: { [HUB]: hubLayout([overview(null), board('d-1', [ownSection('own:a', [tile])])]) } };
    const files = keyPage();
    await files.add(photo('picture'));
    await createLocalConfigStore(localStorage).save(config);
    expect(await files.change([{ do: 'remove', name: 'picture' }])).toBeNull();
    expect(await files.add(photo('picture', 1))).toMatchObject({ file: { name: 'picture-2' } });
    expect(await files.change([{ do: 'rename', name: 'picture-2', to: 'picture' }])).toEqual({ no: 'name' });
  });

  test('adds nothing when the browser says there is too little left, and asks it to keep what is added', async () => {
    browser();
    let quota = 1000;
    const persist = vi.fn(async () => true);
    vi.stubGlobal('navigator', { storage: { estimate: async () => ({ quota, usage: 10 }), persist } });
    const files = keyPage();
    expect(await files.add(photo('avondmeer'))).toEqual({ no: 'disk' });
    expect(persist).not.toHaveBeenCalled();
    quota = 1e9;
    await files.add(photo('avondmeer'));
    expect([names(files), persist.mock.calls.length]).toEqual([['avondmeer'], 1]);
  });

  test('and in a browser that says nothing of what is left only the most of the library counts', async () => {
    browser();
    for (const storage of [undefined, {}, { estimate: async () => ({}), persist: async () => { throw new Error('no'); } }, { estimate: async () => { throw new Error('no'); } }]) {
      vi.stubGlobal('navigator', { storage });
      expect(await keyPage().add(photo('avondmeer'))).toHaveProperty('file');
      localStorage.clear();
      browser();
    }
  });
});

describe('two pages of this browser', () => {
  test('hear of each other', async () => {
    browser();
    const [one, two] = [keyPage(), keyPage()];
    await one.add(photo('avondmeer'));
    await vi.waitFor(() => { expect(names(two)).toEqual(['avondmeer']); });
    // one that is closed does not
    two.stop();
    await one.add(photo('strand', 1));
    await settled();
    expect(names(two)).toEqual(['avondmeer']);
  });

  test.each([undefined, class { constructor() { throw new DOMException('no', 'SecurityError'); } }])('where a browser cannot tell them, they look again once they are in sight', async (channel) => {
    browser();
    vi.stubGlobal('BroadcastChannel', channel);
    const [one, two] = [keyPage(), keyPage()];
    await one.add(photo('avondmeer'));
    await settled();
    expect(names(two)).toEqual([]);
    const sight = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    await settled();
    expect(names(two)).toEqual([]);
    sight.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await settled();
    expect(names(two)).toEqual(['avondmeer']);
  });
});
