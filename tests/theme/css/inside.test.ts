import { expect, test } from 'vitest';
import { en } from '../../../src/i18n/en';
import { nl } from '../../../src/i18n/nl';
import { INSIDE, NARROW, OUTER, PLACE, WIDE } from '../../../src/theme/css/allowed';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import { cssLines } from '../../../src/theme/css/lines';
import { CONTROL_PARTS, OUTER_PARTS, PART_NAMES, placeOf } from '../../../src/theme/css/parts';
import { sanitizeCss, type CssMessage } from '../../../src/theme/css/sanitize';
import { busyFor } from '../../helpers/busy-for';
import { EXAMPLES } from './fixtures/version-1';

// Own CSS of version 2: what it may do inside a place, and only there, only where the dashboard says the place is free.

const NO_SHEETS = { effects: { dashboard: '', rest: '' }, plain: { dashboard: '', rest: '' } };
const read = (text: string, version = 2) => sanitizeCss(text, { list: 'wide', keyframes: 'k', version });
const narrow = (text: string, version = 2) => sanitizeCss(text, { list: 'narrow', keyframes: 'k', version });
/** What one declaration on a part gives: the rules, and why it was left out. */
const on = (part: string, declaration: string) => {
  const out = read(`::part(${part}) { ${declaration} }`);
  return { css: `${out.dashboard}${out.rest}`, kinds: out.messages.map((message) => message.kind), details: out.messages.map((message) => message.detail) };
};
const kindsOn = (part: string, declaration: string) => on(part, declaration).kinds;
const PIXEL = 'url(data:image/png;base64,AAAA)';

// ----- splitting -----

test('what is on the wide list stays where it was written; what only the inside may do goes to a copy for free parts', () => {
  expect(read('::part(tile-state) { color: red; opacity: 0 }').dashboard).toBe('mh-app::part(tile-state){color:red}\nmh-app::part(tile-state free){opacity:0}');
  expect(read('::part(tile-state kind-light on) { color: red; opacity: 0 }').dashboard).toBe('mh-app::part(tile-state kind-light on){color:red}\nmh-app::part(tile-state kind-light on free){opacity:0}');
  expect(read('::part(tile-icon) { opacity: .5; color: red }').dashboard).toBe('mh-app::part(tile-icon){color:red}\nmh-app::part(tile-icon free){opacity:.5}');
  expect(read('::part(tile-icon) { order: 2 }').dashboard).toBe('mh-app::part(tile-icon free){order:2}');
  expect(read('::part(tile-name):hover { opacity: .5 }').dashboard).toBe('mh-app::part(tile-name free):hover{opacity:.5}');
  expect(read('::part(rest-clock) { color: red; opacity: .5 }')).toMatchObject({ dashboard: '', rest: 'mh-app::part(rest-clock){color:red}\nmh-app::part(rest-clock free){opacity:.5}', messages: [] });
  expect(read('@media (min-width: 900px) { ::part(tile-icon) { color: red; opacity: 0 } }').dashboard).toBe('@media (min-width:900px){mh-app::part(tile-icon){color:red}mh-app::part(tile-icon free){opacity:0}}');
});

test('someone else’s CSS gets nothing of the inside until it is allowed', () => {
  expect(narrow('::part(tile-state) { color: red; opacity: 0 }')).toEqual({
    dashboard: 'mh-app::part(tile-state){color:red}', rest: '', free: NOTHING_FREE, messages: [{ line: 1, kind: 'not-allowed', detail: 'opacity' }], assets: [], letters: [], ...NO_SHEETS,
  });
});

test('a rule that needs a free place waits for the permission in full: without it there is nothing it could reach', () => {
  for (const css of ['::part(tile-backdrop) { background: red }', '::part(tile-head) { gap: 8px }', '::part(page-backdrop) { background: red }', '::part(rest-inside) { color: red }', '::part(tile-icon kind-light) { color: red }']) {
    const out = narrow(css);
    expect([css, out.dashboard, out.rest, out.free, out.messages.map((message) => message.kind)]).toEqual([css, '', '', NOTHING_FREE, ['not-allowed']]);
    expect([css, read(css).messages]).toEqual([css, []]);
  }
  // what never works is said as such, with the permission or without
  expect(narrow('::part(tile-backdrop) { background: url(x) }').messages.map((message) => message.kind)).toEqual(['value']);
});

test('in version 1 the same text gives what it always gave', () => {
  const text = '::part(tile-state) { color: red; opacity: 0 }';
  for (const out of [read(text, 1), sanitizeCss(text, { list: 'wide', keyframes: 'k' })]) {
    expect(out).toEqual({ dashboard: 'mh-app::part(tile-state){color:red}', rest: '', free: NOTHING_FREE, messages: [{ line: 1, kind: 'never', detail: 'opacity' }], assets: [], letters: [], ...NO_SHEETS });
  }
  expect(read('::part(tile-value) { font-size: 3em }', 1)).toMatchObject({ dashboard: '', messages: [{ line: 1, kind: 'value', detail: 'font-size' }] });
});

/** Every selector with every declaration it gets, one by one. */
function pairs(sheet: string): Set<string> {
  const found = new Set<string>();
  for (const [, names, block] of sheet.matchAll(/((?:mh-app::part\([^)]*\)[^,{]*,?)+)\{([^}]*)\}/g)) {
    for (const name of names!.split(',')) for (const declaration of block!.split(/;(?!base64)/)) found.add(`${name} ${declaration}`);
  }
  return found;
}

/** Two of what a motion has one of, without a comma between them: written in the examples, and left out by every browser. */
const UNREAD = [
  'animation:0 1000', 'animation-duration:1s 1s', 'animation-duration:0ms 60000ms', 'animation-delay:1s 1s', 'animation-delay:0ms 60000ms', 'animation-timing-function:linear ease', 'animation-iteration-count:0 1000', 'animation-direction:normal reverse',
];

