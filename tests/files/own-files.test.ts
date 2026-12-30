import { createHash, randomBytes } from 'node:crypto';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { BROWSER_LIMITS, FILE_LIMITS } from '../../src/files/limits';
import { createOwnFiles } from '../../src/files/own-files';
import { TOGETHER_MS } from '../../src/files/page-files';
import { createFileLookup } from '../../src/files/resolve';
import { cleanSvg } from '../../src/files/svg-clean';
import type { FileSource } from '../../src/files/source';
import type { FilesDoc, NewFile, StoredFile, TrashFile } from '../../src/files/types';
import { FILES_KEY } from '../../src/storage/file-store';
import { cameraNote, exifSegment, jpegOf, pngOf, woff2Of } from '../helpers/file-bytes';
import { filesBrowser, memoryUrls } from '../helpers/memory-files';

// A library of its own in one browser, for a page with only a key: by the same rules as the one of the house, and never
// anything in it by half.

const DAY = 86_400_000;
const NOW = Date.parse('2026-02-03T04:05:06.000Z');
/** Another photo for every number; `length`: with so many bytes more in its picture. */
const photo = (n: number, length = 0): Uint8Array => { const whole = jpegOf(100 + n, 100); return new Uint8Array(Buffer.concat([whole.subarray(0, -2), new Uint8Array(length).fill(5), whole.subarray(-2)])); };
const LIGHT = Buffer.alloc(2 + 6 * 24 * 16, 9).toString('base64');
const given = (name: string, n: number, more: Partial<NewFile> = {}): NewFile => ({ name, kind: 'photo', whole: photo(n), small: pngOf(48, 30 + n), light: LIGHT, ...more });
/** What one of those takes in the count. */
const BYTES = photo(1).length + pngOf(48, 31).length;

const stops: (() => void)[] = [];
afterEach(() => { for (const stop of stops.splice(0)) stop(); });
const settle = async (): Promise<void> => { for (let turn = 0; turn < 12; turn += 1) await new Promise((done) => { setTimeout(done, 0); }); };

/** One browser. Every `tab()` is a page of its own in it, and hears of the others unless it is `deaf`. */
function browser() {
  const own = filesBrowser();
  const tabs = new Set<() => void>();
  const bed = {
    state: own.state, storage: own.storage, kept: own.kept, now: NOW, left: null as number | null, held: new Set<string>(), asked: vi.fn(async () => {}),
    /** What the browser keeps, without a page in between. */
    storeOf: () => own.tab().own, away: () => own.tab().away,
    list: () => own.kept()['list'] as FilesDoc,
    contents: () => Object.keys(own.kept()).filter((key) => key !== 'list').sort(),
    async tab({ deaf = false } = {}) {
      const urls = memoryUrls();
      const timers: { fn: () => void; ms: number }[] = [];
      let hear: () => void = () => {};
      const files = createOwnFiles({
        library: own.tab().own, urls, now: () => bed.now,
        later: (fn, ms) => { const timer = { fn, ms }; timers.push(timer); return () => { const at = timers.indexOf(timer); if (at >= 0) timers.splice(at, 1); }; },
        digest: async (bytes) => new Uint8Array(createHash('sha256').update(bytes).digest()).buffer,
        random: (size) => new Uint8Array(randomBytes(size)),
        left: async () => bed.left, held: async () => bed.held, persist: bed.asked,
        others: {
          tell: () => { for (const other of [...tabs]) if (other !== hear) other(); },
          on: (listener) => { hear = listener; if (!deaf) tabs.add(listener); return () => { tabs.delete(listener); }; },
        },
      });
      stops.push(() => files.stop());
      const told = vi.fn();
      files.onChange(told);
      await settle();
      /** What waits for a moment comes now. */
      const pass = async (): Promise<void> => {
        for (const timer of timers.filter(({ ms }) => ms <= TOGETHER_MS)) { timers.splice(timers.indexOf(timer), 1); timer.fn(); }
        await settle();
      };
      return { files, urls, told, pass, hear: () => hear(), find: createFileLookup(files) };
    },
  };
  return bed;
}

