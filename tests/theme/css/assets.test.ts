import { describe, expect, test, vi } from 'vitest';
import { cssFakesAlarm } from '../../../src/theme/css/fake-alarm';
import { cssLines, newLines } from '../../../src/theme/css/lines';
import { PART_NAMES } from '../../../src/theme/css/parts';
import { NAMED_ASSETS, sanitizeCss, type CssAssets, type SanitizeOptions } from '../../../src/theme/css/sanitize';
import { lettersOf } from '../../../src/theme/letters';
import type { ThemeFile } from '../../../src/theme/look';
import { parseLookOps } from '../../../src/theme/look-ops';

// A file of the house in own CSS: `url("asset:zonnestraal")`, by its name and never by an address.

/** A house with these files; the small version has another address. */
const house = (...names: string[]) => ({
  picture: vi.fn<CssAssets['picture']>((name, size) => (names.includes(name) ? `https://homey.test/api/file/${name}${size === 'small' ? '?size=small' : ''}` : null)),
});
const read = (text: string, more: Partial<SanitizeOptions> = {}) => sanitizeCss(text, { list: 'wide', keyframes: 'k', version: 2, assets: house('zonnestraal', 'maan'), ...more });
const SUN = 'url("asset:zonnestraal")';
const WHOLE = 'url("https://homey.test/api/file/zonnestraal")';
const SMALL = 'url("https://homey.test/api/file/zonnestraal?size=small")';
const both = ({ dashboard, rest }: { dashboard: string; rest: string }): string => dashboard + rest;

