import { describe, expect, test } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import { createTranslate } from '../../../src/i18n';
import '../../../src/ui/tiles/index';
import { boardMenuGroups, goneMenuGroups, layoutGroup, planItems, sectionMenuGroups, tileMenuGroups } from '../../../src/ui/screens/edit-menus';

const nl = createTranslate('nl');
const en = createTranslate('en');

test('boardMenuGroups puts the greeting and the layout right after the name', () => {
  const groups = boardMenuGroups('Woonkamer', { index: 1, count: 3 }, null, nl);
  const board = groups[0]!;
  expect(board.kind).toBe('items');
  if (board.kind === 'items') {
    expect(board.items.map((item) => [item.id, item.label, item.icon])).toEqual([
      ['rename', 'Naam en icoon…', 'edit'],
      ['greeting', 'Begroeting…', 'sticky_note_2'],
      ['layout', 'Indeling…', 'grid_view'],
      ['look', 'Uiterlijk…', 'palette'],
      ['up', 'Hoger in de balk', 'arrow_upward'],
      ['down', 'Lager in de balk', 'arrow_downward'],
    ]);
  }
  const enGroups = boardMenuGroups('Outside', { index: 1, count: 3 }, null, en);
  const enBoard = enGroups[0]!;
  if (enBoard.kind === 'items') {
    expect(enBoard.items.slice(1, 3)).toEqual([
      { id: 'greeting', label: 'Greeting…', checked: null, icon: 'sticky_note_2' }, { id: 'layout', label: 'Layout…', checked: null, icon: 'grid_view' },
    ]);
  }
});

