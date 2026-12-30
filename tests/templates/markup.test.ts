import { describe, expect, test } from 'vitest';
import { offsetsOf, readMarkup, writeMarkup, type MarkupNode, type TagNode } from '../../src/templates/markup';
import { busyFor } from '../helpers/busy-for';
import { inFace, ROUND_DIMMER } from '../helpers/template-texts';

/** Read and written again, once what can be read. */
const again = (text: string, options?: { comments?: boolean }): string => {
  const markup = readMarkup(text);
  expect(markup.problems, text).toEqual([]);
  return writeMarkup(markup, options);
};
const codes = (text: string) => readMarkup(text).problems.map(({ code }) => code);
const isTag = (node: MarkupNode): node is TagNode => node.type === 'tag';
/** The first tag of a name, wherever it stands. */
function find(node: MarkupNode, tag: string): TagNode | undefined {
  if (!isTag(node)) return undefined;
  if (node.tag === tag) return node;
  for (const child of node.children) { const found = find(child, tag); if (found) return found; }
  return undefined;
}
const tagIn = (text: string, tag: string): TagNode => find(readMarkup(text).root!, tag)!;
/** A text after the first thing that can be made right in it was made right. */
function mended(text: string): string {
  const { fix } = readMarkup(text).problems.find((one) => one.fix)!;
  return text.slice(0, fix!.at.from) + fix!.text + text.slice(fix!.at.to);
}

describe('reading and writing', () => {
  test('a template that is written as it is kept stays as it is', () => {
    expect(again(ROUND_DIMMER)).toBe(ROUND_DIMMER);
  });

  test('however it was typed, it is written in one way, and that way stays', () => {
    const typed = ROUND_DIMMER.replace(/\n\s*/g, '').replace('<icon/>', '<icon  ></icon >').replace('<name/>', '<name />').replace('gap="m"', "gap = 'm'")
      .replace('of="dim" size="l"', 'size="l"\n  of="dim"');
    expect(typed).not.toContain('\n    <');
    expect(again(typed)).toBe(ROUND_DIMMER);
    expect(again(again(typed))).toBe(ROUND_DIMMER);
  });

  test('properties come in one order, and one without a value stays without', () => {
    expect(again('<template part="x" when="a" colour="muted" align="end" justify="end" gap="s" size="s" of="b" for="any" name="A" zeta="1" alpha="2" fill/>'))
      .toBe('<template name="A" for="any" of="b" size="s" gap="s" justify="end" align="end" colour="muted" when="a" part="x" alpha="2" fill zeta="1"/>');
    expect(again('<template name=""/>')).toBe('<template name=""/>');
  });

  test('a row, a dial and a ring that fit stand on one line, everything else on lines of its own', () => {
    const blocks = '<row><icon/><stack><name/><state/></stack></row><stack><name/></stack><ring><icon/></ring><grid><name/></grid>';
    expect(again(inFace(blocks))).toBe([
      '<template name="Proef" for="any">', '  <face size="small">',
      '    <row><icon/><stack><name/><state/></stack></row>', '    <stack>', '      <name/>', '    </stack>', '    <ring><icon/></ring>', '    <grid>', '      <name/>', '    </grid>',
      '  </face>', '</template>',
    ].join('\n'));
    const row = (letters: number) => `<row><text>${'x'.repeat(letters)}</text><name part="abc"/></row>`;
    expect(row(78)).toHaveLength(120);
    expect(again(inFace(row(78)))).toContain(`\n    ${row(78)}\n`);
    expect(again(inFace(row(79)))).toContain(`    <row>\n      <text>${'x'.repeat(79)}</text>\n      <name part="abc"/>\n    </row>`);
  });

  test('what is empty is written short', () => {
    expect(again('<template name="A"><face size="small"> </face><text></text><css></css></template>')).toBe('<template name="A">\n  <face size="small"/>\n  <text/>\n  <css/>\n</template>');
  });
});

