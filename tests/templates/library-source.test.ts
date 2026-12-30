import { afterEach, describe, expect, test, vi } from 'vitest';
import { createDocuments } from '../../src/home-server/documents';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { createSharedTemplates } from '../../src/home-server/shared-templates';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { RequestError, type LinkEvents } from '../../src/served/link';
import { createLocalTemplates, noteWrittenTemplate, writtenTemplate } from '../../src/storage/templates-store';
import { createDemoTemplates } from '../../src/templates/demo-library';
import { createServedTemplates, TEMPLATES_AGAIN_MS } from '../../src/templates/library-source';
import type { TemplateLibrary } from '../../src/templates/source';
import type { TemplateEntry, TemplateOp } from '../../src/templates/types';
import { templateShelves } from '../helpers/template-shelves';

// A page has the templates of the house, wherever they are kept: on the hub, in the browser, or in memory for the example
// house. Whoever uses them sees no difference, except in what only the hub can say.

const [A, B, C] = ['a', 'b', 'c'].map((letter) => `tpl-${letter.repeat(16)}`) as [string, string, string];
const THEME = 't-darkdarkdarkdark';
const text = (name = 'Strak'): string => `<template name="${name}" for="any"><face size="small"><name/></face></template>`;
const entry = (id: string, more: Partial<TemplateEntry> = {}): TemplateEntry => ({ id, text: text(), from: 'house', rev: 1, ...more });
/** Until everything that is on its way has arrived. */
const settle = async (): Promise<void> => { for (let n = 0; n < 20; n += 1) await Promise.resolve(); };
const idOf = (at: number): string => `tpl-${String(at).padStart(16, '0')}`;

