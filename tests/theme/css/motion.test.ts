import { describe, expect, test } from 'vitest';
import { en } from '../../../src/i18n/en';
import { nl } from '../../../src/i18n/nl';
import { CONTAINER_ASKS } from '../../../src/theme/css/allowed';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import { sanitizeCss } from '../../../src/theme/css/sanitize';
import { busyFor } from '../../helpers/busy-for';
import { EXAMPLES } from './fixtures/version-1';

// Motion of own CSS, asking for the size of the box, and the sheets a device that draws sparingly leaves out or puts in.

const read = (text: string, version = 2) => sanitizeCss(text, { list: 'wide', keyframes: 'k', version });
const narrow = (text: string) => sanitizeCss(text, { list: 'narrow', keyframes: 'k', version: 2 });
const kinds = (text: string) => read(text).messages.map((message) => message.kind);
const told = (text: string) => read(text).messages.map((message) => `${message.kind} ${message.detail}`);

const GLOW = '@keyframes glow { from { color: #111111 } to { color: #222222 } }';
const SPIN = '@keyframes spin { to { transform: rotate(1turn) } }';
const PULSE = '@keyframes pulse { 0% { opacity: 1 } 50% { opacity: .5 } 100% { opacity: 1 } }';
const PLAY = 'animation-play-state:var(--own-play,running)';
/** The rules of a sheet, without its keyframes. */
const rules = (sheet: string): string[] => sheet.split('\n').filter((rule) => rule !== '' && !rule.startsWith('@keyframes'));
const moving = (selector: string, declarations: string): string => `@media (prefers-reduced-motion:no-preference){${selector}{${declarations}}}`;
/** Whether a motion comes through, wherever it is written. */
const moves = (text: string): boolean => {
  const out = read(text);
  return `${out.dashboard}${out.effects.dashboard}`.includes('{animation');
};

// ----- what moves where -----

test('keyframes of colour alone work on every part, as they did; the rule stays as it was written and frees nothing', () => {
  for (const part of ['tile', 'chip', 'rail-item', 'section', 'tile-icon', 'tile-inside', 'hero-stat', 'tile on']) {
    const out = read(`${GLOW} ::part(${part}) { animation: glow 1s }`);
    expect([part, rules(out.dashboard), out.messages]).toEqual([part, [moving(`mh-app::part(${part})`, `animation:k-glow 1s;${PLAY}`)], []]);
    expect([part, out.dashboard.includes('@keyframes k-glow{from{color:#111111}to{color:#222222}}')]).toEqual([part, true]);
    if (part !== 'tile-inside') expect([part, out.free]).toEqual([part, NOTHING_FREE]);
  }
});

test('keyframes with anything of the inside work only on a free part', () => {
  const out = read(`${SPIN} ::part(tile-icon) { animation: spin 2s }`);
  expect(rules(out.dashboard)).toEqual([moving('mh-app::part(tile-icon free)', `animation:k_spin 2s;${PLAY}`)]);
  expect(out.dashboard).toContain('@keyframes k_spin{to{transform:rotate(1turn)}}');
  expect([out.free.tile, out.messages]).toEqual(['all', []]);
  for (const [part, kind] of [['tile', 'inside-only'], ['section', 'inside-only'], ['chip', 'inside-only'], ['rail-item', 'inside-only'], ['tile-inside', 'outer'], ['hero-stat', 'control'], ['tile-controls', 'control']]) {
    for (const declaration of ['animation: spin 2s', 'animation-name: spin']) {
      const refused = read(`${SPIN} ::part(${part}) { ${declaration} }`);
      expect([part, declaration, rules(refused.dashboard), refused.messages.map((message) => message.kind)]).toEqual([part, declaration, [], [kind]]);
    }
  }
  // it is what is left of them that counts, and the last of two with one name
  expect(rules(read('@keyframes a { to { color: red; transform: matrix(1, 0, 0, 1, 0, 0) } } ::part(tile) { animation: a 1s }').dashboard)).toHaveLength(1);
  expect(kinds(`${SPIN} @keyframes spin { to { color: red } } ::part(tile) { animation: spin 1s }`)).toEqual([]);
  expect(kinds(`@keyframes spin { to { color: red } } ${SPIN} ::part(tile) { animation: spin 1s }`)).toEqual(['inside-only']);
  // before they are defined as well
  expect(kinds(`::part(tile-icon) { animation: spin 2s } ${SPIN}`)).toEqual([]);
});

test('keyframes of a colour and more: the colour on every part, as it did, and all of it on a free one', () => {
  const mix = '@keyframes mix { from { opacity: 0 } to { color: red; opacity: 1 } }';
  const out = read(`${mix} ::part(tile-icon) { animation: mix 1s; animation-delay: 1s }`);
  expect(out.dashboard.split('\n')).toEqual([
    '@keyframes k-mix{to{color:red}}', '@keyframes k_mix{from{opacity:0}to{color:red;opacity:1}}',
    moving('mh-app::part(tile-icon)', `animation:k-mix 1s;animation-delay:1s;${PLAY}`), moving('mh-app::part(tile-icon free)', `animation:k_mix 1s;animation-delay:1s;${PLAY}`),
  ]);
  for (const [part, kind] of [['tile', 'inside-only'], ['chip', 'inside-only'], ['tile-inside', 'outer'], ['hero-stat', 'control']]) {
    const colour = read(`${mix} ::part(${part}) { animation: mix 1s }`);
    expect([part, rules(colour.dashboard), colour.messages.map((message) => message.kind)]).toEqual([part, [moving(`mh-app::part(${part})`, `animation:k-mix 1s;${PLAY}`)], [kind]]);
  }
  // a name somebody writes is never that of the other
  expect(read('@keyframes _mix { to { color: red } } ::part(tile) { animation: _mix 1s }').dashboard).toContain('@keyframes k-_mix{');
  // too fast is too fast for both, and told once
  expect(read(`${mix} ::part(tile-icon) { animation: mix 100ms }`)).toMatchObject({ messages: [{ kind: 'flash' }], free: NOTHING_FREE });
});

test('what a keyframe may set: what may be on the inside, within the same bounds, and no letters that get too small', () => {
  const frame = (declarations: string) => read(`@keyframes a { to { ${declarations} } } ::part(tile-name) { animation: a 1s }`);
  expect(frame('color: red; opacity: 0; transform: scale(4); filter: blur(4px); padding: 4cqw; width: 50cqw; font-size: .75em; clip-path: circle(50%)').messages).toEqual([]);
  expect(frame('backdrop-filter: blur(4px)').effects.dashboard).toContain('{to{-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px)}}');
  for (const [declaration, kind] of [
    ['transform: scale(5)', 'value'], ['font-size: .7em', 'value'], ['filter: invert(1)', 'colour-filter'], ['mix-blend-mode: difference', 'colour-filter'], ['position: fixed', 'never-inside'],
    ['pointer-events: none', 'never'], ['animation-duration: 1s', 'never'], ['transition: color 1s', 'never'], ['content: ""', 'never'], ['border: 1px solid red', 'never'], ['--tile-bg: red', 'value'], ['--own-play: running', 'never'],
  ]) expect([declaration, frame(declaration!).messages.map((message) => message.kind)]).toEqual([declaration, [kind]]);
});

