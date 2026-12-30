import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { addFile, applyFileOps, expireTrash, goneNames, normalizeFilesDoc, parseFileOps, pointing, readFilesView, usageOf, viewOf } from '../../src/files';
import { FILE_LIMITS } from '../../src/files/limits';
import { createFileLookup } from '../../src/files/resolve';
import { createNoFiles } from '../../src/files/source';
import type { FileKind, FileOp, FilesDoc, FilesNo, SeenFile, StoredFile, TrashFile } from '../../src/files/types';

const away = vi.hoisted(() => ({ photos: 'whole' as 'whole' | 'small' }));
vi.mock('../../src/files/limits', async (original) => ({ ...await original<typeof import('../../src/files/limits')>(), get AWAY_PHOTOS() { return away.photos; } }));
beforeEach(() => { away.photos = 'whole'; });

const AT = '2026-02-03T04:05:06.000Z';
const DAY = 86_400_000;
const none: FilesDoc = { version: 1, revision: 0, files: [], trash: [] };
const TYPE: Record<FileKind, StoredFile['type']> = { photo: 'image/webp', font: 'font/woff2', icon: 'image/svg+xml' };
const hashOf = (text: string): string => createHash('sha256').update(text).digest('hex');
/** An id that is always the same for a number or a word. */
const idOf = (of: number | string): string => hashOf(String(of)).slice(0, 32);

let last = 0;
beforeEach(() => { last = 0; });
const key = (): string => { last += 1; return `key-${last}`; };

type Given = Omit<StoredFile, 'aliases'>;
/** What is offered: `contents` stands for the bytes; the same word is the same bytes. */
const given = (name: string, contents: string, more: Partial<Given> = {}): Given => ({
  id: idOf(`${name} ${contents} ${more.added ?? ''}`), name, kind: 'photo', type: TYPE[more.kind ?? 'photo'], bytes: 100, small: 10, light: true,
  added: AT, hash: hashOf(contents), seal: 'aaaaaaaa', by: 'laptop', from: 'house', ...more,
});
const stored = (name: string, contents = name, more: Partial<StoredFile> = {}): StoredFile => ({ ...given(name, contents, more), aliases: [], ...more });
const thrown = (name: string, contents = name, more: Partial<TrashFile> = {}): TrashFile => ({ ...stored(name, contents, more), key: `gone-${name}`, gone: AT, why: 'removed', ...more });
const docOf = (files: StoredFile[], trash: TrashFile[] = []): FilesDoc => ({ ...none, revision: 7, files, trash });

type Added = Exclude<ReturnType<typeof addFile>, { no: FilesNo }>;
/** The list after something was added, which has to work. */
function added(doc: FilesDoc, file: Given, how?: Parameters<typeof addFile>[4]): Added {
  const answer = addFile(doc, file, AT, key, how);
  if ('no' in answer) throw new Error(`Refused: ${answer.no}`);
  return answer;
}
/** The list after some changes, which have to work. */
function changed(doc: FilesDoc, ...ops: FileOp[]): FilesDoc {
  const answer = applyFileOps(doc, ops, AT, key);
  if ('no' in answer) throw new Error(`Refused: ${answer.no}`);
  return answer.doc;
}
const refused = (doc: FilesDoc, ...ops: FileOp[]) => applyFileOps(doc, ops, AT, key);
/** Of every file its names and what is behind them. */
const short = (doc: FilesDoc) => doc.files.map(({ name, aliases, id }) => [name, ...aliases, id]);
const shortTrash = (doc: FilesDoc) => doc.trash.map(({ name, why, id }) => [name, why, id]);

describe('adding', () => {
  test('puts a file in the list with its name, and the list has a new number', () => {
    const file = given('avondmeer', 'lake', { width: 1920, height: 1080, colours: ['#112233'], average: '#445566' });
    const { doc, file: line, same } = added(none, file);
    expect([line, same]).toEqual([{ ...file, aliases: [] }, false]);
    expect(doc).toEqual({ version: 1, revision: 1, files: [line], trash: [] });
    expect(none.files).toEqual([]);
  });

  test('the same contents under the same name is the file that is there: nothing changes', () => {
    const doc = docOf([stored('avondmeer', 'lake', { aliases: ['meer'] })]);
    for (const name of ['avondmeer', 'meer']) {
      const answer = added(doc, given(name, 'lake', { id: idOf(2) }));
      expect(answer).toEqual({ doc, file: doc.files[0], same: true });
      expect(answer.doc).toBe(doc);
    }
  });

  test('what a package brought and somebody of the house adds as well is of the house from then on; the other way round nothing changes', () => {
    const doc = docOf([stored('avondmeer', 'lake', { aliases: ['meer'], from: 'package' }), stored('strand', 'beach')]);
    for (const how of [{}, { replace: 'avondmeer' }]) {
      const { doc: next, file, same } = added(doc, given('avondmeer', 'lake', { id: idOf(2), by: 'phone' }), how);
      expect([file, same]).toEqual([{ ...doc.files[0], by: 'phone', from: 'house' }, true]);
      expect(next).toEqual({ ...doc, revision: 8, files: [file, doc.files[1]] });
    }
    expect(added(doc, given('avondmeer', 'lake', { id: idOf(2), from: 'package' })).doc).toBe(doc);
    expect(added(doc, given('strand', 'beach', { id: idOf(2), from: 'package' })).doc).toBe(doc);
  });

  test('other contents under a name that is taken get the next one that is free', () => {
    const doc = docOf([stored('avondmeer', 'lake', { aliases: ['meer'] }), stored('meer-2')]);
    expect(short(added(doc, given('avondmeer', 'beach', { id: idOf(2) })).doc).at(-1)).toEqual(['avondmeer-2', idOf(2)]);
    expect(short(added(doc, given('meer', 'beach', { id: idOf(2) })).doc).at(-1)).toEqual(['meer-3', idOf(2)]);
    expect(added(doc, given('meer', 'beach')).same).toBe(false);
  });

  test('the same file offered again under a name that another has is the one with a number that it became then', () => {
    let doc = docOf([stored('img', 'lake')]);
    const offered = ['beach', 'hills'].map((contents) => given('img', contents, { id: idOf(contents) }));
    for (const file of offered) doc = added(doc, file).doc;
    expect(short(doc).slice(1)).toEqual([['img-2', idOf('beach')], ['img-3', idOf('hills')]]);
    for (const [n, file] of offered.entries()) {
      const answer = added(doc, { ...file, id: idOf('again') });
      expect([answer.same, answer.file, answer.doc === doc]).toEqual([true, doc.files[n + 1], true]);
    }
    // also when it is called something else by now
    const later = changed(doc, { do: 'rename', name: 'img-3', to: 'heuvels' });
    expect(added(later, offered[1]!)).toEqual({ doc: later, file: later.files[2], same: true });
    // when nothing has that number any more it gets it anew, and of another kind it is something else
    expect(added(changed(later, { do: 'drop-alias', name: 'heuvels', alias: 'img-3' }), offered[1]!)).toMatchObject({ file: { name: 'img-3', id: idOf('hills') }, same: false });
    expect(added(doc, given('img', 'beach', { kind: 'icon' }))).toMatchObject({ file: { name: 'img-4', kind: 'icon' }, same: false });
  });

  test('the same contents under another name are two names with one id, and count once', () => {
    const doc = docOf([stored('avondmeer', 'lake', { bytes: 300, small: 20, seal: 'bbbbbbbb' })]);
    const { doc: next, file, same } = added(doc, given('strand', 'lake', { id: idOf(2), by: 'phone', from: 'package', added: '2026-05-05T00:00:00.000Z' }));
    expect(short(next)).toEqual([['avondmeer', doc.files[0]!.id], ['strand', doc.files[0]!.id]]);
    // what is known of the contents is that of the ones that are there; who brought it in is its own
    expect([file, same]).toEqual([{ ...doc.files[0], name: 'strand', by: 'phone', from: 'package', added: '2026-05-05T00:00:00.000Z' }, false]);
    expect(usageOf(next)).toEqual({ bytes: 320, files: 1 });
    expect(pointing(next)).toEqual(new Map([[doc.files[0]!.id, 2]]));
  });

  test('contents that are still there among what was thrown away are not kept twice', () => {
    const doc = docOf([], [thrown('avondmeer', 'lake')]);
    const { doc: next, file, same } = added(doc, given('avondmeer', 'lake', { id: idOf(2), by: 'phone' }));
    expect([file, shortTrash(next), same]).toEqual([{ ...stored('avondmeer', 'lake', { by: 'phone' }), id: doc.trash[0]!.id }, shortTrash(doc), false]);
    expect(Object.keys(file)).not.toContain('gone');
    expect([usageOf(next).files, pointing(next).get(doc.trash[0]!.id)]).toEqual([1, 2]);
  });

  test('a name of what was thrown away is still its own for as long as that can come back, but not for the very same contents', () => {
    const doc = docOf([stored('meer-2')], [thrown('meer', 'lake', { aliases: ['plas'] }), thrown('strand', 'beach', { why: 'replaced' })]);
    expect([...goneNames(doc, given('meer', 'hills'))].sort()).toEqual(['meer', 'plas', 'strand']);
    expect([...goneNames(doc, given('meer', 'lake'))]).toEqual(['strand']);
    expect([...goneNames(doc, given('meer', 'lake', { kind: 'icon' }))].sort()).toEqual(['meer', 'plas', 'strand']);
    expect(goneNames(docOf([stored('meer')]), given('meer', 'hills')).size).toBe(0);
  });

  test('contents that were thrown away twice under one name, once as what replaced others, get it back, and so do those others', () => {
    // the first was replaced by the second, and that one was thrown away
    const doc = docOf([], [thrown('image', 'lake', { key: 'gone-1', why: 'replaced' }), thrown('image', 'beach', { key: 'gone-2', aliases: ['plas'] })]);
    for (const contents of ['lake', 'beach']) {
      const not = goneNames(doc, given('image', contents));
      expect([contents, not.has('image')]).toEqual([contents, false]);
      expect(added(doc, given('image', contents), { not }).file.name).toBe('image');
    }
    // the other names of the one it is not stay with that
    expect([...goneNames(doc, given('image', 'lake'))]).toEqual(['plas']);
    expect([...goneNames(doc, given('image', 'hills'))].sort()).toEqual(['image', 'plas']);
  });

  test('a name that it may not have is as good as taken, and what got a number for that is found again', () => {
    const not = new Set(['meer', 'plas']);
    const { doc, file } = added(docOf([stored('meer-2')]), given('meer', 'hills'), { not });
    expect(file.name).toBe('meer-3');
    expect(added(doc, given('meer', 'hills', { id: idOf('again') }), { not })).toEqual({ doc, file, same: true });
    expect(added(doc, given('duin', 'dune'), { not }).file.name).toBe('duin');
    // what gets other contents keeps its name
    expect(added(docOf([stored('meer')]), given('x', 'hills'), { not, replace: 'meer' }).file.name).toBe('meer');
  });

  test('a name that is not one is refused', () => {
    for (const name of ['', 'Avond', '../x', 'a'.repeat(FILE_LIMITS.name + 1)]) expect(addFile(none, given(name, 'lake'), AT, key)).toEqual({ no: 'bad' });
  });

  test('is refused above the limits of the library, and what adds nothing never is', () => {
    const full = docOf([stored('a', 'a', { bytes: FILE_LIMITS.bytes - 1000, small: 0 })], [thrown('b', 'b', { bytes: 800, small: 0 })]);
    expect(addFile(full, given('c', 'c', { bytes: 190, small: 10 }), AT, key)).toMatchObject({ same: false });
    expect(addFile(full, given('c', 'c', { bytes: 191, small: 10 }), AT, key)).toEqual({ no: 'full' });
    const over = docOf([stored('a', 'a', { bytes: FILE_LIMITS.bytes * 2 })]);
    expect(addFile(over, given('c', 'a'), AT, key)).toMatchObject({ file: { name: 'c' } });
    // with what was thrown away there are as many as there may be
    const many = docOf(Array.from({ length: FILE_LIMITS.files - 1 }, (_, n) => stored(`f${n}`)), [thrown('b')]);
    expect(addFile(many, given('c', 'c'), AT, key)).toEqual({ no: 'count' });
    expect(addFile(many, given('c', 'f1'), AT, key)).toEqual({ no: 'count' });
    expect(addFile(many, given('f1', 'f1'), AT, key)).toMatchObject({ same: true });
    expect(addFile(changed(many, { do: 'forget', key: 'gone-b' }), given('c', 'c'), AT, key)).toMatchObject({ same: false });
  });
});

