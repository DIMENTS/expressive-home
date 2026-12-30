import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { createIncoming, type CameIn } from '../../../src/files/incoming';
import type { FilesNo } from '../../../src/files/types';
import { createTranslate } from '../../../src/i18n';
import { createLooksStore, emptyStoredLooks, type StoredLooks } from '../../../src/storage/looks-store';
import { createLocalTemplates } from '../../../src/storage/templates-store';
import { templatesBytes, works } from '../../../src/templates/library';
import { starterText } from '../../../src/templates/starters';
import type { TemplateOp, TemplatesDoc } from '../../../src/templates/types';
import type { LiveTheme } from '../../../src/theme/live-file';
import type { ThemeFile } from '../../../src/theme/look';
import { lookMark } from '../../../src/theme/look-mark';
import { themesBytes } from '../../../src/theme/looks-doc';
import type { StylePack } from '../../../src/theme/package-file';
import { planPack, type InPlan } from '../../../src/theme/package-in';
import { written } from '../../../src/theme/theme-file';
import type { PackAnswers, TakePackDeps, TakeResult } from '../../../src/ui/app/take-pack';
import { fakeDrawing } from '../../helpers/fake-drawing';
import { fakeFiles } from '../../helpers/files';
import { LIVE, lineOf, packOfTheme, plainTheme } from '../../helpers/style-packs';

// A package of somebody else comes in as a whole or not at all: its files, its templates and its theme, in that order, and
// whatever goes wrong on the way, the house is as it was.

/** What a page has loaded: another page has nothing of what the one before was busy with. */
let { packBefore, takePack } = {} as typeof import('../../../src/ui/app/take-pack');
async function newPage(): Promise<void> {
  vi.resetModules();
  ({ packBefore, takePack } = await import('../../../src/ui/app/take-pack'));
}
beforeEach(newPage);

const [A, B, C] = ['a', 'b', 'c'].map((letter) => `tpl-${letter.repeat(16)}`) as [string, string, string];
const THEME = plainTheme().id;
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const text = (name: string, inside = '<name/>'): string => `<template name="${name}" for="any"><face size="small">${inside}</face></template>`;
const image = (name: string): string => `<image src="asset:${name}"/>`;

function packed(files: Record<string, string>, templates: StylePack['templates'], theme: Partial<ThemeFile> = {}, live?: LiveTheme): StylePack {
  const names = Object.keys(files);
  const all = new Map(names.map((name) => [name, bytes(files[name]!)]));
  return packOfTheme(written({ ...plainTheme(), ...theme }), { ...(templates ? { templates } : {}), files: names.map((name) => lineOf(name, 'icon', all.get(name)!)), bytes: all, ...(live ? { live } : {}) });
}
const FIVE = { een: '1', twee: '2', drie: '3', vier: '4', vijf: '5' };
const first = packed({ zon: 'zon', maan: 'maan' }, { items: [{ id: A, text: text('Ring', image('zon')) }, { id: B, text: text('Knop') }], kinds: { light: A, any: B } }, { values: { both: { 'page-photo': 'asset:maan' } } } as never, LIVE);
const second = packed({ zon: 'zon', ster: 'ster' }, { items: [{ id: A, text: text('Ring', image('ster')) }, { id: C, text: text('Nieuw', image('zon')) }], kinds: { light: C } }, { values: { both: { 'page-photo': 'asset:ster' } } } as never);

/** What outlives a page: the storage of the browser, and the files. `used`: the theme that is shown. */
function house() {
  const values = new Map<string, string>();
  const files = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
  return { values, files, storage, slots: new Map<string, unknown>(), shown: { theme: null as string | null } };
}
type House = ReturnType<typeof house>;

