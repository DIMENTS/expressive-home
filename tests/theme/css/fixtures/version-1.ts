import { MOVING, WIDE, type Spec } from '../../../../src/theme/css/allowed';

/** Own CSS as people write it, and as nobody should: what version 1 makes of each of these may never change. */
export interface Example { name: string; css: string }

// ----- whole themes, as they are in houses now -----

const NEWSPAPER = `/* Krant: a newspaper, with rules between the sections */
::part(section) { border-radius: 0; }
::part(section-title) { border-bottom: 3px double #8a8172; padding-bottom: 4px; }
::part(tile) { border-bottom: 1px solid #cfc4ae; border-radius: 0; }
::part(hero-stat) { border-radius: 0; }
::part(greeting) { letter-spacing: -1px; }
/* italic titles work once they are allowed */
::part(section-title) { font-style: italic; }`;

const TERMINAL = `/* Terminal: letters of a typewriter, green on black */
::part(page) { font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace; }
::part(section-title) { letter-spacing: 1px; }
::part(tile-name) { color: #e2fbe9; }
::part(tile on) { border-color: #5ff28c; }
::part(greeting) { color: #c9ffd9; }
/* the glow works once it is allowed */
::part(hero-number) { text-shadow: 0 0 8px #5ff28c; }
::part(tile-name on) { text-shadow: 0 0 6px #2f9e57; }`;

const BLUEPRINT = `/* Blueprint: technical drawing grid and crisp rules */
::part(page) { font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace; }
::part(section) { border-radius: 2px; }
::part(section-title) { letter-spacing: 0.8px; text-transform: uppercase; }
::part(tile) { border-radius: 2px; }
::part(hero-stat) { border-radius: 2px; border: 1px solid #4f86d1; }
/* grid paper lines work once Everything is allowed */
::part(page) { background-image: url("data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNCIgaGVpZ2h0PSIyNCI+PHBhdGggZD0iTTI0IDBIMHYyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmZmZmZmIiBzdHJva2Utb3BhY2l0eT0iMC4xMiIgc3Ryb2tlLXdpZHRoPSIxIi8+PC9zdmc+"); }`;

const STUDIO = `/* Studio: industrial grid, crisp typography and tactile dividers */
::part(section) { border-radius: 6px; }
::part(section-title) { letter-spacing: 0.6px; text-transform: uppercase; }
::part(tile) { border-radius: 6px; }
::part(hero-stat) { border-radius: 4px; }
::part(greeting) { letter-spacing: -0.6px; }
/* subtle bevel works once Everything is allowed */
::part(tile) { box-shadow: inset 0 1px 0 rgba(255,255,255,0.22); }`;

/** As wide as the wide list goes, with everything beside it that must not work. */
const WIDEST = `::part(page), ::part(section), ::part(tile), ::part(tile-name), ::part(tile-state), ::part(tile-icon), ::part(rail-item) {
  background: #00ff00; color: #00ff00; border: 16px solid #00ff00; box-shadow: inset 0 0 64px 16px #00ff00, inset 16px 16px 64px 16px #00ff00; text-shadow: 16px 16px 64px #00ff00;
  transition: background-color 2s, color 2s, box-shadow 2s;
  padding: 64px; font-size: .75em; letter-spacing: -4px; opacity: 0; transform: scale(0); display: none; position: fixed; z-index: 9; margin: -400px;
}
::part(tile)::before { content: ""; padding: 64px; background: #00ff00; }
::part(section) { --tile-alert-bg: #00ff00; --hold-step: 1ms; --target-min: 0px; }`;

/** Plain tiles in the red of an alarm, by day and by night: the page warns about these. */
const RED_BY_DAY = '::part(tile) { background: #ffdad6; }';
const RED_BY_NIGHT = '::part(tile off) { box-shadow: inset 0 0 0 16px #93000a; }';

// ----- every property, with values made from the list itself -----