test('what works in version 1 works in version 2, with the same text', () => {
  for (const { name, css } of EXAMPLES) {
    for (const list of ['wide', 'narrow'] as const) {
      const first = sanitizeCss(css, { list, keyframes: 'k' });
      const second = sanitizeCss(css, { list, keyframes: 'k', version: 2 });
      for (const sheet of ['dashboard', 'rest'] as const) {
        // what keeps moving has a sheet of its own; a list that no browser reads as one, and so never worked, is told now
        const kept = new Set([...pairs(second[sheet]), ...pairs(second.effects[sheet])]);
        const unread = [...pairs(first[sheet])].filter((pair) => /^mh-app::part\(chip\) animation(-[a-z-]+)?:[^ ,]+ [^ ,]+$/.test(pair) && UNREAD.includes(pair.slice(pair.indexOf(') ') + 2)));
        expect([name, list, sheet, [...pairs(first[sheet])].filter((pair) => !kept.has(pair))]).toEqual([name, list, sheet, unread]);
      }
    }
  }
});

test('a rule with several selectors becomes one per kind of part, in the order they were written', () => {
  const out = read('::part(tile-state), ::part(rail-item), ::part(tile), ::part(tile-value), ::part(rest-clock) { color: red; opacity: 0 }');
  expect(out.dashboard.split('\n')).toEqual([
    'mh-app::part(tile-state){color:red}', 'mh-app::part(tile-state free){opacity:0}',
    'mh-app::part(rail-item){color:red}',
    'mh-app::part(tile){color:red}',
    'mh-app::part(tile-value){color:red}', 'mh-app::part(tile-value free){opacity:0}',
  ]);
  expect(out.rest.split('\n')).toEqual(['mh-app::part(rest-clock){color:red}', 'mh-app::part(rest-clock free){opacity:0}']);
  // told once for each reason, not once for each part
  expect(out.messages).toEqual([{ line: 1, kind: 'never', detail: 'opacity' }, { line: 1, kind: 'inside-only', detail: 'opacity' }]);
  // parts that are treated alike stay together
  expect(read('::part(tile-value), ::part(hero-title) { color: red; opacity: 0 }').dashboard).toBe('mh-app::part(tile-value),mh-app::part(hero-title){color:red}\nmh-app::part(tile-value free),mh-app::part(hero-title free){opacity:0}');
});

test('of what is on both lists the wide one comes first, and frees nothing', () => {
  const small = read('::part(tile-value) { font-size: 1.5em }');
  expect([small.dashboard, small.free, small.messages]).toEqual(['mh-app::part(tile-value){font-size:1.5em}', NOTHING_FREE, []]);
  const large = read('::part(tile-value) { font-size: 3em }');
  expect([large.dashboard, large.free.tile, large.messages]).toEqual(['mh-app::part(tile-value free){font-size:3em}', 'all', []]);
  const gradient = read('::part(tile-icon) { background-image: linear-gradient(#111, #222) }');
  expect([gradient.dashboard, gradient.free]).toEqual(['mh-app::part(tile-icon){background-image:linear-gradient(#111,#222)}', NOTHING_FREE]);
  const picture = read(`::part(tile-icon) { background-image: ${PIXEL} }`);
  expect([picture.dashboard, picture.free.tile]).toEqual(['mh-app::part(tile-icon free){background-image:url("data:image/png;base64,AAAA")}', 'all']);
});

test('what is written last wins, also over the copy', () => {
  expect(read('::part(tile-value) { font-size: 3em; font-size: 1.5em }').dashboard).toBe('mh-app::part(tile-value){font-size:1.5em}');
  expect(read('::part(tile-value) { font-size: 1.5em; font-size: 3em }').dashboard).toBe('mh-app::part(tile-value){font-size:1.5em}\nmh-app::part(tile-value free){font-size:3em}');
  expect(read(`::part(tile-icon) { background-image: ${PIXEL}; background: red }`).dashboard).toBe('mh-app::part(tile-icon){background:red}');
  expect(read('::part(tile-value) { font-size: 3em; font-size: 1.5em }').free).toEqual(NOTHING_FREE);
  // over two rules the sheet keeps their order
  expect(read('::part(tile-value) { font-size: 3em } ::part(tile-value) { font-size: 1.5em }').dashboard).toBe('mh-app::part(tile-value free){font-size:3em}\nmh-app::part(tile-value){font-size:1.5em}');
});

// ----- which parts -----

test('“free” is the dashboard’s own word', () => {
  for (const selector of ['::part(tile-state free)', '::part(free)', '::part(free tile)', '::part(rail-item free)', '::part(tile-icon free)::before', '::part(fr\\65 e tile-icon)']) {
    const out = read(`${selector} { color: red }`);
    expect([selector, out.dashboard, out.messages.map((message) => message.kind)]).toEqual([selector, '', ['reserved']]);
  }
  expect(read('::part(tile-state free) { color: red }').messages[0]!.detail).toBe('::part(tile-state free)');
  expect(read('::part(tile-icon), ::part(tile-icon free) { opacity: 0 }')).toMatchObject({ dashboard: 'mh-app::part(tile-icon free){opacity:0}', messages: [{ line: 1, kind: 'reserved' }] });
});

