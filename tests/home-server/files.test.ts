import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FILE_LIMITS, FILE_READS, STORE_LIMITS, USERDATA_LIMITS } from '../../src/files/limits';
import { photoName } from '../../src/files/photo-name';
import { cleanSvg } from '../../src/files/svg-clean';
import type { FilePart, FilesDoc, StoredFile, TrashFile } from '../../src/files/types';
import { createSharedFiles, type SharedFiles, type SharedFilesDeps } from '../../src/home-server/files';
import { createUserdata, type Userdata } from '../../src/home-server/userdata';
import { cameraNote, exifSegment, jpegOf, pngOf, woff2Of } from '../helpers/file-bytes';

const DAY = 86_400_000;
const PLACE = 'GPS 52.1';

let folder = '';
beforeEach(() => { folder = join(mkdtempSync(join(tmpdir(), 'mh-')), 'userdata'); });
afterEach(() => { rmSync(join(folder, '..'), { recursive: true, force: true }); });

const onDisk = (): string[] => (existsSync(join(folder, 'files')) ? readdirSync(join(folder, 'files')).sort() : []);
const hex = (n: number): string => n.toString(16).padStart(32, '0');
const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
/** Another photo for every number; `length`: with so many bytes in its picture. */
const photo = (n: number, length = 0): Uint8Array => { const whole = jpegOf(100 + n, 100); return Buffer.concat([whole.subarray(0, -2), new Uint8Array(length).fill(5), whole.subarray(-2)]); };
const LIGHT = Buffer.alloc(2 + 6 * 24 * 16, 9).toString('base64');
/** A photo as a page sends it. */
const sent = (name: string, n: number, more: Record<string, unknown> = {}) => ({ name, kind: 'photo', data: base64(photo(n)), small: base64(pngOf(48, 30 + n)), light: LIGHT, ...more });
/** What one of those takes in the count. */
const BYTES = photo(1).length + pngOf(48, 31).length;

interface Kept { list?: string; key?: string }
interface Bed {
  kept: Kept;
  /** What was written, taken away and saved, in that order. */
  did: string[];
  log: ReturnType<typeof vi.fn<(text: string) => void>>;
  now: number;
  /** The settings cannot be written. */
  refuses: boolean;
  timers: Map<number, { fn: () => void; ms: number }>;
  list(): FilesDoc;
  /** The folder as the last start got it. */
  userdata: Userdata;
  /** Each write waits for this. */
  writes: Promise<unknown>;
  free: number | null;
  make(over?: Partial<SharedFilesDeps>): SharedFiles;
  /** A start of the app that is done with looking and tidying up. */
  start(): Promise<SharedFiles>;
}
/** A hub: its settings and its folder outlive every start. What the folder is asked can be counted, held up or refused. */
function hub(kept: Kept = {}): Bed {
  const did: string[] = [];
  const log = vi.fn<(text: string) => void>();
  let timer = 0;
  const bed: Bed = {
    kept, did, log, now: Date.now(), refuses: false, timers: new Map(), userdata: null as unknown as Userdata, writes: Promise.resolve(), free: null,
    list: () => JSON.parse(kept.list!) as FilesDoc,
    make(over = {}) {
      const real = createUserdata({ folder, load: () => kept.key, save: (key) => { kept.key = key; }, random: randomBytes, free: async () => bed.free, log });
      bed.userdata = {
        ...real,
        write: async (path, bytes) => { did.push(`write ${path}`); await bed.writes; return real.write(path, bytes); },
        remove: async (path) => { did.push(`remove ${path}`); return real.remove(path); },
      };
      return createSharedFiles({
        load: () => (kept.list === undefined ? undefined : JSON.parse(kept.list)),
        save: (doc) => { if (bed.refuses) throw new Error('No space left for avondmeer'); did.push('save'); kept.list = JSON.stringify(doc); },
        userdata: bed.userdata, now: () => bed.now, random: randomBytes,
        setTimeout: (fn, ms) => { timer += 1; bed.timers.set(timer, { fn, ms }); return timer; },
        clearTimeout: (handle) => { bed.timers.delete(handle as number); },
        log, ...over,
      });
    },
    async start() {
      const files = bed.make();
      expect(await files.ready()).toBe(true);
      await settled(files);
      return files;
    },
  };
  return bed;
}
/** Everything that was under way is done: changes go one after another. */
const settled = (files: SharedFiles) => files.change([]);

async function added(files: SharedFiles, raw: unknown, by = 'laptop') {
  const answer = await files.add(by, raw);
  if ('no' in answer) throw new Error(`refused: ${answer.no}`);
  return answer;
}
/** All of a part, a piece at a time. */
async function all(files: SharedFiles, id: string, part: FilePart = 'whole'): Promise<Buffer | null> {
  const found: Buffer[] = [];
  for (let n = 0, pieces = 1; n < pieces; n += 1) {
    const piece = await files.piece(id, part, n);
    if (!piece) return null;
    pieces = piece.pieces;
    found.push(piece.bytes);
  }
  return Buffer.concat(found);
}
const names = (files: SharedFiles): string[] => files.view('edit').files.map(({ name }) => name);

/** A line of the list as it is kept, for contents that are not looked into. */
const line = (n: number, more: Partial<StoredFile> = {}): StoredFile => ({
  id: hex(n), name: `photo-${n}`, aliases: [], kind: 'photo', type: 'image/jpeg', bytes: 1000, small: 0, light: false,
  added: '2026-01-01T00:00:00.000Z', hash: createHash('sha256').update(String(n)).digest('hex'), seal: '', by: 'laptop', from: 'house', ...more,
});
const thrown = (n: number, gone: number, more: Partial<TrashFile> = {}): TrashFile => ({ ...line(n), key: `gone-${n}`, gone: new Date(gone).toISOString(), why: 'removed', ...more });
/** A hub that has these lines, with something behind each of them. */
async function hubWith(files: unknown[], trash: unknown[] = []) {
  const bed = hub();
  bed.make();
  for (const { id } of [...files, ...trash] as Partial<StoredFile>[]) if (id) await bed.userdata.write(`files/${id}`, new Uint8Array(10));
  const seal = bed.userdata.keyId();
  const sealed = (one: unknown): unknown => (typeof one === 'object' ? { ...one, seal } : one);
  bed.kept.list = JSON.stringify({ version: 1, revision: 7, files: files.map(sealed), trash: trash.map(sealed) });
  bed.did.length = 0;
  return bed;
}
/** What is on the disk was written so many days ago. */
function aged(days: number, now: number, which: (name: string) => boolean = () => true): void {
  for (const name of onDisk().filter(which)) utimesSync(join(folder, 'files', name), (now - days * DAY) / 1000, (now - days * DAY) / 1000);
}

