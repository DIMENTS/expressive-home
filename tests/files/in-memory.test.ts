import { describe, expect, test, vi } from 'vitest';
import type { FileSource } from '../../src/files/source';
import { fakeFiles, filesContext } from '../helpers/files';

// The files in memory on which the tests of everything that shows a file lean: they answer as a real source does.

const text = (bytes: Uint8Array | null | undefined): string | null => (bytes ? new TextDecoder().decode(bytes) : null);

test('of each file it gives an address, contents and a light map that say which file they are of, or what the test gave', async () => {
  const source = fakeFiles([{ name: 'avondmeer' }, { name: 'strand' }, { name: 'maan', kind: 'icon' }, { name: 'weg', lost: 'missing' }], { strand: new Uint8Array([7]) }, { strand: 'dark' });
  const { find } = filesContext(source);
  const [one, two, icon] = [find('asset:avondmeer', 'photo')!, find('strand', 'photo')!, find('maan', 'icon')!];
  expect(new Set(source.view().files.map(({ id }) => id)).size).toBe(4);
  for (const { id } of source.view().files) expect(id).toMatch(/^[0-9a-f]{32}$/);
  expect([one.address(), one.address('small'), icon.address('small')]).toEqual([`/api/file/${one.info.id}`, `/api/file/${one.info.id}?size=small`, `/api/file/${icon.info.id}`]);
  expect([text(await one.bytes()), text(await one.bytes('small')), await one.light()]).toEqual(['avondmeer whole', 'avondmeer small', 'avondmeer light']);
  expect([await two.bytes(), await two.light(), await icon.light()]).toEqual([new Uint8Array([7]), 'dark', null]);
  expect([source.address, source.bytes, source.light].map((spy) => spy.mock.calls.length)).toEqual([3, 3, 2]);
  const { id } = source.view().files[3]!;
  expect([source.address(id), await source.bytes(id), await source.light('0'.repeat(32))]).toEqual([null, null, null]);
});

test('whoever listens hears of another list, of another way to the files and of what was added; not of what was refused', async () => {
  const source = fakeFiles([]);
  const files = filesContext(source);
  const heard = vi.fn();
  const stop = source.onChange(heard);
  source.put([{ name: 'avondmeer' }]);
  const { id } = source.view().files[0]!;
  source.say({ where: 'door', why: 'wait', mayChange: false, photos: 'small' });
  const asSource: FileSource = source;
  expect([asSource.where, asSource.why(), asSource.mayChange(), asSource.view().photos]).toEqual(['door', 'wait', false, 'small']);
  const added = await source.add({ name: 'strand', kind: 'photo', whole: new Uint8Array(9), small: new Uint8Array(2), light: 'dark' });
  expect(added).toMatchObject({ file: { name: 'strand', bytes: 9, small: 2, light: true }, same: false });
  // the same name is the same file, also in another list
  expect(source.view().files.map((file) => [file.name, file.id === id])).toEqual([['avondmeer', true], ['strand', false]]);
  expect([heard.mock.calls.length, files.version(), source.heard()]).toEqual([3, 3, 2]);
  source.refuse('full');
  expect(await source.add({ name: 'duin', kind: 'photo', whole: new Uint8Array(1) })).toEqual({ no: 'full' });
  expect(await source.change([{ do: 'remove', name: 'strand' }])).toEqual({ no: 'full' });
  source.refuse(null);
  expect(await source.change([{ do: 'remove', name: 'strand' }])).toBeNull();
  stop();
  source.put([]);
  expect([heard.mock.calls.length, files.version(), source.heard()]).toEqual([3, 4, 1]);
});