test('the box itself keeps the lists it has: what the inside may do is said to work only there', () => {
  for (const part of ['tile', 'section', 'hero', 'page', 'rest', 'tile kind-light', 'tile on']) {
    for (const declaration of ['opacity: 0', 'position: absolute', 'display: none', 'width: 10px', 'margin: 4px', 'transform: scale(.1)', 'z-index: 3', 'font-size: 1.5em', 'order: 1', 'grid-template-columns: 1fr 1fr']) {
      expect([part, declaration, on(part, declaration)]).toEqual([part, declaration, { css: '', kinds: ['inside-only'], details: [declaration.slice(0, declaration.indexOf(':'))] }]);
    }
    expect([part, on(part, 'color: red').css]).toEqual([part, `mh-app::part(${part}){color:red}`]);
    expect([part, kindsOn(part, 'background: url(x)')]).toEqual([part, ['value']]);
  }
  // a picture on a tile: not on the box, on what is inside
  expect(kindsOn('tile', `background-image: ${PIXEL}`)).toEqual(['inside-only']);
  // what holds tiles still gets no room of its own, whoever allows it
  expect(kindsOn('section', 'padding: 8px')).toEqual(['never']);
  // decoration is for the inside
  expect(read('::part(tile)::before { content: "" }')).toMatchObject({ dashboard: '', messages: [{ line: 1, kind: 'inside-only', detail: '::part(tile)::before' }] });
});

test('a part without a place has the lists and the reasons of before', () => {
  for (const part of ['rail', 'rail-item', 'nav-bar', 'nav-item', 'header', 'greeting', 'date', 'chip', 'slider', 'flow', 'chart', 'chart-line', 'mood', 'person', 'kiosk-lock', 'wall-message', 'camera', 'camera-badge']) {
    expect(placeOf(part)).toBeNull();
    for (const declaration of ['opacity: 0', 'position: fixed', 'order: 1', 'font-size: 3em', 'pointer-events: none', 'color: red', 'content: "x"', 'transform: none', 'padding: 8px', `background-image: ${PIXEL}`]) {
      const css = `::part(${part}) { ${declaration} }`;
      const before = read(css, 1);
      // but of what nobody can allow it no longer says that it waits for that
      expect([css, read(css)]).toEqual([css, { ...before, messages: before.messages.map((message) => ({ ...message, kind: message.kind === 'not-allowed' ? 'never' : message.kind })) }]);
    }
  }
});

test('the outer layer of an inside gets a grid, and stays where the dashboard holds it', () => {
  for (const part of OUTER_PARTS) {
    expect([part, on(part, 'grid-template-columns: 1fr 2fr; grid-template-rows: auto 40px; grid-template-areas: "a b" "c d"')]).toEqual([part, {
      css: `mh-app::part(${part} free){grid-template-columns:1fr 2fr;grid-template-rows:auto 40px;grid-template-areas:"a b" "c d"}`, kinds: [], details: [],
    }]);
    for (const declaration of ['display: block', 'display: contents', 'position: absolute', 'z-index: 1', 'transform: none', 'opacity: 1', 'margin: 0', 'width: 50%', 'inset: 0', 'visibility: hidden', 'clip-path: none', 'filter: none', 'order: 1', 'grid-area: a', ...(part.endsWith('-backdrop') ? [] : ['font-size: 1.5em'])]) {
      expect([part, declaration, on(part, declaration)]).toEqual([part, declaration, { css: '', kinds: ['outer'], details: [declaration.slice(0, declaration.indexOf(':'))] }]);
    }
    // with ::before and ::after it takes part in the inside as any other
    expect([part, on(part, 'color: red').css]).toEqual([part, `mh-app::part(${part}){color:red}`]);
    expect([part, on(`${part})::before { content: ""; position: absolute; inset: 0; opacity: .5 } ::part(${part}`, 'color: red').kinds]).toEqual([part, []]);
  }
  expect(read('::part(tile-inside)::after { content: ""; border-radius: 50%; inset: -20%; z-index: 1 }').dashboard)
    .toBe('mh-app::part(tile-inside)::after{content:"";border-radius:50%}\nmh-app::part(tile-inside free)::after{inset:-20%;z-index:1}');
});

test('a picture lies on a background inside, on the icon of a tile and on decoration, nowhere else', () => {
  const picture = `background-image: ${PIXEL}`;
  for (const part of PART_NAMES.filter((name) => placeOf(name) !== null)) {
    const may = part.endsWith('-backdrop') || part === 'tile-icon';
    const control = CONTROL_PARTS.includes(part);
    expect([part, on(part, picture)]).toEqual([part, may
      ? { css: `mh-app::part(${part} free){background-image:url("data:image/png;base64,AAAA")}`, kinds: [], details: [] }
      : { css: '', kinds: [control ? 'control' : OUTER_PARTS.includes(part) ? 'outer' : 'value'], details: ['background-image'] }]);
    const before = read(`::part(${part})::before { ${picture} }`);
    expect([part, before.messages.map((message) => message.kind)]).toEqual([part, control ? ['control'] : []]);
  }
  expect(kindsOn('tile-icon', 'background-image: url(https://example.com/a.png)')).toEqual(['value']);
  expect(kindsOn('tile-icon', `background-image: url(data:image/png;base64,${'A'.repeat(32_768)})`)).toEqual(['value']);
  expect(kindsOn('tile-icon', `background-image: url(data:image/png;base64,${'A'.repeat(32_000)})`)).toEqual([]);
});

