import { expect, test } from 'vitest';
import { FILE_LIMITS } from '../../src/files/limits';
import { isFileName, nameFrom } from '../../src/files/names';
import { photoName } from '../../src/files/photo-name';

// A mark stays what it is in every version: a photo whose contents were lost is found by its name when it is added again.
test.each([
  ['PXL_20250714_183012345.jpg', 'pxl-pu8'],
  ['PXL_20250714_183012345.MP.jpg', 'pxl-mp-pu8'],
  ['IMG_20250714_183012.jpg', 'img-wd9'],
  ['20250714_183012.jpg', 'foto-wd9'],
  ['20250714183012.jpg', 'foto-kl4'],
  ['20250714.jpg', 'foto-jp'],
  ['IMG-20250714-WA0007.jpg', 'img-wa0007-jp'],
  ['2025-07-14 18.30.12.jpg', 'foto-vuy'],
  ['photo_2025-07-14_18-30-12.jpg', 'photo-vuy'],
  ['signal-2025-07-14-18-30-12-345.jpg', 'signal-eco'],
  ['Screenshot 2025-07-14 at 18.30.12.png', 'screenshot-fhf'],
  // a Mac puts a narrow space before it
  ['Screenshot 2025-07-14 at 6.30.12\u202fPM.png', 'screenshot-m7h'],
  ['Schermafbeelding 2025-07-14 om 18.30.12.png', 'schermafbeelding-gxu'],
  ['WhatsApp Image 2025-07-14 at 18.30.12 (1).jpeg', 'whatsapp-image-1-fhf'],
  ['Foto 14-07-2025 18 30 12.jpg', 'foto-wvg'],
  ['Strand 14-07-2025.jpg', 'strand-o1'],
])('of a photo the name does not tell when it was taken, only a short mark stands for it: %s', (filename, name) => {
  expect(photoName(filename, 'foto')).toBe(name);
});

test.each(['IMG_2041.HEIC', 'zomer.2026.final.png', 'strand-2026.jpg', 'DSC01234.JPG', '20259914.jpg', '120250714183012345678.jpg', 'tent 1920x1080.png', '2025-07.jpg'])('a number that is no day stays, and there is no mark: %s', (filename) => {
  expect(photoName(filename, 'foto')).toBe(nameFrom(filename, 'foto'));
});

/** The names of `count` photos, each taken so many seconds after the one before it. */
const oneAfterAnother = (count: number, seconds: number, called: (stamp: string) => string): string[] => Array.from({ length: count }, (_, n) => (
  photoName(called(new Date(Date.UTC(2016, 0, 1) + n * seconds * 1000).toISOString().replace(/\D/g, '')), 'foto')));

test('two photos of different moments have a name of their own, whatever the program that saved them or the language here', () => {
  const [one, other] = ['PXL_20250714_183012345.jpg', 'PXL_20250714_183013345.jpg'].map((filename) => photoName(filename, 'foto'));
  expect(one).not.toBe(other);
  expect(photoName('pxl 20250714 183012345.HEIC', 'photo')).toBe(one);
  expect(photoName('20250714.jpg', 'photo').replace('photo', 'foto')).toBe(photoName('20250714.jpg', 'foto'));
  // as many as the library holds, one a week: hardly ever two with one mark
  expect(new Set(oneAfterAnother(500, 7 * 86_400, (stamp) => `PXL_${stamp.slice(0, 8)}_${stamp.slice(8)}.jpg`)).size).toBeGreaterThan(490);
});

test('a mark does not give away the moment: many days, and many moments of one day, have the same one', () => {
  const days = oneAfterAnother(3650, 86_400, (stamp) => `${stamp.slice(0, 8)}.jpg`);
  expect(days.length / new Set(days).size).toBeGreaterThan(3);
  const moments = oneAfterAnother(86_400, 1, (stamp) => `IMG_${stamp.slice(0, 8)}_${stamp.slice(8, 14)}.jpg`);
  expect(moments.length / new Set(moments).size).toBeGreaterThan(2);
});

test('a mark begins with a letter, so it is not taken for the number of one that has the same name, and fits behind a long name', () => {
  for (const name of oneAfterAnother(2000, 86_400 + 61, (stamp) => `${stamp.slice(0, 8)}_${stamp.slice(8, 14)}.jpg`)) expect(name).toMatch(/^foto-[a-z][a-z0-9]{2}$/);
  for (const name of oneAfterAnother(2000, 86_400, (stamp) => `${stamp.slice(0, 8)}.jpg`)) expect(name).toMatch(/^foto-[a-z][a-z0-9]$/);
  const [one, other] = ['20250714_183012', '20250714_183013'].map((stamp) => photoName(`${'a'.repeat(200)} ${stamp}.jpg`, 'foto'));
  expect([one!.length, isFileName(one), one!.slice(0, -3), one === other]).toEqual([FILE_LIMITS.name, true, `${'a'.repeat(FILE_LIMITS.name - 4)}-`, false]);
});
