import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { woff2Info } from '../../src/files/woff2-check';
import { withLicence } from '../../tools/licences.mjs';
import { npmFiles } from '../../tools/npm-tarball.mjs';
import { BUILDS, builtApp } from '../helpers/built';
import { fontGlyphs } from '../helpers/font-glyphs';

// The fonts that come with the app are files of the project: fetched once, always the same, and with their licences.

const FOLDER = 'src/ui/fonts';
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

const LETTERS = [
  { file: 'fraunces', family: 'Fraunces Variable', weights: [100, 900], maker: 'Copyright 2020 The Fraunces Project Authors (github.com/undercasetype/Fraunces)' },
  { file: 'jetbrains-mono', family: 'JetBrains Mono Variable', weights: [100, 800], maker: 'Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono)' },
  { file: 'outfit', family: 'Outfit Variable', weights: [100, 900], maker: 'Copyright 2021 The Outfit Project Authors (https://github.com/Outfitio/Outfit-Fonts)' },
  { file: 'atkinson-hyperlegible-next', family: 'Atkinson Hyperlegible Next Variable', weights: [200, 800], maker: 'Copyright 2020-2024 The Atkinson Hyperlegible Next Project Authors (https://github.com/googlefonts/atkinson-hyperlegible-next)' },
  { file: 'nunito', family: 'Nunito Variable', weights: [200, 1000], maker: 'Copyright 2014 The Nunito Project Authors (https://github.com/googlefonts/nunito)' },
  { file: 'oswald', family: 'Oswald Variable', weights: [200, 700], maker: 'Copyright 2016 The Oswald Project Authors (https://github.com/googlefonts/OswaldFont)' },
] as const;
const SUBSETS = ['latin', 'latin-ext'] as const;
const nameOf = (letter: string, subset: string): string => `${letter}-${subset}-wght-normal.woff2`;
const FILES = LETTERS.flatMap(({ file }) => SUBSETS.map((subset) => nameOf(file, subset)));

const SUMS: Record<string, string> = {
  'fraunces-latin-wght-normal.woff2': '0c1f61f79bbc1ee1676e9e84cc062066b4ec64ed48d29b9a18526da5aeab245b',
  'fraunces-latin-ext-wght-normal.woff2': '48268965c73614e0dfae35291c980d1eadd4ad106058ba6541da2eeec8212949',
  'jetbrains-mono-latin-wght-normal.woff2': '18be452724bfdc236c074ca94a249a7f41a86752c7d04ab258ce9ed5651f6a7e',
  'jetbrains-mono-latin-ext-wght-normal.woff2': '79bfdab9ba467e26eea4122e6f2567e188dd8a09a8c730d501fc487c4ab99c6e',
  'outfit-latin-wght-normal.woff2': '6c18d579fd87c3776be068b762cbc83fde3acb543d49eabd3ade842eb987e887',
  'outfit-latin-ext-wght-normal.woff2': '0f53d1c03b3918d744a843b5039001ee31695ca1e255e3914188df81beb461e9',
  'atkinson-hyperlegible-next-latin-wght-normal.woff2': '18b2a1a39a2fa298b0ba5390aca68462669826c90925656f1c1f6796e0e1bbaf',
  'atkinson-hyperlegible-next-latin-ext-wght-normal.woff2': '7dae0c6c66af1aec82e096186aeb1f0e6fa36ab8061ed65422f2b7daf4dd93f3',
  'nunito-latin-wght-normal.woff2': 'ba344451eab25b217a165363b1982048a5e5830a0daf36577973955a04cac793',
  'nunito-latin-ext-wght-normal.woff2': '2c8d792869818ecb253a46bc3c63c7013df7aac2f69291c3c85e5cdc94160960',
  'oswald-latin-wght-normal.woff2': 'bd73278ee0c50041b91b4c03d1229e35b501637f46b6409e7da2d3a758446ea5',
  'oswald-latin-ext-wght-normal.woff2': '7989ccc7770f5aeffa67e088bcd3b294d42fae2f8b0eca3c3c51b953d1f735cc',
};

const read = (name: string): Uint8Array => readFileSync(join(FOLDER, name));

describe('the six fonts', () => {
  test('are two files each, and nothing else lies beside them', () => {
    expect(readdirSync(FOLDER).sort()).toEqual(['faces.css', ...FILES].sort());
  });

  test('are exactly the files that were fetched', () => {
    expect(Object.fromEntries(FILES.map((name) => [name, sha256(read(name))]))).toEqual(SUMS);
  });

  test('are whole fonts of the web, and together no more than 400 kB', () => {
    for (const name of FILES) expect([name, woff2Info(read(name))]).toEqual([name, { variable: true }]);
    expect(FILES.reduce((sum, name) => sum + statSync(join(FOLDER, name)).size, 0)).toBeLessThanOrEqual(400_000);
  });

  test.each(LETTERS)('$file draws an ë and a euro sign, and varies in weight alone', ({ file, weights: [min, max] }) => {
    const [latin, more] = SUBSETS.map((subset) => fontGlyphs(read(nameOf(file, subset))));
    expect(latin!.has('ë')).toBe(true);
    expect(latin!.has('€') || more!.has('€')).toBe(true);
    // a letter that is in none of them is not found either
    expect(latin!.has('月') || more!.has('月')).toBe(false);
    for (const one of [latin!, more!]) expect(one.axes).toEqual([{ tag: 'wght', min, max }]);
  });
});