test('moving between two states: colour everywhere, everything else only inside, and as short as it was', () => {
  expect(rules(read('::part(tile) { transition: background-color .2s }').dashboard)).toEqual([moving('mh-app::part(tile)', 'transition:background-color .2s')]);
  const out = read('::part(tile-icon) { transition: transform .2s ease-out, opacity 2s; } ::part(tile-name) { transition-property: opacity, color; transition-duration: .3s }');
  expect(rules(out.dashboard)).toEqual([
    moving('mh-app::part(tile-icon free)', 'transition:transform .2s ease-out,opacity 2s'),
    // what belongs together stays together; without its own part free it is as it was
    moving('mh-app::part(tile-name)', 'transition-duration:.3s'), moving('mh-app::part(tile-name free)', 'transition-property:opacity,color;transition-duration:.3s'),
  ]);
  expect([out.free.tile, out.effects.dashboard, out.messages]).toEqual(['all', '', []]);
  for (const part of ['tile', 'chip']) expect([part, kinds(`::part(${part}) { transition: transform .2s }`)]).toEqual([part, ['inside-only']]);
  for (const bad of ['transition: all 1s', 'transition: transform 2.1s', 'transition: transform 1s 1s', 'transition: animation 1s', 'transition: transform 1s steps(4)', 'transition-property: pointer-events']) {
    expect([bad, read(`::part(tile-icon) { ${bad} }`).dashboard, kinds(`::part(tile-icon) { ${bad} }`)]).toEqual([bad, '', ['value']]);
  }
});

// ----- never flashing -----

test('a round takes 334 ms or longer', () => {
  for (const good of ['334ms', '.334s', '1s', '0s']) {
    expect([good, moves(`${GLOW} ::part(tile) { animation: glow ${good} infinite }`), kinds(`${GLOW} ::part(tile) { animation: glow ${good} infinite }`)]).toEqual([good, true, []]);
    expect([good, kinds(`${PULSE} ::part(tile-icon) { animation: pulse ${good} infinite }`)]).toEqual([good, []]);
  }
  for (const bad of ['100ms', '333ms', '.333s', '1ms']) {
    for (const rounds of ['infinite', '1', '']) {
      const text = `${GLOW}\n::part(tile) { animation: glow ${bad} ${rounds} }`;
      expect([bad, rounds, moves(text), read(text).messages]).toEqual([bad, rounds, false, [{ line: 2, kind: 'flash', detail: `animation: glow ${bad} ${rounds}`.trim() }]]);
    }
  }
  expect('css.reason.flash' in nl && 'css.reason.flash' in en).toBe(true);
  // one that is too fast is enough, and the others go with it
  expect(moves(`${GLOW} ${PULSE} ::part(tile-icon) { animation: glow 2s infinite, pulse 200ms }`)).toBe(false);
});

test('steps jump three times a second at most', () => {
  const steps = (value: string, frames = SPIN): string[] => kinds(`${frames} ::part(tile-icon) { animation: ${value} }`);
  for (const good of ['spin 1s steps(3, end)', 'spin 1s steps(3)', 'spin 4s steps(12, jump-start) infinite', 'spin 334ms steps(1, end)', 'spin 334ms step-start', 'spin 334ms infinite step-end', 'spin 1s steps(2, jump-both)', 'spin 1s steps(4, jump-none)', 'spin 60s steps(180) infinite']) {
    expect([good, steps(good)]).toEqual([good, []]);
  }
  for (const bad of ['spin 1s steps(10, end)', 'spin 1s steps(4)', 'spin 1s steps(4, end) infinite', 'spin 3.9s steps(12)', 'spin 333ms step-start', 'spin 333ms step-end infinite', 'spin 1s steps(3, jump-both)', 'spin 1s steps(5, jump-none)', 'spin 60s steps(181) infinite', 'spin 60s steps(100000)']) {
    expect([bad, steps(bad)]).toEqual([bad, ['flash']]);
  }
  for (const nonsense of ['spin 1s steps()', 'spin 1s steps(0)', 'spin 1s steps(1.5)', 'spin 1s steps(-1)', 'spin 1s steps(1, jump-none)', 'spin 1s steps(2, middle)', 'spin 1s steps(2 end)', 'spin 1s steps(2, end, end)', 'spin 1s cubic-bezier(0, 0, 1, 1)']) {
    expect([nonsense, steps(nonsense)]).toEqual([nonsense, ['value']]);
  }
  // of every part between two keyframes
  expect(steps('pulse 334ms step-end infinite', PULSE)).toEqual(['flash']);
  expect(steps('pulse 667ms step-end infinite', PULSE)).toEqual([]);
  // written in one way
  expect(read(`${SPIN} ::part(tile-icon) { animation: spin 1s STEPS( 3 , End ) }`).dashboard).toContain('animation:k_spin 1s steps(3,end);');
});

test('many keyframes in one round are not a way around it: up and down three times a second, wherever they stand', () => {
  const frames = (...stops: number[]): string => `@keyframes many { ${stops.map((stop, at) => `${stop}% { opacity: ${at % 2} }`).join(' ')} }`;
  const every = (step: number, to = 100): number[] => Array.from({ length: Math.floor(to / step) + 1 }, (_, at) => at * step);
  const run = (stops: number[], value: string): string[] => kinds(`${frames(...stops)} ::part(tile-icon) { animation: many ${value} }`);
  expect(run(every(10), '1s infinite')).toEqual(['flash']);
  expect(run(every(10), '2s infinite')).toEqual([]);
  expect(run(every(20), '500ms infinite')).toEqual(['flash']);
  // a short shake that is over before it is a flash
  expect(run(every(20), '500ms')).toEqual([]);
  expect(run(every(20), '500ms 3')).toEqual(['flash']);
  // all of them in the first second of ten
  expect(run(every(1, 10), '10s')).toEqual(['flash']);
  // two that are the same change nothing between them
  expect(kinds('@keyframes hold { 0%, 49% { opacity: 1 } 50%, 100% { opacity: 0 } } ::part(tile-icon) { animation: hold 1s infinite }')).toEqual([]);
});

