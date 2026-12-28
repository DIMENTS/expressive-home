import { expect, test } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import { createTranslate } from '../../../src/i18n';
import '../../../src/ui/tiles/index';
import { boardMenuGroups, layoutGroup, sectionMenuGroups, tileMenuGroups } from '../../../src/ui/screens/edit-menus';

const nl = createTranslate('nl');
const en = createTranslate('en');

test('boardMenuGroups puts Layout right after Rename', () => {
  const groups = boardMenuGroups('Woonkamer', { index: 1, count: 3 }, null, nl);
  const board = groups[0]!;
  expect(board.kind).toBe('items');
  if (board.kind === 'items') {
    expect(board.items.map((item) => [item.id, item.label, item.icon])).toEqual([
      ['rename', 'Naam en icoon…', 'edit'],
      ['layout', 'Indeling…', 'grid_view'],
      ['look', 'Uiterlijk…', 'palette'],
      ['up', 'Hoger in de balk', 'arrow_upward'],
      ['down', 'Lager in de balk', 'arrow_downward'],
    ]);
  }
  const enGroups = boardMenuGroups('Outside', { index: 1, count: 3 }, null, en);
  const enBoard = enGroups[0]!;
  if (enBoard.kind === 'items') {
    expect(enBoard.items[1]).toEqual({ id: 'layout', label: 'Layout…', checked: null, icon: 'grid_view' });
  }
});

test('layoutGroup keeps standard up/down/other when flow is absent', () => {
  const group = layoutGroup('section', { column: 'left', first: false, last: false }, nl);
  expect(group.kind).toBe('items');
  if (group.kind === 'items') {
    expect(group.items.map((item) => [item.id, item.label, item.icon])).toEqual([
      ['rename', 'Naam en icoon…', 'edit'],
      ['show', 'Tonen als…', 'visibility'],
      ['up', 'Omhoog', 'arrow_upward'],
      ['down', 'Omlaag', 'arrow_downward'],
      ['other', 'Naar de andere kolom', 'arrow_forward'],
      ['remove', 'Sectie weghalen', 'delete'],
    ]);
  }
});

test('layoutGroup uses earlier/later and omits other in a flow grid', () => {
  const group = layoutGroup('section', { column: 'left', first: true, last: false, flow: { columns: 3 } }, nl);
  expect(group.kind).toBe('items');
  if (group.kind === 'items') {
    expect(group.items.map((item) => [item.id, item.label, item.icon, item.disabled ?? false])).toEqual([
      ['rename', 'Naam en icoon…', 'edit', false],
      ['show', 'Tonen als…', 'visibility', false],
      ['up', 'Eerder', 'arrow_back', true],
      ['down', 'Later', 'arrow_forward', false],
      ['remove', 'Sectie weghalen', 'delete', false],
    ]);
  }
});

test('sectionMenuGroups adds span options according to column count and display checks for sections only', () => {
  const oneCol = sectionMenuGroups('section', { column: 'left', first: true, last: true, flow: { columns: 1 }, frame: true, heading: true }, nl);
  expect(oneCol.map((g) => g.id)).toEqual(['layout', 'display']);

  const twoCols = sectionMenuGroups('section', { column: 'left', first: false, last: false, flow: { columns: 2, span: 'full' }, frame: false, heading: true }, nl);
  expect(twoCols.map((g) => [g.id, g.kind])).toEqual([['layout', 'items'], ['span', 'items'], ['display', 'checks']]);
  const span2 = twoCols[1]!;
  if (span2.kind === 'items') {
    expect(span2.items.map((i) => [i.id, i.checked])).toEqual([['span:1', false], ['span:full', true]]);
  }
  const display = twoCols[2]!;
  if (display.kind === 'checks') {
    expect(display.items.map((i) => [i.id, i.label, i.checked])).toEqual([
      ['toggle-frame', 'Kader tonen', false],
      ['toggle-heading', 'Kop tonen', true],
    ]);
  }

  const fourCols = sectionMenuGroups('section', { column: 'left', first: false, last: false, flow: { columns: 4, span: 3 } }, en);
  expect(fourCols.map((g) => g.id)).toEqual(['layout', 'span']);
  const span4 = fourCols[1]!;
  if (span4.kind === 'items') {
    expect(span4.items.map((i) => [i.id, i.label, i.checked])).toEqual([
      ['span:1', '1 column', false],
      ['span:2', '2 columns', false],
      ['span:3', '3 columns', true],
      ['span:full', 'Full width', false],
    ]);
  }

  const hero = sectionMenuGroups('hero', { column: 'left', first: true, last: false, flow: { columns: 3 }, frame: true, heading: true }, nl);
  expect(hero.map((g) => g.id)).toEqual(['layout', 'span']);
  const heroSpan = hero[1]!;
  if (heroSpan.kind === 'items') {
    expect(heroSpan.items.map((i) => [i.id, i.checked])).toEqual([['span:1', true], ['span:2', false], ['span:full', false]]);
  }
});

