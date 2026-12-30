import { expect, test } from 'vitest';
import { faceFor, faceSizeOf } from '../../src/templates/faces';
import type { Face, FaceSize, Template } from '../../src/templates/types';

const face = (...sizes: FaceSize[]): Face => ({ sizes, blocks: [], at: { from: 0, to: 0 } });
const template = (...faces: Face[]): Template => ({ name: 'Strak', kinds: ['any'], slots: [], css: '', faces });
/** The face each size of a tile gets, by its place in the template. */
const drawn = (made: Template): Record<FaceSize, number | null> => {
  const at = (size: FaceSize): number | null => { const found = faceFor(made, size); return found ? made.faces.indexOf(found) : null; };
  return { small: at('small'), wide: at('wide'), tall: at('tall'), large: at('large') };
};

test('the size of a tile follows how wide it is', () => {
  expect(faceSizeOf({ size: 'single', cols: undefined, rows: undefined })).toBe('small');
  expect(faceSizeOf({ size: 'wide', cols: undefined, rows: undefined })).toBe('wide');
});

test('the size of a freely placed tile follows its columns and rows', () => {
  expect(faceSizeOf({ size: 'single', cols: 1, rows: 1 })).toBe('small');
  expect(faceSizeOf({ size: 'single', cols: 1, rows: 2 })).toBe('tall');
  expect(faceSizeOf({ size: 'single', cols: 1, rows: 3 })).toBe('tall');
  expect(faceSizeOf({ size: 'single', cols: 2, rows: 2 })).toBe('large');
  expect(faceSizeOf({ size: 'single', cols: 3, rows: undefined })).toBe('wide');
  expect(faceSizeOf({ size: 'wide', cols: undefined, rows: 2 })).toBe('large');
  expect(faceSizeOf({ size: 'single', cols: undefined, rows: 2 })).toBe('tall');
});

test('columns go before the size', () => {
  expect(faceSizeOf({ size: 'wide', cols: 1, rows: undefined })).toBe('small');
  expect(faceSizeOf({ size: 'single', cols: 2, rows: undefined })).toBe('wide');
});

test('a tile gets the face of its size', () => {
  expect(drawn(template(face('small'), face('wide'), face('tall'), face('large')))).toEqual({ small: 0, wide: 1, tall: 2, large: 3 });
  expect(drawn(template(face('wide', 'large'), face('small', 'tall')))).toEqual({ small: 1, wide: 0, tall: 1, large: 0 });
});

test('without a face of its size a tile gets that of a smaller one: large, wide, small, and tall, small', () => {
  expect(drawn(template(face('small')))).toEqual({ small: 0, wide: 0, tall: 0, large: 0 });
  expect(drawn(template(face('small'), face('wide')))).toEqual({ small: 0, wide: 1, tall: 0, large: 1 });
  expect(drawn(template(face('tall'), face('small')))).toEqual({ small: 1, wide: 1, tall: 0, large: 1 });
});

test('a tile never gets a face of a larger size', () => {
  expect(drawn(template(face('wide')))).toEqual({ small: null, wide: 0, tall: null, large: 0 });
  expect(drawn(template(face('tall')))).toEqual({ small: null, wide: null, tall: 0, large: null });
  expect(drawn(template(face('large')))).toEqual({ small: null, wide: null, tall: null, large: 0 });
  expect(drawn(template())).toEqual({ small: null, wide: null, tall: null, large: null });
});
