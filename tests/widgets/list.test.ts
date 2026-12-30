import { expect, test } from 'vitest';
import {
  addRow, between, clearDone, FRESH_MS, isFresh, joinRows, LIST_LIMITS, listView, moveRow, offeredWords, putBack, removeRow, renameRow, rowKey, tickRow, type ListRow, type ListView,
} from '../../src/widgets/list';
import { applyStoreOps, emptyStore, jsonOf, parseStoreOps, STORE_MAX, storeBytes, type Json, type StoreDoc, type StoreOp, type StoreResult, type StoreSight } from '../../src/widgets/stores';
import { deepFreeze } from '../helpers/layout';

const HOUR = 3_600_000;
const NOON = Date.UTC(2026, 5, 1, 12);

/** What a device sees of a store, as an answer of who keeps it gives it: whose a key is only as yes or no. */
const sightOf = (doc: StoreDoc, device = 'phone', ahead = 0): StoreSight => ({
  stand: 'ready', where: 'home', may: true, bytes: storeBytes(doc), waiting: 0, disk: false, readAt: 0, ahead,
  entries: new Map(Object.entries(doc.entries).map(([key, { value, rev, made, at, by }]) => [key, { value, rev, made, at, ...(by === device ? { own: true as const } : {}), waiting: false }])),
});

/** A list as the hub keeps it. */
class Kept {
  constructor(public doc: StoreDoc = emptyStore(), public now = NOON) {}
  view(device = 'phone'): ListView { return listView(deepFreeze(sightOf(this.doc, device))); }
  /** One request, which has to be one that the hub reads. */
  send(ops: readonly StoreOp[], by = 'phone'): StoreResult[] {
    expect(parseStoreOps(JSON.parse(JSON.stringify(ops)))).toEqual(ops);
    const { doc, results } = applyStoreOps(this.doc, ops, { now: this.now, by });
    this.doc = doc;
    return results;
  }
  add(text: string, by = 'phone'): string {
    this.now += 1000;
    const added = addRow(this.view(by), text)!;
    expect(new Set(this.send(added.ops, by))).toEqual(new Set(['ok']));
    return added.id;
  }
  /** The first of these stands on top. */
  static of(...texts: string[]): Kept {
    const list = new Kept();
    for (const text of [...texts].reverse()) list.add(text);
    return list;
  }
  row(text: string): ListRow {
    const view = this.view();
    return [...view.open, ...view.done].find((row) => row.text === text)!;
  }
  tick(...texts: string[]): void { for (const text of texts) this.send(tickRow(this.row(text), true)); }
  value(text: string): Json { return this.doc.entries[rowKey(this.row(text).id)]!.value; }
  open(): string[] { return texts(this.view().open); }
  done(): string[] { return texts(this.view().done); }
  words(): string[] { return this.view().words; }
}
const texts = (rows: readonly ListRow[]): string[] => rows.map(({ text }) => text);
const keysOf = (ops: readonly StoreOp[]): string[] => ops.map((op) => ('set' in op ? op.set : op.remove));
/** A list with these rows, as another device or a later version could have left it. */
function rawList(rows: Record<string, unknown>, words?: unknown): Kept {
  const { doc, results } = applyStoreOps(emptyStore(), [
    ...Object.entries(rows).map(([id, value]) => ({ set: rowKey(id), value: jsonOf(value)! })), ...(words === undefined ? [] : [{ set: 'words', value: jsonOf(words)! }]),
  ], { now: NOON });
  expect(results.filter((result) => result !== 'ok')).toEqual([]);
  return new Kept(doc);
}
/** A list of long lines that leaves exactly this many bytes for more of them, whatever the words take. */
function almostFull(room: number, words?: unknown): Kept {
  const rows: Record<string, { text: string; done: boolean; order: string }> = {};
  const left = (): number => rawList(rows).view().room - room;
  const long = (count: number, letters: number): void => { rows[`r${count}`] = { text: 'x'.repeat(letters), done: false, order: `${count.toString(36)}1` }; };
  let count = 100;
  for (; left() > 1500; count += 1) long(count, 700);
  long(count, 1);
  long(count, 1 + left());
  return rawList(rows, words);
}

test('a list without anything in it', () => {
  expect(new Kept().view()).toMatchObject({ open: [], done: [], words: [], full: false });
  expect(clearDone(new Kept().view())).toEqual({ ops: [], rows: [] });
});

test('a line that is added stands on top, also above what is ticked off', () => {
  const list = Kept.of('Melk', 'Brood');
  list.tick('Melk');
  const id = list.add('  Eieren\n uit   de\tschuur ');
  expect(list.open()).toEqual(['Eieren uit de schuur', 'Brood']);
  expect(list.view().open[0]).toMatchObject({ id, done: false, made: list.now, at: list.now, own: true, waiting: false });
  // it takes its old place again
  list.send(tickRow(list.row('Melk'), false));
  expect(list.open()).toEqual(['Eieren uit de schuur', 'Melk', 'Brood']);
});

test('nothing typed adds nothing, and what is too long is cut off', () => {
  const list = new Kept();
  for (const nothing of ['', '   ', '\n\t']) expect(addRow(list.view(), nothing)).toBeNull();
  // letters, not halves of them
  list.add('🥚'.repeat(LIST_LIMITS.text + 5));
  expect(list.open()).toEqual(['🥚'.repeat(LIST_LIMITS.text)]);
});

test('every line gets a mark of its own', () => {
  const view = new Kept().view();
  const ids = Array.from({ length: 200 }, () => addRow(view, 'Melk')!.id);
  expect(new Set(ids).size).toBe(200);
  expect(ids.every((id) => /^[0-9a-f]{16}$/.test(id))).toBe(true);
});