test('what is touched only gets another place, never something that hides, bends or shrinks it', () => {
  for (const part of CONTROL_PARTS) {
    for (const declaration of ['position: absolute', 'inset: 0 auto auto 0', 'top: 10%', 'right: 0', 'bottom: -8px', 'left: 50%', 'order: 2', 'grid-area: knobs', 'align-self: end', 'justify-self: center', 'margin: 4px -4px', 'margin-top: 8px', 'width: 48px', 'height: 48px', 'width: 100%', 'width: 3em']) {
      expect([part, declaration, on(part, declaration).kinds, on(part, declaration).css.startsWith(`mh-app::part(${part} free){`)]).toEqual([part, declaration, [], true]);
    }
    for (const declaration of ['opacity: 1', 'opacity: 0', 'filter: none', 'filter: blur(4px)', 'transform: scale(.5)', 'rotate: 4deg', 'scale: .5', 'clip-path: circle(4px)', 'display: none', 'display: flex', 'visibility: hidden', 'height: 40px', 'height: 47px', 'width: 47px', 'width: 0', 'width: 0%',
      'width: 2.9em', 'max-width: 10px', 'min-width: 0', 'z-index: 1', 'position: static', 'position: relative', 'inset: 201%', 'order: 11', 'white-space: nowrap', 'font-size: 3em', 'mask-image: none', `background-image: ${PIXEL}`]) {
      expect([part, declaration, on(part, declaration)]).toEqual([part, declaration, { css: '', kinds: ['control'], details: [declaration.slice(0, declaration.indexOf(':'))] }]);
    }
    // the place is measured as the page stands: what moves away under a finger would never be seen
    for (const state of [':hover', ':active', ':focus-visible', '::before', ':hover::after']) {
      expect([part, state, read(`::part(${part})${state} { inset: 100% }`)]).toMatchObject([part, state, { dashboard: '', messages: [{ kind: 'control' }] }]);
    }
  }
  // the values of the hero keep the colours and corners they could have
  expect(on('hero-stat', 'border-radius: 0; order: 1')).toEqual({ css: 'mh-app::part(hero-stat){border-radius:0}\nmh-app::part(hero-stat free){order:1}', kinds: [], details: [] });
  expect(kindsOn('hero-stat', 'border: 99px solid red')).toEqual(['value']);
  // where the slider and the buttons stand is a place and nothing else
  for (const declaration of ['background: red', 'color: transparent', 'padding: 64px', 'font-size: .75em', 'animation: x 1s', 'transition: color 1s', '--tile-bg: #ffffff']) expect([declaration, on('tile-controls', declaration).css, kindsOn('tile-controls', declaration)]).toEqual([declaration, '', ['control']]);
});

test('letters are sized on the part that has them: on what holds others it would add up to less than can be read', () => {
  for (const part of ['tile-head', 'tile-text']) {
    expect([part, on(part, 'font-size: .75em')]).toEqual([part, { css: '', kinds: ['never'], details: ['font-size'] }]);
    expect([part, on(part, 'font-size: 4em').css]).toEqual([part, '']);
    expect([part, on(part, 'padding: 8px; border: 1px solid red; opacity: .5').kinds]).toEqual([part, []]);
    expect([part, read(`::part(${part})::before { content: ""; font-size: 4em }`).messages]).toEqual([part, []]);
  }
});

// ----- never -----

test('some things are never possible, not even inside, and the whole declaration is named', () => {
  const never = [
    'position: fixed', 'position: sticky', 'pointer-events: none', 'pointer-events: auto', 'cursor: none', 'touch-action: none', 'user-select: none', 'content: "Op slot"',
    'content: attr(title)', 'overflow: visible', 'zoom: 2', 'all: unset', 'behavior: none', 'contain: none', 'container-type: normal', '-webkit-text-fill-color: red', 'constructor: x',
  ];
  for (const part of ['tile-icon', 'tile-state', 'section-title', 'hero-number', 'rest-clock', 'tile', 'section', 'page', 'tile-inside', 'page-backdrop', 'hero-stat', 'tile-controls', 'popup-backdrop']) {
    for (const declaration of never) {
      for (const from of [read, narrow]) {
        const out = from(`::part(${part}) { ${declaration} }`);
        expect([part, declaration, out.dashboard, out.rest, out.free, out.messages]).toEqual([part, declaration, '', '', NOTHING_FREE, [{ line: 1, kind: 'never-inside', detail: declaration }]]);
      }
    }
  }
  expect(read('::part(tile-icon)::before { content: "Op slot" }').messages).toEqual([{ line: 1, kind: 'never-inside', detail: 'content: "Op slot"' }]);
  expect(read(`::part(tile-icon) { cursor: ${'a'.repeat(200)} }`).messages[0]!.detail.length).toBeLessThanOrEqual(60);
});

test('no other sheet, no letters from elsewhere and no looking at attributes', () => {
  expect(read('@import url(https://example.com/a.css); ::part(tile-icon) { color: red }')).toMatchObject({ dashboard: 'mh-app::part(tile-icon){color:red}', messages: [{ line: 1, kind: 'never-inside', detail: '@import url(https://example.com/a.css)' }] });
  expect(read('@font-face { font-family: x; src: url(x) }').messages).toEqual([{ line: 1, kind: 'never-inside', detail: '@font-face' }]);
  for (const selector of ['[title]', '::part(tile-icon)[title="Op slot"]', '::part(tile-icon[data-x])', 'mh-tile[state="danger"]::part(tile)']) {
    const out = read(`${selector} { color: red }`);
    expect([selector, out.dashboard, out.messages]).toEqual([selector, '', [{ line: 1, kind: 'never-inside', detail: selector }]]);
  }
  // any other selector and at-rule as before
  expect(read('body { color: red }').messages.map((message) => message.kind)).toEqual(['selector']);
  expect(read('@layer x;').messages.map((message) => message.kind)).toEqual(['at-rule']);
  expect(read('@namespace x;').messages).toEqual(read('@namespace x;', 1).messages);
});