/** A page of that house. `stop`: the step after which it is closed; `fail`: what goes wrong, each time it is asked. */
function page(at: House) {
  const said: string[] = [];
  const looks = createLooksStore(at.storage);
  const library = createLocalTemplates(at.storage);
  const state = {
    stop: null as string | null,
    fail: {} as { file?: Record<string, FilesNo>; templates?: (string | 'lost')[]; look?: (boolean | 'lost')[]; remove?: number; back?: number },
    reached: [] as (() => void)[],
  };
  const never = new Promise<never>(() => {});
  const step = async (what: string): Promise<void> => {
    if (state.stop === 'closed') await never;
    said.push(what);
    if (state.stop === what) { state.stop = 'closed'; await never; }
  };
  /** The files of a package in front of this house: one that is there already is that one, and another one gets another name. */
  function incoming(pack: StylePack) {
    const names = new Map<string, string>();
    const find = (name: string, body: string): string => {
      let free = name;
      for (let n = 2; at.files.has(free) && at.files.get(free) !== body; n += 1) free = `${name}-${n}`;
      return free;
    };
    const look = (): void => { for (const [name, body] of pack.bytes) names.set(name, find(name, new TextDecoder().decode(body))); };
    look();
    return {
      renamed: () => new Map([...names].filter(([asked, name]) => asked !== name)),
      accept: vi.fn(async (): Promise<CameIn> => {
        const [added, failed]: [string[], CameIn['failed']] = [[], []];
        for (const [name, body] of pack.bytes) {
          const no = state.fail.file?.[name];
          if (no) { failed.push({ name: names.get(name)!, no }); if (no === 'unreachable') break; continue; }
          names.set(name, find(name, new TextDecoder().decode(body)));
          if (at.files.has(names.get(name)!)) continue;
          at.files.set(names.get(name)!, new TextDecoder().decode(body));
          added.push(names.get(name)!);
        }
        await step('files');
        return { added, failed };
      }),
    };
  }
  const deps = (files: ReturnType<typeof incoming> | null, { own: was } = looks.load()): TakePackDeps => ({
    files,
    library: () => library.list(),
    async lookBack(theme) {
      if (state.fail.back) { state.fail.back -= 1; throw new Error('No way there'); }
      said.push('look back');
      const { own } = looks.load();
      const old = was.themes.find(({ id }) => id === theme);
      const { [theme]: _live, ...live } = own.live?.themes ?? {};
      const { [theme]: _from, ...from } = own.cssFrom ?? {};
      const [liveWas, fromWas] = [was.live?.themes?.[theme], was.cssFrom?.[theme]];
      const { live: _now, cssFrom: _css, ...rest } = own;
      const [lives, froms] = [{ ...live, ...(liveWas ? { [theme]: liveWas } : {}) }, { ...from, ...(fromWas ? { [theme]: fromWas } : {}) }];
      looks.save({ ...looks.load(), own: {
        ...rest, themes: [...own.themes.filter(({ id }) => id !== theme), ...(old ? [old] : [])],
        ...(Object.keys(lives).length > 0 ? { live: { themes: lives } } : {}), ...(Object.keys(froms).length > 0 ? { cssFrom: froms } : {}),
      } } as StoredLooks);
      library.looksChanged();
    },
    async removeFiles(names) {
      said.push(`remove ${names.join(' ')}`);
      if (state.fail.remove) { state.fail.remove -= 1; throw new Error('No way there'); }
      for (const name of names) at.files.delete(name);
    },
    async templates(ops) {
      const refusal = state.fail.templates?.shift();
      if (refusal && refusal !== 'lost') { said.push(`no ${Object.keys(ops[0]!)[0]}`); return { ok: false, error: refusal }; }
      const done = await library.change(ops);
      await step(ops.map((op) => Object.keys(op)[0]).join(' '));
      return refusal === 'lost' ? { ok: false, error: 'unreachable' } : done;
    },
    async look(file, live, css) {
      const answer = state.fail.look?.shift();
      if (answer === 'lost') throw new Error('No way there');
      if (answer === false) { said.push('no look'); return false; }
      expect(css).toBe('other');
      await step('before look');
      const stored = looks.load();
      const { [file.id]: _was, ...others } = stored.own.live?.themes ?? {};
      looks.save({ ...stored, own: { ...stored.own, themes: [...stored.own.themes.filter(({ id }) => id !== file.id), file], cssFrom: { [file.id]: 'other' }, ...(live ? { live: { themes: { ...others, [file.id]: live } } } : {}) } } as StoredLooks);
      await step('half look');
      library.looksChanged();
      await step('look');
      return true;
    },
    allowCss: (file, items) => { said.push(`allowCss ${file.id === THEME} ${items.length}`); },
    written: (items) => { said.push(`written ${items.map(({ id }) => id.slice(4, 5)).join('')}`); },
    slots: (theme, slots) => { said.push('slots'); at.slots.set(theme, slots); },
    use: (theme) => { said.push('use'); at.shown.theme = theme; },
    before: packBefore(library.list(), THEME),
    reached: () => new Promise((go) => { state.reached.push(go); }),
  });
  /** The plan as the window makes it, with the house as it is now. */
  function plan(pack: StylePack, files = incoming(pack)): InPlan {
    const doc = library.list();
    const { themes } = looks.load().own;
    return planPack(pack, {
      themes, themesBytes: themesBytes(themes), templates: doc.items, templatesBytes: templatesBytes(doc), packs: doc.themes, capabilities: new Set(), files: { free: 1e6, count: 100 },
      names: files.renamed(), colours: () => [], seed: '#0b57d0', language: 'nl', away: false,
    });
  }
  const yes: PackAnswers = { allow: true, allowCss: false, slots: {} };
  const take = (pack: StylePack, answers: Partial<PackAnswers> = {}): Promise<TakeResult> => {
    const files = incoming(pack);
    return takePack(plan(pack, files), { ...yes, ...answers }, deps(files));
  };
  /** What a tile of each kind is drawn with now, and what the theme shows. */
  const drawn = (doc: TemplatesDoc = library.list()): Record<string, string> => {
    const theme = looks.load().own.themes.find(({ id }) => id === at.shown.theme);
    const kinds = theme ? doc.themes[theme.id]?.kinds ?? {} : {};
    return { photo: String(theme?.values?.both?.['page-photo']), ...Object.fromEntries(Object.entries(kinds).map(([kind, use]) => [kind, doc.items.filter((one) => one.id === use && works(one)).map((one) => one.text).join('')])) };
  };
  return { said, state, library, looks, incoming, deps, plan, take, drawn, connect: () => { for (const go of state.reached.splice(0)) go(); } };
}
const settle = async (): Promise<void> => { for (let n = 0; n < 60; n += 1) await Promise.resolve(); };

