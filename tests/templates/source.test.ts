import { expect, test, vi } from 'vitest';
import { createNoTemplates } from '../../src/templates/source';
import type { TemplateEntry } from '../../src/templates/types';
import { tileOf } from '../helpers/every-tile';
import { fakeTemplates, templatesContext } from '../helpers/templates';

const TEXT = '<template name="Strak" for="light"><face size="small"><name/></face></template>';
const OTHER = TEXT.replace('Strak', 'Anders');
const ID = 'tpl-0000000000000001';
const SECOND = 'tpl-0000000000000002';

test('a page without templates has an empty library that says so and takes nothing', async () => {
  const none = createNoTemplates();
  expect(none.list()).toEqual({ revision: 0, items: [], themes: {} });
  expect([none.why(), none.writtenHere(ID, TEXT)]).toEqual(['none', false]);
  const run = vi.fn();
  const stop = none.subscribe(run);
  expect(await none.change([{ save: { id: ID, text: TEXT } }])).toEqual({ ok: false, error: 'bad' });
  stop();
  expect(none.list().items).toEqual([]);
  expect(run).not.toHaveBeenCalled();
});

test('the made up library does what a real one does at home: it saves, throws away and takes back, and tells every change once', async () => {
  const library = fakeTemplates();
  const heard = vi.fn();
  const stop = library.subscribe(heard);
  expect([library.why(), library.where(), library.heard()]).toEqual([null, 'house', 1]);
  expect(await library.change([{ save: { id: ID, text: TEXT } }])).toEqual({ ok: true });
  expect(library.list()).toEqual({ revision: 1, items: [{ id: ID, text: TEXT, from: 'house', rev: 1 }], themes: {} });
  // the same text is no change
  await library.change([{ save: { id: ID, text: TEXT } }]);
  expect([library.list().revision, heard.mock.calls.length]).toEqual([1, 1]);
  await library.change([{ save: { id: ID, text: OTHER } }]);
  const old = library.list().items[0]!;
  expect(old).toEqual({ id: ID, text: OTHER, from: 'house', rev: 2 });
  await library.change([{ remove: ID }]);
  expect(library.list().items).toEqual([]);
  await library.change([{ restore: { id: ID, text: OTHER } }]);
  expect(library.list().items).toEqual([old]);
  stop();
  await library.change([{ remove: ID }]);
  expect([heard.mock.calls.length, library.heard()]).toEqual([4, 0]);
});

test('what somebody else made waits for a yes, and the yes is for the text that was seen', async () => {
  const library = fakeTemplates();
  await library.change([{ save: { id: ID, text: TEXT, pasted: true } }]);
  expect(library.list().items).toEqual([{ id: ID, text: TEXT, from: 'other', rev: 1, waiting: true }]);
  expect(await library.change([{ consent: { id: ID, rev: 0 } }])).toEqual({ ok: false, error: 'bad' });
  expect(await library.change([{ consent: { id: ID, rev: 1 } }])).toEqual({ ok: true });
  expect(library.list().items).toEqual([{ id: ID, text: TEXT, from: 'other', rev: 1, consent: 1 }]);
  await library.change([{ revoke: ID }]);
  expect(library.list().items).toEqual([{ id: ID, text: TEXT, from: 'other', rev: 1, waiting: true }]);
});

test('away from home a text waits for the others and works on the device that kept it, and a yes is given at home', async () => {
  const library = fakeTemplates([{ id: ID, text: TEXT }]);
  library.say({ where: 'away' });
  expect(library.writtenHere(ID, TEXT)).toBe(false);
  await library.change([{ save: { id: ID, text: OTHER } }]);
  expect(library.list().items[0]).toMatchObject({ text: OTHER, from: 'other', waiting: true });
  expect([library.writtenHere(ID, OTHER), library.writtenHere(ID, TEXT)]).toEqual([true, false]);
  const before = library.list();
  const rev = before.items[0]!.rev;
  for (const op of [{ consent: { id: ID, rev } }, { revoke: ID }, { resume: true as const }]) {
    // all of them or none
    expect(await library.change([{ save: { id: SECOND, text: TEXT } }, op])).toEqual({ ok: false, error: 'at-home' });
  }
  expect(library.list()).toEqual(before);
});

