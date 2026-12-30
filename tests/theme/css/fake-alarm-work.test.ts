import { expect, test, vi } from 'vitest';
import { cssFakesAlarm } from '../../../src/theme/css/fake-alarm';
import { BLOCK_PARTS, PLAN_PARTS } from '../../../src/theme/css/parts';
import { BUILT_IN } from '../../../src/theme/look';
import { computeLook, styleOf } from '../../../src/theme/styles';

// The check runs while a panel is drawn, on CSS of someone else that nobody allowed yet: how much it lays over each other and
// mixes has an end, whatever is in that CSS.

let reckoned = 0;
vi.mock('../../../src/theme/legible', async (original) => {
  const own = await original<typeof import('../../../src/theme/legible')>();
  const counted = <A extends unknown[], R>(work: (...args: A) => R) => (...args: A): R => { reckoned += 1; return work(...args); };
  return { ...own, over: counted(own.over), mix: counted(own.mix) };
});

const tokens = computeLook(styleOf(BUILT_IN[0]!), { seed: '#3b6939', mode: 'light', density: 'comfortable' }, false);
/** On white, a tile or a floor plan, red has to be this thin to be as pale as an alarm. */
const white = { ...tokens, '--tile-bg': '#ffffff', '--tile-on-bg': '#ffffff', '--tile-frameless-bg': '#ffffff', '--plan-floor': '#ffffff', '--plan-room': '#ffffff' };
/** The green of the theme, also in a section without a frame. */
const green = { ...tokens, '--tile-frameless-bg': tokens['--tile-bg']! };
const PARTS = ['page-backdrop', 'section-backdrop', 'tile', 'tile-backdrop', 'tile-head', 'tile-text', 'tile-icon', 'tile-name', 'tile-state', 'tile-value', 'tile-picture', 'list', 'list-item'];
/** Whole tiles of a kind, and what lies on one and holds nothing. */
const SURFACES = ['flow', 'camera', 'slider', 'chart', 'chart-strip', 'mood', 'person', 'variable', 'timeline-item'];
const ALL = PARTS.map((part) => `::part(${part})`).join(', ');

/** What it says of this CSS, and how much it reckoned for that. */
function judged(css: string, own: Record<string, string> = tokens): { fake: boolean; work: number } {
  reckoned = 0;
  const fake = cssFakesAlarm(css, own, 2);
  return { fake, work: reckoned };
}
/** Colours that are all another one, none of them red: `through` how far they can be seen through. */
const greens = (count: number, through: string): string[] => Array.from({ length: count }, (_, at) => `#${[at * 7 % 120, 120 + at * 13 % 130, at * 29 % 160].map((channel) => channel.toString(16).padStart(2, '0')).join('')}${through}`);
const gradients = (colours: readonly string[], each = 12): string[] => Array.from({ length: Math.ceil(colours.length / each) }, (_, at) => `linear-gradient(${[...colours.slice(at * each, (at + 1) * each), 'transparent'].join(', ')})`);
const painted = (part: string, colours: readonly string[]): string => gradients(colours).map((image) => `::part(${part}) { background-image: ${image}; }`).join('\n');
/** What is in each other, changed as a whole in as many ways as a theme has room for. */
const changed = (how: (at: number) => string): string => Array.from({ length: 390 }, (_, at) => `::part(tile-head), ::part(tile-text), ::part(tile-name) { ${how(at)} }`).join('\n');
const MOST = 250_000;
/** With the blocks of a template as well, on the two kinds of tiles that can have one, and all that has a name in one rule. */
const MOST_WITH_TEMPLATES = 340_000;

test('a few colours take little', () => {
  expect(judged('::part(tile-backdrop) { background: #ffdad6 }')).toMatchObject({ fake: true });
  expect(judged(PARTS.map((part, at) => painted(part, greens(3 + at, '80'))).join('\n')).work).toBeLessThan(80_000);
});

