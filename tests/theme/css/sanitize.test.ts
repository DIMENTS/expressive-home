import { expect, test } from 'vitest';
import { sanitizeCss } from '../../../src/theme/css/sanitize';
import { tokenize } from '../../../src/theme/css/tokens';
import { PART_NAMES, STATE_NAMES } from '../../../src/theme/css/parts';
import { DASHBOARD_PARTS, SECTION_PARTS } from '../../../src/ui/part-names';
import { busyFor } from '../../helpers/busy-for';

const wide = (text: string) => sanitizeCss(text, { list: 'wide', keyframes: 't1' });
const narrow = (text: string) => sanitizeCss(text, { list: 'narrow', keyframes: 't1' });

test('the tokenizer reads idents with escapes, strings, numbers, urls and skips comments, with lines', () => {
  const tokens = tokenize('a\\62 c /* x */ "s\\"t" 1.5em 50% url(data:x) #fff\nb').filter((token) => token.type !== 'space');
  expect(tokens.map((token) => [token.type, token.value])).toEqual([
    ['ident', 'abc'], ['string', 's"t'], ['dimension', '1.5em'], ['percentage', '50%'], ['url', 'data:x'], ['hash', 'fff'], ['ident', 'b'],
  ]);
  expect(tokens.at(-1)!.line).toBe(2);
});

test('a plain rule on a part comes back, prefixed, rebuilt', () => {
  const out = wide('::part(tile) { border-radius: 0; border: 1px solid currentColor; }\n::part(tile on):hover { background: #062; color: #7f7 }');
  expect(out.dashboard).toBe('mh-app::part(tile){border-radius:0;border:1px solid currentColor}\nmh-app::part(tile on):hover{background:#062;color:#7f7}');
  expect(out.messages).toEqual([]);
});

test('the rest screen goes to its own sheet', () => {
  const out = wide('::part(rest-clock) { color: #fff } ::part(tile) { color: #000 }');
  expect(out.rest).toBe('mh-app::part(rest-clock){color:#fff}');
  expect(out.dashboard).toBe('mh-app::part(tile){color:#000}');
});

test('only ::part() selectors with known names, allowed pseudos and ::before/::after', () => {
  for (const bad of ['body { color: red }', '* { color: red }', '::part(nope) { color: red }', 'mh-app { color: red }', '::part(tile) div { color: red }', '::part(tile):has(x) { color: red }', '::part(tile) + ::part(tile) { color: red }']) {
    const out = wide(bad);
    expect([bad, out.dashboard]).toEqual([bad, '']);
    expect(out.messages.length).toBeGreaterThan(0);
  }
  expect(wide('::part(tile-icon)::before { content: ""; border: 1px solid #fff }').dashboard).toBe('mh-app::part(tile-icon)::before{content:"";border:1px solid #fff}');
  expect(wide('::part(tile), ::part(nope) { color: #fff }').dashboard).toBe('mh-app::part(tile){color:#fff}');
});

test('what may hide, move, shrink or overlay is on no list, even in the house’s own CSS', () => {
  for (const declaration of ['display: none', 'visibility: hidden', 'opacity: 0', 'filter: blur(9px)', 'transform: scale(0)', 'scale: 0', 'translate: 9px',
    'rotate: 9deg', 'zoom: .1', 'clip-path: inset(50%)', 'mask: none', 'mix-blend-mode: multiply', 'content-visibility: hidden', 'position: fixed', 'z-index: 9',
    'pointer-events: none', 'margin: -40px', 'order: -1', 'grid-row: 1', 'width: 0', 'height: 0', 'min-height: 0', 'overflow: hidden', 'font-size: 0',
    '-webkit-text-fill-color: transparent', 'content: "Deur dicht"', 'content: "🔒"', 'outline-offset: -40px', 'box-shadow: 0 0 0 400px #f00']) {
    const out = wide(`::part(section) { ${declaration} }`);
    expect([declaration, out.dashboard]).toEqual([declaration, '']);
    expect(out.messages[0]!.line).toBe(1);
  }
});