describe('replacing', () => {
  const doc = docOf([stored('avondmeer', 'lake', { aliases: ['meer'], by: 'phone' }), stored('strand', 'beach')]);

  test.each(['avondmeer', 'meer'])('keeps the names, also the ones of before, and gives a new id; what was there is with what was thrown away (%s)', (replace) => {
    const { doc: next, file, same } = added(doc, given('img-2041', 'hills', { id: idOf(2) }), { replace });
    expect([file, same]).toEqual([{ ...given('img-2041', 'hills', { id: idOf(2) }), name: 'avondmeer', aliases: ['meer'] }, false]);
    expect(short(next)).toEqual([['avondmeer', 'meer', idOf(2)], short(doc)[1]]);
    expect(next.trash).toEqual([{ ...doc.files[0], key: 'key-1', gone: AT, why: 'replaced' }]);
    expect(next.revision).toBe(8);
  });

  test('what another name still has does not go to what was thrown away', () => {
    const two = added(doc, given('meer-in-mei', 'lake')).doc;
    const next = added(two, given('x', 'hills', { id: idOf(2) }), { replace: 'avondmeer' }).doc;
    expect([short(next), next.trash]).toEqual([[['avondmeer', 'meer', idOf(2)], short(doc)[1], ['meer-in-mei', doc.files[0]!.id]], []]);
  });

  test('by contents that are there already makes no new ones; by its own contents nothing changes', () => {
    const next = added(doc, given('x', 'beach', { id: idOf(2) }), { replace: 'avondmeer' });
    expect([short(next.doc)[0], next.same, usageOf(next.doc).files]).toEqual([['avondmeer', 'meer', doc.files[1]!.id], false, 2]);
    const same = added(doc, given('x', 'lake', { id: idOf(2) }), { replace: 'avondmeer' });
    expect([same.doc === doc, same.file, same.same]).toEqual([true, doc.files[0], true]);
  });

  test('by what was there before takes that back from what was thrown away, so going to and fro does not fill it', () => {
    let next = doc;
    for (const contents of ['hills', 'lake', 'hills', 'lake', 'hills']) next = added(next, given('x', contents, { id: idOf(`again ${contents}`) }), { replace: 'avondmeer' }).doc;
    expect([short(next)[0], shortTrash(next)]).toEqual([['avondmeer', 'meer', idOf('again hills')], [['avondmeer', 'replaced', doc.files[0]!.id]]]);
    // in the place of another file it still can be put back here
    expect(shortTrash(added(next, given('x', 'lake'), { replace: 'strand' }).doc)).toEqual([['avondmeer', 'replaced', doc.files[0]!.id], ['strand', 'replaced', doc.files[1]!.id]]);
  });

  test('a file that is not there, or by something of another kind, is refused', () => {
    expect(addFile(doc, given('x', 'hills'), AT, key, { replace: 'duin' })).toEqual({ no: 'gone' });
    expect(addFile(doc, given('x', 'hills', { kind: 'icon' }), AT, key, { replace: 'avondmeer' })).toEqual({ no: 'kind' });
  });
});

