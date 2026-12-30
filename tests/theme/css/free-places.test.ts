import { expect, test } from 'vitest';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';

test('without own CSS that frees a place nothing is free, and nobody can free it for everyone', () => {
  expect(NOTHING_FREE).toEqual({ tile: [], section: false, hero: false, page: false, rest: false, popup: false });
  expect(Object.isFrozen(NOTHING_FREE)).toBe(true);
  expect(Object.isFrozen(NOTHING_FREE.tile)).toBe(true);
});