test('the menu of a dashboard says whether it stands outside the bar; the Overzicht always stands in it', () => {
  const bar = (groups: ReturnType<typeof boardMenuGroups>) => groups.find((g) => g.id === 'bar');
  const shown = boardMenuGroups('Buiten', { index: 1, count: 3, inBar: true }, null, nl);
  expect(shown.map((g) => [g.id, g.kind])).toEqual([['board', 'items'], ['bar', 'checks'], ['remove', 'items']]);
  expect(bar(shown)).toEqual({ kind: 'checks', id: 'bar', title: '', items: [{ id: 'bar', label: 'Niet in de balk', checked: false }] });
  expect(bar(boardMenuGroups('Outside', { index: 1, count: 3, inBar: false }, null, en))).toEqual({ kind: 'checks', id: 'bar', title: '', items: [{ id: 'bar', label: 'Not in the bar', checked: true }] });
  expect(bar(boardMenuGroups('Overzicht', { index: 0, count: 3, inBar: true }, { automatic: false }, nl))).toEqual({
    kind: 'checks', id: 'bar', title: '', items: [{ id: 'bar', label: 'Niet in de balk', checked: false, disabled: true, reason: 'Het Overzicht staat altijd in de balk.' }],
  });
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

describe('the photo behind a section, in its menu', () => {
  type Photo = { own: boolean; others: number };
  const items = (kind: 'section' | 'hero', photo?: Photo, more: { frame?: boolean; folded?: boolean } = {}, t = nl) => {
    const group = sectionMenuGroups(kind, { column: 'left', first: false, last: false, frame: true, heading: true, ...more, ...(photo ? { photo } : {}) }, t)[0]!;
    return group.kind === 'items' ? group.items : [];
  };
  const choice = (photo: Photo, more = {}, t = nl) => items('section', photo, more, t).find((item) => item.id === 'backdrop');

  test('it comes right after when the section is shown, and only where there are files to choose from', () => {
    expect(items('section', { own: false, others: 0 }).map((item) => item.id)).toEqual(['rename', 'show', 'backdrop', 'up', 'down', 'other', 'remove']);
    expect(choice({ own: false, others: 3 })).toEqual({ id: 'backdrop', label: 'Achtergrond…', checked: null, icon: 'wallpaper' });
    expect(items('section').map((item) => item.id)).not.toContain('backdrop');
    expect(items('hero', { own: false, others: 0 }).map((item) => item.id)).not.toContain('backdrop');
  });

  test('without its frame it cannot be chosen, and with four others on the dashboard neither, each with the reason', () => {
    for (const own of [true, false]) expect(choice({ own, others: 0 }, { frame: false })).toMatchObject({ disabled: true, reason: 'Zet eerst het kader aan.' });
    expect(choice({ own: false, others: 4 })).toMatchObject({ disabled: true, reason: 'Er staan al 4 foto’s op dit dashboard.' });
    expect(choice({ own: false, others: 4 }, {}, en)).toMatchObject({ disabled: true, reason: en('backdrop.full', { n: 4 }) });
    // one that has a photo can always change it
    expect(choice({ own: true, others: 4 })).toEqual({ id: 'backdrop', label: 'Achtergrond…', checked: null, icon: 'wallpaper' });
  });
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

test('the menu of a section has a tick to collapse it; while it is collapsed its heading is there whatever was chosen', () => {
  const place = { column: 'left', first: true, last: true, frame: true } as const;
  const display = (kind: 'section' | 'hero', partial: { heading: boolean; folded: boolean }, t = nl) => sectionMenuGroups(kind, { ...place, ...partial }, t).find((g) => g.id === 'display');
  const [frame, heading] = [{ id: 'toggle-frame', label: 'Kader tonen', checked: true }, { id: 'toggle-heading', label: 'Kop tonen' }];
  expect(display('section', { heading: false, folded: false })).toEqual({
    kind: 'checks', id: 'display', title: 'Weergave', items: [frame, { ...heading, checked: false }, { id: 'toggle-folded', label: 'Ingeklapt', checked: false }],
  });
  // what was chosen for the heading comes back once it is not collapsed any more
  for (const chosen of [true, false]) {
    expect(display('section', { heading: chosen, folded: true })).toEqual({
      kind: 'checks', id: 'display', title: 'Weergave', items: [
        frame, { ...heading, checked: true, disabled: true, reason: 'Een ingeklapte sectie toont altijd haar kop.' }, { id: 'toggle-folded', label: 'Ingeklapt', checked: true },
      ],
    });
  }
  const english = display('section', { heading: true, folded: true }, en)!;
  expect(english.kind === 'checks' && english.items.at(-1)).toEqual({ id: 'toggle-folded', label: 'Collapsed', checked: true });
  expect(display('hero', { heading: true, folded: false })).toBeUndefined();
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

test('the menu of a tile with an own widget offers only the widths that the widget can have, and says so of the rest', () => {
  const widget = (more: Partial<TileSpec> = {}) => ({ kind: 'widget', id: 'w-1', size: 'wide', widget: 'own:card', settings: {}, ...more }) as TileSpec;
  const sizes = (spec: TileSpec, cols?: readonly [1 | 2 | 3 | 4, 1 | 2 | 3 | 4], t = nl) => {
    const group = tileMenuGroups(spec, 'Card', { index: 0, count: 2 }, t, cols && { cols, rows: [1, 2], panel: false, full: false }).find((g) => g.id === 'size')!;
    return group.kind === 'items' ? group.items : [];
  };
  const off = (cols: readonly [1 | 2 | 3 | 4, 1 | 2 | 3 | 4]) => sizes(widget(), cols).filter((item) => item.disabled).map((item) => item.id);
  expect(off([2, 3])).toEqual(['single', 'cols:4']);
  expect(off([1, 1])).toEqual(['wide', 'cols:3', 'cols:4']);
  expect(off([4, 4])).toEqual(['single', 'wide', 'cols:3']);
  expect(off([1, 4])).toEqual([]);

  // every choice that is off says why, and the one a tile has stays ticked
  const four = widget({ cols: 4 });
  expect(sizes(four, [2, 3]).map((i) => [i.id, i.checked, i.reason])).toEqual([
    ['single', false, 'De widget kan deze maat niet aan.'], ['wide', false, undefined], ['cols:3', false, undefined], ['cols:4', true, 'De widget kan deze maat niet aan.'],
  ]);
  expect(sizes(four, [2, 3], en).at(-1)!.reason).toBe('The widget can’t take this size.');

  // a widget that says nothing of it, and any other tile, keep the menu they had
  expect(sizes(four)).toEqual([
    { id: 'single', label: 'Enkel', checked: false, disabled: false },
    { id: 'wide', label: 'Breed', checked: false, disabled: false },
    { id: 'cols:3', label: '3 kolommen', checked: false, disabled: false },
    { id: 'cols:4', label: 'Volle breedte (4)', checked: true, disabled: false },
  ]);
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

describe('the floor plan of a section', () => {
  const place = { column: 'left', first: true, last: false } as const;

  test('is made, or taken away, in its menu', () => {
    expect(planItems({ ...place, plan: { own: false, no: null } }, nl)).toEqual([{ id: 'make-plan', label: 'Plattegrond maken', checked: null, icon: 'map' }]);
    expect(planItems({ ...place, plan: { own: true, no: null } }, nl)).toEqual([{ id: 'remove-plan', label: 'Plattegrond weghalen', checked: null, icon: 'delete' }]);
    expect(planItems({ ...place, plan: { own: true, no: null } }, en).map(({ label }) => label)).toEqual(['Remove floor plan']);
  });

  test('cannot be made where there is no room for it, and the menu says why; one that is there can always go', () => {
    const why = (no: 'plan.limit.plans' | 'plan.limit.house' | 'plan.limit.tiles') => planItems({ ...place, plan: { own: false, no } }, nl).map(({ disabled, reason }) => [disabled, reason]);
    expect([why('plan.limit.plans'), why('plan.limit.house'), why('plan.limit.tiles')]).toEqual([
      [[true, 'Er kunnen hooguit 8 plattegronden in huis zijn.']], [[true, 'De plattegronden in huis zijn samen vol (512 kB).']], [[true, 'Een plattegrond kan hooguit 150 apparaten hebben.']],
    ]);
    expect(planItems({ ...place, plan: { own: true, no: 'plan.limit.plans' } }, nl)[0]!.disabled).toBeUndefined();
  });

  test('is not in the menu of a section that cannot have one', () => {
    expect(planItems(place, nl)).toEqual([]);
  });
});

test('of what is gone from the house there is only to take it away, under the name it had', () => {
  expect(goneMenuGroups('Lamp hal', nl)).toEqual([{ kind: 'items', id: 'remove', title: 'Lamp hal', items: [{ id: 'remove', label: 'Weghalen', checked: null, icon: 'delete' }] }]);
});
