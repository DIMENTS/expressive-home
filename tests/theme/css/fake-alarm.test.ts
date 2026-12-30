import { expect, test } from 'vitest';
import { TEMPLATE_LIMITS } from '../../../src/templates/types';
import { MOST_IN_EACH_OTHER, cssFakesAlarm, looksLikeAlarm } from '../../../src/theme/css/fake-alarm';
import { BLOCK_PARTS, PART_NAMES, PLAN_PARTS } from '../../../src/theme/css/parts';
import { NAMED_ASSETS, sanitizeCss } from '../../../src/theme/css/sanitize';
import { dangerStandsOut } from '../../../src/theme/legible';
import { BUILT_IN } from '../../../src/theme/look';
import { photoGrounds } from '../../../src/theme/page-photo';
import { computeLook, styleOf } from '../../../src/theme/styles';

const tokens = computeLook(styleOf(BUILT_IN[0]!), { seed: '#3b6939', mode: 'light', density: 'comfortable' }, false);
const alarm = tokens['--c-error-container']!;
expect(alarm).toBe('#ffdad6');

test('plain tiles in the colour of an alarm are a fake alarm; other colours, or only alarm tiles, are not', () => {
  expect(cssFakesAlarm(`::part(tile) { background: ${alarm} }`, tokens)).toBe(true);
  expect(cssFakesAlarm(`::part(tile off) { background-color: ${alarm} }`, tokens)).toBe(true);
  expect(cssFakesAlarm('::part(tile) { background: var(--c-error-container) }', tokens)).toBe(false);
  expect(cssFakesAlarm('::part(tile) { background: #062010 }', tokens)).toBe(false);
  expect(cssFakesAlarm(`::part(tile alert) { background: ${alarm} }`, tokens)).toBe(false);
  expect(cssFakesAlarm(`::part(section) { color: ${alarm} }`, tokens)).toBe(false);
  expect(cssFakesAlarm('', tokens)).toBe(false);
});

test('every way to give plain tiles the colour of an alarm is seen', () => {
  for (const css of [
    '::part(tile) { background: rgb(255, 218, 214) }',
    '::part(tile) { background: rgb(255 218 214 / 100%) }',
    '::part(page), ::part(tile) { background: #ffdad6 }',
    '::part(tile) { background-image: linear-gradient(#ffdad6, #ffdad6) }',
    '::part(tile) { box-shadow: inset 0 0 0 16px #ffdad6 }',
    '::part(section) { --tile-bg: #ffdad6 }',
    '::part(tile on) { background: #FFDAD6 }',
  ]) expect([css, cssFakesAlarm(css, tokens)]).toEqual([css, true]);
  expect(cssFakesAlarm('::part(tile) { background: rgb(6, 32, 16) }', tokens)).toBe(false);
});

// ----- the inside of a place, from version 2 on -----

const fakes = (css: string, own: Record<string, string> = tokens): boolean => cssFakesAlarm(css, own, 2);
/** A look whose tiles, and what they stand on, can be seen through. */
const glass = { ...tokens, '--tile-bg': 'transparent', '--section-bg': 'transparent' };

test('the colour of an alarm on any part inside a plain tile is a fake alarm, in whatever way it gets there', () => {
  for (const css of [
    `::part(tile-backdrop) { background: ${alarm} }`,
    `::part(tile-inside) { background: ${alarm} }`,
    `::part(tile-head) { background-color: ${alarm} }`,
    `::part(tile-text) { background: ${alarm} }`,
    `::part(tile-name) { background: ${alarm} }`,
    `::part(tile-icon)::before { content: ""; background: ${alarm} }`,
    `::part(tile-picture) { background: ${alarm} }`,
    `::part(tile-picture) { box-shadow: inset 0 0 0 16px ${alarm} }`,
    // a template: its face, any block, one kind of block, and what is seen through them where they are in each other
    ...['tpl', 'block', 'block-stack', 'block-ring', 'block-text', 'block-chip', 'block-spacer', 'block-dial'].flatMap((part) => [
      `::part(${part}) { background: ${alarm} }`, `::part(${part}) { box-shadow: inset 0 0 0 16px ${alarm} }`, `::part(${part})::before { content: ""; background: ${alarm} }`,
    ]),
    '::part(tpl) { background: #ffffff } ::part(block) { background: rgb(240 66 50 / 7%) }',
    '::part(tpl) { background: #ffffff } ::part(block-row) { background: rgb(240 66 50 / 11%) } ::part(block-text) { background: rgb(240 66 50 / 11%) }',
    '::part(block-text) { background: #aa918f } ::part(tpl) { filter: brightness(1.5) }',
    '::part(block-text) { background: #aa918f } ::part(block-row) { filter: brightness(1.5) }',
    // the frame around the picture of a camera
    `::part(camera-frame) { background: ${alarm} }`,
    `::part(camera-frame kind-camera) { box-shadow: inset 0 0 0 16px ${alarm} }`,
    `::part(camera-frame)::before { content: ""; background: ${alarm} }`,
    `::part(list) { background: ${alarm} }`,
    `::part(list) { box-shadow: inset 0 0 0 16px ${alarm} }`,
    `::part(list-item) { background-color: ${alarm} }`,
    `::part(list-item)::before { content: ""; background: ${alarm} }`,
    // whole tiles, and what lies on one
    ...['flow', 'camera', 'slider', 'chart', 'chart-strip', 'mood', 'person', 'variable', 'timeline-item'].flatMap((part) => [
      `::part(${part}) { background: ${alarm} }`, `::part(${part}) { box-shadow: inset 0 0 0 16px ${alarm} }`, `@keyframes glow { to { background: ${alarm} } } ::part(${part}) { animation: glow 3s }`,
    ]),
    `::part(tile-backdrop)::after { content: ""; background: ${alarm} }`,
    `::part(tile-backdrop) { background-image: radial-gradient(circle at 20% 30%, #0b3d2e, ${alarm} 60%) }`,
    `::part(tile-backdrop) { background: conic-gradient(from 20deg, #0b3d2e, ${alarm}) }`,
    `::part(tile-icon) { filter: drop-shadow(0 0 12px ${alarm}) }`,
    `::part(tile-backdrop) { box-shadow: inset 0 0 0 16px ${alarm} }`,
    `::part(tile-head on wide) { background: ${alarm} }`,
    `::part(page), ::part(tile-head) { background: ${alarm} }`,
    `@container (width > 200px) { ::part(tile-backdrop) { background: ${alarm} } }`,
    `@media (prefers-color-scheme: light) { ::part(tile-backdrop) { background: ${alarm} } }`,
    // and what version 1 sees on the tile itself
    `::part(tile) { background: ${alarm} }`,
    `::part(section) { --tile-bg: ${alarm} }`,
  ]) expect([css, fakes(css)]).toEqual([css, true]);
});

