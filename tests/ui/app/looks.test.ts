import { describe, expect, test, vi } from 'vitest';
import { createLooksStore, emptyStoredLooks, type StoredLooks } from '../../../src/storage/looks-store';
import type { DeviceLook, LookRole } from '../../../src/theme/choose';
import type { ThemeFile } from '../../../src/theme/look';
import { applyLookOps, parseLookOps, type LookOp } from '../../../src/theme/look-ops';
import { emptyLooksDoc, type LooksDoc } from '../../../src/theme/looks-doc';
import { LIMITS_LOOKS } from '../../../src/theme/theme-file';
import type { ThemeSettings } from '../../../src/theme/types';
import { createLooks } from '../../../src/ui/app/looks';
import { createFollowStore } from '../../../src/storage/follow-store';
import { followOf, type LooksLive } from '../../../src/theme/live-doc';
import { LIVE_LIMITS, type LiveValue } from '../../../src/theme/live-file';
import { BY_LAMP, BY_SKY, EVERYTHING_LIVE, PAGE_BY_SKY } from '../../helpers/live-themes';

const avond: ThemeFile = { format: 1, id: 't-avondlicht000000', name: 'Avondlicht', maker: '', base: 'glas', seed: null, userSeed: true, knobs: {}, app: '' };

function bed(options: { role?: LookRole | null; theme?: Partial<ThemeSettings>; stored?: StoredLooks; demo?: boolean } = {}) {
  const items = new Map<string, string>();
  const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); }, removeItem: () => {} };
  if (options.stored) createLooksStore(storage).save(options.stored);
  let role: LookRole | null = options.role === undefined ? 'own' : options.role;
  let theme: ThemeSettings = { seed: '#3b6939', mode: 'auto', density: 'comfortable', ...options.theme };
  let published = 0;
  const looks = createLooks({
    store: createLooksStore(storage), follow: createFollowStore(storage), role: () => role, theme: () => theme, setTheme: (next) => { theme = next; },
    publish: () => { published += 1; }, demo: () => options.demo ?? false,
  });
  // as the controller does once its state is there
  looks.roleChanged();
  const stored = () => createLooksStore(storage).load();
  return { looks, stored, setRole: (next: LookRole | null) => { role = next; looks.roleChanged(); }, theme: () => theme, setTheme: (next: ThemeSettings) => { theme = next; }, published: () => published };
}

const shown = (looks: ReturnType<typeof createLooks>, board: string | null = null) => {
  const chosen = looks.chosen(board);
  return [chosen.file.id, chosen.seed, chosen.mode];
};

test('the first start after the update looks exactly as before, for every kind of device', () => {
  for (const role of ['own', 'edit', 'use'] as const) {
    for (const theme of [{ seed: '#3b6939', mode: 'auto' as const }, { seed: '#a6422a', mode: 'dark' as const }]) {
      const { looks, stored } = bed({ role, theme });
      const [id, seed, mode] = shown(looks);
      expect([role, id, seed ?? '#3b6939', mode]).toEqual([role, 'rustig', theme.seed, theme.mode]);
      expect(stored().device).not.toBeNull();
      expect(stored().role).toBe(role === 'own' ? null : role);
    }
  }
});

test('before the hub says what this device may, it looks as before and nothing is decided', () => {
  const { looks, stored, setRole } = bed({ role: null, theme: { seed: '#a6422a', mode: 'dark' } });
  expect(shown(looks)).toEqual(['rustig', '#a6422a', 'dark']);
  expect(stored().device).toBeNull();
  setRole('use');
  expect(stored().device).toMatchObject({ fromBefore: true, followStyle: false, followMode: false });
  expect(shown(looks)).toEqual(['rustig', '#a6422a', 'dark']);
});

test('a device that may only use cannot choose a style, colour or light or dark, only Helder', () => {
  const { looks, stored } = bed({ role: 'use' });
  expect(looks.setDevice({ theme: 'glas', followStyle: false })).toBe(false);
  expect(looks.setDevice({ mode: 'dark', followMode: false })).toBe(false);
  expect(looks.setDevice({ helder: true })).toBe(true);
  expect(stored().device).toMatchObject({ helder: true, followStyle: true, theme: 'rustig' });
  expect(looks.chosen(null).file.id).toBe('helder');
});

test('a device that may only use, with its own choice from before, can step over to the house, and not back', () => {
  const { looks, stored } = bed({ role: 'use', theme: { seed: '#a6422a', mode: 'dark' } });
  looks.adoptHub({ ...emptyLooksDoc(), revision: 2, house: { theme: 'glas', seed: '#3a5ba9', mode: 'light' } });
  expect(shown(looks)).toEqual(['rustig', '#a6422a', 'dark']);
  looks.followHouse();
  expect(shown(looks)).toEqual(['glas', '#3a5ba9', 'light']);
  expect(stored().device).toMatchObject({ fromBefore: false });
  expect(looks.setDevice({ followStyle: false })).toBe(false);
});

test('a device with its own choice from before that may edit for a while follows the house once it may only use again', () => {
  const { looks, stored, setRole } = bed({ role: 'use', theme: { seed: '#a6422a', mode: 'dark' } });
  looks.adoptHub({ ...emptyLooksDoc(), revision: 1, house: { theme: 'glas', seed: '#3a5ba9', mode: 'light' } });
  expect(shown(looks)).toEqual(['rustig', '#a6422a', 'dark']);
  setRole('edit');
  expect(stored().device).toMatchObject({ fromBefore: false });
  expect(shown(looks)).toEqual(['rustig', '#a6422a', 'dark']);
  setRole('use');
  expect(shown(looks)).toEqual(['glas', '#3a5ba9', 'light']);
  // what it had is kept for when it may edit again
  setRole('edit');
  expect(shown(looks)).toEqual(['rustig', '#a6422a', 'dark']);
});

