import { beforeEach, describe, expect, test, vi } from 'vitest';
import { isDeviceTile, type DeviceTileSpec } from '../../src/dashboard/types';
import { t } from '../../src/i18n';
import { CONTROL_KINDS } from '../../src/templates/block-rules';
import { checkOn, readTemplate } from '../../src/templates/check';
import { askDevice, blocksFor, blocksOf, createTemplateEditor, type BlockPath, type TemplateEditor } from '../../src/templates/edit';
import { createTemplateScope } from '../../src/templates/scope';
import { BLOCK_KINDS, TEMPLATE_KINDS, type Block, type BlockKind } from '../../src/templates/types';
import { tileView } from '../../src/ui/model/tile-view';
import { tileOf } from '../helpers/every-tile';
import { inFace, ROUND_DIMMER } from '../helpers/template-texts';

const ID = 'tpl-0123456789abcdef';
const start = (text: string): TemplateEditor => createTemplateEditor({ id: ID, text });
const inFaces = (...blocks: string[]): TemplateEditor => start(inFace(blocks.join('')));
const textOf = (editor: TemplateEditor): string => editor.draft().text;
/** The kinds of the blocks of a face, with what is in them between brackets. */
const tree = (blocks: readonly Block[]): string => blocks.map(({ kind, text, children }) => `${text ?? kind}${children.length > 0 ? `(${tree(children)})` : ''}`).join(' ');
const shown = (editor: TemplateEditor, face = 0): string => tree(editor.draft().read.draft!.faces[face]!.blocks);
const codes = (editor: TemplateEditor): string[] => editor.draft().read.problems.map(({ code }) => code);
const text = (word: string): string => `<text>${word}</text>`;

describe('steps', () => {
  test('typing on is one of them, and everything else one of its own', () => {
    const editor = start('a');
    expect(editor.draft()).toMatchObject({ id: ID, text: 'a', canUndo: false, canRedo: false, changed: false });
    for (const typed of ['ab', 'abc', 'abcd']) editor.type(typed, 'word');
    editor.type('abcd e', 'next');
    editor.type('abcd e f');
    editor.type('abcd e f g');
    const seen: string[] = [];
    while (editor.draft().canUndo) { editor.undo(); seen.push(textOf(editor)); }
    expect(seen).toEqual(['abcd e f', 'abcd e', 'abcd', 'a']);
    editor.undo();
    expect(editor.draft()).toMatchObject({ text: 'a', canUndo: false, canRedo: true, changed: false });
  });

  test('go again after they were undone, until there is something new', () => {
    const editor = start('a');
    editor.type('b');
    editor.type('c');
    editor.undo();
    editor.undo();
    editor.redo();
    expect(editor.draft()).toMatchObject({ text: 'b', canUndo: true, canRedo: true, changed: true });
    editor.type('d');
    expect(editor.draft()).toMatchObject({ text: 'd', canRedo: false });
    editor.redo();
    expect(textOf(editor)).toBe('d');
    editor.undo();
    expect(textOf(editor)).toBe('b');
  });

  test('typing on after going back begins a step', () => {
    const editor = start('a');
    editor.type('ab', 'word');
    editor.type('abc');
    editor.undo();
    editor.type('abd', 'word');
    editor.undo();
    expect(textOf(editor)).toBe('ab');
  });

  test('what is typed in one field of a block is one of them, and so is a name', () => {
    const editor = inFaces(text('a'), '<name/>');
    const first = textOf(editor);
    for (const typed of ['ab', 'abc']) editor.setText([0, 0], typed, 'text');
    for (const typed of ['k', 'ko', 'kop']) editor.set([0, 0], 'part', typed, 'part');
    for (const typed of ['P', 'Pr']) editor.rename(typed, 'name');
    editor.undo();
    expect(editor.draft().read.draft!.name).toBe('Proef');
    editor.undo();
    expect([shown(editor), editor.draft().read.draft!.faces[0]!.blocks[0]!.part]).toEqual(['abc name', undefined]);
    editor.undo();
    expect([textOf(editor), editor.draft().canUndo]).toEqual([first, false]);
  });

  test('are a hundred at most, and none when nothing changes', () => {
    const editor = start('0');
    for (let i = 1; i <= 150; i += 1) editor.type(String(i));
    editor.type('150');
    let steps = 0;
    while (editor.draft().canUndo) { editor.undo(); steps += 1; }
    expect(steps).toBe(100);
    expect(textOf(editor)).toBe('50');
  });

  test('are told to who asks, for as long as they do', () => {
    const editor = inFaces('<name/>', '<value/>');
    const run = vi.fn();
    const stop = editor.subscribe(run);
    editor.move([0, 0], 'down');
    editor.type(textOf(editor));
    editor.move([0, 0], 'up');
    expect(run).toHaveBeenCalledTimes(1);
    editor.undo();
    editor.undo();
    expect(run).toHaveBeenCalledTimes(2);
    stop();
    editor.redo();
    expect(run).toHaveBeenCalledTimes(2);
  });

  test('what was read is kept until the text is another one', () => {
    const editor = inFaces('<name/>');
    expect(editor.draft()).toBe(editor.draft());
    expect(editor.draft().read).toBe(editor.draft().read);
    const before = editor.draft();
    editor.type(inFace('<value/>'));
    expect(before.text).toBe(inFace('<name/>'));
    expect(tree(before.read.draft!.faces[0]!.blocks)).toBe('name');
    expect(shown(editor)).toBe('value');
  });
});

