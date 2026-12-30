import { expect, test } from 'vitest';
import { whereIs, type PointedPiece } from '../../../src/widgets/workbench/where';

const piece = (over: Partial<PointedPiece> = {}): PointedPiece => ({ tag: 'span', id: '', classes: [], parents: [], rect: { x: 0, y: 0, width: 1, height: 1 }, at: [0], rules: [], ...over });
const code = (over: Partial<Record<'html' | 'css' | 'js', string>> = {}) => ({ html: '', css: '', js: '', ...over });
/** The line in the HTML of the piece at a place, with the tag and the classes it has there. */
const lineOf = (html: string, at: number[], name: string): number | null => {
  const [tag = '', ...classes] = name.split('.');
  return whereIs(piece({ tag, classes, at }), code({ html })).html;
};

test('a piece has a name, the pieces around it, and the lines where it stands in each part', () => {
  const at = whereIs(
    piece({ classes: ['temp'], parents: [{ tag: 'h3', classes: [] }, { tag: 'div', classes: ['kaart', 'on'] }], at: [0, 0, 1], rules: ['.temp', '.kaart h3 > .temp', 'span'] }),
    code({
      html: '<div class="kaart">\n  <h3><b>Now</b>\n    <span class="temp"></span></h3>\n</div>',
      js: "const a = 1;\nconst one = document.querySelector('.temp');\nb.classList.add(\"temp\");\nc = `.temp`;\ntemp.d = 1;\n// temp\n",
      css: 'span { color: red; }\n.other { }\n.temp { }\n.kaart   h3>.temp {\n}\n.temperature { }\n',
    }),
  );
  expect(at).toEqual({ label: 'span.temp', within: '.kaart › h3', html: 3, js: [2, 3, 4], css: [1, 3, 4] });
});

test('the page itself is no piece around another, and a piece with an id says so', () => {
  const at = whereIs(piece({ tag: 'P', id: 'note', classes: ['a', 'b'], parents: [{ tag: 'body', classes: [] }] }), code({ html: '\n<p id="note" class="a b"></p>', js: "get('note');\nget('#note');\nget('notes');" }));
  expect(at).toEqual({ label: 'p#note.a.b', within: null, html: 2, js: [1, 2], css: [] });
});

// ----- the place in the HTML -----

test('of pieces that look the same the right one is found by its place', () => {
  const html = '<ul>\n<li class="a">1</li>\n<li class="a">2</li>\n<li class="a">3</li></ul>';
  expect([0, 1, 2, 3].map((at) => lineOf(html, [0, at], 'li.a'))).toEqual([2, 3, 4, null]);
});

test('a piece that was made by the code is not in the HTML', () => {
  const at = whereIs(piece({ tag: 'li', classes: ['row'], at: [0, 2], rules: ['.row'] }), code({ html: '<ul class="list"></ul>', js: "\nli.className = 'big row';", css: '\n\n.row { }' }));
  expect(at).toMatchObject({ html: null, js: [2], css: [3] });
  // something else stands where it would be
  expect(lineOf('<div><b></b></div>', [0, 0], 'span')).toBeNull();
  expect(lineOf('<div><span class="wait"></span></div>', [0, 0], 'span.temp')).toBeNull();
  expect(lineOf('<div><span></span></div>', [0, 0], 'span.temp')).toBeNull();
  // the code took a class away or put one there: one of them is still the same
  expect(lineOf('<div><span class="a b"></span></div>', [0, 0], 'span.b.on')).toBe(1);
  expect(whereIs(piece({ id: 'b' }), code({ html: '<span id="a"></span>' })).html).toBeNull();
  for (const at of [[], [-1], [0.5], [0, 0, 0], [Number.NaN]]) expect(lineOf('<span></span>', at, 'span')).toBeNull();
});

