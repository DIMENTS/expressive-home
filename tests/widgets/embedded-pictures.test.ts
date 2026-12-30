import { crc32 } from 'node:zlib';
import { expect, test } from 'vitest';
import { imageHead } from '../../src/files/image-head';
import { picturesIn, withoutPlaces } from '../../src/widgets/embedded-pictures';
import { holdsPhotoData, redFlags } from '../../src/widgets/flags';
import { parseWidgetFile, type WidgetFile } from '../../src/widgets/widget-file';
import { busyFor } from '../helpers/busy-for';
import { avifItem, avifOf, bytesOf, cameraNote, chunk, exifSegment, gifOf, jpegOf, piece, pngOf, segment, turnNote, webpLossy, webpWide } from '../helpers/file-bytes';

type Parts = Partial<Pick<WidgetFile, 'html' | 'css' | 'js' | 'texts'>>;
const widget = (parts: Parts): WidgetFile => {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id: 'photo', name: 'Photo', permissions: [], html: '', css: '', js: '', ...parts });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
};
const base64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const address = (type: string, bytes: Uint8Array): string => `data:image/${type};base64,${base64(bytes)}`;
const percent = (bytes: Uint8Array): string => [...bytes].map((byte) => `%${byte.toString(16).padStart(2, '0')}`).join('');

/** Where the flags and the list of pictures say that a picture still holds a note; the two have to say the same. */
function told(of: WidgetFile): [string, number][] {
  const flagged = redFlags(of).filter(({ flag }) => flag === 'photo-data').map(({ part, line }): [string, number] => [part === 'file' ? 'text' : part, line]);
  expect(flagged).toEqual(picturesIn(of).filter(({ place }) => place).map(({ where, line }) => [where, line]));
  return flagged;
}