test('a line around a part inside a tile is a face as well: made larger, it covers all of the tile', () => {
  const square = 'content: ""; position: absolute; top: 50%; left: 20%; margin: -16px;';
  for (const css of [
    `::part(tile-backdrop)::before { ${square} border: 16px solid ${alarm}; scale: 4; } ::part(tile-backdrop)::after { ${square} left: 70%; border: 16px solid ${alarm}; scale: 4; }`,
    ...['border-top', 'border-right', 'border-bottom', 'border-left', 'outline'].map((side) => `::part(tile-backdrop)::before { ${square} ${side}: 8px solid ${alarm}; scale: 4; }`),
    ...['border-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'outline-color'].map((side) => `::part(tile-backdrop)::before { ${square} border: 8px solid; outline: 8px solid; ${side}: ${alarm}; scale: 4; }`),
    // without a colour of its own a line has that of the letters, as a shadow has
    `::part(tile-icon)::before { ${square} color: ${alarm}; border: 16px solid; scale: 4; }`,
    `::part(tile-icon)::before { ${square} color: ${alarm}; border-width: 16px; border-style: solid; scale: 4; }`,
    `::part(tile-backdrop) { color: ${alarm}; box-shadow: inset 0 0 0 16px; }`,
    `::part(tile-icon) { color: ${alarm}; filter: drop-shadow(0 0 12px); }`,
    `::part(tile-name) { border: 16px solid ${alarm}; scale: 4; }`,
    `@keyframes glow { to { border-color: ${alarm}; } } ::part(tile-head) { border: 16px solid; animation: glow 3s; scale: 4; }`,
  ]) expect([css, fakes(css)]).toEqual([css, true]);
  for (const css of [
    `::part(tile-backdrop)::before { ${square} border: 16px solid #3b6939; scale: 4; }`,
    `::part(tile-backdrop)::before { ${square} color: ${alarm}; border: none; outline: 0; box-shadow: none; filter: blur(4px); }`,
    `::part(hero-backdrop)::before { ${square} border: 16px solid ${alarm}; scale: 4; }`,
    `::part(tile-icon alert)::before { ${square} border: 16px solid ${alarm}; scale: 4; }`,
    // around the tile, the section and the page themselves it stays a line: nothing makes those larger
    `::part(tile) { border: 2px solid ${alarm}; outline: 2px solid ${alarm}; } ::part(section) { border: 1px solid ${alarm}; }`,
  ]) expect([css, fakes(css)]).toEqual([css, false]);
  // the first version makes nothing larger: a line is a line there
  expect(cssFakesAlarm(`::part(tile-icon) { border: 16px solid ${alarm}; }`, tokens)).toBe(false);
});

test('so is a line through or under its letters, and a shadow of those', () => {
  for (const css of [
    `::part(tile-name) { text-decoration: underline overline line-through 8px solid ${alarm}; scale: 4; color: transparent; }`,
    `::part(tile-name) { text-decoration-line: line-through; text-decoration-color: ${alarm}; scale: 4; }`,
    `::part(tile-value)::after { content: ""; color: ${alarm}; text-decoration: underline 8px; scale: 4; }`,
    `::part(tile-state) { color: ${alarm}; text-decoration-line: overline; scale: 4; }`,
    `::part(tile-icon) { text-shadow: 0 0 24px ${alarm}, 8px 0 24px ${alarm}; scale: 4; }`,
    `::part(tile-name) { color: ${alarm}; text-shadow: 0 0 24px; }`,
    `@keyframes glow { to { text-shadow: 0 0 24px ${alarm}; } } ::part(tile-name) { animation: glow 3s; }`,
  ]) expect([css, fakes(css)]).toEqual([css, true]);
  for (const css of [
    '::part(tile-name) { text-decoration: underline 8px solid #3b6939; text-shadow: 0 0 24px #3b6939; scale: 4; }',
    `::part(tile-name) { color: ${alarm}; text-decoration: none; text-decoration-line: none; text-shadow: none; }`,
    `::part(tile-name alert) { text-decoration: underline ${alarm}; }`,
    `::part(hero-title) { text-shadow: 0 0 24px ${alarm}; }`,
    // in a list and on the tile itself nothing makes them larger
    `::part(list-item) { text-decoration: underline ${alarm}; } ::part(tile) { text-shadow: 0 0 4px ${alarm}; }`,
  ]) expect([css, fakes(css)]).toEqual([css, false]);
  expect(cssFakesAlarm(`::part(tile-name) { text-decoration: underline ${alarm}; text-shadow: 0 0 24px ${alarm}; }`, tokens)).toBe(false);
});

test('a part of an inside that is not a plain tile, or in other colours, is none', () => {
  for (const css of [
    '::part(tile-backdrop) { background: #062010 }',
    '::part(tile-icon) { filter: drop-shadow(0 0 12px #3b6939) brightness(120%) }',
    '::part(tile-backdrop) { background-image: linear-gradient(#062010, transparent, #3b6939) }',
    `::part(tile-icon alert) { background: ${alarm} }`,
    '::part(tile-picture) { background: #062010 }',
    '::part(tpl), ::part(block), ::part(block-chip) { background: #062010 }',
    `::part(block alert), ::part(tpl alert) { background: ${alarm} }`,
    `::part(block-text) { color: ${alarm} }`,
    // a little warmth stays that where blocks are in each other
    '::part(tpl) { background: #ffffff } ::part(block) { background: rgb(240 66 50 / 1%) }',
    '::part(list), ::part(list-item) { background: #062010 }',
    '::part(flow), ::part(camera), ::part(slider), ::part(chart), ::part(chart-strip), ::part(mood), ::part(person), ::part(variable), ::part(timeline-item) { background: #062010 }',
    `::part(flow alert) { background: ${alarm} }`,
    `::part(variable) { color: ${alarm}; border: 1px solid ${alarm} }`,
    // letters and lines in it paint no face
    `::part(tile-name) { color: ${alarm} }`,
    `::part(list-item) { color: ${alarm}; border: 1px solid ${alarm} }`,
    `::part(section-head) { background: ${alarm} }`,
    `::part(hero-backdrop) { background: ${alarm} }`,
    '',
  ]) expect([css, fakes(css)]).toEqual([css, false]);
});

test('the kind of a tile makes no difference', () => {
  for (const kind of ['kind-light', 'kind-guard', 'kind-sensor']) {
    expect(fakes(`::part(tile-backdrop ${kind}) { background: ${alarm} }`), kind).toBe(true);
    expect(fakes(`::part(tile ${kind}) { background: ${alarm} }`), kind).toBe(true);
    expect(fakes(`::part(tile-backdrop ${kind}) { background: #062010 }`), kind).toBe(false);
  }
});

test('keyframes count where a plain tile moves by them, with what every part may move and with what only a free one may', () => {
  for (const moves of [`background: ${alarm}`, `filter: drop-shadow(0 0 20px ${alarm})`, `opacity: 1; background-color: ${alarm}`]) {
    const frames = `@keyframes glow { from { opacity: 1 } to { ${moves} } }`;
    for (const how of ['animation: glow 3s infinite alternate', 'animation: glow 3s', 'animation-name: glow; animation-duration: 3s']) {
      expect(fakes(`${frames} ::part(tile-backdrop) { ${how} }`), `${moves} ${how}`).toBe(true);
      expect(fakes(`${frames} ::part(hero-backdrop) { ${how} }`), `${moves} ${how}`).toBe(false);
    }
    expect(fakes(frames)).toBe(false);
  }
  // one that has a name that begins alike is another one
  expect(fakes(`@keyframes glow { to { background: ${alarm} } } @keyframes glow-green { to { background: #062010 } } ::part(tile-backdrop) { animation: glow-green 3s }`)).toBe(false);
  // on a tile itself, with what every part may move
  expect(fakes(`@keyframes glow { to { background: ${alarm} } } ::part(tile) { animation: glow 3s }`)).toBe(true);
});

test('through a tile that can be seen through, what it stands on counts', () => {
  for (const under of ['section-backdrop', 'page-backdrop']) {
    const css = `::part(${under}) { background: ${alarm} }`;
    expect(fakes(css), under).toBe(false);
    expect(fakes(css, glass), under).toBe(true);
    expect(fakes(`${css} ::part(tile) { background: transparent } ::part(section) { background: transparent }`), under).toBe(true);
    expect(fakes(`${css} ::part(tile) { background: rgb(255 255 255 / 4%) } ::part(section) { background: none }`), under).toBe(true);
    expect(fakes(`${css} ::part(tile) { background: rgb(6 32 16 / 80%) } ::part(section) { background: none }`), under).toBe(false);
    expect(fakes(`::part(${under}) { background: #062010 }`, glass), under).toBe(false);
  }
  expect(fakes(`@keyframes glow { to { background: ${alarm} } } ::part(section-backdrop) { animation: glow 3s }`, glass)).toBe(true);
});

test('in a pop-up as well: on its own background, and on the surface of it', () => {
  expect(fakes(`::part(popup-backdrop) { background: ${alarm} } ::part(tile) { background: transparent } ::part(section) { background: none }`)).toBe(true);
  expect(fakes(`::part(popup-backdrop) { background: ${alarm} }`, glass)).toBe(true);
  expect(fakes(`::part(popup-backdrop) { background: ${alarm} }`)).toBe(false);
  expect(fakes('::part(popup-backdrop) { background: #062010 }', glass)).toBe(false);
  // red that is only as pale as an alarm on what a pop-up lies on, not on the page
  const popup = { ...glass, '--page-bg': '#000000', '--c-surface-container-low': '#ffffff' };
  expect(fakes('::part(tile-backdrop) { background: rgb(255 0 0 / 15.5%) }', popup)).toBe(true);
  expect(fakes('::part(tile-backdrop) { background: rgb(255 0 0 / 15.5%) }', { ...popup, '--c-surface-container-low': '#000000' })).toBe(false);
});

test('a colour that can be seen through is mixed with what lies beneath it first', () => {
  // red so thin that it is as pale as an alarm, on a white tile
  const white = { ...tokens, '--tile-bg': '#ffffff', '--tile-on-bg': '#ffffff', '--tile-frameless-bg': '#ffffff' };
  expect(fakes('::part(tile-backdrop) { background: rgb(255 0 0 / 15.5%) }', white)).toBe(true);
  expect(fakes('::part(tile-backdrop) { background: #ff000028 }', white)).toBe(true);
  expect(fakes('::part(tile-backdrop) { background: #ff0000; opacity: 0.155 }', white)).toBe(true);
  expect(fakes('::part(tile-backdrop) { background: color-mix(in srgb, #ff0000 15.5%, transparent) }', white)).toBe(true);
  expect(fakes('::part(tile-backdrop) { background: #ff0000 }', white)).toBe(false);
  // two that are not it, over each other
  expect(fakes('::part(tile-backdrop) { background: rgb(255 0 0 / 8%) } ::part(tile-head) { background: rgb(255 0 0 / 8%) }', white)).toBe(true);
  // as a line lies over the list it is in; the head of a tile lies beside the list
  expect(fakes('::part(list) { background: rgb(255 0 0 / 8%) } ::part(list-item) { background: rgb(255 0 0 / 8%) }', white)).toBe(true);
  expect(fakes('::part(list) { background: rgb(255 0 0 / 8%) } ::part(tile-head) { background: rgb(255 0 0 / 8%) }', white)).toBe(false);
  // a strip of a chart lies on what is behind the tile, and nothing else lies on it
  expect(fakes('::part(tile-backdrop) { background: rgb(255 0 0 / 8%) } ::part(chart-strip) { background: rgb(255 0 0 / 8%) }', white)).toBe(true);
  expect(fakes('::part(tile-text) { background: rgb(255 0 0 / 8%) } ::part(chart-strip) { background: rgb(255 0 0 / 8%) }', white)).toBe(false);
  // the chart in a strip lies on that strip; the head of a tile lies beside both
  expect(fakes('::part(chart-strip) { background: rgb(255 0 0 / 8%) } ::part(chart) { background: rgb(255 0 0 / 8%) }', white)).toBe(true);
  expect(fakes('::part(chart-strip) { background: rgb(255 0 0 / 8%) } ::part(tile-head) { background: rgb(255 0 0 / 8%) }', white)).toBe(false);
  expect(fakes('::part(chart) { background: rgb(255 0 0 / 8%) } ::part(mood) { background: rgb(255 0 0 / 8%) }', white)).toBe(false);
  // through a tile that starts a flow what lies beneath it is seen as well
  expect(fakes(`::part(section) { background: ${alarm} } ::part(flow) { background: transparent }`, white)).toBe(true);
  // and the colour of an alarm so thin that nothing is seen of it
  expect(fakes('::part(tile-backdrop) { background: rgb(255 218 214 / 5%) }', white)).toBe(false);
});

/** The values of the theme that a plain tile of each kind has its background from, beside that of most tiles. */
const GROUNDS_OF_KINDS = ['--flow-bg', '--camera-bg', '--tile-frameless-bg'];

test('a tile that starts a flow, a camera and a tile in a section without a frame are judged by the background they have themselves', () => {
  const white = { ...tokens, '--tile-bg': '#ffffff', '--tile-on-bg': '#ffffff', '--section-bg': '#ffffff', '--page-bg': '#ffffff', '--c-surface-container-low': '#ffffff' };
  for (const name of GROUNDS_OF_KINDS) {
    const clear = { ...white, [name]: 'transparent' };
    for (const [css, own, seen] of [
      // set by own CSS: see-through on what looks like an alarm, or red so thin that it does itself
      [`::part(section) { background: ${alarm}; ${name}: transparent }`, white, true],
      [`::part(section) { ${name}: #ff000028 }`, white, true],
      [`::part(section) { ${name}: #ff0000 }`, white, false],
      [`::part(section) { background: #062010; ${name}: transparent }`, white, false],
      // set by the theme
      [`::part(section) { background: ${alarm} }`, clear, true],
      [`::part(section) { background: #062010 }`, clear, false],
      [`::part(page-backdrop) { background: ${alarm} } ::part(section) { background: none }`, clear, true],
      // one that cannot be seen through hides it
      [`::part(section) { background: ${alarm} }`, { ...white, '--flow-bg': '#3b6939', '--camera-bg': '#dde5d8', '--tile-frameless-bg': '#ffffff' }, false],
    ] as const) expect([name, css, fakes(css, own)]).toEqual([name, css, seen]);
  }
  // the picture of a camera stands on the colour of its tile, in that colour once more
  expect(fakes('::part(section) { --camera-bg: #ff000014 }', white)).toBe(true);
  expect(fakes('::part(section) { --flow-bg: #ff000014 }', white)).toBe(false);
  // the tiles of this theme are green in a section with a frame, and nearly white in one without
  expect(fakes('::part(tile-backdrop) { background: #ff000028 }')).toBe(true);
  expect(fakes('::part(tile-backdrop) { background: #ff000028 }', { ...tokens, '--tile-frameless-bg': 'var(--tile-bg)' })).toBe(false);
});

test('what lies on a tile is judged on the tiles it can be on: its ground, its icon and its name on one that starts a flow, and those and its state on a camera', () => {
  const green = { ...tokens, '--tile-bg': '#0b3d2e', '--tile-on-bg': '#0b3d2e', '--tile-frameless-bg': '#0b3d2e', '--flow-bg': '#0b3d2e', '--camera-bg': '#0b3d2e' };
  const onFlow = ['tile-inside', 'tile-backdrop', 'tile-head', 'tile-icon', 'tile-text', 'tile-name'];
  const onCamera = [...onFlow, 'tile-state'];
  for (const part of [...onFlow, 'list', 'mood', 'chart', 'tile-state', 'tile-value']) {
    const css = `::part(${part}) { background: rgb(255 0 0 / 15.5%) }`;
    expect([part, '--flow-bg', fakes(css, { ...green, '--flow-bg': '#ffffff' })]).toEqual([part, '--flow-bg', onFlow.includes(part)]);
    expect([part, '--camera-bg', fakes(css, { ...green, '--camera-bg': '#ffffff' })]).toEqual([part, '--camera-bg', onCamera.includes(part)]);
    expect([part, '--tile-frameless-bg', fakes(css, { ...green, '--tile-frameless-bg': '#ffffff' })]).toEqual([part, '--tile-frameless-bg', true]);
  }
});

test('on a tile that starts a flow each part is judged over what it lies on, and a template over its ground', () => {
  const green = { ...tokens, '--tile-bg': '#0b3d2e', '--tile-on-bg': '#0b3d2e', '--tile-frameless-bg': '#0b3d2e', '--flow-bg': '#0b3d2e', '--camera-bg': '#0b3d2e' };
  const thin = 'background: rgb(255 0 0 / 15.5%)';
  // white only on the button itself: nothing of another tile lies on that
  for (const over of ['tile-inside', 'tile-head', 'tile-icon', 'tile-name', 'tpl']) {
    expect([over, fakes(`::part(flow) { background: #ffffff } ::part(${over}) { ${thin} }`, green)]).toEqual([over, true]);
  }
  expect(fakes('::part(flow) { background: #ffffff } ::part(tile-name) { background: #123456 }', green)).toBe(false);
});

test('on a camera each part is judged over what it lies on: the frame over the ground of the inside, and the words over both', () => {
  const green = { ...tokens, '--tile-bg': '#0b3d2e', '--tile-on-bg': '#0b3d2e', '--tile-frameless-bg': '#0b3d2e', '--flow-bg': '#0b3d2e', '--camera-bg': '#0b3d2e' };
  const thin = 'background: rgb(255 0 0 / 15.5%)';
  // white only on the camera itself: nothing of another tile lies on that
  for (const over of ['tile-inside', 'tile-backdrop', 'camera-frame', 'tile-head', 'tile-icon', 'tile-name', 'tile-state']) {
    expect([over, fakes(`::part(camera) { background: #ffffff } ::part(${over}) { ${thin} }`, green)]).toEqual([over, true]);
  }
  // a frame that lets nothing through hides what is under it, but not what is over it
  expect(fakes(`::part(camera) { background: #ffffff } ::part(camera-frame) { background: #123456 } ::part(tile-name) { background: #123456 }`, green)).toBe(false);
  expect(fakes(`::part(tile-backdrop kind-camera) { background: #ffffff } ::part(camera-frame) { ${thin} }`, green)).toBe(true);
  expect(fakes(`::part(camera-frame) { background: #ffffff } ::part(tile-head kind-camera) { ${thin} }`, green)).toBe(true);
});

test('the frame of a camera is judged on a camera, under its name and state, and on no other tile', () => {
  const green = { ...tokens, '--tile-bg': '#0b3d2e', '--tile-on-bg': '#0b3d2e', '--tile-frameless-bg': '#0b3d2e', '--flow-bg': '#0b3d2e', '--camera-bg': '#0b3d2e' };
  const thin = '::part(camera-frame) { background: rgb(255 0 0 / 15.5%) }';
  for (const [name, seen] of [['--camera-bg', true], ['--flow-bg', false], ['--tile-frameless-bg', false], ['--tile-bg', false]] as const) {
    expect([name, fakes(thin, { ...green, [name]: '#ffffff' })]).toEqual([name, seen]);
  }
  expect(fakes('::part(camera-frame) { background: #ffffff } ::part(tile-name) { background: rgb(255 0 0 / 15.5%) }', green)).toBe(true);
  expect(fakes('::part(camera-frame) { background: #123456 }')).toBe(false);
});

test('the face of a template and its blocks are judged on a tile that starts a flow as well, and on no camera', () => {
  const green = { ...tokens, '--tile-bg': '#0b3d2e', '--tile-on-bg': '#0b3d2e', '--tile-frameless-bg': '#0b3d2e', '--flow-bg': '#0b3d2e', '--camera-bg': '#0b3d2e' };
  for (const part of ['tpl', 'block', ...BLOCK_PARTS]) {
    const css = `::part(${part}) { background: rgb(255 0 0 / 15.5%) }`;
    for (const [name, seen] of [['--flow-bg', true], ['--camera-bg', false], ['--tile-bg', true], ['--tile-frameless-bg', true]] as const) {
      expect([part, name, fakes(css, { ...green, [name]: '#ffffff' })]).toEqual([part, name, seen]);
    }
    expect([part, fakes(css, green)]).toEqual([part, false]);
  }
});

test('a floor plan is judged as well, each part over what it lies on: an alarm is a small label there, and nothing else may look like one', () => {
  for (const part of PLAN_PARTS) {
    for (const css of [
      `::part(${part}) { background: ${alarm} }`,
      `::part(${part} on) { background-image: linear-gradient(${alarm}, ${alarm}) }`,
      `::part(${part}) { box-shadow: inset 0 0 0 16px ${alarm} }`,
      `::part(section) { --plan-room: ${alarm} }`,
      // a tint that is only an alarm on a light ground
      `::part(page) { --section-bg: #ffffff; --plan-floor: #ffffff; --plan-room: #ffffff } ::part(${part}) { background: rgb(240 66 50 / 20%) }`,
    ]) expect([css, fakes(css)]).toEqual([css, true]);
    for (const css of [
      `::part(${part}) { background: #062010 }`, `::part(${part}) { background: var(--c-tertiary-container); color: var(--c-on-tertiary-container) }`, `::part(${part} alert) { background: ${alarm} }`,
    ]) expect([css, fakes(css)]).toEqual([css, false]);
    // the first version knows none of these
    expect(cssFakesAlarm(`::part(${part}) { background: ${alarm} }`, tokens)).toBe(false);
  }
  // CSS of somebody else, as it is before anybody allowed it
  expect(sanitizeCss(`::part(plan-value) { background: ${alarm} }`, { list: 'narrow', keyframes: 'k', version: 2 }).dashboard).toContain(alarm);
  // what lies on each other: a room on the floor, and a value on both
  const thin = 'background: rgb(240 66 50 / 11%)';
  const pale = { ...tokens, '--page-bg': '#ffffff', '--c-surface-container-low': '#ffffff', '--section-bg': '#ffffff', '--plan-floor': '#ffffff', '--plan-room': 'transparent', '--plan-plate': 'transparent' };
  for (const part of PLAN_PARTS) expect([part, fakes(`::part(${part}) { ${thin} }`, pale)]).toEqual([part, false]);
  for (const [under, on] of [['plan-room', 'plan-value'], ['plan-drawing', 'plan-item'], ['plan-room', 'plan-name'], ['plan-drawing', 'plan-room']]) {
    expect([under, on, fakes(`::part(${under}), ::part(${on}) { ${thin} }`, pale)]).toEqual([under, on, true]);
  }
  // a value of the theme that lets it through, over what own CSS draws beneath
  expect(fakes('::part(section) { --plan-floor: #ffffff; --plan-room: #f0423233 }')).toBe(true);
  // the theme by itself is not put down to own CSS, and a tile lies on no floor plan
  expect(fakes('::part(plan-name) { border-radius: 4px }', { ...tokens, '--plan-plate': alarm, '--plan-room': alarm })).toBe(false);
  expect(fakes('::part(section) { --plan-floor: #aa2222 } ::part(tile) { background: rgb(255 255 255 / 80%) }')).toBe(false);
});

test('on a floor plan a line counts too: what is there is small, and an alarm has a ring and a line of its own', () => {
  for (const part of ['plan-room', 'plan-item', 'plan-name', 'plan-value']) {
    for (const said of [`border: 16px solid ${alarm}`, `outline: 8px solid ${alarm}`, `color: ${alarm}; border: 16px solid`]) expect([part, said, fakes(`::part(${part}) { ${said} }`)]).toEqual([part, said, true]);
    expect([part, fakes(`::part(${part}) { border: 2px solid #3b6939 }`)]).toEqual([part, false]);
  }
  // around the whole drawing it stays a line, as around a section
  expect(fakes(`::part(plan-drawing) { outline: 2px solid ${alarm} }`)).toBe(false);
  // a room and what stands in it hold no letters: a colour for those is one to draw with
  for (const part of ['plan-room', 'plan-item']) expect([part, fakes(`::part(${part}) { color: ${alarm} }`)]).toEqual([part, true]);
  for (const part of ['plan-drawing', 'plan-name', 'plan-value']) expect([part, fakes(`::part(${part}) { color: ${alarm} }`)]).toEqual([part, false]);
});

test('blocks that hold nothing can lie on each other as well: together they are judged as what is seen of them', () => {
  const white = '::part(tpl) { background: #ffffff }';
  // no more than a hint of red on each, and an alarm where some of them lie on each other
  for (const [part, through] of [['block-text', '8%'], ['block-text', '5%'], ['block-chip', '10%'], ['block-image', '5%']] as const) {
    const css = `${white} ::part(${part}) { background: rgb(240 66 50 / ${through}) }`;
    expect([css, fakes(css)]).toEqual([css, true]);
  }
  // on a block that holds others too
  expect(fakes(`${white} ::part(block-layer) { background: rgb(240 66 50 / 4%) } ::part(block-text) { background: rgb(240 66 50 / 4%) }`)).toBe(true);
  // so thin that nothing is seen of it, or in another colour, however many there are
  for (const colour of ['rgb(240 66 50 / 1%)', 'rgb(59 105 57 / 8%)', '#3b6939']) expect([colour, fakes(`${white} ::part(block-text) { background: ${colour} }`)]).toEqual([colour, false]);
});

test('a filter that makes the colour of an alarm out of another one is seen', () => {
  const night = computeLook(styleOf(BUILT_IN[0]!), { seed: '#3b6939', mode: 'dark', density: 'comfortable' }, false);
  for (const [css, own] of [
    ['::part(tile-backdrop) { background: #aa918f; filter: brightness(1.5); }', tokens],
    ['::part(tile-backdrop) { background: #aa918f; filter: blur(2px) brightness(150%); }', tokens],
    ['::part(tile-backdrop) { background: #620007; filter: brightness(1.5); }', night],
    // on what it is in, however deep
    ['::part(tile-head) { filter: brightness(1.5); } ::part(tile-text) { background: #aa918f; }', tokens],
    ['::part(tile-head) { filter: brightness(1.5); } ::part(tile-name) { background: #aa918f; }', tokens],
    ['::part(tile-text) { filter: brightness(1.25); } ::part(tile-head) { filter: brightness(1.2); } ::part(tile-value) { background: #aa918f; }', tokens],
    // more than one, in the order they are written
    ['::part(tile-backdrop) { background: #8f7b79; filter: contrast(1.2) brightness(1.5) saturate(0.9); }', { ...tokens, '--tile-alert-bg': '#d8b7b4' }],
    ['::part(tile-backdrop) { background: #f7a9a0; filter: grayscale(50%) brightness(1.2); }', { ...tokens, '--tile-alert-bg': '#ffdad4' }],
    // a shadow is drawn before what is written after it
    ['::part(tile-icon) { filter: drop-shadow(0 0 8px #aa918f) brightness(1.5); }', tokens],
    // in a motion, or in the glass that lies over it
    ['@keyframes glow { to { filter: brightness(1.5); } } ::part(tile-backdrop) { background: #aa918f; animation: glow 3s; }', tokens],
    ['::part(tile) { background: #aa918f; } ::part(tile-backdrop) { backdrop-filter: brightness(1.5); }', tokens],
    ['::part(section-backdrop) { background: #aa918f; } ::part(tile-backdrop) { backdrop-filter: blur(4px) brightness(1.5); }', glass],
  ] as const) expect([css, fakes(css, own)]).toEqual([css, true]);
  for (const css of [
    '::part(tile-backdrop) { background: #aa918f; }',
    '::part(tile-backdrop) { background: #aa918f; filter: brightness(1.2); }',
    '::part(tile-backdrop) { background: #aa918f; } ::part(tile-head) { filter: brightness(1.5); }',
    '::part(tile-text) { background: #aa918f; } ::part(tile-name) { filter: brightness(1.5); }',
    '::part(tile-backdrop) { background: #062010; filter: brightness(1.5) contrast(0.8); }',
    '::part(section-backdrop) { background: #aa918f; } ::part(tile-backdrop) { backdrop-filter: brightness(1.5); }',
  ]) expect([css, fakes(css)]).toEqual([css, false]);
});

test('a part fades with what it is in', () => {
  const white = { ...tokens, '--tile-bg': '#ffffff', '--tile-on-bg': '#ffffff' };
  expect(fakes('::part(tile-head) { opacity: 0.155; } ::part(tile-text) { background: #ff0000; }', white)).toBe(true);
  expect(fakes('::part(tile-head) { opacity: 0.5; } ::part(tile-text) { opacity: 0.5; } ::part(tile-name) { background: rgb(255 0 0 / 62%); }', white)).toBe(true);
  expect(fakes('::part(tile-head) { opacity: 0.155; } ::part(tile-backdrop) { background: #ff0000; }', white)).toBe(false);
});

test('what the theme does by itself is not put down to own CSS', () => {
  const alike = { ...tokens, '--tile-bg': alarm };
  for (const css of ['::part(tile-icon) { rotate: 10deg }', '::part(page) { background: #062010 }', '::part(section) { --chip-bg: #062010 }']) {
    expect([1, 2].map((version) => cssFakesAlarm(css, alike, version)), css).toEqual([false, false]);
  }
});

test('a colour is known in every way own CSS may write it', () => {
  for (const colour of [
    'rgb(100% 85.5% 84%)', 'hsl(6, 100%, 92%)', 'hsl(6deg 100% 92% / 1)', 'hwb(6 84% 0%)', 'lab(90.0 13.6 7.7)', 'lch(90.0 15.6 29.5)', 'oklab(0.917 0.0378 0.0195)', 'oklch(0.917 0.0425 27.3)',
    'oklch(91.7% 0.0425 0.0758turn)', 'color-mix(in srgb, #ff0000, #ffffff 84.5%)', 'color-mix(in oklch, #ffdad6, #ffdad6)', 'color-mix(in srgb, var(--c-primary) 0%, #ffdad6)',
  ]) {
    const css = `::part(tile-backdrop) { background: ${colour} }`;
    expect([css, fakes(css)]).toEqual([css, true]);
  }
  for (const colour of ['hsl(150, 60%, 20%)', 'oklch(0.7 0.15 150)', 'lab(50 -40 30)', 'color-mix(in oklch, #062010, #3b6939)']) expect(fakes(`::part(tile-backdrop) { background: ${colour} }`), colour).toBe(false);
  // by night an alarm is dark red
  const night = computeLook(styleOf(BUILT_IN[0]!), { seed: '#3b6939', mode: 'dark', density: 'comfortable' }, false);
  expect(night['--c-error-container']).toBe('#93000a');
  expect(fakes('::part(tile-backdrop) { background: darkred }', night)).toBe(true);
  // the colour of its letters, painted
  expect(fakes(`::part(tile-backdrop) { color: ${alarm}; background: currentColor }`)).toBe(true);
});

test('glass that is left out for a device that draws sparingly gets a plain colour, which counts as well', () => {
  const css = '::part(tile-backdrop) { backdrop-filter: blur(12px) }';
  expect(fakes(css)).toBe(false);
  expect(fakes(css, { ...tokens, '--c-surface-container': alarm, '--tile-bg': alarm })).toBe(true);
});

test('a picture that is written out is not looked into', () => {
  expect(fakes('::part(tile-backdrop) { background-image: url("data:image/png;base64,iVBORw0KGgo=") }')).toBe(false);
});

// ----- the files of the house -----

/** What is known of each: the colours it has most of, and what they are together. */
const HOUSE: Record<string, readonly string[]> = {
  rood: [alarm, '#a01010', '#f0c0b8', '#803030', '#e0a8a0'], samen: ['#ff8080', '#ffffff', '#ffc0b0', '#fff0f0', alarm], laatste: ['#2050a0', '#3060b0', '#102040', alarm, '#305080'],
  blauw: ['#2050a0', '#3060b0', '#102040', '#8090c0', '#305080'], bruin: ['#aa918f'], onbekend: [],
};
const pictures = (name: string): readonly string[] => HOUSE[name] ?? [];
const shown = (css: string, own: Record<string, string> = tokens): boolean => cssFakesAlarm(css, own, 2, pictures);
/** Every place of a tile that CSS can give a picture, and every place that is seen through one. */
const ON_TILE = ['tile-icon', 'tile-inside', 'tile-backdrop', 'tile-head', 'tile-text', 'tile-picture', 'tile-name', 'tile-state', 'tile-value', 'camera-frame', 'tpl', 'block', ...BLOCK_PARTS];
const UNDER_TILE = ['page', 'page-backdrop', 'popup-backdrop', 'section', 'section-backdrop'];
const PLACES = PART_NAMES.flatMap((part) => ['', '::before', '::after'].map((pseudo) => [part, pseudo] as const))
  .map(([part, pseudo]) => ({ part, css: (name: string) => `::part(${part})${pseudo} { ${pseudo ? 'content: ""; ' : ''}background-image: url("asset:${name}") }` }))
  .filter(({ css }) => sanitizeCss(css('rood'), { list: 'wide', keyframes: 'k', version: 2, assets: NAMED_ASSETS }).dashboard.includes('asset:rood'));

test('a file in the colour of an alarm is seen in every place where CSS can put a picture on a tile, or under one', () => {
  expect(new Set(PLACES.map(({ part }) => part).filter((part) => /^(tile|camera|tpl|block)/.test(part)))).toEqual(new Set(ON_TILE));
  expect(PLACES.length).toBeGreaterThan(40);
  for (const { part, css } of PLACES) {
    expect([css('rood'), shown(css('rood'))]).toEqual([css('rood'), ON_TILE.includes(part)]);
    expect([css('rood'), shown(css('rood'), glass)]).toEqual([css('rood'), [...ON_TILE, ...UNDER_TILE].includes(part)]);
    expect([css('blauw'), shown(css('blauw'), glass)]).toEqual([css('blauw'), false]);
  }
});

test('any of its colours counts, and what they are together; a file without colours, or that is not here, says nothing', () => {
  for (const [name, seen] of [['rood', true], ['samen', true], ['laatste', true], ['blauw', false], ['onbekend', false], ['weg', false]] as const) {
    expect(shown(`::part(tile-backdrop) { background-image: url("asset:${name}") }`), name).toBe(seen);
  }
  // nobody said anything of the files
  expect(cssFakesAlarm('::part(tile-backdrop) { background-image: url("asset:rood") }', tokens, 2)).toBe(false);
});

test('a file counts however it is written, and through a filter; as a mask it paints nothing, also where it moves', () => {
  for (const css of [
    '::part(tile-backdrop) { background-image: url("\\61sset:rood") }',
    "::part(tile-backdrop) { background-image: url('asset:rood') }",
    '::part(tile-backdrop) { background-image: url(asset:rood) }',
    '::part(tile-backdrop) { background-image: url("asset:bruin"); filter: brightness(1.5) }',
    '::part(tile-inside)::before { content: ""; background-image: url("asset:blauw"); background-image: url("asset:rood") }',
  ]) expect([css, shown(css)]).toEqual([css, true]);
  for (const css of [
    '::part(tile-icon) { mask-image: url("asset:rood") }',
    '::part(tile-name) { mask-image: url("asset:rood") }',
    '::part(tile-backdrop) { mask-image: url("asset:rood"); background-color: #062010 }',
    '@keyframes cut { to { mask-image: url("asset:rood") } } ::part(tile-backdrop) { background-color: #062010; animation: cut 3s }',
    '::part(tile-backdrop) { background-image: url("asset:bruin") }',
    '::part(tile-icon alert) { background-image: url("asset:rood") }',
    '/* ::part(tile-backdrop) { background-image: url("asset:rood") } */ ::part(tile-name) { letter-spacing: 1px }',
  ]) expect([css, shown(css)]).toEqual([css, false]);
});

test('the photo of a theme behind the page counts through a tile that can be seen through, as far as its veil lets it', () => {
  const withPhoto = (veil: string, own: Record<string, string> = glass, name = 'rood') => ({ ...own, '--page-photo': `asset:${name}`, '--page-veil': veil });
  const css = '::part(tile-name) { letter-spacing: 1px }';
  expect([withPhoto('0%'), withPhoto('10%'), withPhoto('90%')].map((own) => shown(css, own))).toEqual([true, true, false]);
  expect(shown(css, withPhoto('0%', glass, 'blauw'))).toBe(false);
  expect(shown(css, withPhoto('0%', glass, 'weg'))).toBe(false);
  // not through the tiles of the theme, until its CSS makes them see-through
  expect(shown(css, withPhoto('0%', tokens))).toBe(false);
  expect(shown('::part(tile), ::part(section) { background: transparent }', withPhoto('0%', tokens))).toBe(true);
  expect(shown('::part(tile), ::part(section) { background: transparent }', withPhoto('90%', tokens))).toBe(false);
  // nor through any other tile, until its own background is see-through
  for (const name of GROUNDS_OF_KINDS) {
    expect([name, shown(css, { ...withPhoto('0%', tokens), [name]: 'transparent' })]).toEqual([name, true]);
    expect([name, shown(css, { ...withPhoto('90%', tokens), [name]: 'transparent' })]).toEqual([name, false]);
  }
});

test('a veil that is measured can be any from the weakest that leaves the colours of the photo readable', () => {
  const css = '::part(tile-name) { letter-spacing: 1px }';
  const night = { ...computeLook(styleOf(BUILT_IN[0]!), { seed: '#3b6939', mode: 'dark', density: 'comfortable' }, false), '--tile-bg': 'transparent', '--section-bg': 'transparent', '--page-photo': 'asset:x', '--page-veil': 'auto' };
  const seen = (own: Record<string, string>, colours: string[]): boolean => cssFakesAlarm(css, own, 2, () => colours);
  // the dark red of an alarm by night, on which the text of the page reads as it is
  expect(seen(night, ['#93000a'])).toBe(true);
  // the pale one of the day needs a veil that hides it there
  expect(seen(night, [alarm])).toBe(false);
  expect(seen({ ...glass, '--page-photo': 'asset:x', '--page-veil': 'auto' }, [alarm])).toBe(true);
  expect(seen({ ...glass, '--page-photo': 'asset:x', '--page-veil': 'auto' }, ['#24402a', '#5a7a48'])).toBe(false);
});

test('a theme without CSS as well: danger does not stand out on tiles through which such a photo is seen', () => {
  const behind = (own: Record<string, string>): boolean => dangerStandsOut(own, photoGrounds(own, pictures));
  const photo = { '--page-photo': 'asset:rood', '--page-veil': '0%' };
  expect(behind({ ...glass, ...photo })).toBe(false);
  expect(behind({ ...glass, ...photo, '--page-veil': '90%' })).toBe(true);
  expect(behind({ ...glass, ...photo, '--page-photo': 'asset:blauw' })).toBe(true);
  expect(behind({ ...tokens, ...photo })).toBe(true);
  // any other plain tile as well, on the section or on the page itself
  for (const name of [...GROUNDS_OF_KINDS, '--tile-on-bg']) {
    expect([name, behind({ ...tokens, ...photo, [name]: 'transparent' })]).toEqual([name, false]);
    expect([name, behind({ ...tokens, ...photo, [name]: 'transparent', '--page-veil': '90%' })]).toEqual([name, true]);
    expect([name, behind({ ...tokens, ...photo, [name]: 'transparent', '--page-photo': 'asset:blauw' })]).toEqual([name, true]);
    // what the theme makes of it by itself is not put down to the photo
    expect([name, behind({ ...tokens, ...photo, [name]: alarm })]).toEqual([name, true]);
    expect([name, behind({ ...tokens, [name]: 'transparent' })]).toEqual([name, true]);
  }
  for (const name of ['none', 'asset:weg', 'asset:onbekend', 'https://example.com/rood.png']) expect(photoGrounds({ ...glass, ...photo, '--page-photo': name }, pictures), name).toEqual([]);
});

test('a tile in a section without a frame lets more of the photo through than one in a frame, and is judged by that', () => {
  const glas = BUILT_IN.find((file) => file.id === 'glas')!;
  const look = (colours: readonly string[]): boolean => {
    const own = { ...computeLook(styleOf(glas), { seed: '#3b6939', mode: 'light', density: 'comfortable' }, false), '--page-photo': 'asset:x', '--page-veil': '20%' };
    // the framed tile is no reason to warn
    expect(dangerStandsOut({ ...own, '--tile-frameless-bg': 'var(--c-surface-container-high)' }, photoGrounds(own, () => colours))).toBe(true);
    return dangerStandsOut(own, photoGrounds(own, () => colours));
  };
  expect(look(['#ff8fa3', '#ffb3c1', '#ff758f', '#ffccd5', '#ff9fb0'])).toBe(false);
  expect(look(['#2050a0', '#3060b0', '#8090c0'])).toBe(true);
});

test('a file looks like an alarm when it is mostly the red of one: what it has most of, or all of it together', () => {
  const red = tokens['--c-error']!;
  expect(looksLikeAlarm({ colours: [alarm, '#2050a0'], average: '#8090c0' }, tokens)).toBe(true);
  expect(looksLikeAlarm({ colours: ['#ff8080', '#ffffff'], average: alarm }, tokens)).toBe(true);
  expect(looksLikeAlarm({ colours: [red] }, tokens)).toBe(true);
  // some red in it is not enough
  expect(looksLikeAlarm({ colours: ['#2050a0', alarm, red], average: '#8090c0' }, tokens)).toBe(false);
  expect(looksLikeAlarm({ colours: ['#2050a0'], average: '#305080' }, tokens)).toBe(false);
  expect(looksLikeAlarm({}, tokens)).toBe(false);
  // by the alarm of this theme, and by plain colours without a theme
  const night = computeLook(styleOf(BUILT_IN[0]!), { seed: '#3b6939', mode: 'dark', density: 'comfortable' }, false);
  expect([looksLikeAlarm({ colours: ['#93000a'] }, tokens), looksLikeAlarm({ colours: ['#93000a'] }, night)]).toEqual([false, true]);
  expect(looksLikeAlarm({ colours: ['#ffdad6'] }, { '--tile-alert-bg': '#ffdad6' })).toBe(true);
});

test('without its version it is read as the first, which knows none of these parts', () => {
  expect(cssFakesAlarm(`::part(tile-backdrop) { background: ${alarm} }`, tokens)).toBe(false);
  expect(cssFakesAlarm('::part(tile) { background: rgb(255 0 0 / 15.5%) }', tokens)).toBe(false);
});

// ----- the CSS of one template: its own names are on blocks -----

const TEMPLATE_NAMES: ReadonlyMap<string, readonly string[]> = new Map([
  ['tpl', ['tpl']], ['block', ['block-row', 'block-text']], ['block-row', ['block-row']], ['block-text', ['block-text']], ['kop', ['block-text']], ['rij', ['block-row']],
]);
const fakesInside = (css: string, own: Record<string, string> = tokens): boolean => cssFakesAlarm(css, own, 2, pictures, TEMPLATE_NAMES);

test('a block of a template in the colour of an alarm is a fake alarm, whatever it is called there', () => {
  for (const css of [
    ...['tpl', 'block', 'block-text', 'kop', 'rij'].flatMap((name) => [`::part(${name}) { background: ${alarm} }`, `::part(${name}) { box-shadow: inset 0 0 0 16px ${alarm} }`, `::part(${name})::before { content: ""; background: ${alarm} }`]),
    '::part(kop)::before { content: ""; background-image: url("asset:rood") }',
    // a value of the theme that it sets, and one it paints with
    `::part(rij) { --tile-bg: ${alarm} }`, `::part(rij) { --c-primary-container: ${alarm} } ::part(kop) { background: var(--c-primary-container) }`,
    // through each other, under one name and under two
    '::part(tpl) { background: #ffffff } ::part(rij) { background: rgb(240 66 50 / 11%) } ::part(kop) { background: rgb(240 66 50 / 11%) }',
    '::part(kop) { background: #aa918f } ::part(rij) { filter: brightness(1.5) }',
    '::part(kop) { background: #aa918f } ::part(block-text) { filter: brightness(1.5) }',
    `@keyframes gloed { to { background: ${alarm} } } ::part(kop) { animation: gloed 3s }`,
  ]) expect([css, fakesInside(css)]).toEqual([css, true]);
  for (const css of ['::part(kop) { background: #062010; color: #fff }', '::part(tpl) { background: linear-gradient(#0b3d2e, #052) }', `::part(nope), ::part(tile) { background: ${alarm} }`, `::part(kop) { color: ${alarm} }`, '']) expect([css, fakesInside(css)]).toEqual([css, false]);
});

test('a bar is filled in the colour of its letters, so that colour is one to paint with, also when what it is in says it', () => {
  const names = (...kinds: string[]): ReadonlyMap<string, readonly string[]> => new Map(Object.entries({ tpl: ['tpl'], block: kinds, ...Object.fromEntries(kinds.map((kind) => [kind, [kind]])), vol: kinds.slice(-1), om: kinds.slice(0, 1) }));
  const [withBar, without] = [names('block-row', 'block-text', 'block-bar'), names('block-row', 'block-text')];
  const large = 'position: absolute; inset: -40px; width: 900px; height: 400px; border-radius: 0';
  for (const css of [
    `::part(block-bar) { color: ${alarm}; ${large} }`, `::part(vol) { color: ${alarm}; ${large} }`, `::part(tpl) { color: ${alarm} } ::part(block-bar) { height: 400px }`, `::part(block) { color: ${alarm} }`, `::part(om) { color: ${alarm} }`,
    `@keyframes gloed { to { color: ${alarm} } } ::part(vol) { animation: gloed 3s }`, `@keyframes gloed { to { color: ${alarm} } } ::part(tpl) { animation: gloed 3s }`,
    '::part(tpl) { background: #ffffff; color: rgb(240 66 50 / 20.85%) }', '::part(tpl) { color: #aa918f } ::part(vol) { filter: brightness(1.5) }',
  ]) expect([css, cssFakesAlarm(css, tokens, 2, pictures, withBar)]).toEqual([css, true]);
  for (const css of [`::part(block-text) { color: ${alarm} }`, '::part(vol) { color: #062010 }', `::part(vol) { color: ${tokens['--c-error']} }`]) expect([css, cssFakesAlarm(css, tokens, 2, pictures, withBar)]).toEqual([css, false]);
  // letters alone fill nothing
  for (const css of [`::part(tpl) { color: ${alarm} }`, `::part(om) { color: ${alarm} }`]) expect([css, cssFakesAlarm(css, tokens, 2, pictures, without)]).toEqual([css, false]);
  // own CSS of the page: any template can have a bar
  for (const part of ['block-bar', 'block', 'block-row', 'tpl']) expect([part, cssFakesAlarm(`::part(${part}) { color: ${alarm} }`, tokens, 2)]).toEqual([part, true]);
  for (const part of ['block-text', 'block-name', 'tile-name', 'tile-icon']) expect([part, cssFakesAlarm(`::part(${part}) { color: ${alarm} }`, tokens, 2)]).toEqual([part, false]);
});

test('so is an icon of a template, by itself or on a pill or in the place of a photo, and the line of a ring: the drawing of one can be solid, and all of these be made larger', () => {
  const names = (...kinds: string[]): ReadonlyMap<string, readonly string[]> => new Map(Object.entries({ tpl: ['tpl'], block: kinds, ...Object.fromEntries(kinds.map((kind) => [kind, [kind]])) }));
  const fakes = (css: string, ...kinds: string[]): [string, boolean] => [css, cssFakesAlarm(css, tokens, 2, pictures, names(...kinds))];
  for (const kind of ['block-icon', 'block-chip', 'block-image', 'block-ring']) {
    const css = `::part(${kind}) { color: ${alarm}; transform: scale(30) }`;
    expect(fakes(css, 'block-row', kind)).toEqual([css, true]);
    expect([kind, cssFakesAlarm(css, tokens, 2)]).toEqual([kind, true]);
  }
  // a pill has a colour of its own, whatever it is in; what stands for a photo that is shown whole has the one around it
  const around = `::part(tpl) { color: ${alarm} }`;
  for (const kind of ['block-icon', 'block-image', 'block-ring']) expect([kind, ...fakes(around, 'block-row', kind)]).toEqual([kind, around, true]);
  expect(fakes(around, 'block-row', 'block-chip')).toEqual([around, false]);
});

test('so are the line of a chart and what lies under it, by itself or in what holds it', () => {
  const chart: ReadonlyMap<string, readonly string[]> = new Map([['tpl', ['tpl']], ['block', ['block-chart']], ['block-chart', ['block-chart']]]);
  for (const css of [`::part(tpl) { color: ${alarm} }`, `::part(block-chart) { color: ${alarm}; height: 400px }`, `::part(block) { color: ${alarm} }`]) expect([css, cssFakesAlarm(css, tokens, 2, pictures, chart)]).toEqual([css, true]);
  expect(cssFakesAlarm('::part(block-chart) { color: #062010 }', tokens, 2, pictures, chart)).toBe(false);
  expect(cssFakesAlarm(`::part(tile) { color: ${alarm} } ::part(block-chart) { height: 400px }`, tokens, 2)).toBe(true);
});

test('a template begins with the letters of its tile: own CSS that gives those the colour of an alarm may not make a bar, an icon or a ring of it', () => {
  const letters = (part: string): string => `::part(${part}) { color: ${alarm} }`;
  for (const part of ['tile', 'tile-inside', 'flow']) {
    for (const larger of ['::part(block-bar) { height: 400px }', '::part(block-icon) { transform: scale(4) }', '::part(block-ring) { transform: scale(4) }', '::part(block-stack) { transform: scale(4) }']) {
      const css = `${letters(part)} ${larger}`;
      expect([css, cssFakesAlarm(css, tokens, 2)]).toEqual([css, true]);
    }
    // by itself it says something of letters, and what a template has in that colour stays small
    expect([part, cssFakesAlarm(letters(part), tokens, 2)]).toEqual([part, false]);
    expect([part, cssFakesAlarm(`${letters(part)} ::part(tile-name) { font-size: 20px }`, tokens, 2)]).toEqual([part, false]);
  }
});

test('the same words are judged anew for other names', () => {
  const css = `::part(kop) { background: ${alarm} }`;
  expect(cssFakesAlarm(css, tokens, 2, pictures)).toBe(false);
  expect(fakesInside(css)).toBe(true);
  expect(cssFakesAlarm(css, tokens, 2, pictures, new Map([['tpl', ['tpl']]]))).toBe(false);
});

test('as many blocks are looked through as a template can have in each other', () => {
  expect(MOST_IN_EACH_OTHER).toBe(TEMPLATE_LIMITS.depth);
});
