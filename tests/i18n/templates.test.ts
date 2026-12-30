import { expect, test } from 'vitest';
import { createTranslate, t } from '../../src/i18n';
import type { MessageKey } from '../../src/i18n';
import { en } from '../../src/i18n/en';
import { nl } from '../../src/i18n/nl';
import type { TileSpec } from '../../src/dashboard/types';

/** Every text of the templates, by the start of its key. */
const KEYS: Record<string, string> = {
  templates: `
    title lead cssNote none one many inBrowser inDemo add add.starter add.empty add.text add.there paste pasteOpen newName for forAny tiles.none tiles.one
    tiles.many tiles.least.one tiles.least.many tiles.theme from.house from.other from.waiting here broken edit view copy copyName rename nameField nameTaken nameEmpty remove removeAsk
    removeTiles.none removeTiles.one removeTiles.many removeTiles.least.one removeTiles.least.many removeTiles.theme removed menuOf waiting.one waiting.many waitingAway review review.texts review.slots review.text
    review.changed allow allowCss allowCssHelp revoke revokeAsk revoked paused resume resumeAway safe why.wait why.update full`,
  'templates.no': 'at-home role bad too-big unreachable busy',
  templateKinds: 'title lead plain any all asAny of builtIn make slots slotsHelp slotIs slotOpen',
  tileSettings: 'look',
  'tileSettings.look': 'theme themeNow plain pick edit slots optional icon',
  'tileSettings.look.why': 'slot themeSlot gone error waiting paused widget kind cannot safe contrast',
  template: `
    of ofOther tabs tab.blocks tab.text tab.css with withSample state mode size.wide size.small size.tall size.large sizeHint.wide sizeHint.small corner
    phone live save saved savedAway discard discardAsk copy elsewhere gone plain.one plain.many plainTiles.one plainTiles.many textField problems
    noProblems line goTo fix replace keys keyValue keyBlock list.blocks list.props list.options alarm cssOther cssLetter legible.good legible.bad face faceCount.one
    faceCount.many addFace removeFace addBlock tree chosen up down in out removeBlock moved cannotMove group.layout group.content group.control is.icon
    is.name is.state main mainIs valueIs always whenOwn whenHelp dialHelp sliderHelp guardHelp iconOther kinds slots`,
  'template.block': 'stack row grid layer spacer icon name state value text image chart bar ring chip slider dial toggle buttons',
  'template.prop': 'of size colour when align part gap justify wrap columns unit places lines src fit ratio name range fill min max icon text',
  'template.says': 'gap',
  'template.option': 'standard auto primary secondary tertiary surface muted start center end stretch between none normal small cover contain ratio.auto 24h yes no',
  'template.slot': 'add name label kinds optional',
  'template.problem': `
    noTemplate notClosed closedOnly badSign quote twice unknownBlock unknownBlockNear unknownProp unknownPropNear badOption badOptionNear needs address
    nameEmpty nameLong kindEmpty kindUnknown kindNever noFace faceTwice tooManyFaces tooManyBlocks tooDeep tooManyControls tooManyCharts tooManyImages
    inside oneInside strayText slotName slotTwice tooManySlots slotLabel partName controlSlot tooBig css value notOnDevice notOnDeviceNear notSettable
    guarded realState corner small outside noHistory manyShown.charts manyShown.images noFile`,
  templateStart: 'dimmer chart ring chips photo plain',
  'templateStart.word': 'on off was now to heating cooling idle plugged unplugged',
  'valueText.about': 'level active warn unavailable',
  'files.use': 'template',
};
const ALL = Object.entries(KEYS).flatMap(([start, ends]) => ends.trim().split(/\s+/).map((end) => `${start}.${end}` as MessageKey));

/** The text of a key in Dutch and in English. */
const both = (key: string, params?: Record<string, string | number>): [string, string] =>
  [t(key as MessageKey, params), createTranslate('en')(key as MessageKey, params)];
/** The keys in a list that have no text. */
const without = (keys: readonly string[]): string[] => keys.filter((key) => !(key in nl) || !(key in en));

const BLOCKS = ['stack', 'row', 'grid', 'layer', 'spacer', 'icon', 'name', 'state', 'value', 'text', 'image', 'chart', 'bar', 'ring', 'chip', 'slider', 'dial', 'toggle', 'buttons'];
/** The words somebody can choose for a property of a block; a size and a ratio such as 4:3 are shown as they are written. */
const OPTIONS = {
  align: ['start', 'center', 'end', 'stretch'], colour: ['auto', 'primary', 'secondary', 'tertiary', 'surface', 'muted'],
  gap: ['none'], justify: ['start', 'center', 'end', 'between'], wrap: ['yes', 'no'], unit: ['normal', 'small', 'none'], fit: ['cover', 'contain'],
  ratio: ['ratio.auto'], range: ['24h'], fill: ['yes', 'no'],
};
/** The properties of blocks; the ones of the whole template have a heading of their own. */
const PROPERTIES = [
  'of', 'size', 'colour', 'when', 'align', 'part', 'gap', 'justify', 'wrap', 'columns', 'unit', 'places', 'lines', 'src', 'fit', 'ratio', 'name', 'range', 'fill', 'min', 'max', 'icon',
];