async function added(files: FileSource, file: NewFile) {
  const answer = await files.add(file);
  if ('no' in answer) throw new Error(`refused: ${answer.no}`);
  return answer;
}
const names = (files: FileSource): string[] => files.view().files.map(({ name }) => name);
const lost = (files: FileSource) => files.view().files.map((file) => file.lost ?? null);
const partsOf = (id: string): string[] => ['light', 'small', 'whole'].map((part) => `${id}/${part}`);

/** A line of the list as it is kept, for contents that are not looked into. */
const line = (n: number, more: Partial<StoredFile> = {}): StoredFile => ({
  id: n.toString(16).padStart(32, '0'), name: `photo-${n}`, aliases: [], kind: 'photo', type: 'image/jpeg', bytes: 1000, small: 0, light: false,
  added: '2026-01-01T00:00:00.000Z', hash: createHash('sha256').update(String(n)).digest('hex'), seal: '', by: '', from: 'house', ...more,
});
const thrown = (n: number, gone: number, more: Partial<TrashFile> = {}): TrashFile => ({ ...line(n), key: `gone-${n}`, gone: new Date(gone).toISOString(), why: 'removed', ...more });
/** A browser that has these lines, with something behind each of them. */
async function browserWith(files: StoredFile[], trash: TrashFile[] = [], unread?: unknown[]) {
  const bed = browser();
  const put = [...files, ...trash].map(({ id }): [string, Uint8Array] => [`${id}/whole`, new Uint8Array(10)]);
  await bed.storeOf().change(() => ({ result: true, list: { version: 1, revision: 7, files, trash, ...(unread ? { unread } : {}) }, put }));
  return bed;
}

describe('a browser without a file', () => {
  test('has an empty library at once, and no database for it', async () => {
    const bed = browser();
    const { files, told } = await bed.tab();
    expect([files.where, files.why(), files.mayChange(), files.view().files, files.view().limit]).toEqual(['browser', null, true, [], { bytes: FILE_LIMITS.bytes, files: FILE_LIMITS.files }]);
    expect([await files.bytes('0'.repeat(32)), files.address('0'.repeat(32)), await files.light('0'.repeat(32))]).toEqual([null, null, null]);
    expect([bed.state.opens, bed.storage.kept.size, told.mock.calls]).toEqual([0, 0, []]);
  });

  test('stays so when a file is refused before anything is kept', async () => {
    const bed = browser();
    const { files } = await bed.tab();
    expect(await files.add(given('a', 1, { kind: 'font' }))).toEqual({ no: 'kind' });
    expect([bed.state.opens, bed.storage.kept.size]).toEqual([0, 0]);
  });
});