test('the ends of its lines are the ones a field to type in has, so that every place is the same there', () => {
  const editor = start('a\r\nb\rc');
  expect(editor.draft()).toMatchObject({ text: 'a\nb\nc', changed: false });
  editor.type('a\r\nb\nc');
  expect(editor.draft()).toMatchObject({ canUndo: false, changed: false });
  editor.type('a\r\nd');
  expect(textOf(editor)).toBe('a\nd');
});

describe('when it is kept', () => {
  const text = '<template name="A" for="light">\n  <face size="small">\n    <name/>\n  </face>\n</template>\n';
  test('nothing is changed any more, and what was done before can still be undone', () => {
    const editor = createTemplateEditor({ id: 'a', text });
    const heard = vi.fn();
    editor.subscribe(heard);
    editor.rename('B');
    editor.rename('C');
    heard.mockClear();
    editor.saved(editor.draft().text);
    expect([editor.draft().changed, editor.draft().canUndo, heard.mock.calls.length]).toEqual([false, true, 1]);
    editor.undo();
    expect([editor.draft().changed, editor.draft().read.draft!.name]).toEqual([true, 'B']);
    editor.redo();
    expect(editor.draft().changed).toBe(false);
  });

  test('what was done since then is still a change', () => {
    const editor = createTemplateEditor({ id: 'a', text });
    editor.rename('B');
    const { text: sent } = editor.draft();
    editor.rename('C');
    editor.saved(sent);
    expect(editor.draft().changed).toBe(true);
    editor.undo();
    expect(editor.draft().changed).toBe(false);
  });
});

describe('written the way it is kept', () => {
  test('is no step and no change', () => {
    const editor = start(inFace('<name/>'));
    editor.tidy();
    expect(textOf(editor)).toBe('<template name="Proef" for="any">\n  <face size="small">\n    <name/>\n  </face>\n</template>');
    expect(editor.draft()).toMatchObject({ canUndo: false, changed: false });
    editor.type(inFace('<value/>'));
    editor.tidy();
    expect(textOf(editor)).toContain('\n    <value/>\n');
    expect(editor.draft().changed).toBe(true);
    editor.undo();
    expect(textOf(editor)).toContain('\n    <name/>\n');
    editor.redo();
    expect(textOf(editor)).toContain('\n    <value/>\n');
  });

  test('is not done to a text that cannot be read', () => {
    const editor = start('<template name="A" for="any"><face');
    editor.tidy();
    expect(textOf(editor)).toBe('<template name="A" for="any"><face');
  });
});

