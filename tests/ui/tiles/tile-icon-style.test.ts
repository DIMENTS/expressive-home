// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { TANK_LEVEL, type DeviceTileSpec, type TileSpec } from '../../../src/dashboard/types';
import type { SeenFile } from '../../../src/files/types';
import type { Device } from '../../../src/homey/types';
import type { TileIconFile } from '../../../src/layout/types';
import { defaultWall } from '../../../src/wall/settings';
import type { Room } from '../../../src/rooms/rooms';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import type { BoxContext, StyleContext } from '../../../src/ui/app/context';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import type { MhChip } from '../../../src/ui/parts/chip';
import type { MhIcon } from '../../../src/ui/parts/icon';
import '../../../src/ui/parts/chip';
import '../../../src/ui/parts/note';
import type { MhSnackbar } from '../../../src/ui/parts/snackbar';
import '../../../src/ui/parts/snackbar';
import type { MhRestScreen } from '../../../src/ui/screens/rest-screen';
import '../../../src/ui/screens/rest-screen';
import { MhRoomCard } from '../../../src/ui/screens/room-card';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import { deviceTileStyles, type TileElement } from '../../../src/ui/tiles/tile-base';
import { cap, device } from '../../helpers/build';
import { guards } from '../../helpers/devices';
import { everyTile, tileOf, type TileCase } from '../../helpers/every-tile';
import { fakeFiles, filesContext } from '../../helpers/files';
import { inside, mount } from '../../helpers/mount';
import { structure } from '../../helpers/structure';
import { fakeContext } from '../../helpers/ui-context';

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 5, 15, 12, 34), toFake: ['Date'] }); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

const flow = { id: 'flow', name: 'Alles uit', kind: 'flow' as const, startable: true };
const NO_STYLE: StyleContext = { iconFiles: {}, shape: null, ownLetters: false };
const [CUT_OFF, CUT_ON] = ['data:image/svg+xml,%3Csvg/%3E#off', 'data:image/svg+xml,%3Csvg/%3E#"on"'];
const CUTS: StyleContext = { ...NO_STYLE, iconShape: { off: CUT_OFF, on: CUT_ON } };