test('a device of its own (own key, example house) chooses everything, and its colour and mode stay in the old settings too', () => {
  const { looks, theme, stored } = bed({ role: 'own' });
  expect(looks.state().house).toBeNull();
  expect(looks.setDevice({ theme: 'uitbundig', seed: '#6750a4', mode: 'dark' })).toBe(true);
  expect(shown(looks)).toEqual(['uitbundig', '#6750a4', 'dark']);
  expect(theme()).toMatchObject({ seed: '#6750a4', mode: 'dark', density: 'comfortable' });
  expect(looks.saveTheme(avond)).toBe(true);
  expect(looks.setBoardTheme('overview', avond.id)).toBe(true);
  expect(shown(looks, 'overview')).toEqual(['t-avondlicht000000', '#6750a4', 'dark']);
  expect(stored().own).toEqual({ themes: [avond], boards: { overview: avond.id } });
  expect(looks.removeTheme(avond.id)).toBe(true);
  expect(stored().own).toEqual({ themes: [], boards: {} });
  expect(shown(looks, 'overview')).toEqual(['uitbundig', '#6750a4', 'dark']);
});

test('the example house keeps no themes of its own when it is left', () => {
  const { looks, stored } = bed({ role: 'own', demo: true });
  looks.saveTheme(avond);
  expect(looks.state().themes.map((file) => file.id)).toContain(avond.id);
  expect(stored().own.themes).toEqual([]);
  looks.leaveDemo();
  expect(looks.state().themes.map((file) => file.id)).not.toContain(avond.id);
});

test('a theme that was made in the example house and chosen there leaves this device with the one it had', () => {
  const { looks, stored } = bed({ role: 'own', demo: true });
  looks.setDevice({ theme: 'glas' });
  looks.saveTheme(avond);
  looks.setDevice({ theme: avond.id });
  looks.setDevice({ mode: 'dark' });
  expect(shown(looks)).toEqual([avond.id, '#3b6939', 'dark']);
  // what is there outside it as well is chosen for good, as before
  expect([stored().device!.theme, stored().device!.mode]).toEqual(['glas', 'dark']);
  looks.leaveDemo();
  expect(shown(looks)).toEqual(['glas', '#3b6939', 'dark']);
});

test('the example house begins with the themes there are now, also the second time', () => {
  let demo = true;
  const { looks } = hubBed('own', { demo: () => demo });
  // as the controller does: it is only out of it once the looks left it, and were shown
  looks.leaveDemo();
  looks.state();
  demo = false;
  looks.saveTheme(avond);
  demo = true;
  expect(looks.state().themes.map(({ id }) => id)).toContain(avond.id);
});

describe('the example house on a page that may edit the house of a hub', () => {
  const lake: ThemeFile = { ...avond, id: 't-meer000000000000', name: 'Meer' };
  const HOUSE: LooksDoc = { ...emptyLooksDoc(), revision: 5, house: { theme: lake.id, seed: null, mode: 'dark' }, themes: [lake], boards: { overview: lake.id } };
  function visit(device?: Partial<DeviceLook>) {
    let demo = false;
    const s = hubBed('edit', { away: true, demo: () => demo });
    s.looks.adoptHub(HOUSE);
    if (device) s.looks.setDevice(device);
    const before = [structuredClone(s.looks.state()), s.stored()];
    demo = true;
    return { ...s, before, now: () => [s.looks.state(), s.stored()], leave: () => { s.looks.leaveDemo(); demo = false; } };
  }

  test('themes can be made, changed, chosen and thrown away there, and the house hears and keeps nothing of it', () => {
    const { looks, sent, before, now, leave } = visit();
    expect(looks.saveTheme(avond)).toBe(true);
    expect(looks.saveTheme({ ...lake, name: 'Zee' })).toBe(true);
    expect(looks.setBoardTheme('d-1', lake.id)).toBe(true);
    expect(looks.setHouse({ theme: avond.id, seed: '#A6422A', mode: 'light' })).toBe(true);
    expect([shown(looks), shown(looks, 'd-1')]).toEqual([[avond.id, '#a6422a', 'light'], [lake.id, '#a6422a', 'light']]);
    expect([looks.setFollow('theme', BY_SKY, avond.id), looks.setFollow('house', BY_SKY)]).toEqual([true, true]);
    expect(looks.state().live).toEqual({ house: { seed: BY_SKY }, themes: { [avond.id]: { seed: BY_SKY } } });
    expect(looks.saveTheme(avond, 'house', false, null)).toBe(true);
    expect(looks.state().live).toEqual({ house: { seed: BY_SKY } });
    expect(looks.state().themes.at(-2)).toMatchObject({ id: lake.id, name: 'Zee' });
    expect(looks.removeTheme(lake.id)).toBe(true);
    expect([looks.state().themes.some(({ id }) => id === lake.id), looks.state().boards]).toEqual([false, {}]);
    expect([sent, now()[1]]).toEqual([[], before[1]]);
    leave();
    expect([sent, now()]).toEqual([[], before]);
  });

  test('what the hub says meanwhile is there once it is left', () => {
    const { looks, leave } = visit();
    looks.saveTheme(avond);
    looks.adoptHub({ ...HOUSE, revision: 6, themes: [lake, zee] });
    expect(looks.state().themes.slice(-2).map(({ id }) => id)).toEqual([lake.id, avond.id]);
    leave();
    expect(looks.state().themes.slice(-2).map(({ id }) => id)).toEqual([lake.id, zee.id]);
  });

  test('a theme of there that is chosen for this device only goes with it, and the device looks as it did', () => {
    for (const device of [undefined, { followStyle: false, theme: 'glas', seed: '#3b6939' }]) {
      const { looks, before, now, leave } = visit(device);
      looks.saveTheme(avond);
      const { seed } = looks.state().device;
      looks.setDevice({ followStyle: false, theme: avond.id, seed });
      expect(shown(looks)[0]).toBe(avond.id);
      leave();
      expect(now()).toEqual(before);
    }
  });

  test('CSS that is written there is of this house, as far as that goes', () => {
    const { looks } = visit();
    looks.saveTheme({ ...avond, format: 2, css: { version: 2, text: '.a{color:red}' } }, 'house');
    looks.saveTheme({ ...zee, format: 2, css: { version: 2, text: '.b{color:red}' } }, 'other', true);
    expect([looks.state().cssFrom, looks.state().takenIn]).toEqual([{ [avond.id]: 'house', [zee.id]: 'other' }, [zee.id]]);
  });
});

