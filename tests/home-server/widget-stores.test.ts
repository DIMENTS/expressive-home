import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { STORE_LIMITS } from '../../src/files/limits';
import { createUserdata, type UserdataPath } from '../../src/home-server/userdata';
import {
  createWidgetStores, HOUSE_WRITES, STORE_KEPT_MS, STORE_WRITE_MS, UNSAVED_MOST, type StoreAsker, type StoreIndex, type WidgetStoresDeps,
} from '../../src/home-server/widget-stores';
import { readStoreDoc, STORE_MAX, type PlacedStore, type StoreAnswer, type StoreAsk, type StoreOp } from '../../src/widgets/stores';

// What widgets keep, on the hub: a disk in memory, and a clock that only goes when a test says so.

const NOON = Date.UTC(2026, 11, 2, 11, 0);
const DAY = 86_400_000;
const MINUTE = 60_000;
const idOf = (n: number): string => n.toString(16).padStart(32, '0');
const LIST = idOf(1);
const NOTES = idOf(2);

const phone: StoreAsker = { device: 'device-of-the-phone', away: false };
const tablet: StoreAsker = { device: 'device-of-the-tablet', away: false };
const outside: StoreAsker = { device: 'device-of-the-phone', away: true };

type Rights = { store: boolean; away: boolean };

beforeEach(() => { vi.useFakeTimers({ now: NOON }); });
afterEach(() => { vi.useRealTimers(); });
/** The app stops just like that: whatever it was going to do, it does not any more. */
function cutOff(): void {
  const now = Date.now();
  vi.clearAllTimers();
  // that put the clock back too
  vi.setSystemTime(now);
}
const after = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);

/** The folder on the hub, which can refuse to write, lose its key and not be read for a moment. */
function memoryDisk() {
  const files = new Map<string, { text: string; at: number }>();
  const state = {
    files, there: true, refuses: false, keyLost: false,
    /** So many times it says that it holds nothing. */
    blind: 0,
    /** What was written, and when, also when it was refused. */
    writes: [] as { id: string; at: number }[],
    waits: null as Promise<void> | null,
    usage: (): unknown => null,
  };
  const nameOf = (path: UserdataPath): string => path.slice('stores/'.length);
  const disk: WidgetStoresDeps['disk'] = {
    ready: async () => state.there,
    read: async (path) => { const file = files.get(nameOf(path)); return file && !state.keyLost && state.blind === 0 ? Buffer.from(file.text) : null; },
    write: async (path, bytes) => {
      state.writes.push({ id: nameOf(path), at: Date.now() });
      const text = Buffer.from(bytes).toString();
      await state.waits;
      if (state.refuses) return 'disk';
      files.set(nameOf(path), { text, at: Date.now() });
      return 'ok';
    },
    remove: async (path) => { if (!state.refuses) files.delete(nameOf(path)); },
    names: async (group) => {
      if (group !== 'stores') return [];
      if (state.blind > 0) { state.blind -= 1; return []; }
      return [...files].map(([name, { at }]) => ({ name, at }));
    },
    counts: (group, usage) => { if (group === 'stores') state.usage = usage; },
  };
  return { state, disk };
}

/** A house with a list and a widget with notes on its dashboards; `start` starts the app on the hub once more. */
function house() {
  const { state, disk } = memoryDisk();
  const kept = { index: undefined as unknown, saves: 0 };
  const placed: PlacedStore[] = [{ id: LIST, widget: 'list', title: 'Groceries', boards: 2 }, { id: NOTES, widget: 'own:notes', title: '', boards: 1 }];
  const rights: Record<string, Rights> = { list: { store: true, away: true }, 'own:notes': { store: true, away: false } };
  const log = vi.fn();
  let boots = 0;
  const start = async (more: Partial<WidgetStoresDeps> = {}) => {
    cutOff();
    const stores = createWidgetStores({
      load: () => kept.index, save: (index) => { kept.index = structuredClone(index); kept.saves += 1; }, boot: `boot${boots += 1}`,
      disk, placed: () => placed, rights: (widget) => rights[widget] ?? { store: false, away: false },
      now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>), log, ...more,
    });
    await after(5000);
    expect(await stores.ready).toBe(state.there);
    return stores;
  };
  const index = (): StoreIndex => kept.index as StoreIndex;
  return { disk: state, kept, index, placed, rights, log, start };
}
type Stores = Awaited<ReturnType<ReturnType<typeof house>['start']>>;
type Whole = Extract<StoreAnswer, { mark: string }>;

const list: StoreAsk = { id: LIST, widget: 'list' };
const notes: StoreAsk = { id: NOTES, widget: 'own:notes' };
const set = (key: string, value: unknown = 1, seen?: number): StoreOp => ({ set: key, value: value as never, ...(seen === undefined ? {} : { if: seen }) });
const good = (answer: StoreAnswer): Whole => { if ('error' in answer) throw new Error(`Not read: ${answer.error}`); return answer; };
const read = (stores: Stores, ask: StoreAsk = list, who = phone): Whole => good(stores.read(ask, who));
const write = (stores: Stores, ops: StoreOp[], ask: StoreAsk = list, who = phone): Whole => good(stores.write(ask, ops, who));
const valuesOf = ({ entries }: Whole): Record<string, unknown> => Object.fromEntries(Object.entries(entries).map(([key, { value }]) => [key, value]));
const revOf = ({ mark }: Whole): number => Number(mark.split(':')[1]);
const infoOf = (stores: Stores, id = LIST) => stores.infos().find((info) => info.id === id);