test('ticking off and changing the text of a line is one key, and nothing where nothing changes', () => {
  const list = Kept.of('Melk', 'Brood');
  const milk = list.row('Melk');
  expect(tickRow(milk, true)).toEqual([{ set: rowKey(milk.id), value: { text: 'Melk', done: true, order: milk.order } }]);
  expect(tickRow(milk, false)).toEqual([]);
  expect(renameRow(list.view(), milk, ' Volle  melk ')).toEqual([{ set: rowKey(milk.id), value: { text: 'Volle melk', done: false, order: milk.order } }]);
  for (const same of ['Melk', ' Melk ', '', '   ']) expect(renameRow(list.view(), milk, same)).toEqual([]);
  expect(removeRow(milk)).toEqual([{ remove: rowKey(milk.id) }]);
});

test('moving a line changes one key, and says where it stands then', () => {
  const list = Kept.of('Melk', 'Brood', 'Kaas', 'Eieren');
  const move = (text: string, to: 'up' | 'down') => {
    const { id } = list.row(text);
    const moved = moveRow(list.view(), id, to);
    if (!moved) return null;
    expect(keysOf(moved.ops)).toEqual([rowKey(id)]);
    expect(list.send(moved.ops)).toEqual(['ok']);
    expect(list.view().open[moved.place - 1]!.id).toBe(id);
    return moved.place;
  };
  expect(move('Kaas', 'up')).toBe(2);
  expect(list.open()).toEqual(['Melk', 'Kaas', 'Brood', 'Eieren']);
  expect(move('Kaas', 'up')).toBe(1);
  expect(move('Kaas', 'up')).toBeNull();
  expect(move('Melk', 'down')).toBe(3);
  expect(move('Melk', 'down')).toBe(4);
  expect(move('Melk', 'down')).toBeNull();
  expect(list.open()).toEqual(['Kaas', 'Brood', 'Eieren', 'Melk']);
  expect(moveRow(list.view(), 'nobody', 'up')).toBeNull();
});

test('moving steps over the lines somebody sees: what is ticked off in between keeps its place', () => {
  const list = Kept.of('Melk', 'Brood', 'Kaas', 'Eieren');
  list.tick('Brood');
  const up = moveRow(list.view(), list.row('Kaas').id, 'up')!;
  expect(up.place).toBe(1);
  list.send(up.ops);
  expect(list.open()).toEqual(['Kaas', 'Melk', 'Eieren']);
  list.send(tickRow(list.row('Brood'), false));
  expect(list.open()).toEqual(['Kaas', 'Melk', 'Brood', 'Eieren']);
  // and among what is ticked off just the same
  list.tick('Melk', 'Eieren');
  const down = moveRow(list.view(), list.row('Melk').id, 'down')!;
  list.send(down.ops);
  expect([down.place, list.done()]).toEqual([2, ['Eieren', 'Melk']]);
});

test('a line comes directly beside the one it steps over, whatever is ticked off around it', () => {
  const list = rawList({
    a: { text: 'Eén', done: false, order: 'c' }, b: { text: 'Twee', done: true, order: 'k' }, c: { text: 'Drie', done: false, order: 'm' }, d: { text: 'Vier', done: false, order: 'r' },
  });
  list.send(moveRow(list.view(), 'd', 'up')!.ops);
  list.send(tickRow(list.row('Twee'), false));
  expect(list.open()).toEqual(['Eén', 'Twee', 'Vier', 'Drie']);
});

test('an order is no longer than it has to be', () => {
  expect([between(null, null), between('b', 'd'), between('b', 'c5'), between('b5', 'c')]).toEqual(['i', 'c', 'c', 'bk']);
  expect([between(null, 'c'), between(null, '1'), between(null, '05'), between('c', null), between('z', null)]).toEqual(['b', '0z', '04', 'd', 'z1']);
});

test('there is always room between two, a thousand times over', () => {
  const orders = (next: (low: string, high: string, made: string) => [string, string]): string[] => {
    let [low, high] = [between(null, null), between(between(null, null), null)];
    const made: string[] = [];
    for (let time = 0; time < 1000; time += 1) {
      const order = between(low, high);
      expect(low < order && order < high).toBe(true);
      made.push(order);
      [low, high] = next(low, high, order);
    }
    return made;
  };
  for (const made of [orders((low, _, order) => [low, order]), orders((_, high, order) => [order, high])]) {
    expect(new Set(made).size).toBe(1000);
    expect(made.every((order) => /^[0-9a-z]*[1-9a-z]$/.test(order))).toBe(true);
  }
  let side = false;
  orders((low, high, order) => { side = !side; return side ? [low, order] : [order, high]; });
});

test('before the first and after the last there is room too, and an order grows slowly there', () => {
  let [first, last] = [between(null, null), between(null, null)];
  for (let time = 0; time < 1000; time += 1) {
    const [above, below] = [between(null, first), between(last, null)];
    expect(above < first && last < below).toBe(true);
    [first, last] = [above, below];
  }
  expect(Math.max(first.length, last.length)).toBeLessThan(35);
});

test('two that are not in order never keep it busy for ever', () => {
  expect(between('b', 'b') > 'b').toBe(true);
  expect(between('c', 'b') > 'c').toBe(true);
});

/** Two lines at the end that change places over and over: every time a little closer to the one before them. */
function crowded(): Kept {
  const list = Kept.of('Melk', 'Brood', 'Kaas', 'Eieren');
  for (let turn = 0; ; turn += 1) {
    const { ops } = moveRow(list.view(), list.row(turn % 2 === 0 ? 'Eieren' : 'Kaas').id, 'up')!;
    if (ops.length > 1) return list;
    list.send(ops);
  }
}

