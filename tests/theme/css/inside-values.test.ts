import { expect, test } from 'vitest';
import { en } from '../../../src/i18n/en';
import { nl } from '../../../src/i18n/nl';
import { INSIDE, WIDE } from '../../../src/theme/css/allowed';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import { sanitizeCss } from '../../../src/theme/css/sanitize';
import { BOUNDS, PIXEL, polygonOf } from './fixtures/inside-values';
import { busyTime } from '../../helpers/busy-for';

// The values of own CSS that only the inside of a free place has: turning, filtering, cutting and reckoning, on their bounds and past them.

const read = (text: string, list: 'wide' | 'narrow' = 'wide', version = 2) => sanitizeCss(text, { list, keyframes: 'k', version });
/** What one declaration on a part gives: the rules, and why it was left out. */
const on = (part: string, declaration: string, list: 'wide' | 'narrow' = 'wide') => {
  const out = read(`::part(${part}) { ${declaration} }`, list);
  return { css: `${out.dashboard}${out.rest}${out.effects.dashboard}${out.effects.rest}`, kinds: out.messages.map((message) => message.kind), details: out.messages.map((message) => message.detail) };
};

test.each(BOUNDS)('on %s, %s takes what is on its bounds and nothing past them', (part, name, allowed, refused) => {
  for (const value of allowed) {
    const out = on(part, `${name}: ${value}`);
    expect([value, out.kinds, out.css.startsWith(`mh-app::part(${part} free){`), out.css.includes(`${name}:`)]).toEqual([value, [], true, true]);
  }
  for (const value of refused) {
    const own = Object.hasOwn(WIDE, name) || Object.hasOwn(INSIDE, name);
    expect([value, own, on(part, `${name}: ${value}`).css, on(part, `${name}: ${value}`).kinds[0]]).toEqual([value, true, '', 'value']);
  }
});

test('the examples are as long as they say', () => {
  expect([polygonOf(1200).length, polygonOf(1201).length]).toEqual([1200, 1201]);
});

test('a value is written anew, in one way of writing', () => {
  const written = (part: string, declaration: string): string => /\{(.*)\}/.exec(on(part, declaration).css)![1]!;
  expect(written('tile-icon', 'transform:  Rotate( 1TURN )   translateX( 10PX )scale( 1 ,2 )')).toBe('transform:rotate(1turn) translatex(10px) scale(1,2)');
  expect(written('tile-icon', 'transform: rotate(0)')).toBe('transform:rotate(0deg)');
  expect(written('tile-icon', 'rotate: 0')).toBe('rotate:0deg');
  expect(written('tile-icon', 'rotate: 45deg X')).toBe('rotate:x 45deg');
  expect(written('tile-icon', 'width: CALC( ( 100%  -  1EM )*2 )')).toBe('width:calc((100% - 1em) * 2)');
  expect(written('tile-icon', 'width: Clamp( 1px ,50CQW,100% )')).toBe('width:clamp(1px,50cqw,100%)');
  expect(written('tile-icon', 'clip-path: polygon( EvenOdd , 0  0,100%   0 , 50% 100% )')).toBe('clip-path:polygon(evenodd,0 0,100% 0,50% 100%)');
  expect(written('tile-icon', 'clip-path: inset(1px  2px round 3px/4px)')).toBe('clip-path:inset(1px 2px round 3px / 4px)');
  expect(written('tile-icon', 'clip-path: circle( 40%  at  left 10px )')).toBe('clip-path:circle(40% at left 10px)');
  expect(written('tile-icon', 'mask-image: url( "data:image/png;base64,AAAA" )')).toBe('mask-image:url("data:image/png;base64,AAAA")');
});

test('what bends colours could make a tile look like an alarm: refused everywhere, whoever wrote it, with that reason', () => {
  const bends = ['hue-rotate(90deg)', 'hue-rotate(0)', 'invert(1)', 'invert()', 'sepia(.2)', 'saturate(3)', 'saturate(1.01)', 'saturate(101%)', 'blur(4px) hue-rotate(10deg)', 'INVERT(1)', 'saturate(.5) saturate(2)', 'nope(1) sepia(1)'];
  const blends = ['difference', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'plus-lighter', 'DIFFERENCE'];
  const declarations = [...bends.flatMap((value) => ['filter', 'backdrop-filter', '-webkit-backdrop-filter'].map((name) => `${name}: ${value}`)), ...blends.map((value) => `mix-blend-mode: ${value}`)];
  for (const part of ['tile-icon', 'tile-backdrop', 'section-title', 'rest-clock', 'tile', 'page', 'tile-inside', 'page-backdrop', 'hero-stat', 'tile-controls']) {
    for (const declaration of declarations) {
      for (const list of ['wide', 'narrow'] as const) expect([part, on(part, declaration, list)]).toEqual([part, { css: '', kinds: ['colour-filter'], details: [declaration] }]);
    }
  }
  expect('css.reason.colour-filter' in nl && 'css.reason.colour-filter' in en).toBe(true);
  // where nothing of the inside works, and in version 1, it is what it was: unknown
  expect(on('rail-item', 'filter: invert(1)')).toEqual({ css: '', kinds: ['never'], details: ['filter'] });
  expect(read('::part(tile-icon) { filter: invert(1) }', 'wide', 1).messages).toEqual([{ line: 1, kind: 'never', detail: 'filter' }]);
});