describe('who may read and write', () => {
  test('a store on a dashboard is empty until somebody writes in it, and leaves nothing behind until then', async () => {
    const { start, disk, kept } = house();
    const stores = await start();
    expect(read(stores)).toMatchObject({ id: LIST, whole: true, entries: {}, gone: [], may: true, now: Date.now() });
    expect(read(stores)).not.toHaveProperty('results');
    await after(DAY);
    expect([stores.infos(), disk.files.size, kept.saves]).toEqual([[], 0, 0]);
    // to take away what is not there makes nothing either
    expect(write(stores, [{ remove: 'milk' }]).results).toEqual(['ok']);
    expect(write(stores, []).results).toEqual([]);
    await after(DAY);
    expect([stores.infos(), disk.files.size, kept.saves]).toEqual([[], 0, 0]);
  });

  test('only a store that is on a dashboard, for a widget that may keep something', async () => {
    const { start, placed, rights } = house();
    const stores = await start();
    write(stores, [set('milk')]);
    write(stores, [set('note')], notes);
    const none = { id: LIST, error: 'none' };
    placed.splice(0, 1);
    expect([stores.read(list, phone), stores.write(list, [set('milk', 2)], phone)]).toEqual([none, none]);
    placed.push({ id: LIST, widget: 'list', title: '', boards: 1 });
    expect(valuesOf(read(stores))).toEqual({ milk: 1 });
    rights['own:notes'] = { store: false, away: false };
    expect([stores.read(notes, phone), stores.write(notes, [], phone)]).toEqual([{ id: NOTES, error: 'none' }, { id: NOTES, error: 'none' }]);
    expect(stores.read({ id: idOf(9), widget: 'list' }, phone)).toEqual({ id: idOf(9), error: 'none' });
  });

  test('another widget that names the same store gets nothing of it, also when it is on a dashboard with it', async () => {
    const { start, placed } = house();
    const stores = await start();
    const other: StoreAsk = { id: LIST, widget: 'own:notes' };
    expect(stores.read(other, phone)).toEqual({ id: LIST, error: 'none' });
    write(stores, [set('milk')]);
    placed.unshift({ id: LIST, widget: 'own:notes', title: 'Mine', boards: 1 });
    expect([stores.read(other, phone), stores.write(other, [set('milk', 2)], phone)]).toEqual([{ id: LIST, error: 'none' }, { id: LIST, error: 'none' }]);
    expect(valuesOf(read(stores))).toEqual({ milk: 1 });
    expect(infoOf(stores)).toMatchObject({ widget: 'list', name: 'Groceries', boards: 2 });
  });

  test('at home every device may write; from outside only where that is on, for a widget that may', async () => {
    const { start, rights } = house();
    const stores = await start();
    // a list begins with it on, any other widget with it off, whatever that may
    rights['own:notes'] = { store: true, away: true };
    expect([read(stores, list, outside).may, read(stores, notes, outside).may]).toEqual([true, false]);
    expect([read(stores).may, read(stores, notes).may]).toEqual([true, true]);
    expect(write(stores, [set('milk')], list, outside).results).toEqual(['ok']);
    write(stores, [set('note')], notes);
    expect([infoOf(stores)?.away, infoOf(stores, NOTES)?.away]).toEqual([true, false]);

    // what may not is not done, and says so without what became of each change
    const refused = write(stores, [set('note', 2)], notes, outside);
    expect([refused.may, 'results' in refused, valuesOf(refused)]).toEqual([false, false, { note: 1 }]);
    expect(stores.manage({ away: NOTES, widget: 'own:notes', on: true })).toBe('ok');
    expect(write(stores, [set('note', 2)], notes, outside)).toMatchObject({ may: true, results: ['ok'] });
    // the switch says nothing for a widget that may not any more
    rights['own:notes'] = { store: true, away: false };
    expect([read(stores, notes, outside).may, 'results' in write(stores, [set('note', 3)], notes, outside)]).toEqual([false, false]);
    expect(stores.manage({ away: LIST, widget: 'list', on: false })).toBe('ok');
    expect('results' in write(stores, [set('milk', 2)], list, outside)).toBe(false);
    expect(read(stores).may).toBe(true);
  });

  test('a device hears only whether it made something itself, never which device did', async () => {
    const { start } = house();
    const stores = await start();
    write(stores, [set('milk')], list, phone);
    write(stores, [set('bread')], list, tablet);
    write(stores, [set('milk', 2)], list, tablet);
    const own = (answer: Whole) => Object.fromEntries(Object.entries(answer.entries).map(([key, entry]) => [key, entry.own]));
    expect(own(read(stores, list, phone))).toEqual({ milk: true, bread: undefined });
    expect(own(read(stores, list, tablet))).toEqual({ milk: undefined, bread: true });
    const said = JSON.stringify([read(stores), read(stores, list, tablet), write(stores, [set('eggs')]), stores.infos()]);
    expect(said).not.toContain('device-of');
    expect(said).not.toContain('"by"');
  });
});

describe('reading what changed since', () => {
  test('only what changed and what was taken away, and nothing when nothing did', async () => {
    const { start } = house();
    const stores = await start();
    const { mark } = write(stores, [set('milk'), set('bread'), set('eggs')]);
    expect(read(stores, { ...list, mark })).toMatchObject({ mark, whole: false, entries: {}, gone: [] });
    write(stores, [set('milk', 2)], list, tablet);
    write(stores, [{ remove: 'bread' }], list, tablet);
    const since = read(stores, { ...list, mark });
    expect([since.whole, valuesOf(since), since.gone]).toEqual([false, { milk: 2 }, ['bread']]);
    // what comes back is not gone
    write(stores, [set('bread', 3)], list, tablet);
    const back = read(stores, { ...list, mark });
    expect([valuesOf(back), back.gone]).toEqual([{ milk: 2, bread: 3 }, []]);
    // who writes hears at once what others did
    const wrote = write(stores, [set('eggs', 9)], { ...list, mark: since.mark });
    expect([wrote.whole, valuesOf(wrote), wrote.gone]).toEqual([false, { bread: 3, eggs: 9 }, []]);
  });

  test('a mark of an earlier start, of longer ago than is known, or no mark at all gives everything', async () => {
    const { start } = house();
    const first = await start();
    const old = write(first, [set('milk'), set('bread')]).mark;
    await first.close();
    const stores = await start();
    const { mark } = read(stores);
    for (const strange of [undefined, old, '', 'x', `${mark}0`, `other${mark}`, mark.replace(':', ''), `${mark.split(':')[0]}:-1`]) {
      const all = read(stores, { ...list, ...(strange === undefined ? {} : { mark: strange }) });
      expect([strange, all.whole, valuesOf(all), all.gone]).toEqual([strange, true, { milk: 1, bread: 1 }, []]);
    }
    // so many that were taken away are known, and not one more
    write(stores, Array.from({ length: 400 }, (_, n) => set(`a${n}`)));
    const before = read(stores).mark;
    write(stores, [{ remove: 'bread' }]);
    const between = read(stores).mark;
    write(stores, Array.from({ length: 400 }, (_, n) => ({ remove: `a${n}` })));
    write(stores, Array.from({ length: 100 }, (_, n) => set(`b${n}`)));
    write(stores, Array.from({ length: 99 }, (_, n) => ({ remove: `b${n}` })));
    expect(read(stores, { ...list, mark: before })).toMatchObject({ whole: false });
    expect(read(stores, { ...list, mark: before }).gone).toHaveLength(STORE_MAX.keys);
    write(stores, [{ remove: 'b99' }]);
    expect([read(stores, { ...list, mark: before }).whole, read(stores, { ...list, mark: between }).whole]).toEqual([true, false]);
  });
});

