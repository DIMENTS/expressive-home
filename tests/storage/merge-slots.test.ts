import { expect, test } from 'vitest';
import { mergeChoices, mergeSlots, type HubChoices } from '../../src/storage/layout-normalize';
import { LIMITS_LOOKS } from '../../src/theme/theme-file';
import { VALUE_TEXT_LIMITS, type SlotBinding, type Slots } from '../../src/value-text/types';
import { deepFreeze } from '../helpers/layout';
import { album } from '../helpers/photos';
import { OWN_THEME } from '../helpers/value-text';

// The devices for themes and for the house, chosen on two devices at the same time: they count place by place.

const BOTH = ['here', 'there'] as const;
const lamp = (id: string): SlotBinding => ({ deviceId: id });
const [old, mine, theirs, fixed] = ['old', 'mine', 'theirs', 'fixed'].map(lamp) as [SlotBinding, SlotBinding, SlotBinding, SlotBinding];
/** The same merge for the places of a theme and for those of the house. */
const everywhere = (there: Slots | undefined, was: Slots | undefined, here: Slots | undefined, wins: 'here' | 'there', sent: (Slots | undefined)[] = []): Slots | undefined => {
  const at = (slots: Slots | undefined): HubChoices => deepFreeze({ ...(slots ? { themeSlots: { glas: slots }, houseSlots: slots } : {}) });
  const merged = mergeChoices(at(there), at(was), at(here), wins, sent.map(at));
  const slots = mergeSlots(there, was, here, wins, sent);
  expect(merged).toEqual(slots ? { themeSlots: { glas: slots }, houseSlots: slots } : {});
  return slots;
};

test('one device chooses for one theme and the other for another: both stay', () => {
  for (const wins of BOTH) {
    const [glas, own] = [{ themeSlots: { glas: { lamp: mine } } }, { themeSlots: { [OWN_THEME]: { lamp: theirs } } }];
    const both = { themeSlots: { glas: { lamp: mine }, [OWN_THEME]: { lamp: theirs } } };
    expect(mergeChoices(own, {}, glas, wins)).toEqual(both);
    expect(mergeChoices(glas, {}, own, wins)).toEqual(both);
    // and what was there already for a third stays as it is
    const was = { themeSlots: { helder: { sun: fixed } } };
    expect(mergeChoices({ themeSlots: { ...was.themeSlots, ...own.themeSlots } }, was, { themeSlots: { ...was.themeSlots, ...glas.themeSlots } }, wins)).toEqual({ themeSlots: { ...was.themeSlots, ...both.themeSlots } });
  }
});

test('two places of the same theme, or of the house, chosen at the same time: both stay', () => {
  for (const wins of BOTH) {
    expect(everywhere({ sun: fixed, wind: theirs }, { sun: fixed }, { sun: fixed, lamp: mine }, wins)).toEqual({ sun: fixed, wind: theirs, lamp: mine });
    expect(everywhere({ wind: theirs }, undefined, { lamp: mine }, wins)).toEqual({ wind: theirs, lamp: mine });
    // one is changed and one taken away
    expect(everywhere({ sun: theirs, lamp: old }, { sun: old, lamp: old }, { sun: old }, wins)).toEqual({ sun: theirs });
    expect(everywhere({ sun: old }, { sun: old, lamp: old }, { lamp: old }, wins)).toBeUndefined();
  }
});

test('the same place chosen on both: the one that wins', () => {
  const chosen = (there: Slots | undefined, here: Slots | undefined) => BOTH.map((wins) => everywhere(there, { lamp: old, sun: fixed }, here, wins));
  expect(chosen({ lamp: theirs, sun: fixed }, { lamp: mine, sun: fixed })).toEqual([{ lamp: mine, sun: fixed }, { lamp: theirs, sun: fixed }]);
  // another value of the same device is another choice
  expect(chosen({ lamp: { deviceId: 'old', capabilityId: 'dim' }, sun: fixed }, { lamp: { deviceId: 'old', capabilityId: 'light_hue' }, sun: fixed })).toEqual([
    { lamp: { deviceId: 'old', capabilityId: 'light_hue' }, sun: fixed }, { lamp: { deviceId: 'old', capabilityId: 'dim' }, sun: fixed },
  ]);
  // taken away on one side, chosen anew on the other
  expect(chosen({ sun: fixed }, { lamp: mine, sun: fixed })).toEqual([{ lamp: mine, sun: fixed }, { sun: fixed }]);
  expect(chosen({ lamp: theirs, sun: fixed }, { sun: fixed })).toEqual([{ sun: fixed }, { lamp: theirs, sun: fixed }]);
});

