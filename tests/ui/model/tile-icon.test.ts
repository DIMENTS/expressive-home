import { describe, expect, test } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import type { SeenFile } from '../../../src/files/types';
import type { Device } from '../../../src/homey/types';
import type { TileIconFile, TileLayout } from '../../../src/layout/types';
import type { StyleContext } from '../../../src/ui/app/context';
import type { IconName } from '../../../src/ui/icons/icons';
import { iconCut, tileIcon } from '../../../src/ui/model/tile-icon';
import type { TileState } from '../../../src/ui/model/tile-view';
import { cap, device } from '../../helpers/build';
import { fridges, guards } from '../../helpers/devices';
import { fakeFiles, filesContext } from '../../helpers/files';
import { fakeContext } from '../../helpers/ui-context';

const NO_STYLE: StyleContext = { iconFiles: {}, shape: null, ownLetters: false };
const LAMP = device({ id: 'lamp', name: 'Eettafel', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', value: true, setable: true })] });
const light = { kind: 'light', id: 'tile:lamp', deviceId: 'lamp', size: 'single', onoffCapabilityId: 'onoff', dimCapabilityId: null } as unknown as TileSpec;
const guard = (deviceId: string): TileSpec => ({ kind: 'guard', id: `tile:${deviceId}`, deviceId, size: 'single' } as TileSpec);

interface How {
  spec?: TileSpec; device?: Device; name?: IconName; danger?: boolean; files?: Partial<SeenFile>[];
  tile?: TileIconFile; themed?: StyleContext['iconFiles'];
}
/** What stands for an icon: the name of its file, or null for the one of the app; `colours` where it has its own. */
function chosen({ spec = light, name = 'lightbulb', danger = false, files = [{ name: 'kap' }, { name: 'bol' }], tile, themed = {}, ...more }: How = {}) {
  const own = 'device' in more ? more.device : LAMP;
  const fake = fakeContext(own ? [own] : []);
  const source = fakeFiles(files.map((file) => ({ kind: 'icon', ...file })));
  fake.ctx.files = filesContext(source);
  fake.ctx.style = { ...NO_STYLE, iconFiles: themed };
  const icon = tileIcon({ spec: tile ? { ...spec, iconFile: tile } as TileSpec : spec, ...(own ? { device: own } : {}), name, danger, ctx: fake.ctx });
  const asked = source.address.mock.calls.length;
  const file = source.view().files.find(({ id }) => icon.file?.address === source.address(id, 'whole'));
  return { name: icon.name, file: icon.file && [file?.name, icon.file.colours], kept: icon.kept, asked };
}
const file = (how: How) => chosen(how).file;

describe('which icon stands on a tile', () => {
  const both: How = { tile: { file: 'asset:kap' }, themed: { lightbulb: { file: 'asset:bol', colours: true } } };

  test('the one of the tile, then the one the theme has for that icon, then the icon itself', () => {
    expect(file(both)).toEqual(['kap', false]);
    expect(file({ themed: both.themed! })).toEqual(['bol', true]);
    expect(file({ themed: { light_group: both.themed!['lightbulb']! } })).toBeNull();
    expect(chosen()).toEqual({ name: 'lightbulb', file: null, kept: false, asked: 0 });
  });

  test('a file that is gone, is lost, is of another kind or may not lie on a tile is passed over for the next', () => {
    const files = (kap: Partial<SeenFile>[], bol: Partial<SeenFile> = {}): How => ({ ...both, files: [...kap, { name: 'bol', ...bol }] });
    for (const kap of [[], [{ name: 'kap', lost: 'missing' as const }], [{ name: 'kap', kind: 'photo' as const }], [{ name: 'kap', noTile: true as const }]]) {
      expect(file(files(kap))).toEqual(['bol', true]);
      expect(chosen(files(kap, { lost: 'key' }))).toMatchObject({ name: 'lightbulb', file: null, kept: false });
    }
  });

  test('one of the tile has its own colours only when that was chosen, and one of somebody else lies on an ordinary tile', () => {
    expect(file({ tile: { file: 'asset:kap', colours: true } })).toEqual(['kap', true]);
    expect(file({ tile: { file: 'asset:kap', colours: true }, files: [{ name: 'kap', from: 'package' }] })).toEqual(['kap', true]);
  });

  test('a tile that is stored says it itself, over what it is drawn with', () => {
    const { ctx } = fakeContext([LAMP]);
    ctx.files = filesContext(fakeFiles([{ name: 'kap', kind: 'icon' }]));
    const icon = (tile: Partial<TileLayout>) => tileIcon({ spec: light, tile: tile as TileLayout, device: LAMP, name: 'lightbulb', danger: false, ctx }).file;
    expect(icon({ iconFile: { file: 'asset:kap' } })).toEqual({ address: expect.any(String) as string, colours: false });
    expect(icon({})).toBeNull();
  });

  test('without files, a theme or a device it is the icon itself', () => {
    const { ctx } = fakeContext([]);
    expect(tileIcon({ spec: { ...light, iconFile: { file: 'asset:kap' } } as TileSpec, name: 'lightbulb', danger: false, ctx })).toEqual({ name: 'lightbulb', file: null, kept: false });
  });

  test('in alarm it is the one of the app that everybody knows, whatever was chosen', () => {
    expect(chosen({ ...both, danger: true })).toEqual({ name: 'lightbulb', file: null, kept: true, asked: 0 });
  });
});

test('where everything is as the app has it, no file stands for an icon, also not the one of the tile', () => {
  const { ctx } = fakeContext([LAMP]);
  ctx.files = filesContext(fakeFiles([{ name: 'kap', kind: 'icon' }]));
  const spec = { ...light, iconFile: { file: 'asset:kap' } } as TileSpec;
  const iconWith = (style: Partial<StyleContext>) => tileIcon({ spec, device: LAMP, name: 'lightbulb', danger: false, ctx: { ...ctx, style: { ...NO_STYLE, ...style } } });
  expect(iconWith({}).file).not.toBeNull();
  expect(iconWith({ plain: true })).toEqual({ name: 'lightbulb', file: null, kept: false });
});

describe('where a real state is said', () => {
  const smoke = device({ id: 'smoke', name: 'Rook', deviceClass: 'sensor', caps: [cap('alarm_smoke', { type: 'boolean', value: false }), cap('measure_temperature', { type: 'number', value: 19 })] });
  const ofSmoke = (kind: 'generic' | 'multi', ids: string[]): TileSpec => ({ kind, id: 'tile:smoke', deviceId: 'smoke', size: 'single', ...(kind === 'multi' ? { capabilityIds: ids } : { capabilityId: ids[0]! }) } as unknown as TileSpec);
  const fridge = Object.values(fridges)[0]!;
  const real: [string, TileSpec, Device | undefined][] = [
    ['a lock', guard('lock'), guards.lock], ['a lock that is gone', guard('lock'), undefined],
    ['a smoke alarm', ofSmoke('generic', ['alarm_smoke']), smoke], ['one among several values', ofSmoke('multi', ['measure_temperature', 'alarm_smoke']), smoke],
    ['a fridge', { kind: 'fridge', id: 'tile:fridge', deviceId: fridge.id, size: 'single' } as unknown as TileSpec, fridge],
  ];

  test.each(real)('%s has it in one colour, however it was chosen', (_, spec, own) => {
    expect(file({ spec, device: own as Device, tile: { file: 'asset:kap', colours: true } })).toEqual(['kap', false]);
    expect(file({ spec, device: own as Device, themed: { lightbulb: { file: 'asset:bol', colours: true } } })).toEqual(['bol', false]);
  });

  test.each(real)('%s has none of somebody else, also where a page may not know from whom it is', (_, spec, own) => {
    for (const mark of [{ from: 'package' as const }, { other: true as const }, { noTile: true as const }]) {
      expect(file({ spec, device: own as Device, tile: { file: 'asset:kap' }, themed: { lightbulb: { file: 'asset:bol', colours: false } }, files: [{ name: 'kap', ...mark }, { name: 'bol' }] })).toEqual(['bol', false]);
      expect(chosen({ spec, device: own as Device, tile: { file: 'asset:kap' }, files: [{ name: 'kap', ...mark }] })).toMatchObject({ file: null, kept: false });
    }
    expect(file({ spec, device: own as Device, tile: { file: 'asset:kap' }, files: [{ name: 'kap', from: 'house' }] })).toEqual(['kap', false]);
  });

  test('several values of which none is a real state may have its own colours', () => {
    expect(file({ spec: ofSmoke('multi', ['measure_temperature']), device: smoke, tile: { file: 'asset:kap', colours: true } })).toEqual(['kap', true]);
  });

  test('an icon that tells the state itself is only replaced by a file for that very icon', () => {
    const themed = { lock: { file: 'asset:kap', colours: false } };
    expect(chosen({ spec: guard('lock'), device: guards.lock, name: 'lock', themed })).toMatchObject({ name: 'lock', file: ['kap', false] });
    expect(chosen({ spec: guard('lock'), device: guards.lock, name: 'lock_open', themed })).toMatchObject({ name: 'lock_open', file: null });
  });
});

test('a drawing behind the icon goes with on and off, and never lies behind an alarm, attention or what does not answer', () => {
  const cuts = (off: string | null, on: string | null) => (['neutral', 'off', 'on', 'warn', 'danger', 'unavailable'] as TileState[]).map((state) => iconCut({ ...NO_STYLE, iconShape: { off, on } }, state));
  expect(cuts('data:off', 'data:on')).toEqual(['data:off', 'data:off', 'data:on', null, null, null]);
  expect(cuts(null, 'data:on')).toEqual([null, null, 'data:on', null, null, null]);
  expect(cuts('data:off', null)).toEqual(['data:off', 'data:off', null, null, null, null]);
  expect([iconCut(NO_STYLE, 'on'), iconCut(undefined, 'on')]).toEqual([null, null]);
});

test('a drawing of somebody else lies behind no icon that says a real state, for it could cut a lock open', () => {
  const style = { ...NO_STYLE, iconShape: { off: 'data:off', on: 'data:on' }, iconOther: { off: true, on: false } };
  expect([iconCut(style, 'off', true), iconCut(style, 'neutral', true), iconCut(style, 'on', true)]).toEqual([null, null, 'data:on']);
  expect([iconCut(style, 'off', false), iconCut(style, 'on', false)]).toEqual(['data:off', 'data:on']);
});