describe('a file whose contents are lost', () => {
  const old = { seal: 'bbbbbbbb' };
  const lake = stored('avondmeer', 'lake', { aliases: ['meer'], by: 'phone', added: '2025-01-01T00:00:00.000Z', ...old });
  const doc = docOf([lake, { ...lake, name: 'berg', aliases: ['alp'], from: 'package' }, stored('strand', 'beach')], [thrown('zomer', 'lake', { ...old, id: lake.id }), thrown('duin', 'dune')]);
  const lost = (file: StoredFile): boolean => file.seal === old.seal;
  const fresh = idOf('fresh');

  test.each([['under its own name', 'avondmeer', undefined], ['under a name of before', 'meer', undefined], ['in its place', 'img-2041', 'avondmeer'], ['in its place, by a name of before', 'img-2041', 'meer']])('is whole again with the same contents: %s', (_how, name, replace) => {
    const { doc: next, file, same } = added(doc, given(name, 'lake', { id: fresh }), { lost, ...(replace ? { replace } : {}) });
    expect(same).toBe(false);
    // every name that had these contents has them again, with the names of before, and also what was thrown away
    expect(short(next)).toEqual([['avondmeer', 'meer', fresh], ['berg', 'alp', fresh], short(doc)[2]]);
    expect(shortTrash(next)).toEqual([['zomer', 'removed', fresh], shortTrash(doc)[1]]);
    expect(next.trash.map((line) => line.key)).toEqual(['gone-zomer', 'gone-duin']);
    expect([...next.files, ...next.trash].filter(lost)).toEqual([]);
    // they are the same contents, so who brought them in, when and from where stays
    expect(file).toEqual({ ...lake, id: fresh, seal: 'aaaaaaaa' });
    expect(next.files[1]).toEqual({ ...doc.files[1], id: fresh, seal: 'aaaaaaaa' });
    expect(usageOf(next).files).toBe(3);
  });

  test.each([['under its own name', 'avondmeer', undefined], ['under a name of before', 'meer', undefined], ['in its place', 'img-2041', 'meer']])('is whole again with other bytes, as no two browsers make the same of one photo: %s', (_how, name, replace) => {
    const { doc: next, file, same } = added(doc, given(name, 'the lake again', { id: fresh, bytes: 111, from: 'house' }), { lost, ...(replace ? { replace } : {}) });
    expect([file, same]).toEqual([{ ...given(name, 'the lake again', { id: fresh, bytes: 111 }), name: 'avondmeer', aliases: ['meer'] }, false]);
    expect(short(next)).toEqual([['avondmeer', 'meer', fresh], ['berg', 'alp', fresh], short(doc)[2]]);
    expect(next.files[1]).toMatchObject({ name: 'berg', bytes: 111, hash: file.hash, from: 'house' });
    expect(shortTrash(next)).toEqual([['zomer', 'removed', fresh], shortTrash(doc)[1]]);
  });

  test('is whole again when its contents come in under another name, which is there then too', () => {
    const { doc: next, file } = added(doc, given('nieuw', 'lake', { id: fresh }), { lost });
    expect(short(next)).toEqual([['avondmeer', 'meer', fresh], ['berg', 'alp', fresh], short(doc)[2], ['nieuw', fresh]]);
    expect(file).toMatchObject({ name: 'nieuw', by: 'laptop', aliases: [] });
  });

  test('is found by its own contents before by its name: files that were called the same do not get mixed up', () => {
    const three = docOf([stored('img', 'lake', old), stored('img-2', 'beach', old), stored('img-3', 'hills')]);
    const second = added(three, given('img', 'beach', { id: fresh }), { lost });
    expect([short(second.doc), second.file.name, second.same]).toEqual([[short(three)[0], ['img-2', fresh], short(three)[2]], 'img-2', false]);
    const both = added(second.doc, given('img', 'lake', { id: idOf('fresh too') }), { lost }).doc;
    expect(short(both)).toEqual([['img', idOf('fresh too')], ['img-2', fresh], short(three)[2]]);
    // what is there already is not put in the place of what is lost
    expect(added(three, given('img', 'hills', { id: fresh }), { lost })).toEqual({ doc: three, file: three.files[2], same: true });
    // and what none of them has is for the name itself
    expect(short(added(three, given('img', 'the lake again', { id: fresh }), { lost }).doc)).toEqual([['img', fresh], ...short(three).slice(1)]);
  });

  test('gets the contents of another file when they are the same as what is offered', () => {
    const { doc: next, file, same } = added(doc, given('avondmeer', 'beach', { id: fresh }), { lost });
    expect([file.id, same, pointing(next).has(fresh)]).toEqual([doc.files[2]!.id, false, false]);
    expect(short(next)[1]).toEqual(['berg', 'alp', doc.files[2]!.id]);
  });

  test('is not made whole by what somebody else made under its name, unless that is the same', () => {
    const { doc: next } = added(doc, given('avondmeer', 'not the lake', { id: fresh, from: 'package' }), { lost });
    expect(short(next)).toEqual([...short(doc), ['avondmeer-2', fresh]]);
    expect(short(added(doc, given('avondmeer', 'lake', { id: fresh, from: 'package' }), { lost }).doc)[0]).toEqual(['avondmeer', 'meer', fresh]);
  });

  test('does not become something of another kind: that gets a name of its own', () => {
    const { doc: next } = added(doc, given('avondmeer', 'icon', { id: fresh, kind: 'icon' }), { lost });
    expect(short(next)).toEqual([...short(doc), ['avondmeer-2', fresh]]);
    expect(addFile(doc, given('x', 'icon', { kind: 'icon' }), AT, key, { lost, replace: 'avondmeer' })).toEqual({ no: 'kind' });
  });

  test('leaves alone what is there: that is only the same when it can still be read', () => {
    expect(added(doc, given('strand', 'beach'), { lost }).same).toBe(true);
    expect(short(added(doc, given('strand', 'other', { id: fresh }), { lost }).doc)).toEqual([...short(doc), ['strand-2', fresh]]);
    const replaced = added(doc, given('x', 'lake', { id: fresh }), { lost, replace: 'strand' }).doc;
    expect([short(replaced), shortTrash(replaced)]).toEqual([
      [['avondmeer', 'meer', fresh], ['berg', 'alp', fresh], ['strand', fresh]],
      [['zomer', 'removed', fresh], shortTrash(doc)[1], ['strand', 'replaced', doc.files[2]!.id]],
    ]);
  });
});

describe('another name', () => {
  const doc = docOf([stored('avondmeer', 'lake', { aliases: ['meer', 'plas'] }), stored('strand', 'beach', { aliases: ['zee'] })]);

  test('and the one of before keeps working', () => {
    const next = changed(doc, { do: 'rename', name: 'avondmeer', to: 'bergmeer' });
    expect([short(next)[0], next.revision]).toEqual([['bergmeer', 'meer', 'plas', 'avondmeer', doc.files[0]!.id], 8]);
  });

  test('can be one that it had before', () => {
    expect(short(changed(doc, { do: 'rename', name: 'avondmeer', to: 'meer' }))[0]).toEqual(['meer', 'plas', 'avondmeer', doc.files[0]!.id]);
    // also while it has as many as it may
    const most = docOf([stored('a', 'a', { aliases: ['b', 'c', 'd', 'e', 'f'] })]);
    expect(changed(most, { do: 'rename', name: 'a', to: 'c' }).files[0]).toMatchObject({ name: 'c', aliases: ['b', 'd', 'e', 'f', 'a'] });
  });

  test('that is its own changes nothing', () => {
    expect(changed(doc, { do: 'rename', name: 'avondmeer', to: 'avondmeer' })).toBe(doc);
    expect(changed(doc)).toBe(doc);
  });

  test.each(['strand', 'zee'])('that another file has, or had, is refused: %s', (to) => {
    expect(refused(doc, { do: 'rename', name: 'avondmeer', to })).toEqual({ no: 'name' });
  });

  test('is refused with as many of before as there may be, until one is dropped', () => {
    let next = docOf([stored('n0')]);
    for (let n = 1; n <= FILE_LIMITS.aliases; n += 1) next = changed(next, { do: 'rename', name: `n${n - 1}`, to: `n${n}` });
    expect(next.files[0]!.aliases).toHaveLength(FILE_LIMITS.aliases);
    expect(refused(next, { do: 'rename', name: 'n5', to: 'n6' })).toEqual({ no: 'aliases' });
    next = changed(next, { do: 'drop-alias', name: 'n5', alias: 'n2' }, { do: 'rename', name: 'n5', to: 'n6' });
    expect(next.files[0]).toMatchObject({ name: 'n6', aliases: ['n0', 'n1', 'n3', 'n4', 'n5'] });
    // what was dropped is free again
    expect(added(next, given('n2', 'x')).file.name).toBe('n2');
  });

  test('of a file that is not there, or dropping a name it does not have, is refused; what is no name is not one', () => {
    expect(refused(doc, { do: 'rename', name: 'duin', to: 'x' })).toEqual({ no: 'gone' });
    expect(refused(doc, { do: 'drop-alias', name: 'duin', alias: 'meer' })).toEqual({ no: 'gone' });
    for (const alias of ['zee', 'avondmeer']) expect(refused(doc, { do: 'drop-alias', name: 'avondmeer', alias })).toEqual({ no: 'gone' });
    expect(refused(doc, { do: 'rename', name: 'avondmeer', to: 'Berg meer' })).toEqual({ no: 'bad' });
  });
});