test('once an order would become too long, every line gets a new one in one request', () => {
  const list = crowded();
  const before = list.open();
  expect(Math.max(...list.view().open.map(({ order }) => order.length))).toBeLessThanOrEqual(40);
  const last = list.view().open[3]!;
  const { ops, place } = moveRow(list.view(), last.id, 'up')!;
  expect(place).toBe(3);
  expect(keysOf(ops)).toHaveLength(4);
  expect(list.send(ops)).toEqual(['ok', 'ok', 'ok', 'ok']);
  expect(list.open()).toEqual([before[0], before[1], before[3], before[2]]);
  expect(list.view().open.every(({ order }) => order.length <= 3)).toBe(true);
});

test('a line that changed elsewhere meanwhile stays as it is there when every line gets a new order', () => {
  const list = crowded();
  const { ops } = moveRow(list.view(), list.view().open[3]!.id, 'up')!;
  list.tick('Melk');
  expect(list.send(ops).filter((result) => result === 'conflict')).toHaveLength(1);
  expect(list.done()).toEqual(['Melk']);
});

test('a line that is added to a crowded list gives every line a new order too', () => {
  const list = rawList({ a: { text: 'Melk', done: false, order: `${'0'.repeat(39)}1` }, b: { text: 'Brood', done: true, order: 'c' } });
  const { id, ops } = addRow(list.view(), 'Eieren')!;
  expect(keysOf(ops)).toEqual(['words', rowKey(id), rowKey('a'), rowKey('b')]);
  expect(new Set(list.send(ops))).toEqual(new Set(['ok']));
  expect([list.open(), list.done()]).toEqual([['Eieren', 'Melk'], ['Brood']]);
  expect(list.view().open.every(({ order }) => order.length <= 3)).toBe(true);
});

test('two devices that add at the same time give two lines, in the same order on each', () => {
  const list = Kept.of('Melk');
  const [phone, tablet] = [addRow(list.view('phone'), 'Eieren')!, addRow(list.view('tablet'), 'Kaas')!];
  list.now += 1000;
  list.send(phone.ops, 'phone');
  list.now += 1000;
  list.send(tablet.ops, 'tablet');
  expect(list.view().open[0]!.order).toBe(list.view().open[1]!.order);
  // what came last stands on top
  expect(texts(list.view('phone').open)).toEqual(['Kaas', 'Eieren', 'Melk']);
  expect(texts(list.view('tablet').open)).toEqual(['Kaas', 'Eieren', 'Melk']);
  // the words are one key, of which the last one stays: the next line that is added brings back what was lost
  expect(list.words()).toEqual(['Kaas', 'Melk']);
  list.add('Brood', 'tablet');
  expect(list.words()).toEqual(['Brood', 'Kaas', 'Eieren', 'Melk']);

  // whatever their marks are
  const later = rawList({ a: { text: 'Eén', done: false, order: 'c' } });
  later.now += 1000;
  later.send([{ set: rowKey('b'), value: { text: 'Twee', done: false, order: 'c' } }]);
  expect(later.open()).toEqual(['Twee', 'Eén']);

  // at the very same moment it is their mark that says it, however the hub gives them
  const rows = { a: { text: 'Eén', done: false, order: 'c' }, c: { text: 'Drie', done: false, order: 'c' }, b: { text: 'Twee', done: false, order: 'c' } };
  expect(rawList(rows).open()).toEqual(['Eén', 'Twee', 'Drie']);
  expect(rawList(Object.fromEntries(Object.entries(rows).reverse())).open()).toEqual(['Eén', 'Twee', 'Drie']);
});

test('between lines with the same order there is room as well, and only they get a new one', () => {
  const row = (text: string, order: string) => ({ text, done: false, order });
  const same = { a: row('Eén', 'c'), b: row('Twee', 'c'), c: row('Drie', 'c'), d: row('Vier', 'k'), e: row('Vijf', 'm') };
  const up = rawList(same);
  const moved = moveRow(up.view(), 'd', 'up')!;
  expect(moved.place).toBe(3);
  expect(keysOf(moved.ops)).toEqual([rowKey('d'), rowKey('c')]);
  up.send(moved.ops);
  expect(up.open()).toEqual(['Eén', 'Twee', 'Vier', 'Drie', 'Vijf']);

  const down = rawList(same);
  const first = moveRow(down.view(), 'a', 'down')!;
  expect(first.place).toBe(2);
  // the third was ticked off elsewhere meanwhile, and stays that way
  down.tick('Drie');
  expect(down.send(first.ops)).toEqual(['ok', 'conflict']);
  expect([down.open(), down.done()]).toEqual([['Twee', 'Eén', 'Vier', 'Vijf'], ['Drie']]);
});

test('whatever is added, moved, ticked off and taken away, the lines stand where somebody put them', () => {
  let seed = 7;
  const pick = (most: number): number => { seed = (seed * 48271) % 2147483647; return seed % most; };
  const list = new Kept();
  const model: string[] = [];
  for (let turn = 0; turn < 1500; turn += 1) {
    const at = pick(Math.max(model.length, 1));
    const what = pick(10);
    if (model.length < 4 || (what === 0 && model.length < 12)) {
      list.add(`line ${turn}`);
      model.unshift(`line ${turn}`);
    } else if (what === 1) {
      list.send(removeRow(list.row(model[at]!)));
      model.splice(at, 1);
    } else if (what === 2) {
      list.tick(model[at]!);
      list.send(tickRow(list.row(model[at]!), false));
    } else {
      const to = what < 7 ? 'up' : 'down';
      const moved = moveRow(list.view(), list.row(model[at]!).id, to);
      const next = at + (to === 'up' ? -1 : 1);
      expect(moved?.place).toBe(next < 0 || next >= model.length ? undefined : next + 1);
      if (!moved) continue;
      list.send(moved.ops);
      [model[at], model[next]] = [model[next]!, model[at]!];
    }
    expect(list.open()).toEqual(model);
  }
});