describe('where a file can lie', () => {
  test.each(['page', 'section', 'hero', 'rest'])('on %s, as every picture', (part) => {
    const out = read(`::part(${part}) { background: ${SUN} center / cover no-repeat }`);
    expect([both(out), out.messages, out.assets]).toEqual([`mh-app::part(${part}){background:${WHOLE} center / cover no-repeat}`, [], ['zonnestraal']]);
  });

  test('on every backdrop inside a free place', () => {
    const backdrops = PART_NAMES.filter((part) => part.endsWith('-backdrop'));
    expect(backdrops).toHaveLength(6);
    for (const part of backdrops) {
      const out = read(`::part(${part}) { background-image: ${SUN} }`);
      expect([both(out), out.messages]).toEqual([`mh-app::part(${part} free){background-image:${part === 'tile-backdrop' ? SMALL : WHOLE}}`, []]);
    }
  });

  test('on the icon of a tile, and on decoration inside a free place', () => {
    expect(read(`::part(tile-icon) { background-image: ${SUN} }`)).toMatchObject({ dashboard: `mh-app::part(tile-icon free){background-image:${SMALL}}`, messages: [] });
    expect(read(`::part(tile-head)::before { content: ""; background-image: ${SUN} }`).dashboard).toContain(`mh-app::part(tile-head free)::before{background-image:${SMALL}}`);
    expect(read(`::part(hero-title)::after { content: ""; background-image: ${SUN} }`).dashboard).toContain(`mh-app::part(hero-title free)::after{background-image:${WHOLE}}`);
  });

  test('as a mask on any part inside a free place, and on none that is touched', () => {
    for (const [part, url] of [['tile-name', SMALL], ['tile-text', SMALL], ['tile-picture', SMALL], ['section-title', WHOLE], ['hero-number', WHOLE], ['rest-clock', WHOLE]] as const) {
      const out = read(`::part(${part}) { mask-image: ${SUN}, linear-gradient(#000, transparent) }`);
      expect([both(out), out.messages]).toEqual([`mh-app::part(${part} free){mask-image:${url},linear-gradient(#000,transparent)}`, []]);
    }
    const slider = read(`::part(tile-controls) { mask-image: ${SUN} }`);
    expect([both(slider), slider.messages.map(({ kind }) => kind), slider.assets]).toEqual(['', ['control'], []]);
  });

  test('never on the box of a tile, on the photo of a device or on what lies on a tile without a place: nothing is asked for there', () => {
    for (const part of ['tile', 'tile-picture', 'tile-name', 'tile-inside', 'flow', 'camera', 'slider', 'list-item']) {
      const assets = house('zonnestraal');
      const out = read(`::part(${part}) { background-image: ${SUN} }`, { assets });
      expect([part, both(out), out.assets, assets.picture.mock.calls]).toEqual([part, '', [], []]);
      expect([part, out.messages.map(({ kind }) => kind)]).toEqual([part, read(`::part(${part}) { background-image: url(data:image/png;base64,AAAA) }`).messages.map(({ kind }) => kind)]);
    }
  });

  test('of someone else only once it was allowed: until then it waits, and nothing is asked for', () => {
    for (const part of ['page', 'section', 'hero', 'rest', 'tile-backdrop', 'tile-icon']) {
      const assets = house('zonnestraal');
      const out = read(`::part(${part}) { background-image: ${SUN}; color: #fff }`, { list: 'narrow', assets });
      expect([part, both(out).includes('url('), out.messages, out.assets, assets.picture.mock.calls])
        .toEqual([part, false, expect.arrayContaining([{ line: 1, kind: 'not-allowed', detail: 'background-image' }]), [], []]);
    }
  });

  test('nor for its keyframes, and what is said of them is the same whether the file is there or not', () => {
    const css = `@keyframes s { to { mask-image: ${SUN} } } ::part(tile-icon) { animation: s 2s; color: #fff } ::part(tile-name)::before { animation: s 2s }`;
    const messages = [{ line: 1, kind: 'at-rule', detail: '@keyframes' }, { line: 1, kind: 'not-allowed', detail: 'animation' }, { line: 1, kind: 'not-allowed', detail: 'animation' }];
    for (const assets of [house('zonnestraal'), house(), undefined]) {
      const out = read(css, { list: 'narrow', assets });
      expect([both(out), out.messages, out.assets, assets?.picture.mock.calls ?? []]).toEqual(['mh-app::part(tile-icon){color:#fff}', messages, [], []]);
    }
  });

  test('not in the first version: the same message as before, for a picture and for letters', () => {
    const assets = house('zonnestraal');
    const css = `::part(page) { background-image: ${SUN};\nfont-family: "asset:retro" }`;
    for (const version of [{}, { version: 1 }]) {
      const out = sanitizeCss(css, { list: 'wide', keyframes: 'k', assets, ...version });
      expect([both(out), out.assets, out.messages]).toEqual(['', [], [{ line: 1, kind: 'value', detail: 'background-image' }, { line: 2, kind: 'value', detail: 'font-family' }]]);
    }
    expect(assets.picture).not.toHaveBeenCalled();
  });
});

test('a letter of the house and a curve of points are for the values of a theme: in CSS they are left out, as they always were', () => {
  for (const version of [1, 2]) {
    const refused = (name: string, text: string, list: 'narrow' | 'wide' = 'wide') => sanitizeCss(`::part(page) { --${name}: ${text} }`, { list, keyframes: 'k', version, assets: house('retro') });
    for (const [name, text] of [['font-family', 'asset:retro'], ['font-display', 'asset:retro'], ['easing-spatial', 'linear(0, 1)'], ['motion-spatial', '350ms linear(0, 1)']] as const) {
      const out = refused(name, text);
      expect([version, name, both(out), out.messages]).toEqual([version, name, '', [{ line: 1, kind: 'value', detail: `--${name}` }]]);
      // nor does it wait to be allowed, which the first version says of every value of a theme
      const narrow = refused(name, text, 'narrow');
      expect([version, name, both(narrow), narrow.messages.map(({ kind }) => kind)]).toEqual([version, name, '', [version === 1 ? 'not-allowed' : 'value']]);
    }
    for (const [name, text] of [['font-display', 'initial'], ['easing-spatial', 'linear'], ['page-photo', 'asset:retro'], ['motion-spatial', '350ms linear']] as const) {
      const out = refused(name, text);
      expect([version, name, out.messages]).toEqual([version, name, []]);
    }
  }
});

