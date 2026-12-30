import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FILES_DB } from '../../../src/storage/file-store';
import { memoryDisk, openPageDisk, STORES_DB } from '../../../src/storage/page-disk';
import { forgetStores } from '../../../src/widgets/store-client';
import { parseWidgetFile, type WidgetFile } from '../../../src/widgets/widget-file';
import { DRAFTS_DB, MAX_DRAFTS, openDrafts, workOf } from '../../../src/widgets/workbench/drafts';
import { claimWork, fileOf, newWork, openWork, setCode, setFile, type Work } from '../../../src/widgets/workbench/work';
import { fakeIdb } from '../../helpers/fake-idb';

// What somebody made in the workbench stays in this browser, until they throw it away.

const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'card', name: { nl: 'Kaart' }, permissions: [], html: '<p>hoi</p>', css: '', js: 'Homey.ready();' });
if (!parsed.ok) throw new Error(parsed.field);
const widget: WidgetFile = parsed.widget;
const work = (js = 'const a = 1;'): Work => setCode(newWork(widget, [], 'nl'), 'js', js);

/** A browser with a database, and the page that opens it anew each time. */
function browser() {
  const { idb, state } = fakeIdb();
  return { state, idb, open: () => openDrafts(openPageDisk(DRAFTS_DB, idb)) };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: 1000 }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const later = (): void => { vi.setSystemTime(Date.now() + 1000); };

describe('what is kept', () => {
  test('is there again after the page was opened anew, exactly as it was', async () => {
    const b = browser();
    const made = [work(), setFile(work(), '{ "format": "expres'), openWork(widget, null), openWork(widget, 'other'), claimWork(openWork(widget, null), true)];
    const page = await b.open();
    for (const one of made) { expect(await page.keep(one)).toBe(true); later(); }
    const again = await b.open();
    expect(again.lasting).toBe(true);
    const list = await again.list();
    // the newest first
    expect(list.map(({ key }) => key)).toEqual(made.map(({ key }) => key).reverse());
    expect(list.map(({ changed }) => changed)).toEqual([5000, 4000, 3000, 2000, 1000]);
    expect(list.map(workOf).reverse()).toEqual(made);
    expect(fileOf(workOf(list[3]!))).toBe('{ "format": "expres');
  });

  test('of the same work is the last of it, and goes before the others', async () => {
    const page = await browser().open();
    const [first, second] = [work(), work()];
    await page.keep(first);
    later();
    await page.keep(second);
    later();
    const more = setCode(first, 'js', 'const b = 2;');
    expect(await page.keep(more)).toBe(true);
    expect((await page.list()).map(workOf)).toEqual([more, second]);
  });

  test('two changes right after each other end with the last', async () => {
    const b = browser();
    const page = await b.open();
    const first = work();
    const all = [1, 2, 3, 4].map((n) => setCode(first, 'js', `const a = ${n};`));
    expect(await Promise.all(all.map((one) => page.keep(one)))).toEqual([true, true, true, true]);
    expect((await (await b.open()).list()).map(workOf)).toEqual([all[3]]);
  });

  test('goes away one at a time', async () => {
    const b = browser();
    const page = await b.open();
    const [first, second] = [work(), work()];
    await page.keep(first);
    await page.keep(second);
    await page.remove(first.key);
    expect((await (await b.open()).list()).map(({ key }) => key)).toEqual([second.key]);
    await page.remove('nothing');
    expect(await page.list()).toHaveLength(1);
  });

  test('is thirty at the most: another one is not kept, and none goes for it', async () => {
    const b = browser();
    const page = await b.open();
    const made = Array.from({ length: MAX_DRAFTS }, () => work());
    for (const one of made) expect(await page.keep(one)).toBe(true);
    expect(MAX_DRAFTS).toBe(30);
    const more = work();
    for (const at of [page, await b.open()]) {
      expect(await at.keep(more)).toBe(false);
      expect(await at.list()).toHaveLength(30);
      // the ones that are there go on
      expect(await at.keep(setCode(made[0]!, 'js', 'go();'))).toBe(true);
    }
    await page.remove(made[1]!.key);
    expect(await page.keep(more)).toBe(true);
  });
});