describe('adding', () => {
  test('a photo is in the list at once and has an address, also at the next start', async () => {
    const bed = browser();
    const tab = await bed.tab();
    const { file, same } = await added(tab.files, given('avondmeer', 1, { colours: ['#112233', '#AABBCC'], average: '#445566' }));
    expect(same).toBe(false);
    expect(file).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{32}$/), name: 'avondmeer', aliases: [], kind: 'photo', type: 'image/jpeg', bytes: photo(1).length, small: pngOf(48, 31).length, light: true,
      width: 101, height: 100, colours: ['#112233', '#AABBCC'], average: '#445566', added: new Date(NOW).toISOString(), by: '', from: 'house',
    });
    expect(tab.files.view()).toMatchObject({ revision: 1, files: [file], trash: [], used: { bytes: BYTES, files: 1 }, photos: 'whole' });
    expect(bed.contents()).toEqual(partsOf(file.id));
    // what makes the names of the contents is on no page
    expect(JSON.stringify(tab.files.view())).not.toContain(bed.list().files[0]!.hash);

    const next = await bed.tab();
    expect(next.files.view()).toEqual(tab.files.view());
    for (const { files, urls, pass } of [tab, next]) {
      expect(files.address(file.id)).toBeNull();
      files.address(file.id, 'small');
      await settle();
      await pass();
      expect(await urls.seen(files.address(file.id))).toEqual({ type: 'image/jpeg', bytes: photo(1) });
      expect(await urls.seen(files.address(file.id, 'small'))).toEqual({ type: 'image/png', bytes: pngOf(48, 31) });
      expect([await files.bytes(file.id), await files.bytes(file.id, 'small'), await files.light(file.id)]).toEqual([photo(1), pngOf(48, 31), LIGHT]);
    }
    expect(next.find('asset:avondmeer', 'photo')!.info.id).toBe(file.id);
  });

  test('nothing hidden in a photo is kept', async () => {
    const { files } = await browser().tab();
    const { file } = await added(files, given('strand', 1, { whole: jpegOf(300, 200, { before: [exifSegment(cameraNote(1))] }) }));
    expect(await files.bytes(file.id)).toEqual(jpegOf(300, 200));
  });

  test('a font and an icon too, without what only a photo has', async () => {
    const { files } = await browser().tab();
    const font = await added(files, { name: 'krul', kind: 'font', whole: woff2Of([1, 47]), from: 'package' });
    expect(font.file).toMatchObject({ kind: 'font', type: 'font/woff2', small: 0, light: false, variable: true, from: 'package' });
    const svg = cleanSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20v20z"/></svg>')!;
    const icon = await added(files, { name: 'zon', kind: 'icon', whole: new Uint8Array(Buffer.from(svg)), width: 999 });
    expect(icon.file).toEqual(expect.objectContaining({ kind: 'icon', type: 'image/svg+xml', bytes: svg.length }));
    // how large it is says the file itself, not who gives it
    expect(icon.file).not.toHaveProperty('width');
    expect([await files.bytes(icon.file.id, 'small'), await files.light(icon.file.id)]).toEqual([null, null]);
  });

  test('a photo of a package that looks like an alarm may not lie on a tile; one of the house may', async () => {
    const bed = browser();
    const { files, find } = await bed.tab();
    const night = { colours: ['#93000a'], average: '#801010' };
    expect((await added(files, given('nacht', 1, { ...night, from: 'package' }))).file.noTile).toBe(true);
    await added(files, given('dag', 2, { average: '#ffdad6', from: 'package' }));
    await added(files, given('eigen', 1, night));
    await added(files, given('zee', 3, { colours: ['#2050a0'], from: 'package' }));
    const marks = (from: FileSource) => from.view().files.map(({ noTile }) => noTile ?? null);
    expect(marks(files)).toEqual([true, true, null, null]);
    expect([find('asset:nacht', 'photo')!.info.noTile, find('asset:eigen', 'photo')!.info.noTile]).toEqual([true, undefined]);
    expect(marks((await bed.tab()).files)).toEqual([true, true, null, null]);
    expect(JSON.stringify(bed.list())).not.toContain('noTile');
  });

  test('what a page brought in with a package is its own to take back, until another tab wants it as well', async () => {
    const bed = browser();
    const [one, other] = [await bed.tab(), await bed.tab()];
    const { file: { id, claim } } = await added(one.files, given('nacht', 1, { from: 'package', claim: 'page-1' }));
    await other.pass();
    expect([claim, other.files.view().files[0]!.claim]).toEqual(['page-1', 'page-1']);
    expect(await other.files.change([{ do: 'keep', name: 'nacht', id }])).toBeNull();
    expect(await one.files.change([{ do: 'remove', name: 'nacht', claim: 'page-1' }])).toEqual({ no: 'gone' });
    expect([names(one.files), 'claim' in one.files.view().files[0]!]).toEqual([['nacht'], false]);
    expect(await one.files.add(given('dag', 2, { from: 'package', claim: 'a b' }))).toEqual({ no: 'bad' });
  });

  test('what a package brought and the house adds as well is kept as one of the house, and every tab hears of it', async () => {
    const bed = browser();
    const [one, other] = [await bed.tab(), await bed.tab()];
    const night = { colours: ['#93000a'], average: '#801010' };
    const { file } = await added(one.files, given('nacht', 1, { ...night, from: 'package' }));
    const { noTile, ...rest } = file;
    expect([noTile, file.from]).toEqual([true, 'package']);
    expect(await added(other.files, given('nacht', 1, night))).toEqual({ file: { ...rest, from: 'house' }, same: true });
    await one.pass();
    expect(one.files.view()).toMatchObject({ revision: 2, files: [{ ...rest, from: 'house' }] });
    expect([one.files.view().files[0]!.noTile, bed.contents()]).toEqual([undefined, partsOf(file.id)]);
  });

  test('the same contents twice are kept once', async () => {
    const bed = browser();
    const { files } = await bed.tab();
    const first = await added(files, given('avondmeer', 1));
    expect(await added(files, given('avondmeer', 1))).toEqual({ ...first, same: true });
    expect(bed.list().revision).toBe(1);
    // under another name it is one more line, and still the same contents
    const other = await added(files, given('meer', 1));
    expect([other.file.id, other.same, files.view().revision, files.view().used]).toEqual([first.file.id, false, 2, { bytes: BYTES, files: 1 }]);
    expect(bed.contents()).toEqual(partsOf(first.file.id));
  });

  test('other contents under a name that is taken get the next one, and under `replace` they take its place', async () => {
    const { files } = await browser().tab();
    const { file: old } = await added(files, given('avondmeer', 1));
    expect((await added(files, given('avondmeer', 2))).file.name).toBe('avondmeer-2');
    const { file, same } = await added(files, given('iets', 3, { replace: 'avondmeer' }));
    expect([file.name, same, file.id === old.id]).toEqual(['avondmeer', false, false]);
    expect(files.view().trash).toMatchObject([{ id: old.id, name: 'avondmeer', why: 'replaced' }]);
    // what was thrown away can still be looked at
    expect(await files.bytes(old.id)).toEqual(photo(1));
    expect(await files.add(given('iets', 4, { replace: 'nergens' }))).toEqual({ no: 'gone' });
  });

  test('the name of a photo that was thrown away shows no other one, and it comes back under it', async () => {
    const { files, find } = await browser().tab();
    const { file: lake } = await added(files, given('image', 1));
    await files.change([{ do: 'remove', name: 'image' }]);
    expect([(await added(files, given('image', 2))).file.name, find('image', 'photo')]).toEqual(['image-2', null]);
    await files.change([{ do: 'restore', key: files.view().trash[0]!.key }]);
    expect([names(files), find('image', 'photo')!.info.id]).toEqual([['image-2', 'image'], lake.id]);
  });

  test('a photo that had come in the place of another one has its name back as well, after it was thrown away', async () => {
    const { files } = await browser().tab();
    await added(files, given('image', 1));
    await added(files, given('x', 2, { replace: 'image' }));
    await files.change([{ do: 'remove', name: 'image' }]);
    expect((await added(files, given('image', 2))).file.name).toBe('image');
  });

  test('keeps off the name of what was thrown away and off one that a widget still has, both at once', async () => {
    const bed = browser();
    const { files } = await bed.tab();
    bed.held = new Set(['image-2']);
    await added(files, given('image', 1));
    await files.change([{ do: 'remove', name: 'image' }]);
    expect((await added(files, given('image', 2))).file.name).toBe('image-3');
    // it is found again past both of them
    expect(await added(files, given('image', 2))).toMatchObject({ file: { name: 'image-3' }, same: true });
    // what comes with a package names its files itself, but for what can still come back
    expect((await added(files, given('image', 3, { from: 'package' }))).file.name).toBe('image-2');
    await files.change([{ do: 'restore', key: files.view().trash[0]!.key }]);
    expect(names(files)).toEqual(['image-3', 'image-2', 'image']);
  });

  test.each([
    ['has a name that is none', given('Avondmeer', 1), 'bad'],
    ['has a colour that is none', given('a', 1, { colours: ['red'] }), 'bad'],
    ['has too many colours', given('a', 1, { colours: Array.from({ length: 5 }, () => '#112233') }), 'bad'],
    ['has an average that is none', given('a', 1, { average: 'url(//x)' }), 'bad'],
    ['is above what its kind may be', given('a', 1, { whole: photo(1, FILE_LIMITS.photo) }), 'too-big'],
    ['has a small one that is too large', given('a', 1, { small: photo(1, FILE_LIMITS.small) }), 'too-big'],
    ['is not what it says', { name: 'a', kind: 'font', whole: photo(1) } satisfies NewFile, 'kind'],
  ] as const)('what %s is refused', async (_name, file, no) => {
    const bed = browser();
    const { files } = await bed.tab();
    expect(await files.add(file)).toEqual({ no });
    expect([bed.kept(), files.view().revision, bed.state.opens]).toEqual([{}, 0, 0]);
  });
});

