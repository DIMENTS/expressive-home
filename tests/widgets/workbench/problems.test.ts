import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { parseWidgetFile, WIDGET_FILE_LIMIT } from '../../../src/widgets/widget-file';
import { problemsOf, wrongWord, type FrameFault, type Problem } from '../../../src/widgets/workbench/problems';
import { fileOf, openWork, readFile, setCode, setFile, type RawWidget, type Work } from '../../../src/widgets/workbench/work';
import { cameraNote, exifSegment, jpegOf } from '../../helpers/file-bytes';

afterEach(() => { vi.restoreAllMocks(); });

type Raw = Record<string, unknown>;

/** A piece of work with nothing wrong in it, and what a test wants otherwise. */
const work = (over: Raw = {}): Work => ({
  key: 'k', broken: null, from: 'house',
  raw: {
    format: 'expressive-home-widget', version: 2, id: 'card', name: { en: 'Card' }, description: {}, icon: null, widgetVersion: '1.0.0', permissions: [], sizes: {},
    settings: [], html: '<p></p>', css: '', js: 'Homey.ready();', texts: {}, ...over,
  } as RawWidget,
});
const list = (of: Work, faults: readonly FrameFault[] = [], ready: boolean | null = true): Problem[] => problemsOf({ work: of, faults, ready });
const inCode = (js: string, over: Raw = {}): Problem[] => list(work({ js, ...over }));
const fault = (over: Partial<FrameFault> = {}): FrameFault => ({ kind: 'run', message: 'a is not defined', line: null, column: null, ...over });
const lineOf = (text: string, piece: string): number => text.slice(0, text.indexOf(piece)).split('\n').length;

test('nothing is wrong with a widget that is right, nor with those that come along', () => {
  expect(list(work())).toEqual([]);
  expect(list(work(), [], null)).toEqual([]);
  for (const name of readdirSync('docs/widgets').filter((one) => one.endsWith('.widget.json'))) {
    const parsed = parseWidgetFile(JSON.parse(readFileSync(`docs/widgets/${name}`, 'utf8')));
    if (!parsed.ok) throw new Error(name);
    expect(list(openWork(parsed.widget, 'house')).filter(({ tone }) => tone !== 'tip'), name).toEqual([]);
  }
});

// ----- what a frame says of the script -----

test('a mistake in the script has the line the frame says', () => {
  expect(list(work({ js: 'a;\nb c;\n' }), [fault({ kind: 'syntax', message: 'Unexpected identifier', line: 2, column: 3 })], null))
    .toEqual([{ tone: 'error', part: 'js', line: 2, column: 3, what: 'syntax', message: 'Unexpected identifier' }]);
});

test('without a line it is looked for in the brackets, and otherwise there is none', () => {
  const syntax = fault({ kind: 'syntax', message: 'Unexpected end of input' });
  expect(list(work({ js: 'a;\nb(c;\n' }), [syntax], null)).toEqual([{ tone: 'error', part: 'js', line: 2, column: 2, what: 'syntax', message: 'Unexpected end of input' }]);
  expect(list(work({ js: 'a;\nb c;\n' }), [syntax], null)).toEqual([{ tone: 'error', part: 'js', line: null, what: 'syntax', message: 'Unexpected end of input' }]);
  // the frame and the brackets say the same thing once
  expect(list(work({ js: 'a;\nb(c;\n' }), [{ ...syntax, line: 3 }, syntax], null)).toMatchObject([{ what: 'syntax', line: 3 }]);
});

test('without a frame the brackets, texts and notes of the script are told by themselves', () => {
  expect(inCode('a;\nb(c;')).toEqual([{ tone: 'error', part: 'js', line: 2, column: 2, what: 'unclosed', mark: '(' }]);
  expect(inCode('a;\n)')).toMatchObject([{ what: 'extra', mark: ')', line: 2 }]);
  expect(inCode("a;\nb = 'c")).toEqual([{ tone: 'error', part: 'js', line: 2, column: 5, what: 'text' }]);
  expect(inCode('a;\n\n/* b')).toEqual([{ tone: 'error', part: 'js', line: 3, column: 1, what: 'comment' }]);
});