describe('where little or nothing can be kept', () => {
  test('without a database it works until the page is opened anew, and says that it does not last', async () => {
    const { idb, state } = fakeIdb();
    state.refuses = 'open';
    for (const disk of [memoryDisk(), openPageDisk(DRAFTS_DB, idb)]) {
      const page = await openDrafts(disk);
      expect(page.lasting).toBe(false);
      const one = work();
      expect(await page.keep(one)).toBe(false);
      expect((await page.list()).map(workOf)).toEqual([one]);
      await page.remove(one.key);
      expect(await page.list()).toEqual([]);
    }
  });

  test('a browser that is full says no, and what was there before stays', async () => {
    const b = browser();
    const page = await b.open();
    const one = work();
    await page.keep(one);
    b.state.refuses = 'write';
    const more = setCode(one, 'js', 'const more = 1;');
    expect(await page.keep(more)).toBe(false);
    expect(page.lasting).toBe(false);
    // on this page the work goes on
    expect((await page.list()).map(workOf)).toEqual([more]);
    expect((await (await b.open()).list()).map(workOf)).toEqual([one]);
  });

  test('something wrong with it is never an error for the page', async () => {
    const b = browser();
    const page = await b.open();
    await page.keep(work());
    b.state.refuses = 'read';
    expect(await page.keep(work())).toBe(false);
    expect(await page.list()).toEqual([]);
    await expect(page.remove('x')).resolves.toBeUndefined();
    const again = await b.open();
    expect(await again.list()).toEqual([]);
    b.state.refuses = null;
    expect(await (await b.open()).list()).toHaveLength(1);
  });

  test('what is broken or of another kind is passed over, and stays where it is', async () => {
    const b = browser();
    const page = await b.open();
    const one = work();
    await page.keep(one);
    const good = b.state.kept(DRAFTS_DB)[`draft:${one.key}`] as Record<string, unknown>;
    const disk = openPageDisk(DRAFTS_DB, b.idb);
    const odd: Record<string, unknown> = {
      a: null, b: 'text', c: { ...good, key: 'c', version: 2 }, d: { ...good, key: 'other' }, e: { ...good, key: 'e', raw: { html: '', css: '' } }, f: { ...good, key: 'f', from: 'me' },
      g: { ...good, key: 'g', changed: 'now' }, h: { ...good, key: 'h', broken: 4 }, i: { ...good, key: 'i', ask: 'yes' },
    };
    for (const [key, value] of Object.entries(odd)) await disk.change(`draft:${key}`, () => value);
    await disk.change('later:x', () => ({ ...good }));
    const again = await b.open();
    expect((await again.list()).map(workOf)).toEqual([one]);
    expect(Object.keys(b.state.kept(DRAFTS_DB))).toHaveLength(11);
    // they do not take the place of what somebody makes
    for (let n = 1; n < MAX_DRAFTS; n += 1) expect(await again.keep(work())).toBe(true);
    expect(await again.keep(work())).toBe(false);
  });
});

test('the browser is asked once to keep it', async () => {
  const persist = vi.fn(async () => true);
  vi.stubGlobal('navigator', { storage: { persist } });
  const page = await browser().open();
  expect([await page.persist(), await page.persist()]).toEqual([true, true]);
  expect(persist).toHaveBeenCalledTimes(1);
});

test('it is a database of its own, and stays when the page forgets its house', async () => {
  const { idb, state } = fakeIdb();
  vi.stubGlobal('indexedDB', idb);
  const one = work();
  const page = await openDrafts();
  await page.keep(one);
  expect(DRAFTS_DB).toBe('expressive-home-drafts');
  expect([STORES_DB, FILES_DB]).not.toContain(DRAFTS_DB);
  expect([state.names(), Object.keys(state.kept(DRAFTS_DB))]).toEqual([[DRAFTS_DB], [`draft:${one.key}`]]);
  await forgetStores(openPageDisk(STORES_DB, idb), null);
  expect((await page.list()).map(workOf)).toEqual([one]);
});