const PICTURE = 'url(data:image/png;base64,AAAA)';
const FRAMES = '@keyframes glow { from { color: #111111; } to { color: #222222; } }';
/** What hardly any property takes, whatever its values are made of. */
const NEVER = ['', 'inherit', 'nonsense', '12zz', '1vw', 'calc(1px + 1px)', 'var(--nope)', 'attr(title)', 'expression(1)', 'url(https://example.com/a.png)', '"a;b"', '{}', '1px / 1px'];

const written = (value: number): string => String(Number(value.toFixed(3)));

/** On both bounds, and just past them. */
const around = (range: readonly [number, number] | undefined, step: number, unit: string, factor = 1): string[] =>
  (range ? [range[0], range[1], range[0] - step, range[1] + step].map((value) => `${written(value / factor)}${unit}`) : []);

/** Per kind of piece the values it may have, on its bounds and past them, and broken ones; the first of all always works. */
function valuesOf(spec: Spec): string[] {
  if (spec.shadow) {
    return [
      'none', '0 0 #123456', '16px 16px 64px #123456', '-16px -16px 0 var(--c-primary)', '1em 1em 4em #123456', '1px 1px #111111, 2px 2px #222222', 'inset 0 0 64px 16px #123456', '0 0 0 -16px #123456',
      '17px 0 #123456', '0 -17px #123456', '0 0 65px #123456', '0 0 -1px #123456', '1.1em 0 #123456', '0 0 0 17px #123456', '0 0 0 -17px #123456',
      '1px #123456', '1px 1px 1px 1px 1px #123456', '1px 1px #111111 #222222', '1px 1px url(x)', 'inset inset 0 0 #123456', ...NEVER,
    ];
  }
  if (spec.pieces.includes('empty-string')) return ['""', "''", '"x"', '"" ""', 'none', 'counter(x)', ...NEVER];
  const has = (piece: Spec['pieces'][number]): boolean => spec.pieces.includes(piece);
  const most = spec.maxTime ?? 60_000;
  const values = [
    ...(has('colour') ? ['#ABCDEF', 'tomato', 'var(--c-primary)', 'rgb(1 2 3 / 40%)', '#12345', 'var(--c-error)', 'rgb(1, x, 3)'] : []),
    ...(spec.em ? around(spec.em, 0.01, 'em') : has('length') ? [...around(spec.length, 1, 'px'), ...around(spec.length, 1, 'rem', 16)] : []),
    ...(has('percentage') ? around(spec.percentage, 1, '%') : []),
    ...(has('number') ? around(spec.number, 0.01, '') : []),
    ...(has('time') ? [...around([0, most], 1, 'ms'), ...around([0, most], 1, 's', 1000), '1s 1s'] : []),
    ...(spec.keywords ?? []),
    ...(has('family') ? ['serif', '"Some Face"', `"${'a'.repeat(64)}"`, `"${'a'.repeat(65)}"`, 'a'.repeat(400), 'a'.repeat(401), '"Some/Face"', '\\31 face'] : []),
    ...(has('gradient') ? ['linear-gradient(90deg, #111111, #222222 50%)', 'linear-gradient(#111111 2001px, #222222)', 'linear-gradient(url(x), #222222)', 'image-set("a.png" 1x)'] : []),
    ...(spec.animation ? ['glow', 'unknown'] : []),
    ...(spec.transition ? [...MOVING, 'all', 'opacity', 'padding'] : []),
    ...(spec.slash ? ['#123456 center / cover no-repeat'] : []),
  ];
  return [...values, `${values[0]!} ${values[1]!}`, `${values[0]!}, ${values[1]!}`, ...NEVER];
}

const declared = (part: string, name: string, values: readonly string[]): string => [`::part(${part}) {`, ...values.map((value) => `  ${name}: ${value};`), '}'].join('\n');

