import { createHash, randomBytes } from 'node:crypto';
import { expect, test, vi } from 'vitest';
import { createDocuments } from '../../src/home-server/documents';
import { createDoor } from '../../src/home-server/door';
import { createPairing } from '../../src/home-server/pairing';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { createSharedTemplates } from '../../src/home-server/shared-templates';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import { createLooksStore, emptyStoredLooks } from '../../src/storage/looks-store';
import type { HubLayout } from '../../src/layout/types';
import { createLocalTemplates } from '../../src/storage/templates-store';
import { STORAGE_KEY } from '../../src/storage/local-store';
import { SHARED_FORMAT } from '../../src/sync/protocol';
import { usedByTiles, works } from '../../src/templates/library';
import type { TemplateOp, TemplatesDoc } from '../../src/templates/types';
import { looksFromStore, looksToStore } from '../../src/theme/full-themes';
import type { LookOp } from '../../src/theme/look-ops';
import { lookMark } from '../../src/theme/look-mark';
import type { ThemeFile } from '../../src/theme/look';
import { parseThemeFile, written } from '../../src/theme/theme-file';
import { hubLayout, overview, ownSection, sensorTile } from '../helpers/layout';
import { plainTheme } from '../helpers/style-packs';
import { templateShelves } from '../helpers/template-shelves';

// A package of somebody else in the house: what the hub does with it for all pages, at home, through the door, for a page of
// before, and in a browser that has only a key. There is no way in which one of its templates is drawn on a screen of the
// house without a yes at home to that very text.

const [A, B, C] = ['a', 'b', 'c'].map((letter) => `tpl-${letter.repeat(16)}`) as [string, string, string];
const text = (name: string, inside = '<name/>'): string => `<template name="${name}" for="any"><face size="small">${inside}</face></template>`;
const first = written(plainTheme({ css: { version: 2, text: '::part(tile) { border-radius: 4px; }' }, values: { both: { 'tile-bg': '#223344' }, dark: { 'c-primary': '#a0c0ff' } } } as Partial<ThemeFile>));
const second: ThemeFile = { ...first, values: { both: { 'tile-bg': '#443322' } } };
const THEME = first.id;
const HUB = '0123456789abcdef01234567';
/** A dashboard with a tile for each of these templates. */
const layoutWith = (used: string[]): HubLayout => hubLayout([overview([ownSection('own:1', used.map((use, at) => sensorTile(`t-${at}`, `d${at}`, 'measure_temperature', { template: { use } })))])]);
type Parts = Omit<Extract<TemplateOp, { takeIn: unknown }>['takeIn'], 'allow'>;
const one: Parts = { theme: THEME, items: [{ id: A, text: text('Ring') }, { id: B, text: text('Knop') }], kinds: { light: A, any: B }, files: ['foto'], look: lookMark(first) };
const two: Parts = { theme: THEME, items: [{ id: A, text: text('Ring', '<value/>') }, { id: C, text: text('Nieuw') }], kinds: { light: C }, files: ['zon'], look: lookMark(second) };
const takeIn = (parts: Parts, allow = true): TemplateOp => ({ takeIn: { ...parts, allow } });
const restore = ({ look: _mark, ...parts }: Parts): TemplateOp => ({ restorePackage: parts });
/** As a page sends a theme that was taken in. */
const looksOf = ({ css, ...file }: ThemeFile): LookOp[] => [{ save: file }, { css: { id: file.id, text: css?.text ?? null, from: 'other', ...(css ? { version: css.version } : {}) } }];