/** All that the house keeps, without the number that goes up with every change. */
const kept = (at: House): unknown => {
  const { revision: _number, ...library } = createLocalTemplates(at.storage).list();
  const own = createLooksStore(at.storage).load().own;
  return structuredClone({ library, chosen: at.values.get('dashboard.looks.templates') ?? null, looks: { ...emptyStoredLooks().own, ...own }, files: Object.fromEntries(at.files), slots: Object.fromEntries(at.slots), shown: at.shown.theme });
};
const waits = (at: House): boolean => (at.values.get('dashboard.templates') ?? '').includes('"coming"');

describe('all of it', () => {
  test('the files first, then the templates, then the theme; only then the places, and it is used', async () => {
    const at = house();
    const { take, said, drawn } = page(at);
    expect(await take(first, { allowCss: true, slots: { lamp: { deviceId: 'd1' } } as never })).toEqual({ ok: true });
    expect(said).toEqual(['files', 'takeIn', 'before look', 'half look', 'look', 'allowCss true 2', 'written ab', 'slots', 'use']);
    expect(drawn()).toEqual({ photo: 'asset:maan', light: text('Ring', image('zon')), any: text('Knop') });
    expect(createLooksStore(at.storage).load().own.live?.themes?.[THEME]).toEqual(LIVE);
    expect(kept(at)).toMatchObject({ files: { zon: 'zon', maan: 'maan' }, library: { themes: { [THEME]: { items: [A, B], files: ['zon', 'maan'] } } } });
  });

  test('of one change with the mark of its own theme', async () => {
    const { take, library } = page(house());
    const change = vi.spyOn(library, 'change');
    await take(first);
    expect(change.mock.calls).toEqual([[[{ takeIn: { theme: THEME, items: first.templates!.items, kinds: first.templates!.kinds, files: ['zon', 'maan'], allow: true, look: lookMark(first.theme) } }]]]);
  });

  test('the places that were let go of are empty from then on, and those of a theme that never had any are not touched', async () => {
    const at = house();
    await page(at).take(first, { slots: { lamp: { deviceId: 'd1' } } });
    const again = page(at);
    expect(await again.take(first, { slots: {}, letGo: true })).toEqual({ ok: true });
    expect(at.slots.get(THEME)).toEqual({});
    expect(again.said.slice(-2)).toEqual(['slots', 'use']);
    const other = page(house());
    await other.take(first);
    expect(other.said).not.toContain('slots');
  });

  test('without a yes nothing works, and this device remembers nothing', async () => {
    const at = house();
    const { take, said, library } = page(at);
    expect(await take(first, { allow: false })).toEqual({ ok: true });
    expect(said).toEqual(['files', 'takeIn', 'before look', 'half look', 'look', 'use']);
    expect(library.list().items.map((one) => [works(one), one.consent])).toEqual([[false, undefined], [false, undefined]]);
    const css = page(house());
    await css.take(first, { allow: false, allowCss: true });
    expect(css.said).toContain('allowCss true 0');
    expect(css.said.some((what) => what.startsWith('written'))).toBe(false);
  });

  test('away from home there are no files, and a theme by itself asks nothing of the library', async () => {
    const at = house();
    const away = page(at);
    const plan = away.plan({ ...first, files: [], bytes: new Map() });
    expect(await takePack(plan, { allow: true, allowCss: false, slots: {} }, away.deps(null))).toEqual({ ok: true });
    expect(away.said.slice(0, 3)).toEqual(['takeIn', 'before look', 'half look']);
    const { take, said } = page(house());
    await take(packed({}, undefined, {}, LIVE));
    expect(said).toEqual(['files', 'before look', 'half look', 'look', 'written ', 'use'].filter((what) => what !== 'written '));
  });

  test('a file that got another name in the end has it everywhere', async () => {
    const at = house();
    at.files.set('zon', 'een andere zon');
    const { incoming, plan, deps, drawn, library } = page(at);
    const files = incoming(first);
    const made = plan(first, files);
    expect(made.files).toEqual(['zon-2', 'maan']);
    // since then somebody took both
    at.files.set('zon-2', 'nog een');
    at.files.set('maan', 'een andere maan');
    expect(await takePack(made, { allow: true, allowCss: false, slots: {} }, deps(files))).toEqual({ ok: true });
    expect(drawn()).toMatchObject({ photo: 'asset:maan-2', light: text('Ring', image('zon-3')) });
    expect(library.list().themes[THEME]!.files).toEqual(['zon-3', 'maan-2']);
  });

  test('a template of the app that came with another package and still waits works from the same yes on, and not when its theme never comes', async () => {
    const start = { id: 'tpl-start-ring', text: starterText('tpl-start-ring', createTranslate('en'))! };
    const pack = packed({}, { items: [], kinds: { climate: start.id } });
    for (const comes of [false, true]) {
      const at = house();
      await createLocalTemplates(at.storage).change([{ takeIn: { theme: 't-fedcba9876543210', items: [start], kinds: { climate: start.id }, files: [], allow: false } }]);
      const before = kept(at);
      const { take, state, library } = page(at);
      if (!comes) state.fail.look = [false];
      expect(await take(pack)).toMatchObject({ ok: comes });
      expect(library.list().items.map((one) => [one.id, works(one)])).toEqual([[start.id, comes]]);
      if (!comes) expect(kept(at)).toEqual(before);
    }
  });

  test('pressed twice it is done once', async () => {
    const { take, said, plan, incoming, deps } = page(house());
    const files = incoming(first);
    const made = plan(first, files);
    const answers = { allow: true, allowCss: false, slots: {} };
    const both = await Promise.all([takePack(made, answers, deps(files)), takePack(made, answers, deps(files)), take(first)]);
    expect(both).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(said.filter((what) => ['files', 'takeIn', 'look', 'use'].includes(what))).toEqual(['files', 'takeIn', 'look', 'use']);
  });
});