describe('moving', () => {
  const NESTED = [text('a'), '<row><text>b</text><text>c</text></row>', '<stack/>', text('d')];
  let editor: TemplateEditor;
  beforeEach(() => { editor = inFaces(...NESTED); });

  test('up and down among its brothers, and not past them', () => {
    expect(editor.move([0, 1], 'up')).toEqual([0, 0]);
    expect(shown(editor)).toBe('row(b c) a stack d');
    expect(editor.move([0, 0], 'down')).toEqual([0, 1]);
    expect(editor.move([0, 1, 0], 'down')).toEqual([0, 1, 1]);
    expect(shown(editor)).toBe('a row(c b) stack d');
    const before = textOf(editor);
    for (const [path, where] of [[[0, 0], 'up'], [[0, 3], 'down'], [[0, 1, 0], 'up'], [[0, 1, 1], 'down']] as const) {
      expect(editor.canMove(path, where)).toBe(false);
      expect(editor.move(path, where)).toBeNull();
    }
    expect(textOf(editor)).toBe(before);
    editor.undo();
    editor.undo();
    editor.undo();
    expect(editor.draft()).toMatchObject({ canUndo: false, changed: false });
  });

  test('into the block above it, as the last one there', () => {
    expect(editor.canMove([0, 2], 'in')).toBe(true);
    expect(editor.move([0, 2], 'in')).toEqual([0, 1, 2]);
    expect(shown(editor)).toBe('a row(b c stack) d');
    // a text holds no blocks, and above the first one there is nothing
    expect(editor.move([0, 0], 'in')).toBeNull();
    expect(editor.move([0, 1], 'in')).toBeNull();
  });

  test('out of its block, behind that; what stands in a face goes no further', () => {
    expect(editor.move([0, 1, 0], 'out')).toEqual([0, 2]);
    expect(shown(editor)).toBe('a row(c) b stack d');
    expect(editor.move([0, 0], 'out')).toBeNull();
    expect(editor.move([0], 'down')).toBeNull();
    expect(editor.move([0, 9], 'up')).toBeNull();
    expect(editor.move([], 'up')).toBeNull();
  });

  test('to where it is let go: before what stands there now, or behind the last', () => {
    expect(editor.move([0, 0], { to: [0, 1, 1] })).toEqual([0, 0, 1]);
    expect(shown(editor)).toBe('row(b a c) stack d');
    expect(editor.move([0, 0, 0], { to: [0, 3] })).toEqual([0, 3]);
    expect(shown(editor)).toBe('row(a c) stack d b');
    expect(editor.move([0, 0], { to: [0, 2] })).toEqual([0, 1]);
    expect(shown(editor)).toBe('stack row(a c) d b');
    expect(editor.move([0, 3], { to: [0, 0, 0] })).toEqual([0, 0, 0]);
    expect(shown(editor)).toBe('stack(b) row(a c) d');
    // where it stands already, which is before the next one too
    const before = textOf(editor);
    expect([editor.move([0, 1], { to: [0, 1] }), editor.move([0, 1], { to: [0, 2] })]).toEqual([[0, 1], [0, 1]]);
    expect(textOf(editor)).toBe(before);
  });

  test('never in itself, and nowhere that is not there', () => {
    for (const to of [[0, 1, 0], [0, 1, 1], [0, 5], [1, 0], [0], [], [0, 0, 0], [0, -1]]) {
      expect(editor.canMove([0, 1], { to })).toBe(false);
      expect(editor.move([0, 1], { to })).toBeNull();
    }
    expect(editor.draft().changed).toBe(false);
  });

  test('from one face to another', () => {
    const dimmer = start(ROUND_DIMMER);
    expect(dimmer.move([0, 0, 1, 2], { to: [1, 0, 2] })).toEqual([1, 0, 2]);
    expect([shown(dimmer, 0), shown(dimmer, 1)]).toEqual([
      'row(dial(icon) stack({if active}{dim}{else}Uit{end} name))',
      'stack(row(dial(icon) {if active}{dim}{else}Uit{end}) name {if active}Aan{else}was {dim}{end})',
    ]);
  });

  test('a dial and a ring have room for one, and never for a control', () => {
    const round = inFaces('<dial/>', '<icon/>', '<name/>', '<toggle/>', '<stack><slider/></stack>');
    expect(round.move([0, 1], 'in')).toEqual([0, 0, 0]);
    expect(round.move([0, 1], 'in')).toBeNull();
    expect(round.move([0, 1], { to: [0, 0, 0] })).toBeNull();
    round.remove([0, 0, 0]);
    round.move([0, 1], { to: [0, 0] });
    expect(shown(round)).toBe('name dial toggle stack(slider)');
    expect(round.move([0, 2], 'in')).toBeNull();
    expect(round.move([0, 3], { to: [0, 1, 0] })).toBeNull();
    // what stands in it does not come out of a ring that is itself the only one in another
    const deep = inFaces('<dial><ring><icon/></ring></dial>');
    expect(deep.move([0, 0, 0, 0], 'out')).toBeNull();
  });

  test('not so deep that nothing would be drawn, and not over what a face can have', () => {
    const deep = inFaces('<stack><stack><stack><stack><stack><name/></stack></stack></stack></stack></stack>', '<row><icon/></row>');
    expect(deep.move([0, 1], { to: [0, 0, 0, 0, 0, 0, 0] })).toBeNull();
    expect(deep.move([0, 1], { to: [0, 0, 0, 0, 0, 0] })).toEqual([0, 0, 0, 0, 0, 0]);
    const charts = start('<template name="A" for="any"><face size="small"><chart/><chart/></face><face size="wide"><chart/><name/></face></template>');
    expect(charts.canMove([1, 0], { to: [0, 0] })).toBe(false);
    expect(charts.move([1, 0], { to: [0, 0] })).toBeNull();
    // in a face with too many already nothing gets worse by another order
    const many = inFaces('<chart/><chart/><chart/><name/>');
    expect(many.move([0, 3], 'up')).toEqual([0, 2]);
  });

  test('the comment that stands before a block goes along, and any other stays', () => {
    const told = inFaces('<!-- first --><name/><!-- one --><!-- two --><value/><!-- last -->');
    const order = () => [...textOf(told).matchAll(/<!-- (\w+)|<(name|value|icon)/g)].map(([, comment, kind]) => comment ?? kind);
    told.move([0, 1], 'up');
    expect(order()).toEqual(['one', 'two', 'value', 'first', 'name', 'last']);
    told.add([0], 'icon');
    expect(order()).toEqual(['one', 'two', 'value', 'first', 'name', 'icon', 'last']);
    // nobody loses what is not on the screen
    told.remove([0, 0]);
    expect(order()).toEqual(['one', 'two', 'first', 'name', 'icon', 'last']);
  });
});

