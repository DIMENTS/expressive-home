import { describe, expect, test } from 'vitest';
import { blockRules, propsOf } from '../../src/templates/block-rules';
import { checkTemplate, readTemplate, readWhen, writeTemplate } from '../../src/templates/check';
import { readMarkup } from '../../src/templates/markup';
import type { TemplateProblem } from '../../src/templates/problems';
import { BLOCK_KINDS, TEMPLATE_KINDS, type Block, type BlockKind } from '../../src/templates/types';
import { inFace, ROUND_DIMMER } from '../helpers/template-texts';

const problemsOf = (text: string): readonly TemplateProblem[] => readTemplate(text).problems;
const codes = (text: string): string[] => problemsOf(text).map(({ code }) => code);
/** What is wrong with blocks in the face of a template that is right for the rest. */
const inside = (blocks: string, more?: Parameters<typeof inFace>[1]) => problemsOf(inFace(blocks, more)).map(({ code, with: about }) => (about ? [code, about] : [code]));
const applied = (text: string, { fix }: TemplateProblem): string => text.slice(0, fix!.at.from) + fix!.text + text.slice(fix!.at.to);
const firstBlock = (blocks: string): Block => readTemplate(inFace(blocks)).template!.faces[0]!.blocks[0]!;

/** Every block with the properties that only some have, and every way to fill those in; all of them have the six of `EVERY`. */
const EVERY: Record<string, readonly string[]> = {
  size: ['s', 'm', 'l', 'xl'], align: ['start', 'center', 'end', 'stretch'], colour: ['auto', 'primary', 'secondary', 'tertiary', 'surface', 'muted'],
  when: ['measure_temperature > 25', 'thermostat_mode = "heat"', 'not active and (dim < 50 or motion)'], part: ['kop', 'a', 'a-1', 'x'.repeat(24)], of: ['dim', 'measure_temperature.inside'],
};
const GAP = ['none', 's', 'm', 'l'];
const JUSTIFY = ['start', 'center', 'end', 'between'];
const RANGE = { min: ['0', '-20', '1,5'], max: ['100', '30.5'] };
const OWN: Record<BlockKind, Record<string, readonly string[]>> = {
  stack: { gap: GAP, justify: JUSTIFY }, row: { gap: GAP, justify: JUSTIFY, wrap: ['true', 'false'] }, grid: { columns: ['2', '3', '4'], gap: GAP }, layer: {}, spacer: {},
  icon: { name: ['lightbulb', 'thermostat'], src: ['asset:kachel'] }, name: {}, state: {}, value: { unit: ['normal', 'small', 'none'], places: ['0', '1', '2', '3'] },
  text: { lines: ['1', '2', '3'] }, image: { src: ['asset:avondmeer'], fit: ['cover', 'contain'], ratio: ['1:1', '4:3', '16:9', 'auto'] }, chart: { range: ['24h'], fill: ['true', 'false'] },
  bar: RANGE, ring: RANGE, chip: { icon: ['bolt'] }, slider: {}, dial: {}, toggle: {}, buttons: {},
};
const NEEDED: Partial<Record<BlockKind, string>> = { image: 'src="asset:a" ' };
const block = (kind: BlockKind, prop = '', value = ''): string => `<${kind} ${prop === 'src' ? '' : NEEDED[kind] ?? ''}${prop && `${prop}='${value}'`}/>`;

describe('what a block can have', () => {
  test('is every block there is, with what it has', () => {
    expect(Object.keys(OWN)).toEqual([...BLOCK_KINDS]);
    for (const kind of BLOCK_KINDS) expect(Object.keys(blockRules(kind)).sort(), kind).toEqual([...Object.keys(EVERY), ...Object.keys(OWN[kind])].sort());
  });

  test.each(BLOCK_KINDS)('%s, with every property and every choice', (kind) => {
    for (const [prop, values] of [...Object.entries(EVERY), ...Object.entries(OWN[kind])]) for (const value of values) expect(inside(block(kind, prop, value)), `${prop}=${value}`).toEqual([]);
    // and nothing that only another block has
    const others = new Set(BLOCK_KINDS.flatMap((other) => Object.keys(OWN[other])));
    for (const prop of [...others].filter((name) => !(name in OWN[kind]))) {
      expect(inside(block(kind, prop, 'asset:a')), prop).toMatchObject([['unknownProp', { block: kind, word: prop }]]);
    }
  });

  test('a yes can stand there by its name alone', () => {
    expect(firstBlock('<chart fill/>').own).toEqual({ fill: 'true' });
    expect(firstBlock('<row wrap="false"/>').own).toEqual({ wrap: 'false' });
    expect(inside('<row wrap="ja"/>')).toEqual([['badOption', { prop: 'wrap', word: 'ja', options: 'true, false' }]]);
    expect(inside('<name size/>')).toEqual([['badOption', { prop: 'size', word: '', options: 's, m, l, xl' }]]);
  });
});