test('the wide list: colours, gradients, borders, shadows, letters, space, decoration', () => {
  const css = '::part(tile) { background: linear-gradient(160deg, #012, var(--c-primary) 50%); box-shadow: 0 2px 8px rgb(0 0 0 / 30%); font-family: ui-monospace, "SF Mono", monospace; letter-spacing: -.02em; text-transform: uppercase; padding: 8px 12px; text-shadow: 0 0 4px #3f3 }';
  expect(wide(css).messages).toEqual([]);
  expect(wide('::part(tile-name) { font-size: 1.2em }').messages).toEqual([]);
  expect(wide('::part(tile-name) { font-size: 3em }').dashboard).toBe('');
  expect(wide('::part(page) { background: color-mix(in srgb, #fff 20%, var(--c-surface)) url(data:image/svg+xml,%3Csvg%3E) no-repeat center / cover }').messages).toEqual([]);
  expect(wide('::part(tile) { color: #fff / 2 }').dashboard).toBe('');
  expect(wide('::part(tile) { padding: 400px }').dashboard).toBe('');
});

test('someone else’s CSS: only the narrow list until it is allowed', () => {
  const out = narrow('::part(tile) { color: #fff; box-shadow: 0 0 4px #fff; text-transform: uppercase }');
  expect(out.dashboard).toBe('mh-app::part(tile){color:#fff;text-transform:uppercase}');
  expect(out.messages.map((message) => message.kind)).toEqual(['not-allowed']);
});

test('own values only for names that can be set, checked by their kind; protected never', () => {
  expect(wide('::part(section) { --tile-bg: #FFFFFF }').dashboard).toBe('mh-app::part(section){--tile-bg:#ffffff}');
  for (const bad of ['--tile-alert-bg: green', '--hold-step: 1ms', '--target-min: 0px', '--tile-bg: url(x)', '--nope: 1']) expect([bad, wide(`::part(section) { ${bad} }`).dashboard]).toEqual([bad, '']);
  expect(wide('::part(tile) { color: var(--tile-alert-bg) }').dashboard).toBe('');
  expect(wide('::part(tile) { color: var(--c-error) }').dashboard).toBe('');
  expect(wide('::part(tile) { color: var(--c-primary) }').dashboard).toBe('mh-app::part(tile){color:var(--c-primary)}');
});

test('own CSS cannot set the room a tile keeps for its button, how long a living colour takes or a colour that follows the house', () => {
  const said = (css: string) => { const { dashboard, messages } = wide(css); return { dashboard, messages: messages.map(({ kind, detail }) => [kind, detail]) }; };
  for (const [name, value] of [['--live-lamp-x', '#ff8800'], ['--live-', '#ff8800'], ['--motion-live', '0s'], ['--tile-more-room', '0px'], ['--target-min', '0px']]) {
    expect(said(`::part(tile) { ${name}: ${value}; color: #fff }`)).toEqual({ dashboard: 'mh-app::part(tile){color:#fff}', messages: [['never', name]] });
  }
});

test('url() only with data:, and only on the page, a section, the hero and the rest screen', () => {
  expect(wide('::part(page) { background-image: url(data:image/png;base64,AAAA) }').dashboard).toBe('mh-app::part(page){background-image:url("data:image/png;base64,AAAA")}');
  expect(wide('::part(page) { background-image: url(https://x.example/a.png) }').dashboard).toBe('');
  expect(wide('::part(page) { background: url("//x/a.png") }').dashboard).toBe('');
  expect(wide('::part(tile) { background-image: url(data:image/png;base64,AAAA) }').dashboard).toBe('');
  expect(wide('@import url(data:text/css,x); ::part(tile) { color: #fff }').dashboard).toBe('mh-app::part(tile){color:#fff}');
});

test('media for light, dark and width; keyframes renamed and only for colour; motion only without reduced motion', () => {
  expect(wide('@media (prefers-color-scheme: dark) { ::part(section) { color: #fff } }').dashboard).toBe('@media (prefers-color-scheme:dark){mh-app::part(section){color:#fff}}');
  expect(wide('@media url(x) { ::part(section) { color: #fff } }').dashboard).toBe('');
  const out = wide('@keyframes glow { from { box-shadow: 0 0 2px #3f3 } to { box-shadow: 0 0 8px #3f3; opacity: 0 } } ::part(tile on) { animation: glow 2s infinite alternate; transition: background-color .2s }');
  expect(out.dashboard).toBe('@keyframes t1-glow{from{box-shadow:0 0 2px #3f3}to{box-shadow:0 0 8px #3f3}}\n@media (prefers-reduced-motion:no-preference){mh-app::part(tile on){animation:t1-glow 2s infinite alternate;transition:background-color .2s}}');
  for (const bad of ['@font-face { font-family: x }', '@layer x;', '@property --x { syntax: "*" }', '@container (width > 1px) { ::part(tile) { color: red } }', '@namespace x;']) expect([bad, wide(bad).dashboard]).toEqual([bad, '']);
});