test('decoration on the inside and on its outer layer, without words', () => {
  for (const part of ['tile-inside', 'tile-backdrop', 'tile-head', 'tile-icon', 'tile-text', 'tile-name', 'tile-value', 'section-backdrop', 'section-title', 'hero-inside', 'hero-number', 'page-backdrop', 'popup-backdrop']) {
    for (const pseudo of ['::before', '::after']) {
      expect(read(`::part(${part})${pseudo} { content: ""; position: absolute; background: red }`)).toMatchObject({
        dashboard: `mh-app::part(${part})${pseudo}{content:"";background:red}\nmh-app::part(${part} free)${pseudo}{position:absolute}`, messages: [],
      });
      expect(read(`::part(${part})${pseudo} { content: "Dicht" }`)).toMatchObject({ dashboard: '', messages: [{ kind: 'never-inside', detail: 'content: "Dicht"' }] });
    }
  }
});

// ----- values -----

const areas = (rows: number, columns: number, name = 'a'): string => Array.from({ length: rows }, () => `"${Array.from({ length: columns }, () => name).join(' ')}"`).join(' ');
/** Six rows of six cells with names as long as it takes to be exactly this long. */
function areasOf(size: number): string {
  const short = areas(6, 6);
  const more = size - short.length;
  // 36 cells, all a little longer, and the first with what is left
  const each = Math.floor(more / 36);
  const name = 'a'.repeat(1 + each);
  return areas(6, 6, name).replace(name, `${name}${'a'.repeat(more - each * 36)}`);
}
const axes = (count: number): string => ['wght', 'wdth', 'opsz', 'slnt', 'GRAD', 'ROND', 'XTRA'].slice(0, count).map((axis) => `"${axis}" 100`).join(', ');
const features = (count: number): string => ['tnum', 'ss01', 'ss02', 'ss03', 'ss04', 'ss05', 'ss06', 'zero', 'liga'].slice(0, count).map((feature) => `"${feature}" 1`).join(', ');

/** Part, property, what is just allowed, what is just not. */
const BOUNDS: [string, string, string[], string[]][] = [
  ['tile-icon', 'order', ['-10', '10', '0'], ['-11', '11', '1.5', '1px']],
  ['tile-icon', 'z-index', ['0', '10', 'auto'], ['-1', '11', '2.5']],
  ...['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height'].map((name): [string, string, string[], string[]] =>
    ['tile-icon', name, ['400%', '2000px', '125em', '0', '0%', 'min-content', 'max-content', 'fit-content'], ['401%', '2001px', '125.1em', '-1px', '-1%', '50vw', '100dvh', '1zz']]),
  ['tile-icon', 'width', ['auto'], ['none']],
  ['tile-icon', 'max-width', ['none'], ['nope']],
  ...['margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'inset', 'top', 'right', 'bottom', 'left'].map((name): [string, string, string[], string[]] =>
    ['tile-icon', name, ['200%', '-200%', '2000px', '-2000px', 'auto', '0'], ['201%', '-201%', '2001px', '-2001px', '1vw']]),
  ['tile-inside', 'grid-template-areas', [areas(6, 6), areas(1, 1), '". a" "b b"', 'none', '"a ... b"', areasOf(600)], [areas(7, 6), areas(6, 7), '"a b" "c"', '""', '"a/b"', 'a b', areasOf(601)]],
  ['tile-inside', 'grid-template-columns', ['1fr 2fr', 'none', 'auto', '2000px', '400%', 'minmax(0, 1fr) auto', 'repeat(3, 1fr)', 'fit-content(200px)', 'repeat(12, 1fr)', '[start] 1fr [end]', 'min-content max-content'], ['2001px', '401%', '-1px', '-1fr', '101fr', 'repeat(13, 1fr)', 'repeat(0, 1fr)', 'repeat(auto-fill, 1px)', 'repeat(2, repeat(2, 1fr))', 'minmax(1fr)', 'minmax(1px, 2px, 3px)', 'calc(1px)', '[1x] 1fr', 'subgrid']],
  ['tile-value', 'font-size', ['.5em', '6em', '50%', '600%', '.5rem'], ['.49em', '6.1em', '49%', '601%', '12px', 'large']],
  ['tile-name', 'font-size', ['.75em', '6em', '75%', '600%'], ['.74em', '6.1em', '74%', '.5em']],
  ['tile-state', 'font-size', ['.75em', '6em', '75%', '600%'], ['.74em', '6.1em', '74%', '.5em']],
  ['tile-value', 'font-variation-settings', [axes(6), 'normal', '"wght" 452.5', '"slnt" -12', '"wght" 1000', '"slnt" -1000'], [axes(7), '"wg" 1', '"wght"', '"wght" x', 'wght 400', '"wght" 1001', '"slnt" -1001', '"wght" 1 2']],
  ['tile-value', 'font-feature-settings', [features(8), 'normal', '"tnum"', '"tnum" on', '"liga" off', '"ss01" 99'], [features(9), '"tn" 1', '"tnum" maybe', '"ss01" 100', '"ss01" -1', '"ss01" 1.5', 'tnum']],
  ['tile-value', 'opacity', ['0', '1', '.5', '0%', '100%'], ['-0.1', '1.1', '101%', 'none']],
  ['tile-value', 'visibility', ['visible', 'hidden'], ['collapse']],
  ['tile-value', 'line-height', ['.5', '6', '50%', '600%', '2000px'], ['.4', '6.1', '49%', '601%', '2001px', '0', '-1']],
  ['tile-value', 'white-space', ['nowrap', 'normal', 'pre-line'], ['nope']],
  ['tile-value', 'text-overflow', ['clip', 'ellipsis'], ['"…"']],
  ['tile-value', 'writing-mode', ['horizontal-tb', 'vertical-rl', 'vertical-lr'], ['tb']],
  ['tile-value', 'text-orientation', ['mixed', 'upright', 'sideways'], ['nope']],
  ['tile-icon', 'display', ['block', 'inline', 'inline-block', 'flex', 'inline-flex', 'grid', 'inline-grid', 'contents', 'none'], ['table', 'list-item', 'flow-root']],
  ['tile-icon', 'position', ['static', 'relative', 'absolute'], []],
  ['tile-icon', 'aspect-ratio', ['1', '16 / 9', '1920 / 1080', 'auto'], ['0', '-1', '2001', 'x']],
  ['tile-icon', 'box-sizing', ['border-box', 'content-box'], ['nope']],
  ['tile-icon', 'flex', ['1', '1 1 0', '1 1 0%', 'none', 'auto', '0 0 40px', '100'], ['101', '-1', '1 1 401%', '1 1 2001px']],
  ['tile-icon', 'flex-grow', ['0', '100'], ['-1', '101']],
  ['tile-icon', 'flex-shrink', ['0', '100'], ['-1', '101']],
  ['tile-icon', 'flex-basis', ['0', '2000px', '400%', 'auto', 'content'], ['2001px', '401%', '-1px']],
  ['tile-icon', 'flex-direction', ['row', 'row-reverse', 'column', 'column-reverse'], ['nope']],
  ['tile-icon', 'flex-wrap', ['wrap', 'nowrap', 'wrap-reverse'], ['nope']],
  ['tile-icon', 'flex-flow', ['row wrap', 'column'], ['1']],
  ['tile-icon', 'grid-area', ['head', '1 / 2 / 3 / 4', 'auto', 'span 2 / 3', '1 / -1', '-24 / 24'], ['25', '-25', '0', '1.5', 'span 13', 'span 0', 'span -1', '1 / 2 / 3 / 4 / 5', '1 //2', '"head"', '/ 1', 'a b']],
  ['tile-icon', 'grid-row', ['1', '1 / 3', 'span 2', 'head'], ['25', '1 / 2 / 3', 'a/b/c']],
  ['tile-icon', 'grid-column', ['1 / -1', 'span 12'], ['span 13', '1 / 2 / 3']],
  ...['grid-row-start', 'grid-row-end', 'grid-column-start', 'grid-column-end'].map((name): [string, string, string[], string[]] => ['tile-icon', name, ['1', 'span 2', 'auto'], ['1 / 2', '25']]),
  ['tile-icon', 'grid-auto-flow', ['row', 'column dense'], ['nope']],
  ['tile-icon', 'grid-auto-rows', ['1fr', '40px auto'], ['2001px', 'nope']],
  ['tile-icon', 'grid-auto-columns', ['minmax(40px, 1fr)'], ['none']],
  ...['align-items', 'align-content', 'align-self', 'justify-items', 'justify-content', 'justify-self', 'place-items', 'place-content', 'place-self'].map((name): [string, string, string[], string[]] =>
    ['tile-icon', name, ['center', 'start', 'flex-end', 'stretch', 'space-between', 'safe center', 'first baseline'], ['1px', 'nope']]),
];