test('what a theme draws a kind of tile with, and a theme that goes with what came along with it', async () => {
  const line: TemplateEntry[] = [{ id: ID, text: TEXT, from: 'house', rev: 1 }, { id: SECOND, text: OTHER, from: 'house', rev: 2 }];
  const library = fakeTemplates(line, { 't-pack': { kinds: { any: SECOND }, items: [ID, SECOND], files: ['asset:meer'] }, 't-more': { kinds: {}, items: [SECOND], files: [] } });
  await library.change([{ kinds: { theme: 't-own', kinds: { light: ID, sensor: false } } }]);
  expect(library.list().themes['t-own']).toEqual({ kinds: { light: ID, sensor: false }, items: [], files: [] });
  await library.change([{ kinds: { theme: 't-own', kinds: {} } }]);
  expect(Object.keys(library.list().themes)).toEqual(['t-pack', 't-more']);
  await library.change([{ dropPackage: 't-pack' }]);
  expect([library.list().items.map(({ id }) => id), Object.keys(library.list().themes)]).toEqual([[SECOND], ['t-more']]);
});

test('a test can say why there is nothing, refuse a change, stop all templates and lay another list', async () => {
  const library = fakeTemplates([{ id: ID, text: TEXT }]);
  const heard = vi.fn();
  library.subscribe(heard);
  library.say({ why: 'update' });
  expect(library.why()).toBe('update');
  library.refuse('role');
  expect(await library.change([{ remove: ID }])).toEqual({ ok: false, error: 'role' });
  library.refuse(null);
  library.put([{ text: OTHER, waiting: true }], {}, true);
  expect(library.list()).toMatchObject({ revision: 2, paused: true, items: [{ text: OTHER, from: 'house', waiting: true }] });
  expect(heard).toHaveBeenCalledTimes(2);
  await library.change([{ resume: true }]);
  expect(library.list().paused).toBeUndefined();
});

test('the made up library refuses what a real one refuses: no template, too large, too many', async () => {
  const library = fakeTemplates(Array.from({ length: 49 }, (_, n) => ({ id: `tpl-${String(n).padStart(16, '0')}` })));
  const fresh = 'tpl-abcdefghijklmnop';
  expect(await library.change([{ save: { id: fresh, text: 'geen sjabloon' } }])).toEqual({ ok: false, error: 'bad' });
  expect(await library.change([{ save: { id: 'widget:x', text: TEXT } }])).toEqual({ ok: false, error: 'bad' });
  expect(await library.change([{ save: { id: fresh, text: TEXT.padEnd(16 * 1024 + 1) } }])).toEqual({ ok: false, error: 'too-big' });
  expect(await library.change([{ save: { id: fresh, text: TEXT } }])).toEqual({ ok: true });
  expect(await library.change([{ save: { id: 'tpl-ponmlkjihgfedcba', text: TEXT } }])).toEqual({ ok: false, error: 'full' });
});

test('what a tile gets of it: the plain tile unless the test says what, and another version after every change', async () => {
  const library = fakeTemplates();
  const context = templatesContext(library);
  const { spec, device } = tileOf('light');
  expect(context.choose(spec, device ?? undefined)).toEqual({ prepared: null, why: 'none' });
  const before = context.version;
  await library.change([{ save: { id: ID, text: TEXT } }]);
  expect(context.version).toBeGreaterThan(before);
  expect(context.room.chart(() => {}).has()).toBe(true);
  expect(templatesContext(library, { choose: () => ({ prepared: null, why: 'plain' }) }).choose(spec, undefined)).toEqual({ prepared: null, why: 'plain' });
});
