import { createHash, randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import { createDocuments } from '../../src/home-server/documents';
import { createDoor, DOOR_RATE } from '../../src/home-server/door';
import { createPairing } from '../../src/home-server/pairing';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { createSharedTemplates } from '../../src/home-server/shared-templates';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { DOOR_LIMITS, SHARED_FORMAT } from '../../src/sync/protocol';
import { works } from '../../src/templates/library';
import type { TemplateOp, TemplatesDoc } from '../../src/templates/types';
import { templateShelves } from '../helpers/template-shelves';

// The templates for a device away from home: it sees the library of the house, and what it brings in waits for a yes at
// home. There is no other way to a screen of the house for a text from outside.

const [A, B, C] = ['a', 'b', 'c'].map((letter) => `tpl-${letter.repeat(16)}`) as [string, string, string];
const THEME = 't-darkdarkdarkdark';
const text = (name = 'Strak'): string => `<template name="${name}" for="any"><face size="small"><name/></face></template>`;

/** A house with a template of its own and one of somebody else that got a yes. `keeps`: false is an app that keeps none. */
function house(keeps = true, doc?: TemplatesDoc) {
  let now = 1_000_000;
  let codes = 10_000_000;
  const pairing = createPairing({
    load: () => [], save: () => {}, now: () => now, token: () => randomBytes(32).toString('base64url'),
    code: () => '123456', awayCode: () => String(codes++), fingerprint: (token) => createHash('sha256').update(token).digest('hex'),
  });
  const templates = createSharedTemplates({ ...templateShelves(), themes: () => [THEME] });
  templates.apply([{ save: { id: A, text: text() } }, { save: { id: B, text: text('Rond'), pasted: true } }], { away: false });
  templates.apply([{ consent: { id: B, rev: 1 } }], { away: false });
  const [layouts, looks, widgets] = [createSharedLayouts, createSharedLooks, createSharedWidgets].map((create) => create({ load: () => undefined, save: () => {} })) as [ReturnType<typeof createSharedLayouts>, ReturnType<typeof createSharedLooks>, ReturnType<typeof createSharedWidgets>];
  const documents = createDocuments({ layouts, looks, widgets, ...(keeps ? { templates: doc ? { ...templates, get: () => doc } : templates } : {}) });
  const door = createDoor({ pairing, documents, now: () => now, boot: 'b-1' });
  function phone(role: 'use' | 'edit' = 'edit') {
    const made = pairing.redeemAway(pairing.openAwayCode(role).code, 'Telefoon');
    if (!made.ok) throw new Error('not paired');
    const ask = (call: string, body: Record<string, unknown> = {}) => door.handle({ call, token: made.token, ...body });
    return { token: made.token, ask, change: (...ops: TemplateOp[]) => ask('templates-ops', { format: SHARED_FORMAT, ops }) };
  }
  return { door, pairing, templates, phone, later: (ms: number) => { now += ms; }, of: (id: string) => templates.get().items.find((one) => one.id === id) };
}

test('nothing without a pairing from outside, and nothing after it went', async () => {
  const h = house();
  const home = h.pairing.redeem(h.pairing.newCode('edit').code, 'Tablet');
  if (!home.ok) throw new Error('not paired');
  const gone = h.phone();
  expect(await gone.ask('templates')).toEqual(h.templates.get());
  expect(await gone.ask('unpair')).toEqual({});
  const before = h.templates.get();
  for (const token of ['nonsense', undefined, home.token, gone.token]) {
    for (const [call, body] of [['templates', {}], ['templates-ops', { format: SHARED_FORMAT, ops: [{ remove: A }] }]] as const) {
      expect([call, await h.door.handle({ call, token, ...body })]).toEqual([call, { error: 'not-paired' }]);
    }
  }
  expect(h.templates.get()).toBe(before);
});

test('a session says that there are templates, and their number, which goes on with every change', async () => {
  const h = house();
  const { ask, change } = h.phone('edit');
  expect(await ask('session')).toMatchObject({ can: ['templates', 'panel-full', 'pages'], revisions: { layouts: 0, looks: 0, rescue: 0, widgets: 0, templates: 2 } });
  await change({ remove: A });
  expect(await ask('session')).toMatchObject({ revisions: { templates: 3 } });
});

test('a door of a hub that keeps none says so, as one of before does', async () => {
  const { ask, change } = house(false).phone();
  expect([await ask('templates'), await change({ remove: A })]).toEqual([{ error: 'bad' }, { error: 'bad' }]);
  const session = await ask('session') as { can: string[]; revisions: object };
  expect([session.can, Object.keys(session.revisions)]).toEqual([['panel-full', 'pages'], ['layouts', 'looks', 'rescue', 'widgets']]);
});

test('a device that only uses the dashboard reads them, and changes nothing', async () => {
  const h = house();
  const { ask, change } = h.phone('use');
  const before = h.templates.get();
  expect(await ask('templates')).toEqual(before);
  for (const op of [{ save: { id: C, text: text() } }, { restore: { id: C, text: text() } }, { remove: A }, { consent: { id: B, rev: 1 } }, { revoke: B }, { kinds: { theme: THEME, kinds: { light: A } } }, { resume: true }] as TemplateOp[]) {
    expect([op, await change(op)]).toEqual([op, { error: 'role' }]);
  }
  expect(h.templates.get()).toBe(before);
});

test('what comes in is of somebody else and waits; the answer is the library as it is then', async () => {
  const h = house();
  const { change } = h.phone();
  const saved = await change({ save: { id: C, text: text('Nieuw') } }, { restore: { id: A, text: text('Anders') } }, { save: { id: B, text: text('Ook') } });
  expect(saved).toEqual({ doc: h.templates.get() });
  for (const [id, name] of [[A, 'Anders'], [B, 'Ook'], [C, 'Nieuw']] as const) expect(h.of(id)).toEqual({ id, text: text(name), from: 'other', rev: 3, waiting: true });
  // at home somebody says yes to it, and only for that text
  expect(h.templates.apply([{ consent: { id: C, rev: 3 } }], { away: false })).toEqual({ ok: true });
  expect(works(h.of(C)!)).toBe(true);
  await change({ save: { id: C, text: text('Weer anders') } });
  expect(works(h.of(C)!)).toBe(false);
});

test('a yes, taking one back and putting them all on again is only for home, also between what may come from outside', async () => {
  const h = house();
  const { change } = h.phone();
  await change({ save: { id: C, text: text() } });
  h.templates.pause();
  const before = h.templates.get();
  for (const op of [{ consent: { id: C, rev: 3 } }, { revoke: B }, { resume: true }] as TemplateOp[]) {
    expect([op, await change(op)]).toEqual([op, { error: 'at-home' }]);
    expect(await change({ save: { id: A, text: text('Anders') } }, op, { remove: B })).toEqual({ error: 'at-home' });
  }
  expect(h.templates.get()).toBe(before);
  expect(before.paused).toBe(true);
});

test('throwing one away and choosing per kind may come from outside, with only what the house said yes to on its screens', async () => {
  const h = house();
  const { change } = h.phone();
  await change({ save: { id: C, text: text() } });
  expect(await change({ remove: A }, { kinds: { theme: THEME, kinds: { light: B, sensor: C, fan: false } } })).toMatchObject({ doc: { themes: { [THEME]: { kinds: { light: B, sensor: C, fan: false } } } } });
  expect(h.templates.get().items.map((entry) => [entry.id, works(entry)])).toEqual([[B, true], [C, false]]);
});

test('nothing a page says of a text itself makes it one of the house', async () => {
  const h = house();
  const { ask } = h.phone();
  const before = h.templates.get();
  for (const more of [{ from: 'house' }, { rev: 9 }, { waiting: false }, { consent: 1 }]) {
    for (const kind of ['save', 'restore']) expect(await ask('templates-ops', { format: SHARED_FORMAT, ops: [{ [kind]: { id: C, text: text(), ...more } }] })).toEqual({ error: 'bad' });
  }
  for (const ops of [undefined, {}, 'x', [{ later: A }], [null]]) expect(await ask('templates-ops', { format: SHARED_FORMAT, ops })).toEqual({ error: 'bad' });
  expect(await ask('templates-ops', { format: SHARED_FORMAT, away: false, ops: [{ save: { id: C, text: text() } }] })).toMatchObject({ doc: { items: [{}, {}, { id: C, waiting: true }] } });
  expect(before.items).toHaveLength(2);
});

test('a page of another version may look and not change, and changes have their own place in a minute', async () => {
  const h = house();
  const { ask } = h.phone();
  for (const format of [SHARED_FORMAT - 1, SHARED_FORMAT + 1, undefined]) expect(await ask('templates-ops', { format, ops: [{ remove: A }] })).toEqual({ error: 'format' });
  expect(await ask('templates', { format: SHARED_FORMAT - 1 })).toEqual(h.templates.get());
  const [quick, slow] = [h.phone(), h.phone()];
  for (let n = 0; n < DOOR_RATE.changes; n += 1) await quick.change({ kinds: { theme: THEME, kinds: {} } });
  expect(await quick.change({ remove: A })).toEqual({ error: 'busy' });
  // the same place as that of the other shared documents, and only of this device
  expect(await quick.ask('looks-ops', { format: SHARED_FORMAT, ops: [] })).toEqual({ error: 'busy' });
  expect(await quick.ask('templates')).toEqual(h.templates.get());
  expect(await slow.change({ remove: A })).toMatchObject({ doc: { items: [{ id: B }] } });
  h.later(60_001);
  expect(await quick.change({ remove: B })).toMatchObject({ doc: { items: [] } });
});

test('too much is said to be too much: one text, all together, too many, a question and an answer that do not fit', async () => {
  const h = house();
  const { ask, change } = h.phone();
  const before = h.templates.get();
  expect(await change({ save: { id: C, text: text().padEnd(17 * 1024) } })).toEqual({ error: 'too-big' });
  const ops = (count: number, length: number) => Array.from({ length: count }, (_, at): TemplateOp => ({ save: { id: `tpl-${String(at).padStart(16, '0')}`, text: text().padEnd(length) } }));
  expect(await change(...ops(34, 16_000))).toEqual({ error: 'too-big' });
  expect(await change(...ops(49, 200))).toEqual({ error: 'full' });
  expect(await change(...ops(50, DOOR_LIMITS.templates / 50))).toEqual({ error: 'too-big' });
  expect(await ask('templates')).toEqual(before);
  const huge = house(true, { ...before, items: Array.from({ length: 50 }, (_, at) => ({ id: `tpl-${String(at).padStart(16, '0')}`, text: text().padEnd(DOOR_LIMITS.templates / 50), from: 'house', rev: 1 })) }).phone();
  expect(await huge.ask('templates')).toEqual({ error: 'too-big' });
  expect(await huge.change({ remove: C })).toEqual({ error: 'too-big' });
});
