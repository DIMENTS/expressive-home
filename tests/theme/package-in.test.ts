import { describe, expect, test } from 'vitest';
import { createTranslate } from '../../src/i18n';
import { readTemplate } from '../../src/templates/check';
import { applyTemplateOps } from '../../src/templates/library';
import { starterText } from '../../src/templates/starters';
import { TEMPLATE_LIMITS } from '../../src/templates/types';
import type { LiveTheme } from '../../src/theme/live-file';
import type { ThemeFile } from '../../src/theme/look';
import { themesBytes } from '../../src/theme/looks-doc';
import { livingAlarm, onlyColours, planPack, type HouseNow, type InPlan } from '../../src/theme/package-in';
import { PACK_LIMITS, fromPackText, packFormat, packText, type PackTemplate, type StylePack } from '../../src/theme/package-file';
import { withPicks } from '../../src/theme/picks';
import { fromPackCode, toPackCode, toShareCode } from '../../src/theme/share-code';
import { themeAssets, withoutAssets } from '../../src/theme/theme-assets';
import { LIMITS_LOOKS } from '../../src/theme/theme-file';
import { busyFor } from '../helpers/busy-for';
import { FONT, ICON, LIVE, PHOTO, lineOf, packOfTheme, plainTheme, someBytes } from '../helpers/style-packs';

const [A, B, C] = ['tpl-aaaaaaaaaaaaaaaa', 'tpl-bbbbbbbbbbbbbbbb', 'tpl-cccccccccccccccc'];
const THEME = plainTheme().id;
const OTHER = 't-fedcba9876543210';
const RED = '#ba1a1a';
const house = (more: Partial<HouseNow> = {}): HouseNow => ({
  themes: [], themesBytes: 2, templates: [], templatesBytes: 7, packs: {}, capabilities: new Set(['measure_power', 'dim']), files: { free: 50_000_000, count: 500 }, names: new Map(), colours: () => [], seed: '#0b57d0', language: 'nl', away: false, ...more,
});
/** A template with these blocks in its small face. */
const tpl = (name: string, inside = '<name/>', more = '', kinds = 'light'): string => `<template name="${name}" for="${kinds}">${more}<face size="small">${inside}</face></template>`;
const pack = (items: PackTemplate[], kinds: NonNullable<StylePack['templates']>['kinds'] = {}, theme = plainTheme(), more: Partial<StylePack> = {}): StylePack => packOfTheme(theme, { templates: { items, kinds }, ...more });
const nameOf = ({ text }: PackTemplate): string => readTemplate(text).draft!.name;
/** A theme of this id that is here, with what came along with it. */
const known = (items: string[], maker = 'noorderlicht', id = THEME): Pick<HouseNow, 'themes' | 'packs'> => ({ themes: [plainTheme({ id, maker })], packs: { [id]: { items } } });

// ----- which template is which -----

test('a template that is new here is added as it is', () => {
  const text = tpl('Strak');
  const plan = planPack(pack([{ id: A, text }], { light: A, guard: false }), house());
  expect(plan).toMatchObject({ theme: plainTheme(), kinds: { light: A, guard: false }, add: [{ id: A, text }], update: [], renamed: [], broken: [], room: { templates: 1, limit: 50, over: null }, fakesAlarm: false, files: [], without: [] });
  expect(plan).not.toHaveProperty('live');
});

test('one that came with this very theme is brought up to date; of another maker, of another theme or of the house it gets a new id, and its kinds go along', () => {
  const [old, text] = [tpl('Strak'), tpl('Strak', '<value/>')];
  const there = (from: 'house' | 'other') => ({ templates: [{ id: A, text: old, from }] });
  const given = pack([{ id: A, text }], { light: A, any: A });
  expect(planPack(given, house({ ...known([A]), ...there('other') }))).toMatchObject({ add: [], update: [{ id: A, text }], kinds: { light: A, any: A }, renamed: [], theme: { id: THEME }, room: { templates: 1 } });
  // what stayed behind of this package when it did not get as far as its theme is mended by it
  expect(planPack(given, house({ packs: { [THEME]: { items: [A] } }, ...there('other') })).update).toHaveLength(1);
  const anew: [string, HouseNow][] = [
    ['another maker', house({ ...known([A], 'iemand anders'), ...there('other') })], ['another theme', house({ ...known([A], 'noorderlicht', OTHER), ...there('other') })],
    ['the house', house({ ...known([A]), ...there('house') })], ['not from a pack', house({ ...known([]), ...there('other') })],
  ];
  for (const [what, now] of anew) {
    const { add: [added, ...more], update, kinds, room } = planPack(given, now);
    expect([what, more, update, room.templates]).toEqual([what, [], [], 2]);
    expect(added!.id).toMatch(/^tpl-[a-z0-9]{16}$/);
    expect(added!.id).not.toBe(A);
    expect(kinds).toEqual({ light: added!.id, any: added!.id });
  }
});

