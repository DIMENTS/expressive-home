// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest';
import type { FileOp, SeenFile } from '../../../src/files/types';
import type { FoundUse } from '../../../src/files/uses';
import type { FileLeftDetail } from '../../../src/ui/panels/file-page';
import '../../../src/ui/panels/files-tidy';
import type { MhFilesTidy } from '../../../src/ui/panels/files-tidy';
import { deepAll, deepText } from '../../helpers/deep';
import { changing, fakeFiles, filesContext } from '../../helpers/files';
import { mount, record } from '../../helpers/mount';

// Tidying up: what nothing uses and the names of before that nothing has, and only what somebody ticked goes.

afterEach(() => { document.body.replaceChildren(); });

const KB = 1024;
const LAKE: Partial<SeenFile> = { name: 'avondmeer', aliases: ['meer', 'img-2041'], bytes: 400 * KB, small: 0 };
const BEACH: Partial<SeenFile> = { name: 'strand', aliases: ['kust'], bytes: 200 * KB, small: 20 * KB };
const FAN: Partial<SeenFile> = { name: 'ventilator', kind: 'icon', bytes: 3 * KB };
const uses = (...refs: string[]): FoundUse[] => refs.map((ref) => ({ ref, use: { what: 'theme', id: `t-${ref}`, name: ref, how: ['files.how.css'] } }));

async function open(files: Partial<SeenFile>[], found: FoundUse[], source = changing(fakeFiles(files))) {
  const tidy = await mount<MhFilesTidy>('mh-files-tidy', { files: filesContext(source), found });
  source.onChange(() => { tidy.files = filesContext(source); });
  const settled = async () => { for (let turn = 0; turn < 4; turn += 1) { await tidy.updateComplete; await Promise.resolve(); } };
  const boxes = () => deepAll(tidy, '[role="checkbox"]');
  const go = () => deepAll(tidy, 'mh-button')[0] as HTMLElement & { disabled: boolean };
  return {
    source, tidy, boxes, go, says: () => deepText(tidy).replace(/\s+/g, ' ').trim(), left: record<FileLeftDetail>(tidy, 'file-left'),
    texts: () => boxes().map((box) => box.textContent!.replace(/\s+/g, ' ').trim()), ticked: () => boxes().map((box) => box.getAttribute('aria-checked')),
    tick: async (at: number) => { boxes()[at]!.click(); await settled(); }, press: async () => { go().click(); await settled(); },
    asked: (): FileOp[] => source.change.mock.calls.flatMap(([ops]) => ops),
  };
}

test('only what nothing uses is there, and nothing is ticked beforehand', async () => {
  const s = await open([LAKE, BEACH, FAN], uses('asset:avondmeer', 'asset:meer', 'asset:img-2041'));
  expect(s.texts()).toEqual(['strand Foto · 220 kB', 'ventilator Icoon · 3 kB']);
  expect(s.ticked()).toEqual(['false', 'false']);
  expect(s.says()).toContain('Niet in gebruik: 2 · 223 kB. Niets gaat vanzelf weg.');
  expect([s.go().textContent!.trim(), s.go().disabled]).toEqual(['Weggooien wat is aangevinkt', true]);
});

test('what is ticked goes, all at once, and can be put back', async () => {
  const s = await open([LAKE, BEACH, FAN], uses('asset:avondmeer', 'asset:meer', 'asset:img-2041'));
  await s.tick(0);
  await s.tick(1);
  await s.tick(1);
  expect([s.ticked(), s.go().disabled]).toEqual([['true', 'false'], false]);
  await s.tick(1);
  await s.press();
  expect(s.source.change).toHaveBeenCalledTimes(1);
  expect(s.asked()).toEqual([{ do: 'remove', name: 'strand' }, { do: 'remove', name: 'ventilator' }]);
  expect(s.left).toEqual([{ text: 'strand, ventilator weggegooid', back: s.source.view().trash.map(({ key }) => key) }]);
  expect(s.left[0]!.back).toHaveLength(2);
});