test.each<[string, string, number[], string, number | null]>([
  ['a tag without an end', '<p>\n<img>\n<br>\n<input>\n<b></b></p>', [0, 3], 'b', 5],
  ['items that are not closed', '<ul>\n<li>1\n<li>2<ul><li>a</ul>\n<li>3</ul>\n<p></p>', [0, 2], 'li', 4],
  ['what comes after such a list', '<ul>\n<li>1\n<li>2</ul>\n<p></p>', [1], 'p', 4],
  ['paragraphs that are not closed', '<p>1\n<p>2\n<div></div>', [2], 'div', 3],
  ['terms that are not closed', '<dl><dt>a\n<dd>b\n<dt>c</dl>', [0, 2], 'dt', 3],
  ['rows without their body', '<table>\n<tr><td>1\n<td>2\n<tr><td>3</table>', [0, 0, 1, 0], 'td', 4],
  ['options that are not closed', '<select><option>a\n<option>b</select>', [0, 1], 'option', 2],
  ['a tag that closes itself in a drawing', '<svg>\n<path d="a"/>\n<g><circle/></g>\n<path/></svg>\n<b></b>', [0, 2], 'path', 4],
  ['a tag that does not close itself outside one', '<div/>\n<b></b>', [0, 0], 'b', 2],
  ['tags in a note, a value and a style', '<!-- <p> -->\n<div title="<p>" data-a=\'<b>\'>\n<style>a > b { } /* <i> */</style>\n<b></b></div>', [0, 1], 'b', 4],
  ['a style before everything goes to the head', '<style>\n</style>\n<b></b>', [0], 'b', 3],
  ['a style after a text does not', 'a<style>\n</style>\n<b></b>', [1], 'b', 3],
  ['a template before everything goes to the head', '<template><b></b></template>\n<b></b>\n<b></b>', [1], 'b', 3],
  ['with all that is in it', '<style></style><template>text<template><p>a</template><style>b { }</style><tr><td></body><i><u></i></template>\n<b></b>\n<b></b>', [1], 'b', 3],
  ['also a field for a text in it, so that a style after it goes there too', '<template><textarea><b></textarea></template><style></style>\n<b></b>\n<b></b>', [1], 'b', 3],
  ['a template after a text does not', 'a<template><b></b></template>\n<b></b>', [1], 'b', 2],
  ['nor one after the page began', '<body><template></template>\n<b></b>', [1], 'b', 2],
  ['nor one after its end', '</body><template></template>\n<b></b>', [1], 'b', 2],
  ['a template that is not closed holds everything', '<template>\n<b></b>', [0], 'b', null],
  ['ends before everything', '</head></p></div>\n<p></p>\n<p></p>', [1], 'p', 3],
  ['old things of the head', '<bgsound><basefont><noframes><b></b></noframes>\n<b></b>\n<b></b>', [1], 'b', 3],
  ['what is shown without scripts, before everything: nobody can say', '<noscript><b></b></noscript>\n<b></b>\n<b></b>', [1], 'b', null],
  ['and after something', '<b></b><noscript><b></b></noscript>\n<b></b>', [2], 'b', 2],
  ['capitals', '<DIV>\n<Span></SPAN></div>', [0, 0], 'span', 2],
  ['an end that nothing begins', '<div></b></section>\n<b></b></div>', [0, 0], 'b', 2],
  ['tags that cross each other: nobody can say', '<b><i></b>\n<u></u></i>', [0, 0], 'i', null],
  ['a tag that stays open past the end of another', '<div><b></div>\n<u></u>', [0], 'div', null],
  ['something in a table that cannot be there', '<table><b></b>\n<tr><td></table>', [0], 'table', null],
])('HTML, %s', (_, html, at, name, line) => {
  expect(lineOf(html, at, name)).toBe(line);
});

// ----- the lines in JavaScript and CSS -----

test('only a text between quotes counts, and only the whole name', () => {
  const js = "Homey.on('device', on);\nconst on = a.on;\nb.classList.toggle('on');\nsay('Turn on the lamp');\nfind('.on-top');\nfind('.a.on:hover');\n// '.on'\nc.innerHTML = '<i class=\"a on\">';\nd = `<i class=\"on ${on}\">`;\nif (e === \"only\") f('.once');";
  expect(whereIs(piece({ classes: ['on'] }), code({ js })).js).toEqual([3, 6, 8, 9]);
});