test('a theme with the id of one by somebody else is another theme', () => {
  const plan = planPack(pack([]), house(known([], 'iemand anders')));
  expect(plan.theme).toMatchObject({ name: 'Avondlicht', maker: 'noorderlicht' });
  expect([plan.theme.id === THEME, /^t-[a-z0-9]{16}$/.test(plan.theme.id)]).toEqual([false, true]);
  expect(planPack(pack([]), house(known([]))).theme.id).toBe(THEME);
  // whoever takes only the colours does not write over the one of that other maker either
  expect(onlyColours(pack([]), plan.theme.id)).toEqual(plan.theme);
});

test('a theme that the house made itself is never written over, also when it comes back from somebody else under its own id', () => {
  const mine = plainTheme({ name: 'Avond', maker: '' });
  const [back, own] = [pack([], {}, plainTheme({ maker: '' })), new Set([THEME])];
  const plan = planPack(back, house({ themes: [mine], own }));
  expect([plan.theme.id === THEME, plan.replaces]).toEqual([false, null]);
  // a next one finds the one that came in before, and one that was taken in itself is still brought up to date
  const again = planPack(back, house({ themes: [mine, { ...plan.theme }], own }));
  expect([again.theme.id, again.replaces]).toEqual([plan.theme.id, 'Avondlicht']);
  expect(planPack(back, house({ themes: [mine], own: new Set() })).theme.id).toBe(THEME);
});

test('it says which theme here it takes the place of', () => {
  expect(planPack(pack([]), house()).replaces).toBeNull();
  expect(planPack(pack([]), house(known([], 'iemand anders'))).replaces).toBeNull();
  expect(planPack(pack([]), house({ themes: [plainTheme({ name: 'Avond' }), plainTheme({ id: OTHER })] })).replaces).toBe('Avond');
});

test('what came under an id of its own is known again: a second time nothing of it is there twice, and a next version finds the one before', () => {
  const given = pack([{ id: A, text: tpl('Strak') }, { id: B, text: tpl('Rond') }], { light: A });
  const here = [{ id: A, text: tpl('Eigen'), from: 'house' as const }];
  const first = planPack(given, house({ themes: [plainTheme({ maker: 'iemand anders' })], templates: here }));
  const [one, two] = first.add;
  expect(two!.id).toBe(B);
  const after = { packs: { [first.theme.id]: { items: first.add.map(({ id }) => id) } }, templates: [...here, ...first.add.map((item) => ({ ...item, from: 'other' as const }))] };
  // whether its theme came or not
  for (const themes of [[], [first.theme]]) {
    const again = planPack(pack([{ id: A, text: tpl('Strak', '<value/>') }, { id: B, text: tpl('Rond') }], { light: A }), house({ ...after, themes: [plainTheme({ maker: 'iemand anders' }), ...themes] }));
    expect(again).toMatchObject({ theme: { id: first.theme.id }, add: [], update: [{ id: one!.id, text: tpl('Strak', '<value/>') }, { id: B }], kinds: { light: one!.id } });
  }
  // of the house since: then it is not that one any more
  const own = planPack(given, house({ ...after, themes: [plainTheme({ maker: 'iemand anders' })], templates: after.templates.map((item) => ({ ...item, from: 'house' as const })) }));
  expect(own.update).toEqual([]);
  expect(own.add.every(({ id }) => ![A, B, one!.id].includes(id))).toBe(true);
});

test('a name that is there already gets a number, also in the text', () => {
  const templates = [{ id: B, text: tpl('Strak'), from: 'house' as const }];
  const text = '<!-- eerst -->\n<template  name="strak" for="light">\n<face size="small"><name/></face></template>';
  const plan = planPack(pack([{ id: A, text }, { id: C, text: tpl('Strak') }, { id: 'tpl-dddddddddddddddd', text: tpl('Rust &amp; ruimte') }]), house({ templates }));
  expect(plan.add.map(nameOf)).toEqual(['strak 2', 'Strak 3', 'Rust & ruimte']);
  // nothing else of the text is another one
  expect(plan.add[0]!.text).toBe(text.replace('"strak"', '"strak 2"'));
  expect(plan.renamed).toEqual([{ from: 'strak', to: 'strak 2' }, { from: 'Strak', to: 'Strak 3' }]);
  const sign = planPack(pack([{ id: A, text: tpl('Rust &amp; ruimte') }]), house({ templates: [{ id: B, text: tpl('Rust &amp; ruimte'), from: 'house' }] }));
  expect(sign.add.map(nameOf)).toEqual(['Rust & ruimte 2']);
});