describe('adding and taking away', () => {
  test('in what is chosen, or beside it where it does not hold blocks', () => {
    const editor = inFaces('<row><icon/></row>', '<name/>');
    expect(editor.add([0], 'spacer')).toEqual([0, 2]);
    expect(editor.add([0, 0], 'value')).toEqual([0, 0, 1]);
    expect(editor.add([0, 0, 0], 'text', { text: 'Hoi', props: { size: 'l' } })).toEqual([0, 0, 1]);
    expect(shown(editor)).toBe('row(icon Hoi value) name spacer');
    expect(textOf(editor)).toContain('<text size="l">Hoi</text>');
    editor.undo();
    expect(shown(editor)).toBe('row(icon value) name spacer');
  });

  test('beside a dial that is full, or for a control beside one that is empty', () => {
    const editor = inFaces('<row><dial/></row>');
    expect(editor.add([0, 0, 0], 'toggle')).toEqual([0, 0, 1]);
    expect(editor.add([0, 0, 0], 'icon')).toEqual([0, 0, 0, 0]);
    expect(editor.add([0, 0, 0], 'name')).toEqual([0, 0, 1]);
    // beside the icon in it there is no room either
    expect(editor.add([0, 0, 0, 0], 'value')).toEqual([0, 0, 1]);
    expect(shown(editor)).toBe('row(dial(icon) value name toggle)');
  });

  test('not over what a face can have, nor where there is nothing', () => {
    const editor = inFaces('<chart/><chart/>');
    const before = textOf(editor);
    expect([editor.canAdd([0], 'chart'), editor.add([0], 'chart'), editor.add([0, 1], 'chart')]).toEqual([false, null, null]);
    expect([editor.add([3], 'name'), editor.add([], 'name'), editor.canAdd([0, 7], 'name')]).toEqual([null, null, false]);
    expect(editor.canAdd([0], 'name')).toBe(true);
    expect(textOf(editor)).toBe(before);
    const full = inFaces('<name/>'.repeat(40));
    expect(full.add([0], 'name')).toBeNull();
  });

  test('taking one away chooses the next, or else what it stood in', () => {
    const editor = inFaces('<row><icon/><name/></row>', '<value/>');
    expect(editor.remove([0, 0, 0])).toEqual([0, 0, 0]);
    expect(editor.remove([0, 0, 0])).toEqual([0, 0]);
    expect(editor.remove([0, 0])).toEqual([0, 0]);
    expect(editor.remove([0, 0])).toEqual([0]);
    expect(shown(editor)).toBe('');
    expect([editor.remove([0]), editor.remove([0, 0]), editor.remove([])]).toEqual([null, null, null]);
  });
});