/** A house where the first version is, or nothing of it yet. */
const houses: [string, () => Promise<House>][] = [
  ['where nothing of it is', async () => { const at = house(); at.files.set('zon', 'zon'); await createLocalTemplates(at.storage).change([{ save: { id: 'tpl-dddddddddddddddd', text: text('Eigen') } }]); return at; }],
  ['that has the version before', async () => { const at = house(); await page(at).take(first, { slots: { lamp: { deviceId: 'd1' } } as never }); return at; }],
  ['that has its theme by itself', async () => { const at = house(); await page(at).take(packed({}, undefined)); return at; }],
  ['that has the version before without its yes', async () => { const at = house(); await page(at).take(first, { allow: false }); return at; }],
];

describe.each(houses)('what goes wrong leaves a house %s as it was', (_what, begin) => {
  test('a file that is refused for what it is', async () => {
    const at = await begin();
    const before = kept(at);
    const { take, state, said } = page(at);
    state.fail.file = { drie: 'kind' };
    expect(await take(packed(FIVE, second.templates))).toEqual({ ok: false, at: 'files', reason: 'kind' });
    expect(said).toEqual(['files', 'remove een twee vier vijf']);
    expect(kept(at)).toEqual(before);
  });

  test('the templates are refused', async () => {
    const at = await begin();
    const before = kept(at);
    const { take, state, said } = page(at);
    // only what was not there already goes out again
    const own = ['zon', 'ster'].filter((name) => !at.files.has(name));
    state.fail.templates = ['too-big'];
    expect(await take(second)).toEqual({ ok: false, at: 'templates', reason: 'too-big' });
    expect(said).toEqual(['files', 'no takeIn', `remove ${own.join(' ')}`]);
    expect(kept(at)).toEqual(before);
  });

  test('the theme is refused', async () => {
    for (const pack of [second, { ...second, theme: first.theme }]) {
      const at = await begin();
      const before = kept(at);
      const { take, state } = page(at);
      state.fail.look = [false];
      expect(await take(pack)).toEqual({ ok: false, at: 'look', reason: 'too-big' });
      expect(kept(at)).toEqual(before);
      expect(waits(at)).toBe(false);
    }
  });

  test('the way there is lost with the templates: what is owed goes as soon as there is a way again', async () => {
    for (const arrived of [true, false]) {
      const at = await begin();
      const before = kept(at);
      const { take, state, connect } = page(at);
      state.fail = { templates: [arrived ? 'lost' : 'unreachable', 'unreachable', 'busy'], remove: 2 };
      expect(await take(second)).toEqual({ ok: false, at: 'templates', reason: 'unreachable', left: true });
      for (let n = 0; n < 4; n += 1) {
        expect(kept(at)).not.toEqual(before);
        connect();
        await settle();
      }
      expect(kept(at)).toEqual(before);
      expect(waits(at)).toBe(false);
      // and nothing is asked any more
      expect(state.reached).toEqual([]);
    }
  });

  test('tried again while something is still owed: that is no longer taken away, and when it fails again it is as before the first time', async () => {
    for (const again of [true, false]) {
      const at = await begin();
      const before = kept(at);
      const { take, state, connect, drawn } = page(at);
      state.fail = { templates: ['lost', 'unreachable'], look: again ? [] : [false] };
      expect(await take(second)).toMatchObject({ ok: false, left: true });
      expect(await take(second)).toEqual(again ? { ok: true } : { ok: false, at: 'look', reason: 'too-big' });
      connect();
      await settle();
      if (again) expect(drawn()).toEqual({ photo: 'asset:ster', light: text('Nieuw', image('zon')) });
      else expect(kept(at)).toEqual(before);
    }
  });

  test('tried again without getting anywhere: what was owed of the first time still is', async () => {
    for (const no of ['unreachable', 'kind'] as const) {
      const at = await begin();
      const before = kept(at);
      const { take, state, connect } = page(at);
      state.fail = { templates: ['lost', 'unreachable'] };
      expect(await take(second)).toMatchObject({ ok: false, left: true });
      state.fail = { templates: ['unreachable'], file: { ster: no } };
      expect(await take({ ...second, bytes: new Map([['ster', bytes('een andere')]]) })).toMatchObject({ ok: false, at: 'files', reason: no, left: true });
      connect();
      await settle();
      expect(kept(at)).toEqual(before);
    }
    const at = await begin();
    const before = kept(at);
    const { take, state } = page(at);
    state.fail = { templates: ['lost', 'unreachable'] };
    await take(second);
    state.fail = { templates: ['full'] };
    expect(await take(second)).toEqual({ ok: false, at: 'templates', reason: 'full' });
    expect(kept(at)).toEqual(before);
  });

  test('tried again while something is just going out: first that goes, then all of it comes in', async () => {
    const at = await begin();
    const { incoming, plan, deps, state, connect, drawn } = page(at);
    state.fail = { templates: ['full'], remove: 1 };
    const files = incoming(second);
    const [made, answers] = [plan(second, files), { allow: true, allowCss: false, slots: {} }];
    let go = (): void => {};
    const removes = deps(files);
    const slow: TakePackDeps = { ...removes, async removeFiles(names) { if (!state.fail.remove) await new Promise<void>((open) => { go = open; }); await removes.removeFiles(names); } };
    expect(await takePack(made, answers, slow)).toMatchObject({ ok: false, left: true });
    connect();
    await settle();
    const again = takePack(made, answers, deps(files));
    await settle();
    go();
    expect(await again).toEqual({ ok: true });
    expect(at.files.get('ster')).toBe('ster');
    expect(drawn()).toMatchObject({ light: text('Nieuw', image('zon')) });
  });

  test('the way there is lost with the theme: that is asked until it is known', async () => {
    const at = await begin();
    const { take, state, connect, drawn } = page(at);
    state.fail.look = ['lost', 'lost'];
    let result: TakeResult | null = null;
    void take(second).then((answer) => { result = answer; });
    for (let n = 0; n < 2; n += 1) {
      await settle();
      expect(result).toBeNull();
      connect();
    }
    await vi.waitFor(() => { expect(result).toEqual({ ok: true }); });
    expect(drawn()).toMatchObject({ light: text('Nieuw', image('zon')) });
  });

  test.each(['files', 'takeIn', 'before look', 'half look', 'look'])('the page is closed after: %s', async (step) => {
    const at = await begin();
    const shown = page(at).drawn();
    const went = page(at);
    went.state.stop = step;
    void went.take(second);
    await settle();
    expect(went.said.at(-1)).toBe(step);
    await newPage();
    // the package from before, whole, or the next one, whole; and nothing of that in between
    const next = { photo: 'asset:ster', light: text('Nieuw', image('zon')) };
    const came = step === 'look' || step === 'half look';
    expect(page(at).drawn()).toEqual(came && at.shown.theme === THEME ? next : shown);

    // taken in again all of it is there, and nothing of it twice
    const again = structuredClone({ values: at.values, files: at.files });
    const other = house();
    for (const [key, value] of again.values) other.values.set(key, value);
    for (const [key, value] of again.files) other.files.set(key, value);
    expect(await page(other).take(second)).toEqual({ ok: true });
    expect(page(other).drawn()).toEqual(next);
    expect([...other.files.keys()].filter((name) => /-\d$/.test(name))).toEqual([]);
    const { items } = page(other).library.list();
    expect(items.filter(({ text: one }) => second.templates!.items.some((given) => given.text === one))).toHaveLength(2);

    // or thrown away: nothing of it is left
    const { library } = page(at);
    const line = library.list().themes[THEME];
    await library.change([{ dropPackage: THEME }]);
    expect(library.list().items.filter(({ from }) => from === 'other')).toEqual([]);
    expect(waits(at)).toBe(false);
    if (step !== 'files') expect(line!.files).toEqual(expect.arrayContaining(['zon', 'ster']));
  });
});