test('one that is brought up to date has its own name for itself', () => {
  const templates = [{ id: B, text: tpl('Strak'), from: 'house' as const }, { id: A, text: tpl('Strak 2'), from: 'other' as const }];
  expect(planPack(pack([{ id: A, text: tpl('Strak', '<value/>') }]), house({ ...known([A]), templates })).update.map(nameOf)).toEqual(['Strak 2']);
  expect(planPack(pack([{ id: A, text: tpl('Rond') }]), house({ ...known([A]), templates })).update.map(nameOf)).toEqual(['Rond']);
});

test.each(['nl', 'en'] as const)('one of the app that this house does not have goes along in its own language (%s), and one that it has stays as it is here', (language) => {
  const id = 'tpl-start-ring';
  const text = starterText(id, createTranslate(language))!;
  const given = pack([], { climate: id, any: id });
  expect(planPack(given, house({ language }))).toMatchObject({ add: [{ id, text }], kinds: { climate: id, any: id }, room: { templates: 1 }, texts: [], falls: [] });
  expect(planPack(given, house({ language, templates: [{ id, text: tpl('Eigen'), from: 'house' }] }))).toMatchObject({ add: [], kinds: { climate: id, any: id }, room: { templates: 1 } });
});

test('one of the app that came with somebody else and still waits here goes along as it is, so that a yes is one to it too', () => {
  const id = 'tpl-start-ring';
  const [dutch, english] = (['nl', 'en'] as const).map((language) => starterText(id, createTranslate(language))!) as [string, string];
  const given = pack([], { climate: id });
  const there = (text: string, more: Partial<HouseNow['templates'][number]> = {}): HouseNow => house({ templates: [{ id, text, from: 'other', waiting: true, ...more }] });
  // in whatever language it came
  for (const text of [dutch, english]) expect(planPack(given, there(text))).toMatchObject({ add: [], update: [{ id, text }], kinds: { climate: id }, texts: [], room: { templates: 1, over: null } });
  // what somebody made of it nobody saw here, and one that works or is of the house needs nothing
  for (const now of [there(`${dutch} `), house({ templates: [{ id, text: dutch, from: 'other' }] }), there(dutch, { from: 'house' })]) expect(planPack(given, now)).toMatchObject({ add: [], update: [] });
});

test('a template with a mistake in it stays, and is named', () => {
  const text = '<template name="Half" for="light"><face size="small"><nog-iets/></face></template>';
  const plan = planPack(pack([{ id: A, text }, { id: B, text: tpl('Heel') }]), house());
  expect([plan.broken, plan.add]).toEqual([['Half'], [{ id: A, text }, { id: B, text: tpl('Heel') }]]);
});

test('a text that is no template at all stays out, as the house never takes it: its kinds have the plain tile, and it is named', () => {
  const given = pack([{ id: A, text: 'hallo' }, { id: B, text: tpl('Heel') }, { id: C, text: '<!-- half' }], { light: A, any: B, fan: C });
  const plan = planPack(given, house());
  expect(plan).toMatchObject({ add: [{ id: B }], update: [], kinds: { light: false, any: B, fan: false }, room: { templates: 1, over: null }, broken: ['Naamloos sjabloon', 'Naamloos sjabloon'] });
  expect(applyTemplateOps({ revision: 3, items: [], themes: {} }, [{ takeIn: { theme: plan.theme.id, items: plan.add, kinds: plan.kinds, files: [], allow: true } }], { away: false, undone: [] })).toMatchObject({ ok: true });
  // the one before of it stays as it is
  expect(planPack(given, house({ ...known([A]), templates: [{ id: A, text: tpl('Eerst'), from: 'other' }] }))).toMatchObject({ add: [{ id: B }], update: [], kinds: { light: false } });
});

test('a template without a name is called something, in the language of the page', () => {
  const text = '<template for="light"><face size="small"><text>Dicht</text><value of="measure_co2"/></face></template>';
  const plan = planPack(pack([{ id: A, text }]), house({ language: 'en' }));
  expect([plan.add, plan.broken]).toEqual([[{ id: A, text }], ['Untitled template']]);
  expect([plan.texts[0]!.template, plan.falls[0]!.template]).toEqual(['Untitled template', 'Untitled template']);
});

// ----- whether it fits -----

const some = (count: number, from = 0): PackTemplate[] => Array.from({ length: count }, (_, at) => ({ id: `tpl-${String(from + at).padStart(16, '0')}`, text: tpl(`Nummer ${from + at}`) }));
const kept = (items: PackTemplate[]): HouseNow['templates'] => items.map((item) => ({ ...item, from: 'other' }));