describe('what a block says', () => {
  const VALUES: Readonly<Record<string, string>> = {
    of: 'dim', size: 'xl', align: 'center', colour: 'muted', when: 'dim < 50 & "x"', part: 'kop', gap: 'l', justify: 'between', wrap: 'true', columns: '3', name: 'home', src: 'asset:auto',
    unit: 'small', places: '0', lines: '2', fit: 'contain', ratio: '4:3', range: '24h', fill: 'true', min: '-5', max: '40', icon: 'bolt',
  };

  test.each(Object.entries(VALUES))('%s can be set and taken away', (prop, value) => {
    const kind = BLOCK_KINDS.find((one) => ['icon', 'value', 'text', 'image', 'chart', 'bar', 'chip', 'row', 'grid'].includes(one) && setsOn(one, prop))!;
    const editor = inFaces(`<${kind}/>`);
    const empty = textOf(inTidy(inFace(`<${kind}/>`)));
    editor.set([0, 0], prop, value);
    const block = editor.draft().read.draft!.faces[0]!.blocks[0]!;
    // a condition with a mistake in it is kept too, but it is none
    if (prop !== 'when') expect({ ...block, ...block.own }).toHaveProperty(prop, value);
    expect(editor.draft().read.markup.root!.children[0]).toMatchObject({ children: [{ props: [{ name: prop, value }] }] });
    const step = textOf(editor);
    editor.set([0, 0], prop, value);
    expect(textOf(editor)).toBe(step);
    editor.set([0, 0], prop, null);
    expect(textOf(editor)).toBe(empty);
    editor.undo();
    editor.undo();
    expect(editor.draft().canUndo).toBe(false);
  });

  test('two properties that are one choice are one step, and the next choice is another', () => {
    const editor = inFaces('<icon name="pets"/>', '<icon/>');
    editor.setAll([0, 0], { name: null, src: 'asset:boot' });
    expect(textOf(editor)).toContain('<icon src="asset:boot"/><icon/>'.replace('><', '>\n    <'));
    editor.setAll([0, 0], { name: 'bolt', src: null });
    editor.setAll([0, 1], { name: 'air', src: null });
    // what says so already is no step
    editor.setAll([0, 1], { name: 'air', src: null });
    const names = (): unknown[] => editor.draft().read.draft!.faces[0]!.blocks.map(({ own }) => own);
    const steps = [names()];
    while (editor.draft().canUndo) { editor.undo(); steps.push(names()); }
    expect(steps).toEqual([[{ name: 'bolt' }, { name: 'air' }], [{ name: 'bolt' }, {}], [{ src: 'asset:boot' }, {}], [{ name: 'pets' }, {}]]);
  });

  test('a value that cannot be is kept, and is among the mistakes', () => {
    const editor = inFaces('<name size="s"/>');
    editor.set([0, 0], 'size', 'huge');
    expect(textOf(editor)).toContain('<name size="huge"/>');
    expect(codes(editor)).toEqual(['badOption']);
    // the blocks can still be changed
    expect(editor.add([0, 0], 'value')).toEqual([0, 1]);
    editor.set([0, 0], 'size', 'l');
    expect(codes(editor)).toEqual([]);
  });

  test('for which tiles a face is, is one too', () => {
    const editor = inFaces('<name/>');
    editor.set([0], 'size', 'small wide');
    expect(editor.draft().read.template!.faces[0]!.sizes).toEqual(['small', 'wide']);
    editor.set([4], 'size', 'tall');
    expect(textOf(editor)).not.toContain('tall');
  });

  test('its text can have every sign in it', () => {
    const editor = inFaces('<text size="l"><!-- why -->a {dim}</text>', '<name/>', '<chip/>');
    const said = 'a < b & c > d {if dim < 50}"laag"{end} <!-- </text> &lt;';
    editor.setText([0, 0], said);
    editor.setText([0, 2], 'pil');
    const [first, , chip] = editor.draft().read.template!.faces[0]!.blocks;
    expect([first!.text, chip!.text]).toEqual([said, 'pil']);
    expect(textOf(editor)).toContain('<!-- why -->');
    editor.setText([0, 0], '');
    expect(editor.draft().read.template!.faces[0]!.blocks[0]!.text).toBe('');
    // a name says itself what it is
    const before = textOf(editor);
    editor.setText([0, 1], 'x');
    editor.setText([0, 2], 'pil');
    expect(textOf(editor)).toBe(before);
  });
});