/** A house whose settings outlive a restart of the app. `used`: what the tiles have themselves. */
function house(used: string[] = []) {
  const shelves = templateShelves();
  let kept: ReturnType<typeof looksToStore> | null = null;
  const pairing = createPairing({
    load: () => [], save: () => {}, now: () => 1_000_000, token: () => randomBytes(32).toString('base64url'),
    code: () => '123456', awayCode: () => '10000000', fingerprint: (token) => createHash('sha256').update(token).digest('hex'),
  });
  function start() {
    const looks = createSharedLooks({
      load: () => (kept ? looksFromStore(kept.doc, kept.full, kept.css, kept.takenIn, kept.live) : undefined),
      save: (doc) => { kept = JSON.parse(JSON.stringify(looksToStore(doc))) as typeof kept; },
    });
    const layouts = createSharedLayouts({ load: () => ({ layouts: { [HUB]: layoutWith(used) } }), save: () => {} });
    const widgets = createSharedWidgets({ load: () => undefined, save: () => {} });
    const templates = createSharedTemplates({
      library: shelves.library, chosen: shelves.chosen, themes: () => looks.get().themes.map(({ id }) => id),
      lookOf: (theme) => { const file = looks.get().themes.find(({ id }) => id === theme); return file ? lookMark(file) : null; },
      used: () => usedByTiles(Object.values(layouts.get().layouts)),
    });
    const documents = createDocuments({ layouts, looks, widgets, templates });
    const door = createDoor({ pairing, documents, now: () => 1_000_000, boot: 'b-1' });
    const seen = (): TemplatesDoc => documents.templates()!;
    return {
      documents, templates, seen,
      home: (...ops: TemplateOp[]) => documents.templatesOps('edit', ops),
      look: (file: ThemeFile) => documents.looksOps('edit', looksOf(file)),
      working: () => seen().items.filter(works).map(({ id, text }) => `${id.slice(4, 5)} ${text.includes('<value/>') ? 'new' : 'old'}`),
      phone() {
        const made = pairing.redeemAway(pairing.openAwayCode('edit').code, 'Telefoon');
        if (!made.ok) throw new Error('not paired');
        const ask = (call: string, body: Record<string, unknown>) => door.handle({ call, token: made.token, format: SHARED_FORMAT, ...body });
        return { change: (...ops: TemplateOp[]) => ask('templates-ops', { ops }), look: (file: ThemeFile) => ask('looks-ops', { ops: looksOf(file) }) };
      },
    };
  }
  return { ...shelves, start };
}

test('the mark of a theme is the same on a page and wherever it is kept, and another one for every other version', () => {
  const file = parseThemeFile(JSON.parse(JSON.stringify(first)));
  if (!file.ok) throw new Error(file.reason);
  const app = house().start();
  app.look(file.file);
  expect(app.documents.looks().themes.map(lookMark)).toEqual([lookMark(first)]);
  expect(lookMark({ ...first, app: '1.9.9', values: { dark: first.values!.dark!, both: first.values!.both! } })).toBe(lookMark(first));
  const others = [second, { ...first, name: 'Anders' }, { ...first, seed: '#112233' }, { ...first, knobs: { corners: 'round' } as never }, { ...first, css: { version: 2, text: `${first.css!.text} ` } }, { ...first, css: { ...first.css!, version: 1 } }, plainTheme()];
  // a theme without anything of its own is the same in every form
  expect(lookMark({ ...plainTheme(), format: 2, css: { version: 2, text: ' ' } })).toBe(lookMark(plainTheme()));
  expect(new Set([first, ...others].map(lookMark)).size).toBe(others.length + 1);
  for (const one of others) expect(lookMark(one)).toMatch(/^[0-9a-f]{8}$/);
});

test('a package that comes in works on every screen as soon as its theme is there; the next version not a moment before', () => {
  const { start } = house();
  let app = start();
  expect(app.home(takeIn(one))).not.toHaveProperty('error');
  app = start();
  app.look(first);
  expect(app.working()).toEqual(['a old', 'b old']);
  app.home(takeIn(two));
  // with the theme before, also when somebody changes something else, and after a restart
  app.documents.looksOps('edit', [{ house: { theme: THEME } }]);
  expect(app.working()).toEqual(['a old', 'b old']);
  app = start();
  expect([app.working(), app.seen().themes[THEME]!.kinds]).toEqual([['a old', 'b old'], one.kinds]);
  const heard = vi.fn();
  app.templates.subscribe(heard);
  app.look(second);
  expect(app.working()).toEqual(['a new', 'b old', 'c old']);
  expect(app.seen().themes[THEME]).toEqual({ kinds: two.kinds, items: [A, C, B], files: ['zon', 'foto'] });
  expect(heard).toHaveBeenCalledOnce();
  const last = app.seen();
  expect(start().seen()).toEqual(last);
});

test('through the door nothing works without a yes at home, whatever is sent and in whatever order', async () => {
  const tries: TemplateOp[][] = [
    [takeIn(one)], [takeIn(one), restore(one)], [takeIn(one), { dropPackage: THEME }, restore(one)], [restore(one)], [takeIn(one, false), takeIn(one)],
    [{ save: { id: A, text: one.items[0]!.text } }, { kinds: { theme: THEME, kinds: { light: A } } }],
  ];
  for (const ops of tries) {
    const app = house().start();
    const phone = app.phone();
    for (const op of ops) await phone.change(op);
    await phone.look(first);
    expect([JSON.stringify(ops.map((op) => Object.keys(op)[0])), app.working()]).toEqual([JSON.stringify(ops.map((op) => Object.keys(op)[0])), []]);
    expect(app.seen().items.every(({ waiting, from }) => waiting === true && from === 'other')).toBe(true);
    expect(app.seen().items.length).toBeGreaterThan(0);
    // and at home all of it after one yes to what was seen
    app.home(...app.seen().items.map(({ id, rev }): TemplateOp => ({ consent: { id, rev } })));
    expect(app.working()).toHaveLength(app.seen().items.length);
  }
});