describe('what is read', () => {
  test('a template with all that is in it', () => {
    const { template, problems } = readTemplate(ROUND_DIMMER);
    expect(problems).toEqual([]);
    expect(template).toMatchObject({ name: 'Ronde dimmer', kinds: ['light'], slots: [], css: '', faces: [{ sizes: ['wide'] }, { sizes: ['small'] }] });
    const [wide] = template!.faces;
    expect(wide!.blocks).toMatchObject([{ kind: 'row', own: { gap: 'm' }, children: [
      { kind: 'dial', size: 'l', of: 'dim', own: {}, children: [{ kind: 'icon' }] },
      { kind: 'stack', own: { gap: 'none' }, children: [{ kind: 'text', size: 'xl', text: '{if active}{dim}{else}Uit{end}', children: [] }, { kind: 'name' }, { kind: 'text', size: 's' }] },
    ] }]);
  });

  test('devices to ask for, CSS, several sizes and kinds, wherever they stand', () => {
    const text = `<template name=" Buiten " for="sensor climate"><css>::part(a) { color: red; }</css><face size="small wide"><text>{a &lt;<!-- x --> b}</text></face><!-- c -->
      <face size="tall"/><slot name="buiten" label="Ter vergelijking" for="sensor climate" optional/><slot name="meter" label="Verbruik"/></template>`;
    const { template } = readTemplate(text.replace('{a &lt;<!-- x --> b}', 'a &lt;<!-- x --> b'));
    expect(template).toMatchObject({
      name: 'Buiten', kinds: ['sensor', 'climate'], css: '::part(a) { color: red; }', faces: [{ sizes: ['small', 'wide'], blocks: [{ text: 'a < b' }] }, { sizes: ['tall'], blocks: [] }],
      slots: [{ name: 'buiten', label: 'Ter vergelijking', kinds: ['sensor', 'climate'], optional: true }, { name: 'meter', label: 'Verbruik', kinds: ['any'], optional: false }],
    });
  });

  test('has CSS that is the same whatever ends of lines it was written with, so that the same CSS is known again', () => {
    const cssIn = (end: string): string | undefined => readTemplate(['<template name="x" for="light"><css>', '::part(a) {', '  color: red;', '}</css><face/></template>'].join(end)).draft?.css;
    expect([cssIn('\r\n'), cssIn('\r')]).toEqual([cssIn('\n'), cssIn('\n')]);
  });

  test('an error leaves no template, but what could be read stays for who writes it', () => {
    const read = readTemplate(inFace('<row><value></row><text when="measure_temp > 25">warm</text>'));
    expect(read.problems).toMatchObject([{ code: 'notClosed', level: 'error' }]);
    expect(read.template).toBeNull();
    expect(read.draft!.faces[0]!.blocks).toMatchObject([{ kind: 'row', children: [{ kind: 'value' }] }, { kind: 'text', when: 'measure_temp > 25' }]);
    expect(readTemplate('').draft).toBeNull();
    const right = readTemplate(ROUND_DIMMER);
    expect(right.draft).toBe(right.template);
  });

  test('is written again as it was read', () => {
    expect(writeTemplate(readTemplate(ROUND_DIMMER))).toBe(ROUND_DIMMER);
    const commented = `<!-- hoi -->\n${ROUND_DIMMER}`;
    expect(writeTemplate(readTemplate(commented))).toBe(commented);
    expect(writeTemplate(readTemplate(commented), { comments: false })).toBe(ROUND_DIMMER);
    expect(checkTemplate(readMarkup(ROUND_DIMMER))).toEqual(readTemplate(ROUND_DIMMER));
  });
});

