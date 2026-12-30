// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { startFrame } from '../../../src/widgets/frame/runtime';
import { WIDGET_PERMISSIONS } from '../../../src/widgets/permissions';
import { HOMEY_API, nearest, suggest, type ApiEntry } from '../../../src/widgets/workbench/complete';

const TOKENS = ['--c-primary', '--c-surface', '--radius-tile', '--tile-bg', '--tile-fg', '--on-tile'];

/** How an entry is written after `Homey.`: a name, or the event it is. */
const wordOf = (entry: ApiEntry): string => (entry.event ? `on('${entry.name}')` : entry.name);
/** What is offered where the caret stands, which is the | in the code. */
function at(code: string, kind: 'html' | 'css' | 'js' | 'json' = 'js', tokens: readonly string[] = TOKENS) {
  const caret = code.indexOf('|');
  return suggest(code.replace('|', ''), caret, kind, tokens);
}
const labels = (code: string, kind?: 'html' | 'css' | 'js' | 'json', tokens?: readonly string[]) => at(code, kind, tokens)?.list.map(({ label }) => label) ?? null;
/** The code after a suggestion is taken. */
const taken = (code: string, n = 0, kind?: 'html' | 'css' | 'js' | 'json') => {
  const caret = code.indexOf('|');
  const { from, list } = at(code, kind)!;
  return code.slice(0, from) + list[n]!.insert + code.slice(caret + 1);
};

// ----- the list, and the frame a widget really runs in -----

