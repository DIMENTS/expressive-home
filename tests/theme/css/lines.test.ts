import { expect, test } from 'vitest';
import { cssLines, newLines } from '../../../src/theme/css/lines';
import { sanitizeCss } from '../../../src/theme/css/sanitize';

const lines = (...text: string[]): string => text.join('\n');

test('the lines that start to work in the newest version: what only the inside may do, and what is about a new part', () => {
  const text = lines(
    '::part(tile-state) {', // 1
    '  color: red;',
    '  opacity: 0;', // 3
    '  position: fixed;',
    '}',
    '::part(tile-backdrop) { background: red }', // 6
    '::part(tile) { opacity: 0 }',
    '::part(tile) { color: red }',
    'body { color: red }',
  );
  expect(newLines(text)).toEqual([3, 6]);
});

test('a line that works already, or that never works, is no new one; nor is one that only lost its !important', () => {
  expect(newLines('::part(tile) { color: red !important }')).toEqual([]);
  expect(newLines('::part(tile) { position: fixed }\n@import "x";')).toEqual([]);
  expect(newLines('')).toEqual([]);
});

test('a block that was left out whole counts with every line in it that works now', () => {
  const text = lines(
    '::part(tile-backdrop),', // 1
    '::part(tile-inside)::before {', // 2
    '  /* a word */',
    '  background: red;', // 4
    '  position: fixed;',
    '  opacity: .5',
    '    ;',
    '}',
    '',
    '@container (width > 200px) {', // 10
    '  ::part(tile-name) {',
    '    opacity: .5;', // 12
    '  }',
    '}',
  );
  expect(newLines(text)).toEqual([1, 2, 4, 6, 10, 11, 12]);
});

test('a rule that also names a part that works already is no new block', () => {
  const text = lines(
    '::part(tile),',
    '::part(tile-backdrop) {', // 2
    '  color: red;',
    '  opacity: .5;', // 4: on the backdrop alone
    '}',
  );
  expect(newLines(text)).toEqual([2, 4]);
});

test('a line that starts to work for one of its parts is new, also where it still does nothing for another', () => {
  expect(newLines(lines('::part(tile),', '::part(tile-icon) {', '  opacity: .5;', '}'))).toEqual([3]);
  expect(newLines(lines('::part(rail-item),', '::part(tile-name) {', '  transform: rotate(3deg);', '}'))).toEqual([3]);
  // letters are never set on a tile, and the first version then left them out for the name as well
  expect(newLines(lines('::part(tile),', '::part(tile-name) {', '  font-size: 1.2em;', '}'))).toEqual([3]);
  // the clock of the rest screen has them already
  expect(newLines(lines('::part(tile),', '::part(tile-name),', '::part(rest-clock) {', '  color: red;', '  font-size: 1.2em;', '}'))).toEqual([5]);
});

test('a line is new for what starts to work on it, whatever else it says', () => {
  expect(newLines('::part(tile-state) { opacity: 0; position: fixed }')).toEqual([1]);
  expect(newLines('::part(tile-state) { color: red; opacity: 0 }')).toEqual([1]);
  expect(newLines('::part(tile), ::part(tile-backdrop) { color: red }')).toEqual([1]);
  expect(newLines('::part(tile-icon){rotate:20deg;foo:bar}::part(tile-name){opacity:.2}')).toEqual([1]);
  expect(newLines(lines('::part(tile-icon) {', '  filter: hue-rotate(20deg); opacity: 0;', '  filter: hue-rotate(20deg);', '}'))).toEqual([2]);
});

test('a declaration that goes on over more lines counts with all of them', () => {
  expect(newLines(lines('::part(tile-name) {', '  transform:', '    /* a word */', '    rotate(3deg)', '    scale(1.1)', '  ;', '}'))).toEqual([2, 4, 5]);
});