describe('words that there are not', () => {
  test('a size, a colour, a block or a property, with what it can be', () => {
    expect(inside('<name size="xxl"/>')).toEqual([['badOption', { prop: 'size', word: 'xxl', options: 's, m, l, xl', near: 'xl' }]]);
    expect(inside('<name colour="error"/>')).toEqual([['badOption', { prop: 'colour', word: 'error', options: 'auto, primary, secondary, tertiary, surface, muted' }]]);
    expect(inside('<name colour="warn"/>')).toMatchObject([['badOption', { prop: 'colour', word: 'warn' }]]);
    expect(inside('<div/><nam/>')).toEqual([['unknownBlock', { word: 'div' }], ['unknownBlock', { word: 'nam', near: 'name' }]]);
    expect(inside('<name siz="s"/><name style="x"/>')).toEqual([['unknownProp', { block: 'name', word: 'siz', near: 'size' }], ['unknownProp', { block: 'name', word: 'style' }]]);
    expect(inside('<bar min="veel"/>')).toEqual([['badOption', { prop: 'min', word: 'veel', options: '0, 1, 2, …' }]]);
    expect(inside('<icon name="lightbul"/>')).toMatchObject([['badOption', { prop: 'name', word: 'lightbul', near: 'lightbulb' }]]);
    expect(String(problemsOf(inFace('<icon name="qqqqqq"/>'))[0]!.with!.options)).toMatch(/^(\w+, ){8}…$/);
  });

  test('a size and a kind of tile', () => {
    expect(inside('<name/>', { size: 'smal' })).toEqual([['badOption', { prop: 'size', word: 'smal', options: 'small, wide, tall, large', near: 'small' }]]);
    expect(inside('<name/>', { for: 'camera' })).toEqual([['kindNever', { word: 'camera' }]]);
    expect(inside('<name/>', { for: 'light widget' })).toEqual([['kindNever', { word: 'widget' }]]);
    expect(inside('<name/>', { for: 'garage' })).toEqual([['kindUnknown', { word: 'garage' }]]);
    expect(inside('<name/>', { for: [...TEMPLATE_KINDS, 'any'].join(' ') })).toEqual([]);
    expect(codes('<template name="A" for=" "><face size="small"/></template>')).toEqual(['kindEmpty']);
    expect(codes('<template name="A"><face size="small"/></template>')).toEqual(['kindEmpty']);
  });

  test('a name of the template and one for its CSS', () => {
    const named = (name: string) => codes(`<template name="${name}" for="any"><face size="small"/></template>`);
    expect([named(''), named('  '), named('𝄞'.repeat(60)), named('𝄞'.repeat(61))]).toEqual([['nameEmpty'], ['nameEmpty'], [], ['nameLong']]);
    expect(codes('<template for="any"><face size="small"/></template>')).toEqual(['nameEmpty']);
    for (const part of ['Kop', '1a', 'a b', 'a_b', 'x'.repeat(25), '']) expect(inside(`<name part="${part}"/>`), part).toEqual([['partName']]);
  });

  test('only a file of the house, by its name', () => {
    for (const src of ['https://example.com/x.png', '/x.png', 'asset:Foto', 'avondmeer', 'data:image/png;base64,AA', 'asset:', '']) {
      expect(inside(`<image src="${src}"/>`), src).toEqual([['address']]);
      expect(inside(`<icon src="${src}"/>`), src).toEqual([['address']]);
    }
    expect(inside('<image/>')).toEqual([['needs', { block: 'image', prop: 'src' }]]);
    expect(codes('<template name="A" for="any"><face/></template>')).toEqual(['needs']);
  });
});