test('fifty templates fit and one more does not, and what is brought up to date counts once', () => {
  const now = (count: number, more: Partial<HouseNow> = {}): HouseNow => house({ templates: kept(some(count)), ...more });
  expect(planPack(pack(some(2, 48)), now(48)).room).toEqual({ templates: 50, limit: 50, over: null });
  expect(planPack(pack(some(2, 49)), now(49)).room).toEqual({ templates: 51, limit: 50, over: { what: 'templates', count: 1 } });
  expect(planPack(pack(some(2, 48)), now(50, known([some(1, 48)[0]!.id, some(1, 49)[0]!.id]))).room).toEqual({ templates: 50, limit: 50, over: null });
});

test('the templates together stay within their size, and it says how much is too much', () => {
  const text = tpl('Groot', `<text>${'a'.repeat(10_000)}</text>`);
  const [free, over] = [40_000, 100].map((room) => planPack(pack([{ id: A, text }]), house({ templatesBytes: TEMPLATE_LIMITS.totalBytes - room })).room.over);
  expect(free).toBeNull();
  expect(over).toMatchObject({ what: 'size' });
  expect((over as { bytes: number }).bytes).toBeGreaterThan(text.length - 100);
  // in the place of one that is just as large
  const again = house({ ...known([A]), templates: [{ id: A, text, from: 'other' }], templatesBytes: TEMPLATE_LIMITS.totalBytes - 300 });
  expect(planPack(pack([{ id: A, text: text.replace('Groot', 'Grote') }]), again).room.over).toBeNull();
});

test('the themes stay within their number and their size', () => {
  const themes = Array.from({ length: LIMITS_LOOKS.themes }, (_, at) => plainTheme({ id: `t-${String(at).padStart(16, '0')}` }));
  expect(planPack(pack([]), house({ themes, themesBytes: themesBytes(themes) })).room.over).toEqual({ what: 'themes', count: 1 });
  expect(planPack(pack([]), house({ themes: [plainTheme(), ...themes.slice(1)], themesBytes: themesBytes(themes) })).room.over).toBeNull();
  const own = JSON.stringify(plainTheme()).length;
  const full = (left: number): HouseNow => house({ themes: themes.slice(1), themesBytes: LIMITS_LOOKS.totalBytes - left });
  expect(planPack(pack([]), full(own + 1)).room.over).toBeNull();
  expect(planPack(pack([]), full(own - 9)).room.over).toEqual({ what: 'look', bytes: 10 });
});

test('files need room as well, but for those that the house has already', () => {
  const files = packOfTheme(plainTheme({ format: 2, css: { version: 2, text: 'page { background: url("asset:auto"), url("asset:maan"); }' } }), { files: [lineOf('auto', 'photo', PHOTO), lineOf('maan', 'icon', ICON)], bytes: new Map([['auto', PHOTO], ['maan', ICON]]) });
  const size = PHOTO.length + ICON.length;
  expect(planPack(files, house({ files: { free: size, count: 2 } }))).toMatchObject({ files: ['auto', 'maan'], room: { over: null } });
  expect(planPack(files, house({ files: { free: size - 7, count: 2 } })).room.over).toEqual({ what: 'files', count: 0, bytes: 7 });
  expect(planPack(files, house({ files: { free: size, count: 1 } })).room.over).toEqual({ what: 'files', count: 1, bytes: 0 });
  expect(planPack(files, house({ files: { free: ICON.length, count: 1, there: new Set(['auto']) } })).room.over).toBeNull();
});

// ----- the files under the names they get here -----

const filed = (): StylePack => {
  const theme = withPicks(plainTheme({
    format: 2, values: { both: { 'font-family': 'asset:nachtletter' }, dark: { 'page-photo': 'asset:auto' } },
    css: { version: 2, text: '/* asset:auto */ ::part(tile) { background: url("asset:maan"); color: red; }' }, app: '1.9.0',
  }), { iconOn: { file: 'asset:maan' }, iconFile: { icon: 'lightbulb', ref: { file: 'asset:maan', colours: true } } });
  const text = tpl('Foto', '<image src="asset:auto"/>', '<css>.a { background: url("asset:maan"); }</css>');
  return pack([{ id: A, text }], { light: A }, theme, { files: [lineOf('nachtletter', 'font', FONT), lineOf('maan', 'icon', ICON), lineOf('auto', 'photo', PHOTO)], bytes: new Map([['nachtletter', FONT], ['maan', ICON], ['auto', PHOTO]]) });
};

