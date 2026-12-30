import { expect, test } from 'vitest';
import type { WidgetFields } from '../../src/dashboard/types';
import { templateFileUses, themeUses, usesOf, usesOfName, usesThatHold, widgetUses } from '../../src/files/uses';
import { createTranslate } from '../../src/i18n';
import type { TileLayout } from '../../src/layout/types';
import { BUILT_IN, type ThemeFile } from '../../src/theme/look';
import { withPicks } from '../../src/theme/picks';
import { pickedValue } from '../../src/widgets/picked';
import { fakeFiles } from '../helpers/files';
import { board, hubLayout, overview, ownSection, tileLayout } from '../helpers/layout';
import { inFace } from '../helpers/template-texts';
import { fakeTemplates } from '../helpers/templates';

const t = createTranslate('nl');
const theme = (more: Partial<ThemeFile>): ThemeFile => ({ format: 2, id: 't-aaaaaaaaaaaaaaaa', name: 'Avondlicht', maker: '', base: 'glas', seed: null, userSeed: true, knobs: {}, app: '1.9.0', ...more });
const styled = (text: string, version = 2): ThemeFile => theme({ css: { version, text } });
const refs = (file: ThemeFile): string[] => themeUses([file]).map((found) => found.ref);

test.each(['both', 'light', 'dark'] as const)('the photo behind the page counts in %s', (layer) => {
  expect(themeUses([theme({ values: { [layer]: { 'page-photo': 'asset:avondmeer', 'tile-bg': '#112233' } } })])).toEqual([
    { ref: 'avondmeer', use: { what: 'theme', id: 't-aaaaaaaaaaaaaaaa', name: 'Avondlicht', how: ['files.how.backdrop'] } },
  ]);
});

test('a theme without files, such as those of the app, names none', () => {
  expect(themeUses([...BUILT_IN, theme({ values: { both: { 'page-photo': 'none' } }, css: { version: 2, text: 'page { background: url("data:image/png;base64,AAAA") }' } })])).toEqual([]);
});

test('a value that this version does not know counts as well: the theme is kept with it', () => {
  expect(themeUses([theme({ values: { dark: { 'later-value': '"asset:later", serif' } } })])).toEqual([
    { ref: 'later', use: { what: 'theme', id: 't-aaaaaaaaaaaaaaaa', name: 'Avondlicht', how: ['files.how.value'] } },
  ]);
});

test.each([
  ['in double quotes', 'page { background: url("asset:zon") }'],
  ['in single quotes', "page { background: url('asset:zon') }"],
  ['without quotes', 'page { background: url(asset:zon) }'],
  ['with a letter as a code', 'page { background: url("\\61sset:zon") }'],
  ['without quotes and with a letter as a code', 'page { background: url(\\61 sset:zon) }'],
  ['with a code in its name', 'page { background: url("asset:z\\6f n") }'],
  ['as a mask', 'tile-icon { mask-image: url("asset:zon") }'],
  ['as a font', 'tile-name { font-family: "asset:zon", serif }'],
  ['in a rule that is not on the list', 'tile { background: url("asset:zon") } nowhere { cursor: url("asset:zon"), auto }'],
  ['in CSS that ends halfway', 'page { background: url("asset:zon'],
  ['in an address that is no address', 'page { background: url(asset:zon "x") }'],
  ['in a comment', '/* page { background: url("asset:zon") } */'],
  ['in a comment with a letter as a code', '/* page { background: url("\\61sset:zon") } */'],
  ['in a comment with an apostrophe', "/* don't */ /* it's url(asset:zon) */"],
  ['in a comment that is not closed', 'page {} /* url("asset:zon")'],
  ['between curly quotes', 'page { background: url(“asset:zon”) }'],
  ['between single curly quotes', 'page { background: url(‘asset:zon’) }'],
  ['between low and high quotes, in a comment', '/* „asset:zon” */'],
  ['between angle quotes, in a comment', '/* «asset:zon» */'],
  ['before an ellipsis, in a comment', '/* asset:zon… */'],
  ['before a dash, in a comment', '/* asset:zon—that of the garden */'],
])('CSS that names a file %s uses it', (_, text) => {
  expect(refs(styled(text))).toEqual(['zon']);
  // also in CSS of a version that shows no files
  expect(refs(styled(text, 1))).toEqual(['zon']);
});

test.each(['url("asset:../zon")', 'url("asset:Zon")', 'url("asset:zonNig")', 'url("asset:zon.png")', 'url("asset:")', 'url("https://example.com/zon.png")', 'url("xasset:zon")', 'url("asset:zoné")', 'url("asset:zone\u0301")', 'url("asset:zon٣")'])('%s names no file', (text) => {
  expect(refs(styled(`page { background: ${text} }`))).toEqual([]);
});

