import { expect, test, vi } from 'vitest';
import { assetName, createFileLookup } from '../../src/files/resolve';
import { createNoFiles, type FileSource } from '../../src/files/source';
import type { SeenFile } from '../../src/files/types';

const seen = (name: string, more: Partial<SeenFile> = {}): SeenFile => ({
  id: `id-of-${name}`, name, aliases: [], kind: 'photo', type: 'image/webp', bytes: 1000, small: 100, light: true, added: '2026-01-01T00:00:00.000Z', ...more,
});

function sourceOf(files: SeenFile[]) {
  const none = createNoFiles();
  const list = { now: files };
  const source = {
    ...none,
    view: () => ({ ...none.view(), files: list.now }),
    address: vi.fn((id: string, size: 'whole' | 'small' = 'whole') => `/${id}/${size}`),
    bytes: vi.fn(async () => new Uint8Array([1])),
    light: vi.fn(async () => 'map'),
  } satisfies FileSource;
  return { source, list };
}

test('what a value names in the library: a name after asset:, and nothing else', () => {
  expect(assetName('asset:avondmeer')).toBe('avondmeer');
  for (const value of ['asset:Avond', 'asset:../x', 'asset:', 'asset: avondmeer', 'asset:avondmeer ', 'ASSET:avondmeer', 'avondmeer', 'https://example.com/avondmeer.jpg', '']) {
    expect([value, assetName(value)]).toEqual([value, null]);
  }
});

test('a name, a name of before and asset: with either give the same file', () => {
  const { source } = sourceOf([seen('strand'), seen('avondmeer', { aliases: ['img-2041', 'meer'] })]);
  const find = createFileLookup(source);
  for (const ref of ['avondmeer', 'asset:avondmeer', 'meer', 'asset:meer', 'asset:img-2041']) {
    expect([ref, find(ref, 'photo')?.info.id]).toEqual([ref, 'id-of-avondmeer']);
  }
});

test('what is found gives its address, its contents and its light map', async () => {
  const { source } = sourceOf([seen('avondmeer')]);
  const found = createFileLookup(source)('asset:avondmeer', 'photo')!;
  expect(found.address()).toBe('/id-of-avondmeer/whole');
  expect(found.address('small')).toBe('/id-of-avondmeer/small');
  expect(await found.bytes('small')).toEqual(new Uint8Array([1]));
  expect(source.bytes).toHaveBeenLastCalledWith('id-of-avondmeer', 'small');
  expect(await found.light()).toBe('map');
  expect(source.light).toHaveBeenCalledWith('id-of-avondmeer');
});

test('what a file does not have is not asked for: the whole one stands in for a small one', async () => {
  const { source } = sourceOf([seen('maan', { kind: 'icon', type: 'image/svg+xml', small: 0, light: false })]);
  const found = createFileLookup(source)('maan', 'icon')!;
  expect(found.address('small')).toBe('/id-of-maan/whole');
  await found.bytes('small');
  expect(source.bytes).toHaveBeenLastCalledWith('id-of-maan', 'whole');
  expect(await found.light()).toBeNull();
  expect(source.light).not.toHaveBeenCalled();
});

test('another kind, a name nobody has, what is no name and a file that is lost give nothing', () => {
  const { source } = sourceOf([seen('avondmeer'), seen('weg', { lost: 'missing' }), seen('dicht', { lost: 'key' })]);
  const find = createFileLookup(source);
  expect(find('asset:avondmeer', 'icon')).toBeNull();
  expect(find('asset:avondmeer', 'font')).toBeNull();
  for (const ref of ['asset:strand', 'asset:Avond', 'asset:../x', 'https://example.com/avondmeer', 'asset:asset:avondmeer', '', 'asset:weg', 'asset:dicht']) {
    expect([ref, find(ref, 'photo')]).toEqual([ref, null]);
  }
});

test('in the safe look nothing is found, and nothing is asked of where the files are', () => {
  const { source } = sourceOf([seen('avondmeer')]);
  let safe = true;
  const find = createFileLookup(source, () => safe);
  expect(find('asset:avondmeer', 'photo')).toBeNull();
  expect(source.address).not.toHaveBeenCalled();
  safe = false;
  expect(find('asset:avondmeer', 'photo')).not.toBeNull();
});

test('a list that changed is looked in as it is now', () => {
  const { source, list } = sourceOf([]);
  const find = createFileLookup(source);
  expect(find('avondmeer', 'photo')).toBeNull();
  list.now = [seen('avondmeer')];
  expect(find('avondmeer', 'photo')).not.toBeNull();
});
