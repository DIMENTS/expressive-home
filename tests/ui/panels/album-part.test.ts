// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { PrepareTools } from '../../../src/files/prepare';
import type { SeenFile } from '../../../src/files/types';
import { createTranslate } from '../../../src/i18n';
import { applyEdit } from '../../../src/layout/edit';
import { defaultHubLayout, LIMITS, type Album } from '../../../src/layout/types';
import type { MhAlbumPart, SetAlbumDetail } from '../../../src/ui/panels/album-part';
import '../../../src/ui/panels/album-part';
import type { MhFilePicker, PickFilesDetail } from '../../../src/ui/panels/file-picker';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { deepAll, renderedText } from '../../helpers/deep';
import { fakeFiles, filesContext } from '../../helpers/files';
import { fakeDrawing } from '../../helpers/fake-drawing';
import { jpegOf } from '../../helpers/file-bytes';
import type { MhFilesAdding } from '../../../src/ui/panels/files-adding';
import { mount, record } from '../../helpers/mount';
import { photoOf as photo, slowly } from '../../helpers/slow-files';

// The albums of the house for the photo frame: which photos, in which order, and what does not fit.

const stops: (() => void)[] = [];
afterEach(() => { document.body.replaceChildren(); stops.splice(0).forEach((stop) => { stop(); }); });

const MB = 1024 * 1024;
const FILES: Partial<SeenFile>[] = [
  { name: 'strand', bytes: 2 * MB, small: MB / 2 }, { name: 'zee', bytes: MB, small: 0 }, { name: 'duin', aliases: ['duin-oud'], bytes: MB, small: 0 }, { name: 'haven', bytes: MB, small: 0 },
];
const refs = (...names: string[]) => names.map((name) => `asset:${name}`);
const SUMMER: Album = { id: 'a-zomer', name: 'Zomer', photos: refs('strand', 'zee', 'duin') };
const WINTER: Album = { id: 'a-winter', name: 'Winter', photos: [] };

async function open(props: Partial<MhAlbumPart> = {}, files = FILES) {
  const source = fakeFiles(files);
  const part = await mount<MhAlbumPart>('mh-album-part', { albums: [SUMMER, WINTER], files: filesContext(source), ...props });
  const settled = async () => { for (let turn = 0; turn < 8; turn += 1) { await Promise.resolve(); await part.updateComplete; } };
  await settled();
  const rows = () => deepAll(part, 'mh-fold-row') as (HTMLElement & { heading: string; sub: string; open: boolean })[];
  const button = (label: string) => deepAll(part, 'mh-button').find((b) => b.textContent!.trim() === label) as (HTMLElement & { disabled: boolean }) | undefined;
  const photos = () => deepAll(part, 'button.photo');
  const press = async (label: string) => { button(label)!.click(); await settled(); };
  // the one that is to be seen
  const picker = () => (deepAll(part, 'mh-file-picker') as MhFilePicker[]).find((one) => !one.hidden);
  return {
    part, source, settled, rows, button, press, photos, names: () => photos().map((b) => b.getAttribute('aria-label')),
    unfold: async (at: number, unfolded = true) => { rows()[at]!.dispatchEvent(new CustomEvent('toggle', { detail: { open: unfolded }, bubbles: true, composed: true })); await settled(); },
    tap: async (at: number) => { photos()[at]!.click(); await settled(); }, picker, adding: () => deepAll(picker()!, 'mh-files-adding')[0] as MhFilesAdding,
    pick: async (detail: PickFilesDetail) => { picker()!.dispatchEvent(new CustomEvent('pick-files', { detail, bubbles: true, composed: true })); await settled(); },
    type: async (value: string) => { deepAll(part, 'mh-text-field')[0]!.dispatchEvent(new CustomEvent('input', { detail: { value }, bubbles: true, composed: true })); await settled(); },
    put: async (next: Partial<MhAlbumPart>) => { Object.assign(part, next); await settled(); }, says: () => renderedText(part).replace(/\s+/g, ' ').trim(),
    sets: record<SetAlbumDetail>(part, 'set-album'), removes: record<{ id: string }>(part, 'remove-album'), adds: record<{ id: string | null }>(part, 'add-photos'),
    opens: record<{ start: string }>(part, 'open-files'), focused: () => (deepActiveElement(document)!.getRootNode() as ShadowRoot).host ?? deepActiveElement(document),
  };
}