test('the pieces of a motion count together, also when they stand in more than one rule for a part', () => {
  const bad = [
    'animation-name: glow; animation-duration: 100ms', 'animation: glow 1s; animation-duration: 100ms', 'animation: glow 1s infinite; animation-timing-function: steps(10)',
    'animation-duration: 100ms', 'animation-duration: 1s, 100ms', 'animation-timing-function: steps(10)',
  ];
  for (const declarations of bad) expect([declarations, moves(`${GLOW} ::part(tile-icon) { ${declarations} }`), kinds(`${GLOW} ::part(tile-icon) { ${declarations} }`)]).toEqual([declarations, false, ['flash']]);
  // of one name only the first duration counts; what an earlier one says does not, once it is written over
  for (const good of ['animation-name: glow; animation-duration: 2s', 'animation: glow; animation-duration: 2s, 50ms', 'animation: glow 100ms; animation: glow 1s', 'animation-duration: 100ms; animation-duration: 1s', 'animation: glow 100ms; animation-duration: 1s', 'animation: none', 'animation-name: none; animation-duration: 1s', 'animation-duration: 0s']) {
    expect([good, kinds(`${GLOW} ::part(tile-icon) { ${good} }`)]).toEqual([good, []]);
  }
  // under a finger, or in another state, the rest comes from the other rule
  expect(told(`${GLOW}\n::part(tile-icon) { animation: glow 1s steps(3) infinite }\n::part(tile-icon on) { animation-duration: 500ms }`)).toEqual(['flash animation-duration: 500ms']);
  expect(kinds(`${GLOW}\n::part(tile-icon) { animation: glow 1s steps(3) infinite }\n::part(tile-name on) { animation-duration: 500ms }`)).toEqual([]);
  // one that was refused spoils nothing for another
  expect(told(`${GLOW}\n::part(tile-icon) { animation: glow 100ms }\n::part(tile-icon on) { animation-name: glow }`)).toEqual(['flash animation: glow 100ms']);
});

test('the motions of one list count together: two that fall between each other are twice as many', () => {
  const frames = '@keyframes fade { 0% { opacity: 0 } 100% { opacity: 1 } } @keyframes tint { 0% { color: #000 } 100% { color: #fff } } @keyframes slide { to { translate: 50% } } @keyframes still { 0%, 100% { opacity: 1 } }';
  const list = (value: string): string[] => kinds(`${frames} ${PULSE} ${SPIN} ::part(tile-icon) { animation: ${value} }`);
  for (const bad of [
    'fade 334ms infinite, tint 334ms 167ms infinite', 'tint 334ms 167ms infinite, fade 334ms infinite', 'fade 334ms infinite, tint 400ms infinite', 'fade 334ms step-end infinite, tint 334ms 167ms step-end infinite', 'fade 334ms infinite, pulse 5s infinite',
    'fade 1s infinite, tint 1s 250ms infinite, pulse 1s 500ms infinite, slide 1s 750ms infinite', 'fade 500ms infinite, tint 500ms infinite reverse', 'fade 1s steps(3) infinite, tint 1s 100ms infinite', 'fade 334ms 3, tint 334ms 167ms 3',
  ]) expect([bad, list(bad)]).toEqual([bad, ['flash']]);
  for (const good of [
    // at the same moments that is one change
    'fade 334ms infinite, tint 334ms infinite', 'fade 334ms .2s infinite, tint 334ms 200ms infinite', 'fade 1s infinite, tint 1s infinite, pulse 1s infinite, spin 1s infinite', 'spin 800ms infinite, pulse 800ms infinite', 'fade 1s steps(3) infinite, tint 1s infinite',
    // slow enough, over soon enough, or nothing that changes
    'fade 500ms infinite, tint 2s infinite', 'pulse 1s infinite, spin 1s 300ms infinite', 'fade 334ms, tint 334ms 167ms', 'fade 334ms infinite, still 334ms 167ms infinite', 'fade 334ms infinite, none', 'fade 334ms infinite, tint 0s infinite', 'fade 334ms infinite, tint 400ms 0',
  ]) expect([good, list(good)]).toEqual([good, []]);
  // what only turns shows and hides nothing: beside another it is never one flash more, however it turns
  const turning = (turn: string, value: string): string[] => kinds(`${frames} @keyframes turn { ${turn} } ::part(tile-icon) { animation: ${value} }`);
  for (const turn of ['to { transform: rotate(1turn) }', 'to { rotate: 360deg }']) {
    expect([turn, turning(turn, 'turn 2s infinite steps(6), tint 1s infinite'), turning(turn, 'fade 334ms infinite, turn 400ms infinite'), turning(turn, 'turn 334ms infinite, turn 334ms 100ms infinite')]).toEqual([turn, [], [], []]);
    expect([turn, turning(turn, 'turn 1s infinite steps(6), tint 3s infinite')]).toEqual([turn, ['flash']]);
  }
  expect(turning('0% { rotate: none } 50% { rotate: z 90deg } 100% { transform: rotatez(20deg) rotate(1deg) }', 'fade 334ms infinite, turn 2s infinite')).toEqual([]);
  // on its edge, small, away or in another colour it does
  for (const turn of ['to { transform: rotatey(90deg) }', 'to { rotate: x 90deg }', 'to { transform: rotate(1turn) scale(0) }', 'to { rotate: 360deg; opacity: 0 }', 'to { rotate: 360deg; color: red }']) expect([turn, turning(turn, 'fade 334ms infinite, turn 400ms infinite')]).toEqual([turn, ['flash']]);
  // with each of them in a declaration, and in a rule, of its own
  const both = 'animation-name: fade, tint; animation-iteration-count: infinite;';
  const rule = (declarations: string, more = ''): string[] => told(`${frames}\n::part(tile-icon) { ${declarations} }\n${more}`);
  expect(rule(`${both} animation-duration: 334ms`)).toEqual([]);
  expect(rule(`${both} animation-duration: 334ms; animation-delay: 0s, 167ms`)).toEqual(['flash animation-duration: 334ms']);
  expect(rule(`${both} animation-duration: 334ms, 400ms`)).toEqual(['flash animation-duration: 334ms, 400ms']);
  expect(rule('animation: fade 334ms infinite, tint 334ms infinite', '::part(tile-icon on) { animation-delay: 1s }')).toEqual([]);
  expect(rule('animation: fade 334ms infinite, tint 334ms infinite', '::part(tile-icon on) { animation-delay: 0s, 167ms }')).toEqual(['flash animation-delay: 0s, 167ms']);
  expect(rule('animation: fade 1s infinite, tint 1s 500ms infinite', '::part(tile-icon):hover { animation-duration: 334ms }')).toEqual(['flash animation-duration: 334ms']);
  expect(rule('animation: fade 1s infinite, tint 1s infinite', '::part(tile-icon):hover { animation-duration: 334ms }')).toEqual([]);
  // of rules that each have one, only one moves
  expect(rule('animation: fade 1s infinite', '::part(tile-icon on) { animation: tint 1s 500ms infinite }\n::part(tile-icon):hover { animation-duration: 334ms }')).toEqual([]);
});