test('a file that gets another name here is named so in the values, the choices, the CSS and the templates', () => {
  // one takes the name that another one had
  const { theme, add, files } = planPack(filed(), house({ names: new Map([['maan', 'auto'], ['auto', 'auto-2']]) }));
  expect(theme.values).toEqual({ both: { 'font-family': 'asset:nachtletter', 'pick-icon-on': 'asset:auto', 'icon-file-lightbulb': 'asset:auto colours' }, dark: { 'page-photo': 'asset:auto-2' } });
  expect(theme.css!.text).toBe('/* asset:auto-2 */ ::part(tile) { background: url("asset:auto"); color: red; }');
  expect(add[0]!.text).toBe(tpl('Foto', '<image src="asset:auto-2"/>', '<css>.a { background: url("asset:auto"); }</css>'));
  expect(files).toEqual(['nachtletter', 'auto', 'auto-2']);
});

test('away from home the files stay out, by name, and the theme does without them', () => {
  const plan = planPack(filed(), house({ away: true, files: { free: 0, count: 0 } }));
  expect(plan).toMatchObject({ files: [], without: ['nachtletter', 'maan', 'auto'], room: { over: null } });
  expect(plan.theme.values).toBeUndefined();
  expect(plan.theme.css!.text).toContain('color: red');
  // what the package only names can be of this house
  const named = { ...filed(), bytes: new Map([['auto', PHOTO]]) };
  expect(planPack(named, house({ away: true }))).toMatchObject({ without: ['auto'], theme: { values: { both: { 'font-family': 'asset:nachtletter' } } } });
});

// ----- what it asks, says and does -----

test('it asks for a place once, whether a template of a kind or a live value wants it, and says where', () => {
  const slot = (name: string, label: string, kinds: string, more = ''): string => `<slot name="${name}" label="${label}" for="${kinds}"${more}/>`;
  const items = [
    { id: A, text: tpl('Ring', '<name/>', slot('buiten', 'Buiten', 'sensor') + slot('lamp', 'Lamp', 'light', ' optional="true"')) },
    { id: B, text: tpl('Strak', '<name/>', slot('buiten', 'De tuin', 'multi sensor', ' optional="true"'), 'sensor') },
    { id: C, text: tpl('Los', '<name/>', slot('alleen_hier', 'Alleen hier', 'light')) },
  ];
  expect(planPack(pack(items, { light: A, sensor: B, any: A }, plainTheme(), { live: LIVE }), house())).toMatchObject({
    live: LIVE,
    slots: [
      { name: 'buiten', label: 'Buiten', for: ['sensor', 'multi', 'number'], optional: false, in: ['Ring', 'Strak'], live: true },
      { name: 'lamp', label: 'Lamp', for: ['light'], optional: true, in: ['Ring'] },
      { name: 'sfeerlamp', label: 'sfeerlamp', for: ['lamp'], optional: true, in: [], live: true },
    ],
  });
  expect(planPack(pack(items, { light: A }), house()).slots.every((asked) => !('live' in asked))).toBe(true);
});

test('all that a template says itself is there, with the words of a state or an alarm', () => {
  const plan = planPack(pack([{ id: A, text: tpl('Ring', '<text>{if active}Dicht{else}was {dim}{end}</text><chip>Rook</chip>') }, { id: B, text: tpl('Leeg') }]), house());
  expect(plan.texts).toEqual([
    { template: 'Ring', text: 'Dicht', words: [{ word: 'Dicht', what: 'state' }] }, { template: 'Ring', text: 'was', words: [] }, { template: 'Ring', text: 'Rook', words: [{ word: 'Rook', what: 'alarm' }] },
  ]);
});

test('a block about a value that no device here has is named; one of a place, of the tile itself or of the clock is not, nor what a text asks for by itself', () => {
  const inside = '<value of="measure_co2"/><value of="measure_power"/><text>{meter_gas} om {time}: {state}</text><text>{if measure_rain}{measure_rain}{end}</text><value of="tuin.measure_wind_strength"/><bar of="level"/><slider of="dim"/><name when="onoff"/>';
  const plan = planPack(pack([{ id: A, text: tpl('Meter', inside, '<slot name="tuin" label="Tuin" for="sensor"/>') }]), house());
  expect(plan.falls).toEqual([
    { template: 'Meter', block: 'value', capability: 'measure_co2' }, { template: 'Meter', block: 'text', capability: 'meter_gas' }, { template: 'Meter', block: 'name', capability: 'onoff' },
  ]);
});

// ----- how it looks -----

const themed = (more: Partial<ThemeFile>): StylePack => packOfTheme(plainTheme({ format: 2, userSeed: true, app: '1.9.0', ...more }));