/** What it reports is done to a layout, as the app does, and that is what it shows next. */
async function atWork(albums: Album[]) {
  const s = await open({ albums });
  let layout = { ...defaultHubLayout(), albums };
  s.part.addEventListener('set-album', (event) => {
    layout = applyEdit(layout, { type: 'set-album', album: (event as CustomEvent<SetAlbumDetail>).detail.album }) as typeof layout;
    s.part.albums = layout.albums;
  });
  s.part.addEventListener('add-photos', (event) => { s.part.adding = (event as CustomEvent<{ id: string | null }>).detail.id; });
  return { ...s, album: (id: string) => layout.albums.find((album) => album.id === id), all: () => layout.albums };
}

describe('the list', () => {
  test('each album has its name, how many photos are in it and how large they are together', async () => {
    const s = await open({ albums: [SUMMER, WINTER, { id: 'a-een', name: '', photos: refs('zee') }] });
    expect(s.rows().map(({ heading, sub }) => [heading, sub])).toEqual([['Zomer', '3 foto’s · 4,5 MB'], ['Winter', 'Dit album is leeg.'], ['Nieuw album', '1 foto · 1 MB']]);
    await s.put({ t: createTranslate('en') });
    expect(s.rows()[0]!.sub).toBe(createTranslate('en')('album.count.other', { n: 3, size: '4.5 MB' }));
  });

  test('what a photo weighs counts once, and one that is gone weighs nothing', async () => {
    const s = await open({ albums: [{ ...SUMMER, photos: refs('zee', 'weg', 'duin', 'duin-oud') }] });
    expect(s.rows()[0]!.sub).toBe('4 foto’s · 2 MB');
  });

  test('a new one is there at once, unfolded, with the cursor in its name', async () => {
    const s = await atWork([SUMMER]);
    await s.press('Nieuw album');
    expect(s.sets).toEqual([{ album: { id: expect.stringMatching(/^a-?[a-z0-9-]+$/i) as string, name: '', photos: [] } }]);
    expect(s.rows().map(({ heading, open: unfolded }) => [heading, unfolded])).toEqual([['Zomer', false], ['Nieuw album', true]]);
    expect(s.focused().localName).toBe('mh-text-field');
    await s.type('Winter');
    await s.type('Winterreis');
    // what is typed in one field is one step
    expect(s.sets.slice(1).map(({ album, typing }) => [album.name, typing])).toEqual([['Winter', 'name'], ['Winterreis', 'name']]);
    expect(s.rows()[1]!.heading).toBe('Winterreis');
  });

  test('there are at most so many, and then it says so', async () => {
    const full = Array.from({ length: LIMITS.albums }, (_, at) => ({ id: `a-${at}`, name: `Album ${at}`, photos: [] }));
    const s = await open({ albums: full });
    expect(s.button('Nieuw album')!.disabled).toBe(true);
    expect(s.says()).toContain('Er zijn hooguit 20 albums.');
    await s.put({ albums: full.slice(1) });
    expect([s.button('Nieuw album')!.disabled, s.says().includes('hooguit')]).toEqual([false, false]);
  });

  test('one is unfolded at a time; only that one draws its photos', async () => {
    const s = await open();
    expect(s.photos()).toEqual([]);
    await s.unfold(0);
    expect(s.names()).toEqual(['strand · 1 van 3', 'zee · 2 van 3', 'duin · 3 van 3']);
    await s.unfold(1);
    expect([s.rows().map((row) => row.open), s.photos()]).toEqual([[false, true], []]);
    await s.unfold(1, false);
    expect(s.rows().map((row) => row.open)).toEqual([false, false]);
  });

  test('throwing one away is only asked for', async () => {
    const s = await open();
    await s.unfold(0);
    await s.press('Album weggooien');
    expect([s.removes, s.sets]).toEqual([[{ id: 'a-zomer' }], []]);
  });
});

