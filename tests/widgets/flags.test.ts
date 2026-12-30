import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { holdsPhotoData, RED_FLAGS, redFlags, showHidden, type FoundFlag, type RedFlag } from '../../src/widgets/flags';
import { parseWidgetFile, type WidgetSettingFile } from '../../src/widgets/widget-file';
import { busyFor } from '../helpers/busy-for';
import { avifItem, avifOf, bytesOf, cameraNote, chunk, exifSegment, jpegOf, piece, pngOf, segment, turnNote, webpLossy, webpWide } from '../helpers/file-bytes';

type Part = 'html' | 'css' | 'js';
const widget = (over: Partial<Record<Part, string>> & { settings?: WidgetSettingFile[] }) => ({ html: '', css: '', js: '', settings: [], ...over });
const flagsIn = (part: Part, code: string): FoundFlag[] => redFlags(widget({ [part]: code }));
const names = (part: Part, code: string): RedFlag[] => [...new Set(flagsIn(part, code).map(({ flag }) => flag))];

const base64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const address = (type: string, bytes: Uint8Array): string => `data:image/${type};base64,${base64(bytes)}`;
const SECRET = 'QUJDRA'.repeat(84);
/** Every way in which the address of a font can say what it is. */
const FONTS = ['font/woff2', 'font/ttf', 'application/font-woff', 'application/x-font-ttf', 'application/x-font-woff2;charset=utf-8', 'application/vnd.ms-fontobject'].map((type) => `data:${type};base64,${SECRET.repeat(3)}`);

// ----- what gives a flag, and what only looks like it -----