test('an error while it runs has its line, once, and no line that is not in the code', () => {
  const run = fault({ line: 2, column: 5 });
  const js = 'a;\nb;';
  expect(list(work({ js }), Array.from({ length: 10 }, () => run))).toEqual([{ tone: 'error', part: 'js', line: 2, column: 5, what: 'run', message: 'a is not defined' }]);
  expect(list(work({ js }), [run, fault({ line: 1 }), fault({ line: 2, message: 'other' })])).toHaveLength(3);
  for (const line of [0, -1, 3, 900, 1.5]) expect(list(work({ js }), [fault({ line, column: 4 })]), String(line)).toEqual([{ tone: 'error', part: 'js', line: null, what: 'run', message: 'a is not defined' }]);
  expect(list(work({ js }), Array.from({ length: 80 }, (_, n) => fault({ message: `error ${n}` })))).toHaveLength(20);
});

test('a widget that never says it is ready is told so, unless it stopped at an error', () => {
  expect(list(work(), [], false)).toEqual([{ tone: 'error', part: 'js', line: null, what: 'not-ready' }]);
  expect(list(work(), [], null)).toEqual([]);
  expect(list(work(), [fault()], false).map(({ what }) => what)).toEqual(['run']);
});

test('which word of the line it is: the piece that is not there, what an error stands on, or a bracket', () => {
  const words = (js: string, faults: FrameFault[] = [], over: Raw = {}): (string | null)[] => list(work({ js, ...over }), faults).map((problem) => {
    const line = js.split('\n')[(problem.line ?? 1) - 1]!;
    const word = wrongWord(problem, line);
    return word && line.slice(word.at, word.at + word.length);
  });
  expect(words("const a = await Homey.store.gett('a');", [], { permissions: ['storage'] })).toEqual(['gett']);
  // a letter of it that stands before it as well
  expect(words('Homey.o;')).toEqual(['o']);
  // the one that is meant can stand on another line than where it begins
  expect(words('Homey\n  .gett();')).toEqual([null]);
  expect(words("Homey.store.get('a');")).toEqual(['Homey.store.get']);
  expect(words('let b;\n  abc.de();', [fault({ line: 2, column: 3 })])).toEqual(['abc']);
  expect(words('f(a;')).toEqual(['(']);
  expect(words('a;', [fault({ line: 1, column: 40 })])).toEqual([null]);
  expect(words('a;', [fault({ line: 1 })])).toEqual([null]);
  // what is no error has no word that is wrong
  expect(wrongWord({ tone: 'tip', part: 'css', line: 1, column: 1, what: 'colour', colour: '#fff', token: '--tile-fg' }, '#fff')).toBeNull();
});

// ----- the CSS -----

test('of CSS only brackets, texts and notes are told, as a frame allows all of it', () => {
  expect(list(work({ css: 'a { display: grid; made-up: 4 wide; }\n@container (width > 3px) { b { color: var(--c-primary) } }' }))).toEqual([]);
  expect(list(work({ css: 'a { }\nb { top: 0;' }))).toEqual([{ tone: 'error', part: 'css', line: 2, column: 3, what: 'unclosed', mark: '{' }]);
  expect(list(work({ css: 'a { }\n}' }))).toMatchObject([{ what: 'extra', mark: '}', line: 2 }]);
  expect(list(work({ css: 'a { content: "b }' }))).toMatchObject([{ what: 'text', line: 1 }]);
  expect(list(work({ css: 'a { }\n/* b' }))).toMatchObject([{ what: 'comment', line: 2 }]);
});

test('in a widget that draws tiles the tip also has the colour for a tile that is on', () => {
  const css = 'a { color: #ffffff; }\nb { background: #fff; }\nc { border-color: red; }';
  const js = 'Homey.tile.get();\nHomey.ready();';
  const tips = list(work({ css, js, draws: { kinds: ['climate'] } })).filter(({ what }) => what === 'colour');
  expect(tips).toMatchObject([{ token: '--tile-fg', on: '--tile-on-fg' }, { token: '--tile-bg', on: '--tile-on-bg' }, { token: '--c-outline' }]);
  expect(tips[2]).not.toHaveProperty('on');
});