function memory(kept: Record<string, string> = {}) {
  const values = new Map(Object.entries(kept));
  return { values, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
}

const STATUS = { role: [403, 'use-only'], 'at-home': [403, 'at-home'], full: [403, 'full'], bad: [400, 'bad-templates'], 'too-big': [413, 'too-big'] } as const;

/** The app on the hub, as a page reaches it; `away`: through the door. */
function hub(away = false) {
  const shelves = templateShelves();
  const shared = createSharedTemplates({ ...shelves, themes: () => [THEME] });
  const nothing = { load: () => undefined, save: () => {} };
  const documents = createDocuments({ layouts: createSharedLayouts(nothing), looks: createSharedLooks(nothing), widgets: createSharedWidgets(nothing), templates: shared });
  const listeners: { [K in keyof LinkEvents]?: Set<(value: LinkEvents[K]) => void> } = {};
  const asked: string[] = [];
  const timers = new Map<object, { fn: () => void; ms: number }>();
  const state = {
    /** What the hub answers instead, once each: an error, or an answer that never came although the hub did it. */
    instead: [] as (Error | 'lost')[],
    /** Answers wait until they are let go. */
    held: null as (() => void)[] | null,
  };
  const link = {
    on<K extends keyof LinkEvents>(type: K, listener: (value: LinkEvents[K]) => void): () => void {
      const all = (listeners[type] ??= new Set() as never) as Set<(value: LinkEvents[K]) => void>;
      all.add(listener);
      return () => { all.delete(listener); };
    },
    async request(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<unknown> {
      asked.push(`${method} ${path}`);
      const instead = state.instead.shift();
      if (instead instanceof Error) throw instead;
      const done = method === 'GET' ? { doc: documents.templates() } : documents.templatesOps('edit', JSON.parse(JSON.stringify((body as { ops: unknown }).ops)), away);
      const answer = JSON.stringify('error' in done ? done : done.doc);
      if (state.held) await new Promise<void>((go) => { state.held!.push(go); });
      if (instead === 'lost') throw new TypeError('Failed to fetch');
      if ('error' in done) throw new RequestError(STATUS[done.error][0], { error: STATUS[done.error][1] });
      return JSON.parse(answer);
    },
    later(fn: () => void, ms: number): () => void {
      const handle = {};
      timers.set(handle, { fn, ms });
      return () => { timers.delete(handle); };
    },
  };
  const emit = <K extends keyof LinkEvents>(type: K, value: LinkEvents[K]): void => { for (const listener of [...(listeners[type] ?? [])]) (listener as (value: LinkEvents[K]) => void)(value); };
  const open = async (templates: number | undefined = shared.get().revision): Promise<void> => {
    emit('open', { revision: 0, role: 'edit', looks: 0, ...(templates === undefined ? {} : { templates }) });
    await settle();
  };
  return {
    shared, link, asked, timers, state, emit, open,
    /** An app of before, that says nothing of templates. */
    openOlder: async (): Promise<void> => { emit('open', { revision: 0, role: 'edit', looks: 0 }); await settle(); },
    /** Somebody at home changed them; `tell`: the page hears it. */
    async atHome(ops: TemplateOp[], tell = true): Promise<void> {
      expect(shared.apply(ops, { away: false })).toEqual({ ok: true });
      if (tell) emit('templates', { revision: shared.get().revision });
      await settle();
    },
    /** How many listen to the way to the hub. */
    heardBy: () => Object.values(listeners).reduce((sum, all) => sum + all.size, 0),
  };
}

const quiet: (() => void)[] = [];
afterEach(() => { for (const stop of quiet.splice(0)) stop(); });

describe.each([
  ['on the hub', 'house', async (): Promise<[TemplateLibrary, () => void]> => {
    const house = hub();
    quiet.push(house.shared.subscribe((revision) => house.emit('templates', { revision })));
    const library = createServedTemplates(house.link, memory());
    await house.open();
    return [library, () => house.shared.pause()];
  }],
  ['in the browser', 'browser', async (): Promise<[TemplateLibrary, () => void]> => {
    const library = createLocalTemplates(memory());
    return [library, () => library.pause()];
  }],
  ['of the example house', 'demo', async (): Promise<[TemplateLibrary, () => void]> => {
    const library = createDemoTemplates();
    return [library, () => library.pause()];
  }],
] as const)('the templates %s', (_name, where, create) => {
  async function page() {
    const [library, pause] = await create();
    const heard = vi.fn();
    library.subscribe(heard);
    const change = async (...ops: TemplateOp[]) => { const result = await library.change(ops); await settle(); return result.ok ? 'ok' : result.error; };
    return { library, pause, heard, change, of: (id: string) => library.list().items.find((one) => one.id === id) };
  }

  test('begin with none, and say where they are', async () => {
    const { library } = await page();
    expect([library.list(), library.why(), library.where()]).toEqual([{ revision: 0, items: [], themes: {} }, null, where]);
    expect(library.writtenHere(A, text())).toBe(false);
  });

  test('a text is kept as one of the house, and told once; the same again is no news', async () => {
    const { library, heard, change } = await page();
    expect(await change({ save: { id: A, text: text() } })).toBe('ok');
    expect(library.list()).toEqual({ revision: 1, items: [entry(A)], themes: {} });
    expect(await change({ save: { id: A, text: text() } })).toBe('ok');
    expect(heard).toHaveBeenCalledTimes(1);
    expect(library.writtenHere(A, text())).toBe(false);
  });

  test('a pasted text waits for a yes, and the yes is for the text that was seen', async () => {
    const { change, of } = await page();
    await change({ save: { id: A, text: text(), pasted: true } });
    expect(of(A)).toEqual(entry(A, { from: 'other', waiting: true }));
    expect(await change({ consent: { id: A, rev: 0 } })).toBe('bad');
    expect(await change({ consent: { id: A, rev: 1 } })).toBe('ok');
    expect(of(A)).toEqual(entry(A, { from: 'other', consent: 1 }));
    await change({ revoke: A });
    expect(of(A)).toEqual(entry(A, { from: 'other', waiting: true }));
  });

  test('what was thrown away comes back as it was, unless its yes was taken back since', async () => {
    const { library, change, of } = await page();
    await change({ save: { id: A, text: text(), pasted: true } });
    await change({ consent: { id: A, rev: 1 } });
    await change({ remove: A });
    expect(library.list().items).toEqual([]);
    await change({ restore: { id: A, text: text() } });
    expect(of(A)).toEqual(entry(A, { from: 'other', consent: 1 }));
    await change({ remove: A });
    await change({ save: { id: A, text: text('Rond'), pasted: true } });
    const before = library.list();
    // that one waits already: only what can come back is another one
    await change({ revoke: A });
    expect(library.list()).toEqual(before);
    await change({ remove: A });
    await change({ restore: { id: A, text: text() } });
    expect(of(A)).toEqual(entry(A, { from: 'other', waiting: true }));
    // a text nobody remembers is of somebody else
    await change({ restore: { id: B, text: text() } });
    expect(of(B)).toMatchObject({ from: 'other', waiting: true });
  });

  test('a change is done whole or not at all, and says why not', async () => {
    const { library, heard, change } = await page();
    await change({ save: { id: A, text: text() } });
    const before = library.list();
    const more: TemplateOp = { save: { id: B, text: text() } };
    expect(await change(more, { consent: { id: C, rev: 1 } })).toBe('bad');
    expect(await change(more, { save: { id: 'widget:ring', text: text() } })).toBe('bad');
    expect(await change(more, { save: { id: C, text: text().padEnd(17 * 1024) } })).toBe('too-big');
    expect(await change(...Array.from({ length: 50 }, (_, at): TemplateOp => ({ save: { id: idOf(at), text: text() } })))).toBe('full');
    expect(await change(...Array.from({ length: 34 }, (_, at): TemplateOp => ({ save: { id: idOf(at), text: text().padEnd(16_000) } })))).toBe('too-big');
    expect(library.list()).toEqual(before);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  test('changes that are asked for at once are done one after the other', async () => {
    const { library } = await page();
    const done = await Promise.all([library.change([{ save: { id: A, text: text() } }]), library.change([{ save: { id: A, text: text('Rond') } }]), library.change([{ save: { id: B, text: text() } }])]);
    expect(done).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(library.list()).toEqual({ revision: 3, items: [entry(A, { text: text('Rond'), rev: 2 }), entry(B, { rev: 3 })], themes: {} });
  });

  test('what a theme draws with them, and a theme that goes with what came along', async () => {
    const { library, change } = await page();
    await change({ save: { id: A, text: text() } }, { kinds: { theme: THEME, kinds: { light: A, sensor: false } } });
    expect(library.list().themes).toEqual({ [THEME]: { kinds: { light: A, sensor: false }, items: [], files: [] } });
    await change({ kinds: { theme: THEME, kinds: {} } });
    expect(library.list()).toMatchObject({ items: [{ id: A }], themes: {} });
  });

  test('the rescue stops all of them until they are put on again', async () => {
    const { library, pause, heard, change } = await page();
    await change({ save: { id: A, text: text() } });
    pause();
    await settle();
    expect(library.list()).toMatchObject({ paused: true, items: [entry(A)] });
    expect(heard).toHaveBeenCalledTimes(2);
    expect(await change({ resume: true })).toBe('ok');
    expect(library.list()).toEqual({ revision: 3, items: [entry(A)], themes: {} });
  });

  test('the rescue of a house without templates stops nothing: the first one made after it works', async () => {
    const { library, pause, heard, change } = await page();
    pause();
    await settle();
    expect([library.list(), heard.mock.calls.length]).toEqual([{ revision: 0, items: [], themes: {} }, 0]);
    expect(await change({ save: { id: A, text: text() } })).toBe('ok');
    expect(library.list()).toEqual({ revision: 1, items: [entry(A)], themes: {} });
  });

  test('who no longer listens hears nothing', async () => {
    const [library] = await create();
    const heard = vi.fn();
    library.subscribe(heard)();
    await library.change([{ save: { id: A, text: text() } }]);
    expect(heard).not.toHaveBeenCalled();
    library.stop?.();
  });
});

describe('the example house', () => {
  test('begins with a copy when it is given one, and what is there stays as it is', async () => {
    const real = createLocalTemplates(memory());
    await real.change([{ save: { id: A, text: text() } }]);
    const before = real.list();
    const demo = createDemoTemplates(before);
    expect(demo.list()).toEqual(before);
    await demo.change([{ remove: A }, { save: { id: B, text: text() } }]);
    expect(demo.list().items.map(({ id }) => id)).toEqual([B]);
    expect(real.list()).toBe(before);
    expect(createDemoTemplates().list().items).toEqual([]);
  });
});

describe('on the hub', () => {
  async function page(away = false, kept: Record<string, string> = {}) {
    const house = hub(away);
    const storage = memory(kept);
    const library = createServedTemplates(house.link, storage, { away });
    const heard = vi.fn();
    library.subscribe(heard);
    return { ...house, storage, library, heard };
  }
  const names = ({ library }: { library: TemplateLibrary }): string[] => library.list().items.map((one) => /name="([^"]*)"/.exec(one.text)![1]!);

  test('they are read when the way is there, and when the hub has another number', async () => {
    const h = await page();
    await h.atHome([{ save: { id: A, text: text('Een') } }], false);
    expect([h.library.why(), h.asked]).toEqual(['wait', []]);
    await h.open();
    expect([h.library.why(), names(h), h.asked.length]).toEqual([null, ['Een'], 1]);
    // the same number again is no reason
    await h.open();
    h.emit('templates', { revision: 1 });
    await settle();
    expect(h.asked).toHaveLength(1);
    await h.atHome([{ save: { id: A, text: text('Twee') } }]);
    expect([names(h), h.asked.length, h.heard.mock.calls.length]).toEqual([['Twee'], 2, 2]);
    // what was missed while the way was gone comes when it is back
    h.emit('lost', null);
    await h.atHome([{ save: { id: A, text: text('Drie') } }], false);
    expect([names(h), h.library.why()]).toEqual([['Twee'], null]);
    await h.open();
    expect(names(h)).toEqual(['Drie']);
  });

  test('an empty house is known too, once the hub said so', async () => {
    const h = await page();
    await h.open(0);
    expect([h.library.why(), h.library.list(), h.heard.mock.calls.length]).toEqual([null, { revision: 0, items: [], themes: {} }, 1]);
  });

  test('news that comes while they are read, reads them once more', async () => {
    const h = await page();
    h.state.held = [];
    const opened = h.open(1);
    await settle();
    for (const name of ['Een', 'Twee', 'Drie']) await h.atHome([{ save: { id: A, text: text(name) } }]);
    const held = h.state.held.splice(0);
    h.state.held = null;
    for (const go of held) go();
    await opened;
    await settle();
    expect([names(h), h.asked]).toEqual([['Drie'], ['GET api/templates', 'GET api/templates']]);
  });

  test('a read that failed is tried again a while later, as long as the way is there', async () => {
    const h = await page();
    await h.atHome([{ save: { id: A, text: text('Een') } }], false);
    h.state.instead.push(new RequestError(503, { error: 'busy' }), new TypeError('Failed to fetch'));
    await h.open();
    for (let n = 0; n < 2; n += 1) {
      expect([h.library.why(), [...h.timers.values()].map(({ ms }) => ms)]).toEqual(['wait', [TEMPLATES_AGAIN_MS]]);
      const [handle, timer] = [...h.timers][0]!;
      h.timers.delete(handle);
      timer.fn();
      await settle();
    }
    expect([h.library.why(), names(h), h.timers.size]).toEqual([null, ['Een'], 0]);
    h.state.instead.push(new TypeError('Failed to fetch'));
    await h.atHome([{ remove: A }]);
    expect(h.timers.size).toBe(1);
    h.emit('lost', null);
    expect(h.timers.size).toBe(0);
    // the way goes while they are read: it reads again when that is back, and not before
    await h.open();
    h.state.held = [];
    h.state.instead.push('lost');
    await h.atHome([{ save: { id: A, text: text('Twee') } }]);
    h.emit('lost', null);
    h.state.held.shift()!();
    h.state.held = null;
    await settle();
    expect([names(h), h.timers.size]).toEqual([[], 0]);
    await h.open();
    expect(names(h)).toEqual(['Twee']);
  });

  test('a change is shown only when the hub answered, and the next one waits for it', async () => {
    const h = await page();
    await h.open();
    h.state.held = [];
    const first = h.library.change([{ save: { id: A, text: text('Een') } }]);
    const second = h.library.change([{ save: { id: A, text: text('Twee') } }]);
    await settle();
    expect([names(h), h.asked.filter((one) => one.startsWith('POST')).length]).toEqual([[], 1]);
    h.state.held.shift()!();
    expect(await first).toEqual({ ok: true });
    expect(names(h)).toEqual(['Een']);
    await settle();
    h.state.held.shift()!();
    expect(await second).toEqual({ ok: true });
    expect(names(h)).toEqual(['Twee']);
  });

  test('an answer that got lost: they are read anew, and nothing is sent a second time', async () => {
    const h = await page();
    await h.open();
    h.state.instead.push('lost');
    expect(await h.library.change([{ save: { id: A, text: text('Een') } }])).toEqual({ ok: false, error: 'unreachable' });
    await settle();
    expect(h.asked).toEqual(['GET api/templates', 'POST api/templates', 'GET api/templates']);
    expect(names(h)).toEqual(['Een']);
    expect(h.shared.get().revision).toBe(1);
  });

  test('an app that began anew with less: what it has now is what there is, whatever the one before still answers', async () => {
    const h = await page();
    for (const name of ['Een', 'Twee', 'Drie']) await h.atHome([{ save: { id: A, text: text(name) } }], false);
    await h.open();
    // still on its way from the app of before
    h.state.held = [];
    h.emit('templates', { revision: 4 });
    await settle();
    const [old] = h.state.held;
    h.state.held = null;
    const fresh = hub();
    await fresh.atHome([{ save: { id: B, text: text('Nieuw') } }], false);
    h.link.request = async (method, path, body) => fresh.link.request(method, path, body);
    await h.open(1);
    old!();
    await settle();
    expect([names(h), h.library.list().revision]).toEqual([['Nieuw'], 1]);
    expect(await h.library.change([{ save: { id: B, text: text('Weer') } }])).toEqual({ ok: true });
    expect(names(h)).toEqual(['Weer']);
  });

  test('why they cannot be used: not heard yet, an app of before, or no longer of this house', async () => {
    const h = await page();
    expect(h.library.why()).toBe('wait');
    await h.openOlder();
    expect([h.library.why(), h.asked]).toEqual(['update', []]);
    expect(await h.library.change([{ remove: A }])).toEqual({ ok: false, error: 'bad' });
    expect(h.asked).toEqual([]);
    // the owner updated the app
    await h.atHome([{ save: { id: A, text: text('Een') } }], false);
    await h.open();
    expect([h.library.why(), names(h)]).toEqual([null, ['Een']]);
    await h.openOlder();
    expect([h.library.why(), names(h)]).toEqual(['update', []]);
    await h.open();
    h.emit('unpaired', null);
    expect([h.library.why(), names(h)]).toEqual(['none', []]);
    expect(await h.library.change([{ remove: A }])).toEqual({ ok: false, error: 'role' });
    expect(h.shared.get().items).toHaveLength(1);
    // paired again on the same page
    await h.open();
    expect([h.library.why(), names(h)]).toEqual([null, ['Een']]);
  });

  test('why a change was refused, as the hub says it', async () => {
    const h = await page();
    await h.open();
    const no = (status: number, error: string): RequestError => new RequestError(status, { error });
    for (const [error, why] of [
      [no(403, 'use-only'), 'role'], [no(403, 'at-home'), 'at-home'], [no(403, 'full'), 'full'], [no(401, 'not-paired'), 'role'], [no(412, 'format'), 'role'], [no(400, 'bad'), 'bad'], [no(413, 'too-big'), 'too-big'],
      [no(404, 'not-found'), 'bad'], [no(503, 'busy'), 'busy'], [no(503, 'unreachable'), 'unreachable'], [no(502, 'x'), 'unreachable'], [new RequestError(500, null), 'unreachable'], [new TypeError('Failed to fetch'), 'unreachable'],
    ] as const) {
      h.state.instead.push(error);
      expect([error.message, await h.library.change([{ remove: A }])]).toEqual([error.message, { ok: false, error: why }]);
      await settle();
    }
    expect(h.heard).toHaveBeenCalledTimes(1);
  });

  test('after it is stopped it asks and hears nothing more', async () => {
    const h = await page();
    await h.open();
    h.library.stop!();
    await h.atHome([{ save: { id: A, text: text() } }]);
    await h.open();
    expect([h.asked.length, h.library.list().items]).toEqual([1, []]);
    // nor what was on its way
    const late = await page();
    late.state.held = [];
    const opened = late.open(1);
    await settle();
    late.library.stop!();
    late.state.held.shift()!();
    await opened;
    expect([late.library.why(), late.heard.mock.calls.length, late.heardBy()]).toEqual(['wait', 0, 0]);
  });

  describe('through the door', () => {
    const KEY = 'dashboard.templates.written';

    test('what this device kept works here while it waits for a yes, until somebody else changes it', async () => {
      const h = await page(true);
      await h.open();
      expect(h.library.where()).toBe('away');
      await h.library.change([{ save: { id: A, text: text('Een') } }, { save: { id: B, text: text('Geplakt'), pasted: true } }]);
      expect(h.library.list().items).toMatchObject([{ from: 'other', waiting: true }, { from: 'other', waiting: true }]);
      expect([h.library.writtenHere(A, text('Een')), h.library.writtenHere(A, text('Twee')), h.library.writtenHere(B, text('Geplakt')), h.library.writtenHere(C, text('Een'))]).toEqual([true, false, true, false]);
      expect(writtenTemplate(h.storage, A, text('Een'))).toBe(true);
      // another page of this browser knows it too
      expect(createServedTemplates(h.link, h.storage, { away: true }).writtenHere(A, text('Een'))).toBe(true);
      await h.library.change([{ save: { id: A, text: text('Twee') } }]);
      expect([h.library.writtenHere(A, text('Een')), h.library.writtenHere(A, text('Twee'))]).toEqual([false, true]);
      // another phone changes it, and changes it back: that is theirs
      h.shared.apply([{ save: { id: A, text: text('Anders') } }], { away: true });
      await h.atHome([{ remove: B }]);
      expect([h.library.writtenHere(A, text('Anders')), h.library.writtenHere(A, text('Twee')), h.library.writtenHere(B, text('Geplakt'))]).toEqual([false, false, false]);
      h.shared.apply([{ save: { id: A, text: text('Twee') } }], { away: true });
      h.emit('templates', { revision: h.shared.get().revision });
      await settle();
      expect(names(h)).toEqual(['Twee']);
      expect(h.library.writtenHere(A, text('Twee'))).toBe(false);
      expect(h.storage.values.has(KEY)).toBe(false);
    });

    test('also when the answer got lost and the hub did it; not when the hub refused', async () => {
      const h = await page(true);
      await h.open();
      h.state.instead.push('lost');
      expect(await h.library.change([{ save: { id: A, text: text('Een') } }])).toEqual({ ok: false, error: 'unreachable' });
      await settle();
      expect(h.library.writtenHere(A, text('Een'))).toBe(true);
      h.state.instead.push(new RequestError(503, { error: 'busy' }));
      expect(await h.library.change([{ save: { id: A, text: text('Twee') } }])).toEqual({ ok: false, error: 'busy' });
      expect(h.library.writtenHere(A, text('Een'))).toBe(true);
      // somebody else has the same idea
      h.shared.apply([{ save: { id: A, text: text('Twee') } }], { away: true });
      h.emit('templates', { revision: h.shared.get().revision });
      await settle();
      expect([names(h), h.library.writtenHere(A, text('Twee'))]).toEqual([['Twee'], false]);
    });

    test('taking a change back works here for a text of this device or of the house, never for one of somebody else', async () => {
      const h = await page(true);
      await h.atHome([{ save: { id: A, text: text('Huis') } }, { save: { id: B, text: text('Vreemd'), pasted: true } }], false);
      await h.open();
      await h.library.change([{ save: { id: A, text: text('Een') } }]);
      await h.library.change([{ save: { id: A, text: text('Twee') } }]);
      for (const name of ['Een', 'Huis']) {
        await h.library.change([{ restore: { id: A, text: text(name) } }]);
        expect([h.library.list().items[0]!.waiting, h.library.writtenHere(A, text(name))]).toEqual([true, true]);
      }
      await h.library.change([{ remove: B }]);
      await h.library.change([{ restore: { id: B, text: text('Vreemd') } }]);
      expect(h.library.list().items[1]).toMatchObject({ id: B, waiting: true });
      expect(h.library.writtenHere(B, text('Vreemd'))).toBe(false);
      // thrown away and back: it is still of this device
      await h.library.change([{ save: { id: C, text: text('Eigen') } }]);
      await h.library.change([{ remove: C }]);
      expect(h.library.writtenHere(C, text('Eigen'))).toBe(false);
      await h.library.change([{ restore: { id: C, text: text('Eigen') } }]);
      expect(h.library.writtenHere(C, text('Eigen'))).toBe(true);
    });

    test('a package that somebody allowed here works here while it waits, also after it went and came back; without that word it does not', async () => {
      const h = await page(true);
      await h.open();
      const parts = { theme: THEME, items: [{ id: A, text: text('Ring') }, { id: B, text: text('Knop') }], kinds: { light: A }, files: [] };
      const here = (): boolean[] => parts.items.map(({ id, text: own }) => h.library.writtenHere(id, own));
      await h.library.change([{ takeIn: { ...parts, allow: true } }]);
      expect([h.library.list().items.map(({ waiting }) => waiting), here()]).toEqual([[true, true], [true, true]]);
      await h.library.change([{ dropPackage: THEME }]);
      expect([h.library.list().items, here()]).toEqual([[], [false, false]]);
      await h.library.change([{ restorePackage: parts }]);
      expect([h.library.list().items.map(({ waiting }) => waiting), here()]).toEqual([[true, true], [true, true]]);
      // a yes of which the answer got lost says nothing for the same package without one
      await h.library.change([{ dropPackage: THEME }]);
      h.state.instead.push(new TypeError('Failed to fetch'));
      expect(await h.library.change([{ takeIn: { ...parts, allow: true } }])).toEqual({ ok: false, error: 'unreachable' });
      await h.library.change([{ takeIn: { ...parts, allow: false } }]);
      expect([h.library.list().items.length, here()]).toEqual([2, [false, false]]);
    });

    test('it is forgotten when the pairing ends, on the hub or here', async () => {
      for (const by of ['hub', 'here']) {
        const h = await page(true);
        await h.open();
        const library = h.library as ReturnType<typeof createServedTemplates>;
        await library.change([{ save: { id: A, text: text() } }]);
        expect(library.writtenHere(A, text())).toBe(true);
        if (by === 'hub') h.emit('unpaired', null);
        else library.forget();
        expect([library.writtenHere(A, text()), h.storage.values.has(KEY), library.why()]).toEqual([false, false, 'none']);
      }
    });

    test('what is kept here of a house that is not this one goes, and a browser that keeps nothing still knows it on this page', async () => {
      const storage = memory();
      noteWrittenTemplate(storage, C, text('Ander huis'), true);
      const h = await page(true, Object.fromEntries(storage.values));
      await h.open();
      expect(h.storage.values.has(KEY)).toBe(false);
      h.storage.setItem = () => { throw new Error('No room'); };
      await h.library.change([{ save: { id: A, text: text('Een') } }]);
      await h.atHome([{ save: { id: B, text: text() } }]);
      expect([h.library.writtenHere(A, text('Een')), writtenTemplate(h.storage, A, text('Een'))]).toEqual([true, false]);
    });

    describe('in two windows of one browser', () => {
      /** Both on one storage, each reading and changing on its own; `noted`: the word this window gets when the other one wrote in it. */
      async function windows() {
        const h = await page(true);
        const words = new Set<(event: StorageEvent) => void>();
        const target = { addEventListener: (_type: string, run: unknown) => { words.add(run as never); }, removeEventListener: (_type: string, run: unknown) => { words.delete(run as never); } };
        const mine = createServedTemplates(h.link, h.storage, { away: true, target: target as never });
        const theirs = createServedTemplates(h.link, h.storage, { away: true });
        h.library.stop!();
        const heard = vi.fn();
        mine.subscribe(heard);
        await h.open();
        heard.mockClear();
        const save = (from: TemplateLibrary, name: string) => from.change([{ save: { id: A, text: text(name) } }]);
        return { ...h, mine, theirs, heard, save, words, noted: (key: string | null = KEY) => { for (const run of words) run({ key } as StorageEvent); } };
      }

      test('an answer from before the other one wrote something leaves the note of that', async () => {
        const w = await windows();
        await w.save(w.theirs, 'Een');
        w.state.held = [];
        w.emit('templates', { revision: 1 });
        await settle();
        const [late] = w.state.held;
        w.state.held = null;
        await w.save(w.theirs, 'Twee');
        late!();
        await settle();
        expect([writtenTemplate(w.storage, A, text('Twee')), w.theirs.writtenHere(A, text('Twee'))]).toEqual([true, true]);
        // and this window asks again, so it has the same
        expect([names({ library: w.mine }), w.mine.writtenHere(A, text('Twee'))]).toEqual([['Twee'], true]);
        const asked = w.asked.length;
        await settle();
        expect(w.asked.length).toBe(asked);
      });

      test('what was written last is what stays noted, whichever answer comes first', async () => {
        for (const first of [0, 1]) {
          const w = await windows();
          w.state.held = [];
          const done = [w.save(w.theirs, 'Een'), w.save(w.mine, 'Twee')];
          await settle();
          const answers = w.state.held;
          w.state.held = null;
          answers[first]!();
          await settle();
          answers[1 - first]!();
          await Promise.all(done);
          await settle();
          expect([first, writtenTemplate(w.storage, A, text('Twee')), w.mine.writtenHere(A, text('Twee'))]).toEqual([first, true, true]);
        }
      });

      test('what the other one notes after it was read here works here at once', async () => {
        const w = await windows();
        w.state.held = [];
        const done = w.save(w.theirs, 'Een');
        await settle();
        const [answer] = w.state.held;
        w.state.held = null;
        // read here before the window that wrote it knows that it is kept
        w.emit('templates', { revision: 1 });
        await settle();
        answer!();
        await done;
        w.storage.values.set(KEY, JSON.stringify({ [A]: text('Een'), [B]: text('Een') }));
        const kept = w.storage.values.get(KEY);
        w.heard.mockClear();
        for (const key of ['dashboard.templates', KEY, KEY]) w.noted(key);
        expect([w.mine.writtenHere(A, text('Een')), w.heard.mock.calls.length, w.storage.values.get(KEY)]).toEqual([true, 1, kept]);
        // a note of another text says nothing of this one
        await w.atHome([{ save: { id: A, text: text('Anders') } }]);
        w.storage.values.set(KEY, JSON.stringify({ [A]: text('Een') }));
        w.noted(null);
        expect(w.mine.writtenHere(A, text('Anders'))).toBe(false);
        w.mine.stop();
        expect(w.words.size).toBe(0);
      });
    });

    test('at home nothing is noted: what is kept there is of the house, or waits for everybody', async () => {
      const h = await page();
      await h.open();
      await h.library.change([{ save: { id: A, text: text(), pasted: true } }]);
      expect([h.library.writtenHere(A, text()), h.storage.values.size]).toEqual([false, 0]);
    });
  });
});