describe('which file', () => {
  test('a name that is not there leaves the whole declaration out, and says which name', () => {
    const out = read(`::part(section-title) {\n  color: #fff;\n  mask-image: ${SUN}, url("asset:weg"), url("asset:ook-weg");\n}`);
    expect(out.dashboard).toBe('mh-app::part(section-title){color:#fff}');
    expect(out.messages).toEqual([{ line: 3, kind: 'asset', detail: 'asset:weg' }, { line: 3, kind: 'asset', detail: 'asset:ook-weg' }]);
    // it is named all the same: once it is there the text has to be read anew
    expect(out.assets).toEqual(['zonnestraal', 'weg', 'ook-weg']);
  });

  test('what an earlier declaration said stays where the file of a later one is not there', () => {
    expect(read(`::part(tile-backdrop) { background-image: ${SUN}; background-image: url("asset:weg") }`).dashboard).toBe(`mh-app::part(tile-backdrop free){background-image:${SMALL}}`);
  });

  test('without files at all, as on the hub, nothing breaks: the declaration is left out', () => {
    const out = sanitizeCss(`::part(page) { background-image: ${SUN}; color: #fff }`, { list: 'wide', keyframes: 'k', version: 2 });
    expect([out.dashboard, out.messages]).toEqual(['mh-app::part(page){color:#fff}', [{ line: 1, kind: 'asset', detail: 'asset:zonnestraal' }]]);
    const op = { css: { id: 't-0000000000000001', text: `::part(page) { background-image: ${SUN} }`, from: 'house', version: 2 } };
    expect(parseLookOps([op])).toEqual([op]);
    expect(cssFakesAlarm(op.css.text, { '--tile-alert-bg': '#f00' }, 2)).toBe(false);
  });

  test('on a part of a tile the small version is asked for, anywhere else the whole one, also when one rule names both', () => {
    const assets = house('zonnestraal');
    const out = read(`::part(tile-backdrop), ::part(section-backdrop), ::part(tile-icon) { background-image: ${SUN} }`, { assets });
    expect(new Set(assets.picture.mock.calls.map((call) => call.join(' ')))).toEqual(new Set(['zonnestraal small false', 'zonnestraal whole false']));
    for (const [part, url] of [['tile-backdrop', SMALL], ['tile-icon', SMALL], ['section-backdrop', WHOLE]]) expect(out.dashboard).toMatch(new RegExp(`${part} free\\)[^{]*\\{background-image:${url!.replace(/[?().]/g, '\\$&')}\\}`));
    expect(out.assets).toEqual(['zonnestraal']);
  });

  test('it is told of one that cuts: without that picture nothing is left of what it lies on', () => {
    const assets = house('zonnestraal', 'maan');
    read(`@keyframes shine { to { mask-image: url("asset:maan") } } ::part(tile-icon) { background-image: ${SUN}; animation: shine 2s } ::part(tile-name), ::part(hero-title) { mask-image: ${SUN} }`, { assets });
    expect(new Set(assets.picture.mock.calls.map((call) => call.join(' ')))).toEqual(new Set(['maan small true', 'zonnestraal small false', 'zonnestraal small true', 'zonnestraal whole true']));
    // it is not here yet: the same as one that is not there
    const waiting: CssAssets = { picture: (name, size, cuts) => (cuts ? null : assets.picture(name, size, cuts)) };
    const out = read(`::part(tile-icon) { background-image: ${SUN} } ::part(tile-name) { color: #fff; mask-image: ${SUN} }`, { assets: waiting });
    expect([out.dashboard, out.messages]).toEqual([`mh-app::part(tile-icon free){background-image:${SMALL}}\nmh-app::part(tile-name){color:#fff}`, [{ line: 1, kind: 'asset', detail: 'asset:zonnestraal' }]]);
  });

  test('one that may not lie on a tile is left out there and stays everywhere else', () => {
    const red: CssAssets = { picture: (name, size) => (size === 'small' ? null : `https://homey.test/api/file/${name}`) };
    const out = read(`::part(tile-backdrop), ::part(section-backdrop) { background-image: ${SUN} } ::part(tile-name) { mask-image: ${SUN} } ::part(tile-head)::before { background-image: ${SUN} }`, { assets: red });
    expect(out.dashboard).toBe(`mh-app::part(section-backdrop free){background-image:${WHOLE}}`);
    expect(new Set(out.messages.map(({ kind, detail }) => `${kind} ${detail}`))).toEqual(new Set(['asset asset:zonnestraal']));
  });

  test('keyframes can move a mask from one file to another: a tile may use them, so it is the small version', () => {
    const out = read(`@keyframes shine { from { mask-image: ${SUN} } to { mask-image: url("asset:maan") } } ::part(tile-icon) { animation: shine 2s }`);
    expect(out.dashboard).toContain(`from{mask-image:${SMALL}}to{mask-image:url("https://homey.test/api/file/maan?size=small")}`);
    expect([out.messages, out.assets]).toEqual([[], ['zonnestraal', 'maan']]);
    expect(read('@keyframes shine { to { mask-image: url("asset:weg") } }').messages).toEqual([{ line: 1, kind: 'asset', detail: 'asset:weg' }]);
  });
});