describe('what has no room', () => {
  test('more than 50 MB in all, with what was thrown away, or more than 500 files', async () => {
    const [half, room] = [FILE_LIMITS.bytes / 2, 100];
    const bed = await browserWith([line(1, { bytes: half })], [thrown(2, NOW, { bytes: half - BYTES - room })]);
    const { files } = await bed.tab();
    const before = bed.kept();
    expect(await files.add(given('a', 1, { whole: photo(1, room + 1) }))).toEqual({ no: 'full' });
    expect(bed.kept()).toEqual(before);
    const { file } = await added(files, given('a', 1, { whole: photo(1, room) }));
    // what goes for good makes room, and what is only thrown away does not
    expect(await files.change([{ do: 'remove', name: 'a' }])).toBeNull();
    expect(await files.add(given('b', 2))).toEqual({ no: 'full' });
    expect(await files.change([{ do: 'forget', key: files.view().trash.find(({ id }) => id === file.id)!.key }])).toBeNull();
    await added(files, given('b', 2));

    const many = await (await browserWith(Array.from({ length: FILE_LIMITS.files }, (_, n) => line(n + 1)))).tab();
    expect(await many.files.add(given('a', 1))).toEqual({ no: 'count' });
  });

  test('a browser with less left than the file and ten megabytes, unless the contents are there already', async () => {
    const bed = browser();
    const { files } = await bed.tab();
    const light = LIGHT.length;
    bed.left = BYTES + light + BROWSER_LIMITS.spare - 1;
    expect(await files.add(given('a', 1))).toEqual({ no: 'disk' });
    expect([bed.kept(), files.view().revision, bed.state.opens]).toEqual([{}, 0, 0]);
    bed.left += 1;
    await added(files, given('a', 1));
    bed.left = 0;
    await added(files, given('b', 1));
    expect([names(files), await files.add(given('c', 2))]).toEqual([['a', 'b'], { no: 'disk' }]);
  });

  test.each(['write', 'open'] as const)('a browser that refuses halfway (%s): nothing of it is there', async (refuses) => {
    const bed = browser();
    const { files, told, pass } = await bed.tab();
    bed.state.refuses = refuses;
    expect(await files.add(given('a', 1))).toEqual({ no: 'disk' });
    await pass();
    expect([bed.kept(), files.view().files, told.mock.calls]).toEqual([{}, [], []]);
    bed.state.refuses = null;
    await added(files, given('a', 1));
    bed.state.refuses = refuses;
    if (refuses === 'open') bed.state.drop();
    const before = bed.kept();
    expect(await files.change([{ do: 'remove', name: 'a' }])).toEqual({ no: 'disk' });
    expect([bed.kept(), names(files)]).toEqual([before, ['a']]);
  });

  test('a browser that notes nothing keeps nothing', async () => {
    const bed = browser();
    const { files } = await bed.tab();
    bed.storage.refuses = true;
    expect(await files.add(given('a', 1))).toEqual({ no: 'disk' });
    expect([bed.kept(), bed.state.opens]).toEqual([{}, 0]);
  });
});

