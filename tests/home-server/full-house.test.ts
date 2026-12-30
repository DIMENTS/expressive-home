import { expect, test, vi } from 'vitest';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { KNOWN_KINDS } from '../../src/layout/keep-widgets';
import type { HubLayout } from '../../src/layout/types';
import { housePlans } from '../../src/plan/size';
import { PLAN_LIMITS } from '../../src/plan/types';
import { normalizeLayouts } from '../../src/storage/layout-normalize';
import { busyFor } from '../helpers/busy-for';
import { fullHouse } from '../helpers/plans';

// A house with as many floor plans as it can have, each as heavy as one can be: what keeping it asks of the hub.

const HUB = '5f2a00000000000000000e31';
const TEXT = JSON.stringify({ [HUB]: fullHouse() });
/** As a page sends it, with the first tile of the first plan at another place. */
const sent = (x: number): Record<string, HubLayout> => {
  const layouts = JSON.parse(TEXT) as Record<string, HubLayout>;
  layouts[HUB]!.dashboards[1]!.sections![0]!.tiles[0]!.at![0]!.x = x;
  return layouts;
};
const shared = () => {
  const kept = { load: () => null, save: vi.fn() };
  const save = vi.fn();
  const store = createSharedLayouts({ load: () => ({ revision: 1, layouts: sent(0), sectionSeeds: {} }), save, kept });
  const put = (x: number) => store.put(store.get().revision, { layouts: sent(x), sectionSeeds: {}, knows: KNOWN_KINDS });
  return { store, put, save, kept };
};

/** How many letters are written as text while something is done. */
function written(work: () => unknown): number {
  const real = JSON.stringify;
  let letters = 0;
  const spy = vi.spyOn(JSON, 'stringify').mockImplementation(((...given: Parameters<typeof JSON.stringify>) => {
    const text = real(...given) as string | undefined;
    letters += text?.length ?? 0;
    return text;
  }) as typeof JSON.stringify);
  try { work(); } finally { spy.mockRestore(); }
  return letters;
}

test('nothing of the fullest house falls away', () => {
  const house = fullHouse();
  const { plans, bytes } = housePlans(house);
  expect([plans, bytes > 0.98 * PLAN_LIMITS.houseBytes, bytes <= PLAN_LIMITS.houseBytes]).toEqual([PLAN_LIMITS.plans, true, true]);
  expect(JSON.stringify(normalizeLayouts(JSON.parse(TEXT)))).toBe(TEXT);
});

test('going through the dashboards weighs each floor plan once', () => {
  const layouts = sent(1);
  expect(written(() => normalizeLayouts(layouts))).toBeLessThan(1.05 * TEXT.length);
});

test('one save writes all of it as text twice at the most: once to weigh the plans, once to see whether anything changed', () => {
  const { put, save, kept, store } = shared();
  for (const x of [1, 2]) expect(written(() => { expect(put(x).ok).toBe(true); })).toBeLessThan(2.1 * TEXT.length);
  expect([store.get().revision, save.mock.calls.length, kept.save.mock.calls.length]).toEqual([3, 2, 2]);
  // the same once more is no new version, and what it is held against is the last one
  expect([put(2).ok, store.get().revision, put(1).ok, store.get().revision]).toEqual([true, 3, true, 4]);
});

test('going through the fullest house, and one whole save of it, are quick', () => {
  // a hub of some years old is about six times slower: there it is at most 50 ms, and 150 ms with everything
  const layouts = sent(1);
  expect(busyFor(() => normalizeLayouts(layouts), 50 / 6, 12)).toBeLessThan(50 / 6);
  const { put } = shared();
  let x = 0;
  expect(busyFor(() => put(x += 1), 150 / 6, 12)).toBeLessThan(150 / 6);
});