describe('what is added', () => {
  const [one, two] = [new Uint8Array([1]), new Uint8Array([2, 2])];
  const names = (source: ReturnType<typeof fakeFiles>) => source.view().files.map(({ name, aliases }) => [name, ...aliases]);

  test('comes back as it was given: the contents, the small version, the light map and the colours', async () => {
    const source = fakeFiles([], { strand: new Uint8Array([9]) }, { strand: 'of the test' });
    const answer = await source.add({ name: 'strand', kind: 'photo', whole: two, small: one, light: 'dark', width: 40, height: 30, colours: ['#aa0000'], average: '#bb0000', from: 'package' });
    const file = source.view().files[0]!;
    expect(answer).toEqual({ file, same: false });
    expect(file).toMatchObject({ name: 'strand', bytes: 2, small: 1, light: true, width: 40, height: 30, colours: ['#aa0000'], average: '#bb0000', from: 'package' });
    expect([await source.bytes(file.id), await source.bytes(file.id, 'small'), await source.light(file.id)]).toEqual([two, one, 'dark']);
    // what has no small version and no light map has none to give
    await source.add({ name: 'maan', kind: 'icon', whole: one });
    const icon = source.view().files[1]!;
    expect([await source.bytes(icon.id), await source.bytes(icon.id, 'small'), await source.light(icon.id)]).toEqual([one, null, null]);
    // its contents are behind the id, whatever it is called later
    source.put([{ ...file, name: 'duin', aliases: ['strand'] }]);
    expect(await source.bytes(file.id)).toEqual(two);
  });

  test('under a name that is taken: the same contents are the file that is there, others get the next name that is free', async () => {
    const source = fakeFiles([{ name: 'avondmeer', aliases: ['meer'] }, { name: 'strand' }], { avondmeer: one });
    const [lake] = source.view().files;
    const heard = vi.fn();
    source.onChange(heard);
    for (const name of ['avondmeer', 'meer']) expect(await source.add({ name, kind: 'photo', whole: one })).toEqual({ file: lake, same: true });
    expect(heard).not.toHaveBeenCalled();
    expect(await source.add({ name: 'avondmeer', kind: 'icon', whole: two })).toMatchObject({ file: { name: 'avondmeer-2', kind: 'icon' }, same: false });
    expect(await source.add({ name: 'meer', kind: 'photo', whole: new Uint8Array(3) })).toMatchObject({ file: { name: 'meer-2' }, same: false });
    expect(names(source)).toEqual([['avondmeer', 'meer'], ['strand'], ['avondmeer-2'], ['meer-2']]);
    expect(new Set(source.view().files.map(({ id }) => id)).size).toBe(4);
    expect(filesContext(source).find('avondmeer', 'photo')?.info).toEqual(lake);
  });

  test('offered again under that name is the file with a number that it became then, also when that is called something else by now', async () => {
    const source = fakeFiles([{ name: 'avondmeer' }]);
    for (const whole of [one, two]) await source.add({ name: 'avondmeer', kind: 'photo', whole });
    const [, second, third] = source.view().files;
    expect([second!.name, third!.name]).toEqual(['avondmeer-2', 'avondmeer-3']);
    expect(await source.add({ name: 'avondmeer', kind: 'photo', whole: two })).toEqual({ file: third, same: true });
    source.put([{ name: 'avondmeer' }, second!, { ...third!, name: 'strand', aliases: ['avondmeer-3'] }]);
    expect(await source.add({ name: 'avondmeer', kind: 'photo', whole: two })).toMatchObject({ file: { name: 'strand' }, same: true });
    expect(names(source)).toEqual([['avondmeer'], ['avondmeer-2'], ['strand', 'avondmeer-3']]);
  });

  test('the same contents under another name are one file with two names, and count once', async () => {
    const source = fakeFiles([]);
    await source.add({ name: 'avondmeer', kind: 'photo', whole: two, small: one, light: 'dark' });
    expect(await source.add({ name: 'strand', kind: 'photo', whole: two, small: one, light: 'dark' })).toMatchObject({ file: { name: 'strand', aliases: [] }, same: false });
    const [lake, beach] = source.view().files;
    expect(beach!.id).toBe(lake!.id);
    expect(source.view().used).toEqual({ bytes: 3, files: 1 });
  });

  test('in the place of another file keeps its names and gets an id of its own; what was there is with what was thrown away', async () => {
    const source = fakeFiles([{ name: 'avondmeer', aliases: ['meer'] }, { name: 'strand' }]);
    const { find } = filesContext(source);
    const before = source.view().files[0]!;
    const answer = await source.add({ name: 'img-2041', kind: 'photo', whole: two, replace: 'avondmeer' });
    expect(names(source)).toEqual([['avondmeer', 'meer'], ['strand']]);
    const now = find('meer', 'photo')!;
    expect(answer).toEqual({ file: now.info, same: false });
    expect([now.info.id === before.id, await now.bytes()]).toEqual([false, two]);
    // what was behind the id of before still is, also while it is only among what was thrown away
    expect(source.view().trash).toEqual([{ ...before, key: expect.any(String), gone: expect.any(String), why: 'replaced' }]);
    expect(text(await source.bytes(before.id))).toBe('avondmeer whole');
    expect(source.view().used.files).toBe(3);
    // a list from somewhere else still means this file by that name
    source.put([{ name: 'avondmeer' }]);
    expect([source.view().files[0]!.id, source.view().trash]).toEqual([now.info.id, []]);
    expect(await source.add({ name: 'avondmeer', kind: 'photo', whole: two, replace: 'avondmeer' })).toEqual({ file: source.view().files[0], same: true });
    expect(await source.add({ name: 'duin', kind: 'photo', whole: one, replace: 'duin' })).toEqual({ no: 'gone' });
    expect(await source.add({ name: 'maan', kind: 'icon', whole: one, replace: 'avondmeer' })).toEqual({ no: 'kind' });
  });

  test('under the name of a file whose contents are lost makes that file whole again, and throws nothing away', async () => {
    const source = fakeFiles([{ name: 'avondmeer', aliases: ['meer'], lost: 'key' }]);
    const before = source.view().files[0]!;
    expect(await source.add({ name: 'avondmeer', kind: 'photo', whole: one })).toMatchObject({ same: false });
    expect([names(source), source.view().trash]).toEqual([[['avondmeer', 'meer']], []]);
    const now = filesContext(source).find('avondmeer', 'photo')!;
    expect([now.info.id === before.id, await now.bytes()]).toEqual([false, one]);
    // of another kind it is something else
    source.put([before]);
    expect(await source.add({ name: 'avondmeer', kind: 'icon', whole: two })).toMatchObject({ file: { name: 'avondmeer-2', kind: 'icon' }, same: false });
    expect(source.view().files[0]).toEqual(before);
  });
});

test('what was thrown away is in the list the test gives, and its contents are still to be had', async () => {
  const source = fakeFiles([{ name: 'avondmeer' }]);
  const { id } = source.view().files[0]!;
  source.put([], [{ name: 'avondmeer', gone: '2026-01-02T00:00:00.000Z' }]);
  expect(source.view().trash).toMatchObject([{ id, name: 'avondmeer', key: expect.any(String), gone: '2026-01-02T00:00:00.000Z', why: 'removed' }]);
  expect(filesContext(source).find('avondmeer', 'photo')).toBeNull();
  expect([source.address(id), text(await source.bytes(id))]).toEqual([`/api/file/${id}`, 'avondmeer whole']);
});