test('tileMenuGroups includes cols:3 and cols:4 and checks effectiveCols', () => {
  const light: TileSpec = { kind: 'light', id: 't-1', deviceId: 'd-1', dimCapabilityId: 'dim', onoffCapabilityId: 'onoff', size: 'wide', cols: 3 };
  const groups = tileMenuGroups(light, 'Lamp', { index: 0, count: 2 }, nl);
  const size = groups.find((g) => g.id === 'size')!;
  expect(size.kind).toBe('items');
  if (size.kind === 'items') {
    expect(size.items.map((i) => [i.id, i.label, i.checked, i.disabled ?? false])).toEqual([
      ['single', 'Enkel, zonder schuif', false, false],
      ['wide', 'Breed, met schuif', false, false],
      ['cols:3', '3 kolommen', true, false],
      ['cols:4', 'Volle breedte (4)', false, false],
    ]);
  }

  const multi: TileSpec = { kind: 'multi', id: 't-2', deviceId: 'd-2', capabilityIds: ['a', 'b', 'c'], size: 'wide' };
  const multiSize = tileMenuGroups(multi, 'Multi', { index: 0, count: 2 }, nl).find((g) => g.id === 'size')!;
  if (multiSize.kind === 'items') {
    expect(multiSize.items.map((i) => [i.id, i.checked, i.disabled ?? false])).toEqual([
      ['single', false, true],
      ['wide', true, false],
      ['cols:3', false, false],
      ['cols:4', false, false],
    ]);
  }
});

test('tileMenuGroups gives flow tiles a width group with auto and 1..4', () => {
  const flowAuto: TileSpec = { kind: 'flow', id: 'f-1', flowId: 'flow-1', flowKind: 'flow', size: 'single' };
  const autoSize = tileMenuGroups(flowAuto, 'Slapen', { index: 0, count: 2 }, nl).find((g) => g.id === 'size')!;
  expect(autoSize.kind).toBe('items');
  if (autoSize.kind === 'items') {
    expect(autoSize.title).toBe('Breedte');
    expect(autoSize.items.map((i) => [i.id, i.label, i.checked])).toEqual([
      ['cols:auto', 'Standaard', true],
      ['cols:1', 'Smal (1)', false],
      ['cols:2', 'Breed (2)', false],
      ['cols:3', '3 kolommen', false],
      ['cols:4', 'Volle breedte (4)', false],
    ]);
  }

  const flowOne: TileSpec = { ...flowAuto, cols: 1 };
  const oneSize = tileMenuGroups(flowOne, 'Slapen', { index: 0, count: 2 }, en).find((g) => g.id === 'size')!;
  if (oneSize.kind === 'items') {
    expect(oneSize.title).toBe('Width');
    expect(oneSize.items.map((i) => [i.id, i.checked])).toEqual([
      ['cols:auto', false],
      ['cols:1', true],
      ['cols:2', false],
      ['cols:3', false],
      ['cols:4', false],
    ]);
  }
});