test.each(BOUNDS)('on %s, %s takes what is on its bounds and nothing past them', (part, name, allowed, refused) => {
  for (const value of allowed) {
    const out = on(part, `${name}: ${value}`);
    expect([value, out.kinds, out.css.startsWith('mh-app::part('), out.css.includes(`{${name}:`)]).toEqual([value, [], true, true]);
  }
  for (const value of refused) {
    const wide = Object.hasOwn(WIDE, name) || Object.hasOwn(INSIDE, name);
    expect([value, on(part, `${name}: ${value}`)]).toEqual([value, { css: '', kinds: [wide ? 'value' : 'never-inside'], details: [name] }]);
  }
});

test('a value is written anew, in one way of writing', () => {
  expect(on('tile-inside', 'grid-template-areas:  "  a   b "   \'c . \' ').css).toBe('mh-app::part(tile-inside free){grid-template-areas:"a b" "c ."}');
  expect(on('tile-inside', 'grid-template-columns: [Start  first] MinMax( 0px , 1FR )  repeat( 2 , 10PX auto ) ').css).toBe('mh-app::part(tile-inside free){grid-template-columns:[Start first] minmax(0px,1fr) repeat(2,10px auto)}');
  expect(on('tile-icon', 'grid-area: Head/1/span  2').css).toBe('mh-app::part(tile-icon free){grid-area:Head / 1 / span 2}');
  expect(on('tile-value', 'font-variation-settings: "wght" 400,"opsz"  12').css).toBe('mh-app::part(tile-value free){font-variation-settings:"wght" 400,"opsz" 12}');
  expect(on('tile-icon', 'DISPLAY: GRID !important')).toEqual({ css: 'mh-app::part(tile-icon free){display:grid}', kinds: ['important'], details: ['display'] });
});

test('every other value inside is at most 400 characters long', () => {
  const columns = (size: number): string => `${'1px '.repeat(Math.floor(size / 4))}`.trim();
  expect(kindsOn('tile-icon', `justify-content: ${'safe '.repeat(79)}start`)).toEqual([]);
  expect(kindsOn('tile-icon', `justify-content: ${'safe '.repeat(80)}start`)).toEqual(['value']);
  expect(kindsOn('tile-inside', `grid-template-columns: ${columns(96)}`)).toEqual([]);
  // no more than 24 rows or columns: every one of them costs the page work
  expect(kindsOn('tile-inside', `grid-template-columns: ${columns(100)}`)).toEqual(['value']);
  expect(kindsOn('tile-inside', 'grid-template-columns: repeat(12, 1fr 1fr)')).toEqual([]);
  expect(kindsOn('tile-inside', 'grid-template-columns: repeat(12, 1fr 1fr) 1fr')).toEqual(['value']);
});