describe('comments', () => {
  const COMMENTED = `<!-- van ons -->
<!-- twee
     regels -->
<template name="A" for="any">
  <!-- plekken: geen -->
  <face size="small">
    <!-- a <b> & {c} -->
    <row>
      <name/>
      <!-- ertussen -->
      <state/>
    </row>
    <text>Hallo<!-- hier --> {name}</text>
    <!-- onderaan -->
  </face>
</template>
<!-- klaar -->`;

  test('stay wherever they stand', () => {
    expect(again(COMMENTED)).toBe(COMMENTED);
  });

  test('go when they are not wanted, and nothing else does', () => {
    const without = again(COMMENTED, { comments: false });
    expect(without).toBe('<template name="A" for="any">\n  <face size="small">\n    <row><name/><state/></row>\n    <text>Hallo {name}</text>\n  </face>\n</template>');
    expect(again(without)).toBe(without);
  });

  test('also from a text that cannot be read, which is otherwise given back as it is', () => {
    const broken = '<!-- van ons -->\n<template name="A">\n\n <row> <!-- geheim -->\n</template>';
    const markup = readMarkup(broken);
    expect(markup.problems).toHaveLength(1);
    expect(writeMarkup(markup)).toBe(broken);
    expect(writeMarkup(markup, { comments: false })).toBe('\n<template name="A">\n\n <row> \n</template>');
  });

  test('one that does not end is a mistake', () => {
    expect(readMarkup('<template name="A">\n<!-- hallo\n</template>').problems).toMatchObject([
      { code: 'notClosed', line: 2, column: 1, with: { tag: '<!--', short: '<!-- … -->', end: '-->' } },
    ]);
  });
});