test('a place that this device sent itself was not chosen there', () => {
  for (const wins of BOTH) {
    // sent, no answer, and then chosen anew or taken away here
    expect(everywhere({ lamp: old, wind: theirs }, undefined, { lamp: mine }, wins, [{ lamp: old }])).toEqual({ lamp: mine, wind: theirs });
    expect(everywhere({ lamp: old, wind: theirs }, undefined, undefined, wins, [{ lamp: old }])).toEqual({ wind: theirs });
  }
  expect(everywhere({ lamp: theirs }, undefined, { lamp: mine }, 'there', [{ lamp: old }])).toEqual({ lamp: theirs });
});

const many = (count: number, ...more: string[]): Slots => Object.fromEntries([...Array.from({ length: count }, (_, i) => `p${i}`), ...more].map((name) => [name, fixed]));

test('a theme never gets more places than it can have: those that are there stay, and the last that comes to them does not', () => {
  const full = VALUE_TEXT_LIMITS.slots;
  for (const wins of BOTH) {
    expect(Object.keys(everywhere(many(full - 1, 'theirs'), many(full - 1), many(full - 1, 'mine'), wins)!).sort()).toEqual(Object.keys(many(full - 1, 'theirs')).sort());
    expect(Object.keys(everywhere(many(full - 2, 'theirs'), many(full - 2), many(full - 2, 'mine', 'more'), wins)!).sort()).toEqual(Object.keys(many(full - 2, 'mine', 'theirs')).sort());
  }
});

test('and so with too many themes: a theme that has places there keeps them', () => {
  const themes = (count: number, ...more: string[]) => Object.fromEntries([...Array.from({ length: count }, (_, i) => `t-${String(i).padStart(16, '0')}`), ...more].map((id) => [id, { lamp: fixed }]));
  const full = LIMITS_LOOKS.themes;
  for (const wins of BOTH) {
    const merged = mergeChoices({ themeSlots: themes(full - 1, 'helder') }, { themeSlots: themes(full - 1) }, { themeSlots: themes(full - 1, 'glas') }, wins).themeSlots!;
    expect([Object.keys(merged).length, 'helder' in merged, 'glas' in merged]).toEqual([full, true, false]);
  }
});

test('nothing chosen since: what is there stays, and in the same order', () => {
  const there = { themeSlots: { helder: { b: fixed, a: old }, glas: { c: old } }, houseSlots: { z: old, y: fixed } };
  const other = { themeSlots: { glas: { c: old }, helder: { a: old, b: fixed } }, houseSlots: { y: fixed, z: old } };
  for (const wins of BOTH) expect(JSON.stringify(mergeChoices(there, other, other, wins))).toBe(JSON.stringify(there));
});

test('undoing takes the places of a theme, or of the house, as a whole: those that were chosen anew since stay', () => {
  const now = { themeSlots: { glas: { wind: theirs }, helder: { sun: fixed } }, houseSlots: { sun: fixed } };
  const left = { themeSlots: { glas: { wind: old }, helder: { sun: fixed } }, houseSlots: { sun: fixed } };
  const before = { themeSlots: { glas: { wind: old, lamp: mine } }, houseSlots: { lamp: mine } };
  expect(mergeChoices(now, left, before, 'there', [], 'whole')).toEqual({ themeSlots: { glas: { wind: theirs } }, houseSlots: { lamp: mine } });
});

test('the same places in another order are the same places', () => {
  // two devices that both choose bring them together in the order of what was there first, and a step goes back all the same
  const at = (slots: Slots): HubChoices => deepFreeze({ themeSlots: { glas: slots }, houseSlots: slots });
  const [now, left, before] = [at({ lamp: mine, sun: fixed }), at({ sun: fixed, lamp: mine }), at({ sun: fixed })];
  expect(mergeChoices(now, left, before, 'there', [], 'whole')).toEqual(before);
  // and so with what this device sent itself
  expect(mergeChoices(now, {}, before, 'there', [left], 'whole')).toEqual(before);
  // what only has another order here was not chosen here, and another device in one of them is still another choice
  expect(mergeChoices(at({ lamp: theirs, sun: fixed }), left, now, 'here', [], 'whole')).toEqual(at({ lamp: theirs, sun: fixed }));
  expect(mergeChoices(at({ lamp: theirs, sun: fixed }), left, before, 'there', [], 'whole')).toEqual(at({ lamp: theirs, sun: fixed }));
});

test('the photos of an album in another order are another choice', () => {
  const [was, turned] = [{ albums: [album('a-1', 'Zomer', 'strand', 'zee')] }, { albums: [album('a-1', 'Zomer', 'zee', 'strand')] }];
  for (const wins of BOTH) expect(mergeChoices(was, was, turned, wins)).toEqual(turned);
});