interface How { icon?: TileIconFile; photo?: string; style?: StyleContext; files?: Partial<SeenFile>[] }
async function drawn({ device: own, spec }: TileCase, { icon, photo, style, files = [] }: How = {}) {
  const fake = fakeContext(own ? [own] : [], {}, [flow]);
  const source = fakeFiles(files.map((file) => ({ kind: 'icon', ...file })));
  fake.ctx.files = filesContext(source);
  if (style) fake.ctx.style = style;
  const tile = createTile({ ...spec, ...(icon ? { iconFile: icon } : {}), ...(photo ? { photo } : {}) } as TileSpec, fake.ctx, 'comfortable') as TileElement;
  document.body.append(tile);
  await tile.updateComplete;
  const set = async (id: string, value: boolean): Promise<void> => {
    fake.store.apply({ type: 'capability', deviceId: own!.id, capabilityId: id, value, at: null });
    fake.flush();
    await tile.updateComplete;
  };
  const address = (name: string): string => source.address(source.view().files.find((file) => file.name === name)!.id, 'whole')!;
  return { ...fake, tile, source, set, address };
}
const iconOf = (tile: Element): MhIcon => inside<MhIcon>(tile, '.icon > mh-icon');
const lamp = (on = true): TileCase => {
  const own = device({ id: 'lamp', name: 'Eettafel', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', value: on, setable: true })] });
  return { kind: 'light', device: own, spec: { kind: 'light', id: 't-lamp', size: 'single', deviceId: 'lamp', onoffCapabilityId: 'onoff', dimCapabilityId: null } as unknown as TileSpec };
};
const lock = (locked = true): TileCase => {
  const own = structuredClone(guards.lock);
  own.capabilities['locked']!.value = locked;
  return { kind: 'guard', device: own, spec: { kind: 'guard', id: 't-lock', size: 'single', deviceId: own.id } as TileSpec };
};
const smoke = (going: boolean): TileCase => ({
  kind: 'generic', device: device({ id: 'smoke', name: 'Rook', deviceClass: 'sensor', caps: [cap('alarm_smoke', { type: 'boolean', value: going })] }),
  spec: { kind: 'generic', id: 't-smoke', size: 'single', deviceId: 'smoke', capabilityId: 'alarm_smoke' } as unknown as TileSpec,
});

test('a tile shows the file that was chosen for its icon, and the one of the theme where it has none; a photo goes before both', async () => {
  const files = [{ name: 'kap' }, { name: 'bol' }, { name: 'eettafel', kind: 'photo' as const }];
  const own = lamp();
  const name = iconOf((await drawn(own)).tile).name;
  const style = { ...NO_STYLE, iconFiles: { [name]: { file: 'asset:bol', colours: true } } };
  const one = await drawn(own, { files, style, icon: { file: 'asset:kap' } });
  expect(iconOf(one.tile).file).toEqual({ address: one.address('kap'), colours: false });
  const themed = await drawn(own, { files, style });
  expect([iconOf(themed.tile).file, iconOf(themed.tile).name, iconOf(themed.tile).set]).toEqual([{ address: themed.address('bol'), colours: true }, name, null]);
  const photo = await drawn(own, { files, style, photo: 'asset:eettafel' });
  expect(photo.tile.shadowRoot!.querySelectorAll('.icon > mh-icon')).toHaveLength(0);
});

test('in alarm there is only the icon that everybody knows, also on a tile that had one of its own, and it comes back after', async () => {
  const files = [{ name: 'kap' }, { name: 'gang', kind: 'photo' as const }];
  const s = await drawn(smoke(false), { files, icon: { file: 'asset:kap' }, style: CUTS });
  expect([iconOf(s.tile).file, iconOf(s.tile).set]).toEqual([{ address: s.address('kap'), colours: false }, null]);
  await s.set('alarm_smoke', true);
  expect([s.tile.state, iconOf(s.tile).file, iconOf(s.tile).set, s.tile.hasAttribute('icon-cut')]).toEqual(['danger', null, 'material', false]);
  await s.set('alarm_smoke', false);
  expect([iconOf(s.tile).file, iconOf(s.tile).set]).toEqual([{ address: s.address('kap'), colours: false }, null]);
  const photo = await drawn(smoke(true), { files, photo: 'asset:gang' });
  expect([photo.tile.shadowRoot!.querySelector('img'), iconOf(photo.tile).set]).toEqual([null, 'material']);
});

test('a lock with an icon of its own looks the same open and shut, in one colour, and says in words which it is', async () => {
  const files = [{ name: 'kap', from: 'house' as const }];
  const icon = { file: 'asset:kap', colours: true as const };
  const [shut, open] = [await drawn(lock(true), { files, icon }), await drawn(lock(false), { files, icon })];
  for (const s of [shut, open]) expect(iconOf(s.tile).file).toEqual({ address: s.address('kap'), colours: false });
  const words = (tile: Element): string => inside(tile, '.state').textContent!.trim();
  expect([words(shut.tile), words(open.tile)]).toEqual([shut.ctx.t('guard.locked'), shut.ctx.t('guard.unlocked')]);
  const other = await drawn(lock(true), { files: [{ name: 'kap', from: 'package' }], icon });
  expect([iconOf(other.tile).file, iconOf(other.tile).name]).toEqual([null, 'lock']);
});

test('a theme with an icon of its own for a shut lock alone leaves an open one the ordinary icon', async () => {
  const files = [{ name: 'kap' }];
  const style = { ...NO_STYLE, iconFiles: { lock: { file: 'asset:kap', colours: false } } };
  const s = await drawn(lock(true), { files, style });
  expect([iconOf(s.tile).name, iconOf(s.tile).file]).toEqual(['lock', { address: s.address('kap'), colours: false }]);
  await s.set('locked', false);
  expect([iconOf(s.tile).name, iconOf(s.tile).file]).toEqual(['lock_open', null]);
});

test('the small icon that says a real state beside a photo is never a file', async () => {
  const s = await drawn(lock(true), { files: [{ name: 'kap' }, { name: 'deur', kind: 'photo' }], photo: 'asset:deur', style: { ...NO_STYLE, iconFiles: { lock: { file: 'asset:kap', colours: false } } } });
  const stand = inside<MhIcon>(s.tile, '.state > mh-icon');
  expect([stand.name, stand.file]).toEqual(['lock', null]);
});

/** The declarations of every rule with this selector, by whether less motion is asked for. */
function rules(css: string, selector: string, still = false): string[] {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const media = /@media \(prefers-reduced-motion: reduce\) \{((?:[^{}]*\{[^{}]*\})*)\s*\}/g;
  const text = still ? [...plain.matchAll(media)].map((found) => found[1]).join('\n') : plain.replace(media, '');
  return [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, names]) => names!.split(/,(?![^(]*\))/).map((name) => name.trim()).includes(selector)).map(([, , body]) => body!);
}
const cardCss = MhRoomCard.styles.map((sheet) => sheet.cssText).join('\n');