test('what was last heard of the hub is used at once on the next start', () => {
  const doc = { ...emptyLooksDoc(), revision: 5, house: { theme: 'glas', seed: null, mode: 'dark' as const }, themes: [avond], boards: { overview: avond.id } };
  const first = bed({ role: 'edit' });
  first.looks.adoptHub(doc);
  const again = bed({ role: null, stored: first.stored() });
  expect(again.looks.state().role).toBe('edit');
  expect(shown(again.looks)).toEqual(['glas', null, 'dark']);
  expect(shown(again.looks, 'overview')).toEqual([avond.id, null, 'dark']);
});

test('nothing is stored when nothing changes, and every change is published', () => {
  const { looks, published } = bed({ role: 'edit' });
  const before = published();
  looks.setDevice({ helder: true });
  expect(published()).toBe(before + 1);
  expect(emptyStoredLooks().version).toBe(1);
});

test('a page of 1.0.0 in another tab changes the colour or light or dark: this device takes it over', () => {
  const { looks, stored, setTheme } = bed({ role: 'own' });
  setTheme({ seed: '#a6422a', mode: 'dark', density: 'compact' });
  looks.reload();
  expect(shown(looks)).toEqual(['rustig', '#a6422a', 'dark']);
  expect(stored().device).toMatchObject({ seed: '#a6422a', mode: 'dark' });
});

function hubBed(role: LookRole, more: { away?: boolean; demo?: () => boolean } = {}) {
  const items = new Map<string, string>();
  const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); }, removeItem: () => {} };
  const sent: unknown[] = [];
  let theme: ThemeSettings = { seed: '#3b6939', mode: 'auto', density: 'comfortable' };
  const looks = createLooks({ store: createLooksStore(storage), follow: createFollowStore(storage), role: () => role, theme: () => theme, setTheme: (next) => { theme = next; }, publish: () => {}, demo: () => false, send: (ops) => sent.push(...ops), ...more });
  looks.roleChanged();
  return { looks, sent, stored: () => createLooksStore(storage).load() };
}

test('a device that may edit changes the house: shown at once, and sent to the hub', () => {
  const { looks, sent } = hubBed('edit');
  expect(looks.saveTheme(avond)).toBe(true);
  expect(looks.setHouse({ theme: avond.id, mode: 'dark' })).toBe(true);
  expect(looks.setBoardTheme('overview', 'uitbundig')).toBe(true);
  expect(shown(looks)).toEqual([avond.id, null, 'dark']);
  expect(shown(looks, 'overview')).toEqual(['uitbundig', null, 'dark']);
  expect(sent).toEqual([{ save: avond }, { house: { theme: avond.id, mode: 'dark' } }, { board: 'overview', theme: 'uitbundig' }]);
  expect(looks.setHouse({ theme: 't-gone000000000000' })).toBe(false);
  expect(looks.removeTheme(avond.id)).toBe(true);
  expect(shown(looks)).toEqual(['rustig', null, 'dark']);
  // what does not change is not sent: the hub keeps what another device or a flow set meanwhile
  expect(looks.setHouse({ theme: 'rustig', seed: '#A6422A' })).toBe(true);
  expect(sent.at(-1)).toEqual({ house: { seed: '#a6422a' } });
});

test('a device that may only use changes nothing of the house, and sends nothing', () => {
  const { looks, sent } = hubBed('use');
  expect([looks.saveTheme(avond), looks.setHouse({ theme: 'glas' }), looks.setBoardTheme('overview', 'glas'), looks.removeTheme(avond.id)]).toEqual([false, false, false, false]);
  expect(sent).toEqual([]);
});

test('after the rescue a device follows the house again, also one that may edit', () => {
  const { looks } = hubBed('edit');
  looks.adoptHub({ ...emptyLooksDoc(), revision: 3, rescue: 2 });
  looks.setDevice({ theme: 'glas', followStyle: false, mode: 'dark', followMode: false, helder: true, ignoreBoards: true });
  looks.adoptHub({ ...emptyLooksDoc(), revision: 4, rescue: 2 });
  expect(looks.state().device).toMatchObject({ followStyle: false, followMode: false, ignoreBoards: true });
  looks.adoptHub({ ...emptyLooksDoc(), revision: 5, rescue: 3 });
  expect(looks.state().device).toMatchObject({ followStyle: true, followMode: true, helder: true, ignoreBoards: false });
});

test('a device that sees a house for the first time keeps its own choice, whatever number of rescues the house has', () => {
  const { looks } = hubBed('edit');
  looks.setDevice({ theme: 'glas', followStyle: false });
  looks.adoptHub({ ...emptyLooksDoc(), revision: 8, rescue: 4 });
  expect(looks.state().device).toMatchObject({ theme: 'glas', followStyle: false });
  looks.adoptHub({ ...emptyLooksDoc(), revision: 9, rescue: 5 });
  expect(looks.state().device).toMatchObject({ followStyle: true });
});

test('the rescue a device last saw is kept: it is rescued on the next start too, and only once', () => {
  const first = bed({ role: 'use', theme: { seed: '#a6422a', mode: 'dark' } });
  first.looks.adoptHub({ ...emptyLooksDoc(), revision: 1, rescue: 0 });
  expect(first.stored().device).toMatchObject({ fromBefore: true });
  const again = bed({ role: 'use', stored: first.stored() });
  again.looks.adoptHub({ ...emptyLooksDoc(), revision: 2, rescue: 1 });
  expect(again.stored()).toMatchObject({ rescue: 1, device: { fromBefore: false, followStyle: true, followMode: true } });
  again.looks.setDevice({ helder: true });
  again.looks.adoptHub({ ...emptyLooksDoc(), revision: 3, rescue: 1 });
  expect(again.stored().device).toMatchObject({ helder: true });
});

test('a browser that refuses to keep anything: what was chosen stays while the page is open, also when it reads again', () => {
  const items = new Map<string, string>();
  let refuse = true;
  const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { if (refuse) throw new Error('full'); items.set(key, value); }, removeItem: () => {} };
  let theme: ThemeSettings = { seed: '#3b6939', mode: 'auto', density: 'comfortable' };
  const looks = createLooks({ store: createLooksStore(storage), follow: createFollowStore(storage), role: () => 'own', theme: () => theme, setTheme: (next) => { theme = next; }, publish: () => {}, demo: () => false });
  looks.roleChanged();
  looks.setDevice({ theme: 'glas', seed: '#a6422a' });
  looks.reload();
  expect(shown(looks)).toEqual(['glas', '#a6422a', 'auto']);
  // once it keeps things again, what another tab stored is read as before
  refuse = false;
  looks.setDevice({ helder: false });
  const other = { ...createLooksStore(storage).load(), device: { ...createLooksStore(storage).load().device!, theme: 'uitbundig' } };
  createLooksStore(storage).save(other);
  looks.reload();
  expect(shown(looks)).toEqual(['uitbundig', '#a6422a', 'auto']);
});