const CASES: Record<RedFlag, { part?: Part; yes: string[]; no: string[] }> = {
  fetch: { yes: ["fetch('/a')", "window['fetch']('/a')", 'self.fetch', '// fetch it', 'const get = fetch;', "navigator.sendBeacon('/a', b)", "navigator['sendBeacon']"], no: ['prefetch()', 'fetchAll()', 'refetch', 'sendBeacons()', 'resendBeacon()'] },
  xhr: { yes: ['new XMLHttpRequest()', "window['XMLHttpRequest']"], no: ['xmlHttpRequest()', 'MyXMLHttpRequestLike'] },
  socket: { yes: ['new WebSocket(a)'], no: ['webSocket', 'WebSocketish'] },
  events: { yes: ['new EventSource(a)'], no: ['eventSource', 'EventSources'] },
  peer: { yes: ['new RTCPeerConnection()', 'new webkitRTCPeerConnection()'], no: ['peerConnection'] },
  import: {
    yes: ["import('a.js')", "await import ('a.js')", "importScripts('a.js')", "new Worker('a.js')", 'new  SharedWorker(a)'],
    no: ['// how to import a list', 'reimport(a)', 'important(a)', 'myImportScripts(a)', 'class Worker { }', 'new WorkerList(a)', 'renew Worker'],
  },
  eval: { yes: ["eval('1')", "window['eval']('1')", '(0, eval)(a)'], no: ['evaluate(a)', 'medieval'] },
  function: { yes: ["new Function('a')", "Function('a')()", "window['Function']", '(()=>{}).constructor(a)()', 'f . constructor (a)', "f['constructor'](a)", 'f.constructor?.(a)', 'f.constructor.call(f, a)', 'f.constructor`a`'], no: ['class A { constructor(a) { } }', 'a.constructor === Object', 'a.constructor.name', 'function (a) {}', 'a instanceof Function;', 'function f() {}'] },
  frame: {
    yes: ["document.createElement('iframe')", 'document.createElement("IFRAME")', "a.innerHTML = '<iframe src=a>'", "a.innerHTML = '<object data=a>'", "a.innerHTML = '<embed src=a>'", "document.createElement('object')", 'document.createElementNS(a, "embed")'],
    no: ['requestAnimationFrame(a)', "document.createElement('frame-a')", 'const iframes = 1', 'const frame = 1; frame.width', "a.innerHTML = '<object-a>'", "typeof a === 'object'", 'a <objects', "document.createElement('embedded')"],
  },
  'content-window': { yes: ['a.contentWindow.postMessage(b)', "a['contentWindow']"], no: ['a.contentWidth', 'contentWindows'] },
  fully: { yes: ['fully.turnScreenOff()', "window['fully']"], no: ['carefully()', 'Fully charged'] },
  location: {
    yes: [
      'location.href = a', 'window.location', "window['location']", "window.open('/a')", 'window\n  .open (a)', "window['open'](a)", `a.innerHTML = '<a href="/a">b</a>'`,
      `a.innerHTML = '<a class="b" target=c\nhref = /a>'`, "a.innerHTML = '<a xlink:href=a>'", `a.innerHTML = '<meta http-equiv="refresh" content="1">'`, "a.innerHTML = '<META content=1 http-equiv=Refresh>'",
    ],
    no: [
      'myLocation', 'locations', 'relocation', 'mywindow.open(a)', 'window.opened(a)', 'window.open = a', 'dialog.open()', "a.innerHTML = '<a>b</a> href=c'", "a.innerHTML = '<a class=b>'", "a.innerHTML = '<a data-href=b>'",
      `a.innerHTML = '<abbr href="a">'`, `a.innerHTML = '<meta name="refresh">'`, `a.innerHTML = '<meta http-equiv="refreshed">'`, 'a <b && c.href=d',
    ],
  },
  address: {
    yes: ["'https://een.voorbeeld/a'", "'//ander.nl/a.png'", 'new Thing("wss://ander.nl")', "'http://www.w3.org.ander.nl/'", '// see http://een.voorbeeld', String.raw`"https:\/\/ander.nl"`, "a.srcset = 'data:, 1x, //ander.nl/a.png 2x'", "a.background = 'url( //ander.nl/a.png)'", 'a.src = `//${host}/a.png`', '"//${host}"'],
    no: ["'http://www.w3.org/2000/svg'", '"http://www.w3.org/1999/xlink"', '//ander.nl is a note', '// a // b', "'a//b'", 'https', '// ander.nl', 'f(a, //ander.nl is a note', 'a = //ander.nl is a note', 'a = `${b}` //${c}', "a.split('//')"],
  },
  hidden: {
    yes: [
      ...['\u{e0066}\u{e0065}', '\u2028', '\u2029', '\u200b', '\u200d', '\u202e', '\u2066', '\u3164', '\u115f', '\u1160', '\uffa0', '\ufe01', '\u{e0101}', '\u2060', '\ufeff', '\u2800', '\u0001', '\u0085', '\u00ad'].map((mark) => `const a = '${mark}';`),
      // a sign for the look of an emoji that stands behind none, or a second one
      "const a = 'a\ufe0f';", "const a = '❤\ufe0f\ufe0f';", "const a = '\u{1f469}\u200d\u200d\u{1f4bb}';", "const a = '1\ufe0f';",
    ],
    no: ["const a = '❤\ufe0f';", "const a = '✔\ufe0e';", "const a = '\u{1f469}\u{1f3fd}\u200d\u{1f4bb}';", "const a = '\u{1f3f3}\ufe0f\u200d\u{1f308}';", "const a = '1\ufe0f\u20e3';", "const a = 'huis\u00adhouden é ü 中文';", '\tconst a = 1;\r\n', String.raw`const a = '\u200b';`],
  },
  encoded: { yes: [`const a = '${SECRET}';`, `const a = '${'0f'.repeat(250)}';`, `const a = 'data:text/plain;base64,${SECRET}';`], no: [`const a = '${SECRET.slice(0, 499)}';`, `const a = '${address('png', pngOf(2, 2, [chunk('IDAT', new Uint8Array(900))]))}';`, 'const a = 1; '.repeat(70), ...FONTS.map((font) => `const a = '${font}';`)] },
  'long-line': { yes: [`${'a '.repeat(500)}b`], no: ['a '.repeat(500), `const a = '${address('png', pngOf(2, 2, [chunk('IDAT', new Uint8Array(900))]))}';`, `a = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg'>${'<g></g> '.repeat(200)}</svg>"`, ...FONTS.map((font) => `a = "${font}"`)] },
  password: { part: 'html', yes: ['<input type="password">', '<input type=password>', "<input type = 'Password'>"], no: ['<p>Your password</p>', '<p>Je wachtwoord</p>', '<input type="text" name="password">'] },
  'photo-data': { part: 'html', yes: [`<img src="${address('jpeg', jpegOf(2, 2, { before: [exifSegment(cameraNote(6))] }))}">`], no: [`<img src="${address('jpeg', jpegOf(2, 2))}">`] },
};