test('a theme that names a file in more places is there once, with every reason once', () => {
  const file = theme({
    values: { light: { 'page-photo': 'asset:avondmeer' }, dark: { 'page-photo': 'asset:avondmeer' } },
    css: { version: 2, text: 'page-backdrop { background: url("asset:avondmeer") } hero { background: url("asset:avondmeer"), url("asset:zon") }' },
  });
  expect(themeUses([file])).toEqual([
    { ref: 'avondmeer', use: { what: 'theme', id: file.id, name: 'Avondlicht', how: ['files.how.backdrop', 'files.how.css'] } },
    { ref: 'zon', use: { what: 'theme', id: file.id, name: 'Avondlicht', how: ['files.how.css'] } },
  ]);
});

/** What is said of each file that a theme names: its line of its own, and what goes with it. */
const lines = (file: ThemeFile) => themeUses([file]).map(({ ref, use }) => [ref, use.what, use.id, use.part, use.how]);
const ID = 't-aaaaaaaaaaaaaaaa';

test.each(['both', 'light', 'dark'] as const)('a letter of the text and one of the headings each have a line of their own, in %s', (layer) => {
  expect(lines(theme({ values: { [layer]: { 'font-family': 'asset:retro', 'font-display': 'asset:sierlijk' } } }))).toEqual([
    ['retro', 'theme', ID, 'letter', []], ['sierlijk', 'theme', ID, 'display', []],
  ]);
  // one file for both of them stands there twice
  expect(lines(theme({ values: { [layer]: { 'font-family': 'asset:retro', 'font-display': 'asset:retro' } } })).map(([, , , part]) => part)).toEqual(['letter', 'display']);
});

test('a drawing as the shape of a tile or behind an icon, and one in the place of an icon, however it is drawn', () => {
  let file = withPicks(theme({}), { tileShape: { file: 'asset:golf', room: [10, 10, 10, 10] } });
  file = withPicks(file, { iconOff: { file: 'asset:rondje' }, iconOn: { file: 'asset:golf' } });
  file = withPicks(file, { iconFile: { icon: 'lightbulb', ref: { file: 'asset:kachel', colours: false } } });
  file = withPicks(file, { iconFile: { icon: 'mode_fan', ref: { file: 'asset:ventilator', colours: true } } });
  file = withPicks(file, { iconFile: { icon: 'bolt', ref: { file: 'asset:kachel', colours: true } } });
  expect(lines(file)).toEqual([
    ['golf', 'theme', ID, 'shape', []], ['rondje', 'theme', ID, 'shape', []], ['kachel', 'theme', ID, 'icon', []], ['ventilator', 'theme', ID, 'icon', []],
  ]);
  // what is chosen for light alone does nothing, and still the theme is kept with it
  expect(lines(theme({ values: { light: { 'icon-file-bolt': 'asset:kachel colours', 'pick-tile-shape': 'asset:golf 5 5 5 5' } } }))).toEqual([['kachel', 'theme', ID, 'icon', []], ['golf', 'theme', ID, 'shape', []]]);
});

test('a letter that only CSS uses is a letter of the theme too, and says that CSS does that', () => {
  const text = 'tile-name { font-family: "asset:retro", serif } hero { background: url("asset:zon") }';
  expect(lines(styled(text))).toEqual([['retro', 'theme', ID, 'letter', ['files.how.css']], ['zon', 'theme', ID, undefined, ['files.how.css']]]);
  expect(lines({ ...styled(text), values: { both: { 'font-family': 'asset:retro' } } })[0]).toEqual(['retro', 'theme', ID, 'letter', ['files.how.value', 'files.how.css']]);
  // CSS of a version without letters of the house names it and shows nothing with it
  expect(lines(styled(text, 1))[0]).toEqual(['retro', 'theme', ID, undefined, ['files.how.css']]);
});

test('a letter, an icon and a shape under a name of before are of the file, each on its line, and that name cannot go', () => {
  const { files } = fakeFiles([{ name: 'retro', kind: 'font', aliases: ['oud-retro', 'ooit'] }, { name: 'kachel', kind: 'icon', aliases: ['haard'] }]).view();
  const file = theme({ values: { both: { 'font-family': 'asset:oud-retro', 'font-display': 'asset:retro', 'icon-file-bolt': 'asset:haard colours', 'pick-tile-shape': 'asset:haard 5 5 5 5' } } });
  const { byName, missing, idleAliases } = usesOf(files, themeUses([file, theme({ id: 't-bbbbbbbbbbbbbbbb', name: 'Zee', values: { dark: { 'font-family': 'asset:retro' } } })]));
  expect([byName.get('retro')!.map(({ name, part }) => [name, part]), byName.get('kachel')!.map(({ name, part }) => [name, part])]).toEqual([
    [['Avondlicht', 'letter'], ['Avondlicht', 'display'], ['Zee', 'letter']], [['Avondlicht', 'icon'], ['Avondlicht', 'shape']],
  ]);
  expect([missing, [...idleAliases]]).toEqual([[], [['retro', ['ooit']]]]);
});