test('the browser is asked to keep it all, once: with the first file that is there', async () => {
  const bed = browser();
  const { files } = await bed.tab();
  bed.left = 0;
  await files.add(given('a', 1));
  expect(bed.asked).not.toHaveBeenCalled();
  bed.left = null;
  await added(files, given('a', 1));
  await added(files, given('b', 2));
  await added((await bed.tab()).files, given('c', 3));
  expect(bed.asked).toHaveBeenCalledTimes(1);
});

test('whoever listens hears it when the browser has answered that: somebody can be asked for it first', async () => {
  const bed = browser();
  let answer = (): void => {};
  bed.asked.mockImplementation(() => new Promise<void>((done) => { answer = done; }));
  const { files, told, pass } = await bed.tab();
  await added(files, given('a', 1));
  await pass();
  told.mockClear();
  answer();
  await settle();
  await pass();
  expect(told).toHaveBeenCalledTimes(1);
});

describe('changing', () => {
  test('gives no other file a name that a widget still has: not when it comes in, and not by hand', async () => {
    const bed = browser();
    const { files } = await bed.tab();
    await added(files, given('picture', 1));
    bed.held = new Set(['picture']);
    expect(await files.change([{ do: 'remove', name: 'picture' }])).toBeNull();
    expect((await added(files, given('picture', 2))).file.name).toBe('picture-2');
    expect(await files.change([{ do: 'rename', name: 'picture-2', to: 'picture' }])).toEqual({ no: 'name' });
    expect(await files.change([{ do: 'restore', key: files.view().trash[0]!.key }])).toBeNull();
    expect(names(files)).toEqual(['picture-2', 'picture']);
  });

  test('all of it or nothing, and what cannot be read is refused', async () => {
    const bed = browser();
    const { files, told, pass } = await bed.tab();
    await added(files, given('a', 1));
    await pass();
    told.mockClear();
    expect(await files.change([{ do: 'rename', name: 'a', to: 'b' }, { do: 'remove', name: 'c' }])).toEqual({ no: 'gone' });
    for (const ops of [null, [{ do: 'burn', name: 'a' }]]) expect(await files.change(ops as never)).toEqual({ no: 'bad' });
    // what changes nothing is not kept, nor told
    expect(await files.change([{ do: 'rename', name: 'a', to: 'a' }])).toBeNull();
    await pass();
    expect([names(files), bed.list().revision, told.mock.calls]).toEqual([['a'], 1, []]);
    expect(await files.change([{ do: 'rename', name: 'a', to: 'b' }, { do: 'rename', name: 'b', to: 'c' }])).toBeNull();
    await pass();
    expect([files.view().files[0], files.view().revision, told.mock.calls.length]).toEqual([expect.objectContaining({ name: 'c', aliases: ['a', 'b'] }), 2, 1]);
  });

  test('what is thrown away comes back with its contents, and goes for good with the last that names them', async () => {
    const bed = browser();
    const { files, urls } = await bed.tab();
    const { file } = await added(files, given('a', 1));
    await added(files, given('b', 1));
    files.address(file.id);
    await settle();
    expect(await files.change([{ do: 'remove', name: 'a' }])).toBeNull();
    expect(await files.change([{ do: 'restore', key: files.view().trash[0]!.key }])).toBeNull();
    expect([names(files), files.view().trash]).toEqual([['b', 'a'], []]);
    await files.change([{ do: 'remove', name: 'a' }]);
    await files.change([{ do: 'forget', key: files.view().trash[0]!.key }]);
    expect([bed.contents(), urls.there.size]).toEqual([partsOf(file.id), 1]);
    await files.change([{ do: 'remove', name: 'b' }]);
    expect(urls.there.size).toBe(1);
    await files.change([{ do: 'forget', key: files.view().trash[0]!.key }]);
    expect([bed.contents(), urls.there.size, files.view(), await files.bytes(file.id)]).toEqual([[], 0, expect.objectContaining({ files: [], trash: [], used: { bytes: 0, files: 0 } }), null]);
  });

  test('seven days after it was thrown away it is gone, with its contents', async () => {
    const bed = await browserWith([line(1)], [thrown(2, NOW - 7 * DAY), thrown(3, NOW - 7 * DAY + 1)]);
    const { files } = await bed.tab();
    expect([files.view().trash.map(({ name }) => name), bed.contents()]).toEqual([['photo-3'], [`${line(1).id}/whole`, `${line(3).id}/whole`]]);
    // on a page that stays open it goes with the next change
    bed.now += 1;
    await files.change([{ do: 'rename', name: 'photo-1', to: 'een' }]);
    expect([files.view().trash, bed.contents()]).toEqual([[], [`${line(1).id}/whole`]]);
  });

  test('what still stands there after seven days, on a page that stays open, can still come back or go', async () => {
    const bed = await browserWith([line(1)], [thrown(2, NOW - 7 * DAY + 1), thrown(3, NOW - 7 * DAY + 1), thrown(4, NOW - 7 * DAY + 1)]);
    const { files } = await bed.tab();
    bed.now += DAY;
    const [first, second] = files.view().trash.map(({ key }) => key);
    // a change that comes to nothing leaves it there
    expect([await files.change([{ do: 'remove', name: 'nobody' }]), files.view().trash.length]).toEqual([{ no: 'gone' }, 3]);
    expect(await files.change([{ do: 'restore', key: first! }])).toBeNull();
    expect([names(files), files.view().trash, bed.contents()]).toEqual([['photo-1', 'photo-2'], [], [`${line(1).id}/whole`, `${line(2).id}/whole`]]);

    const other = await browserWith([], [thrown(2, NOW - 7 * DAY + 1), thrown(3, NOW - 7 * DAY + 1)]);
    const page = await other.tab();
    other.now += DAY;
    expect(await page.files.change([{ do: 'forget', key: second! }])).toBeNull();
    expect([page.files.view().files, page.files.view().trash, other.contents()]).toEqual([[], [], []]);
  });

  test('what was thrown away seven days ago makes room for what comes in', async () => {
    const bed = await browserWith([], [thrown(2, NOW - 7 * DAY + 1, { bytes: FILE_LIMITS.bytes })]);
    const { files } = await bed.tab();
    expect(await files.add(given('a', 1))).toEqual({ no: 'full' });
    bed.now += 1;
    await added(files, given('a', 1));
    expect([names(files), files.view().trash]).toEqual([['a'], []]);
  });

  test('contents that a line speaks of which cannot be read stay', async () => {
    const later = { ...line(9), kind: 'sound', more: { id: line(2).id } };
    const bed = await browserWith([line(2)], [], [later]);
    const { files } = await bed.tab();
    await files.change([{ do: 'remove', name: 'photo-2' }]);
    await files.change([{ do: 'forget', key: files.view().trash[0]!.key }]);
    expect([names(files), bed.contents(), bed.list().unread]).toEqual([[], [`${line(2).id}/whole`], [later]]);
  });
});