function propertyExample([name, spec]: [string, Spec]): Example {
  const pictures = spec.pieces.includes('picture') ? [declared('page', name, [PICTURE, `${PICTURE} no-repeat`, 'url("data:text/html,x")', 'url(data:image/png;base64,A A)']), declared('chip', name, [PICTURE])] : [];
  return { name: `property ${name}`, css: [declared('chip', name, valuesOf(spec)), ...pictures, ...(spec.animation ? [FRAMES] : [])].join('\n') };
}

const PROPERTIES: readonly Example[] = Object.entries(WIDE).map(propertyExample);

/** What each kind of part takes: one that holds tiles, a tile, a surface, one with text, and those of the rest screen. */
const EVERY_PROPERTY = ['page', 'tile', 'section', 'chip', 'rest', 'rest-clock']
  .map((part) => [`::part(${part}) {`, ...Object.entries(WIDE).map(([name, spec]) => `  ${name}: ${valuesOf(spec)[0]!};`), '}'].join('\n')).join('\n');

/** What is on no list. */
const NO_PROPERTY = declared('tile', 'opacity', ['0']) + [
  'display: none', 'visibility: hidden', 'filter: blur(9px)', 'transform: scale(0)', 'position: fixed', 'inset: 0', 'z-index: 9', 'margin: -40px', 'order: -1', 'width: 0', 'height: 0', 'overflow: hidden',
  'pointer-events: none', 'clip-path: inset(50%)', 'mask-image: none', 'mix-blend-mode: difference', 'backdrop-filter: blur(4px)', 'grid-area: 1', 'grid-template-columns: 1fr', 'align-self: end',
  'container-type: size', 'outline-offset: -40px', 'transition-delay: 1s', 'animation-fill-mode: both', '-webkit-text-fill-color: red', 'behavior: url(x.htc)',
].map((declaration) => `\n::part(tile-name) { ${declaration}; color: #123456; }`).join('');

// ----- every part, every state -----

/** The names as they are in version 1: written out, so that a longer list of names never changes these examples. */
const PARTS = [
  'page', 'rail', 'rail-item', 'nav-bar', 'nav-item', 'header', 'greeting', 'date', 'chip', 'section', 'section-title', 'section-count',
  'hero', 'hero-title', 'hero-number', 'hero-unit', 'hero-line', 'hero-stat', 'tile', 'tile-icon', 'tile-name', 'tile-state', 'tile-value',
  'slider', 'slider-fill', 'slider-track', 'flow', 'chart', 'chart-line', 'chart-area', 'mood', 'person', 'variable', 'timeline-item', 'chart-strip',
  'rest', 'rest-clock', 'rest-date', 'rest-weather', 'rest-stat', 'kiosk-lock', 'wall-message', 'camera', 'camera-badge', 'camera-meta',
];
const STATES = ['on', 'off', 'alert', 'warn', 'unavailable', 'wide', 'active', 'own-colour', 'night', 'frameless', 'panel'];

/** Per part what it takes that not every part does: letter sizes, room, a picture and decoration. */
const EVERY_PART = PARTS.map((part) => `::part(${part}) { color: #123456; font-size: 1.5em; padding: 8px; background-image: ${PICTURE}; }\n::part(${part}):hover::before { content: ""; }`).join('\n');

const EVERY_STATE = [
  ...PARTS.map((part) => `::part(${part} ${STATES.join(' ')}) { color: #123456; }`),
  ...['tile', 'section', 'rest'].map((part) => `${STATES.flatMap((state) => [`::part(${part} ${state})`, `::part(${state} ${part})`]).join(', ')} { color: #123456; }`),
].join('\n');

