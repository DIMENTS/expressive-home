// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { PrepareTools } from '../../../src/files/prepare';
import type { SeenFile } from '../../../src/files/types';
import type { FoundUse } from '../../../src/files/uses';
import type { MhFilePicker, PickFilesDetail } from '../../../src/ui/panels/file-picker';
import '../../../src/ui/panels/file-picker';
import type { MhFilesAdding } from '../../../src/ui/panels/files-adding';
import type { MhFilesPanel } from '../../../src/ui/panels/files-panel';
import '../../../src/ui/panels/files-panel';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { fakeDrawing } from '../../helpers/fake-drawing';
import { jpegOf, woff2Of } from '../../helpers/file-bytes';
import { fakeFiles, filesContext } from '../../helpers/files';
import { mount, record, settle } from '../../helpers/mount';

// Choosing files of the house within another window, and choosing one that is added on the spot.

const stops: (() => void)[] = [];
afterEach(() => { document.body.replaceChildren(); stops.splice(0).forEach((stop) => { stop(); }); vi.restoreAllMocks(); });

const LAKE: Partial<SeenFile> = { name: 'avondmeer', aliases: ['meer-oud'] };
const ALL: Partial<SeenFile>[] = [LAKE, { name: 'strand' }, { name: 'zee' }, { name: 'retro', kind: 'font' }, { name: 'ventilator', kind: 'icon' }];
const photo = (name: string, height = 1000): File => new File([jpegOf(1600, height) as BlobPart], name);
const font = (name: string): File => new File([woff2Of([1, 2, 3, 4, 5, 6, 7, 8, 10, 11]) as BlobPart], name);

const cards = (host: Element): HTMLElement[] => deepAll(host, '.card');
const names = (host: Element): string[] => cards(host).map((card) => card.querySelector('.name')!.textContent!);
async function settled(host: MhFilePicker | MhFilesPanel): Promise<void> {
  for (let turn = 0; turn < 4; turn += 1) { await settle(host); await Promise.resolve(); }
}
async function add(host: MhFilePicker | MhFilesPanel, ...files: File[]): Promise<void> {
  const adding = deep(host, 'mh-files-adding') as MhFilesAdding;
  const fake = fakeDrawing({ width: 1600, height: 1000 });
  stops.push(fake.stop);
  adding.tools = { drawing: fake.drawing, colours: async () => ({ colours: [], average: '#000000' }), font: async () => {} } satisfies PrepareTools;
  adding.add(files);
  await vi.waitFor(() => { if (adding.busy) throw new Error('still busy'); }, { timeout: 5_000 });
}