describe('another screen that changes the templates meanwhile', () => {
  /** A house with the version before, and a page that took the next one in but does not know yet whether its theme came. */
  async function waiting() {
    const at = house();
    await page(at).take(first);
    const mine = page(at);
    mine.state.fail.look = ['lost'];
    let result: TakeResult | null = null;
    void mine.take(second).then((answer) => { result = answer; });
    await settle();
    expect([waits(at), result]).toEqual([true, null]);
    const come = async (): Promise<TakeResult> => {
      mine.connect();
      await vi.waitFor(() => { expect(result).not.toBeNull(); });
      return result!;
    };
    return { at, other: createLocalTemplates(at.storage), mine, come };
  }
  const filled = (): TemplateOp[] => Array.from({ length: 48 }, (_, n) => ({ save: { id: `tpl-${String(n).padStart(16, '0')}`, text: text(`Eigen ${n}`) } }));
  const next = { photo: 'asset:ster', light: text('Nieuw', image('zon')) };

  test('what waited had to make room, and there is room again: all of it is there all the same', async () => {
    const { at, other, mine, come } = await waiting();
    await other.change(filled());
    expect(waits(at)).toBe(false);
    await other.change([{ remove: 'tpl-0000000000000000' }]);
    expect(await come()).toEqual({ ok: true });
    expect(mine.drawn()).toEqual(next);
    expect(mine.library.list().items.filter(works)).toHaveLength(50);
    expect(mine.said.slice(-4)).toEqual(['kinds', 'takeIn', 'written ca', 'use']);
  });

  test('what waited had to make room, and one of it is of the house since: that one stays, and the rest comes in', async () => {
    const { other, mine, come } = await waiting();
    const own = { id: A, text: text('Van ons') };
    await other.change([...filled(), { save: own }]);
    await other.change([{ remove: 'tpl-0000000000000000' }]);
    expect(await come()).toEqual({ ok: true });
    expect(mine.library.list().items.find(({ id }) => id === A)).toMatchObject({ ...own, from: 'house' });
    expect(mine.drawn()).toEqual(next);
  });

  test('and there is none: nothing of it stays, its theme neither', async () => {
    for (const back of [0, 1]) {
      const { at, other, mine, come } = await waiting();
      await other.change(filled());
      const before = structuredClone(kept(at)) as { library: { items: unknown[] }; files: Record<string, string>; chosen: string };
      mine.state.fail.back = back;
      expect(await come()).toEqual({ ok: false, at: 'templates', reason: 'full', ...(back ? { left: true } : {}) });
      if (back) {
        // the theme goes back first, as the rest does not work without it
        expect(mine.drawn().photo).toBe('asset:ster');
        mine.connect();
        await settle();
      }
      const { library: _now, chosen: _line, ...after } = kept(at) as typeof before;
      const { library: _was, chosen: _had, ...had } = before;
      const { ster: _new, ...files } = had.files;
      expect(after).toEqual({ ...had, files });
      expect(mine.library.list().items).toHaveLength(50);
      expect(mine.library.list().themes[THEME]).toEqual({ kinds: first.templates!.kinds, items: [A, B], files: ['zon', 'maan'] });
      expect(mine.drawn()).toEqual({ photo: 'asset:maan', light: text('Ring', image('zon')), any: text('Knop') });
      expect(mine.said.filter((what) => what.startsWith('written') || what === 'use')).toEqual([]);
    }
  });

  test('what was owed of that goes on being owed with the next yes', async () => {
    const { at, other, mine, come } = await waiting();
    await other.change(filled());
    mine.state.fail.back = 1;
    expect(await come()).toMatchObject({ ok: false, left: true });
    mine.state.fail.templates = ['full'];
    expect(await mine.take(second)).toEqual({ ok: false, at: 'templates', reason: 'full' });
    expect(mine.drawn()).toEqual({ photo: 'asset:maan', light: text('Ring', image('zon')), any: text('Knop') });
    expect(at.files.has('ster')).toBe(false);
  });

  test('the way is lost once more after the theme: it is asked until it is known', async () => {
    const { mine, come } = await waiting();
    mine.state.fail.templates = ['unreachable', 'busy'];
    mine.state.fail.look = ['lost'];
    const done = come();
    for (let n = 0; n < 4; n += 1) { await settle(); mine.connect(); }
    expect(await done).toEqual({ ok: true });
    expect(mine.drawn()).toEqual(next);
  });

  test('a yes that was taken back meanwhile is not given again', async () => {
    const { other, mine, come } = await waiting();
    await other.change([{ revoke: A }]);
    expect(await come()).toEqual({ ok: true });
    expect(mine.library.list().items.map((one) => [one.id, works(one)])).toEqual([[A, false], [B, true], [C, false]]);
  });

  test('one that the house wrote anew itself cannot be put back, and stays; what only waited goes all the same', async () => {
    const at = house();
    await page(at).take(first);
    const { plan, incoming, deps, library } = page(at);
    const files = incoming(second);
    const other = createLocalTemplates(at.storage);
    const own = { id: A, text: text('Van ons') };
    const refuses: TakePackDeps = { ...deps(files), look: async () => { await other.change([{ save: own }]); return false; } };
    expect(await takePack(plan(second, files), { allow: true, allowCss: false, slots: {} }, refuses)).toEqual({ ok: false, at: 'look', reason: 'too-big' });
    expect(waits(at)).toBe(false);
    expect([...at.files.keys()]).toEqual(['zon', 'maan']);
    expect(library.list().items).toMatchObject([{ ...own, from: 'house' }, { id: B, text: text('Knop') }]);
    expect(library.list().themes[THEME]).toEqual({ kinds: first.templates!.kinds, items: [A, B], files: ['zon', 'maan'] });
  });

  test('what counted already and cannot be taken out is said to be left, with its files, and goes as soon as it can', async () => {
    const at = house();
    await page(at).take(first);
    const { plan, incoming, deps, library, connect } = page(at);
    const pack = { ...second, theme: first.theme };
    const files = incoming(pack);
    const other = createLocalTemplates(at.storage);
    const refuses: TakePackDeps = { ...deps(files), look: async () => { await other.change([{ save: { id: A, text: text('Van ons') } }]); return false; } };
    expect(await takePack(plan(pack, files), { allow: true, allowCss: false, slots: {} }, refuses)).toEqual({ ok: false, at: 'look', reason: 'too-big', left: true });
    expect([library.list().items.map(({ id }) => id), [...at.files.keys()]]).toEqual([[A, B, C], ['zon', 'maan', 'ster']]);
    connect();
    await settle();
    expect(library.list().items).toHaveLength(3);
    await other.change([{ remove: A }]);
    connect();
    await settle();
    expect(library.list().items.map(({ id }) => id).sort()).toEqual([A, B]);
    expect([...at.files.keys()]).toEqual(['zon', 'maan']);
  });
});

