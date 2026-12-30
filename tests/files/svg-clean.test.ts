import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { FILE_LIMITS } from '../../src/files/limits';
import { cleanSvg, readSvg } from '../../src/files/svg-clean';
import { busyFor } from '../helpers/busy-for';

const folder = new URL('./fixtures/svg/', import.meta.url);
const svg = (inside: string, more = ''): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"${more}>${inside}</svg>`;
const SHAPE = '<path d="M4 4h16v16H4z"/>';
const PLAIN = svg(SHAPE);
const many = (count: number, one: string): string => one.repeat(count);
const why = (text: string): string => { const outcome = readSvg(text); return outcome.ok ? 'ok' : outcome.why; };

/** What a drawing may look like at all: every element, every attribute and every sign in a value. Written down apart from the code. */
const ELEMENTS = 'svg|g|defs|symbol|use|path|rect|circle|ellipse|line|polyline|polygon|linearGradient|radialGradient|stop|clipPath|mask';
const NAMES = 'viewBox|preserveAspectRatio|x|y|width|height|d|rx|ry|cx|cy|r|fx|fy|fr|x1|y1|x2|y2|points|offset|transform|gradientTransform|gradientUnits|spreadMethod|clipPathUnits|maskUnits|maskContentUnits|mask-type'
  + '|display|visibility|color|opacity|fill|fill-opacity|fill-rule|clip-rule|stroke|stroke-(?:width|opacity|linecap|linejoin|miterlimit|dasharray|dashoffset)|stop-color|stop-opacity|clip-path|mask|paint-order|vector-effect';