test('glass is written for every browser, also when it was written for one', () => {
  const glass = 'mh-app::part(tile-backdrop free){-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}';
  for (const declaration of ['backdrop-filter: blur(8px)', '-webkit-backdrop-filter: blur(8px)', '-webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px)', 'backdrop-filter: blur(2px); -webkit-backdrop-filter: blur(8px)']) {
    expect([declaration, on('tile-backdrop', declaration)]).toEqual([declaration, { css: glass, kinds: [], details: [] }]);
  }
  // any other name for one browser is unknown, as ever
  expect(on('tile-icon', '-webkit-filter: blur(8px)').kinds).toEqual(['never-inside']);
});

test('a picture cuts on every part inside; it lies only where a picture may lie', () => {
  for (const part of ['tile-icon', 'tile-name', 'tile-head', 'section-title', 'hero-number', 'rest-clock']) {
    expect([part, on(part, `mask-image: ${PIXEL}`).css]).toEqual([part, `mh-app::part(${part} free){mask-image:url("data:image/png;base64,AAAA")}`]);
  }
  expect(on('tile-name', `background-image: ${PIXEL}`).kinds).toEqual(['value']);
});

test('what is touched, and the outer layer, get none of it; the place of what is touched may be reckoned', () => {
  for (const declaration of ['transform: rotate(4deg)', 'rotate: 4deg', 'scale: .5', 'translate: 4px', 'filter: blur(4px)', 'backdrop-filter: blur(4px)', '-webkit-backdrop-filter: blur(4px)', 'clip-path: circle(50%)', `mask-image: ${PIXEL}`, 'mask-size: 4px', 'perspective: 4px', 'isolation: auto', 'mix-blend-mode: normal', 'transform-origin: center', 'backface-visibility: hidden']) {
    const name = declaration.slice(0, declaration.indexOf(':'));
    for (const [part, kind] of [['hero-stat', 'control'], ['tile-controls', 'control'], ['tile-inside', 'outer'], ['page-backdrop', 'outer'], ['tile', 'inside-only'], ['section', 'inside-only']]) {
      expect([part, declaration, on(part!, declaration)]).toEqual([part, declaration, { css: '', kinds: [kind], details: [name] }]);
    }
    expect([declaration, on('tile-inside)::before { content: ""; ' + declaration + ' } ::part(chip', 'color: red').kinds]).toEqual([declaration, []]);
  }
  for (const value of ['calc(100% - 16px)', 'max(48px, 20%)', 'calc(88px - 40px)', '50cqw', 'calc(48px * 2)', 'min(48px, 100%)']) expect([value, on('tile-controls', `width: ${value}`).kinds]).toEqual([value, []]);
  // never less than a finger can hit, however it is reckoned
  for (const value of ['calc(88px - 48px)', 'calc(48px * .5)', 'min(40px, 100%)', 'min(47px, 48px)', '.5cqw', 'var(--space-16)', 'calc(100% - 2001px)']) expect([value, on('tile-controls', `width: ${value}`).kinds]).toEqual([value, ['control']]);
  expect(on('tile-controls', 'inset: calc(100% - 60px) auto auto 10cqw').css).toBe('mh-app::part(tile-controls free){inset:calc(100% - 60px) auto auto 10cqw}');
});

test('the outer layer and what is touched stand in a box that only knows its width: a share of a height would be one of the whole screen', () => {
  for (const unit of ['cqw', 'cqi']) {
    expect([unit, on('tile-inside', `grid-template-rows: 20${unit} 1fr`).kinds, on('tile-controls', `top: 20${unit}`).kinds, on('hero-stat', `height: max(48px, 20${unit})`).kinds]).toEqual([unit, [], [], []]);
  }
  for (const unit of ['cqh', 'cqb']) {
    expect([unit, on('tile-inside', `grid-template-rows: 20${unit} 1fr`).kinds, on('tile-controls', `top: 20${unit}`).kinds, on('hero-stat', `height: max(48px, 20${unit})`).kinds]).toEqual([unit, ['value'], ['control'], ['control']]);
    // what is in the outer layer knows both
    expect([unit, on('tile-head', `grid-template-rows: 20${unit} 1fr`).kinds, on('tile-icon', `top: 20${unit}`).kinds, on('tile-inside)::before { content: ""; height: 20' + unit + ' } ::part(chip', 'color: red').kinds]).toEqual([unit, [], [], []]);
  }
});