describe('where things can stand', () => {
  test('no control in a dial or a ring, however deep, and one block', () => {
    for (const round of ['dial', 'ring']) {
      for (const control of ['slider', 'dial', 'toggle', 'buttons']) {
        expect(inside(`<${round}><${control}/></${round}>`)).toEqual([['inside', { block: round, word: control }]]);
        expect(inside(`<${round}><stack><${control}/></stack></${round}>`)).toEqual([['inside', { block: round, word: control }]]);
      }
      expect(inside(`<${round}><icon/><name/></${round}>`)).toEqual([['oneInside', { block: round }]]);
      expect(inside(`<${round}><!-- een --><stack><icon/><name/></stack></${round}>`)).toEqual([]);
    }
    expect(inside('<dial><ring/></dial>')).toEqual([]);
  });

  test('text stands in a text, and a block in what can hold blocks', () => {
    expect(inside('<row>los</row>')).toEqual([['strayText']]);
    expect(inside('<name>los</name>')).toEqual([['strayText']]);
    expect(inside('<name><icon/></name>')).toEqual([['inside', { block: 'name', word: 'icon' }]]);
    expect(inside('<text>a <b/> <name/> c</text>')).toEqual([['inside', { block: 'text', word: 'b' }], ['inside', { block: 'text', word: 'name' }]]);
    expect(inside('<face size="wide"/><css>a</css>')).toEqual([['inside', { block: 'face', word: 'face' }], ['inside', { block: 'face', word: 'css' }]]);
    expect(codes('<template name="A" for="any"><face size="small"/><row/></template>')).toEqual(['inside']);
    expect(problemsOf('<template name="A" for="any"><face size="small"/><slt/></template>')).toMatchObject([{ code: 'unknownBlock', with: { word: 'slt', near: 'slot' } }]);
  });

  test('every size once', () => {
    expect(codes('<template name="A" for="any"/>')).toEqual(['noFace']);
    expect(problemsOf('<template name="A" for="any"><face size="small wide"/><face size="wide"/></template>')).toMatchObject([{ code: 'faceTwice', with: { size: 'wide' } }]);
    expect(codes('<template name="A" for="any"><face size="small small"/></template>')).toEqual(['faceTwice']);
  });

  test('devices to ask for', () => {
    const slot = (props: string, blocks = '<name/>') => inside(blocks, { before: `<slot ${props}/>` });
    expect(slot('name="buiten" label="Ter vergelijking"')).toEqual([]);
    for (const name of ['value', 'dim', 'measure_x', 'Buiten', 'x'.repeat(25)]) expect(slot(`name="${name}" label="x"`), name).toEqual([['slotName', { word: name }]]);
    expect(slot('label="x"')).toEqual([['needs', { block: 'slot', prop: 'name' }]]);
    expect(slot('name="a" label="x"/><slot name="a" label="y"')).toEqual([['slotTwice', { word: 'a' }]]);
    expect(slot('name="a"')).toEqual([['slotLabel', { word: 'a' }]]);
    expect(slot('name="a" label=" "')).toEqual([['slotLabel', { word: 'a' }]]);
    expect(slot(`name="a" label="${'x'.repeat(61)}"`)).toEqual([['nameLong', { max: 60 }]]);
    expect(slot('name="a" label="x" for="light camera"')).toEqual([['kindNever', { word: 'camera' }]]);
    expect(slot('name="a" label="x" size="s"')).toEqual([['unknownProp', { block: 'slot', word: 'size' }]]);
  });

  test('a control works on the device of the tile alone', () => {
    const before = '<slot name="buiten" label="x"/>';
    for (const control of ['slider', 'dial', 'toggle', 'buttons']) {
      for (const of of ['buiten', 'buiten.dim']) expect(inside(`<${control} of="${of}"/>`, { before })).toEqual([['controlSlot', { word: of }]]);
      expect(inside(`<${control} of="dim.buiten"/>`, { before })).toEqual([]);
    }
    expect(inside('<value of="buiten.dim"/><bar of="buiten"/>', { before })).toEqual([]);
    // also when it is asked for behind the face
    expect(codes('<template name="A" for="any"><face size="small"><dial of="buiten.dim"/></face><slot name="buiten" label="x"/></template>')).toEqual(['controlSlot']);
  });
});