describe('texts and values', () => {
  const said = (inner: string): string => (tagIn(inFace(`<text>${inner}</text>`), 'text').children as readonly { text: string }[]).map(({ text }) => text).join('|');

  test('whatever stands between braces belongs to the text with values', () => {
    expect(said('{if dim < 50}laag{end}')).toBe('{if dim < 50}laag{end}');
    expect(said('{if a = "b &amp; c"}d &amp; e{end}')).toBe('{if a = "b &amp; c"}d & e{end}');
    expect(said('a &lt; b &amp; c &gt; &quot;d&quot; &apos;e&apos;')).toBe('a < b & c > "d" \'e\'');
    expect(said('{{ &lt; }} {dim}')).toBe('{{ < }} {dim}');
    // what is no name of a sign stays, also when it looks like one
    expect(said('Tom & Jan &nbsp; &#60; &amp;lt;')).toBe('Tom & Jan &nbsp; &#60; &lt;');
  });

  test('and comes back as it was', () => {
    for (const inner of ['{if dim < 50}laag{end}', 'a &lt; b &amp; c', '{{ &lt; }} {dim}', '{if a = "b & c"}d &amp; e{end}', '  spaties\n  en regels ', '{niet af &lt; &amp;', '}', 'a > b "c" \'d\'', '&amp;lt;']) {
      expect(again(inFace(`<text>${inner}</text>`)), inner).toContain(`<text>${inner}</text>`);
      expect(again(inFace(`<chip>${inner}</chip>`)), inner).toContain(`<chip>${inner}</chip>`);
    }
  });

  test('a value keeps its quotation marks', () => {
    const whenOf = (prop: string) => tagIn(inFace(`<name ${prop}/>`), 'name').props[0]!.value;
    expect(whenOf(`when='thermostat_mode = "heat"'`)).toBe('thermostat_mode = "heat"');
    expect(whenOf('when="dim < 50 and a > 2"')).toBe('dim < 50 and a > 2');
    expect(whenOf('when="dim &lt; 50"')).toBe('dim < 50');
    // a tablet makes them curly while typing
    expect(whenOf('when=“dim < 50”')).toBe('dim < 50');
    expect(whenOf('when="De “grote” lamp’s"')).toBe('De “grote” lamp’s');
    for (const prop of [`when='thermostat_mode = "heat"'`, `when="it's"`, `when="&quot;it's&quot; &amp; a"`, 'when="dim < 50 and a > 2"']) {
      expect(again(inFace(`<name ${prop}/>`)), prop).toContain(`<name ${prop}/>`);
    }
  });

  test('CSS stays to the letter', () => {
    const css = '\n    ::part(kop) > b { color: red; }\n    /* <b> & </c> {if} <!-- x --> */ a::after { content: "<"; }\n  ';
    expect((tagIn(`<template name="A"><css>${css}</css></template>`, 'css').children[0] as { text: string }).text).toBe(css);
    const text = `<template name="A">\n  <css>${css}</css>\n</template>`;
    expect(again(text)).toBe(text);
    expect(again(text, { comments: false })).toBe(text);
  });

  test('every character of a text can be found again where it was typed', () => {
    const text = inFace('<text>a &lt; <!-- x -->{b &lt; c} &amp;{d}</text>');
    const { children } = tagIn(text, 'text');
    const spoken = children.flatMap((child) => (child.type === 'text' ? [...offsetsOf(text, child)].map((from, at) => [child.text[at], text[from]]) : []));
    expect(spoken.map(([sign]) => sign).join('')).toBe('a < {b &lt; c} &{d}');
    expect(spoken.filter(([sign, source]) => sign !== source)).toEqual([['<', '&']]);
    const prop = tagIn(`<template when="a &lt; b"/>`, 'template').props[0]!;
    expect([...offsetsOf(`<template when="a &lt; b"/>`, prop)]).toEqual([16, 17, 18, 22, 23]);
  });

  test('every piece says where it stands', () => {
    const text = '<template name="A">\n  <name size = "s" /><text>hoi</text>\n</template>';
    const piece = ({ from, to }: { from: number; to: number }) => text.slice(from, to);
    const name = tagIn(text, 'name');
    expect([piece(name.at), piece(name.head), piece(name.props[0]!.at), piece(name.props[0]!.valueAt)]).toEqual(['<name size = "s" />', '<name size = "s" />', 'size = "s"', 's']);
    const said = tagIn(text, 'text');
    expect([piece(said.at), piece(said.head), piece(said.children[0]!.at)]).toEqual(['<text>hoi</text>', '<text>', 'hoi']);
    expect(piece(tagIn(text, 'template').at)).toBe(text);
  });
});