/** Every name a widget finds in its frame, and every event it can hear there. */
function inTheFrame(): string[] {
  const parent = { postMessage: () => {} };
  let hear: ((event: unknown) => void) | null = null;
  const win = Object.create(window, {
    origin: { value: 'null' }, parent: { value: parent }, location: { value: { href: 'http://hub.local/widget-frame.html' } },
    addEventListener: { value: (type: string, fn: (event: unknown) => void) => { if (type === 'message') hear = fn; } },
  }) as Window & typeof globalThis;
  expect(startFrame(win)).toBe(true);
  hear!({ source: parent, origin: 'http://hub.local', data: { eh: 'widget', type: 'load', widget: { html: '', css: '', js: 'window.givenHomey = Homey;' } } });
  const Homey = (window as unknown as { givenHomey: Record<string, unknown> }).givenHomey;
  const names = Object.entries(Homey).flatMap(([name, value]) => (typeof value === 'function' ? [name] : Object.keys(value as object).map((inner) => `${name}.${inner}`)));
  const events = [...readFileSync('src/widgets/frame/runtime.ts', 'utf8').matchAll(/\bemit\('([\w.]+)'/g)].map(([, name]) => `on('${name}')`);
  return [...names.filter((name) => name !== 'on'), ...new Set(events)];
}

test('the list has everything a frame gives, and nothing a frame does not know', () => {
  const given = inTheFrame();
  expect(given).toContain('devices.setCapabilityValue');
  expect(given).toContain("on('settings.set')");
  const listed = HOMEY_API.map(wordOf);
  expect(new Set(listed).size).toBe(listed.length);
  expect([...listed].sort()).toEqual([...given].sort());
});

test('every name says what it does with a text of its own, how it is called, and a permission that exists', () => {
  expect(HOMEY_API.map(({ about }) => about).sort()).toEqual([
    'ready', 'language', 'text', 'instance', 'settings', 'settingsNews', 'deviceIds', 'device', 'deviceNews', 'devicesNews', 'setValue', 'openDevice', 'flow', 'openBoard',
    'zones', 'zone', 'history', 'weather', 'weatherNews', 'energy', 'energyNews', 'asset', 'theme', 'themeNews', 'setHeight', 'size', 'sizeNews', 'insets', 'insetsNews',
    'visibility', 'tile', 'tileNews', 'storeGet', 'storeKeys', 'storeSet', 'storeUpdate', 'storeRemove', 'storeBatch', 'storeNews',
  ].sort());
  for (const entry of HOMEY_API) {
    if (entry.event) expect(entry.call).toBe(`Homey.on('${entry.name}', fn)`);
    else expect(entry.call).toMatch(new RegExp(`^Homey\\.${entry.name.replaceAll('.', '\\.')}\\([^()]*\\)$`));
    if (entry.wants !== undefined) expect(WIDGET_PERMISSIONS).toContain(entry.wants);
  }
  const wants = (name: string) => HOMEY_API.find((entry) => wordOf(entry) === name)!.wants;
  expect([wants('devices.get'), wants('devices.setCapabilityValue'), wants('flows.start'), wants('store.set'), wants("on('weather')"), wants('ready'), wants('size'), wants("on('visibility')")])
    .toEqual(['devices', 'control', 'flows', 'storage', 'weather', undefined, undefined, undefined]);
});

// ----- after Homey -----

test('after Homey. there is everything', () => {
  expect(labels('  Homey.|')).toEqual(HOMEY_API.map(({ call }) => call));
  expect(at('Homey.|')!.from).toBe(6);
  expect(at('Homey.|')!.list[0]).toEqual({ insert: 'ready()', label: 'Homey.ready()', group: 'start', about: 'ready' });
});

test('what begins with the letters comes first, and then what has them at the start of another word', () => {
  const list = labels('const a = 1;\nHomey.s|')!;
  expect(list.slice(0, 4)).toEqual(['Homey.store.set(key, value)', 'Homey.size()', 'Homey.setHeight(px)', 'Homey.store.update(key, revision, value)']);
  const starts = list.map((label) => label.startsWith('Homey.s'));
  expect(starts.lastIndexOf(true)).toBeLessThan(starts.indexOf(false));
  expect(list).toEqual(expect.arrayContaining(['Homey.devices.setCapabilityValue(id, capability, value)', 'Homey.flows.start(id)', "Homey.on('size', fn)"]));
  expect(list).not.toContain('Homey.devices.get(id)');
  expect(list).not.toContain('Homey.theme()');
  expect(labels('Homey.SETH|')).toEqual(['Homey.setHeight(px)']);
  expect(labels('Homey.instanceid|')).toEqual(['Homey.getWidgetInstanceId()']);
});

test('the letters can go on past a dot, and what is not there gives nothing', () => {
  expect(labels('Homey.store.g|')).toEqual(['Homey.store.get(key)']);
  expect(labels('Homey?.zones.|')).toEqual(['Homey.zones.list()', 'Homey.zones.get(id)']);
  for (const code of ['Homey.nothing|', 'homey.|', 'myHomey.|', '$Homey.|', 'Homey|', 'Homey.ready(|', 'Homey.getSettings().|', '|']) expect(at(code), code).toBeNull();
});

test('what is taken is a call, up to its first value, and never a second bracket', () => {
  expect(taken('  Homey.siz|')).toBe('  Homey.size()');
  expect(taken('Homey.store.se|;')).toBe('Homey.store.set(;');
  expect(taken('Homey.siz|()')).toBe('Homey.size()');
  expect(taken('Homey.visib|')).toBe("Homey.on('visibility', ");
});

test('from is where the piece begins that is replaced, also within a word', () => {
  expect(at('a;\nHomey.sto|re.set(1)')).toMatchObject({ from: 9 });
  expect(at("Homey.on( 'dev|ice', f)")).toMatchObject({ from: 11 });
  expect(at('a { color: var(--ti|le-fg) }', 'css')).toMatchObject({ from: 15 });
});

test('in the text of Homey.on there are the events', () => {
  const events = HOMEY_API.filter(({ event }) => event).map(({ call }) => call);
  for (const code of ["Homey.on('|", 'Homey.on("|', 'Homey.on(`|', "Homey?.on( '|', f)"]) expect(labels(code), code).toEqual(events);
  expect(labels("Homey.on('dev|")).toEqual(["Homey.on('device', fn)", "Homey.on('devices', fn)"]);
  expect(taken("Homey.on('vis|', f)")).toBe("Homey.on('visibility', f)");
  for (const code of ["// Homey.on('|", "Homey.on('device', '|", "'Homey.on(\"|", "x.on('|", "Homey.on('none|"]) expect(at(code), code).toBeNull();
});

test('a note or a text gives nothing, and code within a template does', () => {
  for (const code of ['// Homey.|', '/* one\nHomey.|', "'Homey.|", '"Homey.|"', '`one\nHomey.|`', '`${1} Homey.|`']) expect(at(code), code).toBeNull();
  for (const code of ['/* one */ Homey.|', "'one'\nHomey.|", '`${Homey.|}`', "a = b / 2; Homey.| // '", '/["\']/.test(a);\nHomey.|']) expect(at(code), code).not.toBeNull();
  expect(at('<p>Homey.|</p>', 'html')).toBeNull();
  expect(at('/* */ Homey.|', 'css')).toBeNull();
  expect(at('{ "js": "Homey.|" }', 'json')).toBeNull();
});

// ----- the values of the theme -----

test('var(-- gives the values a widget gets, those of a tile first', () => {
  expect(at('a { color: var(--|) }', 'css')).toEqual({
    from: 15,
    list: ['--tile-bg', '--tile-fg', '--c-primary', '--c-surface', '--radius-tile', '--on-tile'].map((token) => ({ insert: token, label: token, group: 'token', about: { token } })),
  });
  expect(labels('a { color: var( --c|', 'css')).toEqual(['--c-primary', '--c-surface']);
  expect(labels('a { color: var(--ti|', 'css')).toEqual(['--tile-bg', '--tile-fg', '--radius-tile', '--on-tile']);
  expect(labels('a { color: var(--none, var(--TILE-F|', 'css')).toEqual(['--tile-fg']);
  for (const code of ['a { color: var(--zz|', 'a { --c|', 'a { color: var(--c-primary)|', 'a { color: var(--c-primary, |', 'a { color: myvar(--|']) expect(at(code, 'css'), code).toBeNull();
});

test('also in a style in the HTML and in a text in the code, and nowhere else', () => {
  for (const code of ['<p style="color: var(--|"></p>', "<p class='a' STYLE = '\n color: var(--|'", '<p style=color:var(--|>', '<style>\n.a { color: var(--|']) expect(at(code, 'html'), code).not.toBeNull();
  for (const code of ['<p>var(--|</p>', '<p title="var(--|">', '<p style="color: red" title="var(--|">', '<!-- <p style="color: var(--|"> -->', '<style>a { }</style>var(--|', '<style>/* var(--|', '<p style="content: \'var(--|"']) {
    expect(at(code, 'html'), code).toBeNull();
  }
  for (const code of ["a.style.color = 'var(--|'", 'a = "var(--|', 'a = `<p style="color: var(--|`']) expect(at(code), code).not.toBeNull();
  for (const code of ['var(--|', '// var(--|', "'a' + var(--|"]) expect(at(code), code).toBeNull();
  for (const code of ['/* var(--|', 'a { content: "var(--|']) expect(at(code, 'css'), code).toBeNull();
  expect(at('{ "css": "a { color: var(--|" }', 'json')).toBeNull();
});

test('there are never more than fifty', () => {
  const many = Array.from({ length: 80 }, (_, n) => `--c-${n}`);
  expect(labels('a { color: var(--|', 'css', [...many, '--tile-fg'])).toHaveLength(50);
  expect(labels('a { color: var(--|', 'css', [...many, '--tile-fg'])![0]).toBe('--tile-fg');
});

// ----- a name that is not there -----

test('a name with a slip in it is known for what it was meant to be', () => {
  expect(nearest('store.gett')).toBe('store.get');
  expect(nearest('getsettings')).toBe('getSettings');
  expect(nearest('getDevices')).toBe('getDeviceIds');
  expect(nearest('onn')).toBe('on');
  expect(nearest('ready')).toBe('ready');
  for (const name of ['iets', 'xy', 'getAll', 'store.find', '', 'toString', 'store']) expect(nearest(name), name).toBeNull();
});