describe('what is on the disk', () => {
  test('a store is written once in two seconds at most, with everything that came in between', async () => {
    const { start, disk } = house();
    const stores = await start();
    write(stores, [set('first')]);
    await after(0);
    expect(disk.writes).toHaveLength(1);
    for (let n = 0; n < 50; n += 1) { write(stores, [set(`k${n}`)]); await after(100); }
    await after(STORE_WRITE_MS);
    const times = disk.writes.map(({ at }) => at);
    expect(times.length).toBeLessThanOrEqual(5);
    for (const [n, at] of times.slice(1).entries()) expect(at - times[n]!).toBeGreaterThanOrEqual(STORE_WRITE_MS);
    expect(Object.keys(readStoreDoc(JSON.parse(disk.files.get(LIST)!.text))!.entries)).toHaveLength(51);
    // nothing changed: nothing to write
    write(stores, [set('first')]);
    read(stores);
    await after(DAY);
    expect(disk.writes).toHaveLength(times.length);
  });

  test('sixty changes in a minute of two devices take thirty writes at most, and all of them are kept', async () => {
    const { start, disk } = house();
    const stores = await start();
    write(stores, [set('row', 0)]);
    await after(MINUTE);
    disk.writes.length = 0;
    const from = Date.now();
    for (let n = 1; n <= 60; n += 1) { expect(write(stores, [set(`row${n % 7}`, n)], list, n % 2 ? phone : tablet).results).toEqual(['ok']); await after(1000); }
    expect(disk.writes.filter(({ at }) => at - from < MINUTE).length).toBeLessThanOrEqual(HOUSE_WRITES);
    await after(STORE_WRITE_MS);
    expect(valuesOf(read(await start()))).toEqual({ row: 0, row0: 56, row1: 57, row2: 58, row3: 59, row4: 60, row5: 54, row6: 55 });
  });

  test('the whole house writes thirty files a minute, and nothing is forgotten for that', async () => {
    const { start, disk, placed } = house();
    const stores = await start();
    const many = Array.from({ length: 45 }, (_, n) => idOf(100 + n));
    placed.push(...many.map((id) => ({ id, widget: 'list', title: '', boards: 1 })));
    for (const id of many) write(stores, [set('milk')], { id, widget: 'list' });
    for (let n = 0; n < 200; n += 1) {
      for (const id of many) write(stores, [set('milk', n)], { id, widget: 'list' });
      await after(1000);
    }
    const times = disk.writes.map(({ at }) => at);
    for (const at of times) expect(times.filter((other) => other >= at && other < at + MINUTE).length).toBeLessThanOrEqual(HOUSE_WRITES);
    // each had its turn
    for (const id of many) {
      const own = disk.writes.filter((write) => write.id === id).map(({ at }) => at);
      for (const [n, at] of [...own, Date.now()].slice(1).entries()) {
        expect(at - own[n]!).toBeGreaterThanOrEqual(STORE_WRITE_MS);
        expect(at - own[n]!).toBeLessThanOrEqual(2 * MINUTE + STORE_WRITE_MS);
      }
    }
    await after(3 * MINUTE);
    const again = await start();
    for (const id of many) expect(valuesOf(read(again, { id, widget: 'list' }))).toEqual({ milk: 199 });
  });

  test('a clock that is put back does not keep anything from being written', async () => {
    const { start, disk } = house();
    const stores = await start();
    write(stores, [set('milk')]);
    await after(0);
    write(stores, [set('milk', 2)]);
    vi.setSystemTime(Date.now() - DAY);
    await after(STORE_WRITE_MS);
    expect(disk.writes).toHaveLength(2);
  });

  test('the list of stores says how far each is on the disk, and what somebody waits for is written at once', async () => {
    const { start, disk } = house();
    const stores = await start();
    const first = write(stores, [set('milk')]);
    await after(0);
    expect(infoOf(stores)!.saved).toBe(first.mark);
    const second = write(stores, [set('bread')]);
    await after(STORE_WRITE_MS / 2);
    expect([infoOf(stores)!.saved, disk.writes.length]).toEqual([first.mark, 1]);
    // also when something else waited for its turn already
    const third = write(stores, [set('eggs')], { ...list, soon: true });
    await after(0);
    expect([infoOf(stores)!.saved, disk.writes.length, revOf(third) > revOf(second)]).toEqual([third.mark, 2, true]);
    await after(MINUTE);
    expect(disk.writes).toHaveLength(2);

    disk.refuses = true;
    write(stores, [set('tea')], { ...list, soon: true });
    await after(MINUTE);
    expect(infoOf(stores)).toMatchObject({ saved: third.mark, disk: true });
    // another start says so of itself, and has what was on the disk
    const again = await start();
    expect(infoOf(again)!.saved).toBe(read(again).mark);
    expect(valuesOf(read(again))).toEqual({ milk: 1, bread: 1, eggs: 1 });
  });

  test('closing writes everything that waits, whatever the limit of the house, and takes nothing more', async () => {
    const { start, disk, placed } = house();
    const stores = await start();
    const many = Array.from({ length: 40 }, (_, n) => idOf(100 + n));
    placed.push(...many.map((id) => ({ id, widget: 'list', title: '', boards: 1 })));
    for (const id of many) write(stores, [set('milk')], { id, widget: 'list' });
    await after(0);
    expect(disk.files.size).toBeLessThanOrEqual(HOUSE_WRITES);
    write(stores, [set('milk', 2)], { id: many[0]!, widget: 'list' });
    await stores.close();
    expect(disk.files.size).toBe(many.length);
    expect(stores.write({ id: many[0]!, widget: 'list' }, [set('milk', 3)], phone)).toEqual({ id: many[0], error: 'none' });
    await after(DAY);
    const again = await start();
    expect(many.map((id) => valuesOf(read(again, { id, widget: 'list' }))['milk'])).toEqual([2, ...Array.from({ length: 39 }, () => 1)]);
  });

  test('closing waits for what is being written, and writes what came after that began', async () => {
    const { start, disk } = house();
    const stores = await start();
    let go = (): void => {};
    disk.waits = new Promise((done) => { go = done; });
    write(stores, [set('milk')]);
    write(stores, [set('bread')]);
    const closing = stores.close();
    go();
    await closing;
    expect(disk.writes).toHaveLength(2);
    expect(valuesOf(read(await start()))).toEqual({ milk: 1, bread: 1 });
  });

  test('ticking off a hundred things saves the index not once; the name, the switch and taking away do', async () => {
    const { start, kept, index, placed } = house();
    const stores = await start();
    write(stores, [set('milk')]);
    await after(0);
    expect([kept.saves, index()]).toEqual([1, { version: 1, stores: { [LIST]: { widget: 'list', name: 'Groceries', away: true } } }]);
    for (let n = 0; n < 100; n += 1) { write(stores, [set(`k${n % 9}`, n)]); await after(700); }
    stores.layoutsChanged();
    stores.widgetsChanged();
    expect(kept.saves).toBe(1);
    placed[0]!.title = 'Shopping';
    stores.layoutsChanged();
    expect([kept.saves, index().stores[LIST]!.name, infoOf(stores)?.name]).toEqual([2, 'Shopping', 'Shopping']);
    // without a title, or off the dashboards, it is still known by the last one
    placed[0]!.title = '';
    stores.layoutsChanged();
    placed.splice(0, 1);
    stores.layoutsChanged();
    expect([kept.saves, infoOf(stores)]).toMatchObject([2, { name: 'Shopping', boards: 0 }]);
    stores.manage({ away: LIST, widget: 'list', on: false });
    stores.manage({ away: LIST, widget: 'list', on: false });
    stores.manage({ remove: LIST });
    expect([kept.saves, index().stores[LIST]]).toEqual([4, { widget: 'list', name: 'Shopping', away: false, removed: Date.now() }]);
  });
});

