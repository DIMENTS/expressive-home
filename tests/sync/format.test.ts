import { expect, test } from 'vitest';
import { SHARED_FORMAT } from '../../src/sync/protocol';

// A page of now saves what an app of before would drop: the shape of the shared documents went up.

test('the shared documents are of the sixth shape: texts with values and pop-ups', () => {
  expect(SHARED_FORMAT).toBe(6);
});