describe('the rules that name them', () => {
  const css = readFileSync(join(FOLDER, 'faces.css'), 'utf8');
  const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(([, body]) => Object.fromEntries(
    body!.split(';').map((line) => line.trim()).filter(Boolean).map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()]),
  ));

  test('are one for every file, upright, and shown in another font until it is there', () => {
    expect(faces).toHaveLength(12);
    expect(css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@font-face\s*\{[^}]*\}/g, '').trim()).toBe('');
    expect(css).not.toMatch(/italic|oblique/);
    expect(faces.map((face) => face['src'])).toEqual(LETTERS.flatMap(({ file }) => [...SUBSETS].reverse().map((subset) => `url(./${nameOf(file, subset)}) format('woff2-variations')`)));
    for (const face of faces) {
      expect(Object.keys(face).sort()).toEqual(['font-display', 'font-family', 'font-style', 'font-weight', 'src', 'unicode-range']);
      expect(face).toMatchObject({ 'font-style': 'normal', 'font-display': 'swap' });
    }
  });

  test('take nothing from the internet', () => {
    expect(css).not.toMatch(/https?:|\/\/|@import/);
  });

  test('give every font its name and the weights it can take', () => {
    expect(faces.map((face) => [face['font-family'], face['font-weight']])).toEqual(LETTERS.flatMap(({ family, weights }) => SUBSETS.map(() => [`'${family}'`, weights.join(' ')])));
  });

  test('ask for a file only for the letters it has', () => {
    const covers = (range: string, letter: string): boolean => range.split(',').some((part) => {
      const [first, last = first] = part.trim().replace(/^U\+/, '').split('-').map((hex) => parseInt(hex, 16));
      return letter.codePointAt(0)! >= first! && letter.codePointAt(0)! <= last!;
    });
    LETTERS.forEach(({ file }, i) => SUBSETS.forEach((subset, j) => {
      const range = faces[i * 2 + (1 - j)]!['unicode-range']!;
      const glyphs = fontGlyphs(read(nameOf(file, subset)));
      for (const letter of ['a', 'ë', '€', 'ő', 'ş']) if (covers(range, letter)) expect([file, subset, letter, glyphs.has(letter)]).toEqual([file, subset, letter, true]);
      expect(covers(range, 'ë')).toBe(subset === 'latin');
      expect(covers(range, 'ő')).toBe(subset === 'latin-ext');
    }));
  });

  test('come after those of the font everything has now', () => {
    expect([...readFileSync('src/ui/fonts.ts', 'utf8').matchAll(/^import '([^']+)';$/gm)].map(([, path]) => path)).toEqual(['@fontsource-variable/google-sans-flex/opsz.css', './fonts/faces.css']);
  });
});

describe('the licences', () => {
  const text = readFileSync('public/licences.txt', 'utf8');
  const words = (one: string): string => one.replace(/\s+/g, ' ').trim();

  test('of the fonts: the whole of the Open Font License, with the line of every maker', () => {
    const own = readFileSync('node_modules/@fontsource-variable/google-sans-flex/LICENSE', 'utf8');
    const [maker, ...rest] = own.split('\n');
    expect(maker).toMatch(/^Copyright .*Google/);
    expect(text).toContain(maker);
    expect(text).toContain(rest.join('\n').trim());
    for (const { file, maker: line } of LETTERS) expect([file, text.includes(line)]).toEqual([file, true]);
    expect(text).toContain('SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007');
  });

  test('of the icons: the whole of the Apache License', () => {
    const own = readFileSync('node_modules/@material-symbols/svg-400/LICENSE', 'utf8');
    expect(words(own)).toContain('Apache License Version 2.0, January 2004');
    expect(text).toContain(own.trim());
  });

  test('stand each under the name of what they are for, and a new text takes the place of the old one', () => {
    const one = withLicence('Some words.\n', 'Font A', 'Copyright A\n\nDo as you like.\n');
    expect(one).toMatch(/^Some words\.\n\n=+\nFont A\n=+\n\nCopyright A\n\nDo as you like\.\n$/);
    const two = withLicence(one, 'Icons B', 'Copyright B');
    expect(two.startsWith(one)).toBe(true);
    expect(two).toMatch(/\n\n=+\nIcons B\n=+\n\nCopyright B\n$/);
    expect(withLicence(two, 'Icons B', 'Copyright B')).toBe(two);
    const changed = withLicence(two, 'Font A', 'Copyright A, $& and others');
    expect(changed).toBe(two.replace('Copyright A\n\nDo as you like.', () => 'Copyright A, $& and others'));
  });
});