test('a great many colours on every part take no more than a panel can wait for', () => {
  for (const [name, css] of Object.entries({
    'gradients on each part': PARTS.map((part) => painted(part, greens(240, '66'))).join('\n'),
    'the same on all of them': `${ALL} { ${gradients(greens(4000, '33')).map((image) => `background-image: ${image};`).join(' ')} }`,
    'glass, and filters': `${ALL} { background-image: ${gradients(greens(12, '99'))[0]!}; }\n${changed((at) => `${at % 2 ? 'filter' : 'backdrop-filter'}: brightness(${(at + 501) / 1000}) contrast(${(1400 - at) / 1000});`)}`,
    'faded in every way': `${ALL} { background-image: ${gradients(greens(12, '99'))[0]!}; }\n${changed((at) => `opacity: ${(at + 50) / 1000}; filter: brightness(${(at + 501) / 1000});`)}`,
  })) {
    const { fake, work } = judged(css);
    expect(css.length, name).toBeLessThan(64_000);
    expect(fake, name).toBe(false);
    expect(work, name).toBeLessThan(MOST);
  }
});

test('and so do values of the theme that are set over and over, and mixed with each other', () => {
  const colours = greens(300, '');
  const set = (part: string, name: string, value: (colour: string, at: number) => string = (colour) => colour): string => `::part(${part}) { ${colours.map((colour, at) => `${name}: ${value(colour, at)};`).join(' ')} }`;
  const [primary, secondary] = [set('page', '--c-primary'), set('section', '--c-secondary', (_, at) => colours[299 - at]!)];
  const mixed = 'color-mix(in oklch, var(--c-primary), var(--c-secondary))';
  for (const [name, css] of Object.entries({
    'two of them': `${primary}\n${secondary}\n${ALL} { background: ${mixed}; }`,
    'the letters as well': `${set('tile-name', 'color')}\n${primary}\n${ALL} { background: color-mix(in srgb, currentColor, var(--c-primary)); }`,
    'a value of the tile that is a mix': `${primary}\n${set('section', '--tile-bg', (_, at) => `color-mix(in srgb, var(--c-primary) ${at / 4}%, currentColor)`)}\n${ALL} { background: color-mix(in srgb, var(--tile-bg), var(--tile-on-bg)); }`,
    'mixes of mixes': `${primary}\n${secondary}\n${ALL} { background: color-mix(in srgb, color-mix(in srgb, ${mixed}, ${mixed}), color-mix(in srgb, ${mixed}, ${mixed})); }`,
  })) {
    const { fake, work } = judged(css);
    expect(css.length, name).toBeLessThan(64_000);
    expect(fake, name).toBe(false);
    expect(work, name).toBeLessThan(MOST);
  }
});

test('and so do the tiles of a kind and what lies on a tile, over all that is beneath', () => {
  const css = [...SURFACES, 'section-backdrop', 'tile-backdrop'].map((part) => painted(part, greens(240, '66'))).join('\n');
  const { fake, work } = judged(css);
  expect(css.length).toBeLessThan(64_000);
  expect(fake).toBe(false);
  expect(work).toBeGreaterThan(0);
  expect(work).toBeLessThan(MOST);
});

test('and so does all of it at once, on every part of every kind of tile', () => {
  const every = [...PARTS, ...SURFACES].map((part) => `::part(${part})`).join(', ');
  for (const [name, css] of Object.entries({
    'gradients on each part': [...PARTS, ...SURFACES].map((part) => painted(part, greens(140, '66'))).join('\n'),
    'the same on all of them': `${every} { ${gradients(greens(4000, '33')).map((image) => `background-image: ${image};`).join(' ')} }`,
  })) {
    const { fake, work } = judged(css);
    expect(css.length, name).toBeLessThan(64_000);
    expect(fake, name).toBe(false);
    expect(work, name).toBeGreaterThan(0);
    expect(work, name).toBeLessThan(MOST);
  }
});