describe('throwing away', () => {
  const doc = docOf([stored('avondmeer', 'lake', { aliases: ['meer'] }), stored('strand', 'beach')]);

  test('a file goes to what was thrown away with its names, and still takes its room', () => {
    const next = changed(doc, { do: 'remove', name: 'avondmeer' });
    expect([short(next), next.trash]).toEqual([[short(doc)[1]], [{ ...doc.files[0], key: 'key-1', gone: AT, why: 'removed' }]]);
    expect([usageOf(next), pointing(next)]).toEqual([usageOf(doc), pointing(doc)]);
    expect(refused(next, { do: 'remove', name: 'avondmeer' })).toEqual({ no: 'gone' });
    // its names are free
    expect(added(next, given('meer', 'x')).file.name).toBe('meer');
  });

  test('one of two names leaves the contents to the other, also when it is gone for good', () => {
    const two = added(doc, given('berg', 'lake')).doc;
    const next = changed(two, { do: 'remove', name: 'berg' });
    expect(pointing(next).get(doc.files[0]!.id)).toBe(2);
    const gone = changed(next, { do: 'forget', key: next.trash[0]!.key });
    expect([short(gone), gone.trash, pointing(gone).get(doc.files[0]!.id)]).toEqual([short(doc), [], 1]);
  });

  test('and putting it back gives the names back too', () => {
    const gone = changed(doc, { do: 'remove', name: 'avondmeer' });
    const next = changed(gone, { do: 'restore', key: gone.trash[0]!.key });
    expect([short(next), next.trash]).toEqual([[short(doc)[1], short(doc)[0]], []]);
    expect(next.files[1]).toEqual(doc.files[0]);
    expect(refused(next, { do: 'restore', key: gone.trash[0]!.key })).toEqual({ no: 'gone' });
  });

  test('what comes back never takes the place of another: a name that is taken by then gets a number, a name of before stays away', () => {
    const start = docOf([], [thrown('meer', 'lake', { aliases: ['plas', 'ven', 'poel', 'meer-2'] })]);
    const next = changed(added(added(start, given('meer', 'a')).doc, given('ven', 'b')).doc, { do: 'rename', name: 'ven', to: 'plas' }, { do: 'restore', key: 'gone-meer' });
    expect(next.files.map(({ name, aliases }) => [name, ...aliases])).toEqual([['meer'], ['plas', 'ven'], ['meer-2', 'poel']]);
    const { find } = lookupOf(next);
    expect(['meer', 'plas', 'ven', 'poel', 'meer-2'].map((name) => find(name, 'photo')!.info.name)).toEqual(['meer', 'plas', 'plas', 'meer-2', 'meer-2']);
  });

  test('what was replaced comes back in its place, and what is there now is thrown away instead', () => {
    const replaced = added(doc, given('x', 'hills', { id: idOf(2) }), { replace: 'avondmeer' }).doc;
    // it is found by the name it had, also when it is called something else by now
    const next = changed(replaced, { do: 'rename', name: 'avondmeer', to: 'berg' }, { do: 'restore', key: replaced.trash[0]!.key });
    expect(next.files[0]).toEqual({ ...doc.files[0], name: 'berg', aliases: ['meer', 'avondmeer'] });
    expect(next.trash).toEqual([{ ...replaced.files[0], name: 'berg', aliases: ['meer', 'avondmeer'], key: expect.any(String), gone: AT, why: 'replaced' }]);
    const again = changed(next, { do: 'restore', key: next.trash[0]!.key });
    expect([short(again)[0], shortTrash(again)]).toEqual([['berg', 'meer', 'avondmeer', idOf(2)], [['berg', 'replaced', doc.files[0]!.id]]]);
  });

  test('what was replaced and has no place any more comes back as a file of its own', () => {
    const replaced = added(doc, given('x', 'hills'), { replace: 'avondmeer' }).doc;
    const next = changed(replaced, { do: 'remove', name: 'avondmeer' }, { do: 'restore', key: replaced.trash[0]!.key });
    expect([short(next), shortTrash(next)]).toEqual([[short(doc)[1], short(doc)[0]], [['avondmeer', 'removed', replaced.files[0]!.id]]]);
    // a name that something of another kind has by now is no place for it either
    const icon = added(changed(replaced, { do: 'remove', name: 'avondmeer' }), given('avondmeer', 'icon', { kind: 'icon' })).doc;
    expect(changed(icon, { do: 'restore', key: replaced.trash[0]!.key }).files.map(({ name, kind }) => [name, kind])).toEqual([['strand', 'photo'], ['avondmeer', 'icon'], ['avondmeer-2', 'photo']]);
  });

  describe('what was replaced never comes back in the place of another file that has its name by now', () => {
    const lake = doc.files[0]!;
    const replaced = added(doc, given('x', 'hills', { id: idOf('hills') }), { replace: 'avondmeer' }).doc;
    const lakeKey = replaced.trash[0]!.key;
    const dune = given('duin', 'dune', { id: idOf('dune') });
    const left: Record<string, FilesDoc> = {
      'was thrown away': changed(replaced, { do: 'remove', name: 'avondmeer' }),
      'is called something else and dropped the name': changed(replaced, { do: 'rename', name: 'avondmeer', to: 'berg' }, { do: 'drop-alias', name: 'berg', alias: 'avondmeer' }),
    };
    /** The dune came back; it was thrown away before the lake was replaced. */
    const returned = (from: FilesDoc, more: Partial<TrashFile>) => changed({ ...from, trash: [thrown('duin', 'dune', { ...dune, key: 'gone-dune', ...more }), ...from.trash] }, { do: 'restore', key: 'gone-dune' });
    const took: Record<string, (from: FilesDoc) => FilesDoc> = {
      'was added with it': (from) => added(from, { ...dune, name: 'avondmeer' }).doc,
      'got it as another name': (from) => changed(added(from, dune).doc, { do: 'rename', name: 'duin', to: 'avondmeer' }),
      'came back with it': (from) => returned(from, { name: 'avondmeer' }),
      'came back with it as a name of before': (from) => returned(from, { aliases: ['avondmeer'] }),
    };

    test.each(Object.keys(left).flatMap((how) => Object.keys(took).map((other) => [how, other] as const)))('what was in its place %s; the other file %s', (how, other) => {
      const before = took[other]!(left[how]!);
      const { info } = lookupOf(before).find('avondmeer', 'photo')!;
      expect(info.id).toBe(dune.id);
      const next = changed(before, { do: 'restore', key: lakeKey });
      const { find } = lookupOf(next);
      for (const name of [info.name, ...info.aliases]) expect([name, find(name, 'photo')!.info.id]).toEqual([name, dune.id]);
      expect(find('avondmeer-2', 'photo')!.info.id).toBe(lake.id);
      expect(shortTrash(next).filter(([, , id]) => id === dune.id)).toEqual([]);
    });

    test('while what was replaced in the place of that other file does go back there', () => {
      const other = added(took['was added with it']!(left['was thrown away']!), given('x', 'cliffs', { id: idOf('cliffs') }), { replace: 'avondmeer' }).doc;
      const next = changed(other, { do: 'restore', key: lakeKey }, { do: 'restore', key: other.trash.at(-1)!.key });
      expect(['avondmeer', 'avondmeer-2'].map((name) => lookupOf(next).find(name, 'photo')!.info.id)).toEqual([dune.id, lake.id]);
    });

    test('also when that file only got the name because its own was taken', () => {
      const start = docOf([stored('meer', 'a')], [thrown('meer-2', 'b', { why: 'replaced' }), thrown('meer', 'c', { key: 'other' })]);
      const next = changed(start, { do: 'restore', key: 'other' }, { do: 'restore', key: 'gone-meer-2' });
      expect(short(next)).toEqual([['meer', idOf('meer a ')], ['meer-2', idOf('meer c ')], ['meer-2-2', idOf('meer-2 b ')]]);
    });

    test('and what is put back right after it was thrown away is the same place again, with all that was replaced there', () => {
      const gone = left['was thrown away']!;
      const back = changed(gone, { do: 'restore', key: gone.trash.at(-1)!.key });
      expect([back.files.at(-1), back.trash]).toEqual([replaced.files[0], replaced.trash]);
      expect(lookupOf(changed(back, { do: 'restore', key: lakeKey })).find('avondmeer', 'photo')!.info.id).toBe(lake.id);
    });

    test('nor is it another place when a file goes back to a name of its own', () => {
      const next = changed(replaced, { do: 'rename', name: 'avondmeer', to: 'berg' }, { do: 'rename', name: 'berg', to: 'avondmeer' }, { do: 'restore', key: lakeKey });
      expect(short(next)).toEqual([['avondmeer', 'meer', 'berg', lake.id], short(doc)[1]]);
    });
  });

  test('what was replaced and is still there under another name goes back without a trace', () => {
    const replaced = added(doc, given('x', 'hills', { id: idOf(2) }), { replace: 'avondmeer' }).doc;
    const two = added(replaced, given('heuvels', 'hills')).doc;
    const next = changed(two, { do: 'restore', key: replaced.trash[0]!.key });
    expect([short(next), next.trash]).toEqual([[short(doc)[0], short(doc)[1], ['heuvels', idOf(2)]], []]);
  });

  test('for good takes it out of the list', () => {
    const gone = changed(doc, { do: 'remove', name: 'avondmeer' });
    const next = changed(gone, { do: 'forget', key: gone.trash[0]!.key });
    expect([next.trash, pointing(next).has(doc.files[0]!.id), usageOf(next)]).toEqual([[], false, { bytes: 110, files: 1 }]);
    expect(refused(next, { do: 'forget', key: gone.trash[0]!.key })).toEqual({ no: 'gone' });
  });

  test('for good comes by itself after exactly seven days, and not when the clock went back', () => {
    const start = docOf([stored('a')], [thrown('b'), thrown('c', 'c', { gone: '2026-02-04T04:05:06.000Z' })]);
    const at = Date.parse(AT);
    const most = FILE_LIMITS.trashDays * DAY;
    for (const now of [at, at + most - 1, at - 400 * DAY]) expect(expireTrash(start, now)).toBe(start);
    const next = expireTrash(start, at + most);
    expect([next.trash.map(({ name }) => name), next.files, next.revision]).toEqual([['c'], start.files, 8]);
    expect(expireTrash(next, at + most + DAY).trash).toEqual([]);
  });

  test('what the clock went ahead of the time that went by counts for nothing that was thrown away', () => {
    const at = Date.parse(AT);
    const most = FILE_LIMITS.trashDays * DAY;
    const start = docOf([stored('a')], [thrown('b'), thrown('c', 'c', { gone: '2026-02-04T04:05:06.000Z' })]);
    const jumped = expireTrash(start, at + 21 * DAY, 20 * DAY);
    expect([jumped.trash.map(({ name, gone }) => [name, Date.parse(gone) - at]), jumped.revision]).toEqual([[['b', 20 * DAY], ['c', 21 * DAY]], 8]);
    // from then on it goes as ever
    expect(expireTrash(jumped, at + 20 * DAY + most - 1)).toBe(jumped);
    expect(expireTrash(jumped, at + 20 * DAY + most).trash.map(({ name }) => name)).toEqual(['c']);
    // never in the future, and what is there already stays where it is
    const later = docOf([], [thrown('b'), thrown('d', 'd', { gone: '2026-04-04T04:05:06.000Z' })]);
    expect(expireTrash(later, at + DAY, 20 * DAY).trash.map(({ gone }) => gone)).toEqual(['2026-02-04T04:05:06.000Z', '2026-04-04T04:05:06.000Z']);
    const none = docOf([stored('a')]);
    expect(expireTrash(none, at, 20 * DAY)).toBe(none);
  });
});