describe('mistakes, with their place', () => {
  test('a block that is not closed, with how to write it', () => {
    const text = '<template name="A" for="sensor">\n  <face size="small">\n    <stack>\n      <name/>\n      <value>\n      <state/>\n    </stack>\n  </face>\n</template>';
    const from = text.indexOf('<value>');
    expect(readMarkup(text).problems).toEqual([{
      code: 'notClosed', level: 'error', at: { from, to: from + 7 }, line: 5, column: 7,
      with: { tag: '<value>', short: '<value/>', end: '</value>' }, fix: { at: { from: from + 6, to: from + 6 }, text: '/', how: 'fix' },
    }]);
    expect(again(mended(text))).toBe(text.replace('<value>', '<value/>'));
    // what stands behind it is not in it
    expect(tagIn(text, 'stack').children.map((node) => isTag(node) && node.tag)).toEqual(['name', 'value', 'state']);
    expect(readMarkup(inFace('<value size="xl">')).problems[0]!.with).toEqual({ tag: '<value>', short: '<value … />', end: '</value>' });
  });

  test('more than one of them, in the order of the text', () => {
    const text = inFace('<row><icon><name></row><state>');
    expect(readMarkup(text).problems.map((one) => one.with!.tag)).toEqual(['<icon>', '<name>', '<state>']);
    let right = text;
    while (codes(right).length > 0) right = mended(right);
    expect(right).toBe(inFace('<row><icon/><name/></row><state/>'));
  });

  test('a text that is not closed ends where the next block begins', () => {
    const text = inFace('<text>Hallo {name}\n<name/><text>daar</text>');
    expect(readMarkup(text).problems).toMatchObject([{ code: 'notClosed', with: { tag: '<text>' } }]);
    expect(mended(text)).toBe(inFace('<text>Hallo {name}</text>\n<name/><text>daar</text>'));
    expect(codes(mended(text))).toEqual([]);
    // but a block that somebody put in a text is in it
    const nested = readMarkup(inFace('<text>Hallo <name/> daar</text>'));
    expect(nested.problems).toEqual([]);
    expect(find(nested.root!, 'text')!.children.map(({ type }) => type)).toEqual(['text', 'tag', 'text']);
    expect(writeMarkup(nested)).toContain('<text>Hallo <name/> daar</text>');
  });

  test('a block with blocks in it that is not closed has no one place to end', () => {
    const [problem] = readMarkup(inFace('<row><icon/><stack><name/></row>')).problems;
    expect(problem).toMatchObject({ code: 'notClosed', with: { tag: '<stack>', end: '</stack>' } });
    expect(problem!.fix).toBeUndefined();
    // the whole template can only end at the end
    expect(mended('<template name="A">\n  <face size="small"/>\n')).toBe('<template name="A">\n  <face size="small"/>\n</template>');
  });

  test('an end that ends nothing', () => {
    expect(readMarkup(inFace('<name/></row>')).problems).toMatchObject([{ code: 'closedOnly', level: 'error', with: { end: '</row>' } }]);
    expect(codes(inFace('<value/></value>'))).toEqual(['closedOnly']);
    expect(codes('</template>')).toEqual(['noTemplate']);
  });

  test('a property that is there twice', () => {
    const text = inFace('<name size="s" part="a" size="m"/>');
    expect(readMarkup(text).problems).toMatchObject([{ code: 'twice', with: { prop: 'size' }, at: { from: text.lastIndexOf('size'), to: text.lastIndexOf('/>') } }]);
  });

  test('a quotation mark that is missing', () => {
    const open = (text: string) => readMarkup(text).problems.map(({ code, line, with: about }) => [code, line, about!.prop]);
    expect(open(inFace('\n<name size="s part="kop"/>\n<state/>'))).toEqual([['quote', 2, 'size']]);
    expect(open(inFace('\n<text size="s>Hallo</text>\n<name part="kop"/>'))).toEqual([['quote', 2, 'size']]);
    expect(open('<template name="A>\n</template>')).toEqual([['quote', 1, 'name']]);
    expect(open(inFace('<name size=s/>'))).toEqual([['quote', 1, 'size']]);
    expect(open(inFace('<name size=/>'))).toEqual([['quote', 1, 'size']]);
    expect(open(inFace(`<name part='kop/>`))).toEqual([['quote', 1, 'part']]);
  });

  test('a tag that breaks off', () => {
    const text = inFace('<row gap="s"\n<name size="s"\n</row>');
    expect(codes(text)).toEqual(['badSign', 'badSign']);
    expect(readMarkup(text).problems.map((one) => one.with!.word)).toEqual(['<row gap="s"', '<name size="s"']);
    expect(mended(mended(text))).toBe(inFace('<row gap="s">\n<name size="s"/>\n</row>'));
    expect(mended(inFace('<row><name/></row'))).toBe(inFace('<row><name/></row>'));
    expect(codes(inFace('<name size="s", part="b"/>'))).toEqual(['badSign']);
  });

  test('a sign that begins nothing', () => {
    const text = inFace('<text>a < b</text>');
    expect(readMarkup(text).problems).toMatchObject([{ code: 'badSign', with: { word: '<' } }]);
    expect(mended(text)).toBe(inFace('<text>a &lt; b</text>'));
    expect(codes(inFace('<name/> <3'))).toEqual(['badSign']);
  });

  test('what is no template, and what stands around one', () => {
    expect(readMarkup('')).toMatchObject({ root: null, problems: [{ code: 'noTemplate', at: { from: 0, to: 0 }, line: 1, column: 1 }] });
    expect(codes('<!-- niets -->')).toEqual(['noTemplate']);
    expect(codes('Hallo')).toEqual(['noTemplate']);
    expect(readMarkup('<face size="small"/>')).toMatchObject({ root: null, problems: [{ code: 'noTemplate' }] });
    expect(readMarkup('  hoi <template name="A"/>').problems).toMatchObject([{ code: 'noTemplate', at: { from: 2, to: 5 } }]);
    expect(readMarkup('<template name="A"/>\n en meer <b/>').problems).toMatchObject([{ code: 'badSign', line: 2, column: 2, with: { word: 'en meer' } }]);
    expect(codes('<template name="A"/><template name="B"/>')).toEqual(['badSign']);
  });

  test('lines and characters count as they are seen', () => {
    const at = (text: string) => { const [first] = readMarkup(text).problems; return [first!.line, first!.column]; };
    expect(at('<template name="A">\r\n  <name/></row>\r\n</template>')).toEqual([2, 10]);
    expect(at('<template name="A">\r  </row></template>')).toEqual([2, 3]);
    expect(at('<template name="𝄞𝄞"></row></template>')).toEqual([1, 21]);
    expect(at('<!-- 𝄞\n\n𝄞 --></row>')).toEqual([3, 6]);
  });
});