test('templates: every text is there in both languages, with the same places to fill in and a real apostrophe', () => {
  expect(new Set(ALL).size).toBe(ALL.length);
  expect(without(ALL)).toEqual([]);
  const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((found) => found[1]).sort();
  for (const key of ALL) {
    expect([key, names(en[key])]).toEqual([key, names(nl[key])]);
    for (const text of [nl[key], en[key]]) expect([key, text.trim() !== '' && text === text.trim(), text.includes("'")]).toEqual([key, true, false]);
  }
});

test('templates: every block, every property of one and every choice has its words', () => {
  expect(without(BLOCKS.map((kind) => `template.block.${kind}`))).toEqual([]);
  expect(without(PROPERTIES.map((name) => `template.prop.${name}`))).toEqual([]);
  expect(without(Object.values(OPTIONS).flat().map((option) => `template.option.${option}`))).toEqual([]);
  // Two choices of one property never read the same, and neither do two blocks.
  for (const list of [BLOCKS.map((kind) => `template.block.${kind}`), ...Object.values(OPTIONS).map((options) => options.map((option) => `template.option.${option}`))]) {
    for (const language of [0, 1] as const) expect(new Set(list.map((key) => both(key)[language])).size, list.join(' ')).toBe(list.length);
  }
});

test('templates: every mistake has a sentence, and one that knows a better word also has the sentence that names it', () => {
  const codes = KEYS['template.problem']!.trim().split(/\s+/);
  const near = codes.filter((code) => code.endsWith('Near'));
  expect(near).toEqual(['unknownBlockNear', 'unknownPropNear', 'badOptionNear', 'notOnDeviceNear']);
  for (const code of near) {
    expect(codes).toContain(code.slice(0, -'Near'.length));
    for (const text of both(`template.problem.${code}`)) expect([code, /\{near\}\?$/.test(text)]).toEqual([code, true]);
  }
  // What the CSS and a text with values say of themselves goes in whole; every other mistake is a sentence.
  for (const code of codes.filter((each) => each !== 'css' && each !== 'value')) {
    for (const text of both(`template.problem.${code}`)) expect([code, /[.?>]$/.test(text)]).toEqual([code, true]);
  }
  expect(both('template.problem.css', { text: 'x' })).toEqual(['In de CSS: x', 'In the CSS: x']);
  expect(both('template.problem.noTemplate')).toEqual(['Begin met <template name="…" for="…">.', 'Start with <template name="…" for="…">.']);
});

test('templates: a tile says why it is the plain tile, and a change that was not made says why', () => {
  // The first two are choices, no reasons: the theme has no template for this kind, or somebody chose the plain tile.
  const why: Record<string, string> = {
    none: 'tileSettings.look.theme', plain: 'tileSettings.look.plain',
    ...Object.fromEntries(['gone', 'error', 'waiting', 'paused', 'safe', 'contrast', 'kind', 'slot', 'widget', 'cannot'].map((reason) => [reason, `tileSettings.look.why.${reason}`])),
  };
  expect(without(Object.values(why))).toEqual([]);
  const refused = { 'at-home': 'templates.no.at-home', role: 'templates.no.role', bad: 'templates.no.bad', 'too-big': 'templates.no.too-big', full: 'templates.full', unreachable: 'templates.no.unreachable', busy: 'templates.no.busy' };
  expect(without(Object.values(refused))).toEqual([]);
  for (const key of [...Object.values(why).slice(2), ...Object.values(refused)]) for (const text of both(key, { name: 'Strak', label: 'Buiten', max: 50 })) expect(text, key).toMatch(/^[A-Z][^{}]+\.$/);
  expect(without(['wait', 'update'].map((reason) => `templates.why.${reason}`))).toEqual([]);
});

test('templates: what they are for is said with the names the kinds of tiles already have', () => {
  const kinds: Exclude<TileSpec['kind'], 'camera' | 'widget'>[] = [
    'light', 'switch', 'sensor', 'multi', 'tank', 'button', 'generic', 'flow', 'climate', 'cover', 'media', 'guard', 'fan', 'vacuum', 'appliance', 'charger', 'car', 'mower', 'fridge', 'cooking', 'humidity',
  ];
  expect(without(kinds.map((kind) => `css.kind.${kind}`))).toEqual([]);
  expect(both('templates.for', { kinds: 'Lamp' })).toEqual(['voor Lamp', 'for Lamp']);
  expect(both('templateKinds.any')).toEqual(['Elke andere soort', 'Every other kind']);
});

test('templates: names of a style read the same here as where the style is chosen', () => {
  for (const language of ['nl', 'en'] as const) {
    const say = createTranslate(language);
    expect(say('templates.paused')).toContain(say('theme.style.rustig'));
    expect(say('tileSettings.look.why.contrast')).toContain(say('theme.style.helder'));
  }
});

test('templates: one is not many', () => {
  const pairs = ALL.filter((key) => key.endsWith('.one')).map((key) => [key, key.replace(/\.one$/, '.many')] as const);
  expect(pairs).toHaveLength(9);
  for (const [one, many] of pairs) {
    for (const text of both(one)) expect([one, text.includes('{count}')]).toEqual([one, false]);
    for (const text of both(many)) expect([many, text.includes('{count}')]).toEqual([many, true]);
  }
});