describe('what the template says of itself', () => {
  test('its name, what it is for and its own CSS', () => {
    const editor = start(ROUND_DIMMER);
    editor.rename('Mijn "dimmer" & meer');
    editor.kinds(['light', 'switch']);
    editor.css('::part(kop) { color: var(--c-primary) }\n');
    expect(editor.draft().read.template).toMatchObject({ name: 'Mijn "dimmer" & meer', kinds: ['light', 'switch'], css: '::part(kop) { color: var(--c-primary) }\n' });
    editor.css('a::after { content: "</css><x>" }');
    expect(editor.draft().read.problems).toEqual([]);
    expect(editor.draft().read.template!.css).toBe('a::after { content: "<\\/css><x>" }');
    editor.css(' ');
    expect(textOf(editor)).not.toContain('css');
    for (let i = 0; i < 5; i += 1) editor.undo();
    expect(textOf(editor)).toBe(ROUND_DIMMER);
    expect(editor.draft().canUndo).toBe(false);
  });

  test('CSS in more than one place becomes one', () => {
    const editor = start('<template name="A" for="any"><css>a</css><face size="small"/><css>b</css></template>');
    editor.css('c');
    expect(textOf(editor).match(/<css>/g)).toHaveLength(1);
    expect(editor.draft().read.template!.css).toBe('c');
  });

  test('a face for another size begins as the one that is drawn there now', () => {
    const editor = start(ROUND_DIMMER);
    expect(editor.addFace('large')).toEqual([1]);
    const { faces } = editor.draft().read.template!;
    expect(faces.map(({ sizes }) => sizes)).toEqual([['wide'], ['large'], ['small']]);
    expect(shown(editor, 1)).toBe(shown(editor, 0));
    expect(editor.addFace('tall')).toEqual([3]);
    expect(shown(editor, 3)).toBe(shown(editor, 2));
    // that one is there already
    const before = textOf(editor);
    expect(editor.addFace('tall')).toEqual([3]);
    expect(textOf(editor)).toBe(before);
  });

  test('a size that shares a face gets one of its own', () => {
    const editor = start(inFace('<name/>', { size: 'small wide' }));
    expect(editor.addFace('wide')).toEqual([1]);
    expect(editor.draft().read.template!.faces.map(({ sizes, blocks }) => [sizes, tree(blocks)])).toEqual([[['small'], 'name'], [['wide'], 'name']]);
    // a face for what is smaller than all of them begins as the first
    const wide = start(inFace('<value/>', { size: 'wide' }));
    expect(wide.addFace('small')).toEqual([1]);
    expect(shown(wide, 1)).toBe('value');
  });

  test('a face goes, but not the last one', () => {
    const editor = start(ROUND_DIMMER);
    editor.removeFace(0);
    expect(editor.draft().read.template!.faces.map(({ sizes }) => sizes)).toEqual([['small']]);
    const before = textOf(editor);
    editor.removeFace(0);
    editor.removeFace(3);
    expect(textOf(editor)).toBe(before);
  });

  test('the devices it asks for, by a name that is changed everywhere', () => {
    const editor = start(inFace('<value of="dim"/><value of="outside.measure_temperature" when="outside and outside.measure_temperature &gt; 5"/><text>{outside} {dim} outside</text>', { size: 'small wide' }));
    editor.setSlot(null, { name: 'outside', label: 'Ter vergelijking', kinds: ['sensor', 'climate'], optional: true });
    const [slot] = editor.draft().read.template!.slots;
    expect(slot).toMatchObject({ name: 'outside', label: 'Ter vergelijking', kinds: ['sensor', 'climate'], optional: true });
    editor.setSlot(0, { name: 'garden', label: 'Tuin', kinds: ['any'], optional: false });
    expect(textOf(editor)).toContain('<slot name="garden" label="Tuin"/>');
    expect(textOf(editor)).toContain('<value of="garden.measure_temperature" when="garden and garden.measure_temperature > 5"/>');
    expect(textOf(editor)).toContain('<text>{garden} {dim} outside</text>');
    expect(textOf(editor)).toContain('<value of="dim"/>');
    // a name that a value has already, or that is there, is not taken over
    editor.setSlot(null, { name: 'dim', label: 'Dim', kinds: [], optional: false });
    editor.setSlot(null, { name: 'garden', label: 'Tuin', kinds: [], optional: false });
    editor.setSlot(1, null);
    expect(editor.draft().read.template!.slots).toHaveLength(1);
    editor.setSlot(0, null);
    expect(editor.draft().read.template!.slots).toEqual([]);
    editor.undo();
    editor.undo();
    editor.undo();
    expect(editor.draft().canUndo).toBe(false);
  });

  test('two of them with one name are each changed and taken away by themselves, and the blocks keep that name', () => {
    const editor = start(inFace('<text>{buiten}</text>', { before: '<slot name="buiten" label="Eerste" for="sensor"/><slot name="buiten" label="Tweede"/>' }));
    const slots = (): string[] => textOf(editor).match(/<slot[^>]*>/g)!;
    editor.setSlot(1, { label: 'Ander' });
    expect(slots()).toEqual(['<slot name="buiten" for="sensor" label="Eerste"/>', '<slot name="buiten" label="Ander"/>']);
    editor.setSlot(1, { name: 'binnen' });
    expect([slots(), shown(editor)]).toEqual([['<slot name="buiten" for="sensor" label="Eerste"/>', '<slot name="binnen" label="Ander"/>'], '{buiten}']);
    // now it is the only one
    editor.setSlot(0, { name: 'tuin' });
    expect([slots()[0], shown(editor)]).toEqual(['<slot name="tuin" for="sensor" label="Eerste"/>', '{tuin}']);
    editor.undo();
    editor.undo();
    editor.setSlot(1, null);
    expect(slots()).toEqual(['<slot name="buiten" for="sensor" label="Eerste"/>']);
  });

  test('one with a name it cannot have can say the rest, and gets another name', () => {
    const editor = start(inFace('<text>{Buiten} {dim}</text>', { before: '<slot name="Buiten" for="lamp"/><slot name="dim" label="Licht"/><slot name="" label=""/><slot name="" label=""/>' }));
    const slots = (): string[] => textOf(editor).match(/<slot[^>]*>/g)!;
    editor.setSlot(0, { name: 'Tuin', label: 'Tuinhuis' });
    // what is not said stays as it is, a mistake too
    expect(slots()[0]).toBe('<slot name="Buiten" for="lamp" label="Tuinhuis"/>');
    editor.setSlot(0, { kinds: ['sensor'], optional: true });
    expect(slots()[0]).toBe('<slot name="Buiten" for="sensor" label="Tuinhuis" optional="true"/>');
    editor.setSlot(0, { name: 'buiten' });
    // a value of the tile itself was never this device
    editor.setSlot(1, { name: 'licht' });
    editor.setSlot(3, { name: 'lamp', label: 'Lamp' });
    expect([slots().slice(1), shown(editor)]).toEqual([['<slot name="licht" label="Licht"/>', '<slot name="" label=""/>', '<slot name="lamp" label="Lamp"/>'], '{buiten} {dim}']);
  });

  test('one of them that is typed is one step, also where its name stands', () => {
    const editor = start(inFace('<text>{lamp}</text>', { before: '<slot name="lamp" label="Lamp"/>' }));
    const slot = { label: 'Lamp', kinds: [], optional: false };
    editor.setSlot(0, { ...slot, name: 'lampe' }, 'slot');
    editor.setSlot(0, { ...slot, name: 'lampen' }, 'slot');
    expect(shown(editor)).toBe('{lampen}');
    editor.undo();
    expect([shown(editor), editor.draft().canUndo]).toEqual(['{lamp}', false]);
  });

  test('one more has a name that is free, and there is an end to them', () => {
    const editor = inFaces(text('a'));
    expect([askDevice(editor, 'Apparaat'), askDevice(editor, 'Apparaat')]).toEqual(['apparaat', 'apparaat2']);
    expect(editor.draft().read.draft!.slots.map(({ name, label }) => [name, label])).toEqual([['apparaat', 'Apparaat'], ['apparaat2', 'Apparaat']]);
    for (let i = 3; i <= 8; i += 1) expect(askDevice(editor, 'Apparaat')).toBe(`apparaat${i}`);
    const full = textOf(editor);
    expect([askDevice(editor, 'Apparaat'), textOf(editor)]).toEqual([null, full]);
    editor.type('<template');
    expect(askDevice(editor, 'Apparaat')).toBeNull();
  });

  test('a mistake is mended as it is told, also where the rest cannot be read', () => {
    const editor = start(inFace('<value>'));
    const [problem] = editor.draft().read.problems;
    expect(problem!.fix).toBeDefined();
    editor.mend(problem!.fix!);
    expect(textOf(editor)).toBe(inFace('<value/>'));
    editor.undo();
    expect(textOf(editor)).toBe(inFace('<value>'));
  });
});