describe('within another window', () => {
  async function open(props: Partial<MhFilePicker> = {}) {
    const source = fakeFiles(ALL);
    const picker = await mount<MhFilePicker>('mh-file-picker', { kind: 'photo', files: filesContext(source), ...props });
    await settled(picker);
    return { source, picker, picks: record<PickFilesDetail>(picker, 'pick-files'), opens: record<{ start: string }>(document.body, 'open-files') };
  }

  test('there is only what is asked for, with a search and a way to add; nothing about the library itself', async () => {
    const { picker } = await open();
    expect(names(picker)).toEqual(['avondmeer', 'strand', 'zee']);
    expect([deepAll(picker, 'mh-text-field').length, deepAll(picker, '.room').length, deepAll(picker, '.tidy').length, deepAll(picker, '.filter').length]).toEqual([1, 0, 0, 0]);
    expect(deepAll(picker, 'mh-button').map((button) => button.textContent!.trim())).toEqual(['Toevoegen']);
    expect(cards(picker).every((card) => !card.hasAttribute('aria-pressed'))).toBe(true);
    // where a file is used is not known here, so nothing is said about it
    expect(cards(picker)[0]!.getAttribute('aria-label')).toBe('avondmeer, foto');
  });

  test('one: a tap chooses it', async () => {
    const { picker, picks } = await open();
    cards(picker)[1]!.click();
    expect(picks).toEqual([{ refs: ['asset:strand'], asked: 1, no: null }]);
  });

  test('many: each tap is one more, and what was chosen stands there in grey and cannot be chosen again, also under a name of before', async () => {
    const { picker, picks } = await open({ many: true, taken: ['asset:meer-oud'] });
    const state = () => cards(picker).map((card) => [card.getAttribute('aria-pressed'), card.getAttribute('aria-disabled')]);
    expect(state()).toEqual([['true', 'true'], ['false', null], ['false', null]]);
    for (const card of cards(picker)) card.click();
    expect(picks.map(({ refs }) => refs)).toEqual([['asset:strand'], ['asset:zee']]);
    picker.taken = ['asset:meer-oud', 'asset:strand', 'asset:zee'];
    await settled(picker);
    expect(state().every(([pressed]) => pressed === 'true')).toBe(true);
  });

  test('many: what is added at once is reported at once, with how many were asked for', async () => {
    const { picker, picks } = await open({ many: true });
    await add(picker, photo('een.jpg'), photo('twee.jpg', 1100), font('letter.woff2'), new File(['x'], 'brief.pdf'));
    expect(picks).toEqual([{ refs: ['asset:een', 'asset:twee'], asked: 4, no: null }]);
  });

  test('many: when there is no more room it says so, and how far it came', async () => {
    const { source, picker, picks, opens } = await open({ many: true });
    const keep = source.add.getMockImplementation()!;
    source.add.mockImplementation(async (one) => (source.view().files.length === ALL.length + 1 ? { no: 'full' } : keep(one)));
    await add(picker, photo('een.jpg'), photo('twee.jpg', 1100), photo('drie.jpg', 1200));
    expect(picks).toEqual([{ refs: ['asset:een'], asked: 3, no: 'full' }]);
    expect(deepText(picker)).toContain('Bestanden is vol. Ruim op, en leeg daarna Net weggegooid.');
    // tidying up is done in the window with all files
    deepAll(picker, 'mh-button').find((button) => button.textContent!.trim() === 'Opruimen')!.click();
    expect(opens).toEqual([{ start: 'tidy' }]);
  });

  test('many: closed on the way, what was kept until then is still reported', async () => {
    const { source, picker, picks } = await open({ many: true });
    let go = (): void => {};
    const keep = source.add.getMockImplementation()!;
    source.add.mockImplementation(async (one) => { await new Promise<void>((done) => { go = done; }); return keep(one); });
    const adding = add(picker, photo('een.jpg'), photo('twee.jpg', 1100));
    await vi.waitFor(() => { expect(source.add).toHaveBeenCalledTimes(1); });
    picker.remove();
    go();
    await adding;
    expect(picks).toEqual([{ refs: ['asset:een'], asked: 2, no: null }]);
  });

  test('one: the only one that was added is chosen; of two somebody still has to choose, and what did not work is to be read', async () => {
    const { picker, picks } = await open();
    await add(picker, new File(['x'], 'brief.pdf'));
    await add(picker, photo('een.jpg'), photo('twee.jpg', 1100));
    expect(picks).toEqual([]);
    await add(picker, photo('drie.jpg', 1200));
    expect(picks).toEqual([{ refs: ['asset:drie'], asked: 1, no: null }]);
  });

  test('a name that is in use where no file has it any more says where the new one shows now, and with one that is to be read before it is chosen', async () => {
    const found: FoundUse[] = [{ ref: 'asset:een', use: { what: 'album', id: 'a-zomer', name: 'album Zomer', how: [] } }];
    const lines = (picker: MhFilePicker): string[] => deepAll(picker, 'mh-files-adding li').map((line) => line.textContent!.replace(/\s+/g, ' '));
    const many = await open({ many: true, found });
    await add(many.picker, photo('een.jpg'), photo('twee.jpg', 1100));
    expect(lines(many.picker)).toEqual([expect.stringContaining('deze naam was al in gebruik, en daar staat nu dit bestand: album Zomer'), expect.not.stringContaining('in gebruik')]);
    expect(many.picks).toEqual([{ refs: ['asset:een', 'asset:twee'], asked: 2, no: null }]);
    // the list itself still says nothing of where a file is used
    expect(cards(many.picker)[0]!.getAttribute('aria-label')).toBe('avondmeer, foto');
    const one = await open({ found });
    await add(one.picker, photo('een.jpg'));
    expect([lines(one.picker)[0], one.picks]).toEqual([expect.stringContaining('album Zomer'), []]);
  });

  test('who may not change files only chooses', async () => {
    const { source, picker, picks } = await open();
    source.say({ where: 'door', mayChange: false });
    picker.files = filesContext(source);
    await settled(picker);
    expect(deepAll(picker, 'mh-button')).toEqual([]);
    cards(picker)[0]!.click();
    expect(picks).toHaveLength(1);
  });
});