test('motions of one list only keep in step when they always begin and stop together', () => {
  const frames = '@keyframes fade { from { opacity: 0 } to { opacity: 1 } } @keyframes tint { from { color: #000 } to { color: #fff } } @keyframes slide { to { translate: 50% } }';
  const run = (...own: string[]): string[] => kinds(`${frames} ${own.join(' ')}`);
  const base = '::part(tile-icon) { animation: fade 334ms infinite }';
  const two = 'animation: fade 334ms infinite, tint 334ms infinite';
  // what runs already goes on, and what comes with a state begins there
  for (const state of ['(tile-icon):hover', '(tile-icon on)']) expect([state, run(base, `::part${state} { ${two} }`)]).toEqual([state, ['flash']]);
  expect(run(`::part(tile-icon) { ${two} }`, '::part(tile-icon on) { animation: tint 334ms infinite }')).toEqual(['flash']);
  expect(run('::part(tile-icon) { animation-name: fade; animation-duration: 334ms; animation-iteration-count: infinite }', '::part(tile-icon on) { animation-name: fade, tint }')).toContain('flash');
  expect(run('::part(tile-icon) { animation: fade 1s infinite }', '::part(tile-icon on) { animation: fade 1s infinite, tint 1s infinite }', '::part(tile-icon):hover { animation-duration: 334ms }')).toEqual(['flash']);
  // one that is held until then goes on where it stood
  const waiting = '::part(tile-icon) { animation: fade 334ms infinite paused, tint 334ms infinite }';
  expect(run(waiting, `::part(tile-icon on) { ${two} }`)).toEqual(['flash']);
  // both of them, or none of them, and what is slow enough however it falls
  for (const good of [
    [`::part(tile-icon) { ${two} }`, `::part(tile-icon on) { ${two}, slide 0s }`], [`::part(tile-icon) { ${two} }`, '::part(tile-icon on) { animation: slide 1s infinite }'], [`::part(tile-icon) { ${two} }`, '::part(tile-icon on) { animation: none }'],
    [`::part(tile-icon) { ${two} }`, '::part(tile-icon):hover { animation-play-state: paused }'], [base, `::part(tile-name) { ${two} }`], [waiting],
    [`::part(tile-icon) { ${two.replaceAll('infinite', 'infinite paused')} }`, `::part(tile-icon on) { ${two} }`],
    ['::part(tile-icon) { animation: fade 1s infinite }', '::part(tile-icon on) { animation: fade 1s infinite, tint 1s infinite }'],
  ]) expect([good, run(...good)]).toEqual([good, []]);
});

test('a round that goes back the way it came does all of it again, straight away, and never jumps', () => {
  // five changes in the last half second of a round
  const burst = '@keyframes burst { 0%, 90% { opacity: 1 } 92% { opacity: 0 } 94% { opacity: 1 } 96% { opacity: 0 } 98% { opacity: 1 } 100% { opacity: 0 } }';
  const fade = '@keyframes fade { from { opacity: 0 } to { opacity: 1 } } @keyframes tint { from { color: #000 } to { color: #fff } }';
  const run = (value: string, more = ''): string[] => kinds(`${burst} ${fade} ::part(tile-icon) { animation: ${value} } ${more}`);
  for (const good of ['burst 5s infinite', 'burst 5s infinite reverse', 'burst 5s alternate', 'fade 334ms infinite alternate', 'fade 334ms infinite alternate, tint 334ms 167ms infinite alternate', 'fade 500ms infinite alternate-reverse, tint 1s infinite']) expect([good, run(good)]).toEqual([good, []]);
  for (const bad of ['burst 5s infinite alternate', 'burst 5s 2 alternate-reverse', 'fade 334ms infinite alternate, tint 334ms 167ms infinite', 'fade 334ms steps(2, jump-both) infinite alternate']) expect([bad, run(bad)]).toEqual([bad, ['flash']]);
  // said in a rule of its own
  expect(run('burst 5s infinite', '::part(tile-icon on) { animation-direction: alternate }')).toEqual(['flash']);
  expect(run('burst 5s infinite', '::part(tile-icon on) { animation-direction: reverse }')).toEqual([]);
  expect(kinds(`${burst} ::part(tile-icon) { animation-name: burst } ::part(tile-icon) { animation-duration: 5s; animation-iteration-count: infinite } ::part(tile-icon):hover { animation-direction: alternate }`)).toContain('flash');
});

test('what a browser would not read as one motion is refused: it could hide what stands before it', () => {
  for (const bad of ['glow 1s 2s 3s', 'glow glow 1s', 'glow 1s 2 3', 'glow 1s ease linear', 'glow 1s infinite 2', 'glow 1s normal reverse', 'glow 1s none none', 'glow 1s,', ', glow 1s', 'glow 1s running paused']) {
    expect([bad, kinds(`${GLOW} ::part(tile) { animation: glow 100ms infinite; animation: ${bad} }`).sort()]).toEqual([bad, ['flash', 'value']]);
  }
  for (const bad of ['animation-duration: 1s 1s', 'animation-name: glow glow', 'animation-iteration-count: 1 2']) expect([bad, kinds(`${GLOW} ::part(tile) { ${bad} }`)]).toEqual([bad, ['value']]);
});

test('a comment inside a number makes two of it, as in the browser: what is written is what was looked at', () => {
  const FLASHES = '@keyframes a { from { background-color: #000000 } to { background-color: #ffffff } }';
  const written = (value: string): string => { const out = read(`${FLASHES} ::part(tile-icon) { ${value} }`); return `${out.dashboard}${out.effects.dashboard}`; };
  for (const value of ['a .0/**/5s', 'a .1/**/0s steps(2, jump-none)', 'a 1/**/00ms', 'a 0/**/.05s']) {
    expect([value, /animation:[^;}]*[\d.](\.05s|05s|10s|100ms)/.test(written(`animation: ${value}; animation-iteration-count: infinite`))]).toEqual([value, false]);
  }
  // a time of nothing at all moves nothing, however often
  expect(written('animation: a .1/**/0s; animation-iteration-count: infinite')).toContain('animation:k-a .1 0s;');
  for (const [name, value] of [['z-index', '9/**/9'], ['order', '1/**/0/**/0'], ['opacity', '0/**/.5'], ['line-height', '6/**/6'], ['margin', '.0.5px'], ['background', 'rgb(1/**/2 3 4)'], ['--tile-radius', '1/**/0px']] as const) {
    const [own, spaced] = [value, value.replaceAll('/**/', ' ').replace('.0.5px', '.0 .5px')].map((typed) => read(`::part(tile-icon) { ${name}: ${typed} }`));
    expect([value, own]).toEqual([value, spaced]);
  }
  // it says nothing where nothing touches, and a comment is still none in a name
  expect(read('::part/**/(tile-icon) { color: red }').messages).toHaveLength(1);
  expect(read('/**/::part(tile-icon/**/)/**/::before { color/**/:/**/red/**/!important/**/; width: calc(1px/**/ + /**/2px) }').dashboard).toBe('mh-app::part(tile-icon)::before{color:red}\nmh-app::part(tile-icon free)::before{width:calc(1px + 2px)}');
  // the first version is written as it always was
  expect(read('::part(tile-icon) { line-height: 1/**/2 }', 1).dashboard).toBe('mh-app::part(tile-icon){line-height:12}');
});

// ----- the dashboard can hold it -----

