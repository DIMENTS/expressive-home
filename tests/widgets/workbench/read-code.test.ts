import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { readCode, type CodeKind, type Ink } from '../../../src/widgets/workbench/read-code';
import { busyFor } from '../../helpers/busy-for';

const joined = (code: string, kind: CodeKind): string => readCode(code, kind).lines.map((line) => line.map(({ text }) => text).join('')).join('');
/** The pieces with one colour, each trimmed. */
const inked = (code: string, kind: CodeKind, ink: Ink): string[] => readCode(code, kind).lines.flat().filter((run) => run.ink === ink).map(({ text }) => text.trim());
/** Every fault as "line:column what mark". */
const faults = (code: string, kind: CodeKind): string[] => readCode(code, kind).faults.map(({ line, column, what, mark }) => `${line}:${column} ${what} ${mark}`);

// ----- colours of JavaScript -----

test('the words of the language, texts, numbers and comments each have their colour, and Homey is a name', () => {
  const code = `const a = 'it\\'s', b = "two"; // one line\nif (a) return Homey.get(12.5, 0xff, 1e3); /* more\nthan one */`;
  expect(inked(code, 'js', 'word')).toEqual(['const', 'if', 'return']);
  expect(inked(code, 'js', 'text')).toEqual([`'it\\'s'`, '"two"']);
  expect(inked(code, 'js', 'number')).toEqual(['12.5', '0xff', '1e3']);
  expect(inked(code, 'js', 'comment')).toEqual(['// one line', '/* more', 'than one */']);
  expect(inked(code, 'js', 'name')).toEqual(['Homey']);
  expect(faults(code, 'js')).toEqual([]);
});

test('a word of the language after a dot is an ordinary name', () => {
  expect(inked('a.return / b.of / c?.class / 2', 'js', 'word')).toEqual([]);
  expect(faults('a.if (b) / "/" ', 'js')).toEqual([]);
});

test('code in a template is read as code, with brackets, texts and templates of its own', () => {
  const code = 'const t = `a ${b ? `in ${ {c: "}"}.c } side` : \'(\'} z`;';
  expect(faults(code, 'js')).toEqual([]);
  expect(inked(code, 'js', 'text')).toEqual(['`a', '`in', '"}"', 'side`', `'('`, 'z`']);
  expect(inked(code, 'js', 'plain').join(' ')).toContain('b');
});

test('a / divides after a value and starts a pattern elsewhere; brackets in a pattern do not count', () => {
  expect(inked('a / b / c', 'js', 'text')).toEqual([]);
  expect(inked('(a) / b / c[1] / 2 / this / 3', 'js', 'text')).toEqual([]);
  expect(inked("x.replace(/[({]/g, '')", 'js', 'text')).toEqual(['/[({]/g', "''"]);
  expect(faults("x.replace(/[({]/g, '')", 'js')).toEqual([]);
  expect(inked('return /\\/[/"]"/.test(a)', 'js', 'text')).toEqual(['/\\/[/"]"/']);
  expect(inked('if (a) /"/.test(b); n++ / 2 / 3;', 'js', 'text')).toEqual(['/"/']);
  expect(inked('const half = { a: 1 } / 2 / 3; for (;;) { } /"/.test(b);', 'js', 'text')).toEqual(['/"/']);
  // no end on its line: it is no pattern
  expect(faults('const a = / (b\n);', 'js')).toEqual([]);
});

// ----- faults in JavaScript -----