describe('contents that are gone', () => {
  async function withoutOne(part: string) {
    const bed = browser();
    const { files } = await bed.tab();
    const { file } = await added(files, given('meer', 1));
    await added(files, given('ook-meer', 1));
    await bed.storeOf().change(({ list }) => ({ result: true, list: list as FilesDoc, drop: [`${file.id}/${part}`] }));
    return { bed, id: file.id, files: (await bed.tab()).files };
  }

  test.each(['whole', 'small', 'light'])('are told of (%s), and adding the very same file makes it whole under every name', async (part) => {
    const { bed, files, id } = await withoutOne(part);
    expect([lost(files), files.address(id), await files.bytes(id)]).toEqual([['missing', 'missing'], null, null]);
    const { file, same } = await added(files, given('meer', 1));
    expect([file.name, same, file.id === id, file.lost]).toEqual(['meer', false, false, undefined]);
    expect([names(files), lost(files), files.view().trash, bed.contents()]).toEqual([['meer', 'ook-meer'], [null, null], [], partsOf(file.id)]);
    expect(await files.bytes(file.id)).toEqual(photo(1));
  });

  test('other bytes of the same photo make it whole too, with `replace` and without', async () => {
    for (const more of [{}, { replace: 'meer' }]) {
      const { bed, files } = await withoutOne('whole');
      const { file, same } = await added(files, given('replace' in more ? 'iets-anders' : 'meer', 9, more));
      expect([file.name, same, files.view().trash, lost(files), names(files), bed.contents()]).toEqual(['meer', false, [], [null, null], ['meer', 'ook-meer'], partsOf(file.id)]);
      expect(await files.bytes(file.id)).toEqual(photo(9));
    }
  });
});

