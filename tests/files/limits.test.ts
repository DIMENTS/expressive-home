import { expect, test } from 'vitest';
import { AWAY_PHOTOS, BROWSER_LIMITS, FILE_LIMITS, FILE_READS, STORE_LIMITS, USERDATA_LIMITS } from '../../src/files/limits';

// The only test with these numbers written out: every other one reads them from limits.ts.

test('the numbers for files, for what widgets keep, and for the folder that holds both', () => {
  expect(FILE_LIMITS).toEqual({
    piece: 393_216,
    photo: 1_048_576, font: 1_572_864, icon: 262_144, small: 204_800, light: 8192,
    photoSide: 1920, smallSide: 480,
    bytes: 52_428_800, files: 500, aliases: 5, name: 40, trashDays: 7, addsPerMinute: 60,
    input: 26_214_400, pixels: 40_000_000, pixelsWebkit: 24_000_000, canvas: 16_000_000,
  });
  expect(STORE_LIMITS).toEqual({ bytes: 1_048_576, files: 50 });
  expect(USERDATA_LIMITS).toEqual({ bytes: 54_525_952, files: 600, spare: 52_428_800 });
  expect(BROWSER_LIMITS).toEqual({ spare: 10_485_760 });
  expect(FILE_READS).toEqual({ readers: 4, smallCache: 4_194_304 });
  expect(AWAY_PHOTOS).toBe('whole');
});

test('a piece fills an answer of the door exactly, and leaves nothing over between two of them', () => {
  expect(Buffer.alloc(FILE_LIMITS.piece).toString('base64')).toHaveLength(524_288);
  expect(FILE_LIMITS.piece % 3).toBe(0);
});

test('a full library and all that widgets keep fit in the folder together', () => {
  expect(FILE_LIMITS.bytes + STORE_LIMITS.bytes).toBeLessThanOrEqual(USERDATA_LIMITS.bytes);
  expect(FILE_LIMITS.files + STORE_LIMITS.files).toBeLessThanOrEqual(USERDATA_LIMITS.files);
});
