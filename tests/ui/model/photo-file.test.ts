import { expect, test } from 'vitest';
import { photoFile } from '../../../src/ui/model/photo-file';
import { fakeFiles, filesContext } from '../../helpers/files';

const files = filesContext(fakeFiles([{ name: 'avondmeer', aliases: ['meer-oud'] }, { name: 'zee', lost: 'missing' }, { name: 'retro', kind: 'font' }]), () => true);

test('a photo is found by its name, by one it had before, when its contents are lost and in the safe look', () => {
  expect(['asset:avondmeer', 'asset:meer-oud', 'asset:zee'].map((ref) => photoFile(files, ref)?.name)).toEqual(['avondmeer', 'avondmeer', 'zee']);
});

test('what is no photo of the house is not found, nor anything where nothing is known of the files', () => {
  expect(['asset:weg', 'asset:retro', 'avondmeer', 'https://example.com/avondmeer'].map((ref) => photoFile(files, ref))).toEqual([undefined, undefined, undefined, undefined]);
  expect(photoFile(undefined, 'asset:avondmeer')).toBeUndefined();
});