describe('two tabs', () => {
  test.each([false, true])('that add something at the same time both keep it, also when neither heard of the other (%s)', async (deaf) => {
    const bed = browser();
    await added((await bed.tab()).files, given('eerst', 1));
    const [one, two] = [await bed.tab({ deaf }), await bed.tab({ deaf })];
    const answers = await Promise.all([added(one.files, given('a', 2)), added(two.files, given('a', 3)), added(one.files, given('b', 4)), added(two.files, given('c', 5))]);
    expect(answers.map(({ file }) => file.name)).toEqual(['a', 'a-2', 'b', 'c']);
    await settle();
    const next = await bed.tab();
    expect([names(next.files), lost(next.files), next.files.view().revision]).toEqual([['eerst', 'a', 'a-2', 'b', 'c'], [null, null, null, null, null], 5]);
    expect(bed.contents()).toHaveLength(15);
    for (const { files } of deaf ? [] : [one, two]) expect(files.view()).toEqual(next.files.view());
    // whoever heard nothing knows it as soon as it is looked at again
    for (const { files, hear } of [one, two]) {
      hear();
      await settle();
      expect(files.view()).toEqual(next.files.view());
    }
  });

  test('the other one hears of the first file there ever was, and of nothing when nothing changed', async () => {
    const bed = browser();
    const [one, two] = [await bed.tab(), await bed.tab()];
    const { file } = await added(one.files, given('a', 1));
    await settle();
    await two.pass();
    expect([names(two.files), two.told.mock.calls.length, await two.files.bytes(file.id)]).toEqual([['a'], 1, photo(1)]);
    two.hear();
    await settle();
    await two.pass();
    expect(two.told).toHaveBeenCalledTimes(1);
  });

  test('one that changes what the other took away is told that it is gone', async () => {
    const bed = browser();
    const one = await bed.tab();
    await added(one.files, given('a', 1));
    const two = await bed.tab({ deaf: true });
    await one.files.change([{ do: 'remove', name: 'a' }]);
    expect(await two.files.change([{ do: 'rename', name: 'a', to: 'b' }])).toEqual({ no: 'gone' });
    expect(names(two.files)).toEqual([]);
  });
});