test.each([...RED_FLAGS])('%s: what gives it, and what only looks like it', (flag) => {
  const { part = 'js', yes, no } = CASES[flag];
  for (const code of yes) {
    expect(names(part, code), code.slice(0, 80)).toContain(flag);
    // with the part and the line where it stands, whatever ends the lines
    for (const end of ['\n', '\r\n']) {
      const found = flagsIn(part, `a${end}${end}${code}${end}b`).find((one) => one.flag === flag);
      expect(found, code.slice(0, 80)).toMatchObject({ part, line: 3 });
      expect(found!.text).not.toBe('');
    }
  }
  for (const code of no) expect(names(part, code), code.slice(0, 80)).not.toContain(flag);
});

test('what only looks like something gives nothing else either', () => {
  for (const code of ['prefetch()', 'evaluate(a)', 'myLocation', 'function (a) {}', 'requestAnimationFrame(a)', "'http://www.w3.org/2000/svg'"]) expect(flagsIn('js', code)).toEqual([]);
});

// ----- where it looks -----

test('every part is looked at, each for what can stand there', () => {
  const found = redFlags({
    html: '<b>\n<iframe></iframe></b>', css: '.a { }\n.b { background: url(https://ander.nl/a.png); }\n.c { background: url(//ander.nl/b.png) }',
    js: "a();\nfetch('/b');", settings: [{ id: 'a', type: 'text', title: { en: 'The location to fetch' } }, { id: 'b', type: 'text', title: { en: 'B' }, default: 'wss://ander.nl' }],
  });
  // of the settings the line is the number of the setting
  expect(found.map(({ flag, part, line }) => [flag, part, line])).toEqual([['frame', 'html', 2], ['address', 'css', 2], ['address', 'css', 3], ['fetch', 'js', 2], ['address', 'settings', 2]]);
  expect(found.map(({ text }) => text)).toEqual(['<iframe', 'https://ander.nl/a.png', '//ander.nl/b.png', 'fetch', 'wss://ander.nl']);
});

test('in HTML a word of a sentence is no code, and code in an attribute is', () => {
  expect(flagsIn('html', '<p title="Your location">We fetch it, fully and well.\nNot yet fully. No location</p>')).toEqual([]);
  expect(names('html', `<p onclick="a>b;fetch('/a')">`)).toEqual(['fetch']);
  expect(names('html', '<p onclick="location=1">')).toEqual(['location']);
  expect(names('html', `<p onclick="window['fully'].a()">`)).toEqual(['fully']);
  // what does something without any code
  expect(flagsIn('html', '<p>\n<a class="b"\nhref="/a">c</a>').map(({ flag, line, text }) => [flag, line, text])).toEqual([['location', 2, '<a class="b" href=']]);
});

test('an address of the kind of the page is found however it stands there', () => {
  const found = (part: Part, code: string): string[] => flagsIn(part, code).map(({ flag, text }) => `${flag} ${text}`);
  expect(found('css', '.a { background: url( //ander.nl/a.png ); }')).toEqual(['address //ander.nl/a.png']);
  expect(found('html', '<img src= //ander.nl/a.png>')).toEqual(['address //ander.nl/a.png']);
  expect(found('html', '<img srcset="//een.voorbeeld/a 1x, //ander.nl/b 2x">')).toEqual(['address //een.voorbeeld/a', 'address //ander.nl/b']);
  expect(found('html', '<img srcset="//een.voorbeeld/a,\t//ander.nl/b 2x">')).toEqual(['address //een.voorbeeld/a,', 'address //ander.nl/b']);
  // two strokes that begin no name
  expect(found('html', '<p>Either, // or = // (//) </p>')).toEqual([]);
});

test('in CSS a word that only does something in a script is no more than a name', () => {
  const css = '.location { }\n.location.small, .fetch[data-a] { }\n.fully-open { }\n.card { grid-area: location; animation: fetch 1s; --eval: fully; }\n/* the location */';
  expect(flagsIn('css', css)).toEqual([]);
});