test('the shape behind an icon follows the theme with on and off, and stays what it was in alarm, with attention and out of reach', () => {
  const tile = deviceTileStyles.cssText;
  const shape = (selector: string, still = false): string[] => rules(tile, selector, still).flatMap((body) => [...body.matchAll(/clip-path: ([^;]+);/g)].map((found) => found[1]!));
  const state = (name: string): string => `:host([state="${name}"]) .icon`;
  expect([shape('.icon'), shape(state('on')), shape(state('danger')), shape(state('warn')), shape(state('unavailable'))])
    .toEqual([['var(--shape-icon-off)'], ['var(--shape-icon-on)'], ['var(--shape-cookie)'], ['var(--shape-cookie)'], ['none']]);
  expect([shape(state('on'), true), shape(state('danger'), true), shape(state('warn'), true)]).toEqual([['var(--shape-icon-still)'], ['var(--shape-circle)'], ['var(--shape-circle)']]);
  expect(rules(tile, '.icon')[0]).toContain('clip-path var(--motion-spatial)');
});

test('the card of a room follows the same shapes', () => {
  const shape = (selector: string, still = false): string[] => rules(cardCss, selector, still).flatMap((body) => [...body.matchAll(/clip-path: ([^;]+);/g)].map((found) => found[1]!));
  expect([shape('.icon'), shape(':host([lit]) .icon'), shape(':host([lit]) .icon', true)]).toEqual([['var(--shape-icon-off)'], ['var(--shape-icon-on)'], ['var(--shape-icon-still)']]);
  expect(rules(cardCss, '.icon')[0]).toContain('clip-path var(--motion-spatial)');
});

test('a drawing of the house cuts the shape at once, without anything that moves', () => {
  for (const css of [deviceTileStyles.cssText, cardCss]) {
    const [cut, ...more] = rules(css, ':host([icon-cut]) .icon');
    expect(more).toEqual([]);
    expect(cut).toContain('clip-path: none;');
    expect(cut).toContain('mask: var(--_icon-cut) center / 100% 100% no-repeat;');
    expect(/transition: ([^;]+);/.exec(cut!)![1]).toBe('background-color var(--motion-effects), color var(--motion-effects)');
    // after the rules of on, also those for less motion: they are as strong
    expect(css.indexOf(':host([icon-cut]) .icon')).toBeGreaterThan(css.lastIndexOf('--shape-icon-still'));
  }
});