test('a third version that does not work out goes again whole, however many files the ones before it brought', async () => {
  const large = (letter: string): StylePack => packed(Object.fromEntries(Array.from({ length: 110 }, (_, n) => [`${letter}-${n}`, `${letter}${n}`])), { items: [{ id: A, text: text('Ring', image(`${letter}-0`)) }], kinds: { light: A } }, { values: { both: { 'page-photo': `asset:${letter}-1` } } } as never);
  const at = house();
  for (const letter of ['a', 'b']) expect(await page(at).take(large(letter))).toEqual({ ok: true });
  const before = kept(at);
  const { take, state } = page(at);
  state.fail.look = [false];
  expect(await take(large('c'))).toEqual({ ok: false, at: 'look', reason: 'too-big' });
  expect(kept(at)).toEqual(before);
  expect(waits(at)).toBe(false);
});

test('files for which there is no way or no room are the business of whoever holds them: they are not taken away here', async () => {
  for (const no of ['unreachable', 'full', 'role'] as FilesNo[]) {
    const at = house();
    const { state, said, incoming, plan, deps } = page(at);
    const pack = packed(FIVE, second.templates);
    const files = incoming(pack);
    const answers = { allow: true, allowCss: false, slots: {} };
    state.fail.file = { drie: 'unreachable' };
    expect(await takePack(plan(pack, files), answers, deps(files))).toEqual({ ok: false, at: 'files', reason: 'unreachable', left: true });
    // a next yes: without room it takes back all of it itself, also what came with the one before
    files.accept.mockImplementationOnce(async () => {
      if (no === 'full') at.files.clear();
      return { added: [], failed: [{ name: 'drie', no }] };
    });
    expect(await takePack(plan(pack, files), answers, deps(files))).toEqual({ ok: false, at: 'files', reason: no, ...(no === 'full' ? {} : { left: true }) });
    expect(said).toEqual(['files']);
  }
});