describe('a name that an own widget still has of a file that is gone', () => {
  const doc = docOf([stored('picture', 'chosen', { aliases: ['before'] })]);
  const held = new Set(['picture', 'before']);
  const gone = changed(doc, { do: 'remove', name: 'picture' });
  const later = expireTrash(gone, Date.parse(AT) + FILE_LIMITS.trashDays * DAY);

  test.each([['just now', gone], ['for good', later]])('never goes to another file: that gets one with a number, once (%s)', (_when, from) => {
    const { doc: next, file } = added(from, given('picture', 'private'), { held });
    expect(file.name).toBe('picture-2');
    expect(['picture', 'before'].map((name) => lookupOf(next).find(name, 'photo'))).toEqual([null, null]);
    expect(added(next, given('picture', 'private'), { held })).toMatchObject({ doc: next, file: { name: 'picture-2' }, same: true });
    expect(added(next, given('picture', 'other'), { held }).file.name).toBe('picture-3');
    // one that nobody asks anything of has it at once
    expect(added(from, given('picture', 'private')).file.name).toBe('picture');
  });

  test('is that of the file itself again when it comes back, or comes in once more', () => {
    expect(changed(gone, { do: 'restore', key: gone.trash[0]!.key }).files).toEqual(doc.files);
    const back = applyFileOps(gone, [{ do: 'restore', key: gone.trash[0]!.key }], AT, key, held);
    expect(back).toMatchObject({ doc: { files: doc.files } });
    expect(added(gone, given('picture', 'chosen'), { held }).file).toMatchObject({ name: 'picture', id: doc.files[0]!.id });
  });

  test('is not that of one from longer ago either', () => {
    const start = docOf([], [thrown('picture', 'older', { aliases: ['before'] }), ...gone.trash]);
    const back = applyFileOps(start, [{ do: 'restore', key: 'gone-picture' }], AT, key, held);
    expect(back).toMatchObject({ doc: { files: [{ name: 'picture-2', aliases: [] }] } });
    expect(added(start, given('picture', 'older'), { held }).file.name).toBe('picture-2');
  });

  test('cannot be given to another by hand, and a file can go back to its own', () => {
    const from = added(gone, given('strand', 'beach')).doc;
    for (const to of held) expect(applyFileOps(from, [{ do: 'rename', name: 'strand', to }], AT, key, held)).toEqual({ no: 'name' });
    expect(applyFileOps(from, [{ do: 'rename', name: 'strand', to: 'beach' }], AT, key, held)).toHaveProperty('doc');
    const called = changed(doc, { do: 'rename', name: 'picture', to: 'photo' });
    expect(applyFileOps(called, [{ do: 'rename', name: 'photo', to: 'picture' }], AT, key, held)).toMatchObject({ doc: { files: [{ name: 'picture' }] } });
  });

  test('stays that of a file that gets other contents, and of one that is made whole', () => {
    expect(added(doc, given('x', 'sharper'), { replace: 'picture', held }).file.name).toBe('picture');
    expect(added(doc, given('picture', 'sharper'), { held, lost: () => true }).file.name).toBe('picture');
  });

  test('is no matter to what comes with a package, which names its files itself', () => {
    expect(added(gone, given('picture', 'theirs', { from: 'package' }), { held }).file.name).toBe('picture');
  });
});