describe('adding', () => {
  test('a photo is in the list and comes back a piece at a time, also at the next start', async () => {
    const bed = hub();
    const files = await bed.start();
    expect([files.revision(), files.view('edit').files]).toEqual([0, []]);
    const whole = photo(1, FILE_LIMITS.piece + 5000);
    const small = photo(2);
    const { file, same, revision } = await added(files, { ...sent('avondmeer', 1), data: base64(whole), small: base64(small), colours: ['#112233', '#AABBCC'], average: '#445566' });
    expect([same, revision, files.revision()]).toEqual([false, 1, 1]);
    expect(file).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{32}$/), name: 'avondmeer', aliases: [], kind: 'photo', type: 'image/jpeg', bytes: whole.length, small: small.length, light: true,
      width: 101, height: 100, colours: ['#112233', '#AABBCC'], average: '#445566', added: new Date(bed.now).toISOString(), by: 'laptop', from: 'house',
    });
    const view = files.view('edit');
    expect(view.files).toEqual([file]);
    expect(view.used).toEqual({ bytes: whole.length + small.length, files: 1 });
    expect(onDisk()).toEqual([file.id, `${file.id}-l`, `${file.id}-s`]);
    expect(files.info(file.id)).toMatchObject({ name: 'avondmeer', hash: createHash('sha256').update(whole).digest('hex'), seal: bed.userdata.keyId() });

    const again = await bed.start();
    for (const now of [files, again]) {
      const pieces = [await now.piece(file.id, 'whole', 0), await now.piece(file.id, 'whole', 1)];
      expect(pieces.map((piece) => [piece!.bytes.length, piece!.pieces, piece!.total])).toEqual([[FILE_LIMITS.piece, 2, whole.length], [whole.length - FILE_LIMITS.piece, 2, whole.length]]);
      expect((await all(now, file.id))!.equals(whole)).toBe(true);
      expect((await all(now, file.id, 'small'))!.equals(small)).toBe(true);
      expect((await now.piece(file.id, 'light', 0))!.bytes.toString()).toBe(LIGHT);
    }
    expect(again.view('edit')).toEqual(view);
    expect(bed.did.filter((what) => what === 'save')).toHaveLength(1);
  });

  test('nothing hidden in a photo is kept, nor can anything of it be read in the folder or the settings', async () => {
    const bed = hub();
    const files = await bed.start();
    const { file } = await added(files, sent('strand', 1, { data: base64(jpegOf(300, 200, { before: [exifSegment(cameraNote(1))] })) }));
    expect((await all(files, file.id))!.equals(jpegOf(300, 200))).toBe(true);
    for (const name of onDisk()) for (const plain of [PLACE, 'JFIF', LIGHT.slice(0, 20), 'strand']) expect(readFileSync(join(folder, 'files', name), 'latin1')).not.toContain(plain);
    expect(bed.kept.list).not.toContain(LIGHT);
  });

  test('a font and an icon too, without what only a photo has', async () => {
    const files = await hub().start();
    const font = await added(files, { name: 'krul', kind: 'font', data: base64(woff2Of([1, 47])), from: 'package' });
    expect(font.file).toMatchObject({ kind: 'font', type: 'font/woff2', small: 0, light: false, variable: true, from: 'package' });
    const svg = cleanSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20v20z"/></svg>')!;
    const icon = await added(files, { name: 'zon', kind: 'icon', data: base64(Buffer.from(svg)), width: 999 });
    expect(icon.file).toEqual(expect.objectContaining({ kind: 'icon', type: 'image/svg+xml', bytes: svg.length }));
    // how large it is says the file itself, not who sent it
    expect(icon.file).not.toHaveProperty('width');
    expect([await files.piece(icon.file.id, 'small', 0), await files.piece(icon.file.id, 'light', 0)]).toEqual([null, null]);
  });

  test('every page hears which icons came from somebody else, for on a lock there may be none of those', async () => {
    const files = await hub().start();
    const svg = (side: number): string => base64(Buffer.from(cleanSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20v${side}z"/></svg>`)!));
    await added(files, { name: 'zon', kind: 'icon', data: svg(20), from: 'package' });
    await added(files, { name: 'maan', kind: 'icon', data: svg(10) });
    await added(files, sent('zee', 1, { colours: ['#2050a0'], average: '#305080', from: 'package' }));
    const marks = (who: 'edit' | 'use' | 'away') => files.view(who).files.map(({ name, from, other }) => [name, from ?? null, other ?? null]);
    for (const who of ['use', 'away'] as const) expect(marks(who), who).toEqual([['zon', null, true], ['maan', null, null], ['zee', null, null]]);
    expect(marks('edit')).toEqual([['zon', 'package', null], ['maan', 'house', null], ['zee', 'package', null]]);
  });

  test('the name of a photo that was thrown away shows no other one, and it comes back under it', async () => {
    const files = await hub().start();
    const [{ file: lake }] = [await added(files, sent('image', 1))];
    await files.change([{ do: 'remove', name: 'image' }]);
    const shown = () => files.view('use').files.find(({ name, aliases }) => [name, ...aliases].includes('image'))?.id ?? null;
    const other = await added(files, sent('image', 2));
    expect([other.file.name, shown()]).toEqual(['image-2', null]);
    // the same one once more is the one with the number
    expect(await added(files, sent('image', 2))).toMatchObject({ file: { name: 'image-2' }, same: true });
    await files.change([{ do: 'restore', key: files.view('edit').trash[0]!.key }]);
    expect([names(files), shown()]).toEqual([['image-2', 'image'], lake.id]);
  });

  test('keeps off the name of what was thrown away and off one that a widget still has, both at once', async () => {
    const files = hub().make({ held: () => new Set(['image-2']) });
    await added(files, sent('image', 1));
    await files.change([{ do: 'remove', name: 'image' }]);
    expect((await added(files, sent('image', 2))).file.name).toBe('image-3');
    // it is found again past both of them
    expect(await added(files, sent('image', 2))).toMatchObject({ file: { name: 'image-3' }, same: true });
    // what comes with a package names its files itself, but for what can still come back
    expect((await added(files, sent('image', 3, { from: 'package' }))).file.name).toBe('image-2');
    await files.change([{ do: 'restore', key: files.view('edit').trash[0]!.key }]);
    expect(names(files)).toEqual(['image-3', 'image-2', 'image']);
  });

  test('a photo that was thrown away and is added again has its name back', async () => {
    const files = await hub().start();
    const { file } = await added(files, sent('image', 1));
    await files.change([{ do: 'remove', name: 'image' }]);
    expect((await added(files, sent('image', 1))).file).toMatchObject({ id: file.id, name: 'image' });
  });

  test('also when it had come in the place of another one under that name; a widget that still has the name keeps the other one off', async () => {
    const held = new Set<string>();
    const files = hub().make({ held: () => held });
    await added(files, sent('image', 1));
    await added(files, sent('image', 2, { replace: 'image' }));
    await files.change([{ do: 'remove', name: 'image' }]);
    expect((await added(files, sent('image', 2))).file.name).toBe('image');
    await files.change([{ do: 'remove', name: 'image' }]);
    held.add('image');
    expect((await added(files, sent('image', 1))).file.name).toBe('image-2');
    expect((await added(files, sent('image', 2))).file.name).toBe('image');
  });

  test('a photo of a package that looks like an alarm may not lie on a tile, and every list says so; one of the house may', async () => {
    const bed = hub();
    const files = await bed.start();
    const marks = (from: SharedFiles, who: 'edit' | 'use' | 'away' = 'edit') => from.view(who).files.map(({ name, noTile }) => [name, noTile ?? null]);
    const [day, night] = [{ colours: ['#ffdad6'], average: '#ffdad6' }, { colours: ['#2050a0'], average: '#93000a' }];
    expect((await added(files, sent('dag', 1, { ...day, from: 'package' }))).file.noTile).toBe(true);
    await added(files, sent('nacht', 2, { ...night, from: 'package' }));
    await added(files, sent('eigen', 1, day));
    await added(files, sent('eigen-nacht', 3, night));
    await added(files, sent('zee', 4, { colours: ['#2050a0'], average: '#305080', from: 'package' }));
    const expected = [['dag', true], ['nacht', true], ['eigen', null], ['eigen-nacht', null], ['zee', null]];
    for (const who of ['edit', 'use', 'away'] as const) expect(marks(files, who), who).toEqual(expected);
    expect(marks(await bed.start())).toEqual(expected);
    // it is worked out from what is kept, not kept itself, and another name changes nothing
    expect(bed.kept.list).not.toContain('noTile');
    await files.change([{ do: 'rename', name: 'dag', to: 'ochtend' }, { do: 'remove', name: 'nacht' }]);
    expect(marks(files)[0]).toEqual(['ochtend', true]);
    expect(files.view('edit').trash).toMatchObject([{ name: 'nacht', noTile: true }]);
  });

  test('what a page brought in with a package is its own to take back, until another device wants it as well', async () => {
    const bed = hub();
    const files = await bed.start();
    const { file: { id, claim } } = await added(files, sent('nacht', 1, { from: 'package', claim: 'page-1' }));
    expect([claim, 'claim' in files.view('use').files[0]!]).toEqual(['page-1', false]);
    const again = await bed.start();
    expect(again.view('edit').files[0]!.claim).toBe('page-1');
    expect(await again.change([{ do: 'keep', name: 'nacht', id }])).toEqual({ revision: 2 });
    expect(await again.change([{ do: 'remove', name: 'nacht', claim: 'page-1' }])).toEqual({ no: 'gone' });
    expect(again.view('edit').files.map(({ name, claim: now }) => [name, now])).toEqual([['nacht', undefined]]);
    expect(await again.add('laptop', sent('dag', 2, { from: 'package', claim: 'a b' }))).toEqual({ no: 'bad' });
  });

  test('what a package brought and the house adds as well is kept as one of the house, and its contents are not written again', async () => {
    const bed = hub();
    const files = await bed.start();
    const night = { colours: ['#93000a'], average: '#93000a' };
    const { file } = await added(files, sent('nacht', 1, { ...night, from: 'package' }));
    const [{ noTile, ...rest }, writes] = [file, bed.did.length];
    expect([noTile, file.from]).toEqual([true, 'package']);
    expect(await added(files, sent('nacht', 1, night))).toEqual({ file: { ...rest, from: 'house' }, same: true, revision: 2 });
    expect(bed.did.slice(writes)).toEqual(['save']);
    expect((await bed.start()).view('edit').files).toEqual([{ ...rest, from: 'house' }]);
  });

  test('when that cannot be kept it says so', async () => {
    const bed = hub();
    const files = await bed.start();
    await added(files, sent('nacht', 1, { from: 'package' }));
    bed.refuses = true;
    expect(await files.add('laptop', sent('nacht', 1))).toEqual({ no: 'disk' });
    expect(files.view('edit').files).toMatchObject([{ from: 'package' }]);
  });

  test('the same contents twice are written once', async () => {
    const bed = hub();
    const files = await bed.start();
    const first = await added(files, sent('avondmeer', 1));
    const writes = bed.did.length;
    expect(await added(files, sent('avondmeer', 1))).toEqual({ ...first, same: true });
    expect(bed.did).toHaveLength(writes);
    // under another name it is one more line, and still the same contents
    const other = await added(files, sent('meer', 1));
    expect([other.file.id, other.same, other.revision]).toEqual([first.file.id, false, 2]);
    expect(bed.did.slice(writes)).toEqual(['save']);
    expect(files.view('edit').used).toEqual({ bytes: BYTES, files: 1 });
    expect(onDisk()).toHaveLength(3);
  });

  test('other contents under a name that is taken get the next one, and under `replace` they take its place', async () => {
    const files = await hub().start();
    const { file: old } = await added(files, sent('avondmeer', 1));
    expect((await added(files, sent('avondmeer', 2))).file.name).toBe('avondmeer-2');
    const { file, same } = await added(files, sent('iets', 3, { replace: 'avondmeer' }));
    expect([file.name, same, file.id === old.id]).toEqual(['avondmeer', false, false]);
    expect(files.view('edit').trash).toMatchObject([{ id: old.id, name: 'avondmeer', why: 'replaced' }]);
    expect((await all(files, old.id))!.equals(photo(1))).toBe(true);
  });

  test('first the contents and then the list; the other way around when something goes', async () => {
    const bed = hub();
    const files = await bed.start();
    const { file } = await added(files, sent('avondmeer', 1));
    const [whole, small, light] = [`files/${file.id}`, `files/${file.id}-s`, `files/${file.id}-l`];
    expect(bed.did).toEqual([`write ${whole}`, `write ${small}`, `write ${light}`, 'save']);
    expect(await files.change([{ do: 'remove', name: 'avondmeer' }])).toEqual({ revision: 2 });
    bed.did.length = 0;
    expect(await files.change([{ do: 'forget', key: files.view('edit').trash[0]!.key }])).toEqual({ revision: 3 });
    expect(bed.did).toEqual(['save', `remove ${whole}`, `remove ${small}`, `remove ${light}`]);
    expect(onDisk()).toEqual([]);
  });

  test.each([
    ['is nothing', null],
    ['is a text', 'avondmeer'],
    ['has no name', sent(undefined as unknown as string, 1)],
    ['has a name that is none', sent('Avondmeer', 1)],
    ['has no contents', { name: 'avondmeer', kind: 'photo' }],
    ['has contents that are no base64', sent('avondmeer', 1, { data: 'AAA*' })],
    ['has contents with something between them', sent('avondmeer', 1, { data: `${base64(photo(1))}\n` })],
    ['has a small one that is no base64', sent('avondmeer', 1, { small: 12 })],
    ['has a light map that is no text', sent('avondmeer', 1, { light: { cols: 3 } })],
    ['takes the place of something that is no name', sent('avondmeer', 1, { replace: '../x' })],
    ['has a colour that is none', sent('avondmeer', 1, { colours: ['red'] })],
    ['has too many colours', sent('avondmeer', 1, { colours: Array.from({ length: 5 }, () => '#112233') })],
    ['has colours that are no list', sent('avondmeer', 1, { colours: '#112233' })],
    ['has an average that is none', sent('avondmeer', 1, { average: 'url(//x)' })],
    ['comes from somewhere that does not exist', sent('avondmeer', 1, { from: 'hub' })],
  ])('what %s is refused', async (_name, raw) => {
    const bed = hub();
    const files = await bed.start();
    expect(await files.add('laptop', raw)).toEqual({ no: 'bad' });
    expect([bed.did, files.revision(), onDisk()]).toEqual([[], 0, []]);
  });
});