/** What is left of a picture in a widget; null when nothing was taken out. */
function left(type: string, bytes: Uint8Array): Uint8Array | null {
  const before = widget({ js: `a.src = '${address(type, bytes)}';` });
  const { widget: after, cleaned } = withoutPlaces(before);
  if (cleaned === 0) {
    expect(after).toBe(before);
    return null;
  }
  expect(cleaned).toBe(1);
  expect(picturesIn(after).map(({ place }) => place)).toEqual([false]);
  return Uint8Array.from(atob(/base64,([^']*)'/.exec(after.js)![1]!), (letter) => letter.charCodeAt(0));
}

const XMP = segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>');
const PROFILE = segment(0xe2, 'ICC_PROFILE\0', [1, 1, 9, 9]);
const ADOBE = segment(0xee, 'Adobe', [0, 100, 0, 0, 0, 0, 1]);
const REMARKS = [XMP, segment(0xed, 'Photoshop 3.0\0', 'Utrecht'), segment(0xfe, 'at home')];

// ----- what goes out of a picture, and what stays -----

test('of a JPEG the notes go out; what is needed to draw it stays, and the picture itself byte for byte', () => {
  expect(left('jpeg', jpegOf(3, 2, { before: [exifSegment(cameraNote(1)), PROFILE, ...REMARKS, ADOBE] }))).toEqual(jpegOf(3, 2, { before: [PROFILE, ADOBE] }));
  expect(left('jpeg', jpegOf(3, 2, { before: [PROFILE, ADOBE] }))).toBeNull();
  // also what stands between two rounds, and what lies behind the picture
  const round = bytesOf(segment(0xda, [1, 1, 0, 0, 0, 0]), [1, 0xff, 0xd0, 2, 0xff, 0, 0xff, 0xd9]);
  const open = jpegOf(3, 2, { marker: 0xc2 }).slice(0, -2);
  expect(left('jpeg', bytesOf(open, ...REMARKS, round))).toEqual(bytesOf(open, round));
  expect(left('jpeg', bytesOf(jpegOf(3, 2), jpegOf(1, 1, { before: [exifSegment(cameraNote(1))] })))).toEqual(jpegOf(3, 2));
});

test('a photo that has to be turned still says so, and nothing more', () => {
  for (const order of ['II', 'MM'] as const) {
    const after = left('jpeg', jpegOf(3, 2, { before: [exifSegment(cameraNote(6, order)), ...REMARKS] }))!;
    expect(after).toEqual(jpegOf(3, 2, { before: [exifSegment(turnNote(6))] }));
    expect(imageHead(after)).toMatchObject({ width: 3, height: 2, turned: true });
    // and once clean it is clean
    expect(left('jpeg', after)).toBeNull();
    expect(left('jpeg', jpegOf(3, 2, { before: [exifSegment(turnNote(6, order))] }))).toBeNull();
  }
  // one that lies right needs no word about it
  expect(left('jpeg', jpegOf(3, 2, { before: [exifSegment(cameraNote(1))] }))).toEqual(jpegOf(3, 2));
  const png = left('png', pngOf(3, 2, [chunk('eXIf', cameraNote(8))]))!;
  expect(imageHead(png)).toMatchObject({ turned: true });
  const at = String.fromCharCode(...png).indexOf('eXIf');
  expect(new DataView(png.buffer).getUint32(at + 4 + 26)).toBe(crc32(png.slice(at, at + 4 + 26)));
  const webp = left('webp', webpWide(3, 2, 8 | 4, [piece('EXIF', 'Exif\0\0', cameraNote(3)), piece('XMP ', '<x/>')]))!;
  expect(webp).toEqual(webpWide(3, 2, 8, [piece('EXIF', turnNote(3))]));
  expect(imageHead(webp)).toMatchObject({ turned: true });
});

test('of a PNG the notes, the texts and the time go out', () => {
  const texts = [chunk('eXIf', cameraNote(1)), chunk('iTXt', 'XML:com.adobe.xmp\0\0\0\0\0<x/>'), chunk('tEXt', 'Comment\0home'), chunk('zTXt', 'Raw\0\0abc'), chunk('tIME', [7, 230, 1, 2, 3, 4, 5])];
  expect(left('png', pngOf(3, 2, [chunk('gAMA', [0, 0, 1, 1]), ...texts]))).toEqual(pngOf(3, 2, [chunk('gAMA', [0, 0, 1, 1])]));
  expect(left('png', bytesOf(pngOf(3, 2), 'and behind it'))).toEqual(pngOf(3, 2));
  expect(left('png', pngOf(3, 2, [chunk('gAMA', [0, 0, 1, 1])]))).toBeNull();
});

test('of a WebP the notes go out, and it says how long it is and what it holds without them', () => {
  expect(left('webp', webpWide(3, 2, 8 | 4 | 16, [piece('EXIF', cameraNote(1)), piece('XMP ', '<x:xmpmeta/>')]))).toEqual(webpWide(3, 2, 16));
  // one that moves too
  expect(left('webp', webpWide(3, 2, 8 | 2, [piece('ANIM', [1, 2, 3, 4, 5, 6]), piece('EXIF', cameraNote(1))]))).toEqual(webpWide(3, 2, 2, [piece('ANIM', [1, 2, 3, 4, 5, 6])]));
  expect(left('webp', bytesOf(webpLossy(3, 2), 'and behind it'))).toEqual(webpLossy(3, 2));
  expect(left('webp', webpLossy(3, 2))).toBeNull();
});

test('a GIF, an AVIF and a drawing stay as they are; an AVIF with the note of a camera is told', () => {
  const parts = {
    html: `<img src="${address('gif', gifOf(3, 2))}">\n<img src="${address('avif', avifOf(avifItem('av01'), avifItem('Exif')))}"><img src="${address('avif', avifOf(avifItem('av01')))}">`,
    css: `.a { background: url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>") }\n.b { background: url(${address('svg+xml', bytesOf('<svg/>'))}) }`,
  };
  const before = widget(parts);
  expect(picturesIn(before)).toEqual([
    { where: 'html', line: 1, type: 'gif', place: false }, { where: 'html', line: 2, type: 'avif', place: true }, { where: 'html', line: 2, type: 'avif', place: false },
    { where: 'css', line: 1, type: 'svg', place: false }, { where: 'css', line: 2, type: 'svg', place: false },
  ]);
  const after = withoutPlaces(before);
  expect(after.widget).toBe(before);
  expect(after.cleaned).toBe(0);
  expect(told(before)).toEqual([['html', 2]]);
  // also in a text in a language, and whatever cannot be taken out keeps its flag
  const texts = widget({ texts: { en: { title: 'Photo', photo: address('avif', avifOf(avifItem('av01'), avifItem('Exif'))) }, nl: { photo: address('avif', avifOf(avifItem('av01'))) } } });
  expect(told(withoutPlaces(texts).widget)).toEqual([['text', 2]]);
});

// ----- where a picture can stand -----

const PHOTO = jpegOf(3, 2, { before: [exifSegment(cameraNote(1))] });
const CLEAN = jpegOf(3, 2);

test('a picture is found in every part, also in a text in a language', () => {
  const src = address('jpeg', PHOTO);
  const before = widget({
    html: `<p>\n<img src="${src}"><img src='${src}'>`, css: `.a { background: url(${src}) }`, js: `const a = 1;\n\nb.src = \`${src}\`;`,
    texts: { en: { title: 'Photo', photo: src }, nl: { title: 'Foto' } },
  });
  expect(picturesIn(before)).toEqual([
    { where: 'html', line: 2, type: 'jpeg', place: true }, { where: 'html', line: 2, type: 'jpeg', place: true }, { where: 'css', line: 1, type: 'jpeg', place: true },
    { where: 'js', line: 3, type: 'jpeg', place: true }, { where: 'text', line: 2, type: 'jpeg', place: true },
  ]);
  // on the second line of the HTML stands the same one twice
  expect(redFlags(before).filter(({ flag }) => flag === 'photo-data').map(({ part, line }) => [part, line])).toEqual([['html', 2], ['css', 1], ['js', 3], ['file', 2]]);
  const { widget: after, cleaned } = withoutPlaces(before);
  expect(cleaned).toBe(5);
  expect(told(after)).toEqual([]);
  const clean = address('jpeg', CLEAN);
  expect(after).toEqual({
    ...before, html: `<p>\n<img src="${clean}"><img src='${clean}'>`, css: `.a { background: url(${clean}) }`, js: `const a = 1;\n\nb.src = \`${clean}\`;`,
    texts: { en: { title: 'Photo', photo: clean }, nl: { title: 'Foto' } },
  });
  expect(before.html).toContain(src);
  expect(parseWidgetFile(JSON.parse(JSON.stringify(after)))).toEqual({ ok: true, widget: after });
  expect(withoutPlaces(after)).toEqual({ widget: after, cleaned: 0 });
});

test('however its address is written', () => {
  const letters = base64(PHOTO);
  const clean = `data:image/jpeg;base64,${base64(CLEAN)}`;
  const written: [string, string][] = [
    [`data:Image/JPEG;base64,${letters}`, clean.replace('data:image/jpeg', 'data:Image/JPEG')],
    [`DATA:image/jpeg;BASE64,${letters}`, clean.replace('data:', 'DATA:').replace('base64', 'BASE64')],
    [`data:image/jpeg;charset=utf-8;base64,${letters}`, clean.replace(';base64', ';charset=utf-8;base64')],
    [`data:image/jpeg; base64,${letters}`, clean.replace(';base64', '; base64')],
    [`data:image/jpeg; charset=utf-8 ;base64 ,${letters}`, clean.replace(';base64', '; charset=utf-8 ;base64 ')],
    [`data:image/jpeg ; charset=utf-8 ,${percent(PHOTO)}`, clean.replace(';base64', ' ; charset=utf-8 ;base64')],
    [`data:image/jpeg,${percent(PHOTO)}`, clean],
    [`data:image/jpeg;base64,${letters.replace(/[+/=]/g, (sign) => encodeURIComponent(sign))}`, clean],
    [`data:image/jpeg;base64,${letters.replace(/=+$/, '')}`, clean],
    // in lines, or as a text that was written by a program
    [`data:image/jpeg;base64,${letters.replace(/.{20}/g, '$&\n  ')}`, clean],
    [`data:image/jpeg;base64,${letters.replace(/.{20}/g, '$&\\n').replaceAll('/', '\\/')}`, clean],
    [`data:image\\/jpeg;base64,${letters.replaceAll('/', '\\/')}`, clean.replace('image/', 'image\\/')],
    // from the next line, or after a space
    [`data:image/jpeg;base64,\n${letters}`, clean],
    [`data:image/jpeg;base64,\r\n    ${letters}\r\n  `, clean],
    [`data:image/jpeg;base64, ${letters}`, clean],
    [`data:image/jpeg;base64,\\\n${letters}`, clean],
    [`data:image/jpeg;base64,\\n${letters}`, clean],
    [`data:image/jpeg;base64,&#10;${letters.replace(/.{20}/g, '$&&#xA;')}`, clean],
    [`data:image/jpeg;base64,%0A${letters.replace(/.{20}/g, '$&%0D%0a')}`, clean],
    // a picture says itself what it is
    [`data:image/png;base64,${letters}`, clean.replace('jpeg', 'png')],
  ];
  for (const [src, wanted] of written) {
    const before = widget({ js: `a.src = "${src}"; b();` });
    expect(picturesIn(before), src.slice(0, 40)).toEqual([{ where: 'js', line: 1, type: 'jpeg', place: true }]);
    expect(told(before), src.slice(0, 40)).toEqual([['js', 1]]);
    expect(withoutPlaces(before), src.slice(0, 40)).toEqual({ widget: { ...before, js: `a.src = "${wanted}"; b();` }, cleaned: 1 });
    expect(told(withoutPlaces(before).widget), src.slice(0, 40)).toEqual([]);
  }
  const quoted = widget({ html: `<i style="background: url(&quot;data:image/jpeg;base64,${letters}&quot;)"></i>` });
  expect(withoutPlaces(quoted).widget.html).toBe(`<i style="background: url(&quot;${clean}&quot;)"></i>`);
  const spaced = widget({ html: `<i style="background: url(&#34; data:image/jpeg;base64, ${letters}&#34;)"></i>` });
  expect(withoutPlaces(spaced).widget.html).toBe(`<i style="background: url(&#34; ${clean}&#34;)"></i>`);
  const nested = widget({ js: `a('b.url("data:image/jpeg;base64,${letters}")'); c("url(\\"data:image/jpeg;base64,${letters}\\")");` });
  expect(withoutPlaces(nested).widget.js).toBe(`a('b.url("${clean}")'); c("url(\\"${clean}\\")");`);
  // in a drawing that is written out
  const drawing = widget({ css: `.a { background: url("data:image/svg+xml,<svg><image href='data:image/jpeg;base64,${letters}'/></svg>") }` });
  expect(picturesIn(drawing).map(({ type, place }) => [type, place])).toEqual([['svg', false], ['jpeg', true]]);
  expect(withoutPlaces(drawing).widget.css).toContain(clean);
});

test('a text in a language can be a photo itself, in lines or from the next one, or hold one among its words', () => {
  const letters = base64(PHOTO);
  const clean = `data:image/jpeg;base64,${base64(CLEAN)}`;
  for (const [text, wanted] of [
    [`data:image/jpeg;base64, ${letters}`, clean], [`data:image/jpeg;base64,\n${letters}`, clean], [`data:image/jpeg;base64,${letters.replace(/.{20}/g, '$&\r\n')}\n`, clean],
    [`<p title="\\ \u2019">\t<img src="data:image/jpeg;base64,\n${letters}"></p>`, `<p title="\\ \u2019">\t<img src="${clean}"></p>`],
    [`data:image/jpeg,${percent(PHOTO)}`, clean],
  ] as const) {
    const [before, after] = [text, wanted].map((photo) => widget({ texts: { en: { title: 'Photo', photo } } })) as [WidgetFile, WidgetFile];
    expect(told(before), text.slice(0, 40)).toEqual([['text', 2]]);
    expect(withoutPlaces(before), text.slice(0, 40)).toEqual({ widget: after, cleaned: 1 });
    expect(told(after)).toEqual([]);
  }
});

test('of a list of pictures to choose from only the pictures are read, not how large each is', () => {
  const note = [exifSegment(cameraNote(1))];
  // the letters of a picture end with or without a sign that fills up, by how long it is
  for (const fill of [[], [1], [1, 2]]) {
    const [photo, clean] = [[...note, segment(0xe2, fill)], [segment(0xe2, fill)]].map((before) => jpegOf(3, 2, { before })) as [Uint8Array, Uint8Array];
    for (const list of [(src: string) => `${src} 2x`, (src: string) => `${src} 640w`, (src: string) => `${src}\n  1.5x `, (src: string) => `${src} 1x, /b.png 2x`, (src: string) => `${src}, /b.png 2x`, (src: string) => `/b.png 1x, ${src} 2x, ${src} 3x`, (src: string) => `${src}, ${src} 2x`]) {
      for (const written of [(bytes: Uint8Array) => address('jpeg', bytes), (bytes: Uint8Array) => `data:image/jpeg,${percent(bytes)}`]) {
        const listed = (bytes: Uint8Array, as = written): WidgetFile => widget({ html: `<img srcset="${list(as(bytes))}">` });
        const count = list('-').split('-').length - 1;
        expect(withoutPlaces(listed(photo)), listed(clean).html).toEqual({ widget: listed(clean, (bytes) => address('jpeg', bytes)), cleaned: count });
        expect(withoutPlaces(listed(clean)).cleaned, listed(clean).html).toBe(0);
      }
    }
  }
});

test('a picture that is written out and has more in it than bytes is not taken apart', () => {
  const written = percent(PHOTO);
  // the last of the picture itself, as a page or a script would write it
  for (const letter of ['&amp;', '\\x26', '\u20ac']) {
    const before = widget({ html: `<img src="data:image/jpeg,${written.replace('%01%02%03%ff', `%01%02${letter}%ff`)}">` });
    expect(before.html).toContain(letter);
    expect(withoutPlaces(before).widget, letter).toBe(before);
    expect(picturesIn(before), letter).toEqual([{ where: 'html', line: 1, type: 'jpeg', place: true }]);
  }
});

test('only what is taken out changes: the other pictures stay letter for letter', () => {
  const odd = `data:image/png;base64,${base64(pngOf(2, 2)).replace(/.{10}/g, '$&\n')}`;
  const before = widget({ html: `<img src="${odd}"><img src="${address('jpeg', PHOTO)}"><img src="${odd}">` });
  expect(withoutPlaces(before)).toEqual({ widget: { ...before, html: `<img src="${odd}"><img src="${address('jpeg', CLEAN)}"><img src="${odd}">` }, cleaned: 1 });
});

// ----- what cannot be read -----

test('a widget without pictures stays the same one', () => {
  for (const js of ["'data:image/png;base64,' + code", "'data:image/png;base64,' + '' + ','", '', "if (src.startsWith('data:image/')) a();", 'const src = `data:image/jpeg;base64,${code}`;', "'data:image/png;base64,'"]) {
    const before = widget({ js });
    expect(picturesIn(before)).toEqual([]);
    expect(withoutPlaces(before)).toEqual({ widget: before, cleaned: 0 });
    expect(withoutPlaces(before).widget).toBe(before);
  }
});

test('a picture that goes on in a way that is not read stays as it is, and what was seen of its note is told', () => {
  const letters = base64(PHOTO);
  for (const [more, place] of [['\\u002b', true], ['\\x2f', true], ['&#43;', true], ['${b}', true], ['==', true], ['-', true]] as const) {
    for (const [at, seen] of [[40, place], [letters.length, place], [20, false]] as const) {
      const before = widget({ js: `a.src = "data:image/jpeg;base64,${letters.slice(0, at).replace(/=+$/, '')}${more}${letters}";` });
      expect(picturesIn(before), more).toEqual([{ where: 'js', line: 1, type: 'jpeg', place: seen }]);
      expect(told(before), more).toEqual(seen ? [['js', 1]] : []);
      expect(withoutPlaces(before).widget, more).toBe(before);
    }
  }
});

test('a picture that cannot be read stays as it is', () => {
  for (const src of ['data:image/jpeg;base64,A', 'data:image/jpg;base64,////AAAA', 'data:image/jpeg;base64,/9j/4A==AAAA', 'data:image/jpeg,%FF%D8 and more', `data:image/jpeg;base64,${base64(bytesOf('Exif\0\0', cameraNote(6)))}`]) {
    const before = widget({ js: `a.src = '${src}';` });
    expect(picturesIn(before), src).toEqual([{ where: 'js', line: 1, type: 'jpeg', place: false }]);
    expect(told(before), src).toEqual([]);
    expect(withoutPlaces(before).widget, src).toBe(before);
  }
});

test('a photo that a script puts together stays letter for letter, and what is seen of its note is told', () => {
  const parts = (bytes: Uint8Array, size: number): string[] => base64(bytes).match(new RegExp(`.{1,${size}}`, 'g'))!;
  const photo = jpegOf(3, 2, { before: [exifSegment(cameraNote(1), 'GPSPOSITION-52.0907 and so on, up to the end of what the camera had to say')] });
  const drawing = pngOf(3, 2, [chunk('eXIf', cameraNote(1), 'and so on, up to the end of what there is to say'), chunk('tEXt', 'Comment\0home')]);
  const scripts: [string, Uint8Array, (first: string, rest: string[]) => string][] = [
    ['jpeg', photo, (first, rest) => [first, ...rest].map((part) => `'${part}'`).join(' +\n  ')],
    ['png', drawing, (first, rest) => [first, ...rest].map((part) => `"${part}"`).join('+')],
    ['jpeg', photo, (first, rest) => `[${[first, ...rest].map((part) => `'${part}'`).join(', ')}].join('')`],
    ['jpeg', photo, (first, rest) => `\`${first}\`.concat(${rest.map((part) => `\`${part}\``).join(', ')})`],
    // of a WebP the note stands at the end
    ['webp', webpWide(300, 200, 8, [piece('ICCP', new Uint8Array(90)), piece('EXIF', cameraNote(1))]), (first, rest) => [first, ...rest].map((part) => `'${part}'`).join('\n  + ')],
    ['png', drawing, (first, rest) => [...first.split(/(?<=,)/), ...rest].map((part) => `'${part}'`).join(' + ')],
    // within a longer text
    ['jpeg', photo, (first, rest) => `/\\((.*)\\)/.exec('url(${[...first.split(/(?<=,)/), ...rest].join("' + '")})')[1]`],
    ['webp', webpWide(300, 200, 8, [piece('ICCP', new Uint8Array(90)), piece('EXIF', cameraNote(1))]), (first, rest) => `/\\((.*)\\)/.exec('url(${[first, ...rest].join("' + '")})')[1]`],
  ];
  for (const [type, bytes, write] of scripts) {
    const [one, ...rest] = parts(bytes, 76) as [string, ...string[]];
    const before = widget({ js: `return ${write(`data:image/${type};base64,${one}`, rest)};` });
    const run = (js: string): unknown => (new Function(js) as () => unknown)();
    expect(run(before.js)).toBe(address(type, bytes));
    const { widget: after, cleaned } = withoutPlaces(before);
    expect(run(after.js)).toBe(address(type, bytes));
    expect(after).toBe(before);
    expect(cleaned).toBe(0);
    expect(picturesIn(after)).toEqual([{ where: 'js', line: 1, type, place: true }]);
    expect(told(after)).toEqual([['js', 1]]);
    // also when only what fills up its letters, or what lies behind it, comes from elsewhere
    for (const more of ["'='", 'more']) for (const src of [address(type, bytes).replace(/=+$/, ''), `data:image/${type},${percent(bytes)}`]) {
      const whole = widget({ js: `a.src = '${src}' + ${more};` });
      expect(withoutPlaces(whole).widget).toBe(whole);
      expect(told(whole)).toEqual([['js', 1]]);
    }
  }
});

test('a picture that is cut off anywhere stays as it is with what is seen of its note, and never stops it', () => {
  const whole = [
    PHOTO, jpegOf(3, 2, { before: [XMP, PROFILE, ...REMARKS, exifSegment(cameraNote(6, 'II'))] }), pngOf(3, 2, [chunk('eXIf', cameraNote(6)), chunk('tEXt', 'a\0b')]),
    webpWide(3, 2, 12, [piece('EXIF', cameraNote(5)), piece('XMP ', '<x/>')]), avifOf(avifItem('av01'), avifItem('Exif')), gifOf(3, 2),
  ];
  let seed = 7;
  const random = (below: number): number => { seed = (seed * 48_271) % 2_147_483_647; return seed % below; };
  const count = { cutOff: 0, told: 0 };
  for (let time = 0; time < 200; time += 1) {
    const bytes = whole[time % whole.length]!.slice();
    const cut = bytes.slice(0, random(bytes.length + 1));
    // half of them have a wrong byte as well
    if (time % 2 && cut.length > 0) cut[random(cut.length)] = random(256);
    const letters = time % 3 ? base64(cut) : base64(cut).slice(0, random(200));
    const before = widget({ html: `<img src="data:image/jpeg;base64,${letters}">` });
    const { widget: after, cleaned } = withoutPlaces(before);
    const left = picturesIn(after);
    expect(told(after).length, `${time}`).toBe(left.filter(({ place }) => place).length);
    if (cleaned) expect(left.map(({ place }) => place), `${time}`).toEqual([false]);
    else expect(after, `${time}`).toBe(before);
    if (time % 2 || (cut.length === bytes.length && letters === base64(cut))) continue;
    expect(cleaned, `${time}`).toBe(0);
    count.cutOff += 1;
    count.told += left.filter(({ place }) => place).length;
  }
  expect(holdsPhotoData(PHOTO)).toBe(true);
  expect(count.cutOff).toBeGreaterThan(90);
  expect(count.told).toBeGreaterThan(20);
});

test('code made to be slow is read within 100 ms', () => {
  const lines = [
    'data:image/png;base64,', 'data:image/svg+xml,', "'data:image/svg+xml,", '"data:image/png,', ' data:image/png;base64,AAAA', 'data:image/;a=b;', 'data:image/a;a', ' ', '/9j/',
    "' + '", "'data:image/jpeg;base64, ", '&quot;data:image/jpeg,', 'data:image/jpeg;base64,AA 2x,', '\\n', '&#10;', '&#0', ' 2x', '=', '%',
  ];
  for (const line of lines) for (const quote of ['', '"']) {
    const before = { ...widget({}), js: `${quote}data:image/jpeg;base64,${line.repeat(100_000 / line.length)}` };
    expect(busyFor(() => picturesIn(before), 100), line).toBeLessThan(100);
    expect(busyFor(() => withoutPlaces(before), 100), line).toBeLessThan(100);
  }
});