test('in CSS an address, a long line and what is packed count as anywhere, and a font that is in it does not', () => {
  const found = (css: string): [string, number][] => flagsIn('css', css).map(({ flag, line }) => [flag, line]);
  expect(found('.a { }\n.b { background: url("wss://ander.nl/a"); }\n@import "//ander.nl/a.css";')).toEqual([['address', 2], ['address', 3]]);
  expect(found(`.a { }\n${'.b { color: red; } '.repeat(60)}`)).toEqual([['long-line', 2]]);
  expect(found(`.a { }\n.b { --c: ${'0f'.repeat(250)}; }`)).toEqual([['encoded', 2]]);
  for (const font of FONTS) for (const quote of ['"', "'", '']) expect(found(`@font-face { font-family: a; src: url(${quote}${font}${quote}) format("woff2"); }`)).toEqual([]);
  // what stands beside the font still counts
  expect(found(`.a { src: url(${FONTS[0]}); --b: ${SECRET}; }`)).toEqual([['encoded', 1]]);
});

test('a password that is asked for from a script', () => {
  expect(names('js', "a.type = 'password';")).toEqual(['password']);
  expect(names('js', "a.setAttribute('type', 'password');")).toEqual(['password']);
  expect(names('js', "a.textContent = 'Geef nooit je wachtwoord'; b.kind = 'password';")).toEqual([]);
});

test('settings that are not right yet are looked at as far as they go', () => {
  const settings = [null, 5, { title: ['https://ander.nl'] }] as unknown as WidgetSettingFile[];
  expect(redFlags(widget({ settings }))).toEqual([{ flag: 'address', part: 'settings', line: 3, text: 'https://ander.nl' }]);
  expect(redFlags(widget({ settings: 'https://ander.nl' as unknown as WidgetSettingFile[] }))).toEqual([]);
});

// ----- how much it tells -----