describe('what has no room', () => {
  /** Nothing of it is anywhere, and nobody heard of it. */
  async function refused(bed: Bed, files: SharedFiles, raw: unknown) {
    const before = [bed.kept.list, onDisk(), files.view('edit')];
    const heard = vi.fn();
    const stop = files.subscribe(heard);
    const answer = await files.add('laptop', raw);
    stop();
    expect([bed.kept.list, onDisk(), files.view('edit')]).toEqual(before);
    expect(heard).not.toHaveBeenCalled();
    return answer;
  }

  test('a file above what its kind may be, or that is not what it says', async () => {
    const bed = hub();
    const files = await bed.start();
    expect(await refused(bed, files, sent('a', 1, { data: base64(photo(1, FILE_LIMITS.photo)) }))).toEqual({ no: 'too-big' });
    expect(await refused(bed, files, sent('a', 1, { small: base64(photo(1, FILE_LIMITS.small)) }))).toEqual({ no: 'too-big' });
    expect(await refused(bed, files, { name: 'a', kind: 'font', data: base64(new Uint8Array(FILE_LIMITS.font + 1)) })).toEqual({ no: 'too-big' });
    expect(await refused(bed, files, { name: 'a', kind: 'icon', data: base64(new Uint8Array(FILE_LIMITS.icon + 1)) })).toEqual({ no: 'too-big' });
    expect(await refused(bed, files, { name: 'a', kind: 'font', data: base64(photo(1)) })).toEqual({ no: 'kind' });
    expect(await refused(bed, files, sent('a', 1, { kind: 'film' }))).toEqual({ no: 'kind' });
  });

  test('more than 50 MB in all, with what was thrown away', async () => {
    const [half, room] = [FILE_LIMITS.bytes / 2, 100];
    const bed = await hubWith([line(1, { bytes: half })], [thrown(2, Date.now(), { bytes: half - BYTES - room })]);
    const files = await bed.start();
    expect(await refused(bed, files, sent('a', 1, { data: base64(photo(1, room + 1)) }))).toEqual({ no: 'full' });
    const { file } = await added(files, sent('a', 1, { data: base64(photo(1, room)) }));
    expect(await refused(bed, files, sent('b', 2))).toEqual({ no: 'full' });
    // what goes for good makes room, and what is only thrown away does not
    await files.change([{ do: 'remove', name: 'a' }]);
    expect(await refused(bed, files, sent('b', 2))).toEqual({ no: 'full' });
    await files.change([{ do: 'forget', key: files.view('edit').trash.find(({ id }) => id === file.id)!.key }]);
    await added(files, sent('b', 2));
  });

  test('more than 500 files', async () => {
    const bed = await hubWith([]);
    bed.kept.list = JSON.stringify({ version: 1, revision: 7, files: Array.from({ length: FILE_LIMITS.files - 2 }, (_, n) => line(n + 1)), trash: [thrown(900, Date.now())] });
    const files = await bed.start();
    await added(files, sent('a', 1));
    expect(await refused(bed, files, sent('b', 2))).toEqual({ no: 'count' });
  });

  test('more than all of the folder together may hold', async () => {
    const bed = await hubWith([line(1, { bytes: 1000 })]);
    const files = await bed.start();
    let stores = { bytes: USERDATA_LIMITS.bytes - 1000 - BYTES + 1, files: 1 };
    bed.userdata.counts('stores', () => stores);
    expect(await refused(bed, files, sent('a', 1))).toEqual({ no: 'full' });
    stores = { bytes: STORE_LIMITS.bytes, files: USERDATA_LIMITS.files - 1 };
    expect(await refused(bed, files, sent('a', 1))).toEqual({ no: 'count' });
    stores = { bytes: STORE_LIMITS.bytes, files: STORE_LIMITS.files };
    await added(files, sent('a', 1));
  });

  test('a hub with too little free, or a disk that refuses halfway', async () => {
    const bed = hub();
    const files = await bed.start();
    bed.free = USERDATA_LIMITS.spare;
    expect(await refused(bed, files, sent('a', 1))).toEqual({ no: 'disk' });
    bed.free = null;
    const { write } = bed.userdata;
    bed.userdata.write = (path, bytes) => (path.endsWith('-l') ? Promise.resolve('disk') : write(path, bytes));
    expect(await refused(bed, files, sent('a', 1))).toEqual({ no: 'disk' });
    bed.userdata.write = write;
    await added(files, sent('a', 1));
  });

  test('settings that cannot be written: nothing changes, and only that is told', async () => {
    const bed = hub();
    const files = await bed.start();
    await added(files, sent('avondmeer', 1));
    bed.refuses = true;
    expect(await refused(bed, files, sent('strand', 2))).toEqual({ no: 'disk' });
    expect(await files.change([{ do: 'remove', name: 'avondmeer' }])).toEqual({ no: 'disk' });
    expect([names(files), files.revision()]).toEqual([['avondmeer'], 1]);
    bed.refuses = false;
    expect(await files.change([{ do: 'remove', name: 'avondmeer' }])).toEqual({ revision: 2 });
    expect(bed.log).toHaveBeenCalled();
    expect(bed.log.mock.calls.flat().join(' ')).not.toMatch(/avondmeer|strand/);
  });

  test('two at the same time just under the most: one of them comes in', async () => {
    const bed = await hubWith([line(1, { bytes: FILE_LIMITS.bytes - BYTES - 10 })]);
    const files = await bed.start();
    const answers = await Promise.all([files.add('laptop', sent('a', 1)), files.add('phone', sent('b', 2))]);
    expect(answers.map((answer) => ('no' in answer ? answer.no : answer.file.name))).toEqual(['a', 'full']);
    expect([names(files), onDisk()]).toEqual([['photo-1', 'a'], [hex(1), files.view('edit').files[1]!.id, `${files.view('edit').files[1]!.id}-l`, `${files.view('edit').files[1]!.id}-s`].sort()]);
  });

  test('two of the same at the same time are one file', async () => {
    const files = await hub().start();
    const answers = await Promise.all([added(files, sent('a', 1)), added(files, sent('a', 1))]);
    expect(answers.map(({ same }) => same)).toEqual([false, true]);
    expect([names(files), onDisk().length]).toEqual([['a'], 3]);
  });
});

