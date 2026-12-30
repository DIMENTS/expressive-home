import { afterEach, expect, test, vi } from 'vitest';
import { isKnownKind } from '../../src/dashboard/types';
import { isStarterId, isTemplateId, newTemplateId, WIDGET_USE } from '../../src/templates/ids';
import { BLOCK_KINDS, TEMPLATE_KINDS, TEMPLATE_LIMITS } from '../../src/templates/types';
import { VALUE_TEXT_LIMITS } from '../../src/value-text/types';
import { TILE_KINDS } from '../helpers/every-tile';

afterEach(() => { vi.unstubAllGlobals(); });

test('a template can be for every kind of tile but a camera and a widget', () => {
  expect([...TEMPLATE_KINDS].sort()).toEqual(TILE_KINDS.filter((kind) => kind !== 'camera' && kind !== 'widget').sort());
  expect(TEMPLATE_KINDS.every(isKnownKind)).toBe(true);
  expect(new Set(TEMPLATE_KINDS).size).toBe(TEMPLATE_KINDS.length);
});

test('every kind of block is there once', () => {
  expect(BLOCK_KINDS).toHaveLength(19);
  expect(new Set(BLOCK_KINDS).size).toBe(BLOCK_KINDS.length);
});

test('a template names as many devices as a text with values does', () => {
  expect(TEMPLATE_LIMITS.slots).toBe(VALUE_TEXT_LIMITS.slots);
});

test('a new id is short text of its own, made without what only a secure page has', () => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto), randomUUID: () => { throw new Error('only on a secure origin'); } });
  const ids = Array.from({ length: 1000 }, () => newTemplateId());
  expect(new Set(ids).size).toBe(1000);
  for (const id of ids) {
    expect(id).toMatch(/^tpl-[a-z0-9]{16}$/);
    expect([isTemplateId(id), isStarterId(id)]).toEqual([true, false]);
  }
});

test('an id is of a template that was made or of one to start from, and of nothing else', () => {
  expect(isTemplateId('tpl-0123456789abcdef')).toBe(true);
  expect([isTemplateId('tpl-start-ring'), isStarterId('tpl-start-ring')]).toEqual([true, true]);
  const wrong = [
    'tpl-', 'tpl-ABCDEFGHIJKLMNOP', 'tpl-0123456789abcde', 'tpl-0123456789abcdefg', 'tpl-start-', 'tpl-start-Ring', 'widget:x', '__proto__', 'constructor', `tpl-${'a'.repeat(200)}`, `tpl-start-${'a'.repeat(200)}`,
    ' tpl-0123456789abcdef', 'tpl-0123456789abcdef\n', '', null, undefined, 7, ['tpl-0123456789abcdef'], {},
  ];
  for (const raw of wrong) expect(isTemplateId(raw), String(raw)).toBe(false);
  expect(isStarterId('tpl-0123456789abcdef')).toBe(false);
});

test('what names a widget is never an id of a template', () => {
  expect(isTemplateId(`${WIDGET_USE}0123456789abcdef`)).toBe(false);
});