const widget = (id: string, settings: WidgetFields['settings'], label: string | null = null): TileLayout =>
  tileLayout({ kind: 'widget', id, size: 'wide', widget: 'own:0123456789abcdef', settings }, { label });

test('a widget uses the files that its settings name, on every dashboard of every layout', () => {
  const one = hubLayout([
    overview([ownSection('s', [widget('w1', { picture: 'asset:avondmeer', title: 'Foto' }, 'Het meer')])]),
    board('b2', [ownSection('s2', [widget('w2', { left: 'asset:zon', right: 'asset:avondmeer', again: 'asset:zon' })])]),
  ]);
  const other = hubLayout([overview(null), board('b3', [ownSection('s3', [widget('w3', { text: 'zo noem je hem: url("asset:zon")', on: true, at: null })])])]);
  expect(widgetUses([one, other], t)).toEqual([
    { ref: 'avondmeer', use: { what: 'widget', id: 'w1', name: 'Het meer', how: ['files.how.widget'] } },
    { ref: 'zon', use: { what: 'widget', id: 'w2', name: 'Widget', how: ['files.how.widget'] } },
    { ref: 'avondmeer', use: { what: 'widget', id: 'w2', name: 'Widget', how: ['files.how.widget'] } },
  ]);
  expect(widgetUses([one], t, (id) => (id === 'own:0123456789abcdef' ? 'Lijstje' : undefined)).map(({ use }) => use.name)).toEqual(['Het meer', 'Lijstje', 'Lijstje']);
});

test('a file that was chosen in the window of an own widget counts as well', () => {
  expect(widgetUses([hubLayout([board('b', [ownSection('s', [widget('w', { photo: pickedValue('asset', 'asset:avondmeer') })])])])], t).map(({ ref }) => ref)).toEqual(['avondmeer']);
});

test('a template is a place of its own, also one of somebody else, one that waits and one with a mistake in it', () => {
  const { items } = fakeTemplates([
    { text: inFace('<image src="asset:auto"/><icon src="asset:kachel"/>', { before: '<css>tpl { background: url("asset:zon") } name { mask-image: url("asset:auto") }</css>' }) },
    { from: 'other', waiting: true, text: inFace('<icon src="asset:haard"/>') }, { text: inFace('<icon src="asset:kachel"') }, { text: inFace('<name/>') },
  ]).list();
  const names = ['Garage', 'Van Noor', 'Half', 'Strak'];
  const found = templateFileUses(items, (text) => names[items.findIndex((one) => one.text === text)]!, t);
  const place = (at: number) => ({ what: 'template', id: items[at]!.id, name: `sjabloon ${names[at]}`, how: [] });
  expect(found).toEqual([
    { ref: 'zon', use: place(0) }, { ref: 'auto', use: place(0) }, { ref: 'kachel', use: place(0) }, { ref: 'haard', use: place(1) }, { ref: 'kachel', use: place(2) },
  ]);
  const { files } = fakeFiles([{ name: 'kachel', kind: 'icon', aliases: ['haard'] }, { name: 'auto' }]).view();
  const { byName, missing } = usesOf(files, found);
  expect([byName.get('kachel')!.map(({ name }) => name), byName.get('auto')!.map(({ name }) => name), missing]).toEqual([['sjabloon Garage', 'sjabloon Van Noor', 'sjabloon Half'], ['sjabloon Garage'], ['zon']]);
});

test('what only a widget shows is in use, so it is not among what can go; also under a name of before', () => {
  const chosen = (name: string) => widgetUses([hubLayout([board('b', [ownSection('s', [widget('w', { photo: pickedValue('asset', `asset:${name}`) }, 'Kamerkaart')])])])], t);
  const { files } = fakeFiles([{ name: 'avondmeer', aliases: ['meer'] }, { name: 'zon' }]).view();
  for (const name of ['avondmeer', 'meer']) {
    const { byName, missing } = usesOf(files, chosen(name));
    expect([byName.get('avondmeer'), byName.get('zon'), missing]).toEqual([[{ what: 'widget', id: 'w', name: 'Kamerkaart', how: ['files.how.widget'] }], [], []]);
  }
});