test('reckoning is for the inside: elsewhere, and in version 1, a sum is as unknown as it was', () => {
  for (const part of ['tile', 'section', 'chip', 'rail-item']) {
    for (const declaration of ['border-radius: calc(50% - 2px)', 'padding: 4cqw', 'font-size: max(1em, 4cqw)']) expect([part, declaration, on(part, declaration).css]).toEqual([part, declaration, '']);
  }
  expect(read('::part(tile-text) { padding: 4cqw }', 'wide', 1).dashboard).toBe('');
  expect(read('::part(tile-name) { font-size: calc(1em + .1em) }', 'wide', 1)).toMatchObject({ dashboard: '', messages: [{ line: 1, kind: 'value', detail: 'font-size' }] });
  // what fits the wide list still goes that way, and frees nothing
  const plain = read('::part(tile-value) { padding: 8px; gap: 4px; border-radius: 50%; font-size: 1.5em }');
  expect([plain.dashboard, plain.free]).toEqual(['mh-app::part(tile-value){padding:8px;gap:4px;border-radius:50%;font-size:1.5em}', NOTHING_FREE]);
});

test('any other value is at most 400 characters long', () => {
  /** 38 sizes in a min(), and one with as many decimals as it takes. */
  const long = (size: number): string => `min(${Array.from({ length: 38 }, () => '10.0001px').join(',')},1.${'1'.repeat(size - 389)}px)`;
  expect([long(400).length, on('tile-icon', `width: ${long(400)}`).kinds]).toEqual([400, []]);
  expect([long(401).length, on('tile-icon', `width: ${long(401)}`).kinds]).toEqual([401, ['value']]);
  const moves = (count: number): string => Array.from({ length: count }, () => 'rotate(1deg)').join(' ');
  expect(on('tile-icon', `transform: ${moves(30)}`).kinds).toEqual([]);
  expect(on('tile-icon', `transform: ${moves(31)}`).kinds).toEqual(['value']);
});

test('deep nesting and long sums are refused quickly instead of running out of stack', () => {
  const started = busyTime();
  for (const value of [`${'calc('.repeat(5000)}1px${')'.repeat(5000)}`, `calc(${'('.repeat(8000)}1px${')'.repeat(8000)})`, `calc(1px${' + 1px'.repeat(8000)})`, `${'min(1px,'.repeat(4000)}1px${')'.repeat(4000)}`, `polygon(${'0 0,'.repeat(9000)}0 0)`]) {
    expect(on('tile-icon', `width: ${value}`).css).toBe('');
    expect(on('tile-icon', `clip-path: ${value}`).css).toBe('');
  }
  expect(busyTime() - started).toBeLessThan(1000);
});

test('three thousand seeded texts of functions, numbers and brackets: nothing but the pieces a value may have comes through', () => {
  let state = 11;
  const random = (): number => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const names = ['transform', 'translate', 'rotate', 'scale', 'filter', 'backdrop-filter', 'clip-path', 'mask-image', 'mask-size', 'width', 'margin', 'font-size', 'grid-template-columns', 'padding'];
  const bits = ['calc(', 'min(', 'max(', 'clamp(', 'rotate(', 'scale(', 'blur(', 'polygon(', 'circle(', 'inset(', 'var(', 'url(', 'drop-shadow(', 'invert(', '(', ')', ')', ')', ' ', ' ', ' + ', ' - ', ' * ', ' / ', ',', '1', '0', '9999', '10px', '-10px', '50%', '900%', '4cqw', '1em', '45deg', '#123456', '--space-16', '--shape-cookie', '--tile-alert-bg', '--x', 'at', 'round', 'none', 'expression(', '"x"', '//x', 'data:', '\\', '/*', '<', 'attr(', 'env('];
  for (let i = 0; i < 3000; i += 1) {
    const text = `::part(${pick(['tile-icon', 'tile-name', 'tile-backdrop', 'tile-inside', 'tile-controls'])}) { ${pick(names)}: ${Array.from({ length: 1 + Math.floor(random() * 12) }, () => pick(bits)).join('')} }`;
    const { dashboard } = read(text);
    expect([text, dashboard]).toEqual([text, expect.not.stringMatching(/expression|attr|env|invert|--tile-alert|--x|\/\/|<|\\|\/\*|9999|900%/)]);
    if (dashboard !== '') expect([text, dashboard]).toEqual([text, expect.stringMatching(/^mh-app::part\([a-z -]+\)\{(-?[a-z]+(-[a-z]+)*:[^:;{}]+;?)+\}(\nmh-app::part\([a-z -]+\)\{(-?[a-z]+(-[a-z]+)*:[^:;{}]+;?)+\})?$/)]);
    const open = [...dashboard].filter((c) => c === '(').length;
    expect([text, open]).toEqual([text, [...dashboard].filter((c) => c === ')').length]);
  }
});