const SELECTORS = [
  '::part(tile):hover', '::part(tile):active', '::part(tile):focus-visible', '::part(tile-icon)::before', '::part(tile-icon)::after', '::part(tile-icon on):active::after', '::PART(TILE ON):HOVER', '::part( tile )', '::part(t\\69 le)',
  '::part(tile), ::part(rest-clock), ::part(nope), ::part(chip)', '::part(tile), ::part(section), ::part(page)',
  '::part(tile):focus', '::part(tile):visited', '::part(tile):not(.x)', '::part(tile):hover:active', '::part(tile):before', '::part(tile-icon)::marker', '::part(tile-icon)::before:hover', '::part(tile)::before',
  '::part()', '::part(on)', '::part(tile tile-name)', '::part(tile unknown)', '::part(tile, chip)', '::part(nope)', '::part(tile-head)', '::part(tile free)', '::part(tile kind-light)', '::part(tile-inside)',
  ':part(tile)', '::slotted(x)', '*', 'body', ':host', ':root', 'mh-app', 'mh-app::part(tile)', '.tile', '#tile', '[part="tile"]', '::part(tile) div', 'div ::part(tile)', '::part(tile) > a', '::part(tile) + ::part(tile)', '&', '',
].map((selector) => `${selector} { color: #123456; padding: 8px; }`).join('\n');

// ----- values that belong to more than one property -----

const COLOURS = declared('chip', 'color', [
  '#fff', '#FFFF', '#ffffff', '#ffffff80', '#ff', '#ggg', 'white', 'CurrentColor', 'transparent', 'rebeccapurple', 'canvas', 'ButtonFace',
  'rgb(1, 2, 3)', 'rgba(1, 2, 3, .5)', 'rgb(10% 20% 30%)', 'hsl(120deg 50% 50%)', 'HSLA(.5turn, 50%, 50%, 1)', 'hwb(1rad 0% 0%)', 'lab(50% 1 1)', 'lch(50% 1 none)', 'oklab(.5 .1 .1)', 'oklch(.5 .1 120)', 'color(srgb 1 0 0)', 'rgb(1px 2 3)', 'rgb(from red r g b)', 'light-dark(red, blue)', 'device-cmyk(0 0 0 0)',
  'color-mix(in srgb, #fff 20%, var(--c-surface))', 'color-mix(in oklch longer hue, red, blue 0%)', 'color-mix(in srgb, red 101%, blue)', 'color-mix(srgb, red, blue)', 'color-mix(in srgb, red)',
  'color-mix(in srgb, color-mix(in srgb, color-mix(in srgb, red, blue), blue), blue)', 'color-mix(in srgb, color-mix(in srgb, color-mix(in srgb, color-mix(in srgb, red, blue), blue), blue), blue)',
  'var(--c-primary)', 'var( --tile-bg )', 'var(--tile-alert-bg)', 'var(--c-error-container)', 'var(--hold-step)', 'var(--c-primary, red)', 'var(c-primary)', 'red blue', 'red !important', 'red ! important', 'red !default',
]);

const GRADIENTS = declared('page', 'background-image', [
  'linear-gradient(red, blue)', 'linear-gradient(to top right, red 0, blue 100%)', 'linear-gradient(in oklch longer hue, red, blue)', 'repeating-linear-gradient(.25turn, red 0 2px, transparent 2px 4em)',
  'radial-gradient(circle closest-side at 10% 20px, red, color-mix(in srgb, red, blue) 40%)', 'repeating-radial-gradient(red, blue 8px)', 'conic-gradient(from 90deg at center, red 0deg, blue 1turn)', 'repeating-conic-gradient(red 0 25%, blue 0 50%)',
  'linear-gradient(red, blue), linear-gradient(blue, red)', 'linear-gradient(red 1vw, blue)', 'linear-gradient(calc(1deg), red, blue)', 'linear-gradient(red -2000px, blue 2000px)', 'linear-gradient(red 5, blue)', '-webkit-linear-gradient(red, blue)', 'element(#x)', 'cross-fade(red, blue)',
]);

const PICTURES = declared('page', 'background-image', [
  'url("data:image/svg+xml,%3Csvg%3E")', 'url( data:image/webp;base64,AAAA )', 'url("data:image/avif;base64,AA==")', 'url("data:image/bmp;base64,AAAA")', 'url("data:image/png,<svg>")', 'url("//example.com/a.png")', 'url(a.png)', 'url("asset:a")', 'url("blob:x")', 'url()', 'src("data:image/png;base64,AAAA")',
  `url("data:image/png;base64,${'A'.repeat(32_768 - 'url("data:image/png;base64,")'.length)}")`, `url("data:image/png;base64,${'A'.repeat(32_769 - 'url("data:image/png;base64,")'.length)}")`,
]) + `\n::part(page), ::part(hero) { background: ${PICTURE} center / cover; }\n::part(page), ::part(tile) { background: ${PICTURE}; color: #123456; }`;

