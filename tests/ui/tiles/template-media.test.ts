// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import type { TileSpec } from '../../../src/dashboard/types';
import type { HistorySeries, HistorySource, HomeyClient } from '../../../src/homey/client';
import type { Device } from '../../../src/homey/types';
import type { SeenFile } from '../../../src/files/types';
import type { TemplateRoom } from '../../../src/templates/room';
import type { UiContext } from '../../../src/ui/app/context';
import { createHistoryAccess, HISTORY_FRESH_MS } from '../../../src/ui/app/history';
import '../../../src/ui/parts/chart';
import type { MhChart } from '../../../src/ui/parts/chart';
import type { MhIcon } from '../../../src/ui/parts/icon';
import type { MhPhoto } from '../../../src/ui/parts/photo';
import '../../../src/ui/tiles/index';
import { createTile } from '../../../src/ui/tiles/registry';
import type { MhTemplateFace } from '../../../src/ui/tiles/template-face';
import { templateFaceStyles } from '../../../src/ui/tiles/template-styles';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import { cap, device } from '../../helpers/build';
import { tileOf, type TileCase, type TileKind } from '../../helpers/every-tile';
import { fakeFiles, filesContext } from '../../helpers/files';
import { inFace } from '../../helpers/template-texts';
import { templatesOf } from '../../helpers/templates-context';
import { fakeContext } from '../../helpers/ui-context';

const HOUR = 3_600_000;
const NOW = new Date(2026, 5, 15, 12, 34).getTime();

/** What the browser says of what is in sight, told by the test: everything is out of it until then. */
class Sight {
  static readonly all = new Set<Sight>();
  readonly targets = new Set<Element>();
  constructor(readonly told: (entries: { target: Element; isIntersecting: boolean }[]) => void) { Sight.all.add(this); }
  observe(target: Element): void { this.targets.add(target); }
  unobserve(target: Element): void { this.targets.delete(target); }
  disconnect(): void { this.targets.clear(); Sight.all.delete(this); }
}
const sees = (target: Element, isIntersecting = true): void => { for (const one of Sight.all) if (one.targets.has(target)) one.told([{ target, isIntersecting }]); };

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setInterval', 'clearInterval'] });
  Sight.all.clear();
  vi.stubGlobal('IntersectionObserver', Sight);
});
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const sensor = (id = 'k'): Device => device({ id, name: 'Klimaat', deviceClass: 'sensor', caps: [cap('measure_temperature', { title: 'Temperatuur', units: '°C', decimals: 1, value: 20.5 })] });
const sensorTile = (id = 'k', at = id): TileCase => ({ kind: 'sensor', device: sensor(id), spec: { kind: 'sensor', id: `t-${at}`, deviceId: id, size: 'single', capabilityId: 'measure_temperature', showCapabilityTitle: false } });
const sourceOf = (deviceId: string): HistorySource => ({ log: `homey:device:${deviceId}:measure_temperature`, kind: 'device', type: 'number', deviceId, capabilityId: 'measure_temperature' });
const past = (...values: (number | null)[]): HistorySeries => ({ start: NOW - 24 * HOUR, end: NOW, step: 300_000, updatesIn: null, points: values.map((value, at) => ({ at: NOW - (values.length - at) * HOUR, value })) });
/** A hub that remembers these sensors. */
const history = (series: HistorySeries | null = past(17.6, 23.1), ids: readonly string[] = ['k']) => ({ sources: vi.fn(async () => ids.map(sourceOf)), series: vi.fn(async () => series), switches: vi.fn(async () => null) });

const CHART = inFace('<chart fill="true"/>');
const photo = (name = 'avondmeer', more = ''): string => inFace(`<image src="asset:${name}"${more}/>`);

interface More { ctx?: Partial<UiContext>; room?: TemplateRoom; others?: Device[]; given?: Parameters<typeof templatesOf>[2] }