describe('a new start', () => {
  test('gives everything back, and every revision is higher than any that was given before', async () => {
    const { start } = house();
    let stores = await start();
    const seen: number[] = [];
    let all = stores.revision();
    for (let round = 0; round < 4; round += 1) {
      for (let n = 0; n < 5; n += 1) seen.push(revOf(write(stores, [set(`k${round}`, n)])));
      // the first time it was written, the other times it stopped just before
      await after(round === 0 ? STORE_WRITE_MS : STORE_WRITE_MS - 1);
      expect(stores.revision()).toBeGreaterThan(all);
      all = stores.revision();
      stores = await start();
      expect(stores.revision()).toBeGreaterThan(all);
      expect(revOf(read(stores))).toBeGreaterThan(Math.max(...seen));
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(valuesOf(read(stores))).toEqual({ k0: 4 });
    expect(infoOf(stores)).toMatchObject({ changed: NOON + 5000 + STORE_WRITE_MS, bytes: 5 });
  });

  test('the file comes first and then the index: one that was cut off in between has its line again', async () => {
    const { start, disk, kept, index } = house();
    const stores = await start({ save: () => { throw new Error('cut off'); } });
    write(stores, [set('milk')]);
    await after(0);
    expect([disk.files.size, kept.index]).toEqual([1, undefined]);
    // it goes on without
    expect(write(stores, [set('milk', 2)]).results).toEqual(['ok']);
    const again = await start();
    expect(index().stores).toEqual({ [LIST]: { widget: 'list', name: 'Groceries', away: true } });
    expect(valuesOf(read(again))).toEqual({ milk: 1 });
  });

  test('a new store that cannot be written is not in the index', async () => {
    const { start, disk, kept } = house();
    disk.refuses = true;
    const stores = await start();
    write(stores, [set('milk')]);
    stores.manage({ away: NOTES, widget: 'own:notes', on: false });
    await after(MINUTE / 2);
    expect(kept.saves).toBe(0);
    expect(valuesOf(read(stores))).toEqual({ milk: 1 });
    disk.refuses = false;
    await after(MINUTE);
    expect(Object.keys((kept.index as StoreIndex).stores)).toEqual([LIST, NOTES]);
  });

  test('a file that the index does not name gets its line back as soon as a widget on a dashboard asks for it', async () => {
    const { start, disk, kept, placed } = house();
    const stores = await start();
    write(stores, [set('milk')]);
    write(stores, [set('note')], notes);
    await after(0);
    kept.index = undefined;
    placed.splice(0, 1);
    const again = await start();
    // the one whose tile is there; the other stays as it is, and is in nobody's list
    expect(valuesOf(read(again, notes))).toEqual({ note: 1 });
    expect([again.infos().map(({ id }) => id), disk.files.size]).toEqual([[NOTES], 2]);
    expect(disk.usage()).toEqual({ bytes: 14, files: 2 });
    placed.push({ id: LIST, widget: 'list', title: 'Back', boards: 1 });
    again.layoutsChanged();
    expect(infoOf(again)).toMatchObject({ name: 'Back', widget: 'list', bytes: 7 });
    expect(valuesOf(read(again))).toEqual({ milk: 1 });
    expect(Object.keys((kept.index as StoreIndex).stores).sort()).toEqual([LIST, NOTES]);
  });

  test('a file that nobody names stays seven days, and longer when the index says nothing or cannot be read in full', async () => {
    const { start, disk, kept, placed } = house();
    const stray = idOf(7);
    const sound = { version: 1, stores: { [LIST]: { widget: 'list', name: '', away: true } } };
    const left = async (index: unknown, days: number): Promise<boolean> => {
      cutOff();
      kept.index = index;
      const at = Date.now();
      for (const id of [LIST, stray]) disk.files.set(id, { text: JSON.stringify({ version: 1, rev: 1, entries: {} }), at });
      await after(days * DAY);
      await start();
      return disk.files.has(stray);
    };
    expect(await left(sound, 6)).toBe(true);
    expect(await left(sound, 8)).toBe(false);
    // a widget on a dashboard names it, and may not keep anything just now
    placed.push({ id: stray, widget: 'own:other', title: '', boards: 1 });
    expect(await left(sound, 400)).toBe(true);
    placed.pop();
    for (const doubt of [undefined, null, 'x', { version: 1 }, { version: 1, stores: [] }, { version: 1, stores: {} }, { version: 1, stores: { ...sound.stores, [stray]: { name: 'later' } } }]) {
      expect([doubt, await left(doubt, 400)]).toEqual([doubt, true]);
    }
  });

  test.each([
    ['a line that cannot be read', { version: 1, stores: { [LIST]: { widget: 'list', name: '', away: true }, [idOf(7)]: { name: 'later', kind: 2 } } }],
    ['no index at all', undefined],
    ['an index that names nothing', { version: 1, stores: {} }],
    ['an index that is something else', { version: 1, stores: ['x'] }],
  ])('after %s nothing goes, not at a later start either', async (_, lost) => {
    const { start, disk, kept, index, placed } = house();
    const [stray, other] = [idOf(7), idOf(8)];
    kept.index = lost;
    for (const id of [LIST, stray, other]) disk.files.set(id, { text: JSON.stringify({ version: 1, rev: 1, entries: { milk: { value: 1, rev: 1, made: 1, at: 1 } } }), at: Date.now() });
    await after(8 * DAY);
    let stores = await start();
    expect(Object.keys(index().stores)).toEqual([LIST]);
    for (let n = 0; n < 3; n += 1) {
      await after(9 * DAY);
      expect([...disk.files.keys()]).toEqual([LIST, stray, other]);
      const { saves } = kept;
      stores = await start();
      expect(kept.saves).toBe(saves);
    }
    // a line of a later version is there for that version
    if (lost && !Array.isArray(lost.stores) && stray in lost.stores) expect(JSON.stringify(index())).toContain(JSON.stringify(lost.stores[stray as never]));

    // a widget that asks for it has it back, and it is a store like any other from then on
    placed.push({ id: stray, widget: 'list', title: 'Back', boards: 1 });
    stores.layoutsChanged();
    expect(valuesOf(read(stores, { id: stray, widget: 'list' }))).toEqual({ milk: 1 });
    stores = await start();
    expect(infoOf(stores, stray)).toMatchObject({ name: 'Back', bytes: 7 });
    expect(Object.keys(index().stores).sort()).toEqual([LIST, stray]);
    // the other is still nobody's
    await after(9 * DAY);
    await start();
    expect(disk.files.has(other)).toBe(true);
  });

  test('a store of which the line cannot be read and the file is not there is missing, never an empty one', async () => {
    const { start, kept, index } = house();
    kept.index = { version: 1, stores: { [LIST]: { name: 'later' } } };
    const stores = await start();
    expect(stores.read(list, phone)).toEqual({ id: LIST, error: 'missing' });
    expect(write(stores, [set('milk')], { ...list, anew: true }).results).toEqual(['ok']);
    await after(0);
    expect(kept.index).toEqual({ version: 1, stores: { [LIST]: { widget: 'list', name: 'Groceries', away: true } } });
    expect(valuesOf(read(await start()))).toEqual({ milk: 1 });
    expect(index()).not.toHaveProperty('unread');
  });

  test('a broken index costs nothing that is still there: only what can be read of it counts', async () => {
    const { start, disk, kept, index } = house();
    const stores = await start();
    write(stores, [set('milk')]);
    write(stores, [set('note')], notes);
    await after(0);
    kept.index = { version: 1, stores: { [LIST]: { widget: 'list', name: 7, away: 'yes', removed: 'x', closed: 1 }, [NOTES]: { widget: 3 }, short: { widget: 'list', name: '', away: true } } };
    const again = await start();
    expect([valuesOf(read(again)), valuesOf(read(again, notes))]).toEqual([{ milk: 1 }, { note: 1 }]);
    expect(index().stores).toEqual({ [LIST]: { widget: 'list', name: 'Groceries', away: false }, [NOTES]: { widget: 'own:notes', name: '', away: false } });
    expect(disk.files.size).toBe(2);
  });

  test('an index that cannot be told now, or no folder to write in: no stores, and nothing is written', async () => {
    const { start, disk, kept } = house();
    const stores = createWidgetStores({
      load: () => { throw new Error('not now'); }, save: () => { kept.saves += 1; }, boot: 'x', disk: memoryDisk().disk, placed: () => [{ id: LIST, widget: 'list', title: '', boards: 1 }],
      rights: () => ({ store: true, away: true }), now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: () => {},
    });
    expect(await stores.ready).toBe(false);
    disk.there = false;
    for (const none of [stores, await start()]) {
      expect([none.read(list, phone), none.write(list, [set('milk')], phone)]).toEqual([{ id: LIST, error: 'none' }, { id: LIST, error: 'none' }]);
      expect([none.infos(), none.manage({ away: LIST, widget: 'list', on: false })]).toEqual([[], 'none']);
      none.layoutsChanged();
      none.widgetsChanged();
      await none.close();
    }
    expect([disk.writes, kept.saves]).toEqual([[], 0]);
  });
});

describe('contents that are gone or cannot be read', () => {
  /** A house whose list has milk on it, before something happens to the hub. */
  async function withMilk() {
    const all = house();
    const stores = await all.start();
    write(stores, [set('milk')]);
    await stores.close();
    return all;
  }

  test('without its file a store is missing, never an empty one, until somebody begins it again', async () => {
    const { start, disk } = await withMilk();
    disk.files.clear();
    const stores = await start();
    const missing = { id: LIST, error: 'missing' };
    expect([stores.read(list, phone), stores.write(list, [set('bread')], phone)]).toEqual([missing, missing]);
    expect(infoOf(stores)).toMatchObject({ missing: true, bytes: 0, changed: null, name: 'Groceries' });
    // who may not write there may not begin it again either
    stores.manage({ away: LIST, widget: 'list', on: false });
    expect(stores.write({ ...list, anew: true }, [set('bread')], outside)).toEqual(missing);

    const heard = vi.fn();
    stores.subscribe(heard);
    expect(write(stores, [], { ...list, anew: true })).toMatchObject({ whole: true, entries: {}, results: [] });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(infoOf(stores)).not.toHaveProperty('missing');
    await after(0);
    expect(disk.files.has(LIST)).toBe(true);
    expect(infoOf(await start())).toMatchObject({ bytes: 0, away: false });
  });

  test('two devices put back what they have: what is there by then stays, and to begin again twice does nothing', async () => {
    const { start, disk } = await withMilk();
    disk.files.clear();
    const stores = await start();
    expect(write(stores, [set('milk', 'phone', 0), set('eggs', 'phone', 0)], { ...list, anew: true }).results).toEqual(['ok', 'ok']);
    const second = write(stores, [set('milk', 'tablet', 0), set('tea', 'tablet', 0)], { ...list, anew: true }, tablet);
    expect([second.results, valuesOf(second)]).toEqual([['conflict', 'ok'], { milk: 'phone', eggs: 'phone', tea: 'tablet' }]);
    write(stores, [], { ...list, anew: true });
    expect(valuesOf(read(stores))).toEqual({ milk: 'phone', eggs: 'phone', tea: 'tablet' });
  });

  test('a folder that cannot be read for a moment is asked again before anything is called missing', async () => {
    const { start, disk } = await withMilk();
    const { at } = disk.files.get(LIST)!;
    disk.blind = 1;
    const stores = await start();
    expect([valuesOf(read(stores)), infoOf(stores)?.changed]).toEqual([{ milk: 1 }, at]);
  });

  test('a file that is there and cannot be read is never written over', async () => {
    const { start, disk } = await withMilk();
    disk.keyLost = true;
    let stores = await start();
    const unreadable = { id: LIST, error: 'unreadable' };
    const before = disk.files.get(LIST)!.text;
    expect([stores.read(list, phone), stores.write(list, [set('bread')], phone), stores.write({ ...list, anew: true }, [set('bread')], phone)]).toEqual([unreadable, unreadable, unreadable]);
    expect(infoOf(stores)).toMatchObject({ unreadable: true, bytes: 0 });
    await stores.close();
    expect(disk.files.get(LIST)!.text).toBe(before);
    disk.keyLost = false;
    stores = await start();
    expect(valuesOf(read(stores))).toEqual({ milk: 1 });
    for (const broken of ['', 'x', '{}', JSON.stringify({ version: 2, rev: 1, entries: {} })]) {
      disk.files.set(LIST, { text: broken, at: Date.now() });
      stores = await start();
      expect(stores.read(list, phone)).toEqual(unreadable);
      expect(stores.write(list, [set('bread')], phone)).toEqual(unreadable);
      await stores.close();
      expect(disk.files.get(LIST)!.text).toBe(broken);
    }
  });

  test('a hub that was put back: only the index, another key, or both as they were', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mh-'));
    let index: unknown;
    try {
      const keys = { key: undefined as unknown };
      const folder = (name: string, kept = keys) => createUserdata({ folder: join(root, name), load: () => kept.key, save: (key) => { kept.key = key; }, random: randomBytes });
      vi.useRealTimers();
      const on = async (disk: WidgetStoresDeps['disk']) => {
        const stores = createWidgetStores({
          load: () => index, save: (next) => { index = structuredClone(next); }, boot: 'real', disk, placed: () => [{ id: LIST, widget: 'list', title: '', boards: 1 }], rights: () => ({ store: true, away: true }),
          now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 10)), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
        });
        expect(await stores.ready).toBe(true);
        return stores;
      };
      const first = await on(folder('a'));
      write(first, [set('milk')]);
      await first.close();
      const seen = [];
      for (const disk of [folder('empty'), folder('a', { key: randomBytes(32).toString('base64') }), folder('a')]) {
        const stores = await on(disk);
        seen.push(stores.read(list, phone));
        await stores.close();
      }
      expect(seen).toMatchObject([{ error: 'missing' }, { error: 'unreadable' }, { entries: { milk: { value: 1 } } }]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('taking away and closing', () => {
  test('what is taken away says so, comes back whole, and is gone from the disk after seven days', async () => {
    const { start, disk, index } = house();
    const stores = await start();
    write(stores, [set('milk')]);
    await after(0);
    expect(stores.manage({ remove: LIST })).toBe('ok');
    const gone = { id: LIST, error: 'gone' };
    expect([stores.read(list, phone), stores.write({ ...list, anew: true }, [set('bread')], phone)]).toEqual([gone, gone]);
    expect(infoOf(stores)).toMatchObject({ removed: Date.now(), bytes: 7 });
    await after(6 * DAY);
    expect(stores.manage({ restore: LIST })).toBe('ok');
    expect(valuesOf(read(stores))).toEqual({ milk: 1 });
    expect(infoOf(stores)).not.toHaveProperty('removed');
    await after(30 * DAY);
    expect(valuesOf(read(stores))).toEqual({ milk: 1 });

    const heard = vi.fn();
    stores.manage({ remove: LIST });
    const at = Date.now();
    stores.subscribe(heard);
    await after(STORE_KEPT_MS - 1);
    expect(disk.files.has(LIST)).toBe(true);
    // taking it away a second time does not begin the days again
    stores.manage({ remove: LIST });
    expect(infoOf(stores)?.removed).toBe(at);
    await after(DAY + 1);
    expect([disk.files.has(LIST), index().stores, stores.infos(), stores.manage({ restore: LIST })]).toEqual([false, {}, [], 'none']);
    expect(heard).toHaveBeenCalledTimes(1);
    // its tile is that of a list nobody wrote in yet, also for who still knows the one of before
    expect(read(stores)).toMatchObject({ whole: true, entries: {} });
    expect(write(stores, [set('milk')]).results).toEqual(['ok']);
  });

  test('a page that knew the store of before hears that everything in it is gone', async () => {
    const { start } = house();
    const stores = await start();
    const { mark } = write(stores, [set('milk'), set('bread')]);
    stores.manage({ remove: LIST });
    await after(9 * DAY);
    expect(read(stores, { ...list, mark })).toMatchObject({ whole: true, entries: {} });
    write(stores, [set('tea')], list, tablet);
    const all = read(stores, { ...list, mark });
    expect([all.whole, valuesOf(all)]).toEqual([true, { tea: 1 }]);
    // and what it wanted to change then, it did not see here
    expect(write(stores, [set('tea', 2, revOf({ mark } as Whole))]).results).toEqual(['conflict']);
  });

  test('also when the app was off all that time', async () => {
    const { start, disk, index } = house();
    const stores = await start();
    write(stores, [set('milk')]);
    write(stores, [set('note')], notes);
    stores.manage({ remove: LIST });
    await stores.close();
    await after(STORE_KEPT_MS);
    const again = await start();
    expect([[...disk.files.keys()], Object.keys(index().stores), again.infos().map(({ id }) => id)]).toEqual([[NOTES], [NOTES], [NOTES]]);
  });

  test('a file that would not go is tried again, and never comes back by itself', async () => {
    const { start, disk, index } = house();
    const stores = await start();
    write(stores, [set('milk')]);
    await after(0);
    stores.manage({ remove: LIST });
    disk.refuses = true;
    await after(9 * DAY);
    expect([stores.read(list, phone), Object.keys(index().stores)]).toEqual([{ id: LIST, error: 'gone' }, [LIST]]);
    disk.refuses = false;
    await after(DAY);
    expect([disk.files.size, index().stores]).toEqual([0, {}]);
  });

  test('nothing goes by itself, not when its tile or its widget is gone either', async () => {
    const { start, disk, placed, rights } = house();
    const stores = await start();
    write(stores, [set('milk')]);
    write(stores, [set('note')], notes);
    placed.length = 0;
    delete rights['own:notes'];
    stores.layoutsChanged();
    stores.widgetsChanged();
    await after(400 * DAY);
    const again = await start();
    expect([disk.files.size, again.infos().map(({ id, boards }) => [id, boards])]).toEqual([2, [[LIST, 0], [NOTES, 0]]]);
    expect(again.infos(true)).toEqual([]);
  });

  test('closing closes every store of that widget, also one that was taken away, until somebody opens it', async () => {
    const { start, placed } = house();
    let stores = await start();
    const second: StoreAsk = { id: idOf(3), widget: 'own:notes' };
    placed.push({ id: second.id, widget: 'own:notes', title: 'Old', boards: 1 });
    for (const ask of [list, notes, second]) write(stores, [set('note')], ask);
    stores.manage({ remove: second.id });
    expect(stores.manage({ close: 'own:notes' })).toBe('ok');
    await after(0);
    for (const time of ['at once', 'after a new start']) {
      const none = [notes, second].map(({ id }) => ({ id, error: 'none' }));
      expect([time, stores.read(notes, phone), stores.read(second, phone)]).toEqual([time, ...none]);
      expect([stores.write(notes, [set('note', 2)], phone), stores.write({ ...second, anew: true }, [], phone)]).toEqual(none);
      expect(stores.infos().map(({ id, closed }) => [id, closed])).toEqual([[LIST, undefined], [NOTES, true], [second.id, true]]);
      expect(valuesOf(read(stores))).toEqual({ note: 1 });
      stores = await start();
      stores.layoutsChanged();
    }
    expect(stores.manage({ open: NOTES })).toBe('ok');
    expect(valuesOf(read(stores, notes))).toEqual({ note: 1 });
    stores.manage({ open: second.id });
    expect(stores.read(second, phone)).toEqual({ id: second.id, error: 'gone' });
    stores.manage({ restore: second.id });
    expect(valuesOf(read(stores, second))).toEqual({ note: 1 });
    // a widget without any store has none that is open
    expect(stores.manage({ close: 'own:other' })).toBe('ok');
  });

  test('closing also closes a store that the index lost and that no page asked for yet', async () => {
    const { start, kept, rights, index } = house();
    write(await start(), [set('note')], notes);
    await after(0);
    kept.index = undefined;
    rights['own:notes'] = { store: false, away: false };
    const stores = await start();
    rights['own:notes'] = { store: true, away: false };
    stores.manage({ close: 'own:notes' });
    expect([stores.read(notes, phone), index().stores[NOTES]]).toEqual([{ id: NOTES, error: 'none' }, { widget: 'own:notes', name: '', away: false, closed: true }]);
  });

  test('what is asked of a store that is not there, or of another widget, is not done', async () => {
    const { start, rights } = house();
    const stores = await start();
    const unknown = idOf(8);
    for (const op of [{ remove: LIST }, { restore: LIST }, { open: LIST }, { remove: unknown }, { away: unknown, widget: 'list', on: true }, { away: LIST, widget: 'own:notes', on: false }] as const) {
      expect([op, stores.manage(op)]).toEqual([op, 'none']);
    }
    write(stores, [set('milk')]);
    expect(stores.manage({ away: LIST, widget: 'own:notes', on: false })).toBe('none');
    expect(infoOf(stores)?.away).toBe(true);
    // on is only for a widget that may; off always
    rights['own:notes'] = { store: true, away: false };
    write(stores, [set('note')], notes);
    expect([stores.manage({ away: NOTES, widget: 'own:notes', on: true }), stores.manage({ away: NOTES, widget: 'own:notes', on: false })]).toEqual(['none', 'ok']);
  });

  test('the switch makes the store when nobody wrote in it yet', async () => {
    const { start, disk, index } = house();
    const stores = await start();
    expect(stores.manage({ away: LIST, widget: 'list', on: false })).toBe('ok');
    expect(read(stores, list, outside).may).toBe(false);
    await after(0);
    expect([disk.files.has(LIST), index().stores]).toEqual([true, { [LIST]: { widget: 'list', name: 'Groceries', away: false } }]);
    expect(infoOf(stores)).toMatchObject({ bytes: 0, changed: null, away: false });
  });

  test('a widget that may not change things from outside any more is switched off, and a later version does not switch it on', async () => {
    const { start, rights, index } = house();
    rights['own:notes'] = { store: true, away: true };
    const stores = await start();
    write(stores, [set('note')], notes);
    await after(0);
    stores.manage({ away: NOTES, widget: 'own:notes', on: true });
    stores.widgetsChanged();
    expect(infoOf(stores, NOTES)?.away).toBe(true);
    // the next version controls something too
    rights['own:notes'] = { store: true, away: false };
    stores.widgetsChanged();
    expect([infoOf(stores, NOTES)?.away, index().stores[NOTES]!.away]).toEqual([false, false]);
    rights['own:notes'] = { store: true, away: true };
    stores.widgetsChanged();
    expect([infoOf(stores, NOTES)?.away, read(stores, notes, outside).may]).toEqual([false, false]);
    expect(infoOf(await start(), NOTES)?.away).toBe(false);
  });

  test('a widget that changed while the app was off is looked at when it starts', async () => {
    const { start, rights } = house();
    rights['own:notes'] = { store: true, away: true };
    const stores = await start();
    write(stores, [set('note')], notes);
    stores.manage({ away: NOTES, widget: 'own:notes', on: true });
    await stores.close();
    rights['own:notes'] = { store: true, away: false };
    const again = await start();
    rights['own:notes'] = { store: true, away: true };
    expect(infoOf(again, NOTES)?.away).toBe(false);
  });
});

describe('how much there is', () => {
  test('fifty stores in a house; one that was taken away counts until it is really gone', async () => {
    const { start, disk, placed } = house();
    const stores = await start();
    const many = Array.from({ length: STORE_LIMITS.files + 1 }, (_, n) => idOf(100 + n));
    placed.push(...many.map((id) => ({ id, widget: 'list', title: '', boards: 1 })));
    const [last, asks] = [{ id: many.at(-1)!, widget: 'list' }, many.slice(0, -1).map((id) => ({ id, widget: 'list' }))];
    for (const ask of asks) expect(write(stores, [set('milk')], ask).results).toEqual(['ok']);
    expect(write(stores, [set('milk'), { remove: 'x' }], last)).toMatchObject({ results: ['house-full', 'ok'], entries: {} });
    expect(stores.manage({ away: last.id, widget: 'list', on: false })).toBe('none');
    expect(disk.usage()).toEqual({ bytes: 50 * 7, files: 50 });
    stores.manage({ remove: many[0]! });
    await after(6 * DAY);
    expect(write(stores, [set('milk')], last).results).toEqual(['house-full']);
    await after(2 * DAY);
    expect(write(stores, [set('milk')], last).results).toEqual(['ok']);
  });

  test('one megabyte in a house; what takes less room is always taken', async () => {
    const { start, disk, placed } = house();
    const stores = await start();
    const value = 'x'.repeat(8000);
    const full = Array.from({ length: 8 }, (_, n) => set(`k${n}`, value));
    const many = Array.from({ length: 17 }, (_, n) => ({ id: idOf(100 + n), widget: 'list' }));
    placed.push(...many.map((ask) => ({ ...ask, title: '', boards: 1 })));
    for (const ask of many.slice(0, 16)) expect(write(stores, full, ask).results).toEqual(full.map(() => 'ok'));
    const { bytes } = disk.usage() as { bytes: number };
    expect(bytes).toBeLessThanOrEqual(STORE_LIMITS.bytes);
    const results = write(stores, full, many[16]!).results!;
    expect([results.at(0), results.at(-1)]).toEqual(['ok', 'house-full']);
    expect((disk.usage() as { bytes: number }).bytes).toBeLessThanOrEqual(STORE_LIMITS.bytes);
    expect(write(stores, [set('k0', 'short')], many[0]).results).toEqual(['ok']);
    expect(write(stores, [set('k7', value)], many[16]).results).toEqual(['ok']);
  });
});

describe('without room on the disk', () => {
  test('nothing is taken any more after it could not be written, and it opens again when it could', async () => {
    const { start, disk } = house();
    const stores = await start();
    write(stores, [set('milk'), set('bread')]);
    await after(STORE_WRITE_MS);
    disk.refuses = true;
    // taken before anybody could know
    expect(write(stores, [set('milk', 2)]).results).toEqual(['ok']);
    expect(infoOf(stores)).not.toHaveProperty('disk');
    const heard = vi.fn();
    stores.subscribe(heard);
    await after(STORE_WRITE_MS);
    expect([heard.mock.calls.length, infoOf(stores)?.disk]).toEqual([1, true]);
    disk.writes.length = 0;
    for (let n = 0; n < 5 * 60; n += 1) {
      const answer = write(stores, [set('milk', 3 + n), { remove: 'bread' }]);
      expect([answer.results, valuesOf(answer)]).toEqual([['disk', 'disk'], { milk: 2, bread: 1 }]);
      await after(1000);
    }
    // once a minute is enough to find out
    expect(disk.writes).toHaveLength(5);
    disk.refuses = false;
    await after(MINUTE);
    expect([heard.mock.calls.length, 'disk' in infoOf(stores)!]).toEqual([2, false]);
    expect(write(stores, [set('milk', 9)]).results).toEqual(['ok']);
    await after(STORE_WRITE_MS);
    expect(valuesOf(read(await start()))).toEqual({ milk: 9, bread: 1 });
  });

  test('another store goes on until it could not be written itself', async () => {
    const { start, disk } = house();
    const stores = await start();
    write(stores, [set('milk')]);
    write(stores, [set('note')], notes);
    await after(STORE_WRITE_MS);
    disk.refuses = true;
    write(stores, [set('milk', 2)]);
    await after(STORE_WRITE_MS);
    disk.refuses = false;
    expect([write(stores, [set('milk', 3)]).results, write(stores, [set('note', 3)], notes).results]).toEqual([['disk'], ['ok']]);
  });

  test('what was changed while it was being written is not lost when that fails', async () => {
    const { start, disk } = house();
    const stores = await start();
    write(stores, [set('milk')]);
    await after(STORE_WRITE_MS);
    let go = (): void => {};
    disk.waits = new Promise((done) => { go = done; });
    write(stores, [set('milk', 2)]);
    await after(STORE_WRITE_MS);
    expect(write(stores, [set('milk', 3)]).results).toEqual(['ok']);
    disk.refuses = true;
    go();
    await after(0);
    expect(write(stores, [set('milk', 4)]).results).toEqual(['disk']);
    disk.refuses = false;
    await after(MINUTE);
    expect(valuesOf(read(await start()))).toEqual({ milk: 3 });
  });

  test.each([['all at once', 0], ['over a while', 40]])('no revision is ever given twice, however many changes come in: %s', async (_name, ms) => {
    const { start, disk } = house();
    let stores = await start();
    const seen = [revOf(write(stores, [set('milk', 'first')]))];
    await after(STORE_WRITE_MS);
    disk.refuses = true;
    const change = async (times: number): Promise<number> => {
      let taken = 0;
      for (let n = 0; n < times; n += 1) {
        const { results, mark } = write(stores, [set('milk', `${stores.revision()} ${n}`)]);
        if (results![0] === 'ok') { taken += 1; seen.push(revOf({ mark } as Whole)); } else expect(results).toEqual(['disk']);
        if (ms > 0) await after(ms);
      }
      return taken;
    };
    expect(await change(1500)).toBe(ms === 0 ? UNSAVED_MOST : STORE_WRITE_MS / ms);
    // the clock of the hub went wrong too: what is on the disk says enough
    vi.setSystemTime(NOON - 400 * DAY);
    disk.refuses = false;
    stores = await start();
    expect(await change(1500)).toBeGreaterThan(0);
    expect(new Set(seen).size).toBe(seen.length);
  });

  test('no revision is given twice either when it starts over and over with a clock that is behind', async () => {
    const { start, disk } = house();
    let stores = await start();
    const seen = [revOf(write(stores, [set('milk', 'first')]))];
    await after(STORE_WRITE_MS);
    vi.setSystemTime(NOON - 400 * DAY);
    for (let round = 0; round < 5; round += 1) {
      disk.refuses = round % 2 === 1;
      stores = await start();
      for (let n = 0; n < 10; n += 1) {
        const { results, mark } = write(stores, [set('milk', `${round} ${n}`)]);
        if (results![0] === 'ok') seen.push(revOf({ mark } as Whole));
      }
      await after(STORE_WRITE_MS - 1);
    }
    expect(seen.length).toBeGreaterThan(30);
    expect(new Set(seen).size).toBe(seen.length);
  });

  test('nor when it stops again before a house full of stores had its turn to be written', async () => {
    const { start, placed } = house();
    let stores = await start();
    const many = Array.from({ length: HOUSE_WRITES + 1 }, (_, n) => ({ id: idOf(100 + n), widget: 'list' }));
    placed.push(...many.map((ask) => ({ ...ask, title: '', boards: 1 })));
    for (const ask of many) write(stores, [set('milk', 'first')], ask);
    await after(2 * MINUTE);
    vi.setSystemTime(NOON - 400 * DAY);
    const seen: string[] = [];
    for (let round = 0; round < 3; round += 1) {
      stores = await start();
      for (const ask of many) {
        const { results, mark } = write(stores, [set('milk', `round ${round}`)], ask);
        if (results![0] === 'ok') seen.push(`${ask.id} ${revOf({ mark } as Whole)}`);
      }
    }
    expect(seen.length).toBeGreaterThan(HOUSE_WRITES);
    expect(new Set(seen).size).toBe(seen.length);
    await after(2 * MINUTE);
    expect(write(stores, [set('milk', 'last')], many.at(-1)).results).toEqual(['ok']);
  });

  test('a store that has to wait for its turn too long takes nothing more until it was written', async () => {
    const { start, placed } = house();
    const stores = await start();
    const many = Array.from({ length: HOUSE_WRITES }, (_, n) => ({ id: idOf(100 + n), widget: 'list' }));
    placed.push(...many.map((ask) => ({ ...ask, title: '', boards: 1 })));
    for (const ask of many) write(stores, [set('milk')], ask);
    await after(0);
    const results = Array.from({ length: UNSAVED_MOST + 5 }, (_, n) => write(stores, [set('milk', n)]).results![0]);
    expect([results.filter((result) => result === 'ok').length, results.at(-1)]).toEqual([UNSAVED_MOST, 'disk']);
    expect(infoOf(stores)?.disk).toBe(true);
    await after(MINUTE);
    expect([write(stores, [set('milk', 'more')]).results, 'disk' in infoOf(stores)!]).toEqual([['ok'], false]);
  });
});

test('who listens hears of every change in which store it was, and never of one that changed nothing', async () => {
  const { start } = house();
  const stores = await start();
  const heard: [string, number][] = [];
  const stop = stores.subscribe((id, revision) => { heard.push([id, revision]); });
  write(stores, [set('milk')]);
  write(stores, [set('milk')]);
  write(stores, [set('milk', 2, 1)]);
  read(stores);
  write(stores, [set('note')], notes);
  stores.manage({ away: LIST, widget: 'list', on: false });
  stores.manage({ away: LIST, widget: 'list', on: false });
  stores.manage({ remove: NOTES });
  expect(heard.map(([id]) => id)).toEqual([LIST, NOTES, LIST, NOTES]);
  expect(heard.map(([, revision]) => revision - heard[0]![1])).toEqual([0, 1, 2, 3]);
  expect(stores.revision()).toBe(heard.at(-1)![1]);
  stop();
  write(stores, [set('milk', 3)]);
  expect(heard).toHaveLength(4);
});