test('a fixed colour gets the tip to follow the theme', () => {
  const css = 'a { color: #ffffff; }\nb { background: #fff no-repeat;\n  border-color: Red }\nc { border-top: 1px solid rgb(0 0 0 / 20%); }\nd{background-color:white}';
  expect(list(work({ css }))).toEqual([
    { tone: 'tip', part: 'css', line: 1, column: 12, what: 'colour', colour: '#ffffff', token: '--tile-fg' },
    { tone: 'tip', part: 'css', line: 2, column: 17, what: 'colour', colour: '#fff', token: '--tile-bg' },
    { tone: 'tip', part: 'css', line: 3, column: 17, what: 'colour', colour: 'Red', token: '--c-outline' },
    { tone: 'tip', part: 'css', line: 4, column: 27, what: 'colour', colour: 'rgb(0 0 0 / 20%)', token: '--c-outline' },
    { tone: 'tip', part: 'css', line: 5, column: 20, what: 'colour', colour: 'white', token: '--tile-bg' },
  ]);
  for (const fine of [
    'a { color: transparent; }', 'a { color: currentColor; }', 'a { color: var(--x, #fff); }', 'a { background: linear-gradient(#fff, #000); }', 'a { background: url(#fff); }', 'a { --mine: #fff; }',
    '/* a { color: #fff; } */', 'a { color: rgb(var(--x)); }', 'a { background: url("data:image/png;color:red"); }', '#fff { top: 0 }', 'a { box-shadow: 0 0 1px #000; }', 'a { color: inherit; }',
    '@supports (color: red) { a { top: 0 } }', 'a { border: none; }',
  ]) expect(list(work({ css: fine })), fine).toEqual([]);
  expect(list(work({ css: 'a { color: #123456; }\n'.repeat(9) })).map(({ line }) => line)).toEqual([1, 2, 3, 4, 5]);
});

// ----- the file -----

test('a field that is wrong is told with the line where it stands in the file', () => {
  const setting = (over: Raw = {}): Raw => ({ id: 'a', type: 'text', title: { en: 'A' }, ...over });
  const cases: [Raw, string, string][] = [
    [{ id: 'Not Good' }, 'id', '"id": "Not Good"'],
    [{ name: {} }, 'name', '"name"'],
    [{ permissions: ['control'] }, 'permissions', '"permissions"'],
    [{ sizes: { cols: [1, 9], rows: [1, 1] } }, 'sizes.cols', '"cols"'],
    [{ settings: [setting(), setting({ id: 'b', type: 'dropdown', values: [{ id: 'x', title: 'X' }, { id: '', title: 'Y' }] })] }, 'settings[1].values[1]', '{\n          "id": ""'],
    [{ settings: [setting(), setting({ id: 'b', title: ' ' })] }, 'settings[1].title', '"title": " "'],
    [{ settings: [setting(), 7] }, 'settings[1]', '7\n'],
  ];
  for (const [over, field, piece] of cases) {
    const of = work(over);
    expect(list(of), field).toEqual([{ tone: 'error', part: 'file', line: lineOf(fileOf(of), piece), what: 'field', field }]);
  }
  // one that is not there at all has the line of what it is missing from
  const missing = work({ settings: [setting(), { id: 'b', type: 'text' }] });
  expect(list(missing)).toEqual([{ tone: 'error', part: 'file', line: lineOf(fileOf(missing), '{\n      "id": "b"'), what: 'field', field: 'settings[1].title' }]);
  expect(list(work({ permissions: undefined }))).toEqual([{ tone: 'error', part: 'file', line: 1, what: 'field', field: 'permissions' }]);
});

test('a file that is no widget, or of a later version, says where', () => {
  const at = (over: Raw): unknown => { const of = work(over); const [first, ...more] = list(of); expect(more).toEqual([]); return [first!.what === 'field' && first!.field, first!.line]; };
  expect(at({ format: 'theme' })).toEqual(['format', 2]);
  expect(at({ version: 0 })).toEqual(['version', 3]);
  expect(at({ version: 3 })).toEqual(['version', 3]);
  expect(at({ permissions: ['weather', 'later'] })).toEqual(['permissions', 11]);
  expect(at({ draws: 'light' })).toMatchObject(['draws', expect.any(Number)]);
});

test('a widget that is too large says how large', () => {
  const big = work({ html: 'x'.repeat(WIDGET_FILE_LIMIT) });
  expect(list(big).filter(({ what }) => what === 'too-big')).toEqual([{ tone: 'error', part: 'file', line: null, what: 'too-big', size: JSON.stringify(big.raw).length }]);
});