test('every motion waits for less motion to be off, and for the dashboard; own CSS can only hold it as well', () => {
  const icon = (declarations: string) => { const out = read(`${GLOW} ::part(tile-icon) { ${declarations} }`); return [rules(out.dashboard), out.messages.map((message) => message.kind)]; };
  const at = (selector: string, declarations: string) => [[moving(selector, declarations)], []];
  expect(icon('animation: glow 1s; animation-play-state: paused')).toEqual([[moving('mh-app::part(tile-icon)', `animation:k-glow 1s;${PLAY}`), moving('mh-app::part(tile-icon free)', 'animation:k-glow 1s;animation-play-state:paused')], []]);
  expect(icon('animation-play-state: paused')).toEqual(at('mh-app::part(tile-icon free)', 'animation-play-state:paused'));
  expect(icon('animation: glow 1s paused')).toEqual(at('mh-app::part(tile-icon)', 'animation:k-glow 1s paused;animation-play-state:paused'));
  expect(icon('animation: glow 1s running, glow 2s paused')).toEqual(at('mh-app::part(tile-icon)', 'animation:k-glow 1s running,k-glow 2s paused;animation-play-state:var(--own-play,running),paused'));
  expect(icon('animation-name: glow; animation-duration: 1s')).toEqual(at('mh-app::part(tile-icon)', `animation-name:k-glow;animation-duration:1s;${PLAY}`));
  for (const bad of ['running', 'var(--own-play, running)', 'paused, running', 'initial']) expect([bad, icon(`animation-play-state: ${bad}`)]).toEqual([bad, [[], ['value']]]);
  // the setting itself is the dashboard’s
  for (const part of ['tile', 'tile-icon', 'page', 'rest']) expect([part, read(`::part(${part}) { --own-play: running }`)]).toMatchObject([part, { dashboard: '', rest: '', messages: [{ kind: 'never', detail: '--own-play' }] }]);
  // and every motion in every sheet has both
  for (const { css } of EXAMPLES) {
    const out = read(css);
    for (const sheet of [out.dashboard, out.rest, out.effects.dashboard, out.effects.rest]) {
      for (const [, before, block] of sheet.matchAll(/([^{}]*\{)mh-app::part[^{}]*\{([^}]*animation(?:-name)?:[^}]*)\}/g)) {
        expect([before!.trim(), /;animation-play-state:[^;]+$/.test(block!)]).toEqual(['@media (prefers-reduced-motion:no-preference){', true]);
      }
    }
  }
});

// ----- the sheets -----

test('filters, glass and what keeps moving have a sheet of their own', () => {
  const out = read(`${GLOW} ${SPIN} ::part(tile) { color: red; animation: glow 2s infinite } ::part(tile-icon) { width: 20px; filter: blur(2px); animation: spin 2s infinite; transition: opacity .2s } ::part(rest-clock) { opacity: .5; filter: grayscale(1) }`);
  expect(rules(out.dashboard)).toEqual(['mh-app::part(tile){color:red}', 'mh-app::part(tile-icon free){width:20px}', moving('mh-app::part(tile-icon free)', 'transition:opacity .2s')]);
  expect(rules(out.effects.dashboard)).toEqual([moving('mh-app::part(tile)', `animation:k-glow 2s infinite;${PLAY}`), 'mh-app::part(tile-icon free){filter:blur(2px)}', moving('mh-app::part(tile-icon free)', `animation:k_spin 2s infinite;${PLAY}`)]);
  expect(out.effects.dashboard).toContain('@keyframes k-glow{');
  expect(out.effects.dashboard).toContain('@keyframes k_spin{');
  expect([out.rest.split('\n').at(-1), out.effects.rest]).toEqual(['mh-app::part(rest-clock free){opacity:.5}', 'mh-app::part(rest-clock free){filter:grayscale(1)}']);
  expect(out.plain).toEqual({ dashboard: '', rest: '' });
  expect([out.free.tile, out.free.rest]).toEqual(['all', true]);
  // only a filter frees a place too, and putting one back goes the same way
  expect(read('::part(tile-icon) { filter: blur(2px) } ::part(tile-icon on) { filter: none }')).toMatchObject({ dashboard: '', effects: { dashboard: 'mh-app::part(tile-icon free){filter:blur(2px)}\nmh-app::part(tile-icon on free){filter:none}' }, free: { tile: 'all' } });
});

test('what is over within five seconds stays; what goes on longer, or filters, does not', () => {
  const sheets = (text: string): boolean[] => { const out = read(text); return [out.dashboard.includes('{animation'), out.effects.dashboard.includes('{animation')]; };
  for (const value of ['glow 1s', 'glow 1s 5', 'glow 5s 1', 'glow 2s both']) expect([value, sheets(`${GLOW} ::part(tile) { animation: ${value} }`)]).toEqual([value, [true, false]]);
  for (const value of ['glow 1s infinite', 'glow 1s 6', 'glow 5.1s', 'glow 1s 1000', 'glow 1s, glow 1s infinite']) expect([value, sheets(`${GLOW} ::part(tile) { animation: ${value} }`)]).toEqual([value, [false, true]]);
  expect(sheets('@keyframes melt { to { filter: blur(4px) } } ::part(tile-icon) { animation: melt 1s }')).toEqual([false, true]);
  expect(sheets(`${GLOW} ::part(tile) { animation-name: glow; animation-duration: 1s; animation-iteration-count: infinite }`)).toEqual([false, true]);
  // the sheet of the effects comes after the other: what is written last still wins there
  const both = read(`${GLOW} ::part(tile) { animation: glow 2s infinite } ::part(tile on) { animation: glow 1s } ::part(tile off) { animation: none }`);
  expect(rules(both.dashboard)).toEqual([moving('mh-app::part(tile on)', `animation:k-glow 1s;${PLAY}`), moving('mh-app::part(tile off)', `animation:none;${PLAY}`)]);
  expect(rules(both.effects.dashboard)).toEqual([moving('mh-app::part(tile)', `animation:k-glow 2s infinite;${PLAY}`), ...rules(both.dashboard)]);
});