test('a piece without a class or an id is looked for by its tag', () => {
  expect(whereIs(piece({ tag: 'h3' }), code({ js: "make('h3');\nmake('h');\nh3 = 1;\nsay('h3 is large');" })).js).toEqual([1]);
});

test('a selector that is there twice, in a condition or written in another way gives every line', () => {
  const css = '.a { }\n@media (min-width: 200px) {\n  .a { }\n  @container (width > 1px) { .a{ } }\n}\n.b,\n.a:hover , .c>[data-x=y]:nth-child(2n + 1):before\n{ }\n.d { &.a { } .a { } }\n/* .a { } */\n@media print { }\n';
  expect(whereIs(piece({ rules: ['.a'] }), code({ css })).css).toEqual([1, 3, 4]);
  expect(whereIs(piece({ rules: ['.b, .a:hover, .c > [data-x="y"]:nth-child(2n+1)::before', '&.a'] }), code({ css })).css).toEqual([6, 9]);
  expect(whereIs(piece({ rules: ['& .a'] }), code({ css })).css).toEqual([9]);
  expect(whereIs(piece({ rules: ['.nothing', '', '   ', '@media print', '{'] }), code({ css })).css).toEqual([]);
});

// each selector is the text a browser gives for the rule, so it can differ from what was typed
test.each<[string, string, string[]]>([
  ['a rule in a rule', '.card {\n.temp { }\n> .temp { }\n~ * { }\na:hover { } }', ['& .temp', '& > .temp', '& ~ *', '& a:hover']],
  ['one that says itself where the other stands', '.card {\n&.a { }\n.d & { }\n&>.a { }\n:is(.a, &) { }\n& { } }', ['&.a', '.d &', '& > .a', ':is(.a, &)', '&']],
  ['each of a list by itself', '.card {\n>.a, .b , &.c, .d & { }\n> .a & { }\n:is(.a, .b) { }\n.a :is(&, .b) .c, .d { } }', ['& > .a, & .b, &.c, .d &', '& > .a &', '& :is(.a, .b)', '.a :is(&, .b) .c, & .d']],
  ['the sign within a text', '.card {\n[title="&"] { } }', ['& [title="&"]']],
  ['a rule in a condition in a rule', '.card { color: red;\n@media (min-width: 1px) {\n.temp { } }\n.a {\n.b { } } }\n.c { }', ['', '& .temp', '& .a', '& .b', '.c']],
  ['a rule in a condition', '@media print {\n.b {\n.c { } } }\n@layer a {\n.b { } }', ['.b', '& .c', '', '.b']],
  ['a rule in a part of the page', '@scope (.x) {\n.b { }\n> .b { }\n.y {\n.z { } } }\n.card { @scope (.x) {\n.y { } }\n.z { } }', ['.b', '> .b', '.y', '& .z', '', '.y', '& .z']],
  ['even and odd', '\n.a:nth-child(even) { }\n.a:nth-child( ODD ) { }\nli:NTH-last-of-type(2N) { }\n.b:nth-child(even of .b, DIV) { }', ['.a:nth-child(2n)', '.a:nth-child(2n+1)', 'li:nth-last-of-type(2n)', '.b:nth-child(2n of .b, div)']],
  ['a count written longer', '\n.a:nth-child(+3n - 2) { }\n.a:nth-child(1n+0) { }\n.a:nth-child(-1n + 3) { }\n.a:nth-child(0n+03) { }\n.a:nth-child(n - 1) { }\n.a:nth-child(+n+2) { }', ['.a:nth-child(3n-2)', '.a:nth-child(n)', '.a:nth-child(-n+3)', '.a:nth-child(3)', '.a:nth-child(n-1)', '.a:nth-child(n+2)']],
  ['any tag', '\n*.a { }\n*#a { }\n*[a] { }\n*:not(*.a) { }\n*::before { }\n* .b { }\n.b > * { }', ['.a', '#a', '[a]', ':not(.a)', '::before', '* .b', '.b > *']],
  ['capitals', '\nDIV.Temp { }\n.a:Hover { }\n.a::BEFORE { }\n.a:Before { }\n.a:NOT(.B, SPAN) { }\n[DATA-X=Y] { }', ['div.Temp', '.a:hover', '.a::before', '.a::before', '.a:not(.B, span)', '[data-x="Y"]']],
  ['a value and how it is compared', '\n[data-x=y i] { }\n[data-x="z"I] { }\n[ data-x ~= "Y" ] { }\n[data-x=yi] { }\n[data-x="a  b"] { }\n[ data-x ^= y ] { }\n[data-x *="y"] { }', ['[data-x="y" i]', '[data-x="z" i]', '[data-x~="Y"]', '[data-x="yi"]', '[data-x="a  b"]', '[data-x^="y"]', '[data-x*="y"]']],
  ['signs in a name', '\n.md\\:flex { }\n.\\31 a { }\n.w-1\\/2 { }\n.a\\:before { }', ['.md\\:flex', '.\\31 a', '.w-1\\/2', '.a\\:before']],
])('CSS, %s', (_, css, rules) => {
  // the first rule stands on line 2, the next on the line after it; an empty one is a line without a rule for the piece
  for (const [at, rule] of rules.entries()) if (rule !== '') {
    const same = rules.flatMap((one, n) => (one === rule ? [n + 2] : []));
    expect(whereIs(piece({ rules: [rule] }), code({ css })).css, `${at + 2}: ${rule}`).toEqual(same);
  }
});