test('the drawing goes with on and off on a tile and on the card of a room, and away with the theme', async () => {
  const cut = (host: HTMLElement): [boolean, string] => [host.hasAttribute('icon-cut'), host.style.getPropertyValue('--_icon-cut')];
  const [off, on] = [`url("${CUT_OFF}")`, 'url("data:image/svg+xml,%3Csvg/%3E#%22on%22")'];
  const s = await drawn(lamp(false), { style: CUTS });
  expect(cut(s.tile)).toEqual([true, off]);
  await s.set('onoff', true);
  expect(cut(s.tile)).toEqual([true, on]);
  s.tile.ctx = { ...s.tile.ctx, style: NO_STYLE };
  await s.tile.updateComplete;
  expect(cut(s.tile)).toEqual([false, '']);

  const { device: own } = lamp(false);
  const fake = fakeContext([own!]);
  const room = { id: 'eetkamer', name: 'Eetkamer', icon: 'home', deviceIds: ['lamp'] } as unknown as Room;
  const card = await mount<MhRoomCard>('mh-room-card', { ctx: { ...fake.ctx, style: CUTS }, room });
  expect([card.lit, ...cut(card)]).toEqual([false, true, off]);
  fake.store.apply({ type: 'capability', deviceId: 'lamp', capabilityId: 'onoff', value: true, at: null });
  fake.flush();
  await card.updateComplete;
  expect([card.lit, ...cut(card)]).toEqual([true, true, on]);
});

test('a lock and an alarm sensor are not cut to a drawing of somebody else; a lamp is, and a lock to one of the house', async () => {
  const theirs: StyleContext = { ...CUTS, iconOther: { off: true, on: true } };
  const isCut = async (own: TileCase, style: StyleContext): Promise<boolean> => (await drawn(own, { style })).tile.hasAttribute('icon-cut');
  for (const own of [lock(true), lock(false), smoke(false)]) expect([await isCut(own, theirs), own.spec.id]).toEqual([false, own.spec.id]);
  expect([await isCut(lamp(false), theirs), await isCut(lamp(true), theirs), await isCut(lock(true), CUTS)]).toEqual([true, true, true]);
});

test('the card of a room is round behind its icon by itself, and shows a shape that somebody chose up to its corners', async () => {
  expect(rules(cardCss, '.icon')[0]).toContain('border-radius: var(--shape-full);');
  expect(rules(cardCss, ':host([icon-chosen]) .icon')).toEqual([expect.stringContaining('border-radius: 0;')]);
  const room = { id: 'eetkamer', name: 'Eetkamer', icon: 'home', deviceIds: [] } as unknown as Room;
  const { ctx } = fakeContext([]);
  const card = await mount<MhRoomCard>('mh-room-card', { ctx: { ...ctx, style: { ...NO_STYLE, iconChosen: true } }, room });
  expect(card.hasAttribute('icon-chosen')).toBe(true);
  card.ctx = { ...ctx, style: NO_STYLE };
  await card.updateComplete;
  expect(card.hasAttribute('icon-chosen')).toBe(false);
});

test('no choice of a theme makes a tile one that own CSS draws, and without one every tile is as it was', async () => {
  for (const own of everyTile()) {
    const files = [{ name: 'kap' }];
    const plain = await drawn(own, { files });
    const nothing = await drawn(own, { files, style: NO_STYLE });
    expect(structure(nothing.tile), own.kind).toBe(structure(plain.tile));
    expect([nothing.tile.hasAttribute('icon-cut'), nothing.tile.getAttribute('style')], own.kind).toEqual([false, plain.tile.getAttribute('style')]);
    const name = plain.tile.shadowRoot!.querySelector<MhIcon>('.icon > mh-icon')?.name ?? 'home';
    const all = await drawn(own, { files, style: { ...CUTS, iconFiles: { [name]: { file: 'asset:kap', colours: true } } } });
    expect([structure(all.tile), all.tile.shadowRoot!.querySelector('.tile.free')], own.kind).toEqual([structure(plain.tile), null]);
  }
});