describe('the photos in it', () => {
  test('a tap on one shows what can be done with it, right after it for who uses the keyboard', async () => {
    const s = await open();
    await s.unfold(0);
    expect([s.button('Eerder'), s.photos().map((b) => b.getAttribute('aria-expanded'))]).toEqual([undefined, ['false', 'false', 'false']]);
    await s.tap(1);
    expect(s.photos().map((b) => b.getAttribute('aria-expanded'))).toEqual(['false', 'true', 'false']);
    const order = deepAll(s.part, 'button.photo, .photos mh-button').map((e) => e.getAttribute('aria-label') ?? e.textContent!.trim());
    expect(order).toEqual(['strand · 1 van 3', 'zee · 2 van 3', 'Eerder', 'Later', 'zee uit het album halen', 'duin · 3 van 3']);
    await s.tap(1);
    expect(s.button('Eerder')).toBeUndefined();
  });

  test('earlier and later change the order, and the button that was pressed keeps the focus', async () => {
    const s = await atWork([SUMMER]);
    await s.unfold(0);
    await s.tap(0);
    expect([s.button('Eerder')!.disabled, s.button('Later')!.disabled]).toEqual([true, false]);
    s.button('Later')!.focus();
    await s.press('Later');
    expect(s.album('a-zomer')!.photos).toEqual(refs('zee', 'strand', 'duin'));
    expect(s.sets.at(-1)).toEqual({ album: { ...SUMMER, photos: refs('zee', 'strand', 'duin') } });
    expect(s.focused()).toBe(s.button('Later'));
    // where it is now is said too
    expect(deepAll(s.part, '[role="status"]').map((e) => e.textContent!.trim())).toContain('strand · 2 van 3');
    await s.press('Later');
    expect([s.album('a-zomer')!.photos, s.button('Later')!.disabled]).toEqual([refs('zee', 'duin', 'strand'), true]);
    expect(s.focused()).toBe(s.button('Eerder'));
    await s.press('Eerder');
    expect(s.album('a-zomer')!.photos).toEqual(refs('zee', 'strand', 'duin'));
  });

  test('taking one out says so, so that it can be undone, and the focus goes to the next one', async () => {
    const s = await atWork([SUMMER]);
    await s.unfold(0);
    await s.tap(1);
    await s.press('zee uit het album halen');
    expect(s.sets).toEqual([{ album: { ...SUMMER, photos: refs('strand', 'duin') }, out: true }]);
    expect(deepActiveElement(document)).toBe(s.photos()[1]);
    await s.tap(1);
    await s.press('duin uit het album halen');
    expect(deepActiveElement(document)).toBe(s.photos()[0]);
    await s.tap(0);
    await s.press('strand uit het album halen');
    expect(s.focused()).toBe(s.button('Foto’s toevoegen'));
    expect(s.rows()[0]!.sub).toBe('Dit album is leeg.');
  });

  test('one that is gone from the house stays to be taken out, and says that it is gone', async () => {
    const s = await open({ albums: [{ ...SUMMER, photos: refs('weg', 'duin-oud', 'zee') }] }, [...FILES.filter(({ name }) => name !== 'zee'), { name: 'zee', lost: 'missing' }]);
    await s.unfold(0);
    // which of them it is about is told without opening each
    const [gone, lost] = ['Deze foto staat niet meer in Bestanden.', 'De inhoud van dit bestand is weg van de Homey. Voeg het opnieuw toe; de naam blijft.'];
    expect(s.names()).toEqual([`weg · 1 van 3, ${gone}`, 'duin · 2 van 3', `zee · 3 van 3, ${lost}`]);
    await s.tap(0);
    expect(s.says()).toContain('Deze foto staat niet meer in Bestanden.');
    expect(s.button('weg uit het album halen')).toBeDefined();
    await s.tap(1);
    expect(s.says()).not.toContain('Deze foto staat niet meer in Bestanden.');
    await s.tap(2);
    expect(s.says()).toContain('De inhoud van dit bestand is weg van de Homey.');
  });

  test('in the safe look there are no examples, only the names', async () => {
    const s = await open({ safe: true });
    await s.unfold(0);
    expect(s.photos()).toHaveLength(3);
    expect(deepAll(s.part, 'mh-file-thumb').map((thumb) => (thumb as HTMLElement & { off: boolean }).off)).toEqual([true, true, true]);
  });
});

