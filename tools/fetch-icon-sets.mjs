// Fetches the three sets of icons that can be chosen beside Material: node tools/fetch-icon-sets.mjs [--sheet=<folder>]
// They are files of the project, so a build fetches nothing. Takes the icons that are named in tools/icon-names.mjs and writes
// src/ui/icons/sets/, how many there are of each and their parts of public/licences.txt, or nothing at all.
// --sheet also writes icons.html in that folder, with every icon in Material and in the three sets, to look at, and first the
// pairs that may never be taken for each other, beside each other and as small as they get.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NEVER_ALIKE, SET_NAMES } from './icon-names.mjs';
import { withLicence } from './licences.mjs';
import { npmFiles } from './npm-tarball.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sets = resolve(root, 'src/ui/icons/sets');
const licences = resolve(root, 'public/licences.txt');
const sheet = process.argv.find((word) => word.startsWith('--sheet='))?.slice('--sheet='.length);

/**
 * The sum is what `npm view <name>@<version> dist.integrity` says; `fill` is where the filled drawing of an icon is, if there are any.
 * `digits`: so many behind the point are enough in a box this large. Nobody sees the rest, and whoever chooses the set would fetch it.
 */
const PACKS = [
  {
    set: 'phosphor', title: 'Phosphor', name: '@phosphor-icons/core', version: '2.1.1', licence: 'MIT', box: '0 0 256 256', digits: 1, pen: false,
    integrity: 'sha512-v4ARvrip4qBCImOE5rmPUylOEK4iiED9ZyKjcvzuezqMaiRASCHKcRIuvvxL/twvLpkfnEODCOJp5dM4eZilxQ==',
    line: (name) => `assets/regular/${name}.svg`, fill: (name) => `assets/fill/${name}-fill.svg`,
    // the filled one of these is a solid block with the sign cut out of it
    hasFill: (_, name) => !['dots-six-vertical', 'picnic-table'].includes(name),
  },
  {
    set: 'lucide', title: 'Lucide', name: 'lucide-static', version: '1.94.0', licence: 'ISC, and MIT for what comes from Feather', box: '0 0 24 24', pen: true,
    integrity: 'sha512-g/BZwgqPboPZwtf7CUJgHCK//zBBzVB4xbFRSBEgY6vad5fFY+YkgIWvRtsxQHnW8QM1WlAkrL/wD48xk8QmuQ==',
    line: (name) => `icons/${name}.svg`,
  },
  {
    set: 'tabler', title: 'Tabler', name: '@tabler/icons', version: '3.61.0', licence: 'MIT', box: '0 0 24 24', pen: true,
    integrity: 'sha512-WDY6TLfaGrMV4KP9w7YrHWupMK2pwVRYlQxinosm9v8LYGnpIvRh8rqg1CalUWfHZJUVbax23gFb/ndDjynyWg==',
    line: (name) => `icons/outline/${name}.svg`, fill: (name) => `icons/filled/${name}.svg`,
    /** Not every icon of this set has a filled one; this file of the package says which. */
    list: 'icons.json', hasFill: (list, name) => list[name]?.styles?.filled !== undefined,
  },
];