describe('whatever is in it', () => {
  test.each<[string, string]>([
    ['200 kB of text', 'x'.repeat(200_000)], ['200 kB of text in a block', inFace(`<text>${'é & { '.repeat(33_000)}</text>`)],
    ['10,000 signs', '<'.repeat(10_000)], ['10,000 signs in a text', inFace(`<text>${'<'.repeat(10_000)}</text>`)], ['10,000 signs in a face', inFace('<'.repeat(10_000))],
    ['5,000 deep', '<stack>'.repeat(5_000)], ['5,000 deep and closed', `<template name="A">${'<row>'.repeat(5_000)}${'</row>'.repeat(5_000)}</template>`],
    ['5,000 texts that do not end', inFace('<text>'.repeat(5_000))], ['5,000 values that do not end', inFace('<value>'.repeat(5_000))], ['5,000 comments that do not end', inFace('<!-- '.repeat(5_000))],
    ['20,000 ends', inFace('</row>'.repeat(20_000))], ['20,000 braces', inFace(`<text>${'{'.repeat(20_000)}</text>`)], ['CSS that does not end', inFace('<css>'.repeat(10_000))],
    ['20,000 quotation marks', inFace(`<name ${'a="'.repeat(20_000)}`)], ['20,000 properties', inFace(`<name ${Array.from({ length: 20_000 }, (_, at) => `p${at}`).join(' ')}/>`)],
    ['20,000 blocks', inFace('<name/>'.repeat(20_000))], ['20,000 lines', `<template name="A">${'\n'.repeat(100_000)}${'</a>'.repeat(20_000)}</template>`], ['spaces', inFace(`<name ${' '.repeat(200_000)}`)],
  ])('%s: always an answer, and soon', (_, text) => {
    expect(busyFor(() => readMarkup(text), 50)).toBeLessThan(50);
    const markup = readMarkup(text);
    expect(markup.problems.length).toBeLessThanOrEqual(20);
    expect(typeof writeMarkup(markup)).toBe('string');
  });

  test('blocks that are far too deep are not read any further', () => {
    expect(readMarkup('<template name="A">'.concat('<stack>'.repeat(5_000))).problems).toMatchObject([{ code: 'tooDeep', with: { max: 6 } }]);
  });
});