test('half a file has the line the browser says, or else that of the bracket', () => {
  const half = '{\n  "id": "a",\n  "settings": [\n    { "id": "b" }\n';
  const asked = (text: string): Problem[] => list(setFile(work(), text));
  expect(asked(half)).toEqual([{ tone: 'error', part: 'file', line: 5, column: 1, what: 'json', message: expect.any(String) }]);
  expect(asked('{\n  "id": "a"\n  "b": 1\n}')).toMatchObject([{ what: 'json', line: 3, column: 3 }]);
  expect(asked('')).toEqual([{ tone: 'error', part: 'file', line: null, what: 'json', message: expect.any(String) }]);

  const broken = setFile(work(), half);
  const says = (message: string): Problem[] => {
    const parse = vi.spyOn(JSON, 'parse').mockImplementation(() => { throw new SyntaxError(message); });
    try { return problemsOf({ work: broken, faults: [], ready: null }); } finally { parse.mockRestore(); }
  };
  expect(says("JSON.parse: expected ',' or ']' after array element at line 5 column 1 of the JSON data")).toMatchObject([{ line: 5, column: 1 }]);
  expect(says('Unexpected token } in JSON at position 17')).toMatchObject([{ line: 3, column: 3 }]);
  expect(says("Expected ',' or ']' after array element in JSON at position 47 (line 5 column 1)")).toMatchObject([{ line: 5, column: 1 }]);
  expect(says('Unexpected end of JSON input')).toMatchObject([{ line: 3, column: 15 }]);
  expect(says("JSON Parse error: Expected ']'")).toMatchObject([{ line: 3, column: 15 }]);
  expect(says('Unexpected token at line 90 column 1 of the JSON data')).toMatchObject([{ line: 3 }]);
  // a piece of the file within the message is not where it is
  expect(says('Unexpected token \'x\', "at line 1 column 1" is not valid JSON')).toMatchObject([{ line: 3 }]);
});

test('a file that can be read and is no widget says which field, at its line in what was typed', () => {
  const typed = '{ "format": "expressive-home-widget",\n\n  "version": 2, "id": "a", "name": "A", "permissions": [],\n  "html": 3, "css": "", "js": "" }';
  expect(list(setFile(work(), typed))).toEqual([{ tone: 'error', part: 'file', line: 4, what: 'field', field: 'html' }]);
  expect(list(setFile(work(), '[1]'))).toEqual([{ tone: 'error', part: 'file', line: 1, what: 'field', field: 'format' }]);
  // brackets and escapes within a text are no part of the file
  const odd = JSON.stringify({ ...work().raw, css: 'a "b" { \\ [', html: ']}",', id: 'No' }, null, 1);
  expect(list(readFile(odd)!).find(({ what }) => what === 'field')).toMatchObject({ field: 'id', line: 4 });
});

test('the line is that of the text that is shown, as long as that text is the file', () => {
  const shown = (file: string | undefined, of: Work): Problem[] => problemsOf({ work: of, faults: [], ready: true, ...(file === undefined ? {} : { file }) });
  const field = (line: number): unknown => [{ tone: 'error', part: 'file', line, what: 'field', field: 'id' }];
  const raw = { ...work().raw, id: 'BAD NAME' };
  // a whole file on one line, and one with more lines than it needs
  const [flat, wide] = [JSON.stringify(raw), `\n\n\n\n${JSON.stringify(raw, null, 4)}`];
  for (const [typed, line] of [[flat, 1], [wide, 8]] as const) {
    const of = setFile(work(), typed);
    expect(shown(typed, of)).toEqual(field(line));
    // the neat text of the same file has a line of its own
    expect(shown(undefined, of)).toEqual(field(4));
    expect(shown(fileOf(of), of)).toEqual(field(4));
  }
  // a text that is another file, or none, says nothing of this one
  for (const other of [JSON.stringify({ ...raw, css: 'a { }' }), JSON.stringify(work().raw), '{', '', '[]']) expect(shown(other, setFile(work(), flat)), other.slice(0, 20)).toEqual(field(4));
  // half a file is always what was typed
  const half = setFile(work(), '\n{ "id": 3');
  expect(shown(flat, half)).toMatchObject([{ what: 'json', line: 2 }]);
  expect(shown('\n{ "id": 3', half)).toMatchObject([{ what: 'json', line: 2 }]);
});

// ----- what stands out -----