describe('in the window of its own', () => {
  async function open(kind: 'photo' | null) {
    const source = fakeFiles(ALL);
    const panel = await mount<MhFilesPanel>('mh-files-panel', { request: { kind, start: 'list' }, files: filesContext(source) });
    await settled(panel);
    return { source, panel, closes: record<{ ref: string | null }>(panel, 'close') };
  }

  test('the only one that was added is what was chosen', async () => {
    const { panel, closes } = await open('photo');
    await add(panel, photo('een.jpg'));
    expect(closes).toEqual([{ ref: 'asset:een' }]);
  });

  test('with two, with another kind, or with one that did not work it stays open', async () => {
    const { panel, closes } = await open('photo');
    await add(panel, photo('een.jpg'), photo('twee.jpg', 1100));
    await add(panel, font('letter.woff2'));
    await add(panel, photo('drie.jpg', 1200), new File(['x'], 'brief.pdf'));
    expect(closes).toEqual([]);
  });

  test('in the library nothing is chosen, and what is added comes above the list, also when a file was shown by itself', async () => {
    const { panel, closes } = await open(null);
    cards(panel)[0]!.click();
    await settled(panel);
    await add(panel, photo('een.jpg'));
    await settled(panel);
    expect([closes, deepAll(panel, 'mh-files-adding li').length, deepAll(panel, 'mh-files-list')[0]!.hidden]).toEqual([[], 1, false]);
  });

  test('closed on the way, what is kept after that answers nobody, not even whoever asks for something else by then', async () => {
    const { source, panel, closes } = await open('photo');
    let go = (): void => {};
    const keep = source.add.getMockImplementation()!;
    source.add.mockImplementation(async (one) => { await new Promise<void>((done) => { go = done; }); return keep(one); });
    const adding = add(panel, photo('een.jpg'));
    await vi.waitFor(() => { expect(source.add).toHaveBeenCalledTimes(1); });
    panel.request = { kind: 'photo', start: 'list' };
    await settled(panel);
    go();
    await adding;
    expect([closes, source.view().files.some(({ name }) => name === 'een')]).toEqual([[], true]);
  });

  test('while files are being added the window can be used as before', async () => {
    const { source, panel } = await open(null);
    let go = (): void => {};
    const keep = source.add.getMockImplementation()!;
    source.add.mockImplementation(async (one) => { await new Promise<void>((done) => { go = done; }); return keep(one); });
    const adding = add(panel, photo('een.jpg'));
    await vi.waitFor(() => { expect(source.add).toHaveBeenCalledTimes(1); });
    expect(panel.busy).toBe(true);
    deepAll(panel, '.filter').find((one) => one.textContent!.includes('Letters'))!.click();
    await settled(panel);
    expect(names(panel)).toEqual(['retro']);
    cards(panel)[0]!.click();
    await settled(panel);
    expect((deep(panel, 'mh-sheet') as HTMLElement & { heading: string }).heading).toBe('retro');
    go();
    await adding;
    await settled(panel);
    // what somebody looks at stays, and what was added is there afterwards
    expect([(deep(panel, 'mh-sheet') as HTMLElement & { heading: string }).heading, panel.busy, source.view().files.some(({ name }) => name === 'een')]).toEqual(['retro', false, true]);
  });

  test('tidying up from a file that did not fit shows what nothing uses', async () => {
    const { source, panel } = await open(null);
    source.refuse('full');
    panel.found = [];
    await add(panel, photo('een.jpg'));
    await settled(panel);
    deepAll(panel, 'mh-files-adding mh-button').find((button) => button.textContent!.trim() === 'Opruimen')!.click();
    await settled(panel);
    expect(deepAll(panel, '.filter').find((one) => one.getAttribute('aria-pressed') === 'true')!.textContent).toContain('Niet in gebruik');
  });
});