test('none of the six is a package of the project', () => {
  for (const path of ['package.json', 'package-lock.json', 'homey-app/package.json']) {
    const text = readFileSync(path, 'utf8');
    for (const { file } of LETTERS) expect([path, file, text.includes(`@fontsource-variable/${file}`)]).toEqual([path, file, false]);
  }
});

test.each(BUILDS)('the build of %s has all twelve and the licences', (config) => {
  const { folder, files } = builtApp(config);
  expect(readFileSync(join(folder, 'licences.txt'), 'utf8')).toBe(readFileSync('public/licences.txt', 'utf8'));
  const fonts = files.filter((path) => path.endsWith('.woff2')).map((path) => sha256(readFileSync(join(folder, path))));
  for (const name of FILES) expect([name, fonts.includes(SUMS[name]!)]).toEqual([name, true]);
}, 120_000);

describe('what is fetched from the register of packages', () => {
  /** One file as it stands in a package: a head of 512 bytes, and its bytes filled up to whole blocks. */
  const entry = (path: string, body: string, type = '0'): Buffer => {
    const head = Buffer.alloc(512);
    head.write(path, 0, 'latin1');
    head.write(`${Buffer.byteLength(body).toString(8).padStart(11, '0')}\0`, 124, 'latin1');
    head.write(type, 156, 'latin1');
    head.write('ustar\0', 257, 'latin1');
    return Buffer.concat([head, Buffer.from(body), Buffer.alloc((512 - (Buffer.byteLength(body) % 512)) % 512)]);
  };
  const long = `package/icons/${'a'.repeat(120)}.svg`;
  const said = (path: string): string => { const rest = ` path=${path}\n`; return `${rest.length + 3}${rest}`; };
  const packed = gzipSync(Buffer.concat([
    entry('package/LICENSE', 'Do as you like.'), entry('package/icons/', '', '5'), entry('package/icons/a.svg', '<svg/>'), entry('package/empty', ''),
    entry('PaxHeader/long', said(long), 'x'), entry(long.slice(0, 100), 'long'), Buffer.alloc(1024),
  ]));
  const integrity = `sha512-${createHash('sha512').update(packed).digest('base64')}`;
  const from = (answer: () => Response): { asked: string[]; fetch: (url: string) => Promise<Response> } => {
    const asked: string[] = [];
    return { asked, fetch: async (url) => { asked.push(url); return answer(); } };
  };
  const good = () => new Response(new Uint8Array(packed));
  const pack = { name: '@maker/things', version: '1.2.3', integrity };
  const texts = (files: Map<string, Uint8Array>): Record<string, string> => Object.fromEntries([...files].map(([path, bytes]) => [path, Buffer.from(bytes).toString()]));

  test('is one version, and only the files that were asked for', async () => {
    const register = from(good);
    expect(texts(await npmFiles(pack, ['LICENSE', 'icons/a.svg', 'empty'], register.fetch))).toEqual({ LICENSE: 'Do as you like.', 'icons/a.svg': '<svg/>', empty: '' });
    expect(register.asked).toEqual(['https://registry.npmjs.org/@maker/things/-/things-1.2.3.tgz']);
    await npmFiles({ ...pack, name: 'things' }, ['LICENSE'], register.fetch);
    expect(register.asked[1]).toBe('https://registry.npmjs.org/things/-/things-1.2.3.tgz');
  });

  test('also when its name is too long for the head', async () => {
    const path = long.slice('package/'.length);
    expect(texts(await npmFiles(pack, [path], from(good).fetch))).toEqual({ [path]: 'long' });
  });

  test('is nothing at all when the sum is another one', async () => {
    const other = { ...pack, integrity: `sha512-${createHash('sha512').update('other').digest('base64')}` };
    await expect(npmFiles(other, ['LICENSE'], from(good).fetch)).rejects.toThrow('@maker/things 1.2.3 is not the package that was expected');
    await expect(npmFiles({ ...pack, integrity: '' }, ['LICENSE'], from(good).fetch)).rejects.toThrow('is not the package that was expected');
  });

  test('is nothing at all when a file is not in it, or the register does not have it', async () => {
    await expect(npmFiles(pack, ['LICENSE', 'icons/b.svg'], from(good).fetch)).rejects.toThrow('@maker/things 1.2.3 has no icons/b.svg');
    await expect(npmFiles(pack, ['LICENSE'], from(() => new Response('', { status: 404 })).fetch)).rejects.toThrow('HTTP 404');
  });
});