test('what stands out is a warning, with its part and its line', () => {
  const found = list(work({ html: '<p>\n<input type="password"></p>', css: 'a { }\n/* https://one.example/x https://two.example/y */', js: 'a;\nfetch("b");', settings: [{ id: 'a', type: 'text', title: 'A' }, { id: 'b', type: 'text', title: 'B', default: 'https://one.example' }] }));
  expect(found).toEqual([
    { tone: 'warning', part: 'html', line: 2, what: 'flag', flag: 'password' },
    { tone: 'warning', part: 'css', line: 2, what: 'flag', flag: 'address' },
    { tone: 'warning', part: 'js', line: 2, what: 'flag', flag: 'fetch' },
    { tone: 'warning', part: 'settings', line: 2, what: 'flag', flag: 'address' },
  ]);
});

test('a photo in a text in a language is told at its line in the file', () => {
  const photo = `data:image/jpeg;base64,${btoa(String.fromCharCode(...jpegOf(2, 2, { before: [exifSegment(cameraNote(1))] })))}`;
  const of = work({ texts: { en: { title: 'Photo', photo }, nl: { title: 'Foto', photo } } });
  const text = fileOf(of);
  const [first, second] = [text.indexOf('"photo"'), text.lastIndexOf('"photo"')].map((at) => text.slice(0, at).split('\n').length);
  expect(list(of)).toEqual([first, second].map((line) => ({ tone: 'warning', part: 'file', line, what: 'flag', flag: 'photo-data' })));
  // half a file has no such line yet
  expect(list(setFile(of, `${text},`)).filter(({ what }) => what === 'flag')).toEqual([{ tone: 'warning', part: 'file', line: null, what: 'flag', flag: 'photo-data' }]);
});

// ----- what it asks of Homey -----

test('a call without its permission says which, on what line', () => {
  const js = 'Homey.ready();\nconst w = await Homey.weather.get();\nHomey.weather.get();';
  expect(inCode(js)).toEqual([{ tone: 'error', part: 'js', line: 2, column: 17, what: 'permission', permission: 'weather', call: 'Homey.weather.get()' }]);
  expect(inCode(js, { permissions: ['weather'] })).toEqual([]);
  expect(inCode("Homey.on( 'energy', f);")).toMatchObject([{ permission: 'energy', call: "Homey.on('energy', fn)", line: 1 }]);
  expect(inCode('`${Homey.zones\n  ?.list()}`; const get = Homey.zones.get;')).toMatchObject([{ permission: 'zones', line: 1 }, { permission: 'zones', call: 'Homey.zones.get(id)', line: 2 }]);
  expect(inCode('Homey.devices.setCapabilityValue(a, b, c);', { permissions: ['devices'] })).toMatchObject([{ permission: 'control' }]);
  for (const fine of ['// Homey.weather.get()', "'Homey.weather.get()'", '/* Homey.\nweather.get() */', '`Homey.weather.get()`', 'homey.weather.get()', 'MyHomey.weather.get()', 'Homey.size(); Homey.on("visibility", f);', 'const { weather } = Homey;']) {
    expect(inCode(fine), fine).toEqual([]);
  }
});

test('in the first format a call that came later belongs to the second, and the others need no permission', () => {
  const first = { version: 1, sizes: ['single'], permissions: undefined };
  expect(inCode('Homey.ready();\nHomey.weather.get();\nHomey.weather.get();', first)).toEqual([{ tone: 'error', part: 'js', line: 2, column: 1, what: 'format', call: 'Homey.weather.get()' }]);
  expect(inCode("Homey.devices.get(a); Homey.devices.setCapabilityValue(a, b, c); Homey.flows.start(a); Homey.on('device', f); Homey.size();", first)).toEqual([]);
});

test('a name that is not there says what was meant, if that can be told', () => {
  expect(inCode("a;\nawait Homey.store.gett('note');")).toEqual([{ tone: 'error', part: 'js', line: 2, column: 7, what: 'unknown', name: 'store.gett', near: 'store.get' }]);
  const meant = (js: string): unknown => { const [one] = inCode(js); return one?.what === 'unknown' ? [one.name, one.near] : one; };
  expect(meant('Homey.iets()')).toEqual(['iets', null]);
  expect(meant('Homey.iets.anders()')).toEqual(['iets', null]);
  expect(meant('Homey.device.get(a)')).toEqual(['device.get', 'devices.get']);
  expect(meant('Homey.getSetings().a')).toEqual(['getSetings', 'getSettings']);
  expect(meant('Homey.store.first.x')).toEqual(['store.first', null]);
  expect(inCode('Homey.iets();\nHomey.iets();')).toHaveLength(2);
  expect(inCode('Homey.iets();\n'.repeat(90))).toHaveLength(20);
  // the whole of a group can be handed on
  expect(inCode('const devices = Homey.devices; Homey.ready.call(null); Homey.on(name, f);')).toEqual([]);
});

