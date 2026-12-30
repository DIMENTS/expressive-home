// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import type { SeenFile } from '../../../src/files/types';
import type { Device } from '../../../src/homey/types';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import type { ShownDensity } from '../../../src/theme/types';
import type { BoxContext } from '../../../src/ui/app/context';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import { deviceTileStyles, type TileElement } from '../../../src/ui/tiles/tile-base';
import { cap, device } from '../../helpers/build';
import { guards } from '../../helpers/devices';
import { everyTile, tileOf, type TileCase, type TileKind } from '../../helpers/every-tile';
import { fakeFiles, filesContext } from '../../helpers/files';
import { inside } from '../../helpers/mount';
import { structure } from '../../helpers/structure';
import { fakeContext } from '../../helpers/ui-context';

beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 5, 15, 12, 34), toFake: ['Date'] }); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); vi.unstubAllGlobals(); });

const flow = { id: 'flow', name: 'Alles uit', kind: 'flow' as const, startable: true };
const DENSITIES: readonly ShownDensity[] = ['comfortable', 'compact', 'phone'];
/** Those with no place for a photo: no device, no icon, or a picture of their own. */
const NEVER: readonly TileKind[] = ['tank', 'camera', 'flow', 'widget'];
const PHOTO = 'asset:eettafel';
const ALL_FREE: BoxContext = { ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, tile: 'all' } };

interface How { density?: ShownDensity; box?: BoxContext; files?: Partial<SeenFile>[] }
/** A tile on the page with a photo of its device, and the files of the house. */
async function drawn({ device: own, spec }: TileCase, { density = 'comfortable', box, files = [{ name: 'eettafel' }] }: How = {}, photo: string | undefined = PHOTO) {
  const fake = fakeContext(own ? [own] : [], {}, [flow]);
  const source = fakeFiles(files);
  fake.ctx.files = filesContext(source);
  if (box) fake.ctx.box = box;
  const tile = createTile({ ...spec, ...(photo ? { photo } : {}) } as TileSpec, fake.ctx, density) as TileElement;
  document.body.append(tile);
  await tile.updateComplete;
  /** As the app does when any answer about a file can be another one. */
  const again = async (): Promise<void> => { tile.ctx = { ...tile.ctx }; await tile.updateComplete; };
  return { ...fake, tile, source, again };
}
const photos = (tile: Element): HTMLImageElement[] => [...tile.shadowRoot!.querySelectorAll('img')];
const photoOf = (tile: Element): HTMLImageElement => inside<HTMLImageElement>(tile, '.icon > img');
const parts = (element: Element): string[] => (element.getAttribute('part') ?? '').split(' ').filter(Boolean);
const label = (tile: Element): string | null => inside(tile, '[role="button"]').getAttribute('aria-label');
/** The icons in the line of the state. */
const inLine = (tile: Element): (string | null)[] => [...tile.shadowRoot!.querySelectorAll('.state > mh-icon')].map((icon) => icon.getAttribute('name'));
const css = deviceTileStyles.cssText.replace(/\/\*[\s\S]*?\*\//g, '');

test('every kind with an icon shows the photo of its device in its place, small, only when it comes into view, and with the same name for a screen reader', async () => {
  for (const own of everyTile()) {
    for (const density of DENSITIES) {
      const at = `${own.kind} ${density}`;
      const { tile, source } = await drawn(own, { density });
      if (NEVER.includes(own.kind)) {
        expect([photos(tile).length, source.address.mock.calls.length], at).toEqual([0, 0]);
        continue;
      }
      const photo = photoOf(tile);
      expect(photos(tile), at).toEqual([photo]);
      expect(['src', 'loading', 'decoding', 'alt'].map((name) => photo.getAttribute(name)), at).toEqual([expect.stringMatching(/^\/api\/file\/[0-9a-f]{32}\?size=small$/), 'lazy', 'async', '']);
      // told that it is lazy before it has an address: else it is fetched at once
      expect(photo.getAttributeNames().indexOf('loading'), at).toBeLessThan(photo.getAttributeNames().indexOf('src'));
      expect(parts(photo)[0], at).toBe('tile-picture');
      expect(tile.shadowRoot!.querySelector('.icon > mh-icon'), at).toBeNull();
      const { tile: plain } = await drawn(own, { density }, '');
      expect(label(tile), at).toBe(label(plain));
      document.body.replaceChildren();
    }
  }
});

const lamp = (on: boolean): TileCase => {
  const own = tileOf('light');
  own.device!.capabilities['onoff']!.value = on;
  return own;
};
const heat = (more: Partial<TileSpec>): TileCase => ({ kind: 'sensor', device: tileOf('sensor').device, spec: { ...tileOf('sensor').spec, ...more } as TileSpec });

test('off, on, past a limit and out of reach: the photo is there, in the shape of the icon', async () => {
  const away = lamp(true);
  away.device!.available = false;
  for (const [own, state, named] of [[lamp(false), 'off', 'off'], [lamp(true), 'on', 'on'], [tileOf('sensor'), 'neutral', 'off'], [away, 'unavailable', 'unavailable']] as const) {
    const { tile } = await drawn(own);
    expect([tile.state, parts(photoOf(tile))]).toEqual([state, ['tile-picture', named]]);
  }
  const past = await drawn(heat({ limits: { measure_temperature: { warn: { above: 5 } } } } as Partial<TileSpec>));
  past.smart.watch({ tiles: [{ spec: past.tile.spec, sectionId: 'own:a' }], sections: [] });
  await past.again();
  expect([past.tile.state, parts(photoOf(past.tile)), inLine(past.tile)]).toEqual(['warn', ['tile-picture', 'warn'], ['warning']]);
  // the icon cuts it, and has a plain round edge out of reach; that ring stays in sight
  expect(css).toMatch(/\.picture \{[^}]*object-fit: cover;[^}]*border-radius: inherit;/);
  expect(css).toMatch(/\.icon:has\(> \.picture\) \{ grid-template: minmax\(0, 1fr\) \/ minmax\(0, 1fr\); \}/);
  expect(css).toMatch(/:host\(\[state="unavailable"\]\) \.picture \{[^}]*var\(--tile-unavailable-ring\)/);
  // a little darker while it is off, and only then
  expect(css.match(/[^{}]*\{ filter:[^}]*\}/g)!.map((rule) => rule.trim())).toEqual([':host([state="off"]) .picture { filter: brightness(var(--tile-picture-off)); }']);
  expect(Number(rustigExpressive.components['tile-picture-off'])).toBeLessThan(1);
});