describe('where the dashboard holds what goes round and round, what ends by itself goes on: held at its first picture, what comes in would not be there', () => {
  const FRAMES = `${GLOW} ${SPIN} @keyframes comes { from { opacity: 0 } } @keyframes melt { from { opacity: 0; filter: blur(4px) } }`;
  const goesOn = (text: string) => sanitizeCss(`${FRAMES} ${text}`, { list: 'wide', keyframes: 'k', version: 2, ends: true });
  /**
   * What a browser makes of it for a free part with these names, while the dashboard holds: every motion of its list, how often
   * it goes round, and whether it does. Drawn sparingly, without the sheet of the effects.
   */
  const plays = (text: string, part: string, calm = false): string[] => {
    const out = goesOn(text);
    const [names, pointer = ''] = part.split(':') as [string, string?];
    const all = [...`${out.dashboard}${calm ? '' : out.effects.dashboard}`.matchAll(/mh-app::part\(([^)]*)\)(?::([\w-]+))?\{([^}]*)\}/g)]
      .filter(([, asked, under = '']) => asked!.split(' ').every((name) => [...names.split(' '), 'free'].includes(name)) && (under === '' || under === pointer));
    const own = { name: ['none'], rounds: ['1'], state: ['running'] };
    // what is under the pointer weighs more, and then what was written last
    for (const [, , , block] of [...all.filter((rule) => !rule[2]), ...all.filter((rule) => rule[2])]) {
      for (const [, property, value] of block!.matchAll(/([\w-]+):([^;]*)/g)) {
        const list = value!.replaceAll('var(--own-play,running)', 'held').split(',').map((one) => one.trim().split(' '));
        if (property === 'animation') Object.assign(own, { name: list.map(([name]) => name), rounds: list.map((words) => words.find((word) => /^(infinite|\d+)$/.test(word)) ?? '1'), state: list.map((words) => (words.includes('paused') ? 'paused' : 'running')) });
        if (property === 'animation-name') own.name = list.flat();
        if (property === 'animation-iteration-count') own.rounds = list.flat();
        if (property === 'animation-play-state') own.state = list.flat();
      }
    }
    return own.name.filter((name) => name !== 'none').map((name, at) => `${name.slice(2)} ${own.rounds[at % own.rounds.length]!} ${own.state[at % own.state.length]!}`);
  };

  test.each([
    // however long it takes, and also a few times
    ['comes 1s both', ['comes 1 running']], ['comes 5.1s both', ['comes 1 running']], ['comes 6s both', ['comes 1 running']], ['comes 60s 60s both', ['comes 1 running']], ['comes 3s 3 alternate both', ['comes 3 running']], ['melt 1s', ['melt 1 running']], ['glow 1s 5', ['glow 5 running']],
    ['none', []],
    // no end, or none that anybody waits for
    ['spin 4s infinite', ['spin infinite held']], ['spin 4s 1000', ['spin 1000 held']], ['spin 60s 100', ['spin 100 held']],
    // each of a list for itself
    ['comes 6s both, spin 4s infinite', ['comes 1 running', 'spin infinite held']], ['spin 4s infinite, melt 1s', ['spin infinite held', 'melt 1 running']], ['glow 4s infinite, spin 3s infinite', ['glow infinite held', 'spin infinite held']],
    // own CSS can hold it as well
    ['glow 1s paused', ['glow 1 paused']], ['comes 1s, spin 4s infinite, melt 1s paused', ['comes 1 running', 'spin infinite held', 'melt 1 paused']],
  ])('%s', (value, wanted) => {
    expect(plays(`::part(tile-icon) { animation: ${value} }`, 'tile-icon')).toEqual(wanted);
  });

  const COMES = '::part(tile-icon) { animation: comes 1s both }';
  const APART = '::part(tile-icon) { animation-name: comes; animation-duration: 1s }';
  const ENDLESS = '::part(tile-icon on) { animation: spin 4s infinite }';
  const COUNTS = '::part(tile-icon on) { animation-iteration-count: infinite }';
  test.each<[text: string, off: string[], on: string[]]>([
    // what one state makes endless is held there, and nowhere else
    [`${COMES} ${COUNTS}`, ['comes 1 running'], ['comes infinite held']],
    [`${APART} ${COUNTS}`, ['comes 1 running'], ['comes infinite held']],
    [`${COUNTS} ${APART}`, ['comes 1 running'], ['comes infinite held']],
    [`${COUNTS} ${COMES}`, ['comes 1 running'], ['comes 1 running']],
    [`${COMES} ${ENDLESS}`, ['comes 1 running'], ['spin infinite held']],
    [`${APART} ${ENDLESS}`, ['comes 1 running'], ['spin infinite held']],
    // the name is another one, how often it goes round is not
    [`${ENDLESS} ${APART}`, ['comes 1 running'], ['comes infinite held']],
    [`${ENDLESS} ${COMES}`, ['comes 1 running'], ['comes 1 running']],
    // and what one state lets end goes on there
    ['::part(tile-icon) { animation: spin 4s infinite } ::part(tile-icon on) { animation: comes 6s both }', ['spin infinite held'], ['comes 1 running']],
    ['::part(tile-icon) { animation: comes 4s infinite } ::part(tile-icon on) { animation-iteration-count: 1 }', ['comes infinite held'], ['comes 1 running']],
    // of a list the right one
    ['::part(tile-icon) { animation-name: comes, spin; animation-duration: 1s, 4s; animation-iteration-count: 1, infinite }', ['comes 1 running', 'spin infinite held'], ['comes 1 running', 'spin infinite held']],
    ['::part(tile-icon) { animation: comes 1s both, spin 4s } ::part(tile-icon on) { animation-iteration-count: 1, infinite }', ['comes 1 running', 'spin 1 running'], ['comes 1 running', 'spin infinite held']],
    // another pace is no other end
    ['::part(tile-icon) { animation: comes 1s both, spin 4s infinite } ::part(tile-icon on) { animation-duration: 9s }', ['comes 1 running', 'spin infinite held'], ['comes 1 running', 'spin infinite held']],
    // another part has nothing to do with it
    [`${COMES} ::part(tile-name on) { animation-iteration-count: infinite }`, ['comes 1 running'], ['comes 1 running']],
    // held by own CSS, also under a rule that only names it
    ['::part(tile-icon) { animation: spin 4s infinite } ::part(tile-icon on) { animation-play-state: paused }', ['spin infinite held'], ['spin infinite paused']],
    ['::part(tile-icon) { animation-play-state: paused; animation-iteration-count: infinite } ::part(tile-icon on) { animation-name: spin; animation-duration: 4s }', [], ['spin infinite paused']],
  ])('by its state: %s', (text, off, on) => {
    expect([plays(text, 'tile-icon'), plays(text, 'tile-icon on')]).toEqual([off, on]);
    // drawn sparingly nothing goes round, and nothing is held: all that is left comes in, also under the finger
    for (const part of ['tile-icon', 'tile-icon on', 'tile-icon on:hover']) expect([part, plays(text, part, true).filter((one) => / held$|infinite/.test(one))]).toEqual([part, []]);
    expect(goesOn(text).dashboard).not.toContain('--own-play');
  });

  test('that holds under the pointer as well', () => {
    expect(plays(`::part(tile-icon):hover { animation: spin 4s infinite } ${APART}`, 'tile-icon')).toEqual(['comes 1 running']);
    expect(plays(`::part(tile-icon):hover { animation: spin 4s infinite } ${APART}`, 'tile-icon:hover')).toEqual(['spin infinite held']);
    expect(plays(`${ENDLESS} ::part(tile-icon):active { animation-name: comes }`, 'tile-icon on:active')).toEqual(['comes infinite held']);
  });

  test('only that is another way: the sheets, the places and what is told are the same, and the first version knows nothing of it', () => {
    const text = `${FRAMES} ::part(tile) { animation: glow 1s } ::part(tile-icon) { animation: spin 4s infinite; animation: spin .1s } ::part(tile-icon on) { animation: spin 4s infinite, glow 1s; filter: blur(1px) }`;
    const plain = (out: object): string => JSON.stringify(out).replaceAll(/animation-play-state:[^}]*/g, '');
    expect(plain(sanitizeCss(text, { list: 'wide', keyframes: 'k', version: 2, ends: true }))).toBe(plain(read(text)));
    expect(sanitizeCss(text, { list: 'wide', keyframes: 'k', version: 1, ends: true })).toEqual(read(text, 1));
  });

  test('what is left on a device that draws sparingly is over soon, also what nobody says how long it takes', () => {
    for (const value of ['100', 'infinite', '1, 15']) {
      const out = goesOn(`::part(tile-icon) { animation-iteration-count: ${value} }`);
      expect([value, rules(out.dashboard), out.effects.dashboard.includes('--own-play')]).toEqual([value, [], true]);
    }
  });
});

