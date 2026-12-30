import { expect, test } from 'vitest';
import { applyEdit } from '../../src/layout/edit';
import { readLayoutFile, writeLayoutFile } from '../../src/layout/file';
import { hasLater, keepLater, keepPlaces, KNOWN_KINDS, knowsPlaces, withoutPlaces } from '../../src/layout/keep-widgets';
import { LIMITS, type HubLayout } from '../../src/layout/types';
import { hubChoices, mergeChoices, normalizeHubLayout, withHubChoices } from '../../src/storage/layout-normalize';
import { deepFreeze, hubLayout, overview } from '../helpers/layout';

const ID = '5f2a00000000000000000c81';
const PRICE = { deviceId: 'meter', capabilityId: 'measure_price' };
const plain = (): HubLayout => deepFreeze(hubLayout([overview(null)]));
const priced = (): HubLayout => deepFreeze({ ...plain(), places: { 'meter/measure_price': 3 } });

test('how many decimals a value has is chosen, changed and left to the app again', () => {
  const chosen = applyEdit(plain(), { type: 'set-places', ref: PRICE, places: 3 });
  expect(chosen).toEqual(priced());
  expect(applyEdit(chosen, { type: 'set-places', ref: PRICE, places: 3 })).toBe(chosen);
  expect(applyEdit(chosen, { type: 'set-places', ref: PRICE, places: 0 }).places).toEqual({ 'meter/measure_price': 0 });
  expect(applyEdit(chosen, { type: 'set-places', ref: PRICE, places: null })).toEqual(plain());
  for (const wrong of [-1, 5, 1.5, Number.NaN]) expect(applyEdit(chosen, { type: 'set-places', ref: PRICE, places: wrong }), String(wrong)).toBe(chosen);
});

test('what is stored is checked, and there is an end to it', () => {
  expect(hubChoices({ places: { 'a/b': 2, 'a/c': 9, 'a/d': '2', '': 1 } })).toEqual({ places: { 'a/b': 2 } });
  for (const wrong of [null, [], 'x', {}]) expect(hubChoices({ places: wrong })).toEqual({});
  const many = Object.fromEntries(Array.from({ length: LIMITS.places + 1 }, (_, n) => [`d/${n}`, 1]));
  expect(Object.keys(hubChoices({ places: many }).places!)).toHaveLength(LIMITS.places);
  const full = { ...plain(), places: hubChoices({ places: many }).places! };
  expect(applyEdit(full, { type: 'set-places', ref: PRICE, places: 3 })).toBe(full);
  expect(normalizeHubLayout(structuredClone(priced()))).toEqual(priced());
});

test('two devices that each choose for another value both keep it', () => {
  const [was, here, there] = [{ places: { 'a/b': 1 } }, { places: { 'a/b': 1, 'c/d': 2 } }, { places: { 'a/b': 3 } }];
  expect(mergeChoices(there, was, here, 'here')).toEqual({ places: { 'a/b': 3, 'c/d': 2 } });
  expect(withHubChoices(priced(), {})).toEqual(plain());
});

test('they go with the file, and away with a device that is gone', () => {
  const text = writeLayoutFile({ homeyId: ID, theme: { seed: '#336699', mode: 'light', density: 'comfortable' } as never, sectionSeeds: {}, layout: priced() }, new Date());
  expect(readLayoutFile(text)!.places).toEqual({ 'meter/measure_price': 3 });
  for (const ref of ['meter', 'meter/measure_price']) expect(applyEdit(priced(), { type: 'forget-gone', refs: [ref] }), ref).toEqual(plain());
  expect(applyEdit(priced(), { type: 'forget-gone', refs: ['met'] }).places).toEqual(priced().places);
});

test('a page of before keeps them when it saves', () => {
  expect(KNOWN_KINDS.at(-2)).toBe('places');
  expect([knowsPlaces({ knows: [...KNOWN_KINDS] }), knowsPlaces({ knows: ['plan'] }), knowsPlaces(null)]).toEqual([true, false, false]);
  const [bare, now] = [{ [ID]: plain() }, { [ID]: priced() }];
  expect(withoutPlaces(now)).toEqual(bare);
  expect(keepPlaces(bare, now)).toEqual(now);
  expect(keepLater(bare, now)).toEqual(now);
  expect([hasLater(now), hasLater(bare)]).toEqual([true, false]);
});