test('clearing takes away every line that is ticked off, each with its own revision, and all of it comes back in its place', () => {
  const list = Kept.of('Melk', 'Brood', 'Kaas', 'Eieren');
  list.tick('Kaas', 'Melk');
  const before = list.view();
  const { ops, rows } = clearDone(before);
  expect(texts(rows)).toEqual(['Melk', 'Kaas']);
  expect(ops).toEqual(rows.map(({ id, rev }) => ({ remove: rowKey(id), if: rev })));
  expect(new Set(rows.map(({ rev }) => rev)).size).toBe(2);
  expect(list.send(ops)).toEqual(['ok', 'ok']);
  expect([list.open(), list.done()]).toEqual([['Brood', 'Eieren'], []]);

  expect(list.send(putBack(list.view(), rows))).toEqual(['ok', 'ok']);
  expect([list.open(), list.done()]).toEqual([['Brood', 'Eieren'], ['Melk', 'Kaas']]);
  // twice is as good as once
  expect(list.send(putBack(list.view(), rows))).toEqual(['ok', 'ok']);
  list.send(tickRow(list.row('Melk'), false));
  list.send(tickRow(list.row('Kaas'), false));
  expect(list.open()).toEqual(['Melk', 'Brood', 'Kaas', 'Eieren']);
});

test('lines with the same order come back in their place too, one that was removed as well as all that was cleared', () => {
  const together = (): Kept => {
    const list = Kept.of('Melk');
    const [phone, tablet] = [addRow(list.view('phone'), 'Eieren')!, addRow(list.view('tablet'), 'Kaas')!];
    list.now += 1000;
    list.send(phone.ops, 'phone');
    list.now += 1000;
    list.send(tablet.ops, 'tablet');
    list.now += 1000;
    return list;
  };
  for (const text of ['Eieren', 'Kaas']) {
    const list = together();
    const row = list.row(text);
    list.send(removeRow(row));
    // also by a clock that was set back meanwhile
    list.now -= HOUR;
    // only the line itself, as there is room beside the one it shares its place with
    const ops = putBack(list.view(), [row]);
    expect(keysOf(ops)).toEqual([rowKey(row.id)]);
    expect(list.send(ops)).toEqual(['ok']);
    expect(list.open()).toEqual(['Kaas', 'Eieren', 'Melk']);
  }
  // the marks of the lines are random, and must not say it either
  for (let turn = 0; turn < 20; turn += 1) {
    const list = together();
    list.tick('Kaas', 'Eieren', 'Melk');
    const { ops, rows } = clearDone(list.view());
    list.send(ops);
    list.send(putBack(list.view(), rows));
    expect(list.done()).toEqual(['Kaas', 'Eieren', 'Melk']);
    // twice changes nothing more
    expect(list.send(putBack(list.view(), rows))).toEqual(['ok', 'ok', 'ok']);
    expect(list.done()).toEqual(['Kaas', 'Eieren', 'Melk']);
  }
});

test('a line comes back between two that share its order, and what stands below moves along unless it changed elsewhere', () => {
  const row = (text: string, done = false) => ({ text, done, order: 'c' });
  const start = (): [Kept, ListRow[]] => {
    const list = rawList({ a: row('Eén'), b: row('Twee', true), c: row('Drie'), d: { text: 'Vier', done: false, order: 'k' } });
    const { ops, rows } = clearDone(list.view());
    list.send(ops);
    return [list, rows];
  };
  const [list, rows] = start();
  list.now += 1000;
  const ops = putBack(list.view(), rows);
  expect(keysOf(ops)).toEqual([rowKey('b'), rowKey('c')]);
  expect(list.send(ops)).toEqual(['ok', 'ok']);
  list.send(tickRow(list.row('Twee'), false));
  expect(list.open()).toEqual(['Eén', 'Twee', 'Drie', 'Vier']);

  // one that never went away stays where it is
  const same = rawList({ a: row('Eén'), b: row('Twee'), c: row('Drie') });
  const { doc } = same;
  expect(same.send(putBack(same.view(), [same.row('Twee')]))).toEqual(['ok']);
  expect(same.doc).toBe(doc);

  const [other, taken] = start();
  const late = putBack(other.view(), taken);
  other.tick('Drie');
  expect(other.send(late)).toEqual(['ok', 'conflict']);
  expect(other.done()).toContain('Drie');
});

test('whatever is taken away from lines of which many share an order, undoing gives the same list again', () => {
  let seed = 11;
  const pick = (most: number): number => { seed = (seed * 48271) % 2147483647; return seed % most; };
  for (let turn = 0; turn < 300; turn += 1) {
    const list = new Kept();
    const count = 2 + pick(9);
    for (let at = 0; at < count; at += 1) {
      list.now += pick(2) * 1000;
      list.send([{ set: rowKey(`${pick(36).toString(36)}${at}`), value: { text: `line ${at}`, done: pick(2) === 0, order: 'chk'[pick(3)]! } }]);
    }
    const all = (): string[] => {
      const { open, done } = list.view();
      // opened again they stand in one group, which shows the place of every line
      const { doc } = applyStoreOps(list.doc, done.flatMap((row) => tickRow(row, false)), { now: list.now });
      expect(open.length + done.length).toBe(Object.keys(doc.entries).filter((key) => key !== 'words').length);
      return texts(listView(sightOf(doc)).open);
    };
    const before = all();
    const { ops, rows } = clearDone(list.view());
    list.send(ops);
    list.now += 1000;
    expect(new Set(list.send(putBack(list.view(), rows))).has('conflict')).toBe(false);
    expect(all()).toEqual(before);
  }
});