test('with files as they really come in: made anew, under a free name, and out again when the templates are refused', async () => {
  const svg = (path: string): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${path}"/></svg>`;
  const at = house();
  const { deps, plan, library } = page(at);
  const source = fakeFiles([{ name: 'zon', kind: 'icon' }]);
  const pack = packed({ zon: svg('M2 2h20v20H2z'), ster: svg('M4 4h16v16H4z') }, second.templates, { values: { both: { 'page-photo': 'asset:ster' } } } as never);
  const drawing = fakeDrawing({ width: 24, height: 24 });
  onTestFinished(drawing.stop);
  const files = createIncoming(source, { drawing: drawing.drawing, colours: async () => ({ colours: ['#2050a0'], average: '#2050a0' }), font: async () => {} });
  await files.look(pack.files.map(({ name, kind }) => ({ name, kind, bytes: pack.bytes.get(name)!, for: ['Tegel'] })));
  const removed = vi.fn(async (names: readonly string[]) => { source.put(source.view().files.filter(({ name }) => !names.includes(name)), []); });
  const own: TakePackDeps = { ...deps(null), files, removeFiles: removed };
  const made = plan(pack, files as never);
  const answers = { allow: true, allowCss: false, slots: {} };
  const before = source.view().files;
  expect(await takePack(made, answers, { ...own, templates: async () => ({ ok: false, error: 'full' }) })).toEqual({ ok: false, at: 'templates', reason: 'full' });
  expect(removed.mock.calls).toEqual([[['zon-2', 'ster']]]);
  expect(source.view().files).toEqual(before);
  // the same yes once more brings them in once more
  expect(await takePack(made, answers, own)).toEqual({ ok: true });
  expect(source.view().files.map(({ name }) => name)).toEqual(['zon', 'zon-2', 'ster']);
  expect(library.list().items.map(({ text: one }) => one)).toEqual([text('Ring', image('ster')), text('Nieuw', image('zon-2'))]);
  files.drop();
  await settle();
  expect(source.view().files).toHaveLength(3);
});