test('a house with as many themes as there may be takes no new one, and still a change of one it has', () => {
  const { looks, sent } = hubBed('edit');
  const many = Array.from({ length: LIMITS_LOOKS.themes }, (_, i) => ({ ...avond, id: `t-${String(i).padStart(16, '0')}` }));
  looks.adoptHub({ ...emptyLooksDoc(), revision: 1, themes: many });
  expect(looks.saveTheme(avond)).toBe(false);
  expect(looks.saveTheme({ ...many[0]!, name: 'Zee' })).toBe(true);
  expect(sent).toEqual([{ save: { ...many[0]!, name: 'Zee' } }]);
});

test('a theme with CSS goes to the hub with the CSS and where it comes from; without, the CSS is cleared', () => {
  const { looks, sent } = hubBed('edit');
  const terminal: ThemeFile = { ...avond, format: 2, id: 't-terminal00000000', css: { version: 1, text: '::part(tile) { border-radius: 0 }' } };
  expect(looks.saveTheme(terminal, 'other')).toBe(true);
  expect(sent).toEqual([{ save: terminal }, { css: { id: terminal.id, text: terminal.css!.text, from: 'other', version: 1 } }]);
  expect(looks.state().cssFrom).toEqual({ [terminal.id]: 'other' });
  expect(looks.state().themes.find((item) => item.id === terminal.id)!.css).toEqual(terminal.css);
  expect(looks.saveTheme({ ...terminal, css: undefined })).toBe(true);
  expect(sent.at(-1)).toEqual({ css: { id: terminal.id, text: null, from: 'house' } });
  expect(looks.state().cssFrom).toEqual({});
});

test('a browser of its own keeps the CSS of its themes and where it comes from', () => {
  const { looks, stored } = bed();
  const terminal: ThemeFile = { ...avond, format: 2, id: 't-terminal00000000', css: { version: 1, text: '::part(tile) { border-radius: 0 }' } };
  expect(looks.saveTheme(terminal)).toBe(true);
  expect(stored().own.cssFrom).toEqual({ [terminal.id]: 'house' });
  expect(stored().own.themes[0]!.css).toEqual(terminal.css);
});

test('removing a theme or choosing a theme for a dashboard keeps where the CSS of the other themes comes from', () => {
  const { looks, stored } = bed();
  const mine: ThemeFile = { ...avond, id: 't-mine000000000000', format: 2, css: { version: 1, text: '::part(tile) { color: #111111 }' } };
  const theirs: ThemeFile = { ...avond, id: 't-theirs0000000000', format: 2, css: { version: 1, text: '::part(tile) { color: #222222 }' } };
  expect(looks.saveTheme(mine, 'house')).toBe(true);
  expect(looks.saveTheme(theirs, 'other')).toBe(true);
  expect(looks.saveTheme(avond)).toBe(true);
  expect(looks.setBoardTheme('overview', mine.id)).toBe(true);
  expect(stored().own.cssFrom).toEqual({ [mine.id]: 'house', [theirs.id]: 'other' });
  expect(looks.removeTheme(avond.id)).toBe(true);
  expect(stored().own.cssFrom).toEqual({ [mine.id]: 'house', [theirs.id]: 'other' });
  expect(looks.removeTheme(theirs.id)).toBe(true);
  expect(stored().own.cssFrom).toEqual({ [mine.id]: 'house' });
});

// ----- themes taken in from someone else -----

function marksBed(role: LookRole, demo = false) {
  const items = new Map<string, string>();
  const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); }, removeItem: (key: string) => { items.delete(key); } };
  const calls: unknown[][] = [];
  let theme: ThemeSettings = { seed: '#3b6939', mode: 'auto', density: 'comfortable' };
  const make = () => createLooks({ store: createLooksStore(storage), follow: createFollowStore(storage), role: () => role, theme: () => theme, setTheme: (next) => { theme = next; }, publish: () => {}, demo: () => demo, send: (ops) => calls.push(ops) });
  const looks = make();
  looks.roleChanged();
  return { looks, items, calls, again: () => { const next = make(); next.roleChanged(); return next; } };
}
const zee: ThemeFile = { ...avond, id: 't-zee0000000000000', name: 'Zee' };

test('in a browser of its own a theme taken in is remembered under a key of its own, and forgotten with the theme', () => {
  const { looks, items, again } = marksBed('own');
  expect(looks.saveTheme(zee, 'other', true)).toBe(true);
  expect(looks.saveTheme(avond)).toBe(true);
  expect(looks.state().takenIn).toEqual([zee.id]);
  expect(JSON.parse(items.get('dashboard.looks.takenIn')!)).toEqual({ own: [zee.id], hub: [] });
  expect(items.get('dashboard.looks')).not.toContain('takenIn');
  // a page of 1.3 writes dashboard.looks again with only what it knows: the mark stays
  items.set('dashboard.looks', JSON.stringify({ ...JSON.parse(items.get('dashboard.looks')!), own: { themes: JSON.parse(items.get('dashboard.looks')!).own.themes, boards: {} } }));
  expect(again().state().takenIn).toEqual([zee.id]);
  expect(looks.setBoardTheme('overview', zee.id)).toBe(true);
  expect(looks.state().takenIn).toEqual([zee.id]);
  // saving it again without the mark (an edit of its own) keeps it: only removing forgets
  expect(looks.saveTheme({ ...zee, name: 'Zee 2' })).toBe(true);
  expect(looks.state().takenIn).toEqual([zee.id]);
  expect(looks.removeTheme(zee.id)).toBe(true);
  expect(looks.state().takenIn).toEqual([]);
});

test('the example house remembers it while it is open, and keeps nothing', () => {
  const { looks, items } = marksBed('own', true);
  expect(looks.saveTheme(zee, 'other', true)).toBe(true);
  expect(looks.state().takenIn).toEqual([zee.id]);
  expect(items.get('dashboard.looks.takenIn')).toBeUndefined();
});