// ----- which places are free -----

test('without own CSS of version 2 that needs it, nothing is free', () => {
  for (const css of ['', '::part(tile-icon) { color: red }', '::part(section) { background: red }', '::part(tile-icon) { transform: matrix(1) }', '::part(tile) { opacity: 0 }', '::part(tile kind-light) { background: red }', '::part(tile-backdrop) { background: url(x) }']) {
    expect([css, read(css).free]).toEqual([css, NOTHING_FREE]);
  }
  for (const { css } of EXAMPLES) expect(sanitizeCss(css, { list: 'wide', keyframes: 'k' }).free).toBe(NOTHING_FREE);
});

test('of the tiles the kinds that are named, or all of them', () => {
  expect(read('::part(tile-icon) { opacity: .5 }').free).toEqual({ ...NOTHING_FREE, tile: 'all' });
  expect(read('::part(tile-inside kind-light) { color: red } ::part(tile-name kind-sensor) { opacity: .5 }').free.tile).toEqual(['light', 'sensor']);
  expect(read('::part(tile-name kind-sensor) { opacity: .5 } ::part(tile-inside kind-light) { color: red } ::part(tile-icon kind-light) { opacity: .5 }').free.tile).toEqual(['light', 'sensor']);
  expect(read('::part(tile-icon on) { opacity: .5 }').free.tile).toBe('all');
  expect(read('::part(tile-icon kind-light on) { opacity: .5 }').free.tile).toEqual(['light']);
  expect(read('::part(tile-icon kind-light) { opacity: .5 } ::part(tile-name) { opacity: .5 }').free.tile).toBe('all');
  expect(read('::part(tile-icon) { opacity: .5 } ::part(tile-name kind-light) { opacity: .5 }').free.tile).toBe('all');
  // a tile is of one kind: this names none
  expect(read('::part(tile-icon kind-light kind-sensor) { opacity: .5 }').free.tile).toEqual([]);
});

test('a part, or a part of a kind, that is only in the free drawing frees its place with anything', () => {
  expect(read('::part(tile-backdrop) { background: red }').free.tile).toBe('all');
  expect(read('::part(tile-controls) { order: 1 }').free.tile).toBe('all');
  expect(read('::part(tile-icon kind-light) { color: red }').free.tile).toEqual(['light']);
  expect(read('::part(tile-icon) { color: red }').free).toEqual(NOTHING_FREE);
  expect(read('::part(tile-head)::before { content: "" }').free.tile).toBe('all');
  expect(read('::part(tile-backdrop) { transition: background-color 1s }').free.tile).toBe('all');
  expect(read('::part(section-head) { color: red }').free).toEqual({ ...NOTHING_FREE, section: true });
  expect(read('::part(hero-backdrop) { background: red }').free).toEqual({ ...NOTHING_FREE, hero: true });
  expect(read('::part(page-backdrop) { background: red }').free).toEqual({ ...NOTHING_FREE, page: true });
  expect(read('::part(rest-backdrop) { background: red }').free).toEqual({ ...NOTHING_FREE, rest: true });
  expect(read('::part(popup-backdrop) { background: red }').free).toEqual({ ...NOTHING_FREE, popup: true });
});

test('only the place of the part is free, and within a condition too', () => {
  expect(read('::part(section-title) { opacity: .5 }').free).toEqual({ ...NOTHING_FREE, section: true });
  expect(read('::part(hero-stat) { order: 1 }').free).toEqual({ ...NOTHING_FREE, hero: true });
  expect(read('::part(rest-clock) { opacity: .5 }').free).toEqual({ ...NOTHING_FREE, rest: true });
  expect(read('@media (min-width: 900px) { ::part(hero-title) { opacity: .5 } }').free).toEqual({ ...NOTHING_FREE, hero: true });
  expect(read('::part(tile-icon), ::part(section-title), ::part(rest-date) { opacity: .5 }').free).toEqual({ ...NOTHING_FREE, tile: 'all', section: true, rest: true });
});

// ----- the lists -----

test('the lists of the inside: the outer layer has three properties, the controls only a place, and every reason has words', () => {
  expect(Object.keys(OUTER).sort()).toEqual(['grid-template-areas', 'grid-template-columns', 'grid-template-rows']);
  for (const name of Object.keys(PLACE)) expect([name, Object.hasOwn(INSIDE, name)]).toEqual([name, true]);
  for (const name of Object.keys(NARROW)) expect([name, Object.hasOwn(WIDE, name)]).toEqual([name, true]);
  expect(Object.keys(INSIDE).filter((name) => Object.hasOwn(WIDE, name)).sort()).toEqual([
    'animation', 'animation-delay', 'animation-direction', 'animation-duration', 'animation-iteration-count', 'animation-name', 'animation-timing-function', 'background-image', 'border-bottom-left-radius', 'border-bottom-right-radius', 'border-radius', 'border-top-left-radius', 'border-top-right-radius', 'column-gap', 'font-size', 'gap', 'line-height',
    'padding', 'padding-block', 'padding-bottom', 'padding-inline', 'padding-left', 'padding-right', 'padding-top', 'row-gap',
    'transition', 'transition-duration', 'transition-property', 'transition-timing-function',
  ]);
  const kinds: Record<CssMessage['kind'], true> = {
    'selector': true, 'never': true, 'not-allowed': true, 'value': true, 'at-rule': true, 'syntax': true, 'too-many': true, 'important': true,
    'inside-only': true, 'outer': true, 'control': true, 'never-inside': true, 'reserved': true, 'colour-filter': true, 'flash': true,
    'asset': true, 'asset-font': true,
  };
  for (const kind of Object.keys(kinds)) expect([kind, `css.reason.${kind}` in nl, `css.reason.${kind}` in en]).toEqual([kind, true, true]);
});