const OWN_VALUES = ['section', 'tile alert'].map((part) => [`::part(${part}) {`,
  '  --tile-bg: #FFFFFF;', '  --tile-bg: var(--c-surface);', '  --c-primary: #123456;', '  --tile-radius: 12px;', '  --tile-outline-width: 2px;', '  --press-scale: 1;', '  --weight-strong: 700;', '  --motion-effects: 200ms;',
  '  --tile-bg: url(x);', '  --tile-bg: ;', '  --tile-radius: 9999px;', '  --tile-outline-width: 1e3px;', '  --tile-alert-bg: green;', '  --c-error: green;', '  --hold-step: 1ms;', '  --target-min: 0px;', '  --nope: 1;', '  --: 1;', '  --TILE-BG: #123456;',
  '}'].join('\n')).join('\n');

// ----- rules that hold rules -----

const RULE = '::part(tile) { color: #123456; } ::part(rest) { color: #654321; }';
const MEDIA = [
  '(prefers-color-scheme: dark)', '(prefers-color-scheme:light) and (min-width: 600px)', 'screen and (max-width: 40em), (orientation: landscape)', 'not all and (hover: none)', '(400px <= width <= 700px)', '(prefers-contrast: more)', '(pointer: coarse)',
  '(prefers-reduced-motion: reduce)', '(min-width: 1vw)', '(min-width: 10001px)', '(min-width: -1px)', '(resolution: 2dppx)', 'print', 'url(x)', '',
].map((condition) => `@media ${condition} { ${RULE} }`).join('\n') + `
@media screen { @media (hover: hover) { ${RULE} } ${RULE} @supports (color: red) { ${RULE} } }
@media screen { ::part(tile) { animation: glow 1s; } ::part(nope) { color: red; } }
@media screen;
${FRAMES}`;

const OTHER_RULES = [
  `@supports (color: red) { ${RULE} }`, `@container (min-width: 200px) { ${RULE} }`, `@container tile (height > 100px) { ${RULE} }`, `@layer a { ${RULE} }`, '@layer a;', `@scope (x) { ${RULE} }`, `@starting-style { ${RULE} }`,
  '@import "a.css";', '@import url(data:text/css,x);', '@charset "utf-8";', '@namespace x url(x);', '@font-face { font-family: x; src: url(x); }', '@property --x { syntax: "*"; }', '@page { margin: 0; }', '@counter-style x { system: cyclic; }', '@view-transition { navigation: auto; }', RULE,
].join('\n');

const KEYFRAMES = `@keyframes glow { from { box-shadow: 0 0 2px #33ff33; } 50% { color: red; opacity: 0; } to { background-position: 10px 0; transform: scale(2); font-size: 2em; } }
@KEYFRAMES Pulse { 0%, 100% { border-color: #123456; } 101% { color: red; } -1% { color: red; } half { color: red; } 25% { --tile-bg: #123456; } 75% { padding: 8px; } }
@keyframes empty { }
@keyframes two names { from { color: red; } }
@keyframes "text" { from { color: red; } }
@keyframes glow { from { background-image: ${PICTURE}; } to { background: linear-gradient(red, blue); } }
::part(tile) { animation: glow 2s infinite alternate, pulse 1s ease-in-out 3; color: #123456; }
::part(tile-icon) { animation-name: PULSE; animation-duration: 3s; animation-delay: 100ms; animation-timing-function: linear; animation-iteration-count: infinite; animation-direction: reverse; }
::part(rest-clock) { animation: empty 1s; transition: color .2s ease, background-color 2s; }
::part(chip) { animation: text 1s; }`;