test('on a hub the mark goes in a send of its own after the save, so a hub of 1.3 that refuses it still keeps the theme', () => {
  const { looks, calls, again } = marksBed('edit');
  expect(looks.saveTheme(zee, 'other', true)).toBe(true);
  expect(calls).toEqual([[{ save: zee }], [{ takenIn: { id: zee.id, on: true } }]]);
  expect(looks.state().takenIn).toEqual([zee.id]);
  // what is known of the house is kept for the next start, apart
  expect(again().state().takenIn).toEqual([zee.id]);
  // without the mark nothing extra is sent
  calls.length = 0;
  expect(looks.saveTheme(avond)).toBe(true);
  expect(calls).toEqual([[{ save: avond }]]);
});

// ----- where CSS comes from, away from home and at home -----

const withCss: ThemeFile = { ...avond, format: 2, id: 't-terminal00000000', css: { version: 1, text: '::part(tile) { box-shadow: 0 0 4px #33ff33 }' } };

test('away from home new CSS counts as someone else’s at once, as the hub will keep it; what the page says still goes along', () => {
  const { looks, sent } = hubBed('edit', { away: true });
  expect(looks.saveTheme(withCss, 'house')).toBe(true);
  expect(looks.state().cssFrom).toEqual({ [withCss.id]: 'other' });
  expect(sent.at(-1)).toEqual({ css: { id: withCss.id, text: withCss.css!.text, from: 'house', version: 1 } });
});

test('CSS kept as someone else’s becomes the house’s with one change: the CSS as it is now', () => {
  const { looks, sent } = hubBed('edit');
  expect(looks.saveTheme(withCss, 'other')).toBe(true);
  sent.length = 0;
  expect(looks.houseCss(withCss.id)).toBe(true);
  expect(sent).toEqual([{ css: { id: withCss.id, text: withCss.css!.text, from: 'house', version: 1 } }]);
  expect(looks.state().cssFrom).toEqual({ [withCss.id]: 'house' });
  expect(looks.state().themes.find((file) => file.id === withCss.id)).toEqual(withCss);
});

test('the version of CSS goes along to the hub, with a save and with making it the house’s', () => {
  const { looks, sent } = hubBed('edit');
  const later: ThemeFile = { ...withCss, css: { version: 2, text: withCss.css!.text } };
  expect(looks.saveTheme(later, 'other')).toBe(true);
  expect(sent.at(-1)).toEqual({ css: { id: later.id, text: later.css!.text, from: 'other', version: 2 } });
  expect(looks.state().themes.find((file) => file.id === later.id)).toEqual(later);
  expect(looks.houseCss(later.id)).toBe(true);
  expect(sent.at(-1)).toEqual({ css: { id: later.id, text: later.css!.text, from: 'house', version: 2 } });
  // a save in the first version again says so
  expect(looks.saveTheme(withCss)).toBe(true);
  expect(sent.at(-1)).toMatchObject({ css: { version: 1 } });
  expect(looks.state().themes.find((file) => file.id === later.id)).toEqual(withCss);
});

test('away from home a copy of a theme of the house with other values keeps the house’s CSS at once, as the hub will; with any other CSS it does not', () => {
  const { looks, sent } = hubBed('edit', { away: true });
  const later: ThemeFile = { ...withCss, css: { version: 2, text: withCss.css!.text } };
  const hub: LooksDoc = { ...emptyLooksDoc(), revision: 1, themes: [later], cssFrom: { [later.id]: 'house' } };
  looks.adoptHub(hub);
  const copy = (id: string, css: ThemeFile['css']): ThemeFile => ({ ...later, id, name: 'Kopie', knobs: { roundness: 'square' }, css });
  const same = copy('t-kopie00000000001', later.css);
  const other = copy('t-kopie00000000002', { version: 2, text: `${later.css!.text} ` });
  const first = copy('t-kopie00000000003', { version: 1, text: later.css!.text });
  for (const file of [same, other, first]) expect(looks.saveTheme(file, 'house')).toBe(true);
  expect(looks.state().cssFrom).toEqual({ [later.id]: 'house', [same.id]: 'house', [other.id]: 'other', [first.id]: 'other' });
  expect(looks.state().themes.find((file) => file.id === same.id)).toEqual(same);
  // what the hub makes of it is what was shown already
  const kept = applyLookOps(hub, parseLookOps(sent)!, { away: true });
  expect([kept.themes, kept.cssFrom]).toEqual([looks.state().themes.filter((file) => file.id.startsWith('t-')), looks.state().cssFrom]);
});

test('there is no CSS to make the house’s without CSS, without the theme, on a device that may not edit the house, or away from home', () => {
  const home = hubBed('edit');
  expect(home.looks.saveTheme(avond)).toBe(true);
  const away = hubBed('edit', { away: true });
  expect(away.looks.saveTheme(withCss, 'other')).toBe(true);
  const own = hubBed('own');
  expect(own.looks.saveTheme(withCss, 'other')).toBe(true);
  const use = hubBed('use');
  use.looks.adoptHub({ ...emptyLooksDoc(), themes: [withCss], cssFrom: { [withCss.id]: 'other' } });
  for (const { sent } of [home, away, own, use]) sent.length = 0;
  expect([home.looks.houseCss(avond.id), home.looks.houseCss(withCss.id), away.looks.houseCss(withCss.id), own.looks.houseCss(withCss.id), use.looks.houseCss(withCss.id)]).toEqual([false, false, false, false, false]);
  expect([home, away, own, use].flatMap(({ sent }) => sent)).toEqual([]);
});

// ----- what follows the sky or a lamp -----