test('a line that was opened again elsewhere stays when somebody clears, also when that is undone', () => {
  const list = Kept.of('Melk', 'Brood', 'Kaas');
  list.tick('Melk', 'Brood');
  const { ops, rows } = clearDone(list.view());
  list.send(tickRow(list.row('Melk'), false), 'tablet');
  expect(list.send(ops)).toEqual(['conflict', 'ok']);
  expect([list.open(), list.done()]).toEqual([['Melk', 'Kaas'], []]);
  expect(list.send(putBack(list.view(), rows))).toEqual(['conflict', 'ok']);
  expect([list.open(), list.done()]).toEqual([['Melk', 'Kaas'], ['Brood']]);
});

test('new is what was made elsewhere, is open and is younger than ten minutes', () => {
  const list = Kept.of('Melk', 'Brood');
  const made = list.now + 1000;
  list.add('Eieren', 'tablet');
  const eggs = (device = 'phone'): ListRow => [...list.view(device).open, ...list.view(device).done].find(({ text }) => text === 'Eieren')!;
  expect([isFresh(eggs(), made), isFresh(eggs(), made + FRESH_MS - 1), isFresh(eggs(), made + FRESH_MS)]).toEqual([true, true, false]);
  // not on the device that made it, and nothing else is new
  expect(isFresh(eggs('tablet'), made)).toBe(false);
  expect(list.view().open.filter((row) => isFresh(row, made)).map(({ text }) => text)).toEqual(['Eieren']);

  list.now = made + HOUR;
  list.send(tickRow(eggs(), true), 'tablet');
  expect(isFresh(eggs(), list.now)).toBe(false);
  list.send(tickRow(eggs(), false), 'tablet');
  list.send(moveRow(list.view(), eggs().id, 'down')!.ops, 'tablet');
  expect(eggs().at).toBe(list.now);
  expect(isFresh(eggs(), list.now)).toBe(false);
});

test('ticked off is no longer new, also when it was only just made', () => {
  const list = Kept.of('Melk');
  list.add('Eieren', 'tablet');
  expect(isFresh(list.row('Eieren'), list.now)).toBe(true);
  list.tick('Eieren');
  expect(isFresh(list.row('Eieren'), list.now)).toBe(false);
});

test('a clock that is an hour wrong changes nothing', () => {
  const list = Kept.of('Melk');
  list.add('Eieren', 'tablet');
  for (const wrong of [0, HOUR, -HOUR]) {
    const device = list.now + wrong;
    const sight = sightOf(list.doc, 'phone', list.now - device);
    const fresh = (later: number) => listView(sight).open.filter((row) => isFresh(row, device + later + sight.ahead)).map(({ text }) => text);
    expect([fresh(0), fresh(FRESH_MS)]).toEqual([['Eieren'], []]);
  }
  // what was made while the clock of the hub itself was ahead does not stay new until then
  expect(isFresh(list.row('Eieren'), list.now - HOUR)).toBe(false);
  expect(isFresh(list.row('Eieren'), list.now - 2000)).toBe(true);
});

test('what was on the list before is offered: at most three, the last one first, never what is open now', () => {
  const list = Kept.of('Eieren', 'Eiersalade', 'Eierkoeken', 'Eiwit', 'Melk');
  expect(offeredWords(list.view(), 'ei')).toEqual([]);
  list.tick('Eiwit', 'Eierkoeken', 'Eiersalade', 'Melk');
  list.send(clearDone(list.view()).ops);
  expect(list.words()).toEqual(['Eieren', 'Eiersalade', 'Eierkoeken', 'Eiwit', 'Melk']);
  expect(offeredWords(list.view(), 'ei')).toEqual(['Eiersalade', 'Eierkoeken', 'Eiwit']);
  expect(offeredWords(list.view(), ' EIE')).toEqual(['Eiersalade', 'Eierkoeken']);
  list.send(removeRow(list.row('Eieren')));
  expect(offeredWords(list.view(), 'Ei')).toEqual(['Eieren', 'Eiersalade', 'Eierkoeken']);
  // what is there already in full needs no help
  expect(offeredWords(list.view(), 'eieren')).toEqual([]);
  for (const nothing of ['', '  ', 'x']) expect(offeredWords(list.view(), nothing)).toEqual([]);
  // what is only ticked off may be needed again
  list.add('eieren');
  expect(offeredWords(list.view(), 'eier')).toEqual(['Eiersalade', 'Eierkoeken']);
  list.tick('eieren');
  expect(offeredWords(list.view(), 'eier')).toEqual(['eieren', 'Eiersalade', 'Eierkoeken']);
});

test('a word is there once, whatever its capitals, as it was typed last', () => {
  const list = Kept.of('melk', 'Brood', 'MELK');
  expect(list.words()).toEqual(['melk', 'Brood']);
  expect(list.open()).toEqual(['melk', 'Brood', 'MELK']);
  // the same one again has nothing to say about the words
  expect(keysOf(addRow(list.view(), 'melk')!.ops)).toHaveLength(1);
  // one that is too long to offer is not kept, and is no part of it either
  list.add('x'.repeat(LIST_LIMITS.word + 1));
  expect(list.words()).toEqual(['melk', 'Brood']);
  list.add('x'.repeat(LIST_LIMITS.word));
  expect(list.words()).toHaveLength(3);
});