test('a library that cannot be read is not empty: it says that there is none here, and nothing is written over it', async () => {
  const bed = browser();
  await added((await bed.tab()).files, given('a', 1));
  bed.state.refuses = 'read';
  const { files, hear, told, pass } = await bed.tab();
  await pass();
  expect([files.why(), files.mayChange(), files.view().files, told.mock.calls.length]).toEqual(['none', false, [], 1]);
  expect(await files.add(given('b', 2))).toEqual({ no: 'disk' });
  bed.state.refuses = null;
  hear();
  await settle();
  expect([files.why(), files.mayChange(), names(files)]).toEqual([null, true, ['a']]);
  // and once it was read, it stays as it was known
  bed.state.refuses = 'read';
  hear();
  await settle();
  expect([files.why(), names(files)]).toEqual([null, ['a']]);
});

test('until it is read a page waits for it', async () => {
  const bed = browser();
  await added((await bed.tab()).files, given('a', 1));
  const files = createOwnFiles({ library: bed.storeOf(), urls: memoryUrls(), now: () => NOW, later: () => () => {}, digest: async () => new ArrayBuffer(32), random: (size) => new Uint8Array(size), left: async () => null, held: async () => new Set(), persist: async () => {}, others: { tell: () => {}, on: () => () => {} } });
  stops.push(() => files.stop());
  expect([files.why(), files.view().files]).toEqual(['wait', []]);
  await settle();
  expect([files.why(), names(files)]).toEqual([null, ['a']]);
});

test('files of a house in the same browser come and go, and the library stays whole', async () => {
  const bed = browser();
  const { files } = await bed.tab();
  const { file } = await added(files, given('a', 1));
  const away = bed.away();
  await away.put('hub/list', new Uint8Array(3));
  await away.clear();
  const next = await bed.tab();
  expect([names(next.files), await next.files.bytes(file.id), bed.storage.kept.get(FILES_KEY)]).toEqual([['a'], photo(1), 'own away']);
});

test('a source that is stopped hears of nothing more, and takes its addresses back', async () => {
  const bed = browser();
  const [one, two] = [await bed.tab(), await bed.tab()];
  const { file } = await added(two.files, given('a', 1));
  await settle();
  one.files.address(file.id);
  await settle();
  expect(one.urls.there.size).toBe(1);
  one.files.stop();
  await added(two.files, given('b', 2));
  await settle();
  await one.pass();
  expect([one.urls.there.size, names(one.files), one.told.mock.calls.length]).toEqual([0, ['a'], 0]);
});