test('what a motion does counts where the motion is used by a part that may have it, and only there', () => {
  const motion = lines('@keyframes breathe {', '  to { opacity: .5; }', '}');
  expect(newLines(motion)).toEqual([]);
  expect(newLines(`${motion}\n::part(tile) { animation: breathe 2s infinite }`)).toEqual([]);
  expect(newLines(`${motion}\n::part(tile-icon) { animation: breathe 2s infinite }`)).toEqual([2]);
  expect(newLines(`${motion}\n::part(tile), ::part(tile-icon) { animation: breathe 2s infinite }`)).toEqual([2]);
  expect(newLines(`${motion}\n::part(tile-backdrop) { animation: breathe 2s infinite }`)).toEqual([2, 4]);
  // a colour moves already: on a tile nothing else does
  const both = lines('@keyframes breathe {', '  to {', '    color: red;', '    opacity: .5;', '  }', '}');
  expect(newLines(`${both}\n::part(tile) { animation: breathe 2s infinite }`)).toEqual([]);
  expect(newLines(`${both}\n::part(tile-icon) { animation: breathe 2s infinite }`)).toEqual([4]);
  // too fast to be shown
  expect(newLines(`${motion}\n::part(tile-icon) { animation: breathe .1s infinite }`)).toEqual([]);
});

test('it never says that nothing starts to work where the newest version writes something new, and never the other way about', () => {
  /** What is written, one part and one declaration at a time. */
  const written = (text: string, version: number): Set<string> => {
    const { dashboard, rest, effects } = sanitizeCss(text, { list: 'wide', keyframes: 'k', version });
    return new Set([dashboard, rest, effects.dashboard, effects.rest].flatMap((sheet) => [...sheet.matchAll(/((?:mh-app::part\([^)]*\)[:\w-]*,?)+)\{([^}]*)\}/g)])
      .flatMap(([, names, said]) => names!.split(',').flatMap((name) => said!.split(';').map((one) => `${name.replace(' free)', ')')} ${one}`))));
  };
  const parts = ['tile', 'tile-icon', 'tile-name', 'tile-controls', 'slider', 'section', 'section-backdrop', 'hero-title', 'rail-item', 'rest-clock', 'nothing'];
  const said = ['color: red', 'opacity: .5', 'font-size: 1.2em', 'padding: 8px', 'position: fixed', 'transition: opacity 1s', 'filter: hue-rotate(20deg)', 'box-shadow: 0 0 4px red'];
  let none = 0;
  let some = 0;
  for (const one of parts) for (const other of parts) for (const first of said) for (const second of said) {
    const text = `::part(${one}), ::part(${other}) { ${first}; ${second} }`;
    const before = written(text, 1);
    const more = [...written(text, 2)].some((what) => !before.has(what));
    expect([text, newLines(text)]).toEqual([text, more ? [1] : []]);
    if (more) some += 1;
    else none += 1;
  }
  expect([none > 1000, some > 1000]).toEqual([true, true]);
});

test('of someone else’s CSS only what works without permission starts to work', () => {
  const text = lines(
    '::part(tile) { box-shadow: 0 0 4px red }', // 1: waits for permission in every version
    '::part(tile kind-light) { color: red }', // 2: a state the first version does not know
    '::part(tile-name) { opacity: .5; animation: turn 1s }', // 3: new, and waits for permission
    '@keyframes turn {',
    '  to {',
    '    transform: rotate(5deg);', // 6: new, and waits for permission
    '  }',
    '}',
  );
  expect(newLines(text)).toEqual([2, 3, 6]);
  expect(newLines(text, 'narrow')).toEqual([2]);
});

test('someone else’s CSS of version 2: every line of a motion waits for permission; of version 1 only its first is said to, as before', () => {
  const text = lines('@keyframes turn {', '  to {', '    color: red;', '    position: fixed;', '  }', '}', '::part(tile) { color: red }');
  const of = (version: number) => { const { never, notYet } = cssLines(text, version); return { never: [...never].sort(), notYet: [...notYet].sort() }; };
  expect(of(2)).toEqual({ never: [4], notYet: [1, 2, 3] });
  expect(of(1)).toEqual({ never: [4], notYet: [1] });
});

test('braces in a string or in a comment open nothing, and a block that never closes ends with the text', () => {
  expect(newLines('/* { */\n::part(tile-backdrop)::before {\n  content: "";\n  background: red;')).toEqual([2, 3, 4]);
  expect(newLines('}\n}\n::part(tile-backdrop) { background: red }')).toEqual([3]);
});