test('!important and old ways to run code are dropped; broken CSS keeps what can be read', () => {
  expect(wide('::part(tile) { color: #fff !important }').dashboard).toBe('mh-app::part(tile){color:#fff}');
  expect(wide('::part(tile) { color: expression(alert(1)); behavior: url(x.htc) }').dashboard).toBe('');
  expect(wide('::part(tile) { color: #fff; background: "unclosed\n} ::part(section) { color: #000 }').dashboard).toContain('mh-app::part(section){color:#000}');
  expect(wide('}}}{{{').dashboard).toBe('');
});

test('names given with escapes are read as what they are', () => {
  expect(wide('::part(tile) { \\70 osition: fixed }').dashboard).toBe('');
  expect(wide('::part(t\\69 le) { color: #fff }').dashboard).toBe('mh-app::part(tile){color:#fff}');
});

test('limits: too much CSS, too deep, too long a value', () => {
  expect(wide('::part(tile) { color: #fff }'.repeat(500)).messages.some((message) => message.kind === 'too-many')).toBe(true);
  expect(wide(`::part(tile) { font-family: ${'"x",'.repeat(300)} serif }`).dashboard).toBe('');
});

test('a thousand seeded malicious texts never give anything outside the rules', () => {
  let state = 42;
  const random = (): number => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
  const bits = ['::part(tile)', '::part(section)', '::part(rest)', '{', '}', ';', ':', ' ', 'color', 'position', 'fixed', 'url(', ')', '//x', 'data:', '"', "'", '\\', '\\70 ', '@import', '@media', '@keyframes', '!important', 'expression(', '#fff', '0', 'px', '--tile-alert-bg', 'var(', 'opacity', '/*', '*/', '<', '>', '\n', 'content', 'mh-app', ',', 'display', 'none'];
  for (let i = 0; i < 1000; i += 1) {
    const text = Array.from({ length: 1 + Math.floor(random() * 40) }, () => bits[Math.floor(random() * bits.length)]).join('');
    const out = wide(text);
    for (const sheet of [out.dashboard, out.rest]) {
      expect(sheet).not.toMatch(/position|opacity|display|expression|@import|!important|--tile-alert|\/\/x|<|\\|\/\*/);
      for (const rule of sheet.split('\n').filter(Boolean)) expect(rule).toMatch(/^(mh-app::part\(|@media |@keyframes t1-)/);
    }
  }
});

test('the list of parts is version 1 and has the states', () => {
  expect(PART_NAMES).toEqual(expect.arrayContaining(['page', 'tile', 'tile-name', 'section', 'hero-number', 'slider', 'rest-clock', 'chart-line', 'nav-item']));
  expect(PART_NAMES).not.toContain('theme');
});

test('own CSS of version 1 does not know the parts and kinds of version 2: the message is that of any other name', () => {
  const unknown = sanitizeCss('::part(nope) { color: #fff }', { list: 'wide', keyframes: 't1', version: 1 });
  expect(unknown.messages).toEqual([{ line: 1, kind: 'selector', detail: '::partnope)' }]);
  for (const names of ['tile kind-light', 'tile-head', 'tile-inside', 'page-backdrop', 'tile-icon free']) {
    for (const read of [wide, narrow]) {
      const out = read(`::part(${names}) { color: #fff }`);
      expect([names, out.dashboard, out.rest, out.messages]).toEqual([names, '', '', [{ line: 1, kind: 'selector', detail: `::part${names})` }]]);
    }
  }
  expect(sanitizeCss('::part(tile kind-light) { color: #fff }', { list: 'wide', keyframes: 't1', version: 2 }).dashboard).toBe('mh-app::part(tile kind-light){color:#fff}');
});

test('deep nesting is refused quickly instead of running out of stack', () => {
  let colour = '#fff';
  for (let i = 0; i < 2600; i += 1) colour = `color-mix(in srgb,${colour},#000)`;
  const text = `::part(tile){color:${colour}}`;
  expect(narrow(text).dashboard).toBe('');
  expect(busyFor(() => narrow(text), 500)).toBeLessThan(500);
  expect(wide('::part(tile){color:color-mix(in srgb,color-mix(in srgb,#fff,#000),#000)}').dashboard).not.toBe('');
});

test('a transition is only of colour, short and without delay, never of all', () => {
  for (const bad of ['transition: all 1s', 'transition: background-color 0s 60s', 'transition-delay: 1s', 'transition: color 30s', 'transition-property: all']) {
    expect([bad, wide(`::part(tile) { ${bad} }`).dashboard]).toEqual([bad, '']);
  }
  expect(wide('::part(tile) { transition: background-color .2s ease }').dashboard).toContain('transition:background-color .2s ease');
});

test('someone else’s CSS sets no values of the theme until it is allowed', () => {
  expect(narrow('::part(tile alert) { --motion-effects: 10000ms; color: #fff }').dashboard).toBe('mh-app::part(tile alert){color:#fff}');
});

test('sizes of letters and decoration only on the parts that hold text, not on what holds other parts', () => {
  for (const part of ['page', 'section', 'tile', 'hero', 'rail', 'header', 'rest']) {
    expect([part, wide(`::part(${part}) { font-size: 1.5em }`).dashboard]).toEqual([part, '']);
    expect([part, wide(`::part(${part})::before { content: "" }`).dashboard]).toEqual([part, '']);
  }
  expect(wide('::part(tile-name) { font-size: 1.5em }').dashboard).toBe('mh-app::part(tile-name){font-size:1.5em}');
  expect(wide('::part(tile-icon)::after { content: "" }').dashboard).toBe('mh-app::part(tile-icon)::after{content:""}');
});

test('names of the language itself are no units', () => {
  for (const bad of ['transition-duration: 1constructor', 'box-shadow: 1constructor 1constructor #000', 'padding: 1__proto__', 'letter-spacing: 1hasownproperty']) {
    expect([bad, wide(`::part(tile-name) { ${bad} }`).dashboard]).toEqual([bad, '']);
  }
  expect(wide('@media (min-width: 1__proto__) { ::part(tile) { color: #fff } }').dashboard).toBe('');
});

test('names of the language itself are no properties: they are left out as any other unknown one', () => {
  for (const name of ['constructor', '__proto__', 'prototype', 'tostring', 'hasownproperty']) {
    for (const read of [wide, narrow]) {
      const out = read(`::part(tile) { ${name}: red; color: #fff }`);
      expect([name, out.dashboard, out.messages]).toEqual([name, 'mh-app::part(tile){color:#fff}', [{ line: 1, kind: 'never', detail: name }]]);
    }
  }
});

test('what holds tiles gets no space or border that would make the tiles in it smaller; a tile itself may', () => {
  for (const part of ['page', 'section', 'hero', 'rail', 'header', 'rest', 'slider']) {
    for (const declaration of ['padding: 8px', 'gap: 8px', 'border: 1px solid #fff', 'border-width: 2px', 'border-style: solid', 'border-left: 2px solid #fff']) {
      expect([part, declaration, wide(`::part(${part}) { ${declaration} }`).dashboard]).toEqual([part, declaration, '']);
    }
    expect(wide(`::part(${part}) { border-color: #fff; box-shadow: inset 0 0 0 1px #fff; outline: 1px solid #fff }`).messages).toEqual([]);
  }
  expect(wide('::part(tile) { padding: 8px; border: 1px solid #fff }').messages).toEqual([]);
});

test('every part own CSS can reach is explained in both languages', async () => {
  const { PART_NAMES } = await import('../../../src/theme/css/parts');
  const { nl } = await import('../../../src/i18n/nl');
  const { en } = await import('../../../src/i18n/en');
  const missing = PART_NAMES.filter((name) => !(`css.part.${name}` in nl) || !(`css.part.${name}` in en));
  expect(missing).toEqual([]);
});

test('frameless and panel are state names, accepted on section and page and exported by them', () => {
  expect(STATE_NAMES).toEqual(expect.arrayContaining(['frameless', 'panel']));
  expect(PART_NAMES).not.toContain('frameless');
  expect(PART_NAMES).not.toContain('panel');
  expect(wide('::part(section frameless) { color: #fff }').dashboard).toBe('mh-app::part(section frameless){color:#fff}');
  expect(wide('::part(page panel) { background: #111 }').dashboard).toBe('mh-app::part(page panel){background:#111}');
  expect(SECTION_PARTS.split(',').map((s) => s.trim())).toContain('frameless');
  expect(DASHBOARD_PARTS.split(',').map((s) => s.trim())).toEqual(expect.arrayContaining(['panel', 'frameless']));
});

test('camera is a container part and not a picture part, blocking pseudo-elements and data URL backgrounds', async () => {
  const { CONTAINER_PARTS, PICTURE_PARTS } = await import('../../../src/theme/css/parts');
  expect(PART_NAMES).toEqual(expect.arrayContaining(['camera', 'camera-badge', 'camera-meta']));
  expect(CONTAINER_PARTS).toContain('camera');
  expect(PICTURE_PARTS).not.toContain('camera');
  expect(wide('::part(camera)::before { content: "Alarm" }').dashboard).toBe('');
  expect(wide('::part(camera) { background-image: url(data:image/png;base64,AAAA) }').dashboard).toBe('');
});

// ----- own CSS that belongs to one drawing: its names are those in there, and it reaches nothing else -----

/** A name for a text, one for a text and a row, and the fixed names of what there is. */
const PARTS: ReadonlyMap<string, readonly string[]> = new Map([
  ['tpl', ['tpl']], ['block', ['block-row', 'block-text', 'block-dial']], ['block-row', ['block-row']], ['block-text', ['block-text']], ['block-dial', ['block-dial']],
  ['kop', ['block-text']], ['deel', ['block-text', 'block-row']],
]);
const inside = (text: string, list: 'wide' | 'narrow' = 'wide') => sanitizeCss(text, { list, keyframes: 'k', version: 2, scope: PARTS });
const saidOf = (text: string, list: 'wide' | 'narrow' = 'wide') => inside(text, list).messages.map(({ line, kind, detail }) => [line, kind, detail]);

test('a name of a drawing is written for what is in that drawing, with what is before it, behind it and pointed at', () => {
  expect(inside('::part(kop) { color: red }')).toMatchObject({ dashboard: '[part~="kop"]{color:red}', rest: '', messages: [], free: { tile: [] } });
  expect(inside('::part(tpl) { background: #123 }').dashboard).toBe('[part~="tpl"]{background:#123}');
  expect(inside('::part(block-dial)::after { content: ""; border: 1px solid #fff }').dashboard).toBe('[part~="block-dial"]::after{content:"";border:1px solid #fff}');
  expect(inside('::part(kop):hover, ::part( block-text ) { color: #fff }').dashboard).toBe('[part~="kop"]:hover,[part~="block-text"]{color:#fff}');
  expect(inside('@media (min-width: 600px) { ::part(kop) { color: #fff } }').dashboard).toBe('@media (min-width:600px){[part~="kop"]{color:#fff}}');
  expect(inside('@container (width > 200px) { ::part(kop) { color: #fff } }').dashboard).toBe('@container (width>200px){[part~="kop"]{color:#fff}}');
});

test('what was written last wins there: what only the inside may set waits for nothing, and weighs no more', () => {
  expect(inside('::part(kop) { display: none; color: red } ::part(kop) { display: block }').dashboard).toBe('[part~="kop"]{color:red}\n[part~="kop"]{display:none}\n[part~="kop"]{display:block}');
  expect(inside('::part(kop) { filter: blur(4px) }')).toMatchObject({ dashboard: '', effects: { dashboard: '[part~="kop"]{filter:blur(4px)}' } });
});

test('a name that is not in the drawing, and everything of the page around it, is left out with its line', () => {
  for (const name of ['nope', 'tile', 'slider', 'tile-state', 'page', 'block-chip', 'on', 'kop on', 'kop block-text', 'kind-light', 'constructor']) {
    expect([name, inside(`\n::part(${name}) { color: red }`).dashboard, saidOf(`\n::part(${name}) { color: red }`)]).toEqual([name, '', [[2, 'selector', `::part(${name})`]]]);
  }
  for (const [selector, kind] of [
    [':host', 'selector'], [':host(.tile)', 'selector'], [':host-context(body)', 'selector'], ['::slotted(*)', 'selector'], ['*', 'selector'], ['div', 'selector'], ['.block', 'selector'], ['#hit', 'selector'],
    ['[part~="kop"]', 'never-inside'], ['::part(kop)[hidden]', 'never-inside'], ['::part(kop) ::part(tpl)', 'selector'], ['::part(kop)::part(tpl)', 'selector'], ['::part(kop) > div', 'selector'], ['::part(kop):not(.a)', 'selector'],
    ['::part(kop free)', 'reserved'], ['::part(free)', 'reserved'],
  ] as const) {
    expect([selector, inside(`::part(kop) {}\n${selector} { color: red }`).dashboard, saidOf(`::part(kop) {}\n${selector} { color: red }`).map(([line, own]) => [line, own])]).toEqual([selector, '', [[2, kind]]]);
  }
});

test('a name that could end the selector it stands in is no name there', () => {
  const odd = 'a"]{}*{color:red}';
  const written = `::part(${[...odd].map((sign) => (/[a-z]/.test(sign) ? sign : `\\${sign}`)).join('')}) { color: red }`;
  expect(sanitizeCss(written, { list: 'wide', keyframes: 'k', version: 2, scope: new Map([[odd, ['block-text']]]) }).dashboard).toBe('');
});

test('hiding everything and painting it green comes to nothing there', () => {
  const out = inside('* { display: none !important; background: green !important }');
  expect([out.dashboard, out.effects.dashboard, out.plain.dashboard, out.rest]).toEqual(['', '', '', '']);
});

test('what stands fast to the window, another sheet and another address never work there', () => {
  expect(saidOf('::part(kop) { position: fixed }')).toEqual([[1, 'never-inside', 'position: fixed']]);
  expect(saidOf('::part(kop) { position: absolute; inset: 0 }')).toEqual([]);
  expect(saidOf('@import "x.css";')).toEqual([[1, 'never-inside', '@import "x.css"']]);
  expect(inside('@import "x.css";').dashboard).toBe('');
  for (const part of ['kop', 'tpl', 'kop)::before']) expect([part, inside(`::part(${part}${part.includes(')') ? '' : ')'} { background: url(https://x.example/a.png) }`).dashboard]).toEqual([part, '']);
});

test('of somebody else nothing but the narrow list works there; allowed, or of the house, all that the inside may', () => {
  const css = '::part(kop) { color: #fff; display: none; box-shadow: 0 0 4px #fff; opacity: .5 } @keyframes draai { to { rotate: 1turn } } ::part(kop) { animation: draai 2s infinite linear }';
  expect(inside(css, 'narrow')).toMatchObject({ dashboard: '[part~="kop"]{color:#fff}', effects: { dashboard: '' } });
  expect(inside(css).messages).toEqual([]);
  const wideList = inside(css);
  expect(wideList.dashboard).toContain('[part~="kop"]{display:none;opacity:.5}');
  expect(wideList.effects.dashboard).toContain('@keyframes k_draai{to{rotate:1turn}}');
});

test('letters get a size where a name is only on what has letters, not on what holds others', () => {
  expect(inside('::part(kop) { font-size: 2em }').dashboard).toBe('[part~="kop"]{font-size:2em}');
  for (const name of ['deel', 'tpl', 'block', 'block-row', 'block-dial']) expect([name, saidOf(`::part(${name}) { font-size: 1.2em }`)]).toEqual([name, [[1, 'never', 'font-size']]]);
});

test('two names that are on one block are about one thing: together they may not flash either', () => {
  const steps = '@keyframes a { 0% { opacity: 0 } 50% { opacity: 1 } 100% { opacity: 0 } }';
  const [one, other] = ['animation: a 4s steps(4) 5', 'animation-duration: .4s'];
  expect(saidOf(`${steps} ::part(kop) { ${one} }`)).toEqual([]);
  const together = saidOf(`${steps} ::part(block-text) { ${one} } ::part(block-text) { ${other} }`).map(([, kind]) => kind);
  expect(together).toContain('flash');
  expect(saidOf(`${steps} ::part(block-text) { ${one} } ::part(kop) { ${other} }`).map(([, kind]) => kind)).toEqual(together);
  expect(saidOf(`${steps} ::part(kop) { ${one} } ::part(block) { ${other} }`).map(([, kind]) => kind)).toEqual(together);
});