/** Tiles with this template on one dashboard. */
async function board(cases: readonly TileCase[], text: string, { ctx = {}, room, others = [], given = {} }: More = {}) {
  const fake = fakeContext([...new Map([...cases.flatMap((one) => one.device ?? []), ...others].map((one) => [one.id, one])).values()]);
  const templates = templatesOf((id) => fake.store.getDevice(id), { tpl: text }, { kinds: { any: 'tpl' }, ...given });
  Object.assign(fake.ctx, { templates: room ? { ...templates, room } : templates, ...ctx });
  const tiles = cases.map(({ spec }) => {
    const tile = createTile(spec, fake.ctx, 'comfortable') as TileElement;
    document.body.append(tile);
    return tile;
  });
  const settled = async (): Promise<void> => {
    for (let turn = 0; turn < 12; turn += 1) {
      await Promise.all(tiles.map((tile) => tile.updateComplete));
      await Promise.resolve();
    }
  };
  await settled();
  return { ...fake, tiles, settled };
}

const faceOf = (tile: Element): MhTemplateFace => tile.shadowRoot!.querySelector<MhTemplateFace>('mh-template-face')!;
const block = (tile: Element, kind: string): HTMLElement => faceOf(tile).shadowRoot!.querySelector<HTMLElement>(`.block.${kind}`)!;
/** What the block itself asks the dashboard for. */
const asks = (tile: Element, kind: 'chart' | 'image'): HTMLElement => block(tile, kind).querySelector<HTMLElement>(kind === 'chart' ? 'mh-template-chart' : 'mh-template-photo')!;
const chartOf = (tile: Element): MhChart | null => asks(tile, 'chart').shadowRoot!.querySelector<MhChart>('mh-chart');
const photoOf = (tile: Element): MhPhoto | null => asks(tile, 'image').shadowRoot!.querySelector<MhPhoto>('mh-photo');
const iconIn = (tile: Element): string | null => asks(tile, 'image').shadowRoot!.querySelector<MhIcon>('mh-icon')?.name ?? null;
const says = (tile: Element): string => asks(tile, 'chart').shadowRoot!.textContent!.replace(/\s+/g, ' ').trim();

