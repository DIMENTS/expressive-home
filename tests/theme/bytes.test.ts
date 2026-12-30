import { crc32 as zlibCrc32 } from 'node:zlib';
import { expect, test } from 'vitest';
import { crc32 } from '../../src/theme/bytes';

test('the check number is the one of zip files, whatever the length', () => {
  expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  for (const length of [0, 1, 2, 255, 256, 70_001]) {
    const bytes = Uint8Array.from({ length }, (_, at) => (at * 31 + (at >> 8)) % 256);
    expect(crc32(bytes), `${length} bytes`).toBe(zlibCrc32(bytes));
  }
});