test('each flag at most twenty times in a part, and the same thing on one line once', () => {
  expect(flagsIn('js', 'eval(a);\n'.repeat(50)).map(({ line }) => line)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  expect(flagsIn('js', 'eval(a); eval(b); location.a; eval(c);')).toEqual([{ flag: 'eval', part: 'js', line: 1, text: 'eval' }, { flag: 'location', part: 'js', line: 1, text: 'location' }]);
  const both = redFlags(widget({ html: `${'<iframe>\n'.repeat(30)}`, js: 'contentWindow\n'.repeat(30) }));
  expect([both.filter(({ flag }) => flag === 'frame').length, both.filter(({ flag }) => flag === 'content-window').length]).toEqual([20, 20]);
});

test('the piece of text that goes with a flag is short, on one line', () => {
  for (const { text } of [...flagsIn('js', `'https://ander.nl/${'a'.repeat(5000)}'`), ...flagsIn('js', `import\n\n(a); b = '${SECRET}'`)]) {
    expect([...text].length).toBeLessThanOrEqual(60);
    expect(text).not.toMatch(/[\r\n]/);
  }
});

// ----- pictures -----

const XMP = 'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>';
const PHOTOS: [string, string, Uint8Array, boolean][] = [
  ['a JPEG as it is', 'jpeg', jpegOf(2, 2), false],
  ['a JPEG with a profile of its colours', 'jpeg', jpegOf(2, 2, { before: [segment(0xe2, 'ICC_PROFILE\0', [1, 1])] }), false],
  ['a JPEG with the note of a camera', 'jpeg', jpegOf(2, 2, { before: [exifSegment(cameraNote(1))] }), true],
  ['a JPEG with XMP', 'jpeg', jpegOf(2, 2, { before: [segment(0xe2, 'ICC_PROFILE\0', [1, 1]), segment(0xe1, XMP)] }), true],
  ['a JPEG with another note of that kind', 'jpeg', jpegOf(2, 2, { before: [segment(0xe1, 'something else')] }), false],
  ['a PNG as it is', 'png', pngOf(2, 2), false],
  ['a PNG with the note of a camera', 'png', pngOf(2, 2, [chunk('eXIf', cameraNote(1))]), true],
  ['a PNG with XMP', 'png', pngOf(2, 2, [chunk('iTXt', 'XML:com.adobe.xmp\0\0\0\0\0<x:xmpmeta/>')]), true],
  ['a PNG with a title', 'png', pngOf(2, 2, [chunk('iTXt', 'Title\0\0\0\0\0Lamp')]), false],
  ['a WebP as it is', 'webp', webpLossy(2, 2), false],
  ['a WebP with the note of a camera', 'webp', webpWide(2, 2, 8, [piece('EXIF', cameraNote(1))]), true],
  ['a WebP with XMP', 'webp', webpWide(2, 2, 4, [piece('XMP ', '<x:xmpmeta/>')]), true],
  ['a JPEG that says only how to turn it', 'jpeg', jpegOf(2, 2, { before: [exifSegment(turnNote(6))] }), false],
  ['a JPEG that says only how to turn it, the lowest byte first', 'jpeg', jpegOf(2, 2, { before: [exifSegment(turnNote(8, 'II'))] }), false],
  ['a JPEG with something behind how to turn it', 'jpeg', jpegOf(2, 2, { before: [exifSegment(turnNote(6), 'GPS 52.1')] }), true],
  ['a JPEG that says how to turn it, and more in another note', 'jpeg', jpegOf(2, 2, { before: [exifSegment(turnNote(6)), exifSegment(cameraNote(6))] }), true],
  ['a JPEG with a note between two rounds of getting sharper', 'jpeg', bytesOf(jpegOf(2, 2).slice(0, -2), exifSegment(cameraNote(6)), segment(0xda, [1, 1, 0, 0, 0, 0]), [1, 2, 0xff, 0xd9]), true],
  ['a PNG that says only how to turn it', 'png', pngOf(2, 2, [chunk('eXIf', turnNote(6))]), false],
  ['a WebP that says only how to turn it', 'webp', webpWide(2, 2, 8, [piece('EXIF', 'Exif\0\0', turnNote(6))]), false],
  ['an AVIF as it is', 'avif', avifOf(avifItem('av01')), false],
  ['an AVIF with the note of a camera', 'avif', avifOf(avifItem('av01'), avifItem('Exif')), true],
  ['an AVIF with the note of a camera and long numbers', 'avif', avifOf(avifItem('av01', '\0', 3), avifItem('Exif', '\0', 3)), true],
  ['an AVIF with XMP', 'avif', avifOf(avifItem('av01'), avifItem('mime', 'note\0application/rdf+xml\0')), true],
  ['an AVIF with another text', 'avif', avifOf(avifItem('av01', 'Exif\0'), avifItem('mime', '\0text/plain\0')), false],
];

test.each(PHOTOS)('%s', (_, type, bytes, holds) => {
  expect(holdsPhotoData(bytes)).toBe(holds);
  const src = address(type, bytes);
  const found = flagsIn('html', `<p>\n<img src="${src}">`).filter(({ flag }) => flag === 'photo-data');
  expect(found.map(({ part, line }) => [part, line])).toEqual(holds ? [['html', 2]] : []);
  expect(names('css', `.a { background: url(${src.replace('data:image', 'DATA:Image')}); }`).includes('photo-data')).toBe(holds);
  expect(names('js', `a.src = '${src}';`).includes('photo-data')).toBe(holds);
});

test('of a text in a language only a photo counts, as it is words to show; its line is the number of the text', () => {
  const photo = address('jpeg', jpegOf(2, 2, { before: [exifSegment(cameraNote(1))] }));
  const texts = { en: { more: 'See https://ander.nl, or fetch the location', photo }, nl: { more: 'Lees meer', photo: address('jpeg', jpegOf(2, 2)), old: `${photo.slice(0, 80)}` } };
  expect(redFlags({ ...widget({}), texts })).toEqual([
    { flag: 'photo-data', part: 'file', line: 2, text: expect.stringMatching(/^data:image\/jpeg;base64,/) as unknown }, { flag: 'photo-data', part: 'file', line: 5, text: expect.any(String) as unknown },
  ]);
  // as far as they go while somebody still writes them
  for (const [raw, count] of [[null, 0], [5, 0], ['a', 0], [[], 0], [{ en: null, nl: { a: 5, b: photo } }, 1]] as const) {
    expect(redFlags({ ...widget({}), texts: raw as unknown as Record<string, Record<string, string>> }), JSON.stringify(raw)?.slice(0, 20)).toHaveLength(count);
  }
});

test('a picture that is broken or cut off never stops it', () => {
  const photo = jpegOf(2, 2, { before: [exifSegment(cameraNote(1))] });
  for (const [, , bytes] of PHOTOS) for (let length = 0; length <= bytes.length; length += 1) expect(() => holdsPhotoData(bytes.slice(0, length))).not.toThrow();
  expect(holdsPhotoData(photo.slice(0, 40))).toBe(true);
  // a piece of no length, and one that says it is longer than all of it
  expect(holdsPhotoData(bytesOf(0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xe1))).toBe(false);
  expect(holdsPhotoData(bytesOf('RIFF', [255, 255, 255, 255], 'WEBP', 'VP8 ', [255, 255, 255, 255]))).toBe(false);
  for (const code of ['data:image/png;base64,', 'data:image/png;base64,A', 'data:image/png;base64,====', 'data:image/jpeg;base64,/9j/4']) expect(flagsIn('js', `'${code}'`)).toEqual([]);
});

// ----- the widgets that come along, and time -----

test('the widgets that come along have no flag', () => {
  const files = readdirSync('docs/widgets').filter((name) => name.endsWith('.widget.json'));
  expect(files.length).toBeGreaterThan(1);
  for (const name of files) {
    const parsed = parseWidgetFile(JSON.parse(readFileSync(`docs/widgets/${name}`, 'utf8')));
    expect(parsed.ok && redFlags(parsed.widget), name).toEqual([]);
  }
});

test('code made to be slow is read within 100 ms', () => {
  // a long row of spaces after what a pattern begins with, once and again and again
  for (const start of ['type=', "type='", '"type",', 'src=', 'url(', '1x,', 'a', "'", 'import', 'new', 'fetch', '<a', '<a href', '<meta', '<meta http-equiv', '<meta http-equiv=', 'window', 'window.', 'window[', 'window.open', 'createElement', 'createElement(']) {
    for (const code of [`<input ${start}${' '.repeat(100_000)}>`, `${start}${' '.repeat(100_000)}//`, `${start}${' '.repeat(300)}`.repeat(330)]) {
      for (const part of ['html', 'css', 'js'] as const) expect(busyFor(() => flagsIn(part, code), 100), `${part} ${start} and spaces`).toBeLessThan(100);
    }
  }
  for (const line of ['fetch ', 'import ', "'", '" ', '( ', `${'a'.repeat(499)} `, 'type = ', 'data:image/png;base64,', "'data:image/", 'data:image/;a=b;', 'data:font/a;', "'data:font/a,", '//', 'https:', '\n', '<iframe ', '/9j/', '<a ', '<a href', '<a href ', '<meta ', '<meta http-equiv=', 'createElement(', 'window.', "window['open']", 'new Worker']) {
    const code = line.repeat(100_000 / line.length);
    for (const part of ['html', 'css', 'js'] as const) expect(busyFor(() => flagsIn(part, code), 100), `${part} ${line.slice(0, 20)}`).toBeLessThan(100);
  }
});

test('it looks at nothing of the screen', () => {
  const source = readFileSync('src/widgets/flags.ts', 'utf8');
  expect([...source.matchAll(/from '([^']+)'/g)].map(([, path]) => path)).toEqual(['./widget-file']);
  expect(source).toContain('import type');
});

// ----- what cannot be seen -----

test('characters that cannot be seen are told by their number, a row of them once, also in a setting and in a text', () => {
  const hidden = [...'fetch(a)'].map((mark) => String.fromCodePoint(0xe0000 + mark.charCodeAt(0))).join('');
  expect(flagsIn('js', `Homey.ready();\nconst pad = '${hidden}';`)).toEqual([{ flag: 'hidden', part: 'js', line: 2, text: expect.stringMatching(/^\\u\{e0066\}\\u\{e0065\}.*…$/) as string }]);
  expect(redFlags(widget({ settings: [{ id: 'a', type: 'text', title: 'A\u200bB' } as WidgetSettingFile] }))).toEqual([{ flag: 'hidden', part: 'settings', line: 1, text: '\\u200b' }]);
  expect(redFlags({ ...widget({}), texts: { en: { a: 'A', b: hidden } } })).toMatchObject([{ flag: 'hidden', part: 'file', line: 2 }]);
});

test('code is shown with what cannot be seen in it, and else as it is', () => {
  expect(showHidden('// a\u2028b()\u202e \u{e0066} ❤\ufe0f\n')).toBe(String.raw`// a\u2028b()\u202e \u{e0066} ❤` + '\ufe0f\n');
});

test('a very long row of them takes no time', () => {
  for (const code of ['\u200b'.repeat(200_000), '❤\ufe0f\u200d'.repeat(50_000), `a.${' '.repeat(200_000)}`]) expect(busyFor(() => flagsIn('js', code), 1000)).toBeLessThan(1000);
});