const ONLY_KEYFRAMES = `${FRAMES}\n::part(chip) { opacity: 0; }`;

// ----- a text that is not quite CSS -----

const BROKEN: readonly Example[] = [
  ['nothing', ''],
  ['only space', ' \n\t '],
  ['only a comment', '/* ::part(tile) { color: red } */'],
  ['a comment without an end', '::part(tile) { color: red } /* ::part(chip) { color: red }'],
  ['a rule without an end', '::part(tile) { color: red; padding: 8px'],
  ['a rule without a block', '::part(tile)'],
  ['ends of rules without a beginning', '} ::part(tile) { color: red } } } ::part(chip) { color: red }'],
  ['a rule within a rule', '::part(tile) { color: red; &:hover { color: blue } padding: 8px; }\n::part(chip) { color: blue }'],
  ['declarations that are none', '::part(chip) { color red; : red; color:; color: ; ; ;; 12px: red; "color": red; co/**/lor: red; col\\6f r: red; COLOR: RED; color : red }'],
  ['a string without an end', '::part(chip) { font-family: "Some Face;\n color: red; }\n::part(tile) { color: red }'],
  ['an address without an end', '::part(page) { background: url(data:image/png;base64,AAAA; color: red }\n::part(tile) { color: red }'],
  ['brackets that do not match', '::part(chip) { color: rgb(1, 2, 3; padding: 8px; }\n::part(tile) { color: red }\n::part(tile { color: red }'],
  ['marks of a page', '<!-- ::part(tile) { color: red } -->\n</style><script>::part(chip) { color: red }</script>'],
  ['lines as other systems end them', '::part(tile) { color: red }\r\n::part(nope) { color: red }\r::part(nope) { color: red }\f::part(nope) { color: red }'],
  ['important', '::part(chip) { color: red !important; opacity: 0 !important; padding: 99px !important; font-weight: 700 !IMPORTANT }'],
  ['letters of other languages', '::part(tíle) { color: red } ::part(chip) { font-family: "Ünï"; content: "🔒"; color: red }'],
  ['the same twice', '::part(chip) { color: red; color: blue } ::part(chip) { color: red }'],
].map(([name, css]) => ({ name: `broken: ${name!}`, css: css! }));

/** The 400th rule is the last: rules without anything in them, and at-rules, count too. */
const TOO_MANY = `${'::part(chip) {}\n'.repeat(398)}@media screen { ${'::part(tile) { color: red } '.repeat(3)}}\n::part(chip) { color: #400400 }\n::part(chip) { color: #401401 }\n::part(chip) { color: #402402 }`;

export const EXAMPLES: readonly Example[] = [
  { name: 'theme: newspaper', css: NEWSPAPER },
  { name: 'theme: terminal', css: TERMINAL },
  { name: 'theme: blueprint', css: BLUEPRINT },
  { name: 'theme: studio', css: STUDIO },
  { name: 'theme: as wide as the list goes', css: WIDEST },
  { name: 'theme: red tiles by day', css: RED_BY_DAY },
  { name: 'theme: red tiles by night', css: RED_BY_NIGHT },
  ...PROPERTIES,
  { name: 'every property on every kind of part', css: EVERY_PROPERTY },
  { name: 'properties that are on no list', css: NO_PROPERTY },
  { name: 'every part', css: EVERY_PART },
  { name: 'every state', css: EVERY_STATE },
  { name: 'selectors', css: SELECTORS },
  { name: 'colours', css: COLOURS },
  { name: 'gradients', css: GRADIENTS },
  { name: 'pictures', css: PICTURES },
  { name: 'own values', css: OWN_VALUES },
  { name: 'media', css: MEDIA },
  { name: 'other rules that hold rules', css: OTHER_RULES },
  { name: 'keyframes', css: KEYFRAMES },
  { name: 'only keyframes', css: ONLY_KEYFRAMES },
  ...BROKEN,
  { name: 'more than 400 rules', css: TOO_MANY },
];