test('what is hard to read counts, of the theme and of what a template colours itself', () => {
  expect(planPack(themed({}), house()).poor).toBe(0);
  const grey = { both: { 'tile-bg': '#777777', 'tile-fg': '#888888' } };
  const theme = planPack(themed({ values: grey }), house()).poor;
  expect(theme).toBeGreaterThan(0);
  const text = (css: string): PackTemplate[] => [{ id: A, text: tpl('Grijs', '<text colour="primary">Hoi</text>', css) }];
  expect(planPack(pack(text('')), house()).poor).toBe(0);
  expect(planPack(pack(text('<css>::part(tpl) { --block-primary: #777777; }</css>'), {}, themed({ values: { both: { 'tile-bg': '#777777', 'tile-on-bg': '#777777' } } }).theme), house()).poor).toBeGreaterThan(planPack(themed({ values: { both: { 'tile-bg': '#777777', 'tile-on-bg': '#777777' } } }), house()).poor);
});

test('of what nobody can measure it is said so, and not that it reads well', () => {
  const of = (inside: string, more = ''): Pick<InPlan, 'poor' | 'unmeasured'> => { const { poor, unmeasured } = planPack(pack([{ id: A, text: tpl('Grijs', inside, more) }, { id: B, text: tpl('Gewoon') }]), house()); return { poor, unmeasured }; };
  const none = { poor: 0, unmeasured: [] };
  const grijs = { poor: 0, unmeasured: ['Grijs'] };
  expect(of('<text part="a">Hoi</text>', '<css>::part(a) { color: #777777; background: #777777; }</css>')).toEqual(grijs);
  expect(of('<layer><image src="asset:auto"/><text>Hoi</text></layer>')).toEqual(grijs);
  // what can be measured, and what has nothing to read
  expect(of('<text part="a">Hoi</text>', '<css>::part(a) { padding: 4px; }</css>')).toEqual(none);
  expect(of('<image src="asset:auto"/>')).toEqual(none);
  expect(of('<layer><image src="asset:auto"/></layer>')).toEqual(none);
  // by the name it gets here
  expect(planPack(pack([{ id: A, text: tpl('Grijs', '<text part="a">Hoi</text>', '<css>::part(a) { color: #777777; }</css>') }]), house({ templates: [{ id: B, text: tpl('Grijs'), from: 'house' }] })).unmeasured).toEqual(['Grijs 2']);
});

test('what looks like an alarm is found in the values, the CSS of the theme and that of a template, by day or at night', () => {
  const css = (value: string): StylePack => themed({ css: { version: 2, text: `::part(tile) { background: ${value}; }` } });
  const inside = (value: string): StylePack => pack([{ id: A, text: tpl('Rood', '<text part="a">Hoi</text>', `<css>::part(tpl) { background: ${value}; }</css>`) }]);
  const fakes = (given: StylePack, more: Partial<HouseNow> = {}): boolean | null => planPack(given, house(more)).fakesAlarm;
  expect([fakes(css('#224466')), fakes(inside('#224466')), fakes(themed({}))]).toEqual([false, false, false]);
  expect([fakes(css('#ffdad6')), fakes(css('#93000a'))]).toEqual([true, true]);
  expect([fakes(inside('#ffdad6')), fakes(inside('#93000a'))]).toEqual([true, true]);
  expect(fakes(themed({ values: { both: { 'tile-bg': '#ffdad6' } } }))).toBe(true);
  // on, for a flow, of a camera, and in a section without a frame: those are ordinary tiles too
  for (const tile of ['tile-on-bg', 'flow-bg', 'camera-bg', 'tile-frameless-bg']) {
    const by = (colour: string, layer: 'both' | 'dark' = 'both'): boolean | null => fakes(themed({ values: { [layer]: { [tile]: colour } } }));
    expect([tile, by('#ffdad6'), by('#93000a', 'dark'), by('#224466')]).toEqual([tile, true, true, false]);
  }
  const drawn = themed({ css: { version: 2, text: '::part(tile-backdrop) { background-image: url("asset:rood"); }' } });
  expect([fakes(drawn), fakes(drawn, { colours: (name) => (name === 'rood' ? ['#93000a', '#93000a'] : []) })]).toEqual([false, true]);
});

test('in Glass a template that looks like an alarm on a pane over a photo counts too, for one can lie behind any section', () => {
  const blush = 'rgb(255 180 171 / 60%)';
  const inside = (base: ThemeFile['base']): StylePack => pack([{ id: A, text: tpl('Blos', '<name/>', `<css>::part(tpl) { background: ${blush}; }</css>`) }], {}, plainTheme({ base, seed: '#3b6939' }));
  const fakes = (given: StylePack): boolean | null => planPack(given, house()).fakesAlarm;
  expect([fakes(inside('rustig')), fakes(inside('glas'))]).toEqual([false, true]);
});