test('what an earlier yes brought in goes along when a later one fails', async () => {
  const at = house();
  const { state, said, incoming, plan, deps } = page(at);
  const pack = packed(FIVE, second.templates);
  const files = incoming(pack);
  const answers = { allow: true, allowCss: false, slots: {} };
  state.fail.file = { drie: 'unreachable' };
  expect(await takePack(plan(pack, files), answers, deps(files))).toMatchObject({ ok: false, at: 'files' });
  expect([...at.files.keys()]).toEqual(['een', 'twee']);
  state.fail = { templates: ['full'] };
  expect(await takePack(plan(pack, files), answers, deps(files))).toEqual({ ok: false, at: 'templates', reason: 'full' });
  expect(said.at(-1)).toBe('remove een twee drie vier vijf');
  expect(at.files.size).toBe(0);
});

test('what there was of a package, as it is put back', async () => {
  const at = house();
  const { take, library } = page(at);
  expect(packBefore(library.list(), THEME)).toBeNull();
  await take(first);
  expect(packBefore(library.list(), THEME)).toEqual({ items: first.templates!.items, kinds: first.templates!.kinds, files: ['zon', 'maan'] });
  const ops: TemplateOp[] = [{ restorePackage: { theme: THEME, ...packBefore(library.list(), THEME)! } }];
  const before = library.list();
  await library.change(ops);
  expect(library.list()).toEqual(before);
});
