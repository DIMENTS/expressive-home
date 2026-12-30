import { expect, test, vi } from 'vitest';
import { PARTS_VERSION } from '../../src/theme/css/parts';
import * as sanitize from '../../src/theme/css/sanitize';
import { parseLookOps } from '../../src/theme/look-ops';

vi.mock('../../src/theme/css/sanitize', { spy: true });

const readAs = (version?: number): (number | undefined)[] => {
  vi.mocked(sanitize.sanitizeCss).mockClear();
  const op = { css: { id: 't-00000000000000a1', text: '::part(tile-icon) { opacity: 0 }', from: 'house', ...(version === undefined ? {} : { version }) } };
  expect(parseLookOps([op])).toEqual([op]);
  return vi.mocked(sanitize.sanitizeCss).mock.calls.map(([, options]) => options.version);
};

test('CSS that comes in is read once as its own version, as the page will', () => {
  expect(readAs(1)).toEqual([1]);
  expect(readAs(2)).toEqual([2]);
});

test('CSS without a version keeps the one its theme has, which may be the newest: it is read as that one', () => {
  expect(readAs()).toEqual([PARTS_VERSION]);
});