test('with a mistake that hides what stands where the blocks stay as they are, and typing goes on', () => {
  const broken = inFace('<row><name></row><value/>');
  const editor = start(broken);
  expect(editor.draft().read.markup.problems).not.toEqual([]);
  const run = vi.fn();
  editor.subscribe(run);
  expect([editor.move([0, 1], 'up'), editor.move([0, 1], { to: [0, 0] }), editor.add([0], 'name'), editor.remove([0, 0]), editor.addFace('large')]).toEqual([null, null, null, null, null]);
  expect([editor.canMove([0, 1], 'up'), editor.canAdd([0], 'name'), editor.readable()]).toEqual([false, false, false]);
  editor.set([0, 0], 'gap', 's');
  editor.setText([0, 0], 'x');
  editor.rename('B');
  editor.kinds(['light']);
  editor.css('a');
  editor.removeFace(0);
  editor.setSlot(null, { name: 'x', label: 'X', kinds: ['any'], optional: false });
  expect(run).not.toHaveBeenCalled();
  editor.type(broken.replace('<name>', '<name/>'));
  expect(editor.readable()).toBe(true);
  expect(editor.move([0, 1], 'up')).toEqual([0, 0]);
});

test('a round dimmer can be made of nothing, block by block', () => {
  const editor = start('<template name="Ronde dimmer" for="light"><face size="wide"/></template>');
  const add = (at: BlockPath, kind: BlockKind, props: Record<string, string> = {}, said?: string) => editor.add(at, kind, { props, ...(said === undefined ? {} : { text: said }) })!;
  const row = add([0], 'row', { gap: 'm' });
  const dial = add(row, 'dial', { of: 'dim', size: 'l' });
  add(dial, 'icon');
  const stack = add(row, 'stack', { gap: 'none' });
  add(stack, 'text', { size: 'xl' }, '{if active}{dim}{else}Uit{end}');
  add(stack, 'name');
  add(stack, 'text', { size: 's' }, '{if active}Aan{else}was {dim}{end}');
  expect(`${ROUND_DIMMER.split('  <face size="small">')[0]}</template>`).toBe(textOf(editor));
});

