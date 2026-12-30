import { afterEach, expect, test } from 'vitest';
import { createDocuments } from '../../src/home-server/documents';
import { createDoor } from '../../src/home-server/door';
import { createSharedTemplates } from '../../src/home-server/shared-templates';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { createDoorLink } from '../../src/served/door-link';
import { works } from '../../src/templates/library';
import { createServedTemplates } from '../../src/templates/library-source';
import type { TemplateLibrary } from '../../src/templates/source';
import { templateShelves } from '../helpers/template-shelves';
import { bed, closeBeds, device, SPEED, until } from './bed';

// The templates of one house on the app on the hub, on two devices at home and on a phone away, over a real connection.

afterEach(closeBeds);

const A = 'tpl-aaaaaaaaaaaaaaaa';
const text = (name: string): string => `<template name="${name}" for="any"><face size="small"><name/></face></template>`;
const of = (library: TemplateLibrary) => library.list().items.find(({ id }) => id === A);

test('what one device keeps is on the other at once, and only a device that may arrange changes it', async () => {
  const templates = createSharedTemplates({ ...templateShelves(), themes: () => [] });
  const b = await bed({ templates });
  const [laptop, tablet] = [device(b), device(b, { up: 5, down: 5, stream: 5 })];
  const [mine, theirs] = [createServedTemplates(laptop.link, laptop.storage), createServedTemplates(tablet.link, tablet.storage)];
  await laptop.pair();
  await tablet.pair('use');
  await until('both have them', () => mine.why() === null && theirs.why() === null);
  expect(await mine.change([{ save: { id: A, text: text('Een') } }])).toEqual({ ok: true });
  expect(of(mine)).toMatchObject({ text: text('Een'), from: 'house' });
  await until('the tablet has it', () => of(theirs)?.text === text('Een'));
  expect(await theirs.change([{ remove: A }])).toEqual({ ok: false, error: 'role' });
  expect(await mine.change([{ save: { id: A, text: text('Een').padEnd(17 * 1024) } }])).toEqual({ ok: false, error: 'too-big' });
  expect(await mine.change([{ consent: { id: A, rev: 7 } }])).toEqual({ ok: false, error: 'bad' });
  expect(await mine.change(Array.from({ length: 50 }, (_, at) => ({ save: { id: `tpl-${String(at).padStart(16, '0')}`, text: text('Vol') } })))).toEqual({ ok: false, error: 'full' });
  expect(theirs.list()).toEqual(templates.get());
  // the tablet was away while something changed
  tablet.leave();
  await mine.change([{ save: { id: A, text: text('Twee') } }]);
  tablet.comeBack();
  await until('the tablet has that too', () => of(theirs)?.text === text('Twee'));
});

test('two pages at once: a yes and a change, whichever is first, never let a text work that the yes was not for', async () => {
  const other = { id: A, text: text('Gezien'), from: 'other' as const, rev: 1, waiting: true as const };
  const templates = createSharedTemplates({ ...templateShelves(JSON.stringify({ revision: 1, items: [other] })), themes: () => [] });
  const b = await bed({ templates });
  const [laptop, tablet] = [device(b), device(b)];
  const [mine, theirs] = [createServedTemplates(laptop.link, laptop.storage), createServedTemplates(tablet.link, tablet.storage)];
  await laptop.pair();
  await tablet.pair();
  await until('both have it', () => of(mine)?.rev === 1 && of(theirs)?.rev === 1);
  // both say yes to what they see: one yes, of one text
  expect(await Promise.all([mine.change([{ consent: { id: A, rev: 1 } }]), theirs.change([{ consent: { id: A, rev: 1 } }])])).toEqual([{ ok: true }, { ok: true }]);
  expect(works(templates.get().items[0]!)).toBe(true);
  for (let round = 0; round < 6; round += 1) {
    const fresh = text(`Nieuw ${round}`);
    await theirs.change([{ save: { id: A, text: fresh, pasted: true } }]);
    await until('the laptop has it', () => of(mine)?.text === fresh);
    const [seen, later] = [of(mine)!.rev, text(`Anders ${round}`)];
    const yes = () => mine.change([{ consent: { id: A, rev: seen } }]);
    const change = () => theirs.change([{ save: { id: A, text: later, pasted: true } }]);
    const [first, second] = round % 2 === 0 ? [yes, change] : [change, yes];
    await Promise.all([first(), second()]);
    expect(templates.get().items[0]).toMatchObject({ text: later, waiting: true });
    expect(works(templates.get().items[0]!), later).toBe(false);
  }
});

test('an app that keeps none is one of before', async () => {
  const b = await bed();
  const page = device(b);
  const library = createServedTemplates(page.link, page.storage);
  await page.pair();
  await until('that is known', () => library.why() !== 'wait');
  expect(library.why()).toBe('update');
});

test('a phone away sees its own text at once, the house only after a yes at home, and the phone gives none', async () => {
  const templates = createSharedTemplates({ ...templateShelves(), themes: () => [] });
  const b = await bed({ templates });
  const documents = createDocuments({ layouts: b.layouts, looks: b.looks, widgets: createSharedWidgets({ load: () => undefined, save: () => {} }), templates });
  const door = createDoor({ pairing: b.pairing, documents, now: () => Date.now(), boot: 'b-1' });
  const paired = b.pairing.redeemAway(b.pairing.openAwayCode('edit').code, 'Telefoon');
  if (!paired.ok) throw new Error('not paired');
  const values = new Map<string, string>();
  const link = createDoorLink({
    fetch: async (_url, init) => new Response(JSON.stringify(await door.handle(JSON.parse(init!.body as string)))),
    base: () => 'https://hub.invalid', token: () => paired.token, keepToken: () => {},
    setTimeout: (fn, ms) => setTimeout(fn, ms / SPEED / 20), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>), now: () => Date.now(),
  });
  const phone = createServedTemplates(link, { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); }, removeItem: (key) => { values.delete(key); } }, { away: true });
  const release = link.hold();
  const laptop = device(b);
  const home = createServedTemplates(laptop.link, laptop.storage);
  await laptop.pair();
  await until('both have them', () => home.why() === null && phone.why() === null);
  expect(await phone.change([{ save: { id: A, text: text('Onderweg') } }])).toEqual({ ok: true });
  await until('it is at home', () => of(home) !== undefined);
  for (const library of [home, phone]) expect(works(of(library)!)).toBe(false);
  expect([phone.writtenHere(A, text('Onderweg')), home.writtenHere(A, text('Onderweg'))]).toEqual([true, false]);
  const { rev } = of(home)!;
  expect(await phone.change([{ consent: { id: A, rev } }])).toEqual({ ok: false, error: 'at-home' });
  expect(await home.change([{ consent: { id: A, rev } }])).toEqual({ ok: true });
  await until('the phone hears of the yes', () => works(of(phone)!));
  // taken off the hub: nothing of the house stays on the phone
  b.pairing.remove(paired.device.id);
  await until('the phone knows', () => phone.why() === 'none');
  expect([phone.list().items, values.size]).toEqual([[], 0]);
  release();
});