function followBed(options: { role?: LookRole; demo?: boolean; hub?: LooksDoc } = {}) {
  const items = new Map<string, string>();
  const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); }, removeItem: (key: string) => { items.delete(key); } };
  const sent: unknown[][] = [];
  const now = { role: options.role ?? 'own', demo: options.demo ?? false, published: 0 };
  let theme: ThemeSettings = { seed: '#3b6939', mode: 'auto', density: 'comfortable' };
  const make = () => {
    const looks = createLooks({
      store: createLooksStore(storage), follow: createFollowStore(storage), role: () => now.role, theme: () => theme, setTheme: (next) => { theme = next; },
      publish: () => { now.published += 1; }, demo: () => now.demo, send: (ops) => sent.push(ops),
    });
    looks.roleChanged();
    return looks;
  };
  const looks = make();
  if (options.hub) looks.adoptHub(options.hub);
  const kept = (key: string): unknown => { const text = items.get(`dashboard.looks.${key}`); return text === undefined ? null : JSON.parse(text); };
  const follows = (from: ReturnType<typeof make> = looks) => {
    const { live, follow } = from.state();
    const found = followOf({ chosen: from.chosen(null), live, device: follow, slots: {} });
    return found && [found.place, found.value.source];
  };
  return { looks, sent, now, items, kept, follows, again: make };
}
const own: ThemeFile = { ...avond, id: 't-eigen00000000000', name: 'Eigen', seed: '#5aa9e6', userSeed: false };
const houseWith = (live?: LooksLive): LooksDoc => ({ ...emptyLooksDoc(), revision: 1, themes: [avond, own], ...(live ? { live } : {}) });

test('nothing follows anything until somebody chooses it, and nothing is kept of it', () => {
  for (const role of ['own', 'edit', 'use'] as const) {
    const b = followBed({ role });
    expect([b.looks.state().live, b.looks.state().follow, b.follows()]).toEqual([undefined, null, null]);
    expect([...b.items.keys()].filter((key) => /follow|live/.test(key))).toEqual([]);
  }
});

test('a device that may edit says what the house, a theme and it itself follow; only the base colour changes', () => {
  const b = followBed({ role: 'edit', hub: houseWith({ house: { south: true }, themes: { [own.id]: PAGE_BY_SKY } }) });
  expect(b.looks.setFollow('house', BY_SKY)).toBe(true);
  expect(b.looks.setFollow('theme', BY_LAMP, own.id)).toBe(true);
  expect(b.sent).toEqual([[{ liveHouse: { seed: BY_SKY } }], [{ liveTheme: { id: own.id, live: { ...PAGE_BY_SKY, seed: BY_LAMP } } }]]);
  for (const ops of b.sent) expect(parseLookOps(ops)).toEqual(ops);
  expect(b.looks.state().live).toEqual({ house: { south: true, seed: BY_SKY }, themes: { [own.id]: { ...PAGE_BY_SKY, seed: BY_LAMP } } });
  expect(b.follows()).toEqual(['house', 'sky']);
  b.sent.length = 0;
  expect(b.looks.setFollow('device', BY_LAMP)).toBe(true);
  expect([b.sent, b.looks.state().follow, b.kept('follow')]).toEqual([[], { seed: BY_LAMP }, { seed: BY_LAMP }]);
  // it counts once this device has a style of its own
  expect(b.follows()).toEqual(['house', 'sky']);
  b.looks.setDevice({ followStyle: false });
  expect(b.follows()).toEqual(['device', 'lamp']);
  // nothing any more: what else there is of the theme and the house stays
  for (const [place, id] of [['house'], ['theme', own.id], ['device']] as const) expect(b.looks.setFollow(place, null, id)).toBe(true);
  expect(b.looks.state()).toMatchObject({ live: { house: { south: true }, themes: { [own.id]: { both: PAGE_BY_SKY.both } } }, follow: null });
  expect(b.kept('follow')).toBeNull();
  // and with nothing else the line goes
  b.looks.setFollow('theme', BY_SKY, avond.id);
  b.looks.setFollow('theme', null, avond.id);
  expect(b.sent.at(-1)).toEqual([{ liveTheme: { id: avond.id, live: null } }]);
});

test('where the seasons are those of the south is said for the whole house, and in a browser of its own for that', () => {
  const b = followBed({ role: 'edit', hub: houseWith({ house: { seed: BY_SKY } }) });
  expect([b.looks.setSouth(true), b.sent, b.looks.state().live]).toEqual([true, [[{ liveHouse: { south: true } }]], { house: { seed: BY_SKY, south: true } }]);
  for (const ops of b.sent) expect(parseLookOps(ops)).toEqual(ops);
  b.looks.setSouth(false);
  expect(b.looks.state().live).toEqual({ house: { seed: BY_SKY } });
  const own = followBed({ role: 'own' });
  expect([own.looks.setSouth(true), own.looks.state().live, own.again().state().live]).toEqual([true, { house: { south: true } }, { house: { south: true } }]);
  own.looks.setSouth(false);
  expect([own.looks.state().live, own.sent]).toEqual([undefined, []]);
  const use = followBed({ role: 'use', hub: houseWith() });
  expect([use.looks.setSouth(true), use.looks.state().live, use.sent]).toEqual([false, undefined, []]);
});

test('a change can wait for the word of the house', async () => {
  const items = new Map<string, string>();
  const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); }, removeItem: (key: string) => { items.delete(key); } };
  const words: ((kept: boolean) => void)[] = [];
  const make = (role: LookRole, send?: (ops: unknown[]) => void | Promise<boolean>) => createLooks({
    store: createLooksStore(storage), follow: createFollowStore(storage), role: () => role, theme: () => ({ seed: '#3b6939', mode: 'auto', density: 'comfortable' }), setTheme: () => {}, publish: () => {}, demo: () => false, ...(send ? { send } : {}),
  });
  const looks = make('edit', () => new Promise((done) => { words.push(done); }));
  const heard: boolean[] = [];
  void looks.kept(() => looks.saveTheme(avond, 'other', true)).then((one) => heard.push(one));
  await Promise.resolve();
  expect([heard, words.length]).toEqual([[], 2]);
  // that it was taken in is told apart, and an older hub refuses that
  words[1]!(false);
  words[0]!(true);
  await vi.waitFor(() => { expect(heard).toEqual([true]); });
  void looks.kept(() => looks.removeTheme(avond.id)).then((one) => heard.push(one));
  words[2]!(false);
  await vi.waitFor(() => { expect(heard).toEqual([true, false]); });
  expect(await looks.kept(() => looks.removeTheme('t-nooitgezien00000'))).toBe(false);
  // where nobody says anything of it, and in a browser of its own
  const quiet = make('edit', () => {});
  expect(await quiet.kept(() => quiet.saveTheme(avond))).toBe(true);
  const own = make('own');
  expect(await own.kept(() => own.saveTheme(avond))).toBe(true);
});