test('a red icon in its own colours counts on a plain tile, and the same one as a shape does not', () => {
  const colours = (name: string): string[] => (name === 'rood' ? [RED, '#ffffff', '#c03030'] : ['#224466', RED, '#335577']);
  const icon = (file: string, own: boolean): StylePack => packOfTheme(withPicks(plainTheme({ format: 2, app: '1.9.0' }), { iconFile: { icon: 'lightbulb', ref: { file: `asset:${file}`, colours: own } } }));
  const fakes = (given: StylePack, away = false): boolean | null => planPack(given, house({ colours, away })).fakesAlarm;
  expect([fakes(icon('rood', true)), fakes(icon('rood', false)), fakes(icon('blauw', true))]).toEqual([true, false, false]);
  const inside = (block: string): StylePack => pack([{ id: A, text: tpl('Beeld', block) }]);
  expect([fakes(inside('<icon src="asset:rood"/>')), fakes(inside('<stack><image src="asset:rood"/></stack>')), fakes(inside('<image src="asset:blauw"/>'))]).toEqual([true, true, false]);
  expect(fakes(packOfTheme(withPicks(plainTheme({ format: 2, app: '1.9.0' }), { iconOn: { file: 'asset:rood' } })))).toBe(false);
});

describe('own CSS with a colour that follows the home', () => {
  const [red, blue] = ['#93000a', '#1a2a4a'];
  const page = '::part(tile) { background-color: var(--page-bg); }';
  const own = (live: LiveTheme, text = page, more: Partial<ThemeFile> = {}): StylePack => packOfTheme(plainTheme({ format: 2, app: '1.9.0', css: { version: 2, text }, ...more }), { live });
  const night = (colour: string): LiveTheme => ({ dark: { 'page-bg': { source: 'sky', colours: { night: colour } } } });
  /** What is known at once, and what is known in the end. */
  const said = (given: StylePack, more: Partial<HouseNow> = {}): [boolean | null, boolean] => {
    const { fakesAlarm } = planPack(given, house(more));
    if (fakesAlarm !== null) return [fakesAlarm, fakesAlarm];
    const work = livingAlarm(given, house(more));
    for (;;) {
      const { done, value } = work.next();
      if (done) return [null, value];
    }
  };

  test('looks like an alarm when it does so at any moment, and until that was looked at nobody says that it does not', () => {
    expect([said(own(night(red))), said(own(night(blue)))]).toEqual([[null, true], [null, false]]);
    const inTemplate = (colour: string): StylePack => pack([{ id: A, text: tpl('Nacht', '<name/>', '<css>::part(tpl) { background: var(--page-bg); }</css>') }], {}, plainTheme(), { live: night(colour) });
    expect([said(inTemplate(red)), said(inTemplate(blue))]).toEqual([[null, true], [null, false]]);
  });

  test('also halfway between two moments, by a red lamp, and in the main colour', () => {
    const between = (low: string, high: string): LiveTheme => ({ dark: { 'page-bg': { source: 'value', colours: { low, high }, prop: 'net', from: 0, to: 3000 } } });
    expect([said(own(between('#e60000', '#400014'))), said(own(between('#400014', '#400014')))]).toEqual([[null, true], [null, false]]);
    const lamp: LiveTheme = { dark: { 'page-bg': { source: 'lamp', colours: {}, slot: 'sfeerlamp' } } };
    const ground = { values: { dark: { 'page-bg': '#384a7a' } } };
    expect([said(own(lamp, page, ground)), said(own(lamp, '::part(tile) { background-color: #223344; }', ground))]).toEqual([[null, true], [null, false]]);
    const main = '::part(tile) { background-color: color-mix(in srgb, var(--c-primary) 10%, #ffe8e0); }';
    const sky = (colour: string): LiveTheme => ({ seed: { source: 'sky', colours: { night: colour } } });
    expect([said(own(sky('#d8202c'), main)), said(own(sky('#2b4c8c'), main))]).toEqual([[null, true], [null, false]]);
  });

  test('is known at once without own CSS, without anything that follows the home, and when the fixed colours say it already', () => {
    expect(said(packOfTheme(plainTheme(), { live: night(red) }))).toEqual([false, false]);
    expect(said(own(night(red), ' '))).toEqual([false, false]);
    expect(said(packOfTheme(plainTheme({ css: { version: 2, text: page } })))).toEqual([false, false]);
    expect(said(own(night(blue), '::part(tile) { background-color: #93000a; }'))).toEqual([true, true]);
  });
});