/** What a shape may say. Whatever else is in a file stops the work: these drawings enter the page as they are. */
const SHAPES = {
  path: ['d'], circle: ['cx', 'cy', 'r'], ellipse: ['cx', 'cy', 'rx', 'ry'], line: ['x1', 'y1', 'x2', 'y2'], polyline: ['points'], polygon: ['points'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
};
const GEOMETRY = /^[MLHVCSQTAZmlhvcsqtaz0-9 ,.-]+$/;
/** What the pen of a set of lines draws with, and what a solid shape is drawn with. */
const PEN = { fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
const SOLID = { fill: 'currentColor' };

/** So far a line may move when its numbers are made shorter, in a box of 256: less than a twentieth of a pixel in an icon of 24. */
const SEEN = 0.5;

const attributesOf = (text) => Object.fromEntries([...text.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map(([, name, value]) => [name, value.replace(/\s+/g, ' ').trim()]));

/** How many numbers each command of a path takes at a time. */
const TAKES = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/** Where a path goes: every point it names, counted from the corner of the box, and the middle of each arc. */
function placesOf(line) {
  const places = [];
  let [at, start] = [[0, 0], [0, 0]];
  for (const [, letter, rest] of line.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const kind = letter.toLowerCase();
    const all = (rest.match(/-?(?:\d*\.\d+|\d+)/g) ?? []).map(Number);
    if (kind === 'z') at = start;
    else if (all.length % TAKES[kind] !== 0) throw new Error(`A path has ${letter}${rest}`);
    for (let first = 0; first < all.length; first += TAKES[kind]) {
      const n = all.slice(first, first + TAKES[kind]);
      const [x, y] = letter === kind ? at : [0, 0];
      const from = at;
      if (kind === 'h') at = [x + n[0], from[1]];
      else if (kind === 'v') at = [from[0], y + n[0]];
      else {
        for (let i = kind === 'a' ? 5 : 0; i < n.length; i += 2) places.push([x + n[i], y + n[i + 1]]);
        at = places.at(-1);
      }
      if (kind === 'a') {
        const [dx, dy] = [(at[0] - from[0]) / 2, (at[1] - from[1]) / 2];
        const half = Math.hypot(dx, dy);
        const off = half === 0 ? 0 : (Math.sqrt(Math.max(0, n[0] ** 2 - half ** 2)) / half) * (n[3] === n[4] ? -1 : 1);
        places.push([from[0] + dx - off * dy, from[1] + dy + off * dx]);
      }
      places.push(at);
      if (kind === 'm' && first === 0) start = at;
    }
  }
  return places;
}

/**
 * The line of a path with no more than so many digits behind each point, as long as it goes the same way to the eye: an arc
 * of about half a circle lands somewhere else when its ends move a little, and a line with one of those stays as it is.
 */
function rounded(line, digits) {
  const short = line.replace(/-?\d*\.\d+/g, (number, at) => {
    const own = String(Number(Number(number).toFixed(digits)) + 0).replace(/^(-?)0\./, '$1.');
    // sometimes nothing stood between two numbers but that point
    return own.startsWith('-') || !/\d/.test(line[at - 1] ?? '') ? own : `,${own}`;
  });
  const [before, after] = [placesOf(line), placesOf(short)];
  return before.every(([x, y], i) => Math.hypot(x - after[i][0], y - after[i][1]) <= SEEN) ? short : line;
}

/** The shapes of a drawing without their frame, or an error when there is anything but shapes in it. */
function shapesOf(file, svg, { box, digits }, look) {
  const wrong = (what) => { throw new Error(`${file} has ${what}`); };
  const [, head, body] = /^<svg\b([^>]*)>([\s\S]*)<\/svg>$/.exec(svg.replace(/<!--[\s\S]*?-->/g, '').trim()) ?? wrong('no drawing');
  const frame = attributesOf(head);
  if (frame.viewBox !== box) wrong(`the box ${frame.viewBox}`);
  for (const name of Object.keys(PEN)) if (frame[name] !== look[name]) wrong(`${name} ${frame[name]}`);
  const shapes = [];
  const rest = body.replace(/<([a-z]+)((?:\s+[\w:-]+\s*=\s*"[^"]*")*)\s*\/>/g, (_, tag, text) => {
    const said = attributesOf(text);
    // a square of the whole box that is never drawn: it only keeps the size in programs for drawing
    if (tag === 'path' && said.stroke === 'none' && said.fill === 'none' && said.d === 'M0 0h24v24H0z') return '';
    const own = SHAPES[tag] ?? wrong(`a <${tag}>`);
    for (const [name, value] of Object.entries(said)) {
      if (!(own.includes(name) && GEOMETRY.test(value)) && !(name === 'fill' && value === 'currentColor')) wrong(`${name}="${value}"`);
    }
    shapes.push(`<${tag}${Object.entries(said).map(([name, value]) => ` ${name}="${name === 'd' && digits !== undefined ? rounded(value, digits) : value}"`).join('')}/>`);
    return '';
  });
  if (rest.trim() || shapes.length === 0) wrong(`more than shapes: ${rest.trim()}`);
  return shapes.join('');
}

/** The two drawings that each of our icons has in Material. */
async function materialOf(names) {
  const read = (name) => readFile(resolve(root, `node_modules/@material-symbols/svg-400/rounded/${name}.svg`), 'utf8');
  return Object.fromEntries(await Promise.all(names.map(async (name) => [name, [await read(name), await read(`${name}-fill`)]])));
}

async function fetchSet(pack, material) {
  const kept = new Map();
  const once = async (url) => {
    if (!kept.has(url)) kept.set(url, await fetch(url));
    return kept.get(url).clone();
  };
  const names = Object.entries(SET_NAMES[pack.set]).filter(([, name]) => name !== null);
  const list = pack.list ? JSON.parse(Buffer.from((await npmFiles(pack, [pack.list], once)).get(pack.list)).toString('utf8')) : null;
  // what Material draws the same both ways is only lines, and a filled one of those is often a solid block with the sign cut out of it
  const filled = (ours, name) => pack.fill !== undefined && material[ours][0] !== material[ours][1] && pack.hasFill(list, name);
  const wanted = names.flatMap(([ours, name]) => [pack.line(name), ...(filled(ours, name) ? [pack.fill(name)] : [])]);
  const files = await npmFiles(pack, ['LICENSE', ...wanted], once);
  const drawing = (path, look) => shapesOf(`${pack.title}: ${path}`, files.get(path).toString('utf8'), pack, look);
  const icons = names.map(([ours, name]) => [ours, [drawing(pack.line(name), pack.pen ? PEN : SOLID), ...(filled(ours, name) ? [drawing(pack.fill(name), SOLID)] : [])]]);
  return { ...pack, icons: Object.fromEntries(icons), text: files.get('LICENSE').toString('utf8').replaceAll('\r\n', '\n') };
}

const moduleOf = ({ name, version, licence, box, pen, icons }) => `// Written by tools/fetch-icon-sets.mjs from ${name} ${version} (${licence}; the whole text is in public/licences.txt).
import type { SetDrawings } from './types';

export const DRAWINGS: SetDrawings = {
  box: '${box}',
  line: ${pen},
  icons: {
${Object.entries(icons).map(([name, both]) => `    ${name}: [${both.map((one) => `'${one}'`).join(', ')}],`).join('\n')}
  },
};
`;

/** Every icon in Material and in the three sets, off and on, large enough to judge. */
function sheetOf(fetched, material) {
  const svg = (box, look, shapes) => `<svg viewBox="${box}" ${Object.entries(look).map(([name, value]) => `${name}="${value}"`).join(' ')}>${shapes}</svg>`;
  const cell = (drawings, name) => `<td>${drawings.join('')}<small>${name}</small></td>`;
  const none = '<td class="none">Material</td>';
  const drawingsOf = ({ box, pen, icons }, ours) => {
    const [line, fill] = icons[ours] ?? [];
    return line === undefined ? null : [svg(box, pen ? PEN : SOLID, line), ...(fill ? [svg(box, SOLID, fill)] : [])];
  };
  const rows = Object.keys(material).map((ours) => `<tr><th>${ours}</th>${cell(material[ours], '')}${fetched.map((one) => {
    const drawings = drawingsOf(one, ours);
    return drawings ? cell(drawings, SET_NAMES[one.set][ours]) : none;
  }).join('')}</tr>`);
  // off beside off and on beside on, in the sizes an icon has on a tile
  const beside = (one, other) => `<td>${[16, 20, 24].map((size) => `<p class="s${size}">${[0, 1].map((on) => `${one[on] ?? one[0]}${other[on] ?? other[0]}`).join(' ')}</p>`).join('')}</td>`;
  const pairs = NEVER_ALIKE.map(([one, other]) => `<tr><th>${one}<br>${other}</th>${beside(material[one], material[other])}${fetched.map((set) => {
    const both = [drawingsOf(set, one), drawingsOf(set, other)];
    return both.includes(null) ? none : beside(...both);
  }).join('')}</tr>`);
  return `<!doctype html><meta charset="utf-8"><title>Icons</title>
<style>body { font: 12px sans-serif } table { border-collapse: collapse } th { text-align: left } td, th { border: 1px solid #ccc; padding: 4px 8px } svg { width: 36px; height: 36px; margin-right: 6px } small { display: block } .s16 svg { width: 16px; height: 16px } .s20 svg { width: 20px; height: 20px } .s24 svg { width: 24px; height: 24px } p { margin: 2px; white-space: pre } .none { color: #999 }</style>
<table><tr><th></th><th>Material</th>${fetched.map(({ title }) => `<th>${title}</th>`).join('')}</tr>${pairs.join('\n')}</table>
<table><tr><th></th><th>Material</th>${fetched.map(({ title, icons }) => `<th>${title}: ${Object.keys(icons).length} of ${rows.length}</th>`).join('')}</tr>${rows.join('\n')}</table>
`;
}

const COUNTS = /^(export const SET_COUNTS: .* = ).*;$/m;
let fetched;
let material;
let index;
try {
  material = await materialOf(Object.keys(SET_NAMES.phosphor));
  index = await readFile(resolve(sets, 'index.ts'), 'utf8');
  if (!COUNTS.test(index)) throw new Error('src/ui/icons/sets/index.ts has no line for SET_COUNTS');
  fetched = [];
  for (const pack of PACKS) fetched.push(await fetchSet(pack, material));
} catch (error) {
  console.error(`${error.message}${error.cause ? ` (${error.cause.message})` : ''}. Nothing was written.`);
  process.exit(1);
}

for (const one of fetched) await writeFile(resolve(sets, `${one.set}.ts`), moduleOf(one));
const counts = fetched.map(({ set, icons }) => `${set}: ${Object.keys(icons).length}`).join(', ');
await writeFile(resolve(sets, 'index.ts'), index.replace(COUNTS, `$1{ ${counts} };`));
await writeFile(licences, fetched.reduce((text, one) => withLicence(text, `The icons: ${one.title}`, one.text), await readFile(licences, 'utf8')));
if (sheet) {
  await mkdir(sheet, { recursive: true });
  await writeFile(resolve(sheet, 'icons.html'), sheetOf(fetched, material));
}
console.log(`Saved ${counts}, of ${Object.keys(material).length} icons (checksums verified).${sheet ? ` To look at: ${resolve(sheet, 'icons.html')}` : ''}`);
