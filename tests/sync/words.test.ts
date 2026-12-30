import { expect, test } from 'vitest';
import { FILE_LIMITS } from '../../src/files/limits';
import { DOOR_CALLS, DOOR_CAN, DOOR_LIMITS, HOME_CAN, STORES_ASKED } from '../../src/sync/protocol';
import { newTemplateId } from '../../src/templates/ids';
import { TEMPLATE_LIMITS } from '../../src/templates/types';
import { STORE_MAX } from '../../src/widgets/stores';

// The words and limits for files, for what widgets keep and for templates, on which a page and the app on the hub have to agree.

test('the door has a question for the files, for one piece, for what widgets keep and for changing that', () => {
  expect(DOOR_CALLS.filter((call) => /^(files?|store)/.test(call))).toEqual(['files', 'file', 'stores', 'store-ops']);
  expect(DOOR_CAN).toEqual(['app-widgets', 'calendar', 'people', 'files', 'stores', 'templates', 'panel-full', 'pages']);
  expect(HOME_CAN).toEqual(['widgets-2', 'stores', 'templates', 'panel-full', 'faces', 'pages']);
});

test('the door has a question for the templates of the house and one for changing them', () => {
  expect(DOOR_CALLS.filter((call) => call.startsWith('templates'))).toEqual(['templates', 'templates-ops']);
});

test('a full library of templates fits in an answer of the door, with what is said of each', () => {
  expect(DOOR_LIMITS.templates).toBe(640 * 1024);
  const line = { id: newTemplateId(), text: '', from: 'other', rev: 1_000_000, consent: 1_000_000 };
  const said = Buffer.byteLength(JSON.stringify({ revision: 1_000_000, paused: true, items: Array.from({ length: TEMPLATE_LIMITS.templates }, () => line), themes: {} }));
  expect(TEMPLATE_LIMITS.totalBytes + said).toBeLessThan(DOOR_LIMITS.templates);
});

test('one piece fits in an answer of the door, with what is said of it', () => {
  const piece = Buffer.alloc(FILE_LIMITS.piece).toString('base64');
  const answer = JSON.stringify({ data: piece, piece: 999, pieces: 999, type: 'image/svg+xml', total: FILE_LIMITS.bytes });
  expect(Buffer.byteLength(answer)).toBeLessThanOrEqual(DOOR_LIMITS.file);
});

test('as many full stores as one question may name fit in an answer of the door', () => {
  expect(STORES_ASKED.door * STORE_MAX.bytes).toBeLessThan(DOOR_LIMITS.file);
  expect(STORES_ASKED.home).toBeGreaterThanOrEqual(STORES_ASKED.door);
});

test('a change of what a widget keeps is as large through the door as the rules of a store say', () => {
  expect(DOOR_LIMITS.storeOps).toBe(STORE_MAX.awayWrite);
});