describe('what is no name and no address', () => {
  test('a path, a bracket or a quotation mark in a name is no name', () => {
    for (const bad of ['url("asset:../x")', 'url("asset:x)")', 'url("asset:x\\"y")', "url('asset:x\"')", 'url("asset:x\\\\")', 'url(asset:../x)', 'url("asset:")', 'url("asset:Zonnestraal")', 'url("asset:zonnestraal?size=whole")', 'url("asset:asset:zonnestraal")', 'url(" asset:zonnestraal")', 'url("asset:zonnestraal" x)', 'asset:zonnestraal', '"asset:zonnestraal"']) {
      const assets = { picture: vi.fn<CssAssets['picture']>((name) => `https://homey.test/${name}`) };
      const out = read(`::part(page) { background-image: ${bad}; color: #fff }`, { assets });
      expect([bad, out.dashboard, out.messages, out.assets]).toEqual([bad, 'mh-app::part(page){color:#fff}', [{ line: 1, kind: 'value', detail: 'background-image' }], []]);
      expect(assets.picture).not.toHaveBeenCalled();
    }
    // without quotation marks, as a picture of its own may be written
    expect(read('::part(page) { background-image: url( asset:zonnestraal ) }').dashboard).toBe(`mh-app::part(page){background-image:${WHOLE}}`);
  });

  test('an address that could end the text it stands in, or leads elsewhere than to a file, is not written', () => {
    for (const address of ['https://homey.test/a"b', 'https://homey.test/a)b', 'https://homey.test/a\\b', 'https://homey.test/a b', 'https://homey.test/a\nb', 'https://homey.test/a;b', 'https://homey.test/a}b', '/api/file/x', '//homey.test/x', 'javascript:alert(1)', 'data:text/html,x', 'asset:../x', '']) {
      const out = read(`::part(page) { background-image: ${SUN}; color: #fff }`, { assets: { picture: () => address } });
      expect([address, out.dashboard, out.messages]).toEqual([address, 'mh-app::part(page){color:#fff}', [{ line: 1, kind: 'asset', detail: 'asset:zonnestraal' }]]);
    }
    for (const address of ['https://homey.test/api/file/0a?size=small', 'http://192.0.2.1:8790/api/file/0a', 'http://[2001:db8::1]:8790/api/file/0a', 'blob:http://192.0.2.1:8790/0a-1b', 'blob:null/0a-1b']) {
      expect(read(`::part(page) { background-image: ${SUN} }`, { assets: { picture: () => address } }).dashboard).toBe(`mh-app::part(page){background-image:url("${address}")}`);
    }
  });

  test('a letter of the house that is not there leaves its line out, and that is what is said', () => {
    expect(read('::part(hero-title) { font-family: "asset:retro", serif; color: #fff }')).toMatchObject({ dashboard: 'mh-app::part(hero-title){color:#fff}', messages: [{ line: 1, kind: 'asset-font', detail: 'asset:retro' }], assets: [] });
    expect(read('::part(tile-name) { font-family: "asset:retro" }').messages).toEqual([{ line: 1, kind: 'asset-font', detail: 'asset:retro' }]);
    expect(read('::part(hero-title) { font-family: "asset:../x" }').messages).toEqual([{ line: 1, kind: 'value', detail: 'font-family' }]);
    // where no letters can be set at all it is about that
    expect(read('::part(tile-controls) { font-family: "asset:retro" }').messages).toMatchObject([{ kind: 'control' }]);
    expect(read('::part(hero-title) { font-family: "Asset font", serif }').messages).toEqual([]);
  });
});

