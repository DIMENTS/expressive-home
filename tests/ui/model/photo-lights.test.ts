import { expect, test, vi } from 'vitest';
import { createFileLookup, type FoundFile } from '../../../src/files/resolve';
import { lightFrom, lightMapOf, lightText } from '../../../src/theme/photo-light';
import { photoLights } from '../../../src/ui/model/photo-lights';
import { fakeFiles } from '../../helpers/files';
import { drawn, eveningLake, whiteBeach, type Picture } from '../../helpers/light-photos';

const textOf = (picture: Picture): string => { const { pixels, width, height } = drawn(picture); return lightText(lightMapOf(pixels, width, height)); };
const LIGHT = { avondmeer: textOf(eveningLake), strand: textOf(whiteBeach) };
const later = (): Promise<void> => new Promise((next) => setTimeout(next));

function known(list = [{ name: 'avondmeer' }, { name: 'strand' }]) {
  const files = fakeFiles(list, {}, LIGHT);
  const changed = vi.fn();
  return { files, changed, lights: photoLights(changed), found: (name: string): FoundFile => createFileLookup(files)(`asset:${name}`, 'photo')! };
}

test('how light a photo is, is read the first time somebody asks, and told once it is known', async () => {
  const { files, changed, lights, found } = known();
  expect(files.light).not.toHaveBeenCalled();
  expect([lights.of(found('avondmeer')), lights.of(found('avondmeer'))]).toEqual([undefined, undefined]);
  await later();
  expect([lights.of(found('avondmeer')), changed.mock.calls.length, files.light.mock.calls.length]).toEqual([lightFrom(LIGHT.avondmeer), 1, 1]);
  // another photo is another map
  expect(lights.of(found('strand'))).toBeUndefined();
  await later();
  expect([lights.of(found('strand')), changed.mock.calls.length]).toEqual([lightFrom(LIGHT.strand), 2]);
});

test('what did not come is null, and stays that until it comes after all; what is known is not read again', async () => {
  const { files, changed, lights, found } = known();
  files.light.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
  lights.of(found('avondmeer'));
  await later();
  expect([lights.of(found('avondmeer')), changed.mock.calls.length]).toEqual([null, 1]);
  lights.again();
  expect(lights.of(found('avondmeer'))).toBeNull();
  await later();
  // still nothing: nobody has to be told
  expect([lights.of(found('avondmeer')), changed.mock.calls.length, files.light.mock.calls.length]).toEqual([null, 1, 2]);
  lights.again();
  await later();
  expect([lights.of(found('avondmeer')), changed.mock.calls.length, files.light.mock.calls.length]).toEqual([lightFrom(LIGHT.avondmeer), 2, 3]);
  lights.again();
  await later();
  expect(files.light).toHaveBeenCalledTimes(3);
});