describe('adding photos', () => {
  test('that is another page of the window, which knows what is in the album; what is chosen comes after the others, and none twice', async () => {
    const s = await atWork([SUMMER]);
    await s.unfold(0);
    expect(s.picker()).toBeUndefined();
    await s.press('Foto’s toevoegen');
    expect(s.adds).toEqual([{ id: 'a-zomer' }]);
    expect([s.picker()!.kind, s.picker()!.many, s.picker()!.taken, s.picker()!.safe, s.rows()]).toEqual(['photo', true, SUMMER.photos, false, []]);
    await s.pick({ refs: refs('haven', 'zee'), asked: 2, no: null });
    expect(s.sets).toEqual([{ album: { ...SUMMER, photos: refs('strand', 'zee', 'duin', 'haven') } }]);
    expect([s.picker()!.taken.length, s.button('Opruimen')]).toEqual([4, undefined]);
    // nothing new is no change
    await s.pick({ refs: refs('haven'), asked: 1, no: null });
    expect(s.sets).toHaveLength(1);
  });

  test.each(['full', 'count'] as const)('when the files are full (%s) it says how many came in, and offers to tidy up', async (no) => {
    const s = await atWork([WINTER]);
    await s.unfold(0);
    await s.press('Foto’s toevoegen');
    await s.pick({ refs: Array.from({ length: 12 }, (_, at) => `asset:foto-${at}`), asked: 30, no });
    expect(s.album('a-winter')!.photos).toHaveLength(12);
    expect(s.says()).toContain('12 van 30 foto’s toegevoegd; Bestanden is vol.');
    await s.press('Opruimen');
    expect(s.opens).toEqual([{ start: 'tidy' }]);
    // it is still there next to the album, and goes with the next try
    s.part.adding = null;
    await s.settled();
    expect(s.says()).toContain('12 van 30 foto’s toegevoegd');
    await s.press('Foto’s toevoegen');
    await s.pick({ refs: refs('zee'), asked: 1, no: null });
    expect(s.says()).not.toContain('toegevoegd;');
  });

  test('an album has at most so many, and then it says so', async () => {
    const many = Array.from({ length: LIMITS.albumPhotos - 1 }, (_, at) => `asset:foto-${at}`);
    const s = await atWork([{ ...SUMMER, photos: many }]);
    await s.unfold(0);
    expect(s.button('Foto’s toevoegen')!.disabled).toBe(false);
    await s.press('Foto’s toevoegen');
    await s.pick({ refs: refs('strand', 'zee'), asked: 2, no: null });
    expect(s.album('a-zomer')!.photos).toEqual([...many, 'asset:strand']);
    expect(s.says()).toContain('Een album heeft hooguit 100 foto’s.');
    s.part.adding = null;
    await s.settled();
    expect([s.button('Foto’s toevoegen')!.disabled, s.says().includes('Een album heeft hooguit 100 foto’s.')]).toEqual([true, true]);
  });

  test('when the album is full before the files are, it says how many came into the album', async () => {
    const s = await atWork([{ ...SUMMER, photos: Array.from({ length: LIMITS.albumPhotos - 5 }, (_, at) => `asset:foto-${at}`) }]);
    await s.unfold(0);
    await s.press('Foto’s toevoegen');
    await s.pick({ refs: Array.from({ length: 12 }, (_, at) => `asset:nieuw-${at}`), asked: 30, no: 'full' });
    expect(s.album('a-zomer')!.photos).toHaveLength(LIMITS.albumPhotos);
    expect(s.says()).toContain('5 van 30 foto’s toegevoegd; Bestanden is vol.');
  });

  test('what was still being added when its page closed goes to the album it was for', async () => {
    const s = await atWork([SUMMER, WINTER]);
    const all = record<SetAlbumDetail>(document, 'set-album');
    await s.unfold(1);
    await s.press('Foto’s toevoegen');
    const adding = deepAll(s.part, 'mh-files-adding')[0] as MhFilesAdding;
    const fake = fakeDrawing({ width: 1600, height: 1000 });
    stops.push(fake.stop);
    adding.tools = { drawing: fake.drawing, colours: async () => ({ colours: [], average: '#000000' }), font: async () => {} } satisfies PrepareTools;
    adding.add([new File([jpegOf(1600, 1000) as BlobPart], 'late.jpg')]);
    s.part.adding = null;
    await s.settled();
    expect(s.picker()).toBeUndefined();
    await vi.waitFor(() => { if (adding.busy) throw new Error('still busy'); }, { timeout: 5_000 });
    expect(s.album('a-winter')!.photos).toEqual(['asset:late']);
    expect(all.map(({ album }) => album.id)).toEqual(['a-winter']);
  });

  test('whoever looks at the album meanwhile gets all of them: what waits goes on, out of sight', async () => {
    const s = await atWork([WINTER]);
    const slow = slowly(s.source, stops);
    await s.unfold(0);
    await s.press('Foto’s toevoegen');
    const adding = s.adding();
    slow.begin(adding, photo('een.jpg'), photo('twee.jpg', 1100), photo('drie.jpg', 1200));
    await slow.through(1);
    s.part.adding = null;
    await s.settled();
    expect([s.picker(), s.rows().length, s.part.unfinished]).toEqual([undefined, 1, true]);
    expect(s.says()).toContain('Er worden nog foto’s toegevoegd.');
    await slow.through(1);
    // and back on the page it is still the same, with a line for each
    await s.press('Foto’s toevoegen');
    expect(s.adding()).toBe(adding);
    expect(renderedText(s.picker()!)).toContain('een');
    s.part.adding = null;
    await s.settled();
    await slow.through(1);
    await slow.done(adding);
    await s.settled();
    expect(s.album('a-winter')!.photos).toEqual(refs('een', 'twee', 'drie'));
    // all of it came: there is nothing left to say, and nothing out of sight
    expect([deepAll(s.part, 'mh-file-picker'), s.part.unfinished, s.says().includes('Er worden nog'), s.says().includes('toegevoegd')]).toEqual([[], false, false, false]);
  });

  test('what did not come while somebody was elsewhere is told with the album, and why stands where it was added', async () => {
    const s = await atWork([WINTER]);
    const slow = slowly(s.source, stops);
    await s.unfold(0);
    await s.press('Foto’s toevoegen');
    const adding = s.adding();
    slow.begin(adding, photo('een.jpg'), new File(['x'], 'brief.pdf'), photo('twee.jpg', 1100));
    s.part.adding = null;
    await s.settled();
    await slow.through(2);
    await slow.done(adding);
    await s.settled();
    expect(s.album('a-winter')!.photos).toEqual(refs('een', 'twee'));
    expect([s.says().includes('2 van 3 foto’s toegevoegd. Open Foto’s toevoegen om te zien waarom.'), s.button('Opruimen'), s.part.unfinished]).toEqual([true, undefined, true]);
    await s.press('Foto’s toevoegen');
    expect(renderedText(s.picker()!)).toContain('brief.pdf');
    // read once is enough
    s.part.adding = null;
    await s.settled();
    expect([s.says().includes('toegevoegd'), deepAll(s.part, 'mh-file-picker'), s.part.unfinished]).toEqual([false, [], false]);
  });

  test('that can be read of an album that is full by now too', async () => {
    const s = await atWork([{ ...WINTER, photos: Array.from({ length: LIMITS.albumPhotos - 1 }, (_, at) => `asset:foto-${at}`) }]);
    const slow = slowly(s.source, stops);
    await s.unfold(0);
    await s.press('Foto’s toevoegen');
    const adding = s.adding();
    slow.begin(adding, photo('een.jpg'), new File(['x'], 'brief.pdf'));
    s.part.adding = null;
    await s.settled();
    await slow.through(1);
    await slow.done(adding);
    await s.settled();
    expect(s.says()).toContain('Een album heeft hooguit 100 foto’s.');
    expect(s.button('Foto’s toevoegen')!.disabled).toBe(false);
    await s.press('Foto’s toevoegen');
    expect(renderedText(s.picker()!)).toContain('brief.pdf');
    s.part.adding = null;
    await s.settled();
    expect(s.button('Foto’s toevoegen')!.disabled).toBe(true);
  });

  test('photos for another album can be added meanwhile, each to its own', async () => {
    const s = await atWork([SUMMER, WINTER]);
    const slow = slowly(s.source, stops);
    await s.unfold(0);
    await s.press('Foto’s toevoegen');
    const first = s.adding();
    slow.begin(first, photo('een.jpg'), photo('twee.jpg', 1100));
    s.part.adding = null;
    await s.settled();
    await s.unfold(1);
    expect(s.says()).not.toContain('Er worden nog');
    await s.press('Foto’s toevoegen');
    const second = s.adding();
    expect([second === first, s.picker()!.taken]).toEqual([false, []]);
    slow.begin(second, photo('drie.jpg', 1200), photo('vier.jpg', 1300));
    s.part.adding = null;
    await s.settled();
    await slow.through(4);
    await Promise.all([slow.done(first), slow.done(second)]);
    await s.settled();
    expect(s.all().map(({ photos }) => photos)).toEqual([[...SUMMER.photos, ...refs('een', 'twee')], refs('drie', 'vier')]);
    expect(deepAll(s.part, 'mh-file-picker')).toEqual([]);
  });

  test('what comes in when all of it is off the page goes to the album as it is by then', async () => {
    const s = await open({ adding: 'a-winter' });
    const slow = slowly(s.source, stops);
    let now: readonly Album[] = [SUMMER, WINTER];
    s.part.now = () => now;
    const adding = s.adding();
    slow.begin(adding, photo('laat.jpg'));
    s.part.remove();
    now = [SUMMER, { ...WINTER, name: 'Winter 2026', photos: refs('zee') }];
    await slow.through(1);
    await slow.done(adding);
    expect(s.sets).toEqual([{ album: { id: 'a-winter', name: 'Winter 2026', photos: refs('zee', 'laat') } }]);
    // thrown away by then: it does not come back
    slow.begin(adding, photo('later.jpg', 1100));
    now = [SUMMER];
    await slow.through(1);
    await slow.done(adding);
    expect(s.sets).toHaveLength(1);
  });

  test('a photo that is in the album under a name it had before does not come in once more', async () => {
    const s = await atWork([{ ...SUMMER, photos: refs('duin-oud', 'weg') }]);
    await s.unfold(0);
    await s.press('Foto’s toevoegen');
    await s.pick({ refs: refs('duin', 'zee', 'weg'), asked: 3, no: null });
    expect(s.album('a-zomer')!.photos).toEqual(refs('duin-oud', 'weg', 'zee'));
    await s.pick({ refs: refs('duin'), asked: 1, no: null });
    expect(s.sets).toHaveLength(1);
    // nor when it got the other name while they were being added
    const fresh = await atWork([WINTER]);
    await fresh.unfold(0);
    await fresh.press('Foto’s toevoegen');
    await fresh.pick({ refs: refs('duin-oud', 'duin'), asked: 2, no: null });
    expect(fresh.album('a-winter')!.photos).toEqual(refs('duin-oud'));
  });

  test('an album that was thrown away meanwhile does not come back', async () => {
    const s = await open({ adding: 'a-winter' });
    const picker = s.picker()!;
    await s.put({ albums: [SUMMER] });
    expect([s.picker(), s.rows().length]).toEqual([undefined, 1]);
    picker.dispatchEvent(new CustomEvent('pick-files', { detail: { refs: refs('zee'), asked: 1, no: null } }));
    expect(s.sets).toEqual([]);
  });
});