test('a page that has not seen what another device changed of the house leaves that as it is', () => {
  const south: LookOp = { liveHouse: { south: true } };
  for (const [seed, live] of [[BY_SKY, { house: { seed: BY_SKY, south: true } }], [null, { house: { south: true } }]] as const) {
    const before = houseWith({ house: { seed: BY_LAMP } });
    const old = followBed({ role: 'edit', hub: before });
    expect(old.looks.setFollow('house', seed)).toBe(true);
    const ops = parseLookOps(old.sent[0]);
    expect(applyLookOps(applyLookOps(before, [south]), ops!).live).toEqual(live);
    expect(applyLookOps(applyLookOps(before, ops!), [south]).live).toEqual(live);
  }
});

test('what follows is there at the next start, before the hub has said anything', () => {
  const b = followBed({ role: 'edit', hub: houseWith() });
  b.looks.setFollow('house', BY_SKY);
  expect(b.follows(b.again())).toEqual(['house', 'sky']);
  // what the hub has then counts
  b.looks.adoptHub({ ...houseWith(), revision: 9 });
  expect([b.follows(), b.kept('live')]).toEqual([null, null]);
});

test('a theme that is not there, a built-in one or none follows nothing, and nonsense is not kept', () => {
  for (const role of ['own', 'edit'] as const) {
    const b = followBed({ role, ...(role === 'edit' ? { hub: houseWith() } : {}) });
    for (const id of [undefined, 'glas', 't-gone000000000000']) expect(b.looks.setFollow('theme', BY_SKY, id)).toBe(false);
    expect(b.looks.setFollow('device', { source: 'moon', colours: {} } as unknown as LiveValue)).toBe(false);
    expect([b.sent, b.looks.state().live, b.looks.state().follow]).toEqual([[], undefined, null]);
  }
});

test('a browser of its own has no house: a theme keeps it among its own themes, the rest is of this device', () => {
  const b = followBed();
  b.looks.saveTheme(own);
  expect(b.looks.setFollow('house', BY_SKY)).toBe(false);
  expect(b.looks.setFollow('device', BY_SKY)).toBe(true);
  expect(b.looks.setFollow('theme', BY_LAMP, own.id)).toBe(true);
  expect([b.kept('live'), b.kept('follow'), b.sent]).toEqual([{ own: { themes: { [own.id]: { seed: BY_LAMP } } } }, { seed: BY_SKY }, []]);
  expect(b.follows()).toEqual(['device', 'sky']);
  b.looks.setDevice({ theme: own.id });
  expect([b.follows(), b.follows(b.again())]).toEqual([['theme', 'lamp'], ['theme', 'lamp']]);
  // a dashboard with a theme and a change of the theme itself leave it
  b.looks.setBoardTheme('overview', own.id);
  b.looks.saveTheme({ ...own, name: 'Anders' });
  expect(b.looks.state().live).toEqual({ themes: { [own.id]: { seed: BY_LAMP } } });
});

test('the lamp of this device is kept beside what it follows, and stays when it follows something else for a while', () => {
  const b = followBed();
  expect(b.looks.setFollowLamp({ deviceId: 'lamp-1' })).toBe(true);
  b.looks.setFollow('device', BY_LAMP);
  b.looks.setFollow('device', BY_SKY);
  expect(b.kept('follow')).toEqual({ seed: BY_SKY, lamp: { deviceId: 'lamp-1' } });
  expect(b.looks.setFollowLamp(null)).toBe(true);
  expect(b.kept('follow')).toEqual({ seed: BY_SKY });
});

test('following the house again forgets what this device followed, and so does the rescue of every device', () => {
  const follow = (b: ReturnType<typeof followBed>) => { b.looks.setDevice({ followStyle: false }); b.looks.setFollow('device', BY_SKY); b.looks.setFollowLamp({ deviceId: 'lamp-1' }); };
  const b = followBed({ role: 'edit', hub: houseWith() });
  follow(b);
  b.looks.followHouse();
  expect([b.looks.state().follow, b.kept('follow'), b.follows()]).toEqual([null, null, null]);
  follow(b);
  b.looks.adoptHub({ ...houseWith(), revision: 2 });
  expect(b.kept('follow')).not.toBeNull();
  b.looks.adoptHub({ ...houseWith(), revision: 3, rescue: 1 });
  expect([b.looks.state().follow, b.kept('follow')]).toEqual([null, null]);
  // chosen in the example house as well: nothing of it comes back when that is left
  follow(b);
  b.now.demo = true;
  b.looks.followHouse();
  b.now.demo = false;
  b.looks.leaveDemo();
  expect([b.looks.state().follow, b.kept('follow')]).toEqual([null, null]);
});

test.each(['own', 'edit'] as const)('removing a theme takes along what it follows, saving it with that brings it back, and a copy gets it too (%s)', (role) => {
  const b = followBed({ role, ...(role === 'edit' ? { hub: houseWith() } : {}) });
  expect(b.looks.saveTheme(own, 'house', false, PAGE_BY_SKY)).toBe(true);
  expect(b.looks.saveTheme(avond, 'house', false, { seed: BY_LAMP })).toBe(true);
  const kept = b.looks.state().live!.themes![own.id]!;
  expect(kept).toEqual(PAGE_BY_SKY);
  if (role === 'edit') expect(b.sent[0]).toEqual([{ save: own }, { liveTheme: { id: own.id, live: PAGE_BY_SKY } }]);
  expect(b.looks.removeTheme(own.id)).toBe(true);
  expect(b.looks.state().live).toEqual({ themes: { [avond.id]: { seed: BY_LAMP } } });
  expect(b.looks.saveTheme(own, 'house', false, kept)).toBe(true);
  expect(b.looks.state().live).toEqual({ themes: { [avond.id]: { seed: BY_LAMP }, [own.id]: PAGE_BY_SKY } });
  const copy = { ...own, id: 't-kopie00000000000', name: 'Kopie' };
  expect(b.looks.saveTheme(copy, 'house', false, kept)).toBe(true);
  expect(b.looks.state().live!.themes![copy.id]).toEqual(PAGE_BY_SKY);
  // a theme in which nothing follows anything goes without a word of it, so the hub never refuses the theme for that
  const calm = { ...avond, id: 't-kalm000000000000', name: 'Kalm' };
  for (const nothing of [null, {}]) expect(b.looks.saveTheme(calm, 'house', false, nothing)).toBe(true);
  if (role === 'edit') expect(b.sent.slice(-2)).toEqual([[{ save: calm }], [{ save: calm }]]);
  // without a word about it what it follows stays, and null takes it away
  expect(b.looks.saveTheme({ ...copy, name: 'Zee' })).toBe(true);
  expect(b.looks.state().live!.themes![copy.id]).toEqual(PAGE_BY_SKY);
  expect(b.looks.saveTheme({ ...copy, name: 'Zee' }, 'house', false, null)).toBe(true);
  expect(Object.keys(b.looks.state().live!.themes!)).toEqual([avond.id, own.id]);
});