test('while it cannot be read, what stood in it before is still known', () => {
  const editor = inFaces('<name/>');
  const kinds = (): string[] => (editor.draft().tree ? blocksOf(blocksOf(editor.draft().tree!)[0]!).map(({ tag }) => tag) : []);
  const right = textOf(editor);
  editor.type(right.replace('<name/>', '<state/><icon/>'), 'typing');
  expect(kinds()).toEqual(['state', 'icon']);
  editor.type(right.replace('<name/>', '<state/><icon'), 'typing');
  expect([editor.readable(), kinds()]).toEqual([false, ['state', 'icon']]);
  editor.undo();
  expect([editor.readable(), kinds()]).toEqual([true, ['name']]);
  expect(start('<template').draft().tree).toBeNull();
});

test('what stands in a tag is counted as a path counts it, also what is not right', () => {
  const editor = inFaces('<row>', text('a'), '<!-- b --><blok/><icon name="nee"/></row>', '<name/>');
  const { root } = editor.draft().read.markup;
  const [face] = blocksOf(root!);
  expect(blocksOf(face!).map(({ tag }) => tag)).toEqual(['row', 'name']);
  expect(blocksOf(blocksOf(face!)[0]!).map(({ tag }) => tag)).toEqual(['text', 'icon']);
  editor.set([0, 0, 1], 'name', null);
  expect(textOf(editor)).toContain('<icon/>');
});

describe('the blocks there are for a tile', () => {
  test('a sensor has nothing to set, and anything can be on any other', () => {
    expect(blocksFor(['any'], 'face')).toEqual(BLOCK_KINDS);
    expect(blocksFor(['sensor'], 'face')).toEqual(BLOCK_KINDS.filter((kind) => !['dial', 'slider', 'toggle', 'buttons'].includes(kind)));
    expect(blocksFor(['sensor', 'light'], 'face')).toEqual(BLOCK_KINDS);
    expect(blocksFor(['guard'], 'row').filter((kind) => CONTROL_KINDS.includes(kind))).toEqual(['buttons']);
    expect(blocksFor([], 'face')).toEqual(blocksFor(['any'], 'face'));
  });

  test('in a dial and a ring none that is set, and in what holds no blocks none at all', () => {
    for (const round of ['dial', 'ring'] as const) expect(blocksFor(['any'], round)).toEqual(BLOCK_KINDS.filter((kind) => !CONTROL_KINDS.includes(kind)));
    for (const none of ['text', 'chip', 'icon', 'spacer', 'slider'] as const) expect(blocksFor(['any'], none)).toEqual([]);
  });

  test.each(TEMPLATE_KINDS.filter((kind) => kind !== 'flow'))('what a %s can set by itself is among them', (kind) => {
    const { device, spec } = tileOf(kind);
    if (!device || !isDeviceTile(spec)) throw new Error('no device');
    const names = createTemplateScope({ spec, device, view: tileView(spec as DeviceTileSpec, device, t), slots: {}, now: new Date(), t, snapshot: null, getDevice: () => device, net: null }).names();
    const works = CONTROL_KINDS.filter((control) => checkOn(readTemplate(inFace(`<${control}/>`)), { spec, device, slots: {}, names }).length === 0);
    expect(blocksFor([kind], 'face')).toEqual(expect.arrayContaining(works));
  });
});

function setsOn(kind: BlockKind, prop: string): boolean {
  return readTemplate(inFace(`<${kind} ${prop}="x"/>`)).problems.every(({ code }) => code !== 'unknownProp');
}
function inTidy(source: string): TemplateEditor {
  const editor = start(source);
  editor.tidy();
  return editor;
}