test.each([
  ['a bracket that is not closed', 'if (a {', ['1:4 open (']],
  ['the same in a whole function', 'function f() {\n  if (a {\n    b();\n  }\n}\nfunction g() {}', ['2:6 open (']],
  ['a brace too many', 'function f() {\n}\n}', ['3:1 close }']],
  ['a bracket too many', 'f(() => {\n  if (a)) { b(); }\n});', ['2:9 close )']],
  ['one bracket for another', 'function f() {\n  g([1, 2);\n}', ['2:5 open [']],
  ['the wrong one alone', 'const a = [1, 2);', ['1:16 close )']],
  ['a call without its end', 'f(() => {\n  g(h(1);\n});\nf(() => {});', ['2:4 open (']],
  ['a brace too few', 'function f() {\n  if (a) {\n    b();\n}\n', ['1:14 open {']],
  ['a call that never ends', "Homey.on('a', () => {\n  b();\n}", ['1:9 open (']],
  ['a piece of code in a template that never ends', 'a = `x ${b`;', ['1:8 open ${']],
  ['a text without an end', "a();\n  b('one);\nc();", ['2:5 text \'']],
  ['a text over two lines', "const a = 'one\n two';\nb();", ["1:11 text '"]],
  ['two texts without an end', 'a("one);\nb("two);', ['1:3 text "', '2:3 text "']],
  ['a template without an end', 'a();\nb(`one\ntwo);\n', ['2:3 text `']],
  ['a comment without an end', 'f(() => {\n  /* one\n});', ['2:3 comment /*']],
  ['a bracket and, later, a text', "f(() => {\n  g(1;\n});\nconst a = 'one;\n", ["2:4 open (", "4:11 text '"]],
])('JavaScript, %s: one fault, where it begins', (_, code, expected) => {
  expect(faults(code, 'js')).toEqual(expected);
});

test('a line that goes on after a backslash is one text', () => {
  expect(faults("const a = 'one\\\n two'; const b = 'one\\\r\n two';", 'js')).toEqual([]);
});

// ----- CSS -----

test('CSS: what is new or unknown is no fault', () => {
  const code = `@container (min-width: 200px) { .card { display: grid; container-type: inline-size; color: rgb(from var(--a) r g b / 50%); &:hover { width: calc(1px + (2px * 3)); } } }
@media print { .a::after { content: "}"; background: url(data:image/png;base64,ab=); } }
.a[data-b='('] { nonsense: yes; } /* { */`;
  expect(faults(code, 'css')).toEqual([]);
  expect(inked(code, 'css', 'comment')).toEqual(['/* { */']);
  expect(inked(code, 'css', 'text')).toEqual(['"}"', 'url(data:image/png;base64,ab=)', "'('"]);
  expect(inked('.a { width: 12px; color: #fff }', 'css', 'number')).toEqual(['12px', '#fff']);
  expect(inked('@media (x) { h3 .a { color: red } }', 'css', 'word')).toEqual(['@media', 'color']);
});

test.each([
  ['a brace too few', '.a { color: red; }\n.b {\n  color: red;\n', ['2:4 open {']],
  ['a brace too many', '.a { color: red; }\n}\n.b { }', ['2:1 close }']],
  ['a bracket too few', '.a {\n  width: calc(1px + 2px;\n}\n.b { }', ['2:14 open (']],
  ['an address without its end', '.a { background: url(one.png; }\n.b { }\n', ['1:21 open (']],
  ['a text without an end', '.a {\n  content: "one;\n}\n.b { }', ['2:12 text "']],
  ['a text over two lines', ".a {\n  content: 'one\n  two';\n}\n", ["2:12 text '"]],
  ['a text that is the last of all', '.a { }\n@import "one', ['2:9 text "']],
  ['a comment without an end', '.a { }\n\n  /* one\n.b {', ['3:3 comment /*']],
])('CSS, %s: one fault, where it begins', (_, code, expected) => {
  expect(faults(code, 'css')).toEqual(expected);
  // the same with the line breaks of another computer
  expect(faults(code.replace(/\n/g, '\r\n'), 'css')).toEqual(expected);
});

// ----- HTML and JSON -----

test('HTML: tags, attributes and comments have a colour, and nothing is a fault', () => {
  const code = '<!-- one > two -->\n<div class="card" hidden data-a=b><h3>It\'s 5 < 6 & fine</h3><br/></div>\n<style>.a > b { }</style><p title="one';
  expect(inked(code, 'html', 'comment')).toEqual(['<!-- one > two -->']);
  expect(inked(code, 'html', 'name')).toEqual(['div', 'h3', 'h3', 'br', 'div', 'style', 'style', 'p']);
  expect(inked(code, 'html', 'word')).toEqual(['class', 'hidden', 'data-a', 'title']);
  expect(inked(code, 'html', 'text')).toEqual(['"card"', 'b', '"one']);
  expect(faults(code, 'html')).toEqual([]);
  expect(faults('<div <<<p></span>--> <!-- one', 'html')).toEqual([]);
});

