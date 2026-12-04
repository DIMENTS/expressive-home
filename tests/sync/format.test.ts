import { expect, test } from 'vitest';
import { SHARED_FORMAT } from '../../src/sync/protocol';

// A page of now saves tiles and a widget that an app of before would drop: the shape of the shared documents went up.

test('the shared documents are of the second shape: new tiles of a house and the calendar', () => {
  expect(SHARED_FORMAT).toBe(2);
});