describe('limits: just as much is right, and one more is not', () => {
  const nested = (deep: number): string => '<stack>'.repeat(deep - 1) + '<name/>' + '</stack>'.repeat(deep - 1);

  test.each<[string, string, string, Record<string, unknown>, (count: number) => string, number]>([
    ['blocks', 'tooManyBlocks', '', { max: 40 }, (count) => inFace(`<row>${'<name/>'.repeat(count - 1)}</row>`), 40],
    ['blocks deep', 'tooDeep', '', { max: 6 }, (count) => inFace(nested(count)), 6],
    ['controls', 'tooManyControls', '', { max: 3 }, (count) => inFace(['<dial/>', '<slider/>', '<toggle/>', '<buttons/>'].slice(0, count).join('')), 3],
    ['charts', 'tooManyCharts', '', { max: 2 }, (count) => inFace('<chart/>'.repeat(count)), 2],
    ['photos', 'tooManyImages', '', { max: 4 }, (count) => inFace('<image src="asset:a"/>'.repeat(count)), 4],
    ['faces', 'tooManyFaces', '', { max: 4 }, (count) => `<template name="A" for="any">${['small', 'wide', 'tall', 'large', 'small'].slice(0, count).map((size) => `<face size="${size}"/>`).join('')}</template>`, 4],
    ['devices', 'tooManySlots', '', { max: 8 }, (count) => inFace('<name/>', { before: Array.from({ length: count }, (_, at) => `<slot name="a${at}" label="x"/>`).join('') }), 8],
  ])('%s', (_, code, __, about, make, most) => {
    expect(problemsOf(make(most))).toEqual([]);
    expect(problemsOf(make(most + 1)).map((one) => [one.code, one.with])).toEqual([[code, about]]);
    // and it is said once
    expect(codes(make(most + 1).replace('</row>', '<name/><name/></row>'))).toEqual([code]);
  });

  test('the text, in bytes', () => {
    const sized = (bytes: number): string => { const empty = inFace('<text></text>'); return inFace(`<text>${'é'.repeat(100)}${'x'.repeat(bytes - 200 - empty.length)}</text>`); };
    expect(new TextEncoder().encode(sized(16 * 1024))).toHaveLength(16 * 1024);
    expect(codes(sized(16 * 1024))).toEqual([]);
    expect(problemsOf(sized(16 * 1024 + 1))).toMatchObject([{ code: 'tooBig', with: { size: 16.1, max: 16 } }]);
  });

  test('each face has its own', () => {
    const face = (size: string) => `<face size="${size}">${'<name/>'.repeat(39)}<dial/></face>`;
    expect(codes(`<template name="A" for="any">${face('small')}${face('wide')}</template>`)).toEqual([]);
  });

  test('16 kB of what is opened and never closed is an answer too, and no template', () => {
    for (const part of ['{if', '{if a}', '<', '<row>', '<!--', '<text>', '&lt;{']) {
      const { problems, template } = readTemplate(inFace(`<text>${part.repeat(Math.floor(16_000 / part.length))}</text>`));
      expect(template, part).toBeNull();
      expect(problems.length, part).toBeGreaterThan(0);
      expect(problems.length, part).toBeLessThanOrEqual(50);
    }
  });

  test('whatever is in it, there is an answer', () => {
    for (const text of ['<x/>'.repeat(20_000), inFace('<b/>'.repeat(20_000)), inFace(`<text>${'{'.repeat(50_000)}</text>`), `<template name="A" for="${'x '.repeat(20_000)}"/>`, inFace(`<name when="${'('.repeat(20_000)}"/>`)]) {
      const { problems, template } = readTemplate(text);
      expect(template).toBeNull();
      expect(problems.length).toBeLessThanOrEqual(50);
    }
  });
});

describe('what a page would run, fetch or hand on', () => {
  test.each([
    ['a script', '<script>fetch("https://example.test")</script>'], ['a script in a text', '<text>a<script>b</script></text>'], ['a picture of the page', '<img src="x" onerror="a()"/>'],
    ['a frame', '<iframe src="https://example.test"/>'], ['a link', '<a href="javascript:a()">b</a>'], ['a drawing', '<svg onload="a()"/>'],
    ['what is done with a tap', '<name onclick="a()"/>'], ['a style of its own', '<name style="color: red"/>'], ['a class', '<name class="more"/>'], ['an id', '<name id="a"/>'],
    ['a script as a photo', '<image src="javascript:a()"/>'], ['a photo of elsewhere', '<image src="https://example.test/a.png"/>'], ['one without its beginning', '<image src="//example.test/a.png"/>'],
    ['one that is written out', '<image src="data:image/png;base64,AAAA"/>'], ['a file outside the library', '<image src="asset:../a"/>'], ['an icon of elsewhere', '<icon src="https://example.test/a.svg"/>'],
  ])('%s is in no template', (_, blocks) => {
    expect(readTemplate(inFace(blocks)).template).toBeNull();
  });

  test('a script that is written as a text is that text', () => {
    expect(readTemplate(inFace('<text>&lt;script>a()&lt;/script></text>')).template!.faces[0]!.blocks[0]).toMatchObject({ kind: 'text' });
  });

  test.each(['__proto__', 'constructor', 'toString', 'prototype'])('no slot, kind or property is called %s', (name) => {
    expect(readTemplate(inFace('<name/>', { before: `<slot name="${name}" label="A" for="any"/>` })).template).toBeNull();
    expect(readTemplate(inFace('<name/>', { for: name })).template).toBeNull();
    expect(readTemplate(inFace(`<name ${name}="a"/>`)).template).toBeNull();
  });
});