test('behind every glass a plain colour of its place lies ready', () => {
  const plain = (text: string) => { const { plain: { dashboard, rest } } = read(text); return [dashboard, rest]; };
  const glass = 'backdrop-filter: blur(8px)';
  // a tile has the colour of its state, so that its letters stay readable on it
  expect(plain(`::part(tile-backdrop) { ${glass} }`)).toEqual(['mh-app::part(tile-backdrop free){background:var(--_bg,var(--tile-bg))}', '']);
  expect(plain(`::part(tile-icon on):hover::before { ${glass} }`)).toEqual(['mh-app::part(tile-icon on free):hover::before{background:var(--_bg,var(--tile-bg))}', '']);
  expect(plain(`::part(section-title) { ${glass} }`)).toEqual(['mh-app::part(section-title free){background:var(--section-bg)}', '']);
  expect(plain(`::part(hero-title) { -webkit-${glass} }`)).toEqual(['mh-app::part(hero-title free){background:var(--section-hero-bg)}', '']);
  expect(plain(`::part(page-backdrop)::before { ${glass} }`)).toEqual(['mh-app::part(page-backdrop free)::before{background:var(--page-bg)}', '']);
  expect(plain(`::part(popup-backdrop)::before { ${glass} }`)).toEqual(['mh-app::part(popup-backdrop free)::before{background:var(--c-surface-container-low)}', '']);
  expect(plain(`::part(rest-clock) { ${glass} }`)).toEqual(['', 'mh-app::part(rest-clock free){background:var(--rest-bg)}']);
  // every place its own, also in one rule, and under the condition of the rule
  expect(plain(`@media (min-width: 900px) { ::part(tile-name), ::part(section-title), ::part(tile-state) { ${glass} } }`)[0]!.split('\n')).toHaveLength(1);
  expect(plain(`::part(tile-name), ::part(section-title) { ${glass} }`)[0]!.split('\n')).toEqual(['mh-app::part(tile-name free){background:var(--_bg,var(--tile-bg))}', 'mh-app::part(section-title free){background:var(--section-bg)}']);
  expect(plain(`@media (min-width: 900px) { ::part(rest-date) { ${glass} } }`)[1]).toBe('@media (min-width:900px){mh-app::part(rest-date free){background:var(--rest-bg)}}');
  // nothing to stand in for
  expect(plain('::part(tile-backdrop) { backdrop-filter: none } ::part(tile-icon) { filter: blur(4px) }')).toEqual(['', '']);
});

test('glass that only comes with a motion has a plain colour ready as well', () => {
  const plain = (text: string) => { const { plain: { dashboard, rest } } = read(text); return [dashboard, rest]; };
  const mist = '@keyframes mist { from { backdrop-filter: none } to { backdrop-filter: blur(20px) } }';
  const tile = 'mh-app::part(tile-backdrop free){background:var(--_bg,var(--tile-bg))}';
  for (const declarations of ['animation: mist 1s both', 'animation-name: mist; animation-duration: 1s', 'animation: none, mist 1s']) expect([declarations, plain(`${mist} ::part(tile-backdrop) { ${declarations} }`)]).toEqual([declarations, [tile, '']]);
  expect(plain('@keyframes mist { to { -webkit-backdrop-filter: blur(20px); color: red } } ::part(tile-icon on), ::part(rest-clock)::before { animation: mist 3s }')).toEqual(['mh-app::part(tile-icon on free){background:var(--_bg,var(--tile-bg))}', 'mh-app::part(rest-clock free)::before{background:var(--rest-bg)}']);
  // every place its own, under the condition of the rule, and once where the rule has glass of its own too
  expect(plain(`${mist} @container (width > 200px) { ::part(tile-backdrop), ::part(section-title) { animation: mist 1s } }`)[0]).toBe(`@container (width>200px){${tile}mh-app::part(section-title free){background:var(--section-bg)}}`);
  expect(plain(`${mist} ::part(tile-backdrop) { backdrop-filter: blur(2px); animation: mist 1s }`)).toEqual([tile, '']);
  // the last of two with one name counts, also when the rule stands before it
  expect(plain(`::part(tile-backdrop) { animation: mist 1s } ${GLOW.replace('glow', 'mist')} ${mist}`)).toEqual([tile, '']);
  // nothing to stand in for: no glass, none that is seen, a motion that is refused, and what is not free
  for (const text of [
    '@keyframes melt { to { filter: blur(4px) } } ::part(tile-icon) { animation: melt 1s }', '@keyframes clear { to { backdrop-filter: none } } ::part(tile-icon) { animation: clear 1s }', `${mist} ${GLOW} ::part(tile-icon) { animation: glow 1s }`,
    `${mist} ::part(tile-icon) { animation-duration: 1s }`, `${mist} ::part(tile-icon) { animation: mist 100ms }`, `${mist.replace('from {', 'from { color: red;')} ::part(tile) { animation: mist 1s }`,
  ]) expect([text, plain(text)]).toEqual([text, ['', '']]);
});

// ----- asking for the size of the box -----

test('rules for a width or a height of the box, only for what is inside it', () => {
  expect([...CONTAINER_ASKS]).toEqual(['width', 'height']);
  const out = read('@container (min-width: 200px) { ::part(tile-icon) { color: red; width: 50cqw } ::part(tile-name) { opacity: .5 } }');
  // also what is on the wide list: the plain drawing does not know this box
  expect(out).toMatchObject({ dashboard: '@container (min-width:200px){mh-app::part(tile-icon free){color:red}mh-app::part(tile-icon free){width:50cqw}mh-app::part(tile-name free){opacity:.5}}', messages: [], free: { tile: 'all' } });
  expect(read('@container (width > 200px) { ::part(tile-icon) { color: red } }').free.tile).toBe('all');
  for (const [asked, written] of [
    ['(max-width: 20em)', '(max-width:20em)'], ['( MIN-HEIGHT : 100px )', '(min-height:100px)'], ['(width>=200px)', '(width>=200px)'], ['(height < 0)', '(height<0)'], ['(width = 200px)', '(width=200px)'], ['(width: 200px)', '(width:200px)'],
    ['(200px <= width)', '(200px<=width)'], ['(100px < width <= 10000px)', '(100px<width<=10000px)'], ['(300px > height > 100px)', '(300px>height>100px)'],
    ['(min-width: 200px) and (height < 100px) and (width < 900px)', '(min-width:200px) and (height<100px) and (width<900px)'], ['(width < 1px) or (height < 1px)', '(width<1px) or (height<1px)'], ['not (width < 200px)', 'not (width<200px)'],
  ]) {
    const own = read(`@container ${asked} { ::part(tile-icon) { opacity: .5 } }`);
    expect([asked, own.dashboard, own.messages]).toEqual([asked, `@container ${written}{mh-app::part(tile-icon free){opacity:.5}}`, []]);
  }
  for (const refused of [
    'tile (min-width: 200px)', 'style(--x: 1)', 'style(--tile-bg)', '(inline-size > 200px)', '(block-size > 200px)', '(orientation: portrait)', '(aspect-ratio > 1)', '(aspect-ratio: 1/1)', 'scroll-state(stuck: top)', '(color)', '(width)', '', '()', '(min-width 200px)',
    '(width > 200)', '(width > 10001px)', '(width > -1px)', '(width > 50%)', '(width > 50cqw)', '(width > 50vw)', '(width > calc(1px + 1px))', '(min-width > 200px)', '(100px < width > 50px)', '(100px = width = 100px)', '(100px < 200px)', '(width < width)', '(width << 1px)',
    '(width > 1px) and (height > 1px) or (width > 2px)', 'not (width > 1px) and (height > 1px)', '((width > 1px))', '(width > 1px) (height > 1px)', '(width > 1px) and', '(width > 1px), (height > 1px)', 'not not (width > 1px)', '(width > 1px) and not (height > 1px)', 'only (width > 1px)',
  ]) {
    const own = read(`@container ${refused} { ::part(tile-icon) { opacity: .5 } }`);
    expect([refused, own.dashboard, own.free, own.messages]).toEqual([refused, '', NOTHING_FREE, [{ line: 1, kind: 'at-rule', detail: '@container' }]]);
  }
  // the box itself, and what has no inside, are not in a box
  for (const part of ['tile', 'section', 'page', 'chip', 'rail-item', 'greeting']) {
    const own = read(`@container (width > 1px) { ::part(${part}) { color: red } ::part(tile-icon) { color: red } }`);
    expect([part, own.dashboard, own.messages]).toEqual([part, '@container (width>1px){mh-app::part(tile-icon free){color:red}}', [{ line: 1, kind: 'inside-only', detail: `::part(${part})` }]]);
  }
  expect(kinds('@container (width > 1px) { @media (min-width: 1px) { ::part(tile-icon) { color: red } } }')).toEqual(['at-rule']);
});