// ----- only the colours -----

test('only the colours: the theme alone, in a format that every version reads, and without a word of a file', () => {
  const css = [
    '/* de letter asset:nachtletter */', '/* gewoon */', '@font-face { src: url("asset:x"); }',
    '::part(tile) { color: red; background: url("asset:maan") center; border: 1px solid blue }', '::part(page) { mask: url(\'asset:auto\') }', '::part(tile-name) { content: "a; } asset:b"; margin: 0; font-family: "\\61 sset:nachtletter", serif; }',
  ].join('\n');
  const given = { ...filed(), live: LIVE, theme: { ...filed().theme, css: { version: 2, text: css } } };
  const theme = onlyColours(given, THEME);
  expect(themeAssets(theme)).toEqual([]);
  expect(theme.css!.text.split('\n')).toEqual(['', '/* gewoon */', '@font-face { }', '::part(tile) { color: red; border: 1px solid blue }', '::part(page) { }', '::part(tile-name) { margin: 0; }']);
  expect([theme.format, theme.id, packFormat(packOfTheme(theme))]).toEqual([2, THEME, 2]);
  expect(onlyColours(packOfTheme(plainTheme()), THEME)).toEqual(plainTheme());
  expect(toPackCode(packOfTheme(onlyColours({ ...filed(), theme: withoutAssets({ ...filed().theme, css: undefined } as never) }, THEME)))).toBe(toShareCode(plainTheme()));
  const bare = onlyColours({ ...filed(), theme: { ...filed().theme, css: { version: 2, text: '::part(tile) { background: url("asset:maan"); }' } } }, THEME);
  expect(fromPackCode(toPackCode(packOfTheme(bare)))).toMatchObject({ ok: true, pack: { theme: bare }, dropped: [] });
});

// ----- all of it -----

test('it changes nothing of what it is given', () => {
  const frozen = <T>(value: T): T => { if (typeof value === 'object' && value !== null && !(value instanceof Map) && !(value instanceof Set) && !ArrayBuffer.isView(value)) { Object.freeze(value); Object.values(value).forEach(frozen); } return value; };
  const given = frozen({ ...filed(), live: structuredClone(LIVE) });
  const now = frozen(house({ templates: [{ id: A, text: tpl('Foto'), from: 'house' }], names: new Map([['auto', 'auto-2']]) }));
  const before = [packText(given), JSON.stringify(now)];
  planPack(given, now);
  onlyColours(given, THEME);
  expect([packText(given), JSON.stringify(now)]).toEqual(before);
});

test('a package as large as one may be is worked out at once', () => {
  const line = (at: number): string => `::part(part-${at % 9}) { color: #${String(at).padStart(6, '3')}; padding: ${at % 9}px; background: linear-gradient(#112233, #${String(at).padStart(6, '4')}); }\n`;
  const lines = (length: number): string => { let text = ''; for (let at = 0; text.length < length; at += 1) text += line(at); return text; };
  const items = some(PACK_LIMITS.templates).map(({ id }, at) => ({ id, text: tpl(`Nummer ${at}`, Array.from({ length: 20 }, (_, block) => `<text part="part-${block % 9}">Dicht {measure_co2}</text>`).join(''), `<css>${lines(8000)}</css>`) }));
  const theme = plainTheme({ format: 2, css: { version: 2, text: lines(50_000).replace(/part-\d/g, 'tile') }, app: '1.9.0' });
  const names = Array.from({ length: PACK_LIMITS.files }, (_, at) => `bestand-${at}`);
  const bytes = new Map(names.map((name, at) => [name, someBytes(30_000, at + 1)]));
  const largest = pack(items, { any: items[0]!.id }, theme, { files: names.map((name) => lineOf(name, 'icon', bytes.get(name)!)), bytes, live: LIVE });
  expect(fromPackText(packText(largest)).ok).toBe(true);
  const now = house({ templates: kept(some(30, 100)), names: new Map(names.map((name) => [name, `${name}-2`])) });
  // what it leans on is read once before
  planPack(pack([{ id: A, text: tpl('Eerst') }]), now);
  let at = 0;
  // never the same text twice, so that nothing of it is known from the time before
  const work = (): void => {
    at += 1;
    const own = { ...largest, theme: { ...theme, css: { version: 2, text: `${theme.css!.text}/* ${at} */` } }, templates: { ...largest.templates!, items: items.map(({ id, text }) => ({ id, text: text.replace('<css>', `<css>/* ${at} */`) })) } };
    expect(planPack(own, now).add).toHaveLength(PACK_LIMITS.templates);
  };
  expect(busyFor(work, 100, 15)).toBeLessThan(100);
});