test('JSON has the colours of JavaScript, and its brackets are looked at too', () => {
  const code = '{\n  "a": [1, true],\n  "b": "x"\n}';
  expect([inked(code, 'json', 'text'), inked(code, 'json', 'number'), inked(code, 'json', 'word')]).toEqual([['"a"', '"b"', '"x"'], ['1'], ['true']]);
  expect(faults(code, 'json')).toEqual([]);
  expect(faults('{\n  "a": [1, 2,\n  "b": 3\n}', 'json')).toEqual(['2:8 open [']);
});

// ----- always the whole code -----

const ODD = ['', '\n', 'a\n', 'a\r\nb\r\n', 'a\rb', '\ta\t\r\n\r\n', "'😀😀' // 😀\n", '`😀\r\n${a\r\n}\r\n`\r\n', '\\', '/', '/*', '<', '<a', '<a b', '<a b=', '"', "'\\", '`${', '#', '@', '\\\r\n', 'url(', 'url(\\', 'a\\', '\u2028a\u00a0b', '\0a{\f}', '"a\\\r\nb"', '-', '--', '.5.5.', '1e', '+-+', 'u\\72l(a)'];

test.each(['js', 'css', 'html', 'json'] as const)('%s: as many lines as the code has, and the pieces together are the code itself', (kind) => {
  for (const code of [...ODD, ...ODD.map((one, at) => ODD.slice(at).join(one)), ODD.join('x '), ODD.join(' {\r\n')]) {
    expect(joined(code, kind)).toBe(code);
    expect(readCode(code, kind).lines).toHaveLength(code.split(/\r\n|\r|\n/).length);
    expect(readCode(code, kind).lines.flat().every(({ text }) => text !== '')).toBe(true);
  }
});

test('the widgets that come along have no faults', () => {
  const files = readdirSync('docs/widgets').filter((name) => name.endsWith('.widget.json'));
  expect(files.length).toBeGreaterThan(1);
  for (const name of files) {
    const text = readFileSync(`docs/widgets/${name}`, 'utf8');
    const widget = JSON.parse(text) as Record<'html' | 'css' | 'js', string>;
    for (const kind of ['html', 'css', 'js'] as const) expect(faults(widget[kind], kind)).toEqual([]);
    expect(faults(text, 'json')).toEqual([]);
  }
});

// ----- time -----

const quick = (work: () => unknown): number => busyFor(work, 100);

const LINES: Record<CodeKind, string> = {
  js: "const a = [1, `b ${c}`].map((x) => x / 2); // d\n", css: '.a .b { color: var(--c, #fff); width: 12px; } /* d */\n',
  html: '<div class="a" id="b">c</div><!-- d -->\n', json: '{ "a": [1, 2, true], "b": "c" },\n',
};

test.each(['js', 'css', 'html', 'json'] as const)('%s: a line of 100 kB, 5000 lines and code made to be slow are read within 100 ms', (kind) => {
  const line = LINES[kind].repeat(Math.ceil(100_000 / LINES[kind].length));
  expect(quick(() => readCode(line.replace(/\n/g, ' '), kind))).toBeLessThan(100);
  expect(quick(() => readCode(LINES[kind].repeat(5000).slice(0, 100_000).padEnd(105_000, '\n'), kind))).toBeLessThan(100);
  for (const piece of ['[', '(((}', '[)', '/[ ', '/*', '<!--', '<a ', '`${', "'", '\\', '{']) {
    expect(quick(() => readCode(piece.repeat(100_000 / piece.length), kind))).toBeLessThan(100);
  }
  expect(quick(() => readCode(`${'['.repeat(50_000)}${')'.repeat(50_000)}`, kind))).toBeLessThan(100);
});

test('it leans on nothing but the reader of CSS, so it can be used without the dashboard', () => {
  const source = readFileSync('src/widgets/workbench/read-code.ts', 'utf8');
  expect([...source.matchAll(/from '([^']+)'/g)].map(([, path]) => path)).toEqual(['../../theme/css/tokens']);
});