test('through the door a next version waits as well, and what went there comes back without its yes', async () => {
  const app = house().start();
  app.home(takeIn(one));
  app.look(first);
  const phone = app.phone();
  await phone.change(takeIn(two));
  expect(app.working()).toEqual(['a old', 'b old']);
  await phone.look(second);
  expect(app.working()).toEqual(['b old']);
  // the yes was to another text
  const { rev } = app.seen().items.find(({ id }) => id === A)!;
  expect(app.home({ consent: { id: A, rev: 1 } })).toEqual({ error: 'bad' });
  app.home({ consent: { id: A, rev } });
  expect(app.working()).toEqual(['a new', 'b old']);
  const gone = app.seen();
  await phone.change({ dropPackage: THEME });
  await phone.change(restore({ theme: THEME, items: gone.items.map(({ id, text }) => ({ id, text })), kinds: two.kinds, files: ['zon', 'foto'] }));
  expect([app.seen().items.length, app.working()]).toEqual([3, []]);
});

test('two pages at once: one after the other, and what the last one took in is what there is', () => {
  const app = house().start();
  app.home(takeIn(one));
  app.look(first);
  app.home(takeIn(two));
  app.home(takeIn({ ...two, items: [{ id: C, text: text('Van de ander') }], look: 'ffffffff' }));
  app.look(second);
  // the page that was last did not get as far as its theme
  expect(app.working()).toEqual(['a old', 'b old']);
});

test('a page of before throws the theme away: the rest goes too but for what a tile has, and comes back with its yes', () => {
  const app = house([B]).start();
  app.home(takeIn(one));
  app.look(first);
  const before = app.seen();
  app.documents.looksOps('edit', [{ remove: THEME }]);
  expect(app.seen()).toMatchObject({ items: [{ id: B }], themes: {} });
  // a page of this version says so as well, and that takes nothing more
  app.home({ dropPackage: THEME });
  app.home(restore({ ...one, items: [one.items[0]!] }));
  expect(app.working()).toEqual(['b old', 'a old']);
  expect(app.seen().themes).toEqual(before.themes);
});

test('an app of before that threw the theme away leaves all of it, and that does nothing until it comes in again or goes', () => {
  const { start, texts } = house();
  start().home(takeIn(one));
  // the theme is not there: what is read of it takes nothing away
  const before = texts();
  expect(start().seen().items).toHaveLength(2);
  expect(texts()).toEqual(before);
  const app = start();
  app.home(takeIn(two));
  app.look(second);
  expect(app.seen().items.map(({ id }) => id)).toEqual([A, B, C]);
  app.home({ dropPackage: THEME });
  expect(app.seen()).toMatchObject({ items: [], themes: {} });
});

test('a browser with only a key does the same', async () => {
  const values = new Map<string, string>([[STORAGE_KEY, JSON.stringify({ version: 3, layouts: { [HUB]: layoutWith([B]) } })]]);
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
  const look = (...themes: ThemeFile[]): void => { createLooksStore(storage).save({ ...emptyStoredLooks(), own: { themes, boards: {} } }); };
  const library = createLocalTemplates(storage);
  const working = (from = library): string[] => from.list().items.filter(works).map(({ id, text }) => `${id.slice(4, 5)} ${text.includes('<value/>') ? 'new' : 'old'}`);
  expect(await library.change([takeIn(one)])).toEqual({ ok: true });
  look(first);
  library.looksChanged();
  await library.change([takeIn(two)]);
  for (const page of [library, createLocalTemplates(storage)]) expect([working(page), page.list().themes[THEME]!.kinds]).toEqual([['a old', 'b old'], one.kinds]);
  look(second);
  library.looksChanged();
  for (const page of [library, createLocalTemplates(storage)]) expect(working(page)).toEqual(['a new', 'b old', 'c old']);
  const before = library.list();
  look();
  library.withoutTheme(THEME);
  expect(library.list()).toMatchObject({ items: [{ id: B }], themes: {} });
  const items = before.items.filter(({ id }) => id !== B).map(({ id, text }) => ({ id, text }));
  await library.change([restore({ theme: THEME, items, kinds: two.kinds, files: ['zon', 'foto'] })]);
  expect(working()).toEqual(['b old', 'a new', 'c old']);
  // another page of it remembers nothing, so there it comes back waiting
  await library.change([{ dropPackage: THEME }]);
  const other = createLocalTemplates(storage);
  await other.change([restore({ theme: THEME, items, kinds: two.kinds, files: ['zon', 'foto'] })]);
  expect(working(other)).toEqual(['b old']);
});