test('of many that go only the first are named, so that the message stays short', async () => {
  for (const [count, text] of [[3, 'foto-0, foto-1, foto-2 weggegooid'], [40, 'foto-0, foto-1, en nog 38 weggegooid']] as const) {
    const s = await open(Array.from({ length: count }, (_, number) => ({ name: `foto-${number}` })), []);
    for (let at = 0; at < count; at += 1) await s.tick(at);
    await s.press();
    expect([s.left[0]!.text, s.left[0]!.back.length]).toEqual([text, count]);
  }
});

test('names of before that nothing has any more go by one tick, and the file stays', async () => {
  const s = await open([LAKE, { ...BEACH, aliases: ['kust'] }], uses('asset:avondmeer', 'asset:meer', 'strand'));
  expect(s.texts()).toEqual(['Oude namen die niets meer noemt: img-2041, kust']);
  await s.tick(0);
  await s.press();
  expect(s.asked()).toEqual([{ do: 'drop-alias', name: 'avondmeer', alias: 'img-2041' }, { do: 'drop-alias', name: 'strand', alias: 'kust' }]);
  expect(s.left).toEqual([{ text: 'img-2041, kust weggegooid', back: [] }]);
});

test('a file that goes takes its names of before along', async () => {
  const s = await open([LAKE, BEACH], uses('asset:meer'));
  expect(s.texts()).toEqual(['strand Foto · 220 kB', 'Oude namen die niets meer noemt: img-2041']);
  await s.tick(0);
  await s.tick(1);
  await s.press();
  expect(s.asked()).toEqual([{ do: 'remove', name: 'strand' }, { do: 'drop-alias', name: 'avondmeer', alias: 'img-2041' }]);
  expect(s.left).toEqual([{ text: 'strand weggegooid', back: [s.source.view().trash[0]!.key] }]);
});

test('of a file with as many names of before as it can have those can go too when nothing uses it, for only then it can get another name', async () => {
  const FIVE = { ...BEACH, aliases: ['a', 'b', 'c', 'd', 'e'] };
  const s = await open([LAKE, FIVE], uses('avondmeer', 'meer', 'img-2041'));
  expect(s.texts()).toEqual(['strand Foto · 220 kB', 'Oude namen die niets meer noemt: a, b, c, d, e']);
  await s.tick(1);
  await s.press();
  expect(s.asked()).toEqual(FIVE.aliases.map((alias) => ({ do: 'drop-alias', name: 'strand', alias })));
  // with the file itself they go along, as any
  const both = await open([FIVE], []);
  await both.tick(0);
  await both.tick(1);
  await both.press();
  expect([both.asked(), both.left[0]!.text]).toEqual([[{ do: 'remove', name: 'strand' }], 'strand weggegooid']);
});

test('with everything in use it says so, and there is nothing to throw away', async () => {
  const s = await open([{ ...LAKE, aliases: [] }], uses('avondmeer'));
  expect([s.says(), s.boxes(), s.go()]).toEqual(['Alles is in gebruik.', [], undefined]);
});

test('what gets used meanwhile is no longer ticked, nor thrown away', async () => {
  const s = await open([BEACH, FAN], []);
  await s.tick(0);
  await s.tick(1);
  s.tidy.found = uses('asset:strand', 'asset:kust');
  await s.tidy.updateComplete;
  expect(s.texts()).toEqual(['ventilator Icoon · 3 kB']);
  await s.press();
  expect(s.asked()).toEqual([{ do: 'remove', name: 'ventilator' }]);
});

test('that does not work says why, and what was ticked still is', async () => {
  const source = fakeFiles([BEACH]);
  source.refuse('unreachable');
  const s = await open([BEACH], [], source);
  await s.tick(0);
  await s.press();
  expect([s.left, s.ticked(), deepAll(s.tidy, '[role="alert"]')[0]!.textContent!.trim()]).toEqual([[], ['true'], 'De Homey antwoordt niet; er is niets bewaard.']);
});

test('in the safe look there are no examples', async () => {
  const s = await open([BEACH], []);
  expect((deepAll(s.tidy, 'mh-file-thumb')[0] as HTMLElement & { off: boolean }).off).toBe(false);
  s.tidy.safe = true;
  await s.tidy.updateComplete;
  expect((deepAll(s.tidy, 'mh-file-thumb')[0] as HTMLElement & { off: boolean }).off).toBe(true);
});