test('what was added on two devices at the same time is offered later, also when nothing was added since', () => {
  const list = Kept.of('Melk');
  const [phone, tablet] = [addRow(list.view('phone'), 'Eieren')!, addRow(list.view('tablet'), 'Kaas')!];
  list.send(phone.ops, 'phone');
  list.send(tablet.ops, 'tablet');
  list.tick('Eieren', 'Kaas');
  const { ops, rows } = clearDone(list.view());
  // what became of a line stands where the line does
  expect(ops.slice(0, 2)).toEqual(rows.map(({ id, rev }) => ({ remove: rowKey(id), if: rev })));
  expect(list.send(ops)).toEqual(['ok', 'ok', 'ok']);
  expect(offeredWords(list.view(), 'Eie')).toEqual(['Eieren']);
  expect(offeredWords(list.view(), 'Kaa')).toEqual(['Kaas']);
});

test('all that somebody added without a connection is among the words again, where it belongs', () => {
  const list = Kept.of('Kaas', 'Brood', 'Melk');
  const early = list.words();
  list.add('Appels');
  // it comes in one request, with the words as they were then, which another device had changed since
  list.now += 1000;
  list.send(['Rijst', 'Pasta', 'x'.repeat(LIST_LIMITS.word + 1)].map((text, at) => ({ set: rowKey(`w${at}`), value: { text, done: false, order: ['1', 'z1', 'z2'][at]! } })));
  expect(list.words()).toEqual(['Appels', ...early]);
  list.add('Eieren');
  expect(list.words()).toEqual(['Eieren', 'Rijst', 'Pasta', 'Appels', 'Kaas', 'Brood', 'Melk']);
  // also with one that is no word itself
  list.send([{ set: 'words', value: ['Eieren', 'Kaas', 'Melk'] }]);
  list.add('y'.repeat(LIST_LIMITS.word + 1));
  expect(list.words()).toEqual(['Eieren', 'Rijst', 'Pasta', 'Appels', 'Kaas', 'Brood', 'Melk']);
});

test('with more lines than there may be words, those of the last ones stay, and what was cleared a moment ago with them', () => {
  const list = new Kept();
  for (let count = 0; count < LIST_LIMITS.words + 20; count += 1) list.add(`line ${count}`);
  for (const text of ['Melk', 'Brood', 'Kaas']) {
    list.add(text);
    list.tick(text);
    const { ops } = clearDone(list.view());
    // nothing about the words: none of them was lost
    expect(ops).toHaveLength(1);
    list.send(ops);
  }
  const words = list.words();
  expect(words).toHaveLength(LIST_LIMITS.words);
  expect(words).toEqual(['Kaas', 'Brood', 'Melk', ...Array.from({ length: LIST_LIMITS.words - 3 }, (_, at) => `line ${LIST_LIMITS.words + 19 - at}`)]);
});

test('at most a hundred and fifty words, together under 8 kB; the oldest goes first', () => {
  const list = new Kept();
  for (let count = 0; count <= LIST_LIMITS.words; count += 1) {
    list.add(`word ${count}`);
    list.send(removeRow(list.row(`word ${count}`)));
  }
  expect(list.words()).toHaveLength(LIST_LIMITS.words);
  expect([list.words()[0], list.words().at(-1)]).toEqual(['word 150', 'word 1']);

  for (let count = 0; count < LIST_LIMITS.words; count += 1) {
    list.add(`${count} ${'漢'.repeat(30)}`);
    list.send(removeRow(list.view().open[0]!));
  }
  const size = new TextEncoder().encode(JSON.stringify(list.doc.entries['words']!.value)).length;
  expect(size).toBeLessThan(STORE_MAX.value);
  expect(size).toBeGreaterThan(STORE_MAX.value - 200);
  expect(list.words()[0]).toMatch(/^149 /);
});

test('three hundred lines is full', () => {
  const list = new Kept();
  for (let count = 0; count < LIST_LIMITS.rows; count += 1) {
    expect(list.view().full).toBe(false);
    list.add(`line ${count}`);
  }
  expect(list.view().full).toBe(true);
  expect(addRow(list.view(), 'Melk')).toBeNull();
  // what stands on top all the time does not make the orders long
  expect(Math.max(...list.view().open.map(({ order }) => order.length))).toBeLessThanOrEqual(10);
  // ticked off counts until it is cleared
  list.tick('line 7');
  expect(list.view().full).toBe(true);
  list.send(clearDone(list.view()).ops);
  expect(list.view().full).toBe(false);
  expect(addRow(list.view(), 'Melk')).not.toBeNull();
});

test('a list is full before the store is, and the words give way to a line first', () => {
  const list = new Kept();
  for (let count = 0; count < LIST_LIMITS.words; count += 1) {
    list.add(`${count} ${'w'.repeat(34)}`);
    list.send(removeRow(list.view().open[0]!));
  }
  let most = 0;
  let lines = 0;
  // too long to be a word, and every letter takes four bytes
  while (!list.view().full) {
    list.add(`${lines} ${'🥚'.repeat(LIST_LIMITS.text - 4)}`);
    most = Math.max(most, list.words().length);
    lines += 1;
  }
  expect(most).toBe(LIST_LIMITS.words);
  expect(list.words().length).toBeLessThan(LIST_LIMITS.words / 5);
  expect(lines).toBeLessThan(LIST_LIMITS.rows);
  expect(storeBytes(list.doc)).toBeGreaterThan(STORE_MAX.bytes - 3 * 1024);

  // what is on a full list can still be used
  const { open } = list.view();
  expect(list.send(open.flatMap((row) => tickRow(row, true)))).toEqual(open.map(() => 'ok'));
  expect(list.send(list.view().done.flatMap((row) => tickRow(row, false)))).toEqual(open.map(() => 'ok'));
  expect(list.send(moveRow(list.view(), open[1]!.id, 'up')!.ops)).toEqual(['ok']);
  expect(list.send(renameRow(list.view(), open[2]!, 'Melk'))).toEqual(['ok']);
});