describe('the claim of the page that brought it in with a package', () => {
  const brought = given('zon', 'sun', { kind: 'icon', from: 'package', claim: 'page-1' });
  const doc = added(docOf([stored('ster', 'star', { kind: 'icon' })]), brought).doc;
  const claims = ({ files }: FilesDoc) => files.map(({ name, claim }) => [name, claim ?? null]);

  test('stands with the file that came in, and not with one that was there already', () => {
    expect(claims(doc)).toEqual([['ster', null], ['zon', 'page-1']]);
    expect(added(doc, { ...brought, claim: 'page-2' }).doc).toBe(doc);
    expect(claims(added(doc, given('ster', 'star', { kind: 'icon', from: 'package', claim: 'page-2' })).doc)).toEqual(claims(doc));
    expect(claims(added(doc, given('ster', 'moon', { kind: 'icon', from: 'package', claim: 'page-2' }), { replace: 'ster' }).doc)).toEqual(claims(doc));
    // the same contents under another name are another file, with a claim of its own
    expect(claims(added(doc, given('ring', 'sun', { kind: 'icon', from: 'package' })).doc).at(-1)).toEqual(['ring', null]);
  });

  test('is over once anybody else wants the file, or does something with it', () => {
    const { id } = doc.files[1]!;
    const kept = changed(doc, { do: 'keep', name: 'zon', id });
    expect([claims(kept), kept.revision]).toEqual([[['ster', null], ['zon', null]], doc.revision + 1]);
    expect(changed(kept, { do: 'keep', name: 'zon', id })).toBe(kept);
    expect(claims(changed(doc, { do: 'rename', name: 'zon', to: 'maan' }))).toEqual([['ster', null], ['maan', null]]);
    const gone = changed(doc, { do: 'remove', name: 'zon' });
    expect('claim' in gone.trash[0]!).toBe(false);
    expect(claims(changed(gone, { do: 'restore', key: gone.trash[0]!.key }))).toEqual([['ster', null], ['zon', null]]);
    expect(claims(added(doc, given('zon', 'sun', { kind: 'icon' })).doc)).toEqual([['ster', null], ['zon', null]]);
  });

  test('is what taking it back goes by: without it nothing goes, and nothing is kept of a file that is not there', () => {
    const { id } = doc.files[1]!;
    expect(claims(changed(doc, { do: 'remove', name: 'zon', claim: 'page-1' }))).toEqual([['ster', null]]);
    expect(refused(doc, { do: 'remove', name: 'zon', claim: 'page-2' })).toEqual({ no: 'gone' });
    expect(refused(doc, { do: 'keep', name: 'zon', id }, { do: 'remove', name: 'zon', claim: 'page-1' })).toEqual({ no: 'gone' });
    for (const [name, of] of [['maan', id], ['ster', id], ['zon', idOf('else')]] as const) expect(refused(doc, { do: 'keep', name, id: of })).toEqual({ no: 'gone' });
  });

  test('stands with one that got a number too, as its name is that of what was thrown away: taking it back leaves that alone', () => {
    const start = docOf([], [thrown('zon', 'moon', { kind: 'icon' })]);
    const { doc: next, file } = added(start, brought, { not: goneNames(start, brought) });
    expect([file.name, claims(next)]).toEqual(['zon-2', [['zon-2', 'page-1']]]);
    const back = changed(next, { do: 'remove', name: 'zon-2', claim: 'page-1' });
    expect(changed(back, { do: 'forget', key: back.trash.at(-1)!.key })).toEqual({ ...start, revision: start.revision + 3 });
  });

  test('is over as well when the house adds the same under a name that is not free: it is that file, with its number', () => {
    const { doc: next, file } = added(docOf([]), { ...brought, name: 'zon-2' });
    for (const how of [{ held: new Set(['zon']) }, { not: new Set(['zon']) }]) {
      const answer = added(next, given('zon', 'sun', { kind: 'icon', by: 'phone' }), how);
      expect(answer).toMatchObject({ same: true, file: { id: file.id, name: 'zon-2', from: 'house', by: 'phone' } });
      expect(claims(answer.doc)).toEqual([['zon-2', null]]);
    }
  });

  test('is only told to who may edit, and one that is none falls away', () => {
    expect(viewOf(doc, 'edit').files.map(({ claim }) => claim)).toEqual([undefined, 'page-1']);
    for (const who of ['use', 'away'] as const) expect(JSON.stringify(viewOf(doc, who))).not.toContain('claim');
    expect(readFilesView(JSON.parse(JSON.stringify(viewOf(doc, 'edit'))))!.files).toEqual(viewOf(doc, 'edit').files);
    expect(normalizeFilesDoc(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
    for (const claim of [7, '', 'a b', 'x'.repeat(17)]) expect(claims(normalizeFilesDoc({ ...doc, files: [{ ...doc.files[1], claim }] }))).toEqual([['zon', null]]);
  });

  test('comes from outside as text of its own, or the change is refused', () => {
    const ops: FileOp[] = [{ do: 'remove', name: 'zon', claim: 'page-1' }, { do: 'keep', name: 'zon', id: idOf(1) }];
    expect(parseFileOps(ops.map((op) => ({ ...op, extra: 1 })))).toEqual(ops);
    for (const wrong of [{ do: 'remove', name: 'zon', claim: null }, { do: 'remove', name: 'zon', claim: 'a b' }, { do: 'keep', name: 'zon' }, { do: 'keep', name: 'zon', id: 'x' }, { do: 'keep', id: idOf(1) }]) {
      expect(parseFileOps([wrong])).toBeNull();
    }
  });
});

describe('changes together', () => {
  const doc = docOf([stored('a'), stored('b')], [thrown('c')]);

  test('are all made, or none of them, with the first reason', () => {
    const next = changed(doc, { do: 'remove', name: 'a' }, { do: 'rename', name: 'b', to: 'a' }, { do: 'forget', key: 'gone-c' });
    expect([next.files.map(({ name, aliases }) => [name, ...aliases]), next.trash.map(({ name }) => name), next.revision]).toEqual([[['a', 'b']], ['a'], 8]);
    const before = structuredClone(doc);
    expect(refused(doc, { do: 'remove', name: 'a' }, { do: 'rename', name: 'b', to: 'b' }, { do: 'forget', key: 'none' }, { do: 'rename', name: 'b', to: 'X' })).toEqual({ no: 'gone' });
    expect(doc).toEqual(before);
  });

  test('as they come from outside are looked at one by one', () => {
    const ops: FileOp[] = [{ do: 'rename', name: 'a', to: 'b' }, { do: 'drop-alias', name: 'a', alias: 'b' }, { do: 'remove', name: 'a' }, { do: 'restore', key: 'k-1' }, { do: 'forget', key: 'k-1' }];
    expect(parseFileOps(ops.map((op) => ({ ...op, extra: 1 })))).toEqual(ops);
    expect(parseFileOps([])).toEqual([]);
    expect(parseFileOps(Array.from({ length: 500 }, () => ops[0]))).toHaveLength(500);
    expect(parseFileOps(Array.from({ length: 501 }, () => ops[0]))).toBeNull();
  });

  test.each([
    [null], [{}], ['remove'], [{ do: 'remove', name: 'a' }], [[null]], [[7]], [[[]]], [[{}]], [[{ do: 'burn', name: 'a' }]], [[{ do: 'constructor', name: 'a' }]], [[{ do: 'remove' }]], [[{ do: 'remove', name: 'A' }]], [[{ do: 'remove', name: '../a' }]],
    [[{ do: 'rename', name: 'a' }]], [[{ do: 'rename', name: 'a', to: 'B' }]], [[{ do: 'rename', name: 'a', to: 'a'.repeat(41) }]], [[{ do: 'drop-alias', name: 'a', alias: 3 }]], [[{ do: 'restore' }]], [[{ do: 'restore', key: '' }]], [[{ do: 'forget', key: 'x'.repeat(65) }]], [[{ do: 'forget', key: 'a b' }]],
    [[{ do: 'remove', name: 'a' }, { do: 'remove', name: 7 }]],
  ])('that are not ones are refused: %j', (raw) => {
    expect(parseFileOps(raw)).toBeNull();
  });
});

describe('a kept list that is read again', () => {
  /** Read twice, as with two starts: the second time nothing may change. */
  function read(raw: unknown): FilesDoc {
    const once = normalizeFilesDoc(raw);
    expect(normalizeFilesDoc(JSON.parse(JSON.stringify(once)))).toEqual(once);
    return once;
  }

  test('is as it was', () => {
    const doc = docOf([
      stored('avondmeer', 'lake', { aliases: ['meer'], width: 1920, height: 1080, colours: ['#112233', '#aabbcc'], average: '#445566', from: 'package' }),
      stored('letter', 'font', { kind: 'font', variable: true, small: 0, light: false }), stored('maan', 'icon', { kind: 'icon' }),
    ], [thrown('strand', 'beach', { why: 'replaced', aliases: ['zee'] })]);
    expect(read(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
  });

  test.each([[undefined], [null], [{}], [[]], [{ version: 1, revision: -1, files: null }]])('that is not there is empty: %j', (raw) => {
    expect(read(raw)).toEqual(none);
  });

  test.each([['text'], [7], [{ files: 'text' }], [{ trash: { a: 1 } }]])('that is something else is empty, and says that something could not be read: %j', (raw) => {
    expect(read(raw)).toEqual({ ...none, unread: [expect.anything()] });
  });

  test('what is wrong in a line that is not needed falls away, and the line stays', () => {
    const good = stored('avondmeer', 'lake');
    const raw = {
      ...good, later: { much: true }, colours: ['#112233', 'red', 7, '#12345', '#AABBCC', '#010203', '#040506', '#070809'], average: 'blue', width: -5, height: 2.5, variable: 'yes',
      aliases: ['meer', 'Meer', 'meer', 7, 'avondmeer', 'b', 'c', 'd', 'e', 'f'],
    };
    expect(read(docOf([raw as unknown as StoredFile]))).toEqual(docOf([{ ...good, colours: ['#112233', '#AABBCC', '#010203', '#040506'], aliases: ['meer', 'b', 'c', 'd', 'e'] }]));
    expect(read(docOf([{ ...good, aliases: 'meer', colours: 'red' } as unknown as StoredFile]))).toEqual(docOf([good]));
  });

  const bad: [string, unknown][] = [
    ['no line', 7], ['nothing', null], ['a list', ['a']], ['no id', stored('x', 'x', { id: 'abc' })], ['no name', stored('X')], ['a kind of later', { ...stored('x'), kind: 'sound' }],
    ['a kind that every object has', { ...stored('x'), kind: 'constructor' }], ['a type of later', { ...stored('x'), type: 'image/avif' }], ['a type of another kind', stored('x', 'x', { type: 'font/woff2' })],
    ['no size', { ...stored('x'), bytes: '7' }], ['no small size', { ...stored('x'), small: null }], ['nothing of light', { ...stored('x'), light: undefined, more: 1 }], ['no hash', stored('x', 'x', { hash: '' })],
    ['no key it was sealed with', { ...stored('x'), seal: 7 }], ['nobody who added it', { ...stored('x'), by: null }], ['from somewhere of later', { ...stored('x'), from: 'moon' }], ['no time', stored('x', 'x', { added: 'soon' })],
  ];
  test.each(bad)('a line that cannot be read is kept as it is, and shown nowhere: %s', (_what, line) => {
    const doc = read({ ...docOf([stored('a')]), files: [line, stored('a')] });
    expect(doc).toEqual({ ...docOf([stored('a')]), unread: [line] });
    expect(JSON.stringify([viewOf(doc, 'edit'), viewOf(doc, 'use'), viewOf(doc, 'away')])).not.toContain('unread');
    expect(viewOf(doc, 'edit').files.map(({ name }) => name)).toEqual(['a']);
  });

  test.each([['no key', { key: '' }], ['no time', { gone: 'soon' }], ['only something like a time', { gone: '7' }], ['another reason', { why: 'burnt' }], ['another kind', { kind: 'sound' as FileKind }]])('so is one that was thrown away, which never comes back as a file: %s', (_what, wrong) => {
    const line = { ...thrown('x'), ...wrong } as TrashFile;
    expect(read(docOf([], [line]))).toEqual({ ...docOf([]), unread: [line] });
  });

  test('what could not be read is tried again, each to its own place', () => {
    const [file, gone] = [stored('b'), thrown('c')];
    expect(read({ ...docOf([stored('a')], [thrown('d')]), unread: [file, { odd: 1 }, gone] })).toEqual({ ...docOf([stored('a'), file], [thrown('d'), gone]), unread: [{ odd: 1 }] });
  });

  test('what stands among what was thrown away and says nothing of that is a file: rather one too many than one lost', () => {
    expect(read({ ...none, revision: 7, trash: [stored('a'), thrown('b')] })).toEqual(docOf([stored('a')], [thrown('b')]));
  });

  test('it stays with the list through every change, and what is behind it is not thrown away', () => {
    const odd = { ...stored('x'), kind: 'sound' };
    const doc = read({ ...docOf([stored('a')], [thrown('b')]), unread: [odd, { id: 'nothing' }] });
    const next = expireTrash(changed(added(doc, given('c', 'c')).doc, { do: 'remove', name: 'a' }), Date.parse(AT) + 99 * DAY);
    expect(next.unread).toEqual([odd, { id: 'nothing' }]);
    expect(pointing(next)).toEqual(new Map([[next.files[0]!.id, 1], [odd.id, 1]]));
  });

  test('one id has one kind of contents: a second line that says something else is not read', () => {
    const [first, other] = [stored('a', 'lake', { id: idOf(1) }), stored('b', 'beach', { id: idOf(1) })];
    const gone = thrown('c', 'dune', { id: idOf(1) });
    expect(read(docOf([first, { ...first, name: 'too' }, other], [gone]))).toEqual({ ...docOf([first, { ...first, name: 'too' }]), unread: [other, gone] });
    expect(read(docOf([], [thrown('a', 'a', { key: 'k' }), thrown('b', 'b', { key: 'k' })]))).toEqual({ ...docOf([], [thrown('a', 'a', { key: 'k' })]), unread: [thrown('b', 'b', { key: 'k' })] });
  });

  test('of more than there can be the first stay, and the rest is kept for when there is room', () => {
    const many = Array.from({ length: FILE_LIMITS.files + 20 }, (_, n) => stored(`f${n}`));
    const doc = read(docOf(many, [thrown('gone')]));
    expect([doc.files, doc.trash, doc.unread]).toEqual([many.slice(0, FILE_LIMITS.files), [], [...many.slice(FILE_LIMITS.files), thrown('gone')]]);
    const room = changed(doc, { do: 'remove', name: 'f0' });
    const next = read(changed(room, { do: 'forget', key: room.trash[0]!.key }));
    expect([next.files.at(-1)!.name, next.unread!.length]).toEqual([`f${FILE_LIMITS.files}`, 20]);
    expect(read({ files: Array.from({ length: 700 }, (_, n) => n) }).unread).toHaveLength(500);
  });

  test('what was thrown away counts for how many there can be, also when neither of the two is too many', () => {
    const files = Array.from({ length: 300 }, (_, n) => stored(`f${n}`));
    const trash = Array.from({ length: 300 }, (_, n) => thrown(`t${n}`));
    expect(FILE_LIMITS.files).toBe(500);
    expect(read(docOf(files, trash))).toEqual({ ...docOf(files, trash.slice(0, 200)), unread: trash.slice(200) });
  });

  test('every name means one file: a second one gets a number, and a name of before that is taken falls away', () => {
    const doc = read(docOf([
      stored('meer', 'a', { aliases: ['plas', 'strand', 'meer-3'] }), stored('meer', 'b', { aliases: ['plas', 'ven', 'meer'] }), stored('strand', 'c', { aliases: ['ven', 'duin'] }), stored('meer', 'd'),
    ]));
    expect(doc.files.map(({ name, aliases }) => [name, ...aliases])).toEqual([['meer', 'plas', 'meer-3'], ['meer-2', 'ven'], ['strand', 'duin'], ['meer-4']]);
    const { find } = lookupOf(doc);
    for (const file of doc.files) for (const name of [file.name, ...file.aliases]) expect([name, find(name, 'photo')!.info.id]).toEqual([name, file.id]);
  });
});

/** Numbers that look like chance and are always the same. */
function chance(seed: number) {
  let state = seed;
  const next = (): number => { state = (state * 1_103_515_245 + 12_345) % 2_147_483_648; return state / 2_147_483_648; };
  return { below: (most: number): number => Math.floor(next() * most), one: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]! };
}

test('whatever is done to a list, every name means one file, one id has one kind of contents, and reading it again changes nothing', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const { below, one } = chance(seed);
    const names = ['a', 'b', 'c', 'a-2', 'b-2', 'd'];
    const contents = ['lake', 'beach', 'hills', 'dune'];
    let doc = none;
    let made = 0;
    let worked = 0;
    for (let step = 0; step < 120; step += 1) {
      const before = JSON.stringify(doc);
      const keyNow = doc.trash.length > 0 ? one(doc.trash).key : 'none';
      const lost = below(4) === 0 ? one(contents) : null;
      const kind = below(6) === 0 ? 'icon' : 'photo';
      const answer = below(2) === 0
        ? addFile(doc, given(one(names), `${kind} ${one(contents)}`, { id: idOf(`${seed} ${made += 1}`), kind }), AT, key, { ...(below(3) === 0 ? { replace: one(names) } : {}), lost: (file) => file.hash === hashOf(`photo ${lost}`) })
        : applyFileOps(doc, [one<FileOp>([
          { do: 'rename', name: one(names), to: one(names) }, { do: 'drop-alias', name: one(names), alias: one(names) }, { do: 'remove', name: one(names) },
          { do: 'restore', key: keyNow }, { do: 'restore', key: keyNow }, { do: 'forget', key: keyNow },
        ])], AT, key);
      expect(JSON.stringify(doc)).toBe(before);
      if ('no' in answer) continue;
      worked += 1;
      expect(answer.doc.revision).toBe(answer.doc === doc ? doc.revision : doc.revision + 1);
      doc = answer.doc;
      expect(normalizeFilesDoc(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
      if ('file' in answer) expect(doc.files).toContain(answer.file);
    }
    expect(worked).toBeGreaterThan(40);
  }
});

test('whatever is done to a list, what was replaced only comes back in the place it had, and putting back what was just thrown away undoes that', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const { below, one } = chance(seed);
    const names = ['a', 'b', 'c', 'a-2', 'b-2', 'd'];
    let doc = none;
    let made = 0;
    let inPlace = 0;
    // every file is a place of its own, whatever it is called and whatever is in it; of what was thrown away where it was
    let places = new Map<string, number>();
    const was = new Map<string, number>();
    for (let step = 0; step < 150; step += 1) {
      const back = doc.trash.length > 0 && below(3) === 0 ? one(doc.trash) : null;
      const op: FileOp = back ? { do: 'restore', key: back.key } : one<FileOp>([{ do: 'rename', name: one(names), to: one(names) }, { do: 'drop-alias', name: one(names), alias: one(names) }, { do: 'remove', name: one(names) }]);
      const answer = back || below(2) === 0
        ? applyFileOps(doc, [op], AT, key)
        : addFile(doc, given(one(names), `${made += 1}`), AT, key, below(2) === 0 ? { replace: one(names) } : {});
      if ('no' in answer) continue;
      const next = answer.doc;
      if (back && next.files.length === doc.files.length) {
        inPlace += 1;
        expect([seed, step, was.get(back.key)]).toEqual([seed, step, places.get(back.name)]);
      }
      if (next.files.length < doc.files.length) {
        const undone = changed(next, { do: 'restore', key: next.trash.at(-1)!.key });
        const sorted = ({ files }: FilesDoc) => [...files].sort((left, right) => left.name.localeCompare(right.name));
        expect([sorted(undone), undone.trash]).toEqual([sorted(doc), doc.trash]);
      }
      for (const line of next.trash) if (!was.has(line.key)) was.set(line.key, places.get(line.name)!);
      places = new Map(next.files.flatMap(({ name, aliases }) => {
        const all = [name, ...aliases];
        const place = all.map((each) => places.get(each)).find((each) => each !== undefined) ?? (back ? was.get(back.key)! : made += 1);
        return all.map((each) => [each, place] as const);
      }));
      doc = next;
    }
    expect(inPlace).toBeGreaterThan(2);
  }
});

test('whatever is done to a list, a name that a widget still has never means a file again but the one that had it last', () => {
  const held = new Set(['a', 'b-2']);
  const names = ['a', 'b', 'c', 'a-2', 'b-2', 'd'];
  const contents = ['lake', 'beach', 'hills'];
  let again = 0;
  for (let seed = 1; seed <= 20; seed += 1) {
    const { below, one } = chance(seed);
    let doc = docOf([stored('a', 'lake', { hash: hashOf('lake') }), stored('b-2', 'beach')]);
    const at = (name: string) => doc.files.find((file) => file.name === name || file.aliases.includes(name));
    const had = new Map([...held].map((name) => [name, at(name)]));
    let made = 0;
    for (let step = 0; step < 120; step += 1) {
      const answer = below(2) === 0
        ? addFile(doc, given(one(names), one(contents), { id: idOf(`${seed} ${made += 1}`) }), AT, key, { ...(below(4) === 0 ? { replace: one(names) } : {}), held })
        : applyFileOps(doc, [one<FileOp>([
          { do: 'rename', name: one(names), to: one(names) }, { do: 'drop-alias', name: one(names), alias: one(['c', 'd']) }, { do: 'remove', name: one(names) }, { do: 'restore', key: doc.trash.length > 0 ? one(doc.trash).key : 'none' },
        ])], AT, key, held);
      if ('no' in answer) continue;
      const gone = [...held].filter((name) => !at(name));
      doc = answer.doc;
      for (const name of held) {
        const file = at(name);
        if (!file) continue;
        if (gone.includes(name)) { expect([name, file.hash]).toEqual([name, had.get(name)!.hash]); again += 1; }
        had.set(name, file);
      }
    }
  }
  expect(again).toBeGreaterThan(20);
});

test('whatever a broken list holds, reading it does not fail, and reading it again changes nothing', () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const { below, one } = chance(seed);
    const line = (): unknown => {
      const start = one([stored(one(['a', 'b', 'a-2']), one(['lake', 'beach'])), thrown(one(['a', 'b']), one(['lake', 'beach']), { key: one(['1', '2', '3']) }), 7, null, 'x']);
      if (typeof start !== 'object' || start === null || below(2) === 0) return start;
      const broken: Record<string, unknown> = { ...start, [one([...Object.keys(start), 'aliases'])]: one([null, 7, 'x', ['b', 'a'], ['a-2'], {}, idOf(1), AT]) };
      if (below(4) === 0) delete broken[one(Object.keys(broken))];
      return broken;
    };
    const lines = (): unknown => (below(12) === 0 ? line() : Array.from({ length: below(9) }, line));
    const doc = normalizeFilesDoc({ version: 1, revision: seed, files: lines(), trash: lines(), unread: lines() });
    expect(normalizeFilesDoc(JSON.parse(JSON.stringify(doc)))).toEqual(JSON.parse(JSON.stringify(doc)));
    const names = doc.files.flatMap(({ name, aliases }) => [name, ...aliases]);
    expect(new Set(names).size).toBe(names.length);
  }
});