test('a name of before counts for the file, what is not here is missing, and a name of before that nothing uses can go', () => {
  const { files } = fakeFiles([
    { name: 'avondmeer', aliases: ['meer', 'oud-meer'] }, { name: 'zon', kind: 'icon' }, { name: 'leeg', aliases: ['vroeger'] }, { name: 'stil' },
  ]).view();
  const use = themeUses([
    theme({ values: { both: { 'page-photo': 'asset:meer' } }, css: { version: 2, text: 'hero { background: url("asset:avondmeer") }' } }),
    theme({ id: 't-bbbbbbbbbbbbbbbb', name: 'Zee', css: { version: 2, text: 'hero { background: url("asset:weg") } rest { background: url("asset:weg") }' } }),
  ]);
  const placed = widgetUses([hubLayout([board('b', [ownSection('s', [widget('w', { a: 'asset:meer', b: 'asset:weg' })])])])], t);
  const { byName, missing, idleAliases } = usesOf(files, [...use, ...placed]);
  expect([...byName]).toEqual([
    ['avondmeer', [
      { what: 'theme', id: 't-aaaaaaaaaaaaaaaa', name: 'Avondlicht', how: ['files.how.backdrop', 'files.how.css'] },
      { what: 'widget', id: 'w', name: 'Widget', how: ['files.how.widget'] },
    ]],
    ['zon', []], ['leeg', []], ['stil', []],
  ]);
  expect(missing).toEqual(['weg']);
  expect([...idleAliases]).toEqual([['avondmeer', ['oud-meer']], ['leeg', ['vroeger']]]);
});

test('what is named with asset: before it, as a layout does, is the same file', () => {
  const { files } = fakeFiles([{ name: 'avondmeer' }]).view();
  const use = { what: 'album', id: 'zomer', name: 'Zomer', how: ['files.use.album'] } as const;
  const { byName, missing } = usesOf(files, [{ ref: 'asset:avondmeer', use }, { ref: 'asset:weg', use }]);
  expect(byName.get('avondmeer')).toEqual([use]);
  expect(missing).toEqual(['weg']);
});

test('the uses of a name that no file has: whatever gets that name is shown there at once', () => {
  const found = [...themeUses([theme({ values: { both: { 'page-photo': 'asset:avondmeer' } } }), theme({ id: 't-bbbbbbbbbbbbbbbb', name: 'Zee', css: { version: 2, text: 'page { background: url("asset:avondmeer") }' } })])];
  const beach = fakeFiles([{ name: 'strand', aliases: ['zee'] }]).view().files;
  expect(usesOfName(beach, found, 'avondmeer').map(({ name }) => name)).toEqual(['Avondlicht', 'Zee']);
  expect(usesOfName(beach, found, 'plas')).toEqual([]);
  // of a name that a file has, also as one of before, those are the uses of that file
  expect(usesOfName(fakeFiles([{ name: 'avondmeer' }]).view().files, found, 'avondmeer')).toEqual([]);
  expect(usesOfName(fakeFiles([{ name: 'meer', aliases: ['avondmeer'] }]).view().files, found, 'avondmeer')).toEqual([]);
});

test('a name that was chosen for a widget keeps every other file off, but not the one that had it last, nor when it was only written there', () => {
  const settings = { photo: pickedValue('asset', 'asset:avondmeer'), text: 'asset:plas' };
  const found = [
    ...themeUses([theme({ values: { both: { 'page-photo': 'asset:avondmeer' } } })]),
    ...widgetUses([hubLayout([board('b', [ownSection('s', [widget('w', settings, 'Kamerkaart')])])])], t),
  ];
  const source = fakeFiles([]);
  source.put([{ name: 'strand', id: '0b' }], [{ name: 'avondmeer', id: '0b' }, { name: 'meer', id: '0a', aliases: ['avondmeer'] }]);
  const holds = (id: string, name: string): string[] => usesThatHold(source.view(), found, { id }, name).map((use) => use.name);
  expect([holds('0b', 'avondmeer'), holds('0a', 'avondmeer'), holds('0b', 'plas'), holds('0b', 'strand')]).toEqual([['Kamerkaart'], [], [], []]);
  // of what is gone for good nobody can say any more what it was
  source.put([{ name: 'strand', id: '0b' }]);
  expect(holds('0a', 'avondmeer')).toEqual(['Kamerkaart']);
  // one that a file has is that of the file
  source.put([{ name: 'meer', id: '0a', aliases: ['avondmeer'] }]);
  expect(holds('0b', 'avondmeer')).toEqual([]);
});