test('a flow button and a widget, which have no shape behind an icon, are left alone', async () => {
  for (const kind of ['flow', 'widget'] as const) expect((await drawn(tileOf(kind), { style: CUTS })).tile.hasAttribute('icon-cut'), kind).toBe(false);
});

test('what else says an alarm, and the sign of a warning, have the icon that everybody knows: a value past its limit, a chip, the rest screen and the card of a room', async () => {
  const set = (host: Element, selector: string): MhIcon['set'] => inside<MhIcon>(host, selector).set;
  const chip = (tone: string, icon = 'home') => mount<MhChip>('mh-chip', { icon, tone });
  expect([set(await chip('alert'), 'mh-icon'), set(await chip('neutral', 'warning'), 'mh-icon'), set(await chip('neutral'), 'mh-icon')]).toEqual(['material', 'material', null]);

  const hot = device({ id: 'hot', name: 'Kast', deviceClass: 'sensor', caps: [cap('measure_temperature', { type: 'number', value: 60, units: '°C' })] });
  const past = async (level: 'warn' | 'alarm'): Promise<MhIcon['set']> => {
    const spec = { kind: 'sensor', id: 't-hot', size: 'single', deviceId: 'hot', capabilityId: 'measure_temperature', showCapabilityTitle: false, limits: { measure_temperature: { [level]: { above: 40 } } } } as unknown as DeviceTileSpec;
    const { tile, smart } = await drawn({ kind: 'sensor', device: hot, spec });
    smart.watch({ tiles: [{ spec, sectionId: 'own:a' }], sections: [] });
    tile.ctx = { ...tile.ctx };
    await tile.updateComplete;
    return set(tile, 'mh-icon.limit');
  };
  expect([await past('alarm'), await past('warn')]).toEqual(['material', 'material']);

  const [wet, tank] = [device({ id: 'leak', name: 'Badkamer', caps: [cap('alarm_water', { type: 'boolean', value: true })] }), device({ id: 'tank', name: 'Schoon water', caps: [cap('tank_level', { type: 'number', value: 5, units: '%' })] })];
  const { ctx } = fakeContext([wet, tank]);
  const props = { ctx, hero: null, battery: null, wall: { ...defaultWall(), on: true }, hub: { inside: null, outside: null, tanks: { tank: 'low' } }, now: new Date(2026, 5, 15, 12, 34) };
  const rest = await mount<MhRestScreen>('mh-rest-screen', props);
  expect([set(rest, '.pill.alarm mh-icon'), set(rest, '.pill.warn mh-icon')]).toEqual(['material', null]);

  const card = await mount<MhRoomCard>('mh-room-card', { ctx, room: { id: 'badkamer', name: 'Badkamer', icon: 'home', deviceIds: ['leak'] } as unknown as Room });
  expect(set(card, '.fact.danger mh-icon')).toBe('material');
});