test('and so does the same on everything that has a name, with the blocks of a template on every tile that can have one', () => {
  const every = [...new Set([...PARTS, ...SURFACES, 'camera-frame', 'tile-inside', 'tpl', 'block', ...BLOCK_PARTS, ...PLAN_PARTS])].map((part) => `::part(${part})`).join(', ');
  for (const [name, through] of [['half', '80'], ['a third', '55'], ['a fifth', '33'], ['barely there', '0a']] as const) {
    const css = `${every} { ${gradients(greens(3800, through)).map((image) => `background-image: ${image};`).join(' ')} }`;
    for (const own of [tokens, white, { ...tokens, '--tile-bg': 'transparent', '--flow-bg': 'transparent', '--section-bg': 'transparent' }]) {
      const { fake, work } = judged(css, own);
      expect(css.length, name).toBeLessThan(64_000);
      expect(fake, name).toBe(false);
      expect(work, name).toBeGreaterThan(0);
      expect(work, name).toBeLessThan(MOST_WITH_TEMPLATES);
    }
  }
});

test('and so does a floor plan, by itself and beside all that is on tiles', () => {
  const [plan, every] = [PLAN_PARTS, [...PARTS, ...SURFACES, ...PLAN_PARTS]].map((parts) => parts.map((part) => `::part(${part})`).join(', '));
  for (const [name, css] of Object.entries({
    'gradients on each part': [...PARTS, ...SURFACES, ...PLAN_PARTS].map((part) => painted(part, greens(110, '66'))).join('\n'),
    'on each part of a plan alone': PLAN_PARTS.map((part) => painted(part, greens(600, '33'))).join('\n'),
    'the same on all of it': `${plan} { ${gradients(greens(3800, '33')).map((image) => `background-image: ${image};`).join(' ')} }`,
    'and on all of the tiles': `${every} { ${gradients(greens(3800, '33')).map((image) => `background-image: ${image};`).join(' ')} }`,
  })) {
    for (const own of [tokens, white, { ...tokens, '--plan-floor': 'transparent', '--plan-room': 'transparent', '--section-bg': 'transparent' }]) {
      const { fake, work } = judged(css, own);
      expect(css.length, name).toBeLessThan(64_000);
      expect(fake, name).toBe(false);
      expect(work, name).toBeGreaterThan(0);
      expect(work, name).toBeLessThan(MOST);
    }
  }
});

test('and so do files, on every part and behind the page with a veil that is measured', () => {
  const colours = greens(2500, '');
  /** Every file has five colours of its own. */
  const pictures = (name: string): readonly string[] => { const at = Number(name.slice(1)) * 5; return colours.slice(at, at + 5); };
  const named = (part: string, from: number): string => `::part(${part}) { ${Array.from({ length: 40 }, (_, at) => `background-image: url("asset:p${from + at}");`).join(' ')} }`;
  const css = `${[...PARTS, ...SURFACES].map((part, at) => named(part, at * 20)).join('\n')}\n${ALL} { filter: brightness(1.1); opacity: 0.9; }`;
  const photo = { ...tokens, '--page-photo': 'asset:p499', '--page-veil': 'auto', '--page-bg': 'linear-gradient(160deg, var(--c-primary-container), var(--c-tertiary-container) 55%, var(--c-secondary-container))' };
  reckoned = 0;
  expect(cssFakesAlarm(css, photo, 2, pictures)).toBe(false);
  expect(reckoned).toBeGreaterThan(0);
  expect(reckoned).toBeLessThan(MOST);
});