test('the lines of someone else’s CSS: what waits for permission, and what never works, by its version', () => {
  const text = ['::part(tile-state) {', '  color: red;', '  opacity: 0;', '  position: fixed;', '}', '::part(tile-backdrop) { background: red }', '::part(tile) { opacity: 0 }', '::part(tile) { box-shadow: 0 0 4px red }'].join('\n');
  const lines = (version?: number) => { const { never, notYet } = cssLines(text, version); return { never: [...never].sort(), notYet: [...notYet].sort() }; };
  expect(lines(2)).toEqual({ never: [4, 7], notYet: [3, 6, 8] });
  expect(lines(1)).toEqual({ never: [3, 4, 6, 7], notYet: [8] });
  expect(lines()).toEqual(lines(1));
});

// ----- whatever is typed -----

test('a file full of what does not work, for one of every kind of part, is read without making anybody wait', () => {
  const names = PART_NAMES.map((name) => `::part(${name})`).join(',');
  const text = `${names}{${'a:1\n;'.repeat(Math.floor((65_000 - names.length) / 5))}}`;
  expect(read(text).dashboard).toBe('');
  expect(busyFor(() => read(text), 1000)).toBeLessThan(1000);
});

test('three thousand seeded texts: what only the inside may do is only ever on a free part, and nothing that is never allowed comes through', () => {
  let state = 7;
  const random = (): number => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const selectors = [...PART_NAMES.map((name) => `::part(${name})`), '::part(tile-icon kind-light)', '::part(tile-icon free)', '::part(tile free)', '::part(tile-inside)::before', '::part(tile)::after', '::part(hero-stat):hover', '[x]', 'body'];
  const values = ['0', '1', '-1', '10px', '-10px', '400%', 'absolute', 'fixed', 'sticky', 'none', 'hidden', 'contents', '""', '"a b"', 'url(//x)', PIXEL, 'red', 'a / b', 'span 2', 'repeat(2, 1fr)', '3em', '!important', '\\66 ixed', '}', '{', ';', '/*', 'expression(1)', 'var(--tile-alert-bg)'];
  const names = [...Object.keys(INSIDE), ...Object.keys(WIDE), 'pointer-events', 'cursor', 'overflow', 'p\\6f sition', '--tile-bg', 'constructor'];
  for (let i = 0; i < 3000; i += 1) {
    const text = Array.from({ length: 1 + Math.floor(random() * 3) }, () => `${Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(selectors)).join(', ')} { ${Array.from({ length: 1 + Math.floor(random() * 4) }, () => `${pick(names)}: ${pick(values)}`).join('; ')} }`).join(' ');
    for (const out of [read(text), narrow(text)]) {
      for (const sheet of [out.dashboard, out.rest, out.effects.dashboard, out.effects.rest]) {
        expect(sheet).not.toMatch(/(?<![a-z-])position:(fixed|sticky)|pointer-events|cursor|(?<!text-)overflow|expression|!important|--tile-alert|\/\/x|<|\\|\/\*|\[|body/);
        for (const pair of pairs(sheet)) {
          const [, parts, pseudo, name, value] = /^mh-app::part\(([^)]*)\)(\S*) ([a-z-]+):(.*)$/.exec(pair) ?? [];
          expect([pair, name !== undefined]).toEqual([pair, true]);
          const free = parts!.split(' ').includes('free');
          if (free) expect([text, pair, placeOf(parts!.split(' ')[0]!) !== null, Object.hasOwn(INSIDE, name!)]).toEqual([text, pair, true, true]);
          else expect([text, pair, Object.hasOwn(WIDE, name!) || name === '--tile-bg' || pair.endsWith(' animation-play-state:var(--own-play,running)')]).toEqual([text, pair, true]);
          if (free && CONTROL_PARTS.includes(parts!.split(' ')[0]!)) expect([text, pair, pseudo, Object.hasOwn(PLACE, name!)]).toEqual([text, pair, '', true]);
          expect(name === 'content' ? value : '""').toBe('""');
        }
      }
    }
    expect(narrow(text).free).toEqual(NOTHING_FREE);
  }
});

test('only what works once it is allowed is told to wait for that', () => {
  const values = ['0', '1', '4px', '.8em', '1s', 'red', 'none', 'normal', 'center', 'bold', 'serif', '1px solid red', 'color 1s', `${PIXEL}`, 'nonsense'];
  const names = [...new Set([NARROW, WIDE, INSIDE, OUTER, PLACE].flatMap((list) => Object.keys(list))), '--c-primary', '--tile-bg', '--hold-step', '--nonsense', 'float'];
  const lines = names.flatMap((name) => values.map((value) => `${name}: ${value};`));
  const wrong = PART_NAMES.flatMap((part) => {
    // each on a line of its own, and none in the place of another
    const texts = lines.map((line) => `::part(${part}) { ${line} }`);
    const told = (list: 'narrow' | 'wide') => {
      const kinds = texts.map((): string[] => []);
      for (let from = 0; from < texts.length; from += 100) {
        for (const { line, kind } of sanitizeCss(texts.slice(from, from + 100).join('\n'), { list, keyframes: 'k', version: 2 }).messages) kinds[from + line - 1]!.push(kind);
      }
      return kinds;
    };
    const [before, after] = [told('narrow'), told('wide')];
    return texts.filter((_, at) => after[at]!.includes('not-allowed') || (before[at]!.includes('not-allowed') && after[at]!.length > 0)).map((text) => text.slice(0, 80));
  });
  expect([wrong.length, wrong.slice(0, 5)]).toEqual([0, []]);
}, 60_000);