test('so it has for each of several values, and where the dashboard says it over what own CSS draws', async () => {
  const air = device({ id: 'air', name: 'Slaapkamer', deviceClass: 'sensor', caps: [cap('measure_co2', { type: 'number', value: 1600, units: 'ppm' }), cap('measure_temperature', { type: 'number', value: 21, units: '°C' })] });
  const free: BoxContext = { ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, tile: 'all' } };
  const past = async (own: Device, spec: object, box?: BoxContext): Promise<TileElement> => {
    const { tile, smart, ctx } = await drawn({ kind: 'sensor', device: own, spec: spec as TileSpec });
    smart.watch({ tiles: [{ spec: spec as TileSpec, sectionId: 'own:a' }], sections: [] });
    tile.ctx = { ...ctx, ...(box ? { box } : {}) };
    await tile.updateComplete;
    return tile;
  };
  const sets = (tile: Element, selector: string): [string, MhIcon['set']][] => [...tile.shadowRoot!.querySelectorAll<MhIcon>(selector)].map(({ name, set }) => [name, set]);
  for (const [level, sign] of [['alarm', 'error'], ['warn', 'warning']] as const) {
    const tile = await past(air, { kind: 'multi', id: 'm', size: 'wide', deviceId: 'air', capabilityIds: ['measure_co2', 'measure_temperature'], limits: { measure_co2: { [level]: { above: 1000 } } } });
    expect(sets(tile, '.cell mh-icon'), level).toEqual([[sign, 'material']]);
  }
  // beside a state of its own, and at the top where a value stands
  const { device: water, spec: filled } = tileOf('tank');
  const beside = await past(water!, { ...filled, limits: { [TANK_LEVEL]: { warn: { above: 5 } } } }, free);
  expect(sets(beside, '.layer .front mh-icon')).toEqual([['warning', 'material']]);
  const above = await past(air, { kind: 'sensor', id: 's', size: 'single', deviceId: 'air', capabilityId: 'measure_co2', showCapabilityTitle: false, limits: { measure_co2: { warn: { above: 1000 } } } }, free);
  expect(sets(above, '.layer > .mark mh-icon')).toEqual([['warning', 'material']]);
  // a real state is in the set of the page: in none of them an open lock is like a shut one
  const { tile, ctx } = await drawn(lock());
  tile.ctx = { ...ctx, box: free };
  await tile.updateComplete;
  expect(sets(tile, '.layer .front mh-icon').map(([, set]) => set)).toEqual([null]);
});

test('a yellow pill on the rest screen that warns of a value, and a note and a message with that sign, have it as well', async () => {
  const hot = device({ id: 'hot', name: 'Kast', deviceClass: 'sensor', caps: [cap('measure_temperature', { type: 'number', value: 60, units: '°C' })] });
  const spec = { kind: 'sensor', id: 't-hot', size: 'single', deviceId: 'hot', capabilityId: 'measure_temperature', showCapabilityTitle: false, limits: { measure_temperature: { warn: { above: 40 } } } } as unknown as TileSpec;
  const { ctx, smart } = fakeContext([hot]);
  smart.watch({ tiles: [{ spec, sectionId: 'own:a' }], sections: [] });
  const rest = await mount<MhRestScreen>('mh-rest-screen', { ctx, hero: null, battery: null, wall: { ...defaultWall(), on: true }, hub: { inside: null, outside: null, tanks: {} }, now: new Date(2026, 5, 15, 12, 34) });
  const { name, set } = inside<MhIcon>(rest, '.pill.warn mh-icon');
  expect([name, set]).toEqual(['warning', 'material']);
  const note = async (icon: string): Promise<MhIcon['set']> => inside<MhIcon>(await mount('mh-note', { icon }), 'mh-icon').set;
  expect([await note('warning'), await note('info')]).toEqual(['material', null]);
  const snackbar = await mount<MhSnackbar>('mh-snackbar');
  const told = async (icon: 'warning' | 'delete'): Promise<MhIcon['set']> => { snackbar.show({ text: 'Let op', icon }); await snackbar.updateComplete; return inside<MhIcon>(snackbar, 'mh-icon').set; };
  expect([await told('warning'), await told('delete')]).toEqual(['material', null]);
});

test('at night an alarm on the rest screen has it too', async () => {
  const { ctx } = fakeContext([device({ id: 'leak', name: 'Badkamer', caps: [cap('alarm_water', { type: 'boolean', value: true })] })]);
  const rest = await mount<MhRestScreen>('mh-rest-screen', { ctx, hero: null, battery: null, wall: { ...defaultWall(), on: true }, night: true, hub: { inside: null, outside: null, tanks: {} }, now: new Date(2026, 5, 15, 12, 34) });
  expect(inside<MhIcon>(rest, '.faint mh-icon').set).toBe('material');
});