describe('texts and conditions', () => {
  test('one that cannot be read, on its own line and character', () => {
    const text = '<template name="A" for="any">\n  <face size="small">\n    <text>a &lt; b <!-- 𝄞 -->{if dim}aan</text>\n    <name when="dim &lt; heel"/>\n  </face>\n</template>';
    const [open, compared] = problemsOf(text);
    expect(open).toMatchObject({ code: 'value', level: 'error', line: 3, column: 30, value: { text: 'a < b {if dim}aan', error: { code: 'no-end' } } });
    expect(text.slice(open!.at.from, open!.at.to)).toBe('{if dim}');
    expect(compared).toMatchObject({ code: 'value', line: 4, value: { text: 'dim < heel', error: { code: 'not-number' } } });
    expect(text.slice(compared!.at.from, compared!.at.to)).toBe('heel');
  });

  test('a condition is read as the one of a choice, with its places as they are typed', () => {
    const read = readWhen('not (dim > 50 or a = "b")', 10);
    expect(read).toEqual({
      ok: true,
      when: { op: 'not', at: { from: 10, to: 34 }, of: { op: 'or', at: { from: 15, to: 34 }, of: [{ op: '>', name: 'dim', to: 50, at: { from: 15, to: 23 } }, { op: '=', name: 'a', to: 'b', at: { from: 27, to: 34 } }] } },
      names: [{ name: 'dim', use: 'condition', at: { from: 15, to: 18 } }, { name: 'a', use: 'condition', at: { from: 27, to: 28 } }],
    });
    expect(readWhen('dim')).toEqual({ ok: true, when: { op: 'is', name: 'dim', at: { from: 0, to: 3 } }, names: [{ name: 'dim', use: 'condition', at: { from: 0, to: 3 } }] });
  });

  test('and nothing else than a condition is one', () => {
    for (const [text, code, at] of [['', 'no-condition', [0, 0]], ['  ', 'no-condition', [0, 2]], ['dim >', 'condition', [4, 5]], ['a}b{if c', 'condition', [1, 2]], ['{dim}', 'condition', [0, 1]], ['dim > "x"', 'not-number', [6, 9]]] as const) {
      const read = readWhen(text);
      expect(read, text).toMatchObject({ ok: false, error: { code, at: { from: at[0], to: at[1] } } });
    }
    expect(inside('<name when=""/>')).toEqual([['value']]);
  });
});

describe('what makes it right', () => {
  test('applied, a mistake is gone and there is no new one', () => {
    const wrong = [
      '<name size="xxl"/>', '<nam/>', '<stak><name/></stak>', '<txt>hoi</txt>', '<name siz="s"/>', '<icon name="lightbul"/>', '<row gap="nome"/>', '<value>', '<text>hoi', '<text>a < b</text>', '<stack><value size="s"></stack>', '<row><name/></row',
    ];
    for (const blocks of wrong) {
      const text = inFace(blocks);
      const problems = problemsOf(text);
      expect(problems, blocks).toHaveLength(1);
      expect(problems[0]!.fix!.how, blocks).toBe(['notClosed', 'badSign'].includes(problems[0]!.code) ? 'fix' : 'replace');
      expect(codes(applied(text, problems[0]!)), blocks).toEqual([]);
    }
    const kinds = '<template name="A" for="light senzor"><face size="smal wide"/></template>';
    const [first] = problemsOf(kinds);
    const [second] = problemsOf(applied(kinds, first!));
    expect(applied(applied(kinds, first!), second!)).toBe('<template name="A" for="light sensor"><face size="small wide"/></template>');
  });

  test('a word that does not make it right is not offered', () => {
    // it has a size already, and "huge" is none
    expect(problemsOf(inFace('<name size="s" siz="m"/>'))[0]!.fix).toBeUndefined();
    expect(problemsOf(inFace('<name siz="huge"/>'))[0]!.fix).toBeUndefined();
  });

  test('in the order of the text', () => {
    const text = `<template name="" for="camera"><face size="small"><name size="q"/><text>{</text><div/></face></template>`;
    const from = problemsOf(text).map(({ at }) => at.from);
    expect(from).toHaveLength(5);
    expect(from).toEqual([...from].sort((a, b) => a - b));
  });
});

test('what a tag can have is known by its name', () => {
  expect(Object.keys(propsOf('template')!)).toEqual(['name', 'for']);
  expect(Object.keys(propsOf('slot')!)).toEqual(['name', 'label', 'for', 'optional']);
  expect([propsOf('css'), propsOf('div'), propsOf('constructor')]).toEqual([{}, null, null]);
});