const smoke = (raised: boolean): TileCase => {
  const own = device({ id: 'smoke', name: 'Keuken', deviceClass: 'sensor', caps: [cap('alarm_smoke', { type: 'boolean', value: raised, title: 'Rook' })] });
  return { kind: 'generic', device: own, spec: { kind: 'generic', id: 't-smoke', size: 'single', deviceId: 'smoke', capabilityId: 'alarm_smoke' } as TileSpec };
};

test('in alarm it is the tile every alarm has, without a photo or a part for one; after it the photo is back', async () => {
  for (const box of [undefined, ALL_FREE]) {
    for (const density of DENSITIES) {
      const { tile, store, flush } = await drawn(smoke(true), { density, ...(box ? { box } : {}) });
      const { tile: plain } = await drawn(smoke(true), { density, ...(box ? { box } : {}) }, '');
      expect(tile.state).toBe('danger');
      expect(structure(tile)).toBe(structure(plain));
      expect(tile.shadowRoot!.querySelector('img, [part~="tile-picture"]')).toBeNull();
      store.apply({ type: 'capability', deviceId: 'smoke', capabilityId: 'alarm_smoke', value: false, at: null });
      flush();
      await tile.updateComplete;
      expect(photos(tile)).toEqual([photoOf(tile)]);
      document.body.replaceChildren();
    }
  }
});

test('a limit that makes it an alarm takes the photo away as well', async () => {
  const s = await drawn(heat({ limits: { measure_temperature: { alarm: { above: 5 } } } } as Partial<TileSpec>));
  s.smart.watch({ tiles: [{ spec: s.tile.spec, sectionId: 'own:a' }], sections: [] });
  await s.again();
  expect([s.tile.state, photos(s.tile)]).toEqual(['danger', []]);
});

test('a photo that is not there, is no photo, or is not for a tile: the icon', async () => {
  const { tile: plain } = await drawn(lamp(true), {}, '');
  for (const [files, photo] of [
    [[], PHOTO], [[{ name: 'eettafel', kind: 'icon' }], PHOTO], [[{ name: 'eettafel', lost: 'key' }], PHOTO], [[{ name: 'eettafel', noTile: true }], PHOTO],
  ] as [Partial<SeenFile>[], string][]) {
    const { tile } = await drawn(lamp(true), { files }, photo);
    expect(structure(tile), JSON.stringify(files)).toBe(structure(plain));
  }
  // nor where there are no files at all
  const { tile } = await drawn(lamp(true));
  const { files: _files, ...without } = tile.ctx;
  tile.ctx = without;
  await tile.updateComplete;
  expect(structure(tile)).toBe(structure(plain));
});

test('a device that is gone keeps the icon that says so', async () => {
  const { tile } = await drawn({ ...lamp(true), device: null });
  expect([photos(tile), inside(tile, '.icon > mh-icon').getAttribute('name')]).toEqual([[], 'link_off']);
});

test('a photo that comes later, gets other contents or goes is drawn anew', async () => {
  const { tile, source, again } = await drawn(lamp(true), { files: [] });
  source.put([{ name: 'eettafel' }]);
  await again();
  const first = photoOf(tile).getAttribute('src');
  source.put([{ name: 'eettafel', id: 'f'.repeat(32) }]);
  await again();
  expect([first === null, photoOf(tile).getAttribute('src')]).toEqual([false, `/api/file/${'f'.repeat(32)}?size=small`]);
  source.put([]);
  await again();
  expect(photos(tile)).toEqual([]);
});