test('the words take no room from a line, and are given up from the oldest on, no more of them than it needs', () => {
  const words = Array.from({ length: 80 }, (_, count) => `${count} ${'w'.repeat(34)}`);
  const list = almostFull(3400, words);
  expect(list.view()).toMatchObject({ full: false, room: 3400, words });
  list.add('Melk');
  const kept = list.words();
  expect(kept.length).toBeGreaterThan(10);
  expect(kept.length).toBeLessThan(75);
  expect(kept).toEqual(['Melk', ...words].slice(0, kept.length));
  // a kilobyte stays free, and one more word would not have fitted
  const free = STORE_MAX.bytes - storeBytes(list.doc);
  expect(free).toBeGreaterThanOrEqual(1024);
  expect(free).toBeLessThan(1024 + 50);
});

test('the words give way as well to a line that becomes longer: that is refused on a full list only', () => {
  const words = Array.from({ length: 110 }, (_, count) => `${count} ${'w'.repeat(34)}`);
  const list = almostFull(5800, words);
  for (const at of [1, 2, 3, 4, 5, 6]) list.add(`${at}`);
  // two bytes a letter: six of these are more than what is free
  const longer = 'é'.repeat(LIST_LIMITS.text);
  expect(STORE_MAX.bytes - storeBytes(list.doc)).toBeLessThan(6 * 400);
  let given = 0;
  for (const at of [1, 2, 3, 4, 5, 6]) {
    expect(list.view().full).toBe(false);
    const ops = renameRow(list.view(), list.row(`${at}`), longer);
    given = Math.max(given, ops.length);
    expect(new Set(list.send(ops))).toEqual(new Set(['ok']));
    // what is there can still be changed after it
    expect(STORE_MAX.bytes - storeBytes(list.doc)).toBeGreaterThanOrEqual(1024);
  }
  expect(texts(list.view().open).filter((text) => text === longer)).toHaveLength(6);
  // no more of them than it took, and the last ones stay
  expect(given).toBe(2);
  expect(list.words().length).toBeGreaterThan(10);
  expect(list.words()).toEqual(['6', '5', '4', '3', '2', '1', ...words].slice(0, list.words().length));
});

test('and to lines that come back, on a list that others went on with meanwhile', () => {
  const words = Array.from({ length: 80 }, (_, count) => `${count} ${'w'.repeat(34)}`);
  const list = almostFull(5000, words);
  const long = 'x'.repeat(LIST_LIMITS.text);
  for (const text of ['Eén', 'Twee', 'Drie']) {
    list.add(text);
    list.send(renameRow(list.view(), list.row(text), `${text}${long}`));
  }
  list.tick(...texts(list.view().open.slice(0, 3)));
  const { ops, rows } = clearDone(list.view());
  expect(rows).toHaveLength(3);
  list.send(ops);
  // the tablet had seen no more than the words as they were before
  list.send([{ set: 'words', value: words }], 'tablet');
  for (let count = 0; STORE_MAX.bytes - storeBytes(list.doc) > 400; count += 1) list.send([{ set: rowKey(`new${count}`), value: { text: 'x'.repeat(100), done: false, order: 'zz' } }], 'tablet');
  expect(list.view().full).toBe(false);
  expect(new Set(list.send(putBack(list.view(), rows)))).toEqual(new Set(['ok']));
  expect(list.done()).toEqual(texts(rows));
  expect(list.words()).toEqual(words.slice(0, list.words().length));
});

test('full is when a long line would leave no room to change what is there', () => {
  expect([almostFull(2048).view().full, almostFull(2047).view().full]).toEqual([false, true]);
  const egg = '🥚'.repeat(LIST_LIMITS.word);
  const list = almostFull(2048, [egg]);
  expect([list.words(), list.view().full]).toEqual([[egg], false]);
  // there is not even room for one word now
  list.add('🥚'.repeat(LIST_LIMITS.text));
  expect([list.words(), list.view().full]).toEqual([[], true]);
  expect(STORE_MAX.bytes - storeBytes(list.doc)).toBeGreaterThanOrEqual(1024);
  // something else in the place of the words is no room for lines
  expect(almostFull(2300, { later: 'x'.repeat(300) }).view()).toMatchObject({ words: [], full: true });
});

test('what is broken falls away without a fault', () => {
  const good = { text: 'Melk', done: false, order: 'i' };
  const list = rawList({
    good, none: null, text: 'Melk', list: [good], number: { ...good, text: 5 }, blank: { ...good, text: ' ' }, done: { ...good, done: 'yes' }, missing: { text: 'Melk', done: false },
    order: { ...good, order: 5 }, empty: { ...good, order: '' }, letters: { ...good, order: 'A-' }, zero: { ...good, order: 'i0' },
  }, ['Eieren', 5, null, '', 'eieren', 'x'.repeat(LIST_LIMITS.word + 1), ' ', 'Brood']);
  list.send([{ set: 'item:', value: good }, { set: 'other', value: good }, { set: 'xitem:a', value: good }]);
  expect(list.view().open).toEqual([{ id: 'good', ...good, rev: 1, made: NOON, at: NOON, own: false, waiting: false }]);
  expect(list.words()).toEqual(['Eieren', 'Brood']);
  for (const words of [null, 'Melk', { 0: 'Melk' }]) expect(rawList({ good }, words).words()).toEqual([]);
  // and adding goes on as always
  list.add('Kaas');
  expect(list.open()).toEqual(['Kaas', 'Melk']);
  expect(list.words()).toEqual(['Kaas', 'Melk', 'Eieren', 'Brood']);
});