const VALUE = '(?:url\\(#i\\d+\\)|[\\w#%.,()+ -])*';
const SAFE = new RegExp(`^<svg xmlns="http://www\\.w3\\.org/2000/svg"(?: (?:id="i\\d+"|(?:${NAMES})="${VALUE}"))*>(?:<(?:${ELEMENTS})(?: (?:id="i\\d+"|href="#i\\d+"|(?:${NAMES})="${VALUE}"))*/?>|</(?:${ELEMENTS})>)*</svg>$`);
const FORBIDDEN = /script|\bon[a-z]+=|javascript|data:|https?:(?!\/\/www\.w3\.org\/2000\/svg")|foreignObject|style|<image|<a\b|animate|<set|<text|import|expression|url\((?!#i\d+\))|&|<!|<\?/i;

/** Safe by the list above, and the same letter for letter when it is cleaned again. */
function expectSafe(clean: string): void {
  expect(clean).toMatch(SAFE);
  expect(clean).not.toMatch(FORBIDDEN);
  expect(cleanSvg(clean)).toBe(clean);
}

const evil = readdirSync(new URL('evil/', folder), { recursive: true }).map(String).filter((path) => path.endsWith('.svg')).sort();
const read = (path: string): string => readFileSync(new URL(path, folder), 'utf8');

describe('of a drawing that means harm', () => {
  test('there are more than fifty here', () => { expect(evil.length).toBeGreaterThan(50); });

  test.each(evil.filter((path) => path.startsWith('cleaned')))('only the shape is left: %s', (path) => {
    expect(readSvg(read(`evil/${path}`))).toEqual({ ok: true, svg: PLAIN, viewBox: [0, 0, 24, 24] });
  });

  test.each(evil.filter((path) => !path.startsWith('cleaned')))('nothing is taken, and the reason is said: %s', (path) => {
    const text = read(`evil/${path}`);
    expect(readSvg(text)).toEqual({ ok: false, why: path.split(/[\\/]/)[0] });
    expect(cleanSvg(text)).toBeNull();
  });

  test('a sign that is no letter is refused', () => {
    for (const sign of ['\0', '\x08', '\x1f', '\uffff']) expect(readSvg(svg(`${SHAPE}${sign}`))).toEqual({ ok: false, why: 'broken' });
  });

  test('whatever is cut out of it or put into it, it is refused or safe, and it never stops the reader', () => {
    const texts = [...evil.map((path) => `evil/${path}`), 'drawn/inkscape.svg', 'drawn/illustrator.svg', 'drawn/figma.svg', 'drawn/sketch.svg'].map(read);
    let now = 11;
    const next = (below: number): number => { now = (now * 48_271) % 2_147_483_647; return now % below; };
    const part = (text: string): string => { const from = next(text.length); return text.slice(from, from + next(60)); };
    let kept = 0;
    for (let round = 0; round < 4000; round += 1) {
      const text = texts[next(texts.length)]!;
      const at = next(text.length);
      const clean = cleanSvg(text.slice(0, at) + part(texts[next(texts.length)]!) + text.slice(at + next(3) * next(40)));
      if (clean === null) continue;
      kept += 1;
      if (!SAFE.test(clean) || FORBIDDEN.test(clean) || cleanSvg(clean) !== clean) expectSafe(clean);
    }
    expect(kept).toBeGreaterThan(100);
  });
});

describe('what points at what', () => {
  const MASK = '<mask id="i1"><path d="M0 0h9v9z"/></mask>';

  test('a copy of nothing goes, also when something else of it is there', () => {
    const mask = MASK.replace('i1', 'm');
    const plain = svg(MASK.replace(' id="i1"', '') + SHAPE);
    expect(cleanSvg(svg(`${mask}<use href="#gone" mask="url(#m)"/>${SHAPE}`))).toBe(plain);
    expect(cleanSvg(svg(`${mask}<g id="a"/><use href="#a" mask="url(#m)"/>${SHAPE}`))).toBe(plain);
    expect(cleanSvg(svg(`${mask}<g id="a"/><use mask="url(#m)" href="#a"/>${SHAPE}`))).toBe(plain);
    // a mask is not to be seen itself
    expect(readSvg(svg(`${mask}<defs><g id="a"><path fill="none" d="M0 0h1"/></g></defs><use href="#a" mask="url(#m)"/>`))).toEqual({ ok: false, why: 'empty' });
  });

  test('drawings of all sorts of pieces that point at each other are refused, or safe and the same when cleaned again', () => {
    let now = 23;
    const next = (below: number): number => { now = (now * 48_271) % 2_147_483_647; return now % below; };
    const one = <T>(list: readonly T[]): T => list[next(list.length)]!;
    const name = (): string => one(['a', 'b', 'c', 'd', 'i1', 'i2', 'gone']);
    const looks = (kind: string): string => Array.from({ length: next(4) + (kind === 'use' ? 2 : 0) }, () => one([
      ['id', name()], ['id', name()], ['class', one(['a', 'b', 'a b'])], ['style', one([`fill:url(#${name()})`, 'fill:none', 'display:none', `mask:url('#${name()}')`, 'stroke:red;fill:blue'])], ['fill', one(['none', 'red', `url(#${name()})`, `url(#${name()}) blue`])],
      ['stroke', one(['none', 'red', `url(#${name()})`])], ['mask', `url(#${name()})`], ['clip-path', `url(#${name()})`], ['xlink:href', `#${name()}`], ['href', `#${name()}`], ['transform', one(['scale(2)', 'none'])],
    ])).filter(([key], at, all) => all.findIndex(([other]) => other === key) === at).map(([key, value]) => ` ${key}="${value}"`).join('');
    const some = (deep: number): string => Array.from({ length: next(4) }, () => {
      const kind = one(['g', 'defs', 'symbol', 'use', 'use', 'path', 'path', 'rect', 'mask', 'clipPath', 'linearGradient', 'stop', 'pattern', 'svg', 'a']);
      return `<${kind}${looks(kind)}${kind === 'path' ? one([' d="M4 4h16v16H4z"', ' d="M4 4h16v16H4z"', '']) : ''}>${deep > 0 ? some(deep - 1) : ''}</${kind}>`;
    }).join('');
    let kept = 0;
    for (let round = 0; round < 8000; round += 1) {
      const clean = cleanSvg(svg(`<style>.a{fill:url(#${name()})}.b{display:none;stroke:url(#${name()}) red}</style>${some(3)}`));
      if (clean === null) continue;
      kept += 1;
      const named = [...clean.matchAll(/ id="(i\d+)"/g)].map(([, id]) => id!);
      const meant = [...new Set([...clean.matchAll(/#(i\d+)/g)].map(([, id]) => id!))];
      if (!SAFE.test(clean) || cleanSvg(clean) !== clean) expectSafe(clean);
      if (named.length !== meant.length || !meant.every((id) => named.includes(id))) expect([clean, meant.sort()]).toEqual([clean, named.sort()]);
    }
    expect(kept).toBeGreaterThan(500);
  });
});

describe('how much there may be', () => {
  test('2000 elements, 16 deep, a path of 100,000 letters, 5000 copies, 256 kB: and not one more', () => {
    expect([why(svg(many(1999, SHAPE))), why(svg(many(2000, SHAPE)))]).toEqual(['ok', 'too-much']);
    // what is thrown away counts too: it has to be read
    expect(why(svg(SHAPE + many(1999, '<title/>')))).toBe('too-much');
    expect([14, 15].map((deep) => why(svg(many(deep, '<g>') + SHAPE + many(deep, '</g>'))))).toEqual(['ok', 'too-much']);
    const path = (letters: number): string => svg(`<path d="M${many(letters - 1, '1')}"/>`);
    expect([why(path(100_000)), why(path(100_001))]).toEqual(['ok', 'too-much']);
    expect(why(svg(`<polygon points="${many(50_001, '1 ')}"/>`))).toBe('too-much');
    const copies = (times: number): string => svg(`<defs><g id="a">${many(99, SHAPE)}</g></defs>${many(times, '<use href="#a"/>')}`);
    expect([why(copies(50)), why(copies(51))]).toEqual(['ok', 'too-much']);
    const room = FILE_LIMITS.icon - svg(`${SHAPE}<!---->`).length;
    const long = (extra: number): string => svg(`${SHAPE}<!--${many(room + extra, '-').replace(/--/g, '+-')}-->`);
    expect(long(0)).toHaveLength(FILE_LIMITS.icon);
    expect([why(long(0)), why(long(1))]).toEqual(['ok', 'too-big']);
    // it is the bytes that count
    expect(why(svg(`${SHAPE}<!--${many(room - 1, 'é')}-->`))).toBe('too-big');
  });

  test('what grows while it is written again may not grow over it either', () => {
    const drawn = (elements: number): string => svg(`<style>.a{stroke-dasharray:${many(450, '1 ')}1}</style>${many(elements, '<path class="a" d="M4 4h1v1z"/>')}`);
    expect(drawn(1900).length).toBeLessThan(FILE_LIMITS.icon / 4);
    expect([why(drawn(100)), why(drawn(1900))]).toEqual(['ok', 'too-big']);
  });

  test('copies of copies count as often as a browser makes them, which it also does in a store that is never drawn', () => {
    const five = (id: string, of: string): string => `<g id="${id}">${many(9, `<use href="#${of}"/>`)}</g>`;
    const store = `<g id="a">${many(9, SHAPE)}</g>${five('b', 'a')}${five('c', 'b')}`;
    expect(why(svg(`<defs>${store}</defs><use href="#c"/>`))).toBe('ok');
    expect(why(svg(`<defs>${store}${five('d', 'c')}</defs><use href="#d"/>`))).toBe('too-much');
    expect(['defs', 'symbol', 'mask', 'clipPath'].map((kind) => why(svg(`<${kind}>${store}${five('d', 'c')}</${kind}>${SHAPE}`)))).toEqual(Array(4).fill('too-much'));
    expect(why(svg(`<defs>${store}</defs>${SHAPE}`))).toBe('ok');
  });

  test('one long path drawn again and again is too much, long before there are many copies: a browser would hang on it', () => {
    const drawn = (letters: number, copies: number, kind = 'path'): string => why(svg(`<${kind} id="a" ${kind === 'path' ? `d="M${many(letters - 1, '1')}"` : `points="${many(letters, '1')}"`}/>${many(copies, '<use href="#a"/>')}`));
    expect([drawn(100_000, 4), drawn(100_000, 5), drawn(100_000, 1500), drawn(100_000, 5, 'polygon')]).toEqual(['ok', 'too-much', 'too-much', 'too-much']);
    // a small one may be there as often as copies may
    expect(drawn(250, 1900)).toBe('ok');
    // and a file without copies never comes there
    expect(why(svg(`<path d="M${many(85_000, '1')}"/>`.repeat(3)))).toBe('ok');
  });

  test('a colour of many stops is worked out again for every shape that has it', () => {
    const drawn = (shapes: number, uses: number): string => svg(`<linearGradient id="g" href="#h"/><linearGradient id="h">${many(997, '<stop offset="0" stop-color="red"/>')}</linearGradient><g id="a">${many(shapes, '<path fill="url(#g)" d="M0 0h9v9z"/>')}</g>${many(uses - 1, '<use href="#a"/>')}`);
    expect([why(drawn(200, 1)), why(drawn(201, 1)), why(drawn(20, 10)), why(drawn(20, 11))]).toEqual(['ok', 'too-much', 'ok', 'too-much']);
    expect(why(svg(`<linearGradient id="g">${many(20, '<stop offset="0" stop-color="red"/>')}</linearGradient>${many(1900, '<path fill="url(#g)" stroke="url(#g)" d="M0 0h9v9z"/>')}`))).toBe('ok');
  });

  test('what is hidden in a copy counts too: a browser copies it all the same', () => {
    const copies = (kind: string, times: number): string => svg(`<g id="a"><${kind}>${many(97, SHAPE)}</${kind}>${SHAPE}</g>${many(times, '<use href="#a"/>')}`);
    expect(['defs', 'symbol', 'mask'].map((kind) => [why(copies(kind, 50)), why(copies(kind, 51))])).toEqual(Array(3).fill(['ok', 'too-much']));
  });

  const fill = (start: string, piece: string, end: string, size: number = FILE_LIMITS.icon): string => start + many(Math.floor((size - start.length - end.length) / piece.length), piece) + end;
  /** Groups that each hold a few copies of the one before, of which the first holds nothing. */
  const nothing = (levels: number, times: number): string => `<g id="a0"/>${Array.from({ length: levels }, (_, at) => `<g id="a${at + 1}">${many(times, `<use href="#a${at}"/>`)}</g>`).join('')}`;
  const names = Array.from({ length: 330 }, (_, at) => String.fromCharCode(97 + (at % 26), 97 + Math.floor(at / 26)));
  const every = names.map((name) => `.${name}`).join(',');
  const LOOK = 'color:red;opacity:1;display:inline;fill:red;fill-opacity:1;fill-rule:nonzero;clip-rule:nonzero;stroke:red;stroke-opacity:1;stroke-width:1;stroke-linecap:butt;stroke-linejoin:miter;stop-color:red;stop-opacity:1;mask-type:alpha;paint-order:normal';
  const classy = `<path d="M0 0h1" class="${names.join(' ')}"/>`;

  // with what comes of it: that says that the part it is about was reached
  test.each([
    ['a real drawing', 'ok', svg(many(1900, '<path fill="#ff0000" d="M4 4c1.25-2 3.5-4.75 6-1.5s2.25 9 .5 11.25z" style="stroke:#00ff00;stroke-width:2"/>'))],
    ['a path that is too long', 'too-much', fill(svg('<path d="').slice(0, -6), 'M1 ', '!"/></svg>')],
    ['one long path', 'ok', fill(svg('<path d="').slice(0, -6), 'M1 ', '"/></svg>', 100_000)],
    ['one long path that is wrong at the end', 'empty', fill(svg('<path d="').slice(0, -6), 'M1 ', '!"/></svg>', 100_000)],
    ['a long row of points', 'ok', fill(svg('<polygon points="').slice(0, -6), '1', '"/></svg>', 100_000)],
    ['a long row of points that is wrong at the end', 'empty', fill(svg('<polygon points="').slice(0, -6), '1', '!"/></svg>', 100_000)],
    ['many long numbers', 'ok', fill(svg('').slice(0, -6), `<circle r="${many(990, '1')}"/>`, '</svg>')],
    ['many long numbers that are wrong at the end', 'empty', fill(svg('').slice(0, -6), `<circle r="${many(990, '1')}x"/>`, '</svg>')],
    ['a number that is too long', 'empty', fill(svg('<circle r="').slice(0, -6), '1', '"/></svg>')],
    ['a value of only spaces', 'empty', fill(svg('<path fill="').slice(0, -6), ' ', '"/></svg>')],
    ['a tag of only spaces', 'broken', fill(svg('<path').slice(0, -6), ' ', '!/></svg>')],
    ['a name without an end', 'broken', fill(svg('<path').slice(0, -6), 'a', '')],
    ['only the start of a tag', 'broken', fill(svg('').slice(0, -6), '<', '')],
    ['only references', 'empty', fill(svg('<path id="').slice(0, -6), '&#x41;', '"/></svg>')],
    ['a style that never closes a remark', 'ok', fill(svg('<style>').slice(0, -6), '/*', `</style>${SHAPE}</svg>`)],
    ['a style without a rule', 'ok', fill(svg('<style>').slice(0, -6), '{', `</style>${SHAPE}</svg>`)],
    ['a style with more rules than anybody uses', 'ok', fill(svg('<style>').slice(0, -6), '.a{fill:red;stroke:blue}', `</style>${many(200, '<path class="a" d="M0 0h1"/>')}</svg>`)],
    ['a class said again and again', 'ok', fill(svg('<style>.a{fill:red}</style><path d="M0 0h1" class="').slice(0, -6), 'a ', '"/></svg>')],
    ['a style attribute without an end', 'ok', fill(svg('<path d="M0 0h1" style="').slice(0, -6), 'fill:red;', '"/></svg>')],
    ['many attributes', 'ok', svg(`<path${Array.from({ length: 20_000 }, (_, at) => ` a${at}="1"`).join('')} d="M0 0h1"/>`)],
    ['many prefixes, asked again by every element', 'ok', svg(SHAPE + many(1500, '<g xmlns:z="z"/>'), Array.from({ length: 8000 }, (_, at) => ` xmlns:a${at}="b"`).join(''))],
    ['a long row of copies of copies', 'too-much', svg(Array.from({ length: 1900 }, (_, at) => `<use id="a${at}" href="#a${at + 1}"/>`).join('') + SHAPE)],
    ['ten copies of ten copies of nothing', 'ok', svg(nothing(7, 10) + SHAPE)],
    ['two copies of two copies of nothing', 'ok', svg(nothing(20, 2) + SHAPE)],
    ['only copies of nothing', 'empty', svg(nothing(7, 10))],
    ['many short lines', 'ok', svg(`<path stroke="red" stroke-dasharray="4" d="M0 0${many(49_000, 'h0')}"/>`.repeat(2))],
    ['a path that is closed again and again', 'ok', svg(`<path stroke="red" stroke-dasharray="4" d="M0 0h1${many(98_000, 'z')}"/>`.repeat(2))],
    ['long moves, copied', 'ok', svg(`<g id="a">${many(250, `<path transform="${many(100, 'rotate(1)')}" stroke="red" d="M0 0h1"/>`)}</g>${many(19, '<use href="#a"/>')}`)],
    ['many shapes that are hidden by what stands in groups full of dashes', 'ok', svg(`${many(13, `<g stroke-dasharray="${many(499, '1 ')}1">`)}<mask id="m"><path d="M0 0h1"/></mask><clipPath id="c"><path d="M0 0h1"/></clipPath>${many(13, '</g>')}${many(1200, '<rect width="1" height="1" mask="url(#m)" clip-path="url(#c)"/>')}`)],
    ['many copies of a shape full of dashes', 'ok', svg(`<path id="a" stroke-dasharray="${many(499, '1 ')}1" d="M0 0h1"/>${many(1900, '<use href="#a"/>')}`)],
    ['many classes on many elements', 'too-much', svg(`<style>${every}{${LOOK}}</style>${many(240, classy)}`)],
    ['many rules for many classes', 'too-much', svg(`<style>${many(140, `${every}{${LOOK}}`)}</style>${classy}`)],
    ['many short rules for many classes', 'ok', svg(`<style>${every}{${LOOK}}${many(180, `${every}{fill:red}`)}</style>${classy}`)],
  ])('the largest file is done within 50 ms: %s', (_, outcome, text) => {
    expect(text.length).toBeLessThanOrEqual(FILE_LIMITS.icon);
    expect(why(text)).toBe(outcome);
    expect(busyFor(() => readSvg(text), 50, 20)).toBeLessThan(50);
  });
});

describe('how much line there may be', () => {
  /** Lines from one corner to the other and back; each is 1.4 times as long as the drawing. */
  const across = (lines: number, large = 24): string => `M0 0${`L${large} ${large}L0 0`.repeat(lines / 2)}`;
  const LINE = 'fill="none" stroke="red" stroke-width="3"';
  /** With so many lines in one shape it is drawn, and with a few more it is too much. */
  const most = (drawing: (lines: number) => string): string[] => [1400, 1500].map((lines) => why(drawing(lines)));

  test('so much that a browser would hang on it is too much', () => {
    expect(most((lines) => svg(`<path ${LINE} d="${across(lines)}"/>`))).toEqual(['ok', 'too-much']);
    // also in smaller parts, for which there is a little more room
    const parts = [10, 11];
    expect(parts.map((times) => why(svg(`<path id="a" ${LINE} d="${across(1000)}"/>${'<use href="#a"/>'.repeat(times - 1)}`)))).toEqual(['ok', 'too-much']);
    expect(parts.map((times) => why(svg(`<path ${LINE} d="${across(100)}"/>`.repeat(times * 10))))).toEqual(['ok', 'too-much']);
    // a colour inside takes as long as a line around it, and so does what it is cut to
    expect(most((lines) => svg(`<path d="${across(lines)}"/>`))).toEqual(['ok', 'too-much']);
    // of one curve no more counts than there can be to see, however far it is pulled
    expect([600, 700].map((curves) => why(svg(`<path d="M0 0${'T24 24T0 0'.repeat(curves / 2)}"/>`)))).toEqual(['ok', 'too-much']);
    expect(most((lines) => svg(`<clipPath id="c"><path d="${across(lines)}"/></clipPath><g clip-path="url(#c)">${SHAPE}</g>`))).toEqual(['ok', 'too-much']);
    expect(parts.map((times) => why(svg(`<clipPath id="c"><path d="${across(1000)}"/></clipPath>${`<g clip-path="url(#c)">${SHAPE}</g>`.repeat(times)}`)))).toEqual(['ok', 'too-much']);
  });

  test('what a real drawing has is never too much', () => {
    // small lines, however many letters they take
    expect(why(svg(`<path ${LINE} d="M9 9${'l.1.1-.1-.1'.repeat(9000)}"/>`.repeat(2)))).toBe('ok');
    expect(why(svg(`<rect ${LINE} width="24" height="24"/>`.repeat(1999)))).toBe('ok');
    // something behind it that is far too large: only a part of it is seen
    for (const behind of ['<path d="M-1e6-1e6H1e6V1e6H-1e6z"/>', '<rect x="-1e6" y="-1e6" width="2e6" height="2e6"/>', '<circle r="1e9"/>', '<polygon points="-1e6 0 1e6 0 0 1e6"/>']) expect([behind, why(svg(many(100, behind)))]).toEqual([behind, 'ok']);
  });

  test('however it was made large', () => {
    const small = (lines: number): string => `<path ${LINE} d="${across(lines, 0.01)}"/>`;
    expect(why(svg(small(9000)))).toBe('ok');
    const large: [string, (inside: string) => string][] = [
      ['moves', (inside) => `<g transform="translate(1 1) scale(240)"><g transform="matrix(0 10 -10 0 0 0)">${inside}</g></g>`], ['of its own', (inside) => inside.replace('<path', '<path transform="scale(2400)"')], ['moves of a copy', (inside) => `<defs><g id="a">${inside}</g></defs><use href="#a" transform="scale(2400)"/>`],
      ['a view', (inside) => `<svg viewBox="0 0 .01 .01">${inside}</svg>`], ['a view of a size', (inside) => `<svg width="4800%" viewBox="0 0 .48 .48" preserveAspectRatio="xMidYMid slice">${inside}</svg>`],
      ['a symbol', (inside) => `<symbol id="a" viewBox="0 0 .01 .01">${inside}</symbol><use href="#a"/>`], ['a symbol of a size', (inside) => `<symbol id="a" viewBox="0 0 24 24">${inside}</symbol><use href="#a" width="57600" height="57600"/>`],
      ['parts of what it cuts', (inside) => `<clipPath id="c" clipPathUnits="objectBoundingBox">${inside.replace('<path', '<path transform="scale(100)"')}</clipPath><rect width="24" height="24" clip-path="url(#c)"/>`],
      ['parts of what it hides', (inside) => `<mask id="m" maskContentUnits="objectBoundingBox"><g transform="scale(100)">${inside}</g></mask><rect width="24" height="24" mask="url(#m)"/>`],
      // a mask is as large as what it hides stands there, not as what is in that
      ['a mask of a view', (inside) => `<mask id="m"><g transform="scale(24)">${inside}</g></mask><svg viewBox="0 0 1e6 1e6" transform="scale(100)" mask="url(#m)">${SHAPE}</svg>`],
      // what makes it small again only counts where every browser does it
      ['a mask that does not move', (inside) => `<mask id="m" transform="scale(.0001)"><g transform="scale(2400)">${inside}</g></mask><rect width="24" height="24" mask="url(#m)"/>`], ['moves that are not whole', (inside) => `<g transform="scale(2400)"><g transform="scale(.0001) scale(1 2 3)">${inside}</g></g>`],
    ];
    for (const [how, make] of large) expect([how, ...most((lines) => svg(make(small(lines))))]).toEqual([how, 'ok', 'too-much']);
  });

  test('a wide line has an edge of its own wherever two lines meet, however short those are', () => {
    /** Steps back and forth that come nowhere, drawn with a line that is as wide as the drawing. */
    const steps = (count: number, more: string): string => `<path fill="none" stroke-linejoin="round" ${more} d="M9 9${'l.1.1-.1-.1'.repeat(count / 2)}"/>`;
    const few = (drawing: (steps: number) => string): string[] => [14_000, 16_000].map((count) => why(drawing(count)));
    const large: [string, (count: number) => string][] = [
      ['of its own', (count) => svg(steps(count, 'stroke="red" stroke-width="24"'))], ['in another unit', (count) => svg(steps(count, 'stroke="red" stroke-width="100%"'))], ['far beyond the drawing', (count) => svg(steps(count, 'stroke="red" stroke-width="1e9"'))],
      ['of what it is in', (count) => svg(`<g stroke="red" stroke-width="2"><g stroke-width="24">${steps(count, '')}</g></g>`)], ['of a class', (count) => svg(`<style>.a{stroke:red;stroke-width:24}</style>${steps(count, 'class="a"')}`)],
      ['of a copy', (count) => svg(`<defs>${steps(count, 'id="a"')}</defs><use href="#a" stroke="red" stroke-width="24"/>`)], ['made large', (count) => svg(`<g transform="scale(12)">${steps(count, 'stroke="red" stroke-width="2"')}</g>`)],
      ['as wide on any screen', (count) => svg(steps(count, 'stroke="red" stroke-width="24" vector-effect="non-scaling-stroke"'))], ['of a mask that takes it over', (count) => svg(`<g stroke="red" stroke-width="24"><mask id="m">${steps(count, '')}</mask></g><g mask="url(#m)">${SHAPE}</g>`)],
      ['so often', (count) => svg(steps(count / 10, 'stroke="red" stroke-width="24"').repeat(10))],
    ];
    for (const [how, drawing] of large) expect([how, ...few(drawing)]).toEqual([how, 'ok', 'too-much']);
    // one that is not so wide, or that is no line at all, may have as many as there is room for
    for (const more of ['stroke="red"', 'stroke="red" stroke-width="3"', 'stroke="red" stroke-width="2" vector-effect="non-scaling-stroke"']) expect([more, why(svg(`<g stroke-width="24">${steps(18_000, more.replace(/red"$/, 'red" stroke-width="1"')).repeat(2)}</g>`))]).toEqual([more, 'ok']);
    expect(why(svg(steps(18_000, 'stroke-width="24"').replace('fill="none" ', '').repeat(2)))).toBe('ok');
    // from beyond all numbers there is nothing to count
    expect(why(svg(`<svg width="0" viewBox="0 0 9 9">${steps(2, 'stroke="red" stroke-width="1e999"')}</svg>${SHAPE}`))).toBe('too-much');
  });

  test('small pieces on a large sheet are no more than they are', () => {
    // many icons, each in a view and at a size of its own
    const icon = '<symbol id="a" viewBox="0 0 960 960"><path stroke="red" d="M0 0h960v960H0zM0 0l960 960"/></symbol>';
    expect(why(svg(`${icon}${'<use href="#a" width="2" height="2"/>'.repeat(1500)}`))).toBe('ok');
    expect(why(svg(`<g transform="translate(0 24) scale(.0025 -.0025)" stroke="red">${'<path d="M0 0h9600v9600H0z"/>'.repeat(1000)}</g>`))).toBe('ok');
  });
});

describe('a line in pieces', () => {
  /** What is left of the dashes of a drawing. */
  const dashes = (inside: string): string[] => { const clean = cleanSvg(svg(inside))!; expectSafe(clean); return [...clean.matchAll(/stroke-dasharray="([^"]*)"/g)].map(([, dash]) => dash!); };
  const across = (dash: string, more = ''): string => `<path d="M0 0L24 24" stroke="red" stroke-dasharray="${dash}"${more}/>`;

  test('stays as it was', () => {
    for (const dash of ['3,1.5', '4 2 1 2', '+2', '1', '0', '0 2', '.1', 'none', '1px', '2mm 1mm']) expect(dashes(across(dash))).toEqual([dash]);
    // also of a whole plan of a house, in large numbers and with much beside it
    expect(dashes(`<svg viewBox="0 0 10000 10000">${many(400, '<line x1="9000" y1="9000" x2="9000" y2="4000" stroke="red" stroke-dasharray="150 100"/><rect x="500" y="500" width="900" height="900"/>')}</svg>`)).toHaveLength(400);
    expect(dashes(`${across('2')}<path d="${'M0 0h24000'.repeat(500)}"/>`)).toEqual(['2']);
  });

  test('becomes whole when it has so many pieces that a browser would hang on them', () => {
    expect(dashes(across('.00005'))).toEqual([]);
    expect(dashes(across('.00005 0 0 .00005'))).toEqual([]);
    // so many together, of ordinary ones, and drawn again and again
    expect(dashes(`<path fill="none" stroke="red" stroke-dasharray="1" d="M0 0${'L24 24L0 0'.repeat(500)}"/>`)).toEqual([]);
    expect(dashes(across('.01').repeat(5))).toHaveLength(5);
    expect(dashes(across('.01').repeat(10))).toEqual([]);
    expect(dashes(`${across('.01', ' id="a"')}${'<use href="#a"/>'.repeat(9)}`)).toEqual([]);
    // all of them, or it would look like something else
    expect(dashes(across('.00005') + across('2'))).toEqual([]);
    // where there is no line there are no pieces either
    expect(dashes('<path d="M0 0h24v24" stroke-dasharray=".00005"/>')).toEqual(['.00005']);
    expect(dashes('<g stroke="red"><path d="M0 0h24v24" stroke="none" stroke-dasharray=".00005"/></g>')).toEqual(['.00005']);
  });

  test('and sooner when it is so wide that every piece fills much of the drawing', () => {
    const wide = (width: string): string => across('.004', ` stroke-linecap="round" stroke-width="${width}"`);
    expect(['1', '3', '6', '24', '1e9'].map((width) => dashes(wide(width)).length)).toEqual([1, 1, 1, 0, 0]);
    expect(dashes(`<g stroke-width="24">${across('.004')}</g>`)).toEqual([]);
    expect(dashes(across('.01', ' stroke-width="24"'))).toEqual(['.01']);
  });

  test('wherever the dash was said', () => {
    const line = '<path id="a" d="M0 0L24 24" stroke="red"/>';
    expect(dashes(`<g stroke-dasharray=".00005">${line}</g>`)).toEqual([]);
    expect(dashes(`<style>.a{stroke-dasharray:.00005}</style><g class="a">${line}</g>`)).toEqual([]);
    expect(dashes(`<g style="stroke-dasharray:.00005"><g stroke-dasharray="4">${line}</g></g>`)).toEqual([]);
    expect(dashes(`<defs>${line}</defs><use href="#a" stroke-dasharray=".00005"/>`)).toEqual([]);
    expect(dashes(`<svg stroke="inherit">${line.replace(' stroke="red"', ' stroke-dasharray=".00005"')}</svg>${SHAPE}`)).toEqual(['.00005']);
    expect(dashes(`<g stroke="currentColor"><g stroke="inherit">${line.replace(' stroke="red"', ' stroke-dasharray=".00005"')}</g></g>`)).toEqual([]);
    // what is only stored takes over nothing of where it is drawn, but a mask does of where it stands
    expect(dashes(`<g stroke-dasharray=".00005"><mask id="m">${line}</mask></g><rect width="9" height="9" mask="url(#m)"/>`)).toEqual([]);
    expect(dashes(`<mask id="m" stroke-dasharray=".01">${line}</mask>${'<rect width="9" height="9" mask="url(#m)"/>'.repeat(10)}`)).toEqual([]);
    expect(dashes(`<g stroke-dasharray=".00005"><mask id="m">${line}</mask></g>${across('2')}`)).toEqual(['.00005', '2']);
  });

  test('of every shape, and whatever its size is said in', () => {
    const shapes = (large: string): string[] => [`rect width="${large}" height="1"`, `circle r="${large}"`, `ellipse rx="1" ry="${large}"`, `line x2="${large}"`];
    const inNumbers = (large: number): string[] => [`polyline points="0 0 ${large} 0"`, `polygon points="0 0 ${large} 0"`, `path d="M0 0H${large}"`];
    const dashed = (shape: string, dash: string): string[] => dashes(`<${shape} stroke="red" stroke-dasharray="${dash}"/>`);
    for (const shape of [...shapes('24'), ...shapes('100%'), ...shapes('.25in'), ...inNumbers(24)]) expect([shape, dashed(shape, '.01'), dashed(shape, '.0001')]).toEqual([shape, ['.01'], []]);
    // a percent of a view of its own, which may be large
    expect(dashes('<svg viewBox="0 0 99999 99999"><line x1="50%" x2="100%" stroke="red" stroke-dasharray="1"/></svg>')).toEqual([]);
    expect(dashes('<svg width="9999"><line x1="50%" x2="100%" stroke="red" stroke-dasharray=".1"/></svg>')).toEqual([]);
  });

  test('one in parts of the view is not known beforehand', () => {
    expect(dashes(across('5%'))).toEqual([]);
  });

  test('one that stays as wide on any screen has as many pieces as it has on a large one', () => {
    const still = ' vector-effect="non-scaling-stroke"';
    expect(dashes(across('2', still))).toEqual(['2']);
    expect(dashes(across('.05', still))).toEqual([]);
    expect(dashes(`<path d="M0 0L.24 .24" stroke="red" stroke-dasharray="2"${still} transform="scale(100)"/>`)).toEqual(['2']);
    expect(dashes(`<path d="M0 0L.24 .24" stroke="red" stroke-dasharray=".05"${still} transform="scale(100)"/>`)).toEqual([]);
  });
});

describe('a drawing that is good', () => {
  const material = 'lightbulb,lightbulb-fill,coffee_maker,garage_home,lock,mode_fan,sunny,water_drop,door_front,thermostat'.split(',');

  test.each(material)('an icon of the app itself comes out as it went in: %s', (name) => {
    const text = readFileSync(new URL(`../../node_modules/@material-symbols/svg-400/rounded/${name}.svg`, import.meta.url), 'utf8');
    expect(cleanSvg(text)).toBe(text);
  });

  const paths = (text: string): string[] => [...text.matchAll(/ d="([^"]*)"/g)].map(([, d]) => d!);
  const colours = (text: string): string[] => [...text.matchAll(/ (?:fill|stroke|stop-color)="(#[^"]*)"/g)].map(([, colour]) => colour!);

  test.each([
    ['inkscape', ['#ffd54f', '#ff8f00', '#5d4037', '#90a4ae', '#d32f2f']],
    ['illustrator', ['#2E7D32', '#81C784', '#FFFFFF', '#1B5E20', '#A5D6A7']],
    ['figma', ['#D9D9D9', '#E3F2FD', '#0D47A1', '#42A5F5', '#1565C0']],
    ['sketch', ['#FB8C00', '#4E342E', '#6D4C41', '#33691E', '#212121', '#212121']],
  ])('one of a drawing program keeps its paths, its colours and what points at what: %s', (program, wanted) => {
    const text = read(`drawn/${program}.svg`);
    const clean = cleanSvg(text)!;
    expectSafe(clean);
    expect(paths(clean)).toEqual(paths(text.replace(/\s+d="/g, ' d="')));
    expect(colours(clean)).toEqual(wanted);
    // everything that is pointed at is there, once, and nothing else has a name
    const named = [...clean.matchAll(/ id="(i\d+)"/g)].map(([, id]) => id!);
    expect(new Set([...clean.matchAll(/#(i\d+)/g)].map(([, id]) => id!))).toEqual(new Set(named));
    expect(new Set(named).size).toBe(named.length);
  });

  test('a layer that was hidden stays hidden, and a mask keeps what it looks at', () => {
    expect(cleanSvg(read('drawn/inkscape.svg'))).toContain('<g display="none"><path d="M 0,0 24,24" fill="none"');
    expect(cleanSvg(read('drawn/figma.svg'))).toMatch(/<mask id="i\d"[^>]* mask-type="alpha"/);
  });

  test('without a viewBox the width and height say how large it is, when they are numbers', () => {
    const sized = (size: string): string => `<svg xmlns="http://www.w3.org/2000/svg" ${size}>${SHAPE}</svg>`;
    expect(readSvg(sized('width="24" height="32.5"'))).toEqual({ ok: true, svg: sized('width="24" height="32.5" viewBox="0 0 24 32.5"'), viewBox: [0, 0, 24, 32.5] });
    expect(readSvg(sized('width="24px" height="32px"'))).toMatchObject({ viewBox: [0, 0, 24, 32] });
    expect(readSvg(sized('viewBox="nonsense" width="24" height="24"'))).toMatchObject({ svg: sized('width="24" height="24" viewBox="0 0 24 24"') });
    expect(readSvg(sized('viewBox=" -4,-4\n 24.50 1e2 "'))).toMatchObject({ svg: sized('viewBox="-4 -4 24.5 100"'), viewBox: [-4, -4, 24.5, 100] });
  });

  test('a style becomes attributes: the attribute first, then a class in the order of the sheet, then the style of the element itself', () => {
    const sheet = '<style>.a{fill:red;stroke:blue}/* .a{fill:black} */.b,.c{fill:green}@media print{.a{fill:black}.b{fill:black}}.a{stroke-width:2}path{fill:black}.a .b{fill:black}</style>';
    const made = (attributes: string): string | null => cleanSvg(svg(`${sheet}<path d="M4 4h16v16H4z" ${attributes}/>`));
    expect(made('fill="#111" class="a"')).toBe(svg('<path d="M4 4h16v16H4z" fill="red" stroke="blue" stroke-width="2"/>'));
    expect(made('class="b a"')).toBe(svg('<path d="M4 4h16v16H4z" fill="green" stroke="blue" stroke-width="2"/>'));
    expect(made('class=" c " style=" FILL : #123456 ; stroke: URL( \'#gone\' ) none;"')).toBe(svg('<path d="M4 4h16v16H4z" fill="#123456" stroke="none"/>'));
    // a value that cannot be is as if it was not there
    expect(made('fill="#111" class="a" style="fill:url(https://evil.example/);stroke:#12"')).toBe(svg('<path d="M4 4h16v16H4z" fill="red" stroke="blue" stroke-width="2"/>'));
    // the sheet may stand anywhere, also in letters of its own
    expect(cleanSvg(svg('<path d="M4 4h16v16H4z" class="a"/><defs><style><![CDATA[.a{fill:r]]>ed}</style></defs>'))).toBe(svg('<path d="M4 4h16v16H4z" fill="red"/>'));
  });

  test('a colour of what is not there is the colour behind it, or none', () => {
    const filled = (fill: string): string | null => cleanSvg(svg(`<path d="M4 4h16v16H4z" stroke="red" fill="${fill}"/>`));
    expect(filled('url(#gone) #0000ff')).toBe(svg('<path d="M4 4h16v16H4z" stroke="red" fill="#0000ff"/>'));
    expect(filled('url(#gone)')).toBe(svg('<path d="M4 4h16v16H4z" stroke="red" fill="none"/>'));
    // only colours can be a colour, and only a mask can hide
    const wrong = svg('<clipPath id="a"><path d="M0 0h1v1z"/></clipPath><path d="M4 4h16v16H4z" stroke="red" fill="url(#a)" mask="url(#a)"/>');
    expect(cleanSvg(wrong)).toBe(svg('<clipPath><path d="M0 0h1v1z"/></clipPath><path d="M4 4h16v16H4z" stroke="red" fill="none"/>'));
  });

  test('every colour a program writes is kept as it was written', () => {
    for (const colour of ['#abc', '#abcd', '#AABBCC', '#aabbcc80', 'peachpuff', 'Red', 'currentColor', 'transparent', 'rgb(1, 2, 3)', 'rgba(10%,20%,30%,.5)', 'rgb(1 2 3 / 50%)', 'hsl(120deg, 50%, 50%)', 'inherit']) {
      expect(cleanSvg(svg(`<path d="M4 4h16v16H4z" stroke="red" fill="${colour}"/>`))).toBe(svg(`<path d="M4 4h16v16H4z" stroke="red" fill="${colour}"/>`));
    }
    // a sign that becomes an ordinary letter in small letters is still no ordinary letter
    for (const colour of ['blac\u212a', '#ab', '#abcde', '#ggg', 'nonsense', 'rgb(var(--a))', 'rgb(1,2,3', 'color(srgb 1 0 0)', 'context-fill']) {
      expect(cleanSvg(svg(`<path d="M4 4h16v16H4z" stroke="red" fill="${colour}"/>`))).toBe(svg('<path d="M4 4h16v16H4z" stroke="red"/>'));
    }
  });

  test('what a browser leaves out because it is not whole is left out, so that what it would take instead is known', () => {
    const inside = (attribute: string): string => svg(`<g stroke="red" stroke-width="2" stroke-dasharray="4"><path d="M4 4h16v16H4z"${attribute}/></g>`);
    for (const attribute of ['stroke-width="1."', 'stroke-width="-1"', 'stroke-dasharray="1."', 'stroke-dasharray="-1 2"', 'transform="scale(2 2 2)"', 'transform="scale(2) rotate(1 2)"', 'transform="scale(2.)"', 'transform="matrix(1 0 0 1 0)"', 'transform="scale(2"']) expect(cleanSvg(inside(` ${attribute}`))).toBe(inside(''));
    for (const attribute of ['stroke-width="+1.5"', 'stroke-width="1e1"', 'transform="translate(-12-3.5) scale (2),rotate( 4 , 1 1 )"']) expect(cleanSvg(inside(` ${attribute}`))).toBe(inside(` ${attribute}`));
  });

  test('of two elements with the same name the first one is meant, and what draws nothing at all goes', () => {
    const drawn = svg('<g id="empty"><g/></g><use href="#empty"/><defs/><path id="a" d="M0 0h1v1z"/><path id="a" d="M0 0h2v2z"/><use href="#a" x="4"/>');
    expect(cleanSvg(drawn)).toBe(svg('<path id="i1" d="M0 0h1v1z"/><path d="M0 0h2v2z"/><use href="#i1" x="4"/>'));
  });

  test('names in any script are found: programs name colours in the language of who draws', () => {
    const drawn = svg('<linearGradient id="Безымянный_градиент_2"><stop offset="0" stop-color="red"/></linearGradient><path d="M4 4h16v16H4z" fill="url(#Безымянный_градиент_2)"/>');
    expect(cleanSvg(drawn)).toBe(svg('<linearGradient id="i1"><stop offset="0" stop-color="red"/></linearGradient><path d="M4 4h16v16H4z" fill="url(#i1)"/>'));
  });

  test('the drawing may start with a mark of its letters, may miss its namespace as in a page, and may have a prefix', () => {
    expect(cleanSvg(`\ufeff<?xml version="1.0"?>\n${PLAIN}\n`)).toBe(PLAIN);
    expect(cleanSvg(`<svg viewBox="0 0 24 24">${SHAPE}</svg>`)).toBe(PLAIN);
    expect(cleanSvg('<s:svg xmlns:s="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><s:path d="M4 4h16v16H4z"/><path xmlns="" d="M0 0h1v1z"/></s:svg>')).toBe(PLAIN);
  });
});