test('a photo that does not load gives the icon back, until the files change or the hub answers again', async () => {
  const { tile, source, state, again } = await drawn(lamp(true));
  const { tile: plain } = await drawn(lamp(true), {}, '');
  const fails = async (): Promise<void> => { photoOf(tile).dispatchEvent(new Event('error')); await tile.updateComplete; };
  await fails();
  expect(structure(tile)).toBe(structure(plain));
  // drawn again for something else it is not asked for again
  tile.density = 'compact';
  await tile.updateComplete;
  await again();
  expect(photos(tile)).toEqual([]);
  source.put([{ name: 'eettafel' }]);
  await again();
  expect(photos(tile)).toHaveLength(1);
  await fails();
  state.route = null;
  await again();
  expect(photos(tile)).toEqual([]);
  state.route = 'local';
  await again();
  expect(photos(tile)).toHaveLength(1);
});

test('a tile that own CSS draws has the photo once, in what that CSS reaches, and not in its unseen copies', async () => {
  const lock = { kind: 'guard', device: structuredClone(guards.lock), spec: { kind: 'guard', id: 't-lock', size: 'single', deviceId: guards.lock.id } } as TileCase;
  for (const own of [...everyTile().filter(({ kind }) => !NEVER.includes(kind)), lock]) {
    for (const density of DENSITIES) {
      const { tile } = await drawn(own, { density, box: ALL_FREE });
      const at = `${own.device!.name} ${density}`;
      expect(tile.shadowRoot!.querySelector('.inside'), at).not.toBeNull();
      const [photo, ...more] = photos(tile);
      expect([photo?.closest('.inside') !== null, more, parts(photo!).slice(0, 1), parts(photo!).includes('free')], at).toEqual([true, [], ['tile-picture'], true]);
      expect(tile.shadowRoot!.querySelectorAll('.keep .icon > mh-icon').length, at).toBeGreaterThan(0);
      document.body.replaceChildren();
    }
  }
});

/** A tile of a lock, a door or an alarm. */
const guarded = (own: Device, value?: unknown): TileCase => {
  const copy = structuredClone(own);
  if (value !== undefined) for (const one of Object.values(copy.capabilities)) if (['locked', 'garagedoor_closed'].includes(one.baseId)) one.value = value as boolean;
  return { kind: 'guard', device: copy, spec: { kind: 'guard', id: `t-${own.id}`, size: 'single', deviceId: own.id } as TileSpec };
};

test('what has a real state says it with its icon before the words once a photo stands in its place; a lamp does not', async () => {
  for (const [own, icon] of [[guarded(guards.lock, true), 'lock'], [guarded(guards.lock, false), 'lock_open'], [guarded(guards.garage, true), 'garage_home'], [guarded(guards.lock, null), 'info']] as const) {
    for (const density of DENSITIES) {
      const { tile } = await drawn(own, { density });
      const line = inside(tile, '.state');
      expect([inLine(tile), line.firstElementChild!.localName, line.textContent!.trim() !== ''], `${icon} ${density}`).toEqual([[icon], 'mh-icon', true]);
      const { tile: plain } = await drawn(own, { density }, '');
      expect([inLine(plain), line.textContent!.trim()]).toEqual([[], inside(plain, '.state').textContent!.trim()]);
    }
  }
  for (const own of [lamp(true), lamp(false), tileOf('climate')]) expect(inLine((await drawn(own)).tile)).toEqual([]);
  // without the photo the icon itself says it
  const { tile } = await drawn(guarded(guards.lock, true));
  photoOf(tile).dispatchEvent(new Event('error'));
  await tile.updateComplete;
  expect(inLine(tile)).toEqual([]);
});

test('that icon stands before a value past its limit as well, and by itself where there are no words', async () => {
  const door = device({ id: 'shed', name: 'Schuur', deviceClass: 'garagedoor', caps: [cap('windowcoverings_set', { value: 0.4, min: 0, max: 1, units: '%' }), cap('measure_temperature', { value: 30, units: '°C' })] });
  const spec = { kind: 'sensor', id: 't-shed', size: 'single', deviceId: 'shed', capabilityId: 'windowcoverings_set', showCapabilityTitle: false, limits: { windowcoverings_set: { warn: { above: 0.1 } } } } as unknown as TileSpec;
  const s = await drawn({ kind: 'sensor', device: door, spec });
  expect(inLine(s.tile)).toEqual(['garage_home']);
  s.smart.watch({ tiles: [{ spec: s.tile.spec, sectionId: 'own:a' }], sections: [] });
  await s.again();
  expect(inLine(s.tile)).toEqual(['garage_home', 'warning']);
});