test('motion, filters and glass within a condition keep it, in the sheet they go to', () => {
  const out = read(`${SPIN} @container (width > 200px) { ::part(tile-icon) { color: red; filter: blur(1px); animation: spin 2s infinite } ::part(tile-backdrop) { backdrop-filter: blur(1px) } ::part(rest-clock) { color: red } }`);
  const within = (css: string): string => `@container (width>200px){${css}}`;
  expect(rules(out.dashboard)).toEqual([within('mh-app::part(tile-icon free){color:red}')]);
  expect(rules(out.rest)).toEqual([within('mh-app::part(rest-clock free){color:red}')]);
  expect(rules(out.effects.dashboard)).toEqual([within(`mh-app::part(tile-icon free){filter:blur(1px)}${moving('mh-app::part(tile-icon free)', `animation:k_spin 2s infinite;${PLAY}`)}mh-app::part(tile-backdrop free){-webkit-backdrop-filter:blur(1px);backdrop-filter:blur(1px)}`)]);
  expect(out.plain.dashboard).toBe(within('mh-app::part(tile-backdrop free){background:var(--_bg,var(--tile-bg))}'));
  // colour that moves is for the free part as well here
  expect(rules(read(`${GLOW} @container (width > 200px) { ::part(tile-icon) { animation: glow 1s } }`).dashboard)).toEqual([within(moving('mh-app::part(tile-icon free)', `animation:k-glow 1s;${PLAY}`))]);
});

// ----- someone else’s, and version 1 -----

test('without the permission in full there is no motion, no condition of size and nothing to put in its place', () => {
  const out = narrow(`${GLOW}\n::part(tile-icon) { animation: glow 1s }\n::part(tile-icon) { transition: opacity 1s }\n@container (width > 1px) { ::part(tile-icon) { color: red; opacity: .5 } }\n::part(tile-backdrop) { backdrop-filter: blur(1px) }`);
  expect(out).toMatchObject({ dashboard: '', rest: '', effects: { dashboard: '', rest: '' }, plain: { dashboard: '', rest: '' }, free: NOTHING_FREE });
  expect(out.messages.map((message) => [message.line, message.kind])).toEqual([[1, 'at-rule'], [2, 'not-allowed'], [3, 'not-allowed'], [4, 'not-allowed'], [4, 'not-allowed'], [5, 'not-allowed']]);
});

test('version 1 has one sheet for each screen, and can be read standing still', () => {
  const nothing = { dashboard: '', rest: '' };
  for (const { name, css } of EXAMPLES) {
    for (const list of ['wide', 'narrow'] as const) {
      const now = sanitizeCss(css, { list, keyframes: 'k' });
      expect([name, now.effects, now.plain]).toEqual([name, nothing, nothing]);
      expect([name, sanitizeCss(css, { list, keyframes: 'k', still: false })]).toEqual([name, now]);
      // everything but the motion, letter for letter
      const still = sanitizeCss(css, { list, keyframes: 'k', still: true });
      for (const sheet of ['dashboard', 'rest'] as const) {
        const without = now[sheet].replace(/@keyframes [^{]+\{(?:[^{}]*\{[^{}]*\})*\}\n?/g, '').replace(/([{;])animation[a-z-]*:[^;}]*(?:;(?!base64)(?=animation)animation[a-z-]*:[^;}]*)*;?/g, '$1').replace(/;\}/g, '}').replace(/@media \(prefers-reduced-motion:no-preference\)\{[^{}]*\{\}\}\n?/g, '').replace(/@media [^{}]*\{\}\n?/g, '').trim();
        expect([name, sheet, still[sheet]]).toEqual([name, sheet, without]);
      }
    }
  }
  expect(read(`${GLOW} ::part(tile) { animation: glow 100ms infinite; color: red }`, 1).messages).toEqual([]);
  expect(read('@container (min-width: 1px) { ::part(tile-icon) { color: red } }', 1).messages).toEqual([{ line: 1, kind: 'at-rule', detail: '@container' }]);
});

test('a file full of motion is read without making anybody wait', () => {
  const full = (rule: (at: number) => string, before = ''): string => {
    let text = `${before}@media (min-width: 1px) {`;
    for (let at = 0; text.length < 64_900; at += 1) text += rule(at);
    return `${text}}`;
  };
  const mix = '@keyframes a { to { opacity: 0; color: red } }';
  const names = Array.from({ length: 300 }, (_, at) => `@keyframes n${at} { to { opacity: 0 } }`).join('');
  const texts = [
    full(() => '::part(tile-icon){animation:a 1s}', mix), full(() => '::part(tile-icon){animation-name:a}', mix), full((at) => `::part(tile-icon){animation-duration:${at + 400}ms}`),
    full((at) => `::part(tile-icon){animation:a 60s steps(${(at % 180) + 1})}`, mix), full(() => `::part(tile-icon){animation-name:${Array(200).fill('a').join(',')}}`, mix),
    full((at) => (at < 300 ? `::part(tile-icon){animation-name:n${at}}` : '::part(tile-icon){animation-duration:9s}'), names),
    `@keyframes a{${Array.from({ length: 3000 }, (_, at) => `${at / 30}%{opacity:${at % 2}}`).join('')}} ${Array.from({ length: 390 }, (_, at) => `::part(tile-icon){animation-timing-function:steps(${at + 1})}`).join('')}`,
  ];
  for (const [at, text] of texts.entries()) expect(busyFor(() => read(text), 1000), `text ${at}`).toBeLessThan(1000);
});