/** Looked up as every page does it. */
function lookupOf(doc: FilesDoc) {
  const view = viewOf(doc, 'edit');
  return { find: createFileLookup({ ...createNoFiles(), view: () => view }) };
}

describe('what a page sees', () => {
  const doc = docOf([
    stored('avondmeer', 'lake', { aliases: ['meer'], width: 1920, height: 1080, colours: ['#112233'], average: '#445566', from: 'package' }),
    stored('letter', 'font', { kind: 'font', variable: true, small: 0, light: false }), stored('maan', 'icon', { kind: 'icon', small: 0, light: false }),
  ], [thrown('strand', 'beach'), thrown('avondmeer', 'dune', { why: 'replaced', key: 'gone-2' })]);
  const plain = ({ hash: _hash, seal: _seal, by: _by, from: _from, ...file }: StoredFile): SeenFile => file;
  const limit = { bytes: FILE_LIMITS.bytes, files: FILE_LIMITS.files };

  test('who may edit sees every file, from whom it is and what was thrown away', () => {
    expect(viewOf(doc, 'edit')).toEqual({
      revision: 7,
      files: doc.files.map((file) => ({ ...plain(file), by: 'laptop', from: file.from })),
      trash: doc.trash.map((line) => ({ ...plain(line), by: 'laptop', from: 'house' })),
      used: usageOf(doc), limit, photos: 'whole',
    });
  });

  test.each(['use', 'away'] as const)('who only uses it sees the files, and nothing of who added them or of what was thrown away: %s', (who) => {
    const view = viewOf({ ...doc, unread: [{ secret: 'later' }] }, who, { lost: () => 'missing', noTile: () => true });
    expect(view).toEqual({ revision: 7, files: doc.files.map((file) => ({ ...plain(file), lost: 'missing', noTile: true })), trash: [], used: usageOf(doc), limit, photos: 'whole' });
    for (const word of ['by', 'from', 'hash', 'seal', 'key', 'gone', 'unread', 'secret', 'laptop']) expect(JSON.stringify(view)).not.toContain(`"${word}"`);
  });

  test('never a hash or a key, also not for who may edit', () => {
    const text = JSON.stringify(viewOf(doc, 'edit'));
    for (const file of [...doc.files, ...doc.trash]) expect(text).not.toContain(file.hash);
    expect(text).not.toContain('aaaaaaaa');
  });

  test('what is lost and what does not go on a tile stands with the file, also when it was thrown away', () => {
    const view = viewOf(doc, 'edit', { lost: ({ name }) => (name === 'letter' ? 'key' : name === 'strand' ? 'missing' : null), noTile: ({ from }) => from === 'package' });
    expect(view.files.map(({ lost, noTile }) => [lost, noTile])).toEqual([[undefined, true], ['key', undefined], [undefined, undefined]]);
    expect(view.trash.map(({ lost }) => lost)).toEqual(['missing', undefined]);
    expect(view.files.map((file) => ['lost' in file, 'noTile' in file])).toEqual([[false, true], [true, false], [false, false]]);
  });

  test('that something is of somebody else is said to who may not know from whom, where that is asked for', () => {
    const other = ({ from }: StoredFile) => from === 'package';
    for (const who of ['use', 'away'] as const) {
      const view = viewOf(doc, who, { other });
      expect(view.files.map((file) => file.other)).toEqual([true, undefined, undefined]);
      expect('other' in view.files[1]!).toBe(false);
      expect(readFilesView(JSON.parse(JSON.stringify(view)))!.files[0]!.other).toBe(true);
    }
    expect(viewOf(doc, 'edit', { other }).files.some((file) => 'other' in file)).toBe(false);
  });

  test('only a phone away from home can get no more than the small version', () => {
    away.photos = 'small';
    expect((['edit', 'use', 'away'] as const).map((who) => viewOf(doc, who).photos)).toEqual(['whole', 'whole', 'small']);
  });
});

test('a full list with everything there can be in it is not too large to keep and to send', () => {
  const name = (n: number, of: string): string => `${of}${n}`.padEnd(FILE_LIMITS.name, 'x');
  const files = Array.from({ length: FILE_LIMITS.files }, (_, n) => stored(name(n, 'n'), `c${n}`, {
    aliases: Array.from({ length: FILE_LIMITS.aliases }, (__, a) => name(n, 'abcde'[a]!)), type: 'image/jpeg', bytes: FILE_LIMITS.photo, small: FILE_LIMITS.small, width: 1920, height: 1080,
    colours: ['#112233', '#445566', '#778899', '#aabbcc'], average: '#ddeeff', by: 'f'.repeat(16), from: 'package', claim: 'c'.repeat(16),
  }));
  expect(normalizeFilesDoc(docOf(files)).files).toEqual(files);
  expect(new TextEncoder().encode(JSON.stringify(docOf(files))).length).toBeLessThan(350_000);
});