test.each(['own', 'edit'] as const)('what does not fit any more is not taken, and nothing has changed (%s)', (role) => {
  const b = followBed({ role, ...(role === 'edit' ? { hub: emptyLooksDoc() } : {}) });
  const id = (i: number): string => `t-${String(i).padStart(16, '0')}`;
  let count = 0;
  while (count < LIMITS_LOOKS.themes && b.looks.saveTheme({ ...avond, id: id(count) }, 'house', false, EVERYTHING_LIVE)) count += 1;
  expect(count).toBeGreaterThan(5);
  expect(count).toBeLessThan(LIMITS_LOOKS.themes);
  const before = structuredClone(b.looks.state());
  const sent = b.sent.length;
  expect(b.looks.saveTheme({ ...avond, id: id(count) }, 'house', false, EVERYTHING_LIVE)).toBe(false);
  expect([b.looks.state(), b.sent.length]).toEqual([before, sent]);
  expect(new TextEncoder().encode(JSON.stringify(b.looks.state().live)).length).toBeLessThanOrEqual(LIVE_LIMITS.docBytes);
  // without anything that follows the theme is welcome, and what makes it smaller always is
  expect(b.looks.saveTheme({ ...avond, id: id(count) })).toBe(true);
  expect(b.looks.saveTheme({ ...avond, id: id(0) }, 'house', false, { seed: BY_SKY })).toBe(true);
});

test.each(['own', 'edit'] as const)('a theme in which as much follows something as may takes no more of it, and nothing has changed (%s)', (role) => {
  const b = followBed({ role, ...(role === 'edit' ? { hub: houseWith() } : {}) });
  expect(b.looks.saveTheme(own, 'house', false, EVERYTHING_LIVE)).toBe(true);
  const [before, kept, sent] = [structuredClone(b.looks.state()), new Map(b.items), b.sent.length];
  expect(b.looks.setFollow('theme', BY_SKY, own.id)).toBe(false);
  expect(b.looks.saveTheme({ ...own, name: 'Vol' }, 'house', false, { ...EVERYTHING_LIVE, seed: BY_SKY })).toBe(false);
  expect([b.looks.state(), b.items, b.sent.length]).toEqual([before, kept, sent]);
  // with one of them less there is room again, and the next start still knows all of it
  const { 'page-bg': _one, ...rest } = EVERYTHING_LIVE.both!;
  expect(b.looks.saveTheme(own, 'house', false, { both: rest })).toBe(true);
  expect(b.looks.setFollow('theme', BY_SKY, own.id)).toBe(true);
  expect(b.again().state().live).toEqual({ themes: { [own.id]: { both: rest, seed: BY_SKY } } });
  // something else for the base colour is not more of it
  expect(b.looks.setFollow('theme', BY_LAMP, own.id)).toBe(true);
});

test('the example house follows along and keeps nothing; leaving it clears it up', () => {
  const b = followBed();
  b.looks.saveTheme(own, 'house', false, PAGE_BY_SKY);
  b.looks.setFollow('device', BY_LAMP);
  const before = new Map(b.items);
  b.now.demo = true;
  expect([b.looks.state().live, b.looks.state().follow]).toEqual([{ themes: { [own.id]: PAGE_BY_SKY } }, { seed: BY_LAMP }]);
  b.looks.saveTheme(avond, 'house', false, { seed: BY_SKY });
  b.looks.setFollow('theme', null, own.id);
  b.looks.setFollow('device', BY_SKY);
  expect([b.looks.state().live, b.looks.state().follow]).toEqual([{ themes: { [own.id]: { both: PAGE_BY_SKY.both }, [avond.id]: { seed: BY_SKY } } }, { seed: BY_SKY }]);
  b.looks.setFollow('device', null);
  expect(b.looks.state().follow).toBeNull();
  expect(b.items).toEqual(before);
  b.now.demo = false;
  b.looks.leaveDemo();
  expect([b.looks.state().live, b.looks.state().follow]).toEqual([{ themes: { [own.id]: PAGE_BY_SKY } }, { seed: BY_LAMP }]);
});

test('a device that may only use sees everything and changes nothing', () => {
  const live: LooksLive = { house: { seed: BY_SKY }, themes: { [own.id]: PAGE_BY_SKY } };
  const b = followBed({ role: 'use', hub: houseWith(live) });
  expect([b.looks.state().live, b.follows()]).toEqual([live, ['house', 'sky']]);
  const published = b.now.published;
  for (const [place, id] of [['house'], ['device'], ['theme', own.id]] as const) for (const seed of [BY_LAMP, null]) expect(b.looks.setFollow(place, seed, id)).toBe(false);
  expect(b.looks.setFollowLamp({ deviceId: 'lamp-1' })).toBe(false);
  expect([b.looks.state().live, b.looks.state().follow, b.sent, b.kept('follow'), b.now.published]).toEqual([live, null, [], null, published]);
});

test('another tab changes what this device follows: it is read again', () => {
  const b = followBed();
  const other = b.again();
  other.setFollow('device', BY_SKY);
  expect(b.looks.state().follow).toBeNull();
  b.looks.reload();
  expect(b.looks.state().follow).toEqual({ seed: BY_SKY });
});

test('every choice of what follows is published, and what is the same is the same thing', () => {
  const b = followBed();
  const { published } = b.now;
  b.looks.setFollow('device', BY_SKY);
  b.looks.setFollowLamp({ deviceId: 'lamp-1' });
  expect(b.now.published).toBe(published + 2);
  expect(b.looks.state().follow).toBe(b.looks.state().follow);
});