describe('a chart', () => {
  test('is read once it comes into view, of the last 24 hours, with the value of now at its end', async () => {
    const hub = history();
    const { tiles: [tile], settled } = await board([sensorTile()], CHART, { ctx: { history: hub } });
    expect([hub.sources.mock.calls.length, hub.series.mock.calls.length, chartOf(tile!)]).toEqual([0, 0, null]);
    sees(asks(tile!, 'chart'));
    await settled();
    expect(hub.series.mock.calls).toEqual([[sourceOf('k'), 'last24Hours']]);
    expect(chartOf(tile!)).toMatchObject({ series: past(17.6, 23.1), nowValue: 20.5, area: true, readable: false, times: false, period: 'last24Hours', loading: false });
    expect(says(tile!)).toBe('');
  });

  test('has an area under its line only where the template says so', async () => {
    const { tiles: [tile], settled } = await board([sensorTile()], inFace('<chart/>'), { ctx: { history: history() } });
    sees(asks(tile!, 'chart'));
    await settled();
    expect(chartOf(tile!)!.area).toBe(false);
  });

  test('goes along with the value of now', async () => {
    const own = await board([sensorTile()], CHART, { ctx: { history: history() } });
    sees(asks(own.tiles[0]!, 'chart'));
    await own.settled();
    own.store.apply({ type: 'capability', deviceId: 'k', capabilityId: 'measure_temperature', value: 24, at: null });
    own.flush();
    await own.settled();
    expect(chartOf(own.tiles[0]!)!.nowValue).toBe(24);
  });

  test('ten tiles with the same device ask the hub once', async () => {
    const client = { listHistory: vi.fn(async () => [sourceOf('k')]), readSeries: vi.fn(async () => past(1, 2, 3)) };
    const { tiles, settled } = await board(Array.from({ length: 10 }, (_, at) => sensorTile('k', String(at))), CHART, {
      ctx: { history: createHistoryAccess({ client: () => client as unknown as HomeyClient, known: () => [], now: () => NOW }) },
    });
    for (const tile of tiles) sees(asks(tile, 'chart'));
    await settled();
    expect(tiles.map((tile) => chartOf(tile)?.series?.points.length)).toEqual(tiles.map(() => 3));
    expect([client.listHistory.mock.calls.length, client.readSeries.mock.calls.length]).toEqual([1, 1]);
  });

  test('the thirteenth in view is its number, and becomes a chart when one goes out of view', async () => {
    const ids = Array.from({ length: 13 }, (_, at) => `k${at}`);
    const hub = history(past(1, 2), ids);
    const { tiles, settled } = await board(ids.map((id) => sensorTile(id)), CHART, { ctx: { history: hub } });
    for (const tile of tiles) sees(asks(tile, 'chart'));
    await settled();
    expect(tiles.map((tile) => chartOf(tile) !== null)).toEqual([...Array.from({ length: 12 }, () => true), false]);
    expect(says(tiles[12]!)).toBe('20,5 °C');
    expect(hub.series).toHaveBeenCalledTimes(12);
    sees(asks(tiles[3]!, 'chart'), false);
    await settled();
    expect(chartOf(tiles[12]!)).not.toBeNull();
    // back in view it waits for a place itself
    sees(asks(tiles[3]!, 'chart'));
    await settled();
    expect([chartOf(tiles[3]!), says(tiles[3]!)]).toEqual([null, '20,5 °C']);
    // one that leaves the page gives its place away too
    tiles[5]!.remove();
    await settled();
    expect(chartOf(tiles[3]!)).not.toBeNull();
  });

  test('is its number where nothing is remembered of it, and never an empty place', async () => {
    const no = vi.fn(async () => { throw new Error('away'); });
    for (const [why, hub] of [
      ['no history', undefined], ['no log of it', history(past(1, 2), ['other'])], ['nothing at all', history(null)], ['nothing measured', history(past(null, null))],
      ['no connection', { ...history(), sources: vi.fn(async () => []) }], ['the logs fail', { ...history(), sources: no }], ['the series fails', { ...history(), series: no }],
    ] as const) {
      const { tiles: [tile], settled } = await board([sensorTile()], CHART, { ctx: hub ? { history: hub as never } : {} });
      sees(asks(tile!, 'chart'));
      await settled();
      expect([why, chartOf(tile!), says(tile!), asks(tile!, 'chart').hasAttribute('drawn')]).toEqual([why, null, '20,5 °C', false]);
      tile!.remove();
    }
  });

  test('keeps its place from the start, so nothing moves when it comes', async () => {
    const { tiles: [tile] } = await board([sensorTile()], CHART, { ctx: { history: history() } });
    expect(asks(tile!, 'chart').hasAttribute('drawn')).toBe(true);
    const { tiles: [without] } = await board([sensorTile()], CHART);
    expect([asks(without!, 'chart').hasAttribute('drawn'), says(without!)]).toEqual([false, '20,5 °C']);
  });

  test('takes the room there is, in a row as well, as a bar does', () => {
    const css = templateFaceStyles.cssText;
    expect(css).toMatch(/\.chart, \.slider, \.buttons \{ width: 100%; \}/);
    expect(css).toMatch(/:where\(\.row\) > :is\(\.bar, \.chart, [^{]*\{ flex: 1 1 var\(--target-min\); \}/);
  });

  test('is read again after a while and when the hub is back, but only in view', async () => {
    let back: () => void = () => {};
    const hub = { ...history(), onBack: vi.fn((run: () => void) => { back = run; return () => { back = () => {}; }; }) };
    const { tiles: [tile], settled } = await board([sensorTile()], CHART, { ctx: { history: hub } });
    const times = async (): Promise<number> => { await settled(); return hub.series.mock.calls.length; };
    vi.advanceTimersByTime(HISTORY_FRESH_MS);
    back();
    expect(await times()).toBe(0);
    sees(asks(tile!, 'chart'));
    expect(await times()).toBe(1);
    vi.advanceTimersByTime(HISTORY_FRESH_MS);
    expect(await times()).toBe(2);
    back();
    expect(await times()).toBe(3);
    sees(asks(tile!, 'chart'), false);
    vi.advanceTimersByTime(HISTORY_FRESH_MS);
    back();
    expect(await times()).toBe(3);
    tile!.remove();
    expect(vi.getTimerCount()).toBe(0);
  });

  test('what failed for a while takes nothing away', async () => {
    const hub = history();
    const { tiles: [tile], settled } = await board([sensorTile()], CHART, { ctx: { history: hub } });
    sees(asks(tile!, 'chart'));
    await settled();
    hub.sources.mockRejectedValueOnce(new Error('away'));
    vi.advanceTimersByTime(HISTORY_FRESH_MS);
    await settled();
    expect(chartOf(tile!)).not.toBeNull();
  });

  test('of another device is that of the other one', async () => {
    const text = '<template name="Proef" for="any"><slot name="buiten" label="Buiten" optional="true"/><face size="small"><chart of="buiten.measure_temperature"/></face></template>';
    const hub = history(past(4, 5), ['k', 'out']);
    const outside = { ...sensor('out'), capabilities: { measure_temperature: { ...sensor('out').capabilities['measure_temperature']!, value: 3 } } };
    const { tiles: [tile], settled } = await board([sensorTile()], text, { ctx: { history: hub }, others: [outside], given: { themeSlots: { own: { buiten: { deviceId: 'out' } } } } });
    sees(asks(tile!, 'chart'));
    await settled();
    expect(hub.series.mock.calls).toEqual([[sourceOf('out'), 'last24Hours']]);
    expect(chartOf(tile!)!.nowValue).toBe(3);
  });
});

describe('a photo', () => {
  const lamp = (at: number | string = 0): TileCase => { const own = tileOf('light'); return { ...own, spec: { ...own.spec, id: `t-${at}` } as TileSpec }; };
  const files = (list: Partial<SeenFile>[], off?: () => boolean): Partial<UiContext> => ({ files: filesContext(fakeFiles(list), off) });

  test('comes as the small version, once it is in view, and is let go of out of it', async () => {
    const own = files([{ name: 'avondmeer', id: 'a'.repeat(32) }]);
    const { tiles: [tile], settled } = await board([lamp()], photo(), { ctx: own });
    expect([photoOf(tile!), iconIn(tile!)]).toEqual([null, null]);
    sees(asks(tile!, 'image'));
    await settled();
    expect(photoOf(tile!)).toMatchObject({ src: `/api/file/${'a'.repeat(32)}?size=small`, fit: 'cover', away: false });
    expect(photoOf(tile!)!.shadowRoot!.querySelector('img')!.getAttribute('alt')).toBe('');
    expect(faceOf(tile!).getAttribute('aria-hidden')).toBe('true');
    expect(iconIn(tile!)).toBeNull();
    sees(asks(tile!, 'image'), false);
    await settled();
    expect(photoOf(tile!)!.away).toBe(true);
  });

  test('is one and the same picture to the browser each time it is seen, and no new one', async () => {
    const made: HTMLImageElement[] = [];
    const Real = window.Image;
    vi.stubGlobal('Image', class extends Real { constructor() { super(); made.push(this); } });
    onTestFinished(() => { vi.unstubAllGlobals(); });
    const own = files([{ name: 'avondmeer', id: 'd'.repeat(32) }]);
    for (let turn = 0; turn < 2; turn += 1) {
      const { tiles: [tile], settled } = await board([lamp()], photo(), { ctx: own });
      sees(asks(tile!, 'image'));
      await settled();
      const { src } = photoOf(tile!)!;
      for (let told = 0; told < 2; told += 1) photoOf(tile!)!.dispatchEvent(new CustomEvent('photo-shown', { detail: { src } }));
      tile!.remove();
      expect(made.map((picture) => picture.getAttribute('src'))).toEqual([src]);
    }
  });

  test('is shown whole where the template says so', async () => {
    const { tiles: [tile], settled } = await board([lamp()], photo('avondmeer', ' fit="contain"'), { ctx: files([{}]) });
    sees(asks(tile!, 'image'));
    await settled();
    expect(photoOf(tile!)!.fit).toBe('contain');
  });

  test('that is not there, waits, cannot be had here or looks like an alarm is the icon of the device, and so is every photo of the safe look', async () => {
    const without: Partial<UiContext> = files([{}]);
    vi.spyOn(without.files!.source, 'address').mockReturnValue(null);
    for (const [why, ctx] of [
      ['no files', {}], ['not there', files([{ name: 'anders' }])], ['lost', files([{ lost: 'missing' }])], ['an icon', files([{ kind: 'icon' }])], ['like an alarm', files([{ noTile: true }])], ['no address', without], ['the safe look', files([{}], () => true)],
    ] as const) {
      const { tiles: [tile], settled } = await board([lamp()], photo(), { ctx });
      sees(asks(tile!, 'image'));
      await settled();
      expect([why, photoOf(tile!), iconIn(tile!)]).toEqual([why, null, 'lightbulb']);
      tile!.remove();
    }
  });

  test('that does not load is the icon, never a broken picture, until the files change or it comes into view again', async () => {
    const source = fakeFiles([{}]);
    const { tiles: [tile], settled } = await board([lamp()], photo(), { ctx: { files: filesContext(source) } });
    const fails = async (): Promise<void> => {
      const { src } = photoOf(tile!)!;
      photoOf(tile!)!.dispatchEvent(new CustomEvent('photo-failed', { detail: { src } }));
      await settled();
    };
    sees(asks(tile!, 'image'));
    await settled();
    await fails();
    expect([photoOf(tile!), iconIn(tile!)]).toEqual([null, 'lightbulb']);
    sees(asks(tile!, 'image'), false);
    sees(asks(tile!, 'image'));
    await settled();
    expect(photoOf(tile!)).not.toBeNull();
    await fails();
    source.put([{}, { name: 'anders' }]);
    tile!.requestUpdate();
    await settled();
    expect(photoOf(tile!)).not.toBeNull();
  });

  test('the thirteenth that is another one is the icon, and comes when one goes; the same photo on more tiles counts once', async () => {
    const names = Array.from({ length: 13 }, (_, at) => `foto-${at}`);
    const text = (name: string): string => photo(name);
    const own = files(names.map((name) => ({ name })));
    // a template for each photo, all on one dashboard with one room
    const first = await board([lamp('same')], text(names[0]!), { ctx: own });
    const { room } = first.ctx.templates!;
    const rest = await Promise.all(names.map((name, at) => board([lamp(at)], text(name), { ctx: own, room })));
    const [same] = first.tiles;
    const tiles = rest.map((one) => one.tiles[0]!);
    const settled = async (): Promise<void> => { for (const one of rest) await one.settled(); };
    for (const tile of [same!, ...tiles]) sees(asks(tile, 'image'));
    await settled();
    await first.settled();
    expect(photoOf(same!)).not.toBeNull();
    expect(tiles.map((tile) => photoOf(tile) !== null)).toEqual([...Array.from({ length: 12 }, () => true), false]);
    expect(iconIn(tiles[12]!)).toBe('lightbulb');
    // the same photo is still in view on the other tile
    sees(asks(tiles[0]!, 'image'), false);
    await settled();
    expect(photoOf(tiles[12]!)).toBeNull();
    sees(asks(tiles[1]!, 'image'), false);
    await settled();
    expect(photoOf(tiles[12]!)).not.toBeNull();
  });
});

describe('an icon', () => {
  const icon = (tile: Element): MhIcon => block(tile, 'icon').querySelector<MhIcon>('mh-icon')!;
  const show = async (kind: TileKind, text: string, ctx: Partial<UiContext>, extra: Record<string, unknown> = {}, given: More['given'] = {}): Promise<MhIcon> => {
    const own = tileOf(kind);
    const { tiles: [tile] } = await board([{ ...own, spec: { ...own.spec, ...extra } as TileSpec }], inFace(text), { ctx, given });
    return icon(tile!);
  };
  const files = (more: Partial<SeenFile> = {}, off?: () => boolean): Partial<UiContext> => ({ files: filesContext(fakeFiles([{ name: 'lamp', kind: 'icon', id: 'b'.repeat(32), colours: ['#f4b400', '#3b6939'], ...more }]), off) });
  const address = `/api/file/${'b'.repeat(32)}`;

  test('from the files is drawn as it is, with the icon of the device under it for as long as it is not there', async () => {
    expect(await show('light', '<icon src="asset:lamp"/>', files())).toMatchObject({ name: 'lightbulb', file: { address, colours: true } });
  });

  test.each([[['#000000']], [[]], [undefined]])('from the files without colours of its own (%s) takes the colour of where it stands', async (colours) => {
    expect((await show('light', '<icon src="asset:lamp"/>', files({ colours }))).file).toEqual({ address, colours: false });
  });

  test('has one colour on a tile with a real state, and is never one of somebody else there', async () => {
    expect(await show('guard', '<icon src="asset:lamp"/>', files())).toMatchObject({ file: { address, colours: false } });
    expect((await show('guard', '<icon src="asset:lamp"/>', files({ other: true }))).file).toBeNull();
    expect(await show('light', '<icon src="asset:lamp"/>', files({ other: true }))).toMatchObject({ file: { address, colours: true } });
  });

  test('that is not there, looks like an alarm or is of the files in the safe look is the icon of the device', async () => {
    for (const [why, ctx] of [['no files', {}], ['not there', files({ name: 'anders' })], ['a photo', files({ kind: 'photo' })], ['like an alarm', files({ noTile: true })], ['the safe look', files({}, () => true)]] as const) {
      const own = await show('light', '<icon src="asset:lamp"/>', ctx);
      expect([why, own.name, own.file]).toEqual([why, 'lightbulb', null]);
    }
  });

  test('without a name is the one that was chosen for the tile, or the one the theme has for it; one with a name is that', async () => {
    const themed: Partial<UiContext> = { ...files(), style: { iconFiles: { lightbulb: { file: 'lamp', colours: true }, bolt: { file: 'lamp', colours: true } }, shape: null, ownLetters: false } };
    expect(await show('light', '<icon/>', files(), { iconFile: { file: 'lamp', colours: false } })).toMatchObject({ name: 'lightbulb', file: { address, colours: false } });
    expect(await show('light', '<icon/>', themed)).toMatchObject({ name: 'lightbulb', file: { address, colours: true } });
    expect(await show('light', '<icon name="bolt"/>', themed)).toMatchObject({ name: 'bolt', file: null });
    expect((await show('light', '<icon/>', files())).file).toBeNull();
    // a file of a template that cannot be used gives way to the same one
    expect(await show('light', '<icon src="asset:weg"/>', themed)).toMatchObject({ name: 'lightbulb', file: { address, colours: true } });
  });

  test('what the theme has for a lock follows the same rules', async () => {
    const name = (await show('guard', '<icon/>', {})).name as string;
    const themed = (more: Partial<SeenFile>): Partial<UiContext> => ({ ...files(more), style: { iconFiles: { [name]: { file: 'lamp', colours: true } }, shape: null, ownLetters: false } });
    expect(await show('guard', '<icon/>', themed({}))).toMatchObject({ file: { address, colours: false } });
    expect((await show('guard', '<icon/>', themed({ other: true }))).file).toBeNull();
  });
});