describe('changing', () => {
  test('gives no other file a name that a widget still has: not when it comes in, and not by hand', async () => {
    const files = hub().make({ held: () => new Set(['picture']) });
    await added(files, sent('picture', 1, { from: 'package' }));
    expect(await files.change([{ do: 'remove', name: 'picture' }])).toEqual({ revision: 2 });
    expect((await added(files, sent('picture', 2))).file.name).toBe('picture-2');
    expect(await files.change([{ do: 'rename', name: 'picture-2', to: 'picture' }])).toEqual({ no: 'name' });
    expect(await files.change([{ do: 'restore', key: files.view('edit').trash[0]!.key }])).toEqual({ revision: 4 });
    expect(names(files)).toEqual(['picture-2', 'picture']);
  });

  test('all of it or nothing, and what cannot be read is refused', async () => {
    const bed = hub();
    const files = await bed.start();
    await added(files, sent('a', 1));
    const heard = vi.fn();
    const stop = files.subscribe(heard);
    expect(await files.change([{ do: 'rename', name: 'a', to: 'b' }, { do: 'remove', name: 'c' }])).toEqual({ no: 'gone' });
    for (const raw of [null, {}, [{ do: 'burn', name: 'a' }], Array.from({ length: 501 }, () => ({ do: 'remove', name: 'a' }))]) expect(await files.change(raw)).toEqual({ no: 'bad' });
    expect([names(files), heard.mock.calls]).toEqual([['a'], []]);
    bed.did.length = 0;
    expect(await files.change([{ do: 'rename', name: 'a', to: 'b' }, { do: 'rename', name: 'b', to: 'c' }])).toEqual({ revision: 2 });
    expect(files.view('edit').files[0]).toMatchObject({ name: 'c', aliases: ['a', 'b'] });
    // one time kept and one time told, however many there were
    expect([bed.did, heard.mock.calls]).toEqual([['save'], [[2]]]);
    // what changes nothing is neither
    expect(await files.change([{ do: 'rename', name: 'c', to: 'c' }])).toEqual({ revision: 2 });
    expect([bed.did, heard.mock.calls]).toEqual([['save'], [[2]]]);
    stop();
    await files.change([{ do: 'remove', name: 'c' }]);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  test('contents with two names go with the last of them, and what was thrown away is only told of when asked', async () => {
    const files = await hub().start();
    const { file } = await added(files, sent('a', 1));
    await added(files, sent('b', 1));
    await files.change([{ do: 'remove', name: 'a' }]);
    await files.change([{ do: 'forget', key: files.view('edit').trash[0]!.key }]);
    expect([onDisk().length, files.info(file.id)!.name]).toEqual([3, 'b']);
    await files.change([{ do: 'remove', name: 'b' }]);
    expect([files.info(file.id), files.info(file.id, true)!.name, files.info('nothing', true)]).toEqual([null, 'b', null]);
    expect((await all(files, file.id))!.equals(photo(1))).toBe(true);
    expect([files.view('use').trash, files.view('away').trash]).toEqual([[], []]);
    await files.change([{ do: 'forget', key: files.view('edit').trash[0]!.key }]);
    expect([onDisk(), files.info(file.id, true), await files.piece(file.id, 'whole', 0)]).toEqual([[], null, null]);
  });
});

describe('after a hub was put back', () => {
  /** A hub with a file of which something is gone, started again. */
  async function putBack(break_: (kept: Kept, id: string) => void) {
    const bed = hub();
    const { file } = await added(await bed.start(), sent('avondmeer', 1));
    const before = await bed.start();
    await before.change([{ do: 'rename', name: 'avondmeer', to: 'meer' }]);
    await added(before, sent('ook-meer', 1));
    break_(bed.kept, file.id);
    bed.did.length = 0;
    return { bed, id: file.id, files: await bed.start() };
  }
  const goneFromDisk = (): void => { rmSync(join(folder, 'files'), { recursive: true }); };
  const otherKey = (kept: Kept): void => { kept.key = randomBytes(32).toString('base64'); };
  const lost = (files: SharedFiles) => files.view('away').files.map((file) => file.lost ?? null);

  test('with its settings and its folder everything is there', async () => {
    const { files, id } = await putBack(() => {});
    expect([names(files), lost(files)]).toEqual([['meer', 'ook-meer'], [null, null]]);
    expect((await all(files, id))!.equals(photo(1))).toBe(true);
  });

  test.each([
    ['its contents are gone', 'missing', goneFromDisk],
    ['only the small one is gone', 'missing', (_kept: Kept, id: string): void => { rmSync(join(folder, 'files', `${id}-s`)); }],
    ['its key is gone', 'key', (kept: Kept): void => { delete kept.key; }],
    ['its key is another one', 'key', otherKey],
  ] as const)('when %s that is told, and adding the very same file makes it whole under every name', async (_name, why, break_) => {
    const { bed, files, id } = await putBack(break_);
    expect([names(files), lost(files)]).toEqual([['meer', 'ook-meer'], [why, why]]);
    if (why === 'key') expect(await files.piece(id, 'whole', 0)).toBeNull();
    const { file, same } = await added(files, sent('avondmeer', 1));
    expect([file.name, same, file.id === id, file.lost]).toEqual(['meer', false, false, undefined]);
    expect([names(files), lost(files), files.view('edit').trash]).toEqual([['meer', 'ook-meer'], [null, null], []]);
    expect(onDisk()).toEqual([file.id, `${file.id}-l`, `${file.id}-s`]);
    expect((await all(files, file.id))!.equals(photo(1))).toBe(true);
    // and it stays so
    const again = await bed.start();
    expect([lost(again), (await all(again, file.id, 'small'))!.length]).toEqual([[null, null], pngOf(48, 31).length]);
  });

  test('other bytes of the same photo make it whole too, with `replace` and without', async () => {
    for (const more of [{}, { replace: 'meer' }]) {
      const { files, id } = await putBack(goneFromDisk);
      const { file, same } = await added(files, sent(more.replace ? 'iets-anders' : 'meer', 9, more));
      expect([file.name, same, files.view('edit').trash, lost(files), names(files)]).toEqual(['meer', false, [], [null, null], ['meer', 'ook-meer']]);
      expect([onDisk().includes(id), (await all(files, file.id))!.equals(photo(9))]).toEqual([false, true]);
    }
  });

  test('making it whole leaves as much room on the hub as anything else that is written', async () => {
    const { bed, files } = await putBack(goneFromDisk);
    const needs = BYTES + LIGHT.length;
    bed.free = USERDATA_LIMITS.spare + needs - 1;
    expect(await files.add('laptop', sent('meer', 1))).toEqual({ no: 'disk' });
    expect([lost(files), onDisk()]).toEqual([['missing', 'missing'], []]);
    bed.free = USERDATA_LIMITS.spare + needs;
    await added(files, sent('meer', 1));
    expect(lost(files)).toEqual([null, null]);
  });

  describe('photos that a phone called after the moment they were taken', () => {
    const PHONE = ['PXL_20250714_183012345.jpg', 'PXL_20250801_090000111.jpg', 'PXL_20250912_120000222.jpg'].map((filename) => photoName(filename, 'foto'));
    /** The hub after its contents were gone, with how wide every photo is and whether it is lost. */
    async function allGone() {
      const bed = hub();
      const before = await bed.start();
      for (const [n, name] of PHONE.entries()) await added(before, sent(name, n));
      goneFromDisk();
      const files = await bed.start();
      return { files, seen: () => files.view('edit').files.map(({ name, width, lost: why }) => [name, width, why ?? null]) };
    }

    test('are each whole again under their own name when another browser adds them, in any order', async () => {
      for (const order of [[2, 0, 1], [1, 2, 0], [2, 1, 0]]) {
        const { files, seen } = await allGone();
        expect(seen()).toEqual(PHONE.map((name, n) => [name, 100 + n, 'missing']));
        // as wide as it was, other bytes
        for (const n of order) await added(files, { ...sent(PHONE[n]!, n), data: base64(photo(n, 7)) });
        expect(seen()).toEqual(PHONE.map((name, n) => [name, 100 + n, null]));
      }
    });

    test('are not taken for another photo of that phone', async () => {
      const { files, seen } = await allGone();
      const other = photoName('PXL_20261225_080000999.jpg', 'foto');
      const { file } = await added(files, sent(other, 9));
      expect([file.name, PHONE.includes(other)]).toEqual([other, false]);
      expect(seen()).toEqual([...PHONE.map((name, n) => [name, 100 + n, 'missing']), [other, 109, null]]);
    });
  });

  test('a folder that looks empty for a moment is asked once more, before everything in it seems to be gone', async () => {
    const { bed } = await putBack(() => {});
    const files = bed.make({ get userdata() {
      const { names: found } = bed.userdata;
      let asked = 0;
      return { ...bed.userdata, names: async (group: 'files' | 'stores') => { asked += 1; return asked === 1 ? [] : found(group); } };
    } });
    expect(await files.ready()).toBe(true);
    expect(lost(files)).toEqual([null, null]);
  });

  test('while it is missing it goes and changes like any other', async () => {
    const { files } = await putBack(goneFromDisk);
    await files.change([{ do: 'remove', name: 'meer' }, { do: 'rename', name: 'ook-meer', to: 'plas' }]);
    expect(files.view('edit')).toMatchObject({ files: [{ name: 'plas', lost: 'missing' }], trash: [{ name: 'meer', lost: 'missing' }] });
  });

  test('contents that got damaged on the disk are made whole as well, by adding the file again', async () => {
    const { bed, files, id } = await putBack((_kept, damaged) => {
      const place = join(folder, 'files', damaged);
      writeFileSync(place, readFileSync(place).map((byte, at) => (at === 60 ? byte ^ 1 : byte)));
    });
    // nobody sees that before it is read
    expect([lost(files), await files.piece(id, 'whole', 0)]).toEqual([[null, null], null]);
    const { file, same } = await added(files, sent('meer', 1));
    expect([same, names(files), onDisk().includes(id), (await all(files, file.id))!.equals(photo(1))]).toEqual([false, ['meer', 'ook-meer'], false, true]);
    expect(bed.did.filter((what) => what === 'save')).toHaveLength(1);
  });
});

describe('tidying up', () => {
  test('seven days after it was thrown away it is gone, at a start and at a day that goes by', async () => {
    const bed = hub();
    const files = await bed.start();
    for (const [at, name] of ['a', 'b', 'c'].entries()) await added(files, sent(name, at + 1));
    await files.change([{ do: 'remove', name: 'a' }]);
    bed.now += DAY;
    await files.change([{ do: 'remove', name: 'b' }]);
    bed.now += 6 * DAY - 1;
    expect((await bed.start()).view('edit').trash.map(({ name }) => name)).toEqual(['a', 'b']);
    bed.now += 1;
    const again = await bed.start();
    expect([again.view('edit').trash.map(({ name }) => name), names(again), onDisk().length]).toEqual([['b'], ['c'], 6]);
    // the app that stays on looks once a day
    const heard = vi.fn();
    again.subscribe(heard);
    const { fn, ms } = [...bed.timers.values()].at(-1)!;
    expect(ms).toBe(DAY);
    bed.now += DAY;
    bed.timers.clear();
    fn();
    await settled(again);
    expect([again.view('edit').trash, onDisk().length, heard.mock.calls.length]).toEqual([[], 3, 1]);
    // and again the day after, until it stops
    await vi.waitFor(() => expect([...bed.timers.values()].map((timer) => timer.ms)).toEqual([DAY]));
    again.stop();
    expect(bed.timers.size).toBe(0);
  });

  test('a clock that was behind and is put right takes nothing away of the seven days', async () => {
    const right = Date.now();
    const bed = hub();
    bed.now = right - 20 * DAY;
    const files = await bed.start();
    await added(files, sent('a', 1));
    await files.change([{ do: 'remove', name: 'a' }]);
    /** A day goes by, as the timer counts it. */
    const day = async (): Promise<void> => {
      const [at, { fn }] = [...bed.timers.entries()].at(-1)!;
      bed.timers.delete(at);
      bed.now += DAY;
      fn();
      await vi.waitFor(() => { expect(bed.timers.size).toBe(1); });
    };
    bed.now += 20 * DAY;
    await day();
    expect([files.view('edit').trash.map(({ name }) => name), onDisk().length]).toEqual([['a'], 3]);
    // a start after that counts on from there
    bed.now = right + 7 * DAY - 1;
    files.stop();
    const again = await bed.start();
    expect(again.view('edit').trash).toHaveLength(1);
    await day();
    expect([again.view('edit').trash, onDisk()]).toEqual([[], []]);
  });

  test('goes on the day after, also when somebody who hears of it fails', async () => {
    const bed = await hubWith([], [thrown(1, Date.now() - 6 * DAY)]);
    const files = await bed.start();
    files.subscribe(() => { throw new Error('No longer there'); });
    const { fn } = [...bed.timers.values()].at(-1)!;
    bed.timers.clear();
    bed.now += 2 * DAY;
    fn();
    await vi.waitFor(() => expect([...bed.timers.values()].map(({ ms }) => ms)).toEqual([DAY]));
    expect([files.view('edit').trash, onDisk()]).toEqual([[], []]);
    files.stop();
  });

  test('a stop while it tidies up leaves nothing that goes on', async () => {
    const bed = hub();
    const files = await bed.start();
    const { fn } = [...bed.timers.values()].at(-1)!;
    bed.timers.clear();
    fn();
    files.stop();
    await settled(files);
    expect(bed.timers.size).toBe(0);
  });

  test('what nothing names goes when it is older than seven days, and nothing else', async () => {
    const bed = await hubWith([line(1)], [thrown(2, Date.now())]);
    for (const name of [hex(3), `${hex(3)}-s`, `${hex(3)}-l`, hex(4)]) await bed.userdata.write(`files/${name}`, new Uint8Array(3));
    writeFileSync(join(folder, 'files', 'something-else'), 'x');
    aged(8, bed.now);
    aged(6, bed.now, (name) => name === hex(4));
    await bed.start();
    expect(onDisk()).toEqual([hex(1), hex(2), hex(4), 'something-else']);
    bed.now += DAY + 1000;
    await bed.start();
    expect(onDisk()).toEqual([hex(1), hex(2), 'something-else']);
  });

  test.each([
    ['is not there', undefined],
    ['is nothing', null],
    ['is no list', 'broken'],
    ['has no lines in it', {}],
    ['has something else for its lines', { version: 1, revision: 3, files: {}, trash: [] }],
    ['does not say what was thrown away', { version: 1, revision: 3, files: [] }],
    ['only says what was thrown away', { version: 1, revision: 3, trash: [] }],
  ])('a folder with files stays whole when the list %s', async (_name, list) => {
    const bed = await hubWith([line(1), line(2)]);
    aged(30, bed.now);
    if (list === undefined) delete bed.kept.list;
    else bed.kept.list = JSON.stringify(list);
    const files = await bed.start();
    bed.now += 30 * DAY;
    [...bed.timers.values()].at(-1)!.fn();
    await settled(files);
    expect(onDisk()).toEqual([hex(1), hex(2)]);
    // also after something was added in the meantime
    await added(files, sent('a', 1));
    [...bed.timers.values()].at(-1)!.fn();
    await settled(files);
    expect(onDisk()).toHaveLength(5);
    // and at every start after that, however old it is by then
    for (let start = 0; start < 2; start += 1) {
      bed.now += 30 * DAY;
      const again = await bed.start();
      expect([names(again), onDisk().length, onDisk().filter((name) => [hex(1), hex(2)].includes(name))]).toEqual([['a'], 5, [hex(1), hex(2)]]);
      await again.change([{ do: 'rename', name: 'a', to: `b-${start}` }, { do: 'rename', name: `b-${start}`, to: 'a' }]);
    }
  });

  test('files whose list was lost are whole again when that list comes back, also after something was added and tidied up', async () => {
    const bed = hub();
    const files = await bed.start();
    const [lake, hills] = [await added(files, sent('avondmeer', 1)), await added(files, sent('heuvels', 2))];
    const before = bed.kept.list!;
    delete bed.kept.list;
    await added(await bed.start(), sent('strand', 3));
    bed.now += 30 * DAY;
    await bed.start();
    bed.kept.list = before;
    const back = await bed.start();
    expect(back.view('edit').files.map(({ name, lost }) => [name, lost ?? null])).toEqual([['avondmeer', null], ['heuvels', null]]);
    expect([(await all(back, lake.file.id))!.equals(photo(1)), (await all(back, hills.file.id))!.equals(photo(2))]).toEqual([true, true]);
  });

  test('a house that begins with an empty folder tidies up as any other', async () => {
    const bed = hub();
    await added(await bed.start(), sent('a', 1));
    expect(bed.list()).not.toHaveProperty('unread');
    await bed.userdata.write(`files/${hex(4)}`, new Uint8Array(3));
    aged(8, bed.now);
    await bed.start();
    expect([onDisk().length, onDisk().includes(hex(4))]).toEqual([3, false]);
  });

  test.each([
    ['is damaged', { ...line(3), id: 'damaged' }],
    ['is of a kind that came later', { ...line(3), kind: 'film' }],
    ['is no line at all', 7],
  ])('a list with one line that %s leaves all contents where they are', async (_name, broken) => {
    const bed = await hubWith([line(1), broken]);
    await bed.userdata.write(`files/${hex(3)}`, new Uint8Array(3));
    await bed.userdata.write(`files/${hex(4)}`, new Uint8Array(3));
    aged(8, bed.now);
    const files = await bed.start();
    expect([names(files), onDisk().filter((name) => name.length === 32)]).toEqual([['photo-1'], [hex(1), hex(3), hex(4)]]);
    // the line itself is kept as well, also when something else changes
    await files.change([{ do: 'rename', name: 'photo-1', to: 'een' }]);
    expect(bed.list().unread).toHaveLength(1);
    await bed.start();
    expect(onDisk().filter((name) => name.length === 32)).toEqual([hex(1), hex(3), hex(4)]);
  });

  test('what a line that cannot be read still speaks of stays, also when it was thrown away', async () => {
    const bed = await hubWith([{ ...line(3), kind: 'film', id: 'x', also: [hex(2)] }], [thrown(2, Date.now() - 8 * DAY)]);
    const files = await bed.start();
    expect([files.view('edit').trash, onDisk()]).toEqual([[], [hex(2), 'x']]);
  });

  test('tidying up while something comes in loses nothing', async () => {
    const bed = hub();
    const files = await bed.start();
    // the list says it is empty, and the disk is as old as can be
    await added(files, sent('eerst', 1));
    bed.now += 100 * DAY;
    let go = (): void => {};
    bed.writes = new Promise<void>((done) => { go = done; });
    const adding = files.add('laptop', sent('later', 2));
    await vi.waitFor(() => expect(bed.did.at(-1)).toMatch(/^write/));
    [...bed.timers.values()].at(-1)!.fn();
    go();
    expect(await adding).toMatchObject({ file: { name: 'later' }, same: false });
    await settled(files);
    expect([names(files), onDisk().length]).toEqual([['eerst', 'later'], 6]);
    for (const { id } of files.view('edit').files) expect(await all(files, id)).not.toBeNull();
  });

  test('a list that cannot be kept then stays as it was, with all of its contents', async () => {
    const bed = await hubWith([], [thrown(1, Date.now() - 8 * DAY)]);
    bed.refuses = true;
    const files = await bed.start();
    expect([files.view('edit').trash.length, onDisk()]).toEqual([1, [hex(1)]]);
  });
});

describe('a hub without a place for files', () => {
  test('a folder that cannot be made says so, and nothing goes wrong', async () => {
    mkdirSync(join(folder, '..'), { recursive: true });
    writeFileSync(folder, 'not a folder');
    const files = hub().make();
    expect(await files.ready()).toBe(false);
    expect(await files.add('laptop', sent('a', 1))).toEqual({ no: 'disk' });
    expect(await files.change([])).toEqual({ no: 'disk' });
  });

  test('a list that cannot be read now is never written over', async () => {
    const bed = await hubWith([line(1)]);
    const { list } = bed.kept;
    const files = bed.make({ load: () => { throw new Error('later'); } });
    expect(await files.ready()).toBe(false);
    expect(await files.add('laptop', sent('a', 1))).toEqual({ no: 'disk' });
    expect([bed.kept.list, onDisk()]).toEqual([list, [hex(1)]]);
  });
});

describe('reading', () => {
  test('what is not there is none', async () => {
    const files = await hub().start();
    const { file } = await added(files, sent('a', 1));
    for (const [id, part, n] of [[file.id, 'whole', 1], [file.id, 'whole', -1], [file.id, 'whole', 0.5], [file.id, 'light', 1], [file.id, 'half', 0], [hex(9), 'whole', 0], ['../key', 'whole', 0], [`${file.id}-s`, 'whole', 0]] as const) {
      expect([id, part, n, await files.piece(id, part as FilePart, n)]).toEqual([id, part, n, null]);
    }
  });

  test('of forty readers at the same time no more than a few have something open, and all of them get it', async () => {
    const bed = hub();
    const files = await bed.start();
    const ids: string[] = [];
    for (let n = 1; n <= 8; n += 1) ids.push((await added(files, sent(`p-${n}`, n, { small: undefined }))).file.id);
    let [open, most, asked] = [0, 0, 0];
    const { piece } = bed.userdata;
    bed.userdata.piece = async (path, n) => {
      [open, asked] = [open + 1, asked + 1];
      most = Math.max(most, open);
      await new Promise((done) => { setTimeout(done, 1); });
      return piece(path, n).finally(() => { open -= 1; });
    };
    // one that fails gives its place to the next
    const failing = Promise.all([1, 2, 3, 4, 5].map((n) => files.piece(ids[0]!, 'whole', n)));
    // and whoever has one asks for the next at once
    const pieces = await Promise.all(Array.from({ length: 40 }, async (_, n) => (await files.piece(ids[(n + 1) % ids.length]!, 'whole', 0)) && files.piece(ids[n % ids.length]!, 'whole', 0)));
    expect(await failing).toEqual([null, null, null, null, null]);
    expect(pieces.every((found, n) => found!.bytes.equals(photo((n % ids.length) + 1)))).toBe(true);
    expect([most, asked, open]).toEqual([FILE_READS.readers, 85, 0]);
  });

  test('small ones stay at hand, up to so much, and the one that was not asked for the longest goes first', async () => {
    const bed = hub();
    const files = await bed.start();
    const size = FILE_LIMITS.small - 1000;
    const fits = Math.floor(FILE_READS.smallCache / photo(1, size).length);
    const ids: string[] = [];
    for (let n = 1; n <= fits + 1; n += 1) ids.push((await added(files, sent(`p-${n}`, n, { small: base64(photo(n, size)) }))).file.id);
    const asked: string[] = [];
    const { piece } = bed.userdata;
    bed.userdata.piece = (path, n) => { asked.push(path); return piece(path, n); };
    const small = async (at: number): Promise<number> => {
      const before = asked.length;
      expect((await files.piece(ids[at]!, 'small', 0))!.bytes.equals(photo(at + 1, size))).toBe(true);
      return asked.length - before;
    };
    for (let at = 0; at < fits; at += 1) expect(await small(at)).toBe(1);
    expect(await small(0)).toBe(0);
    // one more: now the second is the one that waited longest
    expect(await small(fits)).toBe(1);
    expect([await small(0), await small(fits), await small(1)]).toEqual([0, 0, 1]);
    // what is gone is not given from there either
    await files.change([{ do: 'remove', name: 'p-1' }]);
    await files.change([{ do: 'forget', key: files.view('edit').trash[0]!.key }]);
    expect(await files.piece(ids[0]!, 'small', 0)).toBeNull();
    // only the small ones are kept there
    await files.piece(ids[2]!, 'whole', 0);
    const before = asked.length;
    await files.piece(ids[2]!, 'whole', 0);
    expect(asked.length - before).toBe(1);
  });

  test('ten that ask the same small one at the same time read it from the disk only a few times', async () => {
    const bed = hub();
    const files = await bed.start();
    const { file } = await added(files, sent('a', 1));
    const piece = vi.fn(bed.userdata.piece);
    bed.userdata.piece = piece;
    await Promise.all(Array.from({ length: 10 }, () => files.piece(file.id, 'small', 0)));
    expect(piece.mock.calls.length).toBeLessThanOrEqual(FILE_READS.readers);
  });
});