describe('a letter of the house', () => {
  const letters = (...names: string[]) => ({ ...house(), letter: vi.fn<NonNullable<CssAssets['letter']>>((name) => (names.includes(name) ? `own-${name}` : null)) });
  const RETRO = 'font-family: "asset:retro-letter", serif';
  const set = (text: string, more: Partial<SanitizeOptions> = {}) => read(text, { assets: letters('retro-letter', 'krul'), ...more });

  test('is written with the name it has on the page, in every place that has letters', () => {
    for (const part of ['page', 'section-title', 'hero-title', 'rest-clock', 'tile', 'tile-name', 'tile-state']) {
      const out = set(`::part(${part}) { ${RETRO} }`);
      expect([part, both(out), out.messages, out.letters, out.assets]).toEqual([part, `mh-app::part(${part}){font-family:"own-retro-letter",serif}`, [], ['retro-letter'], []]);
    }
    expect(set("@media (min-width: 600px) { ::part(tile-name):hover { FONT-FAMILY: Georgia, 'asset:krul', 'asset:retro-letter', serif !important } }")).toMatchObject({
      dashboard: '@media (min-width:600px){mh-app::part(tile-name):hover{font-family:Georgia,"own-krul","own-retro-letter",serif}}', letters: ['krul', 'retro-letter'],
    });
  });

  test('without another one behind it has that of the theme there, for as long as it is not loaded', () => {
    expect(set('::part(hero-title) { font-family: "asset:krul" }').dashboard).toBe('mh-app::part(hero-title){font-family:"own-krul",var(--font-family)}');
    expect(set('::part(hero-title) { font-family: serif, "asset:krul" }').dashboard).toBe('mh-app::part(hero-title){font-family:serif,"own-krul",var(--font-family)}');
  });

  test('that is not there leaves the whole line out, also beside one that is, and an earlier line stays', () => {
    const out = set('::part(hero-title) { font-family: Georgia; font-family: "asset:krul", "asset:weg"; color: #fff }');
    expect([out.dashboard, out.messages, out.letters]).toEqual(['mh-app::part(hero-title){font-family:Georgia;color:#fff}', [{ line: 1, kind: 'asset-font', detail: 'asset:weg' }], ['krul', 'weg']]);
    for (const assets of [undefined, house('retro-letter'), letters()]) expect(set(`::part(hero-title) { ${RETRO} }`, { assets })).toMatchObject({ dashboard: '', messages: [{ line: 1, kind: 'asset-font', detail: 'asset:retro-letter' }] });
  });

  test('can only have a name that is one word of a font: nothing else is written', () => {
    for (const name of ['own-"x', 'own-x\\', 'x";}', '']) {
      expect(set(`::part(hero-title) { ${RETRO} }`, { assets: { ...house(), letter: () => name } })).toMatchObject({ dashboard: '', messages: [{ kind: 'asset-font' }] });
    }
  });

  test('of someone else’s CSS that was not allowed, and in the first version, nothing is asked for and all is as it was', () => {
    const assets = letters('retro-letter');
    const narrow = set(`::part(hero-title) { ${RETRO}; color: #fff }`, { list: 'narrow', assets });
    expect([narrow.dashboard, narrow.messages, narrow.letters]).toEqual(['mh-app::part(hero-title){color:#fff}', [{ line: 1, kind: 'asset-font', detail: 'asset:retro-letter' }], []]);
    for (const list of ['wide', 'narrow'] as const) {
      const first = set(`::part(hero-title) { ${RETRO}; color: #fff }`, { version: 1, list, assets });
      expect([first.dashboard, first.messages, first.letters]).toEqual(['mh-app::part(hero-title){color:#fff}', [{ line: 1, kind: 'value', detail: 'font-family' }], []]);
    }
    expect(assets.letter).not.toHaveBeenCalled();
  });

  test('is only used by its name in the files: the one it has on the page is refused, however it is written', () => {
    const names = ['"own-retro-letter"', "'OWN-retro-letter'", 'own-retro-letter', 'Own-Retro-Letter, serif', '" own-retro-letter"', '"\\6fwn-retro-letter"', 'serif, "own-krul"'];
    for (const list of ['wide', 'narrow'] as const) {
      for (const name of names) {
        const out = set(`::part(hero-title) { font-family: ${name} }`, { list });
        expect([list, name, out.dashboard, out.messages, out.letters]).toEqual([list, name, '', [{ line: 1, kind: 'value', detail: 'font-family' }], []]);
      }
      expect(set('::part(hero-title) { font-family: "Shown-own", owner, serif }', { list }).messages).toEqual([]);
    }
    // the first version says what it always said, and shows nothing with it
    expect(set('::part(hero-title) { font-family: "own-krul", own-krul }', { version: 1 })).toMatchObject({ dashboard: 'mh-app::part(hero-title){font-family:"own-krul",own-krul}', messages: [] });
  });

  test('is one of the names that a theme with this CSS uses', () => {
    const texts = [
      `::part(hero-title) { ${RETRO} } ::part(tile-name) { color: red; Font-Family : Georgia, 'asset:krul' } /* font-family: "asset:oud" */`,
      '@media (min-width: 1px) { ::part(tile), ::part(section-title) { font-family: "asset:krul", "asset:retro-letter"; background: url("asset:zon") } }',
      '@container (min-width: 200px) { ::part(tile-name) { font-family: "asset:weg" } }', '::part(tile) { font-family: serif; content: "font-family: asset:x" }', '::part(page) { --font-family: asset:krul }',
    ];
    for (const text of texts) {
      const file: ThemeFile = { format: 2, id: 't-0000000000000001', name: 'x', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0', css: { version: 2, text } };
      expect([text, [...sanitizeCss(text, { list: 'wide', keyframes: 'k', version: 2, assets: NAMED_ASSETS }).letters]]).toEqual([text, lettersOf(file)]);
    }
  });

  test('begins to work in the newest version, and is no line that never works', () => {
    const css = `::part(hero-title) {\n  ${RETRO};\n  color: #fff;\n}`;
    expect(newLines(css)).toEqual([2]);
    const { never, notYet } = cssLines(css, 2);
    expect([[...never], [...notYet]]).toEqual([[], [2]]);
  });
});

test('a line with a file is not one that never works, whether this house has the file or not', () => {
  const css = `::part(page) {\n  background-image: url("asset:weg");\n}\n::part(tile-icon) {\n  background-image: url("asset:../x");\n}`;
  const { never, notYet } = cssLines(css, 2);
  expect([[...never], [...notYet]]).toEqual([[5], [2]]);
  // and on becoming the newest version it is a line that starts to work
  expect(newLines(css)).toEqual([2]);
  expect(sanitizeCss(css, { list: 'wide', keyframes: 'k', version: 2, assets: NAMED_ASSETS }).dashboard).toBe('mh-app::part(page){background-image:url("asset:weg")}');
});