test('what a later version keeps with a line stays, in its place', () => {
  const later = { shop: 'Market', text: 'Melk', done: false, order: 'i', count: 2 };
  const list = rawList({ milk: later, bread: { text: 'Brood', done: false, order: 'k' } });
  list.tick('Melk');
  expect(JSON.stringify(list.value('Melk'))).toBe(JSON.stringify({ ...later, done: true }));
  list.send(renameRow(list.view(), list.row('Melk'), 'Volle melk'));
  expect(JSON.stringify(list.value('Volle melk'))).toBe(JSON.stringify({ ...later, done: true, text: 'Volle melk' }));
  const { ops, rows } = clearDone(list.view());
  list.send(ops);
  list.send(putBack(list.view(), rows));
  list.send(tickRow(list.row('Volle melk'), false));
  expect(list.value('Volle melk')).toEqual({ ...later, text: 'Volle melk' });
  list.send(moveRow(list.view(), 'milk', 'down')!.ops);
  expect(list.value('Volle melk')).toMatchObject({ shop: 'Market', count: 2 });
  expect(list.open()).toEqual(['Brood', 'Volle melk']);
});

test('a line that waits on this device says so', () => {
  const list = Kept.of('Melk');
  const sight = sightOf(list.doc);
  const entries = new Map([...sight.entries].map(([key, entry]) => [key, { ...entry, waiting: true }]));
  expect(listView({ ...sight, entries }).open[0]!.waiting).toBe(true);
});

// ----- lines of another list -----

const everyRow = (list: Kept): ListRow[] => [...list.view().open, ...list.view().done].sort((a, b) => (a.order < b.order ? -1 : 1));

test('the lines of another list come below the ones that are here, in their order, each with its own mark', () => {
  const [here, other] = [Kept.of('Melk', 'Brood'), Kept.of('Kaas', 'Appels', 'Rijst')];
  other.send(tickRow(other.row('Appels'), true));
  const marks = new Map(everyRow(other).map(({ id, text }) => [text, id]));
  expect(new Set(here.send(joinRows(here.view(), [other.view()])!))).toEqual(new Set(['ok']));
  expect(texts(everyRow(here))).toEqual(['Melk', 'Brood', 'Kaas', 'Appels', 'Rijst']);
  expect([texts(here.view().open), texts(here.view().done)]).toEqual([['Melk', 'Brood', 'Kaas', 'Rijst'], ['Appels']]);
  for (const [text, id] of marks) expect(here.row(text).id).toBe(id);
});

test('two lists at once: the second one below the first', () => {
  const here = Kept.of('Melk');
  here.send(joinRows(here.view(), [Kept.of('Kaas', 'Rijst').view(), Kept.of('Verf', 'Kwast').view()])!);
  expect(texts(everyRow(here))).toEqual(['Melk', 'Kaas', 'Rijst', 'Verf', 'Kwast']);
});

test('what is here already stays as it is, so that sending once more changes nothing', () => {
  const [here, other] = [Kept.of('Melk'), Kept.of('Kaas', 'Rijst')];
  const ops = joinRows(here.view(), [other.view()])!;
  here.send(ops);
  here.send(tickRow(here.row('Kaas'), true));
  expect(joinRows(here.view(), [other.view()])).toEqual([]);
  const before = here.doc;
  // and what was sent already, by a page that did not hear so
  here.send(ops.filter((op) => 'set' in op && op.set !== 'words'));
  expect(here.doc).toEqual(before);
});

test('the words of both are there once each, those of here first', () => {
  const [here, other] = [Kept.of('Melk', 'Brood'), Kept.of('melk', 'Kaas')];
  other.send([{ set: 'words', value: ['melk', 'Kaas', 'Thee'] }]);
  here.send(joinRows(here.view(), [other.view()])!);
  expect(here.view().words).toEqual(['Melk', 'Brood', 'Kaas', 'Thee']);
});

test('a list without lines hands over its words only', () => {
  const here = Kept.of('Melk');
  const ops = joinRows(here.view(), [{ open: [], done: [], words: ['Thee'], full: false, room: STORE_MAX.bytes }])!;
  expect(ops).toEqual([{ set: 'words', value: ['Melk', 'Thee'] }]);
});

test('more lines than a list may have, or than there is room for: nothing at all', () => {
  const many = (count: number, text: (n: number) => string): Kept => {
    const list = new Kept();
    list.doc = applyStoreOps(emptyStore(), Array.from({ length: count }, (_, n) => ({ set: rowKey(`${text(n).slice(0, 8)}${n}`), value: { text: text(n), done: false, order: `${String.fromCharCode(98 + Math.floor(n / 25))}${String.fromCharCode(98 + (n % 25))}` } })), { now: NOON }).doc;
    return list;
  };
  const [half, more] = [many(150, (n) => `Regel ${n}`), many(151, (n) => `Andere ${n}`)];
  expect(joinRows(half.view(), [more.view()])).toBeNull();
  expect(joinRows(more.view(), [many(149, (n) => `Nieuw ${n}`).view()])).toHaveLength(150);
  const [long, also] = [many(170, (n) => `${n} ${'é'.repeat(100)}`), many(120, (n) => `x${n} ${'é'.repeat(100)}`)];
  expect(joinRows(long.view(), [also.view()])).toBeNull();
  // on its own each of them fits, also where there was nothing yet
  const fresh = new Kept();
  expect(new Set(fresh.send(joinRows(fresh.view(), [long.view()])!))).toEqual(new Set(['ok']));
  expect(fresh.view().open).toHaveLength(170);
});

test('in a list that has nothing yet every line stands exactly as it did', () => {
  const [fresh, other] = [new Kept(), Kept.of('Kaas', 'Rijst')];
  const before = everyRow(other).map(({ id, text, order }) => [id, text, order]);
  fresh.send(joinRows(fresh.view(), [other.view()])!);
  expect(everyRow(fresh).map(({ id, text, order }) => [id, text, order])).toEqual(before);
});