test('a space between two pieces is something else than none, and so is a capital in a name', () => {
  const css = '.a [b] { }\n.a[b] { }\n[b] .a { }\n[b].a { }\n:is(.a) .b { }\n:is(.a).b { }\n.a :hover { }\n.a:hover { }\n.a * { }\n.a *.b { }\n.a.b { }';
  for (const [at, rule] of ['.a [b]', '.a[b]', '[b] .a', '[b].a', ':is(.a) .b', ':is(.a).b', '.a :hover', '.a:hover', '.a *', '.a .b', '.a.b'].entries()) {
    expect(whereIs(piece({ rules: [rule] }), code({ css })).css, rule).toEqual([at + 1]);
  }
  expect(whereIs(piece({ rules: ['.temp', '#a', '[a="b"]'] }), code({ css: '.Temp { }\n#A { }\n[a=B] { }' })).css).toEqual([]);
});

// ----- what comes from a frame is never trusted -----

test('a name of any length and with any sign in it gives a short name and never an error', () => {
  const odd = ['a'.repeat(1000), '<b onclick="x">', "'\"`", 'a\nb\r\nc', '\0\u2028', '\\', '[(*+?', '${a}', '😀'.repeat(300), '', ' '];
  const parts = code({ html: `<p class="${'a'.repeat(1000)}">\n<b></b>`, js: `a = '\\\\'; b = '${'a'.repeat(1000)}';\n'[(*+?'`, css: `.${'a'.repeat(1000)} { }\n[(*+? { }` });
  for (const name of odd) {
    const found = whereIs(piece({ tag: name, id: name, classes: [name, name, name], parents: [{ tag: name, classes: [name] }, { tag: name, classes: [] }], rules: [name, `.${name}`], at: [0, 0] }), parts);
    for (const text of [found.label, found.within ?? '']) {
      expect([...text].length).toBeLessThanOrEqual(80);
      expect(text).not.toMatch(/[\r\n\0\u2028]/);
    }
    for (const line of [...found.js, ...found.css]) expect(Number.isInteger(line) && line > 0).toBe(true);
  }
  expect(whereIs(piece({ classes: ['a'.repeat(1000)] }), parts)).toMatchObject({ js: [1] });
  // so deep that a browser puts what comes next beside it, and a place that goes on without an end
  expect(whereIs(piece({ at: Array.from({ length: 50_000 }, () => 0) }), code({ html: '<span>'.repeat(50_000) })).html).toBeNull();
});
