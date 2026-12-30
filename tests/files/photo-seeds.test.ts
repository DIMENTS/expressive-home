import { afterEach, expect, test, vi } from 'vitest';
import { seedsOf } from '../../src/files/palette';
import { photoSeeds } from '../../src/files/photo-seeds';
import { fakeDrawing } from '../helpers/fake-drawing';
import { jpegOf } from '../helpers/file-bytes';
import { fakeFiles } from '../helpers/files';

vi.mock('../../src/files/palette', { spy: true });
const stops: (() => void)[] = [];
afterEach(() => { stops.splice(0).forEach((stop) => { stop(); }); vi.clearAllMocks(); });

const drawn = (way: Parameters<typeof fakeDrawing>[0]) => { const fake = fakeDrawing(way); stops.push(fake.stop); return fake.drawing; };

test('the colours of a kept photo are read from its small version, at no more than 128 points a side', async () => {
  const source = fakeFiles([{ name: 'avondmeer' }], { avondmeer: jpegOf(480, 270) });
  const { id } = source.view().files[0]!;
  expect(await photoSeeds(source, id, drawn({ width: 480, height: 270 }))).toEqual(vi.mocked(seedsOf).mock.results[0]!.value);
  expect(source.bytes.mock.calls).toEqual([[id, 'small']]);
  const [{ width, height }] = vi.mocked(seedsOf).mock.calls[0]!;
  expect([width, height]).toEqual([128, 72]);
});

test('nothing is known of a photo that does not come, that is gone, or that cannot be read', async () => {
  const source = fakeFiles([{ name: 'avondmeer' }]);
  const { id } = source.view().files[0]!;
  expect(await photoSeeds(source, id, drawn({ width: 10, height: 10 }))).toBeNull();
  expect(await photoSeeds(source, 'f'.repeat(32), drawn({ width: 10, height: 10 }))).toBeNull();
  source.bytes.mockRejectedValue(new Error('away'));
  expect(await photoSeeds(source, id, drawn({ width: 10, height: 10 }))).toBeNull();
  expect(seedsOf).not.toHaveBeenCalled();
});