test('what the trial says of a name that is not there is not told again; everything else that goes wrong there is', () => {
  const js = "a;\nHomey.store.gett('note');\nHomey.iets.anders();";
  const told = (message: string, line: number | null): string[] => list(work({ js }), [fault({ message, line })]).map(({ what }) => what).sort();
  expect(told('Uncaught TypeError: Homey.store.gett is not a function', 2)).toEqual(['unknown', 'unknown']);
  expect(told("Homey.store.gett is not a function. (In 'Homey.store.gett('note')', 'Homey.store.gett' is undefined)", 2)).toEqual(['unknown', 'unknown']);
  expect(told("undefined is not an object (evaluating 'Homey.iets.anders')", 3)).toEqual(['unknown', 'unknown']);
  // another line, another name, one that only begins like it, or a message of somebody's own
  for (const [message, line] of [['Homey.store.gett is not a function', 1], ['Homey.store.gett is not a function', null], ['a is not defined', 2], ['Homey.store.getter is not a function', 2], ['Homey.store.gett did not answer', 2]] as const) {
    expect(told(message, line), message).toEqual(['run', 'unknown', 'unknown']);
  }
});

// ----- all together -----

test('errors come first, then warnings, then tips, each by part and line', () => {
  const of = work({ css: 'a { color: red; }\nb { top: 0;', js: 'fetch(a);\nHomey.iets();\nHomey.weather.get();', id: 'No' });
  expect(list(of, [fault({ line: null }), fault({ line: 1 })]).map(({ tone, part, line, what }) => [tone, part, line, what])).toEqual([
    ['error', 'css', 2, 'unclosed'], ['error', 'js', 1, 'run'], ['error', 'js', 2, 'unknown'], ['error', 'js', 3, 'permission'], ['error', 'js', null, 'run'], ['error', 'file', 4, 'field'],
    ['warning', 'js', 1, 'flag'], ['tip', 'css', 1, 'colour'],
  ]);
});

test('nothing in a file can stop the list', () => {
  const wild = work({ settings: 'none', permissions: 'all', version: 'two' });
  expect(list(wild).map(({ what }) => what)).toEqual(['field']);
  expect(list(setCode(setFile(work(), '{'), 'js', 'Homey.iets()')).map(({ part, what }) => [part, what])).toEqual([['js', 'unknown'], ['file', 'json']]);
});

// ----- a widget that draws tiles -----

test('Homey.tile is of no use in a widget that draws no tiles, and is told once', () => {
  expect(inCode("const now = Homey.tile.get();\nHomey.on('tile', show);\nHomey.ready();")).toEqual([{ tone: 'warning', part: 'js', line: 1, column: 13, what: 'no-tile' }]);
  expect(inCode("Homey.on('tile', show);\nHomey.ready();")).toEqual([{ tone: 'warning', part: 'js', line: 1, column: 1, what: 'no-tile' }]);
  expect(inCode('Homey.tile.get();\nHomey.ready();', { draws: { kinds: ['climate'] } })).toEqual([]);
});

test('a widget that draws tiles and asks nothing of them is told so', () => {
  const draws = { draws: { kinds: ['climate'] } };
  expect(inCode('Homey.ready();', draws)).toEqual([{ tone: 'warning', part: 'js', line: null, what: 'tile-unused' }]);
  expect(inCode('// Homey.tile.get()\nHomey.ready();', draws)).toHaveLength(1);
  expect(inCode("Homey.on('tile', show);\nHomey.ready();", draws)).toEqual([]);
  expect(inCode('const { tile } = Homey;\nHomey.ready();', draws)).toEqual([]);
});

test('with kinds that are right it is the permission that is not known, and else the kinds', () => {
  const field = (over: Raw): unknown[] => list(work({ js: 'Homey.tile.get(); Homey.ready();', ...over })).flatMap((problem) => (problem.what === 'field' ? [problem.field] : []));
  expect(field({ draws: { kinds: ['climate'] }, permissions: ['later'] })).toEqual(['permissions']);
  expect(field({ draws: { kinds: ['later'] } })).toEqual(['draws']);
});