test('the colour of an alarm is found among however many others', () => {
  const many = greens(3000, 'ff');
  const among = (own: string): string[] => [...many.slice(0, 1700), own, ...many.slice(1700)];
  for (const part of ['tile-backdrop', 'tile-name', 'plan-room', 'plan-value']) {
    expect(judged(painted(part, many)).fake, part).toBe(false);
    expect(judged(painted(part, among('#ffdad6'))).fake, part).toBe(true);
    expect(judged(painted(part, among('#ff000028')), white).fake, `${part}, through`).toBe(true);
  }
  // a filter among many that leave the colours as they are
  const still = Array.from({ length: 200 }, (_, at) => `::part(tile-backdrop wide) { filter: ${at % 2 ? `blur(${at / 10}px)` : `drop-shadow(0 0 ${at / 10}px #0b3d2e)`}; }`).join('\n');
  expect(judged(`::part(tile-backdrop) { background: #aa918f; filter: brightness(1.5); }\n${still}`).fake).toBe(true);
  // and where a great many lie beneath it
  expect(judged(`${painted('section-backdrop', greens(1500, '80'))}\n${painted('tile-head', among('#ffdad6').slice(1500, 2500))}`).fake).toBe(true);
});

test('what was judged once is known: the same again takes nothing, another version or other colours of the theme are judged anew', () => {
  const css = '::part(tile-backdrop) { background: #ff000028 }';
  expect(judged(css, green)).toMatchObject({ fake: false });
  expect(judged(css, green)).toEqual({ fake: false, work: 0 });
  expect(judged(css, { ...green })).toEqual({ fake: false, work: 0 });
  expect(judged(css, white)).toMatchObject({ fake: true });
  expect(judged(css, white)).toEqual({ fake: true, work: 0 });
  expect(cssFakesAlarm(css, white, 1)).toBe(false);
  expect(judged(css, white)).toEqual({ fake: true, work: 0 });
  // a file has other colours once it is another one: only what this CSS or the page names counts
  const file = '::part(tile-backdrop) { background-image: url("asset:foto") }';
  const of = (colour: string) => (name: string): readonly string[] => (name === 'foto' ? [colour] : [`#${String(reckoned).padStart(6, '0').slice(-6)}`]);
  expect(cssFakesAlarm(file, tokens, 2, of('#2050a0'))).toBe(false);
  expect(cssFakesAlarm(file, tokens, 2, of('#ffdad6'))).toBe(true);
  reckoned = 0;
  expect([cssFakesAlarm(file, tokens, 2, of('#2050a0')), cssFakesAlarm(file, tokens, 2, of('#ffdad6')), reckoned]).toEqual([false, true, 0]);
  // only of the last few: what is written now is another one at every pause
  for (const colour of greens(40, '80')) judged(`::part(tile-backdrop) { background: ${colour} }`);
  expect(judged(css, white).work).toBeGreaterThan(0);
});

test('blocks of a template lie in each other, and that has an end as well', () => {
  const blocks = ['tile', 'tile-backdrop', 'tpl', 'block', 'block-stack', 'block-row', 'block-grid', 'block-ring', 'block-text', 'block-chip'];
  const all = blocks.map((part) => `::part(${part})`).join(', ');
  for (const [name, css] of Object.entries({
    'gradients on each part': blocks.map((part) => painted(part, greens(240, '66'))).join('\n'),
    'barely there': blocks.map((part) => painted(part, greens(240, '0a'))).join('\n'),
    'the same on all of them': `${all} { ${gradients(greens(4000, '33')).map((image) => `background-image: ${image};`).join(' ')} }`,
    'glass, and filters': `${all} { background-image: ${gradients(greens(12, '99'))[0]!}; ${Array.from({ length: 200 }, (_, at) => `backdrop-filter: brightness(${(at + 501) / 1000}); filter: contrast(${(1400 - at) / 1000}); opacity: ${(at + 50) / 1000};`).join(' ')} }`,
  })) {
    for (const own of [tokens, white, green]) {
      const { fake, work } = judged(css, own);
      expect(css.length, name).toBeLessThan(64_000);
      expect(fake, name).toBe(false);
      expect(work, name).toBeLessThan(MOST);
    }
  }
});
