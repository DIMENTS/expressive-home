// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import '../../../src/ui/screens/rest-screen';
import type { MhRestScreen } from '../../../src/ui/screens/rest-screen';
import type { HeroSpec } from '../../../src/dashboard/types';
import type { SeenFile } from '../../../src/files/types';
import type { Device } from '../../../src/homey/types';
import { createTranslate } from '../../../src/i18n';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import { BUILT_IN } from '../../../src/theme/look';
import { coloursOf, contrastOf, legibility, mix, type Rgba } from '../../../src/theme/legible';
import { lightMapOf, lightText, type LightMap } from '../../../src/theme/photo-light';
import { rustigExpressive } from '../../../src/theme/rustig-expressive';
import { styleOf, type Style } from '../../../src/theme/styles';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import type { MhPhotoFrame } from '../../../src/ui/parts/photo-frame';
import type { MhPhoto } from '../../../src/ui/parts/photo';
import { coloursOn, greyOnPhoto } from '../../../src/ui/model/backdrop-view';
import { REST_STEP, fadeOf, focusBeside, restUnit, roomForText } from '../../../src/ui/model/frame-layout';
import { shiftAt } from '../../../src/ui/model/rest-view';
import { RUSTIG_STYLE } from '../../../src/ui/apply-theme';
import { defaultFrame, defaultWall, emptyWallHub } from '../../../src/wall/settings';
import { slideAt, slidesOf } from '../../../src/wall/frame';
import { cap, device } from '../../helpers/build';
import { fakeFiles, filesContext } from '../../helpers/files';
import { LIGHT_SKY, WIRE, closely, darkForest, drawn, lightWires, plain, whiteBeach, wires, type Paint, type Picture } from '../../helpers/light-photos';
import { mount } from '../../helpers/mount';
import { structure } from '../../helpers/structure';
import { fakeContext } from '../../helpers/ui-context';

const NOW = new Date(2026, 10, 24, 14, 43);
const MINUTE = 60_000;
const BATTERY = { deviceId: 'accu', capabilityId: 'battery_soc' };
const SEED = rustigExpressive.color.defaultSeed;

const mapOf = (picture: Picture, width = 1920, height = 1200, step?: number): LightMap => {
  const small = drawn(picture, width, height, 96, step);
  return lightMapOf(small.pixels, small.width, small.height, closely(picture, width, height, step));
};
/** With something dark in it, so small that every place has some. */
const speckled = (picture: Picture, dark: Paint = [26, 30, 24]): Picture => (x, y) => ((Math.floor(x * 48) + Math.floor(y * 30)) % 2 === 0 ? dark : picture(x, y));
const [BEACH, WOODS, SNOW] = [mapOf(whiteBeach), mapOf(darkForest), mapOf(plain('#ffffff'))];
/** A white beach with dark grass on it, and white snow with rocks: light and dark in every place. */
const [GRASS, ROCKS] = [mapOf(speckled(whiteBeach)), mapOf(speckled(plain('#ffffff')))];

/** Where everything on the page stands: the corners, and the photo a little over the edges. */
let boxes: Record<string, [x: number, y: number, width: number, height: number]>;
/** What a test wants to know, or to say itself, of something whose place is asked. */
let asked: (element: HTMLElement) => [x: number, y: number, width: number, height: number] | null;
/** Where the letters of a line are, by what the line is; a line without them is as large as its corner. */
let lines: Record<string, [left: number, top: number, right: number, bottom: number]>;
/** The photos the browser cannot show. */
let broken: Set<string>;
const turn = async (): Promise<void> => { for (let i = 0; i < 40; i += 1) await Promise.resolve(); };

beforeEach(() => {
  boxes = { place: [64, 56, 180, 26], now: [64, 560, 330, 190], value: [1130, 700, 86, 44], photo: [-4, -4, 1288, 808] };
  asked = () => null;
  lines = {};
  broken = new Set();
  vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 800);
  vi.spyOn(HTMLImageElement.prototype, 'decode').mockImplementation(function (this: HTMLImageElement) {
    return broken.has(this.getAttribute('src')!) ? Promise.reject(new DOMException('', 'EncodingError')) : Promise.resolve();
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const name = this.localName === 'mh-photo' ? 'photo' : this.classList.contains('corner') ? this.classList[1]! : '';
    return new DOMRect(...asked(this) ?? boxes[name] ?? [0, 0, 0, 0]);
  });
});
beforeEach(() => {
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockImplementation(function (this: Range) {
    const line = this.startContainer as HTMLElement;
    const own = lines[line.classList[0]!];
    if (own) return new DOMRect(own[0], own[1], own[2] - own[0], own[3] - own[1]);
    return new DOMRect(...boxes[line.closest('.corner')!.classList[1]!]!);
  });
});
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const home = (): Device[] => [
  device({ id: 'accu', name: 'Accu', deviceClass: 'battery', caps: [cap('battery_soc', { units: '%', value: 76 }), cap('time_to_go', { units: 'min', value: 840 })] }),
  device({ id: 'sun', name: 'Zon', deviceClass: 'solarpanel', caps: [cap('measure_power', { units: 'W', value: 412 })] }),
  device({ id: 'room', name: 'Kamer', caps: [cap('measure_temperature', { units: '°C', value: 21.4 })] }),
  device({ id: 'yard', name: 'Tuin', caps: [cap('measure_temperature', { units: '°C', value: 8.2 })] }),
  device({ id: 'leak', name: 'Badkamer', caps: [cap('alarm_water', { type: 'boolean', value: false, title: 'Wateralarm' })] }),
  device({ id: 'smoke', name: 'Keuken', caps: [cap('alarm_smoke', { type: 'boolean', value: false, title: 'Rook' })] }),
  device({ id: 'tank', name: 'Schoon water', caps: [cap('tank_level', { units: '%', value: 50 })] }),
  ...['Zender', 'Knop', 'Deur'].map((name) => device({ id: name, name, caps: [cap('alarm_battery', { type: 'boolean', value: false, title: 'Batterij' })] })),
];
const HERO: HeroSpec = {
  kind: 'battery', deviceIds: ['accu', 'sun'], primary: BATTERY, timeToGo: { deviceId: 'accu', capabilityId: 'time_to_go' },
  stats: [{ role: 'solar', ref: { deviceId: 'sun', capabilityId: 'measure_power' } }],
};
const SOLAR: HeroSpec = { kind: 'solar', deviceIds: ['sun'], primary: { deviceId: 'sun', capabilityId: 'measure_power' }, timeToGo: null, stats: [] };
const [INSIDE, OUTSIDE] = ['room', 'yard'].map((deviceId) => ({ deviceId, capabilityId: 'measure_temperature' }));
const LEAK = ['leak', 'alarm_water', true] as const;

type Frame = NonNullable<MhRestScreen['frame']>;
const NAMES = ['duin', 'zee', 'bos', 'dorp'];
const lying = (...files: string[]): Frame['photos'] => files.map((file) => ({ file: `asset:${file}`, upright: false }));
const frameOf = (more: Partial<Frame> = {}): Frame => ({ name: 'Zomer', photos: lying(...NAMES), seed: 'album-1', settings: { ...defaultFrame(), order: 'order' }, pairs: true, ...more });
const LYING = { width: 1920, height: 1200 };

interface Given extends Partial<MhRestScreen> { files?: Partial<SeenFile>[]; light?: Record<string, LightMap>; weather?: boolean; devices?: Device[] }

/** The rest screen with an album; the photos are the browser's own business. */
async function setup({ files = NAMES.map((name) => ({ name, ...LYING })), light = {}, weather = false, devices = home(), ...props }: Given = {}) {
  const fake = fakeContext(devices);
  const source = fakeFiles(files, {}, Object.fromEntries(files.map(({ name }) => [name!, lightText(light[name!] ?? WOODS!)])));
  fake.ctx.files = filesContext(source);
  if (weather) {
    const { readWeather } = await import('../../../src/widgets/weather');
    const value = readWeather({ when: NOW.toISOString(), iconId: 'clouds_light_night', state: 'x', temperature: 7.6, temperatureMax: 12.4, temperatureMin: 3, forecast: [], forecastHourly: [] });
    fake.ctx.widgets = { boards: () => [], openBoard: () => {}, weather: { get: () => null, refresh: () => {}, listen: (fn: (s: unknown) => void) => { fn({ value, at: Date.now(), error: null }); return () => {}; } } as never };
  }
  const element = await mount<MhRestScreen>('mh-rest-screen', {
    ctx: fake.ctx, hero: HERO, battery: BATTERY, wall: { ...defaultWall(), on: true }, hub: emptyWallHub(), now: NOW, baseSeed: SEED, frame: frameOf(), ...props,
  });
  await turn();
  const all = (selector: string) => [...element.shadowRoot!.querySelectorAll<HTMLElement>(selector)];
  const text = (selector: string) => all(selector).map((e) => e.textContent!.replace(/\s+/g, ' ').trim());
  const report = async (deviceId: string, capabilityId: string, value: unknown) => {
    fake.store.apply({ type: 'capability', deviceId, capabilityId, value: value as number, at: null });
    fake.flush();
    await turn();
  };
  const change = async (next: Partial<MhRestScreen>) => { Object.assign(element, next); await turn(); };
  /** Goes on to another minute, as the wall does. */
  const pass = async (minutes: number) => { await vi.advanceTimersByTimeAsync(minutes * MINUTE); await change({ now: new Date(Date.now()) }); };
  const frame = () => element.shadowRoot!.querySelector<MhPhotoFrame>('mh-photo-frame');
  /** The names of the photos that are seen. */
  const seen = (): string[] => [...frame()?.shadowRoot!.querySelectorAll<MhPhoto>('.on mh-photo') ?? []].map((photo) => source.view().files.find(({ id }) => photo.src?.includes(id))?.name ?? 'none');
  const shade = (corner: string): number => Number(all(`.corner.${corner}`)[0]!.style.getPropertyValue('--_shade'));
  const glow = (corner: string): number => Number(all(`.corner.${corner}`)[0]!.style.getPropertyValue('--_glow'));
  /** Which letters a corner has, and how strong the shade and the light behind them are. */
  const look = (corner: string) => [all(`.corner.${corner}`)[0]!.classList.contains('dark') ? 'dark' : 'light', shade(corner), glow(corner)];
  return { ...fake, source, element, all, text, report, change, pass, frame, seen, shade, glow, look };
}
type Shown = Awaited<ReturnType<typeof setup>>;
/** Which letters each corner has. */
const lettersOf = (s: Shown) => ['place', 'now', 'value'].map((corner) => s.look(corner)[0]);
/** What the clock says is shown, so many minutes from now. */
const planned = (minutes: number, photos = lying(...NAMES)): string => slideAt(NOW.getTime() + minutes * MINUTE, slidesOf(photos, { upright: false, pairs: true }), { every: 5, order: 'order', seed: 'album-1' })!.now.photos[0]!.slice('asset:'.length);
const cssText = (): string => (customElements.get('mh-rest-screen') as unknown as { styles: { cssText?: string }[] }).styles.map((own) => own.cssText ?? '').join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');

// ----- by day -----

test('a photo over all of the screen, and small in its corners the time, the day and the weather, the large value and the place in the album', async () => {
  const s = await setup({ weather: true });
  expect(s.seen()).toEqual([planned(0)]);
  expect([...s.all('.screen')[0]!.children].map((child) => child.localName === 'div' ? child.className : child.localName)).toEqual(['mh-photo-frame', 'picture']);
  const place = NAMES.indexOf(planned(0)) + 1;
  expect(s.all('.corner').map((corner) => [corner.className, corner.textContent!.replace(/\s+/g, ' ').trim()])).toEqual([
    ['corner place', `Zomer · ${place} van 4`],
    ['corner now', '14:43Dinsdag 24 november8° · half bewolkt · ↑ 12°'],
    ['corner value', '76%'],
  ]);
  // only the number: no wave, no line and no other values
  expect(s.all('.hero, .wave, .line, .stat, .title, .temps, .top')).toEqual([]);
  // the same rules as on the plain one, only smaller and in the colour that is measured
  expect(cssText()).toMatch(/\.framed \.clock \{[^}]*font-size: calc\(var\(--_u\) \* var\(--_clock\) \* var\(--frame-clock-scale\)\);/);
  expect(cssText()).toMatch(/\.framed :is\(\.clock, \.date, \.weather, \.weather mh-icon, \.title, \.number\) \{ color: var\(--frame-fg\); \}/);
});

test('in English', async () => {
  const s = await setup();
  await s.change({ ctx: { ...s.element.ctx, t: createTranslate('en') } });
  expect(s.text('.corner.place')).toEqual([`Zomer · ${NAMES.indexOf(planned(0)) + 1} of 4`]);
});

test('what stands at the bottom gets the width that is there, however wide the pills at the top are', async () => {
  const s = await setup({ away: true });
  expect(s.all('.edge').map((edge) => [...edge.children].map((child) => child.className))).toEqual([['corner place', 'attention'], ['corner now', 'corner value']]);
  expect(cssText()).toMatch(/\.edge \{[^}]*display: flex; justify-content: space-between;/);
  expect(cssText()).toMatch(/\.framed :is\(\.attention, \.value\) \{ flex: none; margin-left: auto;/);
});

test('without the name when somebody left it out', async () => {
  const s = await setup({ frame: frameOf({ settings: { ...defaultFrame(), name: false } }) });
  expect(s.all('.corner').map((corner) => corner.className)).toEqual(['corner now', 'corner value']);
});

test('an album without a name has no corner for it, however it is set', async () => {
  const s = await setup({ frame: frameOf({ name: '' }), light: Object.fromEntries(NAMES.map((name) => [name, ROCKS!])) });
  expect(s.element.frame!.settings.name).toBe(true);
  expect([s.all('.corner').map((corner) => corner.className), s.all('.place')]).toEqual([['corner now', 'corner value'], []]);
  // the rest stands where it did: what needs attention on the right, and a shade behind what is there
  await s.report('Zender', 'alarm_battery', true);
  expect([s.text('.edge:first-child > *'), s.shade('now') > .5]).toEqual([['Zender · Batterij'], true]);
  await s.change({ frame: frameOf() });
  expect(s.text('.corner.place')).toHaveLength(1);
});

test('a hero that is no battery says what it is; one that is a word stands smaller', async () => {
  const s = await setup({ hero: SOLAR });
  expect([s.text('.corner.value'), s.text('.corner.value .title')]).toEqual([['Zon 412W'], ['Zon']]);
  await s.change({ hero: null });
  expect(s.all('.corner.value')).toEqual([]);
});

test('own CSS reaches nothing of it: no names of parts, no backdrop and nothing that is free', async () => {
  const s = await setup({ weather: true, message: { text: 'Hallo', at: NOW.getTime(), until: null } });
  const free = { ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, rest: true } };
  await s.change({ ctx: { ...s.element.ctx, box: free } });
  for (const [deviceId, capabilityId, value] of [['Zender', 'alarm_battery', true], LEAK] as const) {
    await s.report(deviceId, capabilityId, value);
    expect(s.all('[part], [exportparts], .outer, .free')).toEqual([]);
    expect(s.seen()).toHaveLength(1);
  }
});

test('outside stands in the line of the weather and inside after it, and no temperature twice', async () => {
  const s = await setup({ weather: true, hub: { ...emptyWallHub(), inside: INSIDE!, outside: OUTSIDE! } });
  expect([s.text('.weather > span'), s.text('.weather .inside')]).toEqual([['8,2° · half bewolkt · ↑ 12°', '21,4° Binnen'], ['21,4° Binnen']]);
  expect(s.all('.weather mh-icon').map((icon) => icon.getAttribute('name'))).toEqual(['partly_cloudy_night', 'home']);
  expect(cssText()).toMatch(/\.inside \{[^}]*font-size: [^;]*var\(--frame-name\)/);
  await s.change({ hub: { ...emptyWallHub(), inside: INSIDE! } });
  expect(s.text('.weather > span')).toEqual(['8° · half bewolkt · ↑ 12°', '21,4° Binnen']);
});

test('without the weather outside says that it is; with none of it there is no line', async () => {
  const s = await setup({ hub: { ...emptyWallHub(), inside: INSIDE!, outside: OUTSIDE! } });
  expect([s.text('.weather > span'), s.all('.weather mh-icon').map((icon) => icon.getAttribute('name'))]).toEqual([['8,2° Buiten', '21,4° Binnen'], ['park', 'home']]);
  await s.change({ hub: { ...emptyWallHub(), inside: INSIDE! } });
  expect(s.text('.weather > span')).toEqual(['21,4° Binnen']);
  await s.change({ hub: emptyWallHub() });
  expect(s.all('.weather')).toEqual([]);
});

test('three things that need attention at most, each in its pill, and how many more', async () => {
  const s = await setup({ hub: { ...emptyWallHub(), tanks: { tank: 'low' } }, away: true });
  for (const id of ['Zender', 'Knop', 'Deur']) await s.report(id, 'alarm_battery', true);
  await s.report('tank', 'tank_level', 2);
  expect(s.text('.attention .pill')).toEqual(['Deur · Batterij', 'Knop · Batterij', 'Zender · Batterij', '+2']);
  expect(cssText()).toMatch(/\.framed :is\(\.attention, \.value\) \{[^}]*max-width: calc\(var\(--_u\) \* var\(--frame-attention-width\)\); \}/);
  // the count stands on the photo as well, so it gets ground of its own
  expect(cssText()).toMatch(/\.framed \.pill\.more \{[^}]*background: var\(--rest-bg\);/);
});

test('how many more there is has a solid ground on a photo, also with a theme whose rest screen is seen through: the page lies under it, as under the plain rest screen', () => {
  // under the ground of the pill and not over it: they lie in the layer that everything that needs attention makes
  expect(cssText()).toMatch(/\.framed \.pill\.more \{ position: relative;/);
  expect(cssText()).toMatch(/\.framed \.pill\.more::before \{ content: ''; position: absolute; inset: 0; z-index: var\(--layer-page-backdrop\); border-radius: inherit; background: var\(--page-bg\); \}/);
  expect(cssText()).toMatch(/\.framed :is\(\.attention, \.said\) \{ position: relative; z-index: var\(--layer-box-controls\); \}/);
  expect(Number(rustigExpressive.system['layer-page-backdrop'])).toBeLessThan(0);
  // what lies there then is what the plain rest screen has, and that reads
  for (const mode of ['light', 'dark'] as const) {
    for (const seen of ['transparent', '#ffffff1a']) {
      const tokens = { ...coloursOn(RUSTIG_STYLE, rustigExpressive.color.defaultSeed, mode), '--rest-bg': seen };
      const [own] = legibility(tokens, [{ id: 'more', fg: '--rest-fg-muted', stack: ['--rest-bg', '--page-bg'], min: 4.5 }]);
      expect([mode, seen, own!.ok]).toEqual([mode, seen, true]);
    }
  }
});

test('with a flat battery in the house the photos go on', async () => {
  const s = await setup();
  await s.report('Zender', 'alarm_battery', true);
  expect([s.text('.pill'), s.frame()!.dimmed, s.seen()]).toEqual([['Zender · Batterij'], false, [planned(0)]]);
  await s.pass(5);
  expect(s.seen()).toEqual([planned(5)]);
});

// ----- the photos -----

test('at the minute of its turn another photo comes, that was fetched half a minute before', async () => {
  const s = await setup();
  const photos = () => [...s.frame()!.shadowRoot!.querySelectorAll('mh-photo')].length;
  await s.pass(1);
  expect([s.seen(), photos()]).toEqual([[planned(0)], 1]);
  await vi.advanceTimersByTimeAsync(30_000);
  await turn();
  expect(photos()).toBe(2);
  await vi.advanceTimersByTimeAsync(30_000);
  await s.change({ now: new Date(Date.now()) });
  expect(s.seen()).toEqual([planned(2)]);
  expect(planned(2)).not.toBe(planned(0));
});

test('a photo along the screen fills it; one across it is seen whole, two after each other beside each other', async () => {
  const files = [{ name: 'jongen', width: 1200, height: 1920 }, { name: 'meisje', width: 1200, height: 1920 }, { name: 'duin', ...LYING }];
  const photos = [{ file: 'asset:jongen', upright: true }, { file: 'asset:meisje', upright: true }, { file: 'asset:duin', upright: false }];
  const fits = (slides: readonly { fit: string }[]) => slides.map(({ fit }) => fit);
  const shown = async (more: Partial<Frame>) => {
    const s = await setup({ files, frame: frameOf({ photos, ...more }) });
    const found = new Set<string>();
    for (let at = 0; at < 3; at += 1) { found.add([...s.seen(), ...fits(s.frame()!.slide!.photos)].join(' ')); await s.pass(5); }
    return [...found].sort();
  };
  expect(await shown({})).toEqual(['duin cover', 'jongen meisje contain contain']);
  expect(await shown({ pairs: false })).toEqual(['duin cover', 'jongen contain', 'meisje contain']);
  // on a tablet that is turned it is the other way round
  vi.stubGlobal('innerWidth', 800);
  vi.stubGlobal('innerHeight', 1280);
  expect(await shown({})).toEqual(['duin contain', 'jongen cover', 'meisje cover']);
});

test('turned while it is there, the tablet works out anew what stands together', async () => {
  const s = await setup({ files: [{ name: 'duin', ...LYING }], frame: frameOf({ photos: lying('duin') }) });
  expect(s.frame()!.slide!.photos.map(({ fit }) => fit)).toEqual(['cover']);
  vi.stubGlobal('innerWidth', 800);
  vi.stubGlobal('innerHeight', 1280);
  window.dispatchEvent(new Event('resize'));
  await turn();
  expect(s.frame()!.slide!.photos.map(({ fit }) => fit)).toEqual(['contain']);
});

test('a photo that is not there takes no part, also in the count', async () => {
  const s = await setup({ files: [{ name: 'duin', ...LYING }, { name: 'zee', ...LYING, lost: 'missing' }, { name: 'bos', ...LYING }] });
  const seen = new Set<string>();
  for (let at = 0; at < 4; at += 1) { seen.add(`${s.seen().join()} ${s.text('.corner.place')[0]}`); await s.pass(5); }
  expect([...seen].sort()).toEqual(['bos Zomer · 2 van 2', 'duin Zomer · 1 van 2']);
  // one that comes takes part from then on
  s.source.put(NAMES.map((name) => ({ name, ...LYING })));
  await turn();
  expect(s.text('.corner.place')[0]).toMatch(/van 4$/);
});

test('one photo moves along with what stands on it; more of them stand still', async () => {
  const s = await setup({ files: [{ name: 'duin', ...LYING }] });
  const moves = () => [s.frame()!.shift && `${s.frame()!.shift!.x},${s.frame()!.shift!.y}`, `${s.element.style.getPropertyValue('--_x')},${s.element.style.getPropertyValue('--_y')}`];
  const places = new Set<string>();
  for (let at = 0; at < 4; at += 1) { const [photo, rest] = moves(); expect(photo).toBe(rest); places.add(photo!); await s.pass(1); }
  expect(places.size).toBe(4);
  s.source.put(NAMES.map((name) => ({ name, ...LYING })));
  await turn();
  expect(s.frame()!.shift).toBeNull();
});

// ----- when it is the plain one -----

const bare = (element: Element): string => { for (const hero of element.shadowRoot!.querySelectorAll('.hero')) hero.removeAttribute('style'); return structure(element); };

test('without one photo that is there it is the plain rest screen, also in the safe look and on a page without files', async () => {
  const meant = bare((await setup({ frame: null })).element);
  expect(bare((await setup({ files: [{ name: 'huis', kind: 'icon' }] })).element)).toBe(meant);
  expect(bare((await setup({ frame: frameOf({ photos: [] }) })).element)).toBe(meant);
  const s = await setup();
  const { files: _none, ...ctx } = s.element.ctx;
  await s.change({ ctx });
  expect(bare(s.element)).toBe(meant);
});

test('at night no photo at all: the rest screen of the night, as without an album', async () => {
  const s = await setup();
  for (const reports of [[], [LEAK]]) {
    const without = await setup({ frame: null, night: true });
    for (const report of reports) { await s.report(...report); await without.report(...report); }
    await s.change({ night: true });
    expect(structure(s.element)).toBe(structure(without.element));
    expect(s.all('mh-photo-frame, img')).toEqual([]);
    expect(s.all('.screen')[0]!.getAttribute('style') ?? '').toBe('');
  }
});

// ----- the shade behind the letters -----

const [WHITE, BLACK]: Rgba[] = [{ r: 1, g: 1, b: 1, a: 1 }, { r: 0, g: 0, b: 0, a: 1 }];
/** Every colour a photo has under a corner, wherever that comes while everything moves a little; the photo fills the screen and a little more. */
function under(corner: string, { cols, rows, cells }: LightMap): Rgba[] {
  const now = shiftAt(Math.floor(NOW.getTime() / MINUTE));
  const [x, y, width, height] = [boxes[corner]![0] - (now.x + 1) * REST_STEP, boxes[corner]![1] - (now.y + 1) * REST_STEP, boxes[corner]![2] + 2 * REST_STEP, boxes[corner]![3] + 2 * REST_STEP];
  // 1920 by 1200 in 1288 by 808: as high as it is, and cut a little on both sides
  const [left, top, wide, high] = [-4 - (808 * 1.6 - 1288) / 2, -4, 808 * 1.6, 808];
  const found: Rgba[] = [];
  for (let row = 0; row < rows; row += 1) for (let col = 0; col < cols; col += 1) {
    const [from, to] = [[left + (col / cols) * wide, top + (row / rows) * high], [left + ((col + 1) / cols) * wide, top + ((row + 1) / rows) * high]] as const;
    if (from[0]! >= x + width || to[0]! <= x || from[1]! >= y + height || to[1]! <= y) continue;
    for (const at of [0, 3]) { const [r, g, b] = cells.slice((row * cols + col) * 6 + at) as unknown as number[]; found.push({ r: r! / 255, g: g! / 255, b: b! / 255, a: 1 }); }
  }
  return found;
}
const worst = (grounds: Rgba[], shade: number, letters: Rgba = WHITE!): number => Math.min(...grounds.map((ground) => contrastOf(letters, mix(BLACK!, shade, ground, 1 - shade))));

test('white reads on the lightest place of a white beach under every corner, with a shade no stronger than that asks', async () => {
  const s = await setup({ weather: true, light: Object.fromEntries(NAMES.map((name) => [name, GRASS!])) });
  for (const corner of ['place', 'now', 'value']) {
    expect([corner, s.look(corner)[0], s.glow(corner)]).toEqual([corner, 'light', 0]);
    const grounds = under(corner, GRASS!);
    expect(grounds.length).toBeGreaterThan(1);
    expect([corner, worst(grounds, s.shade(corner)) >= 4.5, worst(grounds, s.shade(corner) - .03) < 4.5]).toEqual([corner, true, true]);
  }
  // measured apart, for each its own place
  expect(new Set(['place', 'now', 'value'].map(s.shade)).size).toBeGreaterThan(1);
});

test('the shade is whole as far as the furthest letter, half as high as it is wide, and from there it goes out softly', () => {
  const css = cssText();
  expect(css).toMatch(/\.corner \{[^}]*--_wide: calc\(var\(--_far\) \+ var\(--_fade\)\); --_high: calc\(var\(--_wide\) \/ var\(--frame-shade-wide\)\);/);
  // its middle is the corner of what stands there, on the side of the screen
  expect(css).toMatch(/\.corner::before, \.corner::after \{[^}]*left: calc\(var\(--_wide\) \* -1\); bottom: calc\(var\(--_high\) \* -1\); width: calc\(var\(--_wide\) \* 2\); height: calc\(var\(--_high\) \* 2\);/);
  expect(css).toMatch(/\.place::before, \.place::after \{ top: calc\(var\(--_high\) \* -1\); bottom: auto; \}/);
  expect(css).toMatch(/\.value::before, \.value::after \{ left: auto; right: calc\(var\(--_wide\) \* -1\); \}/);
  const gradient = /\.corner::before, \.corner::after \{[^}]*background: radial-gradient\(closest-side, var\(--_tone\) var\(--_far\), ([^;]*), transparent\);/.exec(css)![1]!;
  const steps = [...gradient.matchAll(/color-mix\(in srgb, var\(--_tone\) ([\d.]+)%, transparent\) calc\(var\(--_far\) \+ var\(--_fade\) \* ([\d.]+)\)/g)].map(([, strong, at]) => [Number(at), Number(strong)] as const);
  expect(steps.map(([at]) => at)).toEqual([.1, .2, .3, .4, .5, .6, .7, .8, .9]);
  // it begins and ends without an edge, and nothing of it is a step
  const strengths = [100, ...steps.map(([, strong]) => strong), 0];
  const falls = strengths.slice(1).map((strong, at) => strengths[at]! - strong);
  expect([falls.every((fall) => fall > 0 && fall < 20), falls[0]! < 5, falls.at(-1)! < 1]).toEqual([true, true, true]);
  expect(css).toMatch(/\.corner::before \{ --_tone: var\(--frame-shade\); opacity: var\(--_shade\); \}/);
  expect(css).toMatch(/\.corner::after \{ --_tone: var\(--frame-glow\); opacity: var\(--_glow\); \}/);
});

test('every letter lies in the part of the shade that is as strong as it was measured', async () => {
  boxes = { ...boxes, place: [60, 52, 129, 24], now: [60, 595, 423, 153], value: [1137, 704, 75, 44] };
  // the time is high and short, the weather long and low
  Object.assign(lines, { clock: [60, 595, 275, 664], date: [60, 680, 300, 708], weather: [60, 718, 483, 748], title: [1150, 700, 1212, 716], number: [1137, 704, 1212, 748] });
  const s = await setup({ weather: true, hero: SOLAR });
  const wide = Number(rustigExpressive.system['frame-shade-wide']);
  const far = (corner: string) => Number.parseFloat(s.all(`.corner.${corner}`)[0]!.style.getPropertyValue('--_far'));
  /** How far a point is from the corner of the screen, on the round of the shade it lies on. */
  const round = (x: number, y: number) => Math.hypot(x, y * wide);
  for (const [corner, points] of [
    ['place', [round(129, 24)]],
    ['now', [round(215, 153), round(240, 68), round(423, 30)]],
    ['value', [round(62, 48), round(75, 44)]],
  ] as const) {
    for (const point of points) expect([corner, point, far(corner) >= point - .01]).toEqual([corner, point, true]);
    // and no further than the furthest of them: the rest of the photo is seen as it is
    expect(far(corner)).toBeCloseTo(Math.max(...points), 1);
  }
  // less than a shade around all of the corner takes
  expect(far('now')).toBeLessThan(round(423, 153) * .85);
});

test('what is cut off of a long name, and a line without letters, are not among the furthest letters', async () => {
  const wide = Number(rustigExpressive.system['frame-shade-wide']);
  Object.assign(lines, { cut: [64, 60, 2064, 80], date: [0, 0, 0, 0] });
  const s = await setup();
  const far = (corner: string) => Number.parseFloat(s.all(`.corner.${corner}`)[0]!.style.getPropertyValue('--_far'));
  const [, top, width] = boxes['place']!;
  expect(far('place')).toBeCloseTo(Math.hypot(width, (80 - top) * wide), 1);
  // a line as large as the corner goes no further than that
  const [, , wholeWidth, wholeHeight] = boxes['now']!;
  expect(far('now')).toBeCloseTo(Math.hypot(wholeWidth, wholeHeight * wide), 1);
});

test('letters that stick out of their corner are measured too, as far as they go', async () => {
  boxes['now'] = [64, 560, 297, 190];
  lines['weather'] = [64, 700, 700, 730];
  const wide = Number(rustigExpressive.system['frame-shade-wide']);
  // light from where the corner ends, dark under it
  const s = await setup({ weather: true, ...each(mapOf((x) => (x < .4 ? [20, 22, 26] : [240, 240, 235]))) });
  const now = s.all('.corner.now')[0]!;
  expect(Number.parseFloat(now.style.getPropertyValue('--_far'))).toBeCloseTo(Math.hypot(700 - 64, (750 - 700) * wide), 1);
  expect([s.look('now')[0], s.shade('now') > .4]).toEqual(['light', true]);
  lines['weather'] = [64, 700, 361, 730];
  window.dispatchEvent(new Event('resize'));
  await turn();
  expect(s.look('now')).toEqual(['light', 0, 0]);
});

test('it goes out over as much as what stands on it is large: long behind the clock, and short behind the name of the album', async () => {
  boxes = { ...boxes, place: [60, 52, 129, 24], now: [60, 595, 423, 153] };
  Object.assign(lines, { clock: [60, 595, 275, 664], date: [60, 680, 300, 708], weather: [60, 718, 483, 748] });
  const s = await setup({ weather: true, ...each(GRASS!) });
  const of = (corner: string, name: string) => Number.parseFloat(s.all(`.corner.${corner}`)[0]!.style.getPropertyValue(name));
  for (const corner of ['place', 'now', 'value']) expect(of(corner, '--_fade')).toBeCloseTo(fadeOf(of(corner, '--_far'), 1), 1);
  expect(of('now', '--_fade')).toBeGreaterThan(of('place', '--_fade'));
  // half as large a screen: half as long
  vi.stubGlobal('innerWidth', 640);
  vi.stubGlobal('innerHeight', 400);
  window.dispatchEvent(new Event('resize'));
  await turn();
  expect(of('place', '--_fade')).toBeCloseTo(fadeOf(of('place', '--_far'), .5), 1);
  expect(of('place', '--_fade')).toBeLessThan(fadeOf(of('place', '--_far'), 1));
});

test('once the letters of the theme came in, which can be wider, what lies behind them goes as far as they do', async () => {
  const fonts = new EventTarget();
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
  onTestFinished(() => { Reflect.deleteProperty(document, 'fonts'); });
  const wide = Number(rustigExpressive.system['frame-shade-wide']);
  Object.assign(lines, { clock: [64, 595, 275, 664], date: [64, 680, 200, 708] });
  const s = await setup(each(GRASS!));
  const far = () => Number.parseFloat(s.all('.corner.now')[0]!.style.getPropertyValue('--_far'));
  expect(far()).toBeCloseTo(Math.hypot(211, 155 * wide), 1);
  lines['clock'] = [64, 595, 390, 664];
  fonts.dispatchEvent(new Event('loadingdone'));
  await turn();
  expect(far()).toBeCloseTo(Math.hypot(326, 155 * wide), 1);
  // nobody listens any more once it is gone
  s.element.remove();
  const places = vi.mocked(Range.prototype.getBoundingClientRect);
  places.mockClear();
  fonts.dispatchEvent(new Event('loadingdone'));
  expect(places).not.toHaveBeenCalled();
});

test('what lies behind white letters never reaches the dark ones beside them: so near each other they are the same', async () => {
  vi.stubGlobal('innerWidth', 800);
  vi.stubGlobal('innerHeight', 1280);
  const files = NAMES.map((name) => ({ name, width: 1200, height: 1920 }));
  const photos = NAMES.map((name) => ({ file: `asset:${name}`, upright: true }));
  boxes = { place: [64, 56, 180, 26], now: [64, 1040, 430, 190], value: [650, 1180, 86, 44], photo: [-4, -4, 808, 1288] };
  const letters = async (picture: Picture) => {
    const s = await setup({ files, frame: frameOf({ photos }), ...each(mapOf(picture, 1200, 1920)) });
    const looks = ['now', 'value'].map((corner) => s.look(corner));
    s.element.remove();
    return looks;
  };
  // at the left dark with something light in it, at the right light: apart they would be white on a shade and dark
  const lamps: Picture = (x, y) => (x > .7 ? [250, 250, 250] : Math.floor(y * 1920 / 40) % 3 === 0 ? [150, 150, 150] : [18, 18, 18]);
  const [left, right] = await letters(lamps);
  expect(left![0]).toBe(right![0]);
  // with nothing behind either of them each stays as it is
  expect(await letters((x) => (x > .7 ? [250, 250, 250] : [18, 18, 18]))).toEqual([['light', 0, 0], ['dark', 0, 0]]);
  // on a wide screen there is so much between them that nothing reaches the other
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 800);
  boxes = { place: [64, 56, 180, 26], now: [64, 560, 330, 190], value: [1130, 700, 86, 44], photo: [-4, -4, 1288, 808] };
  const wide = await setup(each(mapOf((x, y) => lamps(x, y))));
  expect([wide.look('now')[0], wide.shade('now') > 0, wide.look('value')]).toEqual(['light', true, ['dark', 0, 0]]);
});

test('a dark photo has none; what has no letters straight on the photo has none either', async () => {
  const s = await setup({ frame: frameOf({ settings: { ...defaultFrame(), name: false } }), hero: null });
  await s.report('Zender', 'alarm_battery', true);
  expect([s.all('.corner').map((corner) => corner.className), s.shade('now')]).toEqual([['corner now'], 0]);
  expect(s.all('.attention.corner, .attention .corner, .said.corner')).toEqual([]);
});

test('the shade follows the photo, the size of what stands there, and the screen', async () => {
  const s = await setup({ light: { [planned(0)]: ROCKS!, [planned(5)]: WOODS! } });
  const white = s.shade('now');
  expect(white).toBeGreaterThan(.5);
  await s.pass(5);
  expect([s.seen(), s.shade('now')]).toEqual([[planned(5)], 0]);
  document.body.replaceChildren();
  // half of it is light: only a corner that reaches it needs a shade
  const half = await setup({ light: Object.fromEntries(NAMES.map((name) => [name, mapOf(speckled((_x, y) => (y < .5 ? [255, 255, 255] : [0, 0, 0])))])) });
  expect([half.shade('place') > .5, half.shade('value')]).toEqual([true, 0]);
  boxes['value'] = [1130, 300, 86, 444];
  await half.report('accu', 'battery_soc', 75);
  expect(half.shade('value')).toBe(half.shade('place'));
  boxes['value'] = [1130, 700, 86, 44];
  window.dispatchEvent(new Event('resize'));
  await turn();
  expect(half.shade('value')).toBe(0);
});

test('for as long as it is not known how light a photo is, the shade is that for a white one', async () => {
  const s = await setup({ light: Object.fromEntries(NAMES.map((name) => [name, ROCKS!])) });
  const white = s.shade('now');
  let come!: (light: string) => void;
  document.body.replaceChildren();
  const files = NAMES.map((name) => ({ name, ...LYING }));
  const late = await setup({ files, frame: null });
  late.source.light.mockImplementation(() => new Promise((resolve) => { come = resolve; }));
  await late.change({ frame: frameOf({ photos: lying('duin') }) });
  expect([late.seen(), late.shade('now')]).toEqual([['duin'], white]);
  come(lightText(WOODS!));
  await turn();
  expect(late.shade('now')).toBe(0);
});

// ----- white letters or dark ones -----

const INK = coloursOf(rustigExpressive.system['frame-fg-dark']!, {})![0]!;
const each = (light: LightMap) => ({ light: Object.fromEntries(NAMES.map((name) => [name, light])) });
/** The letters stand on this at the least, with a light of this strength behind them. */
const worstLit = (grounds: Rgba[], glow: number, letters: Rgba = INK): number => Math.min(...grounds.map((ground) => contrastOf(letters, mix(WHITE!, glow, ground, 1 - glow))));

test('on a photo that is light everywhere the letters are dark, with nothing behind them', async () => {
  for (const light of [SNOW!, BEACH!]) {
    const s = await setup({ weather: true, ...each(light) });
    for (const corner of ['place', 'now', 'value']) {
      expect([corner, s.look(corner)]).toEqual([corner, ['dark', 0, 0]]);
      expect(worstLit(under(corner, light), 0)).toBeGreaterThanOrEqual(7);
    }
    s.element.remove();
  }
});

test('they are drawn in that one colour, and turn into the other while the photo does', () => {
  const css = cssText();
  expect(css).toMatch(/\.framed :is\(\.dark, \.dark :is\(\.clock, \.date, \.weather, \.weather mh-icon, \.title, \.number\)\) \{ color: var\(--frame-fg-dark\); \}/);
  expect(css).toMatch(/\.corner, \.corner :is\(\.clock, \.date, \.weather, \.weather mh-icon, \.title, \.number\) \{ transition: color var\(--frame-letters-turn\); \}/);
  expect(css).toMatch(/\.corner::before, \.corner::after \{[^}]*transition: opacity var\(--frame-crossfade\);/);
  // as long as the photo takes, and quickly in the middle of it: halfway between white and dark they read on nothing
  const { 'frame-crossfade': photo, 'frame-letters-turn': letters } = rustigExpressive.system;
  expect(letters!.split(' ')[0]).toBe(photo!.split(' ')[0]);
});

test('a photo that is a little less light gets a light behind them that nobody sees', async () => {
  const light = mapOf(plain('#a0a0a0'));
  const s = await setup(each(light));
  for (const corner of ['place', 'now', 'value']) {
    const [letters, shade, glow] = s.look(corner) as [string, number, number];
    expect([letters, shade, glow > 0, glow <= Number(rustigExpressive.system['frame-glow-most'])]).toEqual(['dark', 0, true, true]);
    expect([worstLit(under(corner, light), glow) >= 7, worstLit(under(corner, light), glow - .01) < 7]).toEqual([true, true]);
  }
});

test('something dark that lies beside the letters of a corner is nothing to them', async () => {
  boxes['now'] = [64, 596, 426, 152];
  Object.assign(lines, { clock: [64, 596, 279, 665], date: [64, 681, 304, 709], weather: [64, 718, 490, 748] });
  // a dark place at the right of the time, above the end of the weather
  const s = await setup({ weather: true, ...each(mapOf((x, y) => (x > .27 && x < .36 && y > .76 && y < .83 ? [20, 24, 20] : [250, 250, 250]))) });
  expect(s.look('now')).toEqual(['dark', 0, 0]);
});

test('something small and dark under the letters gets a light over it, and they stay dark', async () => {
  const light = mapOf((x, y) => (Math.abs(x - .1) < .012 && y > .6 ? [40, 34, 30] : [246, 248, 251]));
  const s = await setup(each(light));
  const [letters, shade, glow] = s.look('now') as [string, number, number];
  expect([letters, shade, glow > .2]).toEqual(['dark', 0, true]);
  expect(worstLit(under('now', light), glow)).toBeGreaterThanOrEqual(7);
  expect([s.look('place'), s.look('value')]).toEqual([['dark', 0, 0], ['dark', 0, 0]]);
});

const rgb = (paint: Paint): Rgba => ({ r: paint[0] / 255, g: paint[1] / 255, b: paint[2] / 255, a: 1 });

test('dark lines through a light photo, too thin to be seen when it is made small, count as dark as they are', async () => {
  for (const thick of [3, 5, 8, 12]) {
    const s = await setup({ weather: true, ...each(mapOf(wires(thick), 1920, 1200, 2)) });
    for (const corner of ['place', 'now', 'value']) {
      const [letters, shade, glow] = s.look(corner) as [string, number, number];
      expect([thick, corner, letters, shade]).toEqual([thick, corner, 'dark', 0]);
      expect([thick, corner, worstLit([rgb(LIGHT_SKY), rgb(WIRE)], glow) >= 7]).toEqual([thick, corner, true]);
    }
    s.element.remove();
  }
});

test('light lines through a dark photo, and the slats of blinds, count as light as they are', async () => {
  for (const [thick, apart] of [[3, 60], [8, 60], [5, 10], [10, 20], [16, 24]] as const) {
    const s = await setup({ weather: true, ...each(mapOf(lightWires(thick, apart), 1920, 1200, 2)) });
    for (const corner of ['place', 'now', 'value']) {
      const [letters, shade, glow] = s.look(corner) as [string, number, number];
      expect([thick, corner, letters, glow]).toEqual([thick, corner, 'light', 0]);
      expect([thick, corner, worst([rgb(LIGHT_SKY), rgb(WIRE)], shade) >= 4.5]).toEqual([thick, corner, true]);
    }
    s.element.remove();
  }
});

test('on a photo that can be seen through they are white: under it is black', async () => {
  const s = await setup(each(mapOf((_x, y) => (y > .3 ? [0, 0, 0, 0] : [250, 250, 250]))));
  expect(['place', 'now', 'value'].map((corner) => s.look(corner)[0])).toEqual(['light', 'light', 'light']);
  s.element.remove();
  const solid = await setup(each(SNOW!));
  expect(solid.look('now')[0]).toBe('dark');
});

test('for as long as a photo is shown the letters are the same, wherever everything is moved to', async () => {
  const hour = new Date(2026, 10, 24, 15, 0).getTime();
  // it begins low, and goes up later
  vi.setSystemTime([0, 1, 2, 3, 4, 5, 6, 7].map((minute) => hour + minute * MINUTE).find((time) => shiftAt(time / MINUTE).y === 1)!);
  // a dark hedge right above the clock: when that goes up a little it lies on it
  boxes['now'] = [64, 591, 330, 157];
  const hedge = mapOf((_x, y) => (y * 808 - 4 > 536 && y * 808 - 4 < 587 ? [24, 30, 22] : [250, 250, 250]));
  const at = (name: string): DOMRect => { const [x, y, width, height] = boxes[name]!; const { x: right, y: down } = shiftAt(Math.floor(Date.now() / MINUTE)); return new DOMRect(x + right * REST_STEP, y + down * REST_STEP, width, height); };
  asked = (element) => { if (!element.classList.contains('corner')) return null; const { x, y, width, height } = at(element.classList[1]!); return [x, y, width, height]; };
  vi.mocked(Range.prototype.getBoundingClientRect).mockImplementation(function (this: Range) { return at((this.startContainer as HTMLElement).closest('.corner')!.classList[1]!); });
  const s = await setup({ now: new Date(Date.now()), frame: frameOf({ settings: { ...defaultFrame(), order: 'order', every: 60 } }), ...each(hedge) });
  const [photo, looks, places] = [s.seen(), new Set<string>(), new Set<string>()];
  for (let minute = 0; minute < 8; minute += 1) {
    looks.add(JSON.stringify(['place', 'now', 'value'].map((corner) => s.look(corner))));
    places.add(`${s.element.style.getPropertyValue('--_x')},${s.element.style.getPropertyValue('--_y')}`);
    await s.pass(1);
  }
  expect([s.seen(), places.size, looks.size]).toEqual([photo, 8, 1]);
});

test('each corner chooses for itself', async () => {
  const s = await setup(each(mapOf((x) => (x < .5 ? [250, 250, 250] : [12, 14, 18]))));
  expect(['place', 'now', 'value'].map((corner) => s.look(corner))).toEqual([['dark', 0, 0], ['dark', 0, 0], ['light', 0, 0]]);
});

test('beside a photo, and where only a part of the corner lies on it, the letters stay white', async () => {
  const files = NAMES.map((name) => ({ name, width: 800, height: 1200 }));
  // it is 538 wide in the middle of the screen
  boxes['now'] = [64, 560, 290, 190];
  const s = await setup({ files, frame: frameOf({ photos: NAMES.map((file) => ({ file: `asset:${file}`, upright: true })), pairs: false }), ...each(SNOW!) });
  expect(['now', 'value'].map((corner) => s.look(corner))).toEqual([['light', 0, 0], ['light', 0, 0]]);
  boxes['now'] = [300, 560, 330, 190];
  await s.pass(5);
  expect([s.look('now')[0], s.shade('now') > .5]).toEqual(['light', true]);
  boxes['now'] = [400, 560, 330, 190];
  await s.pass(5);
  expect(s.look('now')).toEqual(['dark', 0, 0]);
});

test('two photos beside each other: each corner looks at the one it lies on', async () => {
  const files = [{ name: 'duin', width: 800, height: 1200 }, { name: 'zee', width: 800, height: 1200 }];
  const s = await setup({ files, frame: null, light: { duin: SNOW!, zee: WOODS! } });
  const sides: Record<string, [number, number, number, number]> = { duin: [-4, -4, 644, 808], zee: [640, -4, 644, 808] };
  asked = (element) => (element.localName === 'mh-photo' ? sides[s.source.view().files.find(({ id }) => (element as MhPhoto).src?.includes(id))!.name]! : null);
  boxes = { place: [120, 56, 180, 26], now: [120, 560, 330, 190], value: [1080, 700, 86, 44] };
  await s.change({ frame: frameOf({ photos: files.map(({ name }) => ({ file: `asset:${name}`, upright: true })) }) });
  expect([s.seen(), ['place', 'now', 'value'].map((corner) => s.look(corner)[0])]).toEqual([['duin', 'zee'], ['dark', 'dark', 'light']]);
});

test('of two photos beside each other each stands far enough to its side for the text in its corner, also after the tablet is turned', async () => {
  const sizes = [{ width: 1080, height: 1920 }, { width: 1000, height: 1500 }] as const;
  const s = await setup({ files: [{ name: 'duin', ...sizes[0] }, { name: 'zee', ...sizes[1] }], frame: frameOf({ photos: ['duin', 'zee'].map((name) => ({ file: `asset:${name}`, upright: true })) }) });
  const focuses = () => s.frame()!.slide!.photos.map(({ focus }) => focus);
  const wanted = (screen: { width: number; height: number }) => sizes.map((size, at) => focusBeside(size, screen, at > 0));
  expect(focuses()).toEqual(wanted({ width: 1280, height: 800 }));
  expect(focuses()[0]![0]).toBeLessThan(50);
  vi.stubGlobal('innerWidth', 1024);
  vi.stubGlobal('innerHeight', 600);
  window.dispatchEvent(new Event('resize'));
  await turn();
  expect(focuses()).toEqual(wanted({ width: 1024, height: 600 }));
});

test('the light behind dark letters stays on their photo in every minute, whether that stands still or moves along with them: the black around it stays black', async () => {
  boxes['photo'] = [690, 80, 540, 690];
  // each stands as far from its place as what it is in says it is
  asked = (element) => {
    const own = boxes[element.localName === 'mh-photo' ? 'photo' : element.classList.contains('corner') ? element.classList[1]! : ''];
    if (!own) return null;
    const { style } = (element.getRootNode() as ShadowRoot).host as HTMLElement;
    const [x, y] = ['--_x', '--_y'].map((name) => Number(style.getPropertyValue(name)) * REST_STEP) as [number, number];
    return [own[0] + x, own[1] + y, own[2], own[3]];
  };
  const post = mapOf((x) => (x > .715 ? [60, 60, 60] : [250, 250, 250]));
  for (const [photos, along] of [[NAMES, false], [['duin'], true]] as const) {
    vi.setSystemTime(NOW);
    const s = await setup({ frame: frameOf({ photos: lying(...photos) }), ...each(post) });
    const places = new Set<number>();
    for (let minute = 0; minute < 8; minute += 1) {
      const value = s.all('.corner.value')[0]!;
      const of = (name: string) => value.style.getPropertyValue(name);
      expect([s.look('value')[0], s.glow('value') > 0]).toEqual(['dark', true]);
      expect(of('--_on')).toMatch(/^inset\((-?[\d.]+px ?){4}\)$/);
      const cut = of('--_on').match(/-?[\d.]+/g)!.map(Number) as [number, number, number, number];
      const { right: x, bottom: y } = value.getBoundingClientRect();
      const wide = Number.parseFloat(of('--_far')) + Number.parseFloat(of('--_fade'));
      const photo = s.frame()!.shadowRoot!.querySelector('mh-photo')!.getBoundingClientRect();
      places.add(photo.right);
      // where the photo ends it ends too, and nowhere before that
      const [top, right, bottom, left] = [y - wide / 2 + cut[0], x + wide - cut[1], y + wide / 2 - cut[2], x - wide + cut[3]];
      expect([right, bottom].map((end) => Math.round(end * 10) / 10), `${photos.length}, minute ${minute}`).toEqual([photo.right, photo.bottom]);
      expect([top, left].map((start) => Math.round(start * 10) / 10)).toEqual([Math.max(photo.top, y - wide / 2), Math.max(photo.left, x - wide)].map((start) => Math.round(start * 10) / 10));
      // where nothing is laid over it nothing is cut off
      expect(s.all('.corner.place')[0]!.style.getPropertyValue('--_on')).toBe('');
      await s.pass(1);
    }
    expect([...places].sort()).toEqual(along ? [1226, 1230, 1234] : [1230]);
    s.element.remove();
  }
  expect(cssText()).toMatch(/\.corner::after \{ clip-path: var\(--_on, none\);/);
});

test('beside an upright photo the text is no wider than the black there, on every photo of that album', async () => {
  const PHONE = { width: 1500, height: 2000 };
  const files = [{ name: 'duin', ...LYING }, { name: 'zee', ...PHONE }, { name: 'bos', ...LYING }];
  const photos = files.map(({ name }) => ({ file: `asset:${name}`, upright: name === 'zee' }));
  lines['clock'] = [64, 600, 279, 665];
  const s = await setup({ files, frame: frameOf({ photos }), ...each(SNOW!) });
  const column = () => s.all('.screen')[0]!.style.getPropertyValue('--_column');
  const room = roomForText([PHONE], { width: 1280, height: 800 })!;
  expect(room).toBeGreaterThan(215);
  const seen = new Set<string>();
  for (let at = 0; at < 3; at += 1) { seen.add(`${s.seen()[0]} ${column()}`); await s.pass(5); }
  expect([...seen].sort()).toEqual(['bos', 'duin', 'zee'].map((name) => `${name} ${Math.round(room * 1000) / 1000}px`));
  expect(cssText()).toMatch(/\.place, \.now \{ max-width: var\(--_column, none\); \}/);
  // a clock that is wider than what is there gets no smaller, and then nothing does
  lines['clock'] = [64, 600, 64 + room + 1, 665];
  await s.pass(1);
  expect(column()).toBe('');
  lines['clock'] = [64, 600, 279, 665];
  await s.change({ frame: frameOf({ photos: lying('duin', 'bos') }) });
  expect(column()).toBe('');
});

test('a line of weather that has less room goes on under itself, between what it says, and within it only when that alone is wider than the room', async () => {
  const s = await setup({ weather: true });
  expect([s.text('.weather'), s.text('.weather .part')]).toEqual([['8° · half bewolkt · ↑ 12°'], ['8° ·', 'half bewolkt ·', '↑ 12°']]);
  // each part goes to the next line as a whole, is no wider than that, and is broken anywhere when one word of it already is
  expect(cssText()).toMatch(/\.part \{ display: inline-block; max-width: 100%; overflow-wrap: anywhere; \}/);
  // and the dot after it never stands on a line of its own
  expect(s.all('.weather .part').map((part) => part.textContent!.trim())).toEqual(['8°\u00a0·', 'half bewolkt\u00a0·', '↑ 12°']);
  expect(cssText()).toMatch(/\.framed \.weather \{ flex-wrap: wrap;/);
  // what the sky looks like stays before what is said of it
  expect(s.all('.weather .sky').map((sky) => [...sky.children].map((child) => child.localName))).toEqual([['mh-icon', 'span']]);
});

/** The fades run until the test ends them, and what the corner at the left has at every moment a photo comes or goes is kept. */
async function fading(light: Record<string, LightMap>, more: Given = {}) {
  let ends: (() => void)[] = [];
  Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [{ finished: new Promise<void>((resolve) => { ends.push(resolve); }) }] });
  const s = await setup({ light, ...more });
  const faded = async (): Promise<void> => { for (const end of ends) end(); ends = []; await turn(); };
  await faded();
  const told: unknown[] = [];
  s.frame()!.addEventListener('slide-shown', () => { told.push(s.look('now')); });
  return { ...s, faded, told };
}
afterEach(() => { delete (Element.prototype as { getAnimations?: unknown }).getAnimations; });

test('when another photo comes the letters go straight to what that one asks, and nothing flares up behind them', async () => {
  const [first, second] = [planned(0), planned(5)];
  for (const [before, after, want] of [
    [SNOW!, WOODS!, ['light', 0, 0]], [WOODS!, SNOW!, ['dark', 0, 0]], [ROCKS!, SNOW!, ['dark', 0, 0]], [SNOW!, SNOW!, ['dark', 0, 0]],
  ] as const) {
    vi.setSystemTime(NOW);
    const s = await fading({ [first]: before, [second]: after });
    await s.pass(5);
    expect(s.seen()).toEqual([first, second]);
    await s.faded();
    expect(s.seen()).toEqual([second]);
    expect(s.told).toEqual([want, want]);
    s.element.remove();
  }
  // white on one that is dark and then on one that is not: the shade is there before the light place is, as it was
  vi.setSystemTime(NOW);
  const s = await fading({ [first]: WOODS!, [second]: ROCKS! });
  await s.pass(5);
  await s.faded();
  expect(s.told[0]).toEqual(s.told[1]);
  expect(s.shade('now')).toBeGreaterThan(.5);
});

test('until the next photo is seen they stay as they are', async () => {
  const s = await setup({ light: { [planned(0)]: WOODS!, [planned(5)]: SNOW! } });
  let come!: () => void;
  vi.mocked(HTMLImageElement.prototype.decode).mockImplementation(() => new Promise<void>((resolve) => { come = resolve; }));
  await s.pass(5);
  expect([s.seen(), s.look('now')]).toEqual([[planned(0)], ['light', 0, 0]]);
  come();
  await turn();
  expect([s.seen(), s.look('now')]).toEqual([[planned(5)], ['dark', 0, 0]]);
});

test('on the same photo no letters turn, however much what stands there grows and shrinks: only what lies behind them changes', async () => {
  // dark from a little beside what stands there, or light from there
  const [snowy, dark] = [mapOf((x) => (x < .25 ? [255, 255, 255] : [0, 0, 0])), mapOf((x) => (x < .25 ? [10, 12, 10] : [255, 255, 255]))];
  const wide = async (width: number) => { boxes['now'] = [64, 560, width, 190]; window.dispatchEvent(new Event('resize')); await turn(); };
  for (const [light, letters, other] of [[snowy, 'dark', 'light'], [dark, 'light', 'dark']] as const) {
    await wide(150);
    const s = await setup({ ...each(light), hero: null });
    expect(s.look('now')).toEqual([letters, 0, 0]);
    await wide(1000);
    const [is, shade, glow] = s.look('now') as [string, number, number];
    expect([is, shade > .5, glow > .5]).toEqual([letters, letters === 'light', letters === 'dark']);
    // as strong as that place asks: they still read there as well as anywhere
    if (letters === 'dark') expect(worstLit(under('now', light), glow)).toBeGreaterThanOrEqual(7);
    else expect(worst(under('now', light), shade)).toBeGreaterThanOrEqual(4.5);
    await wide(150);
    expect(s.look('now')).toEqual([letters, 0, 0]);
    // another photo begins anew
    boxes['now'] = [700, 560, 330, 190];
    await s.pass(5);
    expect(s.look('now')[0]).toBe(other);
    s.element.remove();
  }
});

test('only dark letters that come to lie partly beside their photo turn white, once: those near them can still be read and stay', async () => {
  boxes['photo'] = [40, -4, 1200, 808];
  boxes['now'] = [64, 560, 700, 190];
  const s = await setup({ files: NAMES.map((name) => ({ name, width: 1200, height: 808 })), ...each(mapOf(plain('#f4f6fa'), 1200, 808)) });
  expect(lettersOf(s)).toEqual(['dark', 'dark', 'dark']);
  const wide = async (at: number, width: number) => { boxes['now'] = [at, 560, width, 190]; window.dispatchEvent(new Event('resize')); await turn(); };
  // on the black at the left
  await wide(20, 744);
  expect([lettersOf(s), s.shade('now') > .4, s.look('value')]).toEqual([['dark', 'light', 'dark'], true, ['dark', 0, 0]]);
  // what lies behind them ends before the others
  expect(goes(s, 'now')).toBeLessThanOrEqual(1130 - 20);
  await wide(64, 330);
  expect(lettersOf(s)).toEqual(['dark', 'light', 'dark']);
});

test('for as long as it is not known how light the photo is they are white, and after that what it asks', async () => {
  let come!: (light: string) => void;
  const s = await setup({ frame: null });
  s.source.light.mockImplementation(() => new Promise((resolve) => { come = resolve; }));
  await s.change({ frame: frameOf({ photos: lying('duin') }) });
  expect([s.look('now')[0], s.shade('now') > .5]).toEqual(['light', true]);
  come(lightText(SNOW!));
  await turn();
  expect(s.look('now')).toEqual(['dark', 0, 0]);
});

test('after an alarm they are at once as they were, and so is what lies behind them', async () => {
  const CORNERS = ['place', 'now', 'value'];
  // with an upright one among them it is worked out first how wide the text can be; it is not the one that is seen, nor the next
  const files = [...NAMES.map((name) => ({ name, ...LYING })), { name: 'toren', width: 1500, height: 2000 }];
  const photos = [...lying(...NAMES.slice(0, 2)), { file: 'asset:toren', upright: true }, ...lying(...NAMES.slice(2))];
  const withUpright = { files, frame: frameOf({ photos }) };
  const twig = mapOf((x, y) => (Math.abs(x - .1) < .012 && y > .6 ? [40, 34, 30] : [246, 248, 251]));
  const range = vi.mocked(Range.prototype.getBoundingClientRect);
  const placeOf = range.getMockImplementation()!;
  for (const [light, album] of [[SNOW!, {}], [ROCKS!, {}], [twig, {}], [twig, withUpright]] as const) {
    asked = () => null;
    const s = await setup({ ...each(light), ...album });
    const [before, seen] = [CORNERS.map(s.look), s.seen()];
    expect(before).not.toEqual(CORNERS.map(() => ['light', 0, 0]));
    await s.report(...LEAK);
    expect(s.all('.corner')).toEqual([]);
    /** How each corner is when the browser first has to know how it looks: whatever is set after that it goes over into. */
    let first: unknown[] | null = null;
    const look = (): void => { if (s.all('.corner').length > 0) first ??= CORNERS.map(s.look); };
    asked = () => { look(); return null; };
    range.mockImplementation(function (this: Range) { look(); return placeOf.call(this); });
    await s.report('leak', 'alarm_water', false);
    expect(first).toEqual(before);
    // the next photo is there, as light as this one
    expect([s.seen().at(-1) === seen[0], CORNERS.map(s.look)]).toEqual([false, before]);
    // but not after a night: then the photo comes out of the black
    await s.change({ night: true });
    first = null;
    await s.change({ night: false });
    expect(first).toEqual(CORNERS.map(() => ['light', 0, 0]));
    s.element.remove();
  }
});

test('what is known turns grey among dark letters too, a grey that reads there', async () => {
  const s = await setup({ weather: true, ...each(mapOf(plain('#b4b4b4'))) });
  const [value, place] = [s.glow('value'), s.glow('place')];
  await s.change({ away: true });
  const grey = greyOnPhoto(RUSTIG_STYLE, SEED, 'dark');
  expect(s.all('.screen')[0]!.style.getPropertyValue('--_grey-dark')).toBe(grey);
  expect(cssText()).toMatch(/\.framed\.stale \.dark :is\(\.weather, \.weather mh-icon, \.number\) \{ color: var\(--_grey-dark\); \}/);
  for (const corner of ['now', 'value']) {
    expect([corner, s.look(corner)[0], s.shade(corner)]).toEqual([corner, 'dark', 0]);
    expect(worstLit(under(corner, mapOf(plain('#b4b4b4'))), s.glow(corner), coloursOf(grey, {})![0]!)).toBeGreaterThanOrEqual(4.5);
  }
  // the name of the album is no value
  expect([s.glow('place'), s.glow('value') >= value]).toEqual([place, true]);
  await s.change({ away: false });
  expect([s.glow('value'), s.all('.screen')[0]!.style.getPropertyValue('--_grey-dark')]).toEqual([value, '']);
});

// ----- the same photo, measured again -----

/** Snow with a dark trunk at the right, from so far on, with some snow on it. */
const trunk = (from: number): Picture => (x, y) => (x < from || (Math.floor(x * 96) % 8 === 5 && Math.floor(y * 60) % 6 === 4) ? [240, 242, 246] : [38, 32, 30]);
/** A tablet that stands up, with photos along it: there both corners at the bottom are near each other. */
const standing = (): Given => {
  vi.stubGlobal('innerWidth', 800);
  vi.stubGlobal('innerHeight', 1280);
  boxes = { place: [64, 56, 180, 26], now: [64, 1040, 430, 190], value: [650, 1186, 86, 44], photo: [-4, -4, 808, 1288] };
  return { files: NAMES.map((name) => ({ name, width: 1200, height: 1920 })), frame: frameOf({ photos: NAMES.map((name) => ({ file: `asset:${name}`, upright: true })) }) };
};
const upright = (picture: Picture): LightMap => mapOf(picture, 1200, 1920);
const of = (s: Shown, corner: string, name: string): string => s.all(`.corner.${corner}`)[0]!.style.getPropertyValue(name);
/** How far what lies behind a corner goes, from its side of the screen. */
const goes = (s: Shown, corner: string): number => Number.parseFloat(of(s, corner, '--_far')) + Number.parseFloat(of(s, corner, '--_fade'));

/** The letters the browser gets later than the page. */
const lateFonts = (): EventTarget => {
  const fonts = new EventTarget();
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
  onTestFinished(() => { Reflect.deleteProperty(document, 'fonts'); });
  return fonts;
};
/** Everything after which it is measured again while the same photo stands there on the same screen, and what stands in a corner can be larger or smaller. */
const again: Record<string, (s: Shown, fonts: EventTarget) => Promise<void>> = {
  'a minute later': (s) => s.pass(1),
  'a value that changes': (s) => { const { value } = s.store.getDevice('accu')!.capabilities['battery_soc']!; return s.report('accu', 'battery_soc', Number(value) === 100 ? 9 : 100); },
  'letters that came in': async (_s, fonts) => { fonts.dispatchEvent(new Event('loadingdone')); await turn(); },
  'the hub away, or back': (s) => s.change({ away: !s.element.away }),
  'an alarm, and its end': async (s) => { await s.report('Zender', 'alarm_battery', true); await s.report('Zender', 'alarm_battery', false); },
  'another theme': (s) => s.change({ mode: s.element.mode === 'dark' ? 'light' : 'dark' }),
  'an album that gets another name': (s) => s.change({ frame: { ...s.element.frame!, name: `${s.element.frame!.name}!` } }),
  'a window that gets a little larger or smaller, as when a bar of the tablet comes over it': async () => { vi.stubGlobal('innerHeight', window.innerHeight % 100 === 0 || window.innerHeight === 1280 ? window.innerHeight - 24 : window.innerHeight + 24); window.dispatchEvent(new Event('resize')); await turn(); },
};

test('two corners that got their letters together keep them, whatever is measured again on those photos', async () => {
  // photos that stand still, one that moves along with the letters, and two above each other
  for (const album of ['many', 'one', 'two'] as const) {
    const fonts = lateFonts();
    const props = standing();
    const across = album === 'two';
    if (across) {
      Object.assign(props, { files: NAMES.map((name) => ({ name, ...LYING })) });
      asked = (element) => (element.localName === 'mh-photo' ? [-4, element.nextElementSibling ? -4 : 640, 808, 644] : null);
    }
    const photos = NAMES.slice(0, album === 'one' ? 1 : undefined).map((name) => ({ file: `asset:${name}`, upright: !across }));
    const s = await setup({ ...props, frame: frameOf({ photos, settings: { ...defaultFrame(), order: 'order', every: 60 } }), ...each(across ? mapOf(trunk(.77)) : upright(trunk(.77))) });
    const [seen, places] = [s.seen(), new Set<string>()];
    // the one at the right would be white by itself: its shade would reach the snow at the left
    expect([album, seen.length, lettersOf(s), s.glow('now'), s.glow('value') > .3]).toEqual([album, across ? 2 : 1, ['dark', 'dark', 'dark'], 0, true]);
    for (const [what, happens] of Object.entries(again)) {
      for (const [now, value] of [[430, 86], [470, 100], [380, 60]] as const) {
        [boxes['now']![2], boxes['value']![0], boxes['value']![2]] = [now, 736 - value, value];
        await happens(s, fonts);
        expect([album, what, now, s.seen(), lettersOf(s)]).toEqual([album, what, now, seen, ['dark', 'dark', 'dark']]);
        places.add(s.frame()!.style.getPropertyValue('--_x'));
      }
    }
    expect(places.size > 1).toBe(album === 'one');
    if (album === 'one') {
      // the same photo is there again after a red alarm
      await s.report(...LEAK);
      expect(s.all('.corner')).toEqual([]);
      await s.report('leak', 'alarm_water', false);
      expect([s.seen(), lettersOf(s)]).toEqual([seen, ['dark', 'dark', 'dark']]);
    }
    s.element.remove();
  }
});

test('two corners that got their own letters keep them when they come nearer: what lies behind the one stays off the letters of the other', async () => {
  const fonts = lateFonts();
  boxes['value'] = [815, 656, 400, 92];
  const s = await setup({ hero: SOLAR, frame: frameOf({ settings: { ...defaultFrame(), order: 'order', every: 60 } }), ...each(mapOf(trunk(.6))) });
  expect([lettersOf(s), s.shade('value') > .4]).toEqual([['dark', 'dark', 'light'], true]);
  const [right, far] = [1215, Math.hypot(400, 92 * 2)];
  const free = (): number => far + fadeOf(far, restUnit({ width: window.innerWidth, height: window.innerHeight }));
  expect(goes(s, 'value')).toBeCloseTo(free(), 1);
  expect(free()).toBeLessThan(right - (64 + 330));
  for (const [what, happens] of Object.entries(again)) {
    for (const width of [330, 480, 560, 640, 330]) {
      boxes['now'] = [64, 560, width, 190];
      await happens(s, fonts);
      expect([what, width, lettersOf(s)]).toEqual([what, width, ['dark', 'dark', 'light']]);
      // it goes out as softly as ever, or as softly as there is room for, and is whole behind its own letters
      expect([what, width, goes(s, 'value')]).toEqual([what, width, expect.closeTo(Math.min(free(), right - (64 + width)), 1)]);
      expect(Number.parseFloat(of(s, 'value', '--_far'))).toBeCloseTo(far, 1);
      expect(of(s, 'value', '--_off')).toBe('');
    }
  }
});

test('while one photo goes over into the next the letters are chosen by the next one alone, and once', async () => {
  const [first, second] = [planned(0), planned(5)];
  const props = standing();
  // light at the right and dark at the left, both without anything behind their letters; and snow that asked a shade of white ones
  const [half, rocks] = [upright((x) => (x > .7 ? [250, 250, 250] : [18, 18, 18])), upright(speckled(plain('#ffffff')))];
  const s = await fading({ [first]: rocks, [second]: half }, props);
  const [shade, far] = [s.shade('now'), goes(s, 'now')];
  expect([lettersOf(s), shade > .5, far > 650 - 64]).toEqual([['light', 'light', 'light'], true, true]);
  await s.pass(5);
  // the shade of the one that goes is there as it was, for as long as that is
  expect([s.seen(), lettersOf(s), s.shade('now'), goes(s, 'now')]).toEqual([[first, second], ['light', 'light', 'dark'], shade, far]);
  boxes['now']![2] = 440;
  await s.report('accu', 'battery_soc', 100);
  expect([s.seen(), lettersOf(s)]).toEqual([[first, second], ['light', 'light', 'dark']]);
  await s.faded();
  expect([s.seen(), lettersOf(s), s.shade('now')]).toEqual([[second], ['light', 'light', 'dark'], 0]);
  s.element.remove();
  // as when it is the first one
  const alone = await setup({ ...props, ...each(half) });
  expect(lettersOf(alone)).toEqual(['light', 'light', 'dark']);
});

test('a corner that comes later goes along with the one it stands beside, which stays as it is', async () => {
  for (const [picture, want] of [[trunk(.77), ['dark', 'dark', 'dark']], [((x, y) => trunk(.23)(1 - x, y)) as Picture, ['light', 'light', 'light']]] as const) {
    const s = await setup({ ...standing(), hero: null, ...each(upright(picture)) });
    const [before] = [lettersOf({ ...s, look: (corner: string) => (corner === 'value' ? ['none'] : s.look(corner)) } as Shown)];
    await s.change({ hero: HERO });
    expect([before[1], lettersOf(s)[1], lettersOf(s)[2]]).toEqual([want[1], want[1], want[2]]);
    s.element.remove();
  }
});

test('of two photos both have to be known before the letters are chosen, once for all corners', async () => {
  const come = new Map<string, (light: string) => void>();
  const files = ['duin', 'zee'].map((name) => ({ name, width: 800, height: 1200 }));
  const sides: Record<string, [number, number, number, number]> = { duin: [-4, -4, 644, 808], zee: [640, -4, 644, 808] };
  for (const order of [['duin', 'zee'], ['zee', 'duin']] as const) {
    const s = await setup({ files, frame: null });
    const nameOf = (id: string): string => s.source.view().files.find((file) => file.id === id)!.name;
    s.source.light.mockImplementation((id) => new Promise((resolve) => { come.set(nameOf(id), resolve); }));
    asked = (element) => (element.localName === 'mh-photo' ? sides[s.source.view().files.find(({ id }) => (element as MhPhoto).src?.includes(id))!.name]! : null);
    boxes = { place: [120, 56, 180, 26], now: [120, 560, 330, 190], value: [1080, 700, 86, 44] };
    await s.change({ frame: frameOf({ photos: files.map(({ name }) => ({ file: `asset:${name}`, upright: true })) }) });
    expect([s.seen(), lettersOf(s)]).toEqual([['duin', 'zee'], ['light', 'light', 'light']]);
    come.get(order[0])!(lightText(SNOW!));
    await turn();
    expect(lettersOf(s)).toEqual(['light', 'light', 'light']);
    come.get(order[1])!(lightText(SNOW!));
    await turn();
    expect(lettersOf(s)).toEqual(['dark', 'dark', 'dark']);
    s.element.remove();
  }
});

test('a photo that comes once more from elsewhere, as after its small version, is the same one to the letters', async () => {
  const s = await fading(Object.fromEntries(NAMES.map((name) => [name, upright(trunk(.77))])), standing());
  const seen = s.seen();
  expect(lettersOf(s)).toEqual(['dark', 'dark', 'dark']);
  const { source, source: { address, light } } = s;
  const real = address.getMockImplementation()!;
  light.mockImplementation(() => new Promise(() => {}));
  address.mockImplementation((id, size) => `${real(id, size)}#large`);
  boxes['now']![2] = 380;
  source.say({});
  await turn();
  expect([s.seen(), lettersOf(s), s.shade('value')]).toEqual([[...seen, ...seen], ['dark', 'dark', 'dark'], 0]);
  await s.faded();
  expect([s.seen(), lettersOf(s)]).toEqual([seen, ['dark', 'dark', 'dark']]);
});

test('on a tablet that is turned they are chosen anew, on the photos as they stand then', async () => {
  // the photo is seen whole there, in the middle of the screen, and what stands at the bottom lies on its light part
  const s = await setup({ files: NAMES.map((name) => ({ name, width: 1600, height: 1200 })), frame: frameOf({ pairs: false }), ...each(mapOf((x) => (x < .5 ? [12, 14, 18] : [250, 250, 250]), 1600, 1200)) });
  expect(lettersOf(s)).toEqual(['light', 'light', 'dark']);
  const seen = s.seen();
  vi.stubGlobal('innerWidth', 800);
  vi.stubGlobal('innerHeight', 1280);
  boxes = { place: [64, 56, 180, 26], now: [420, 640, 200, 190], value: [650, 780, 86, 44], photo: [-4, -4, 808, 1288] };
  window.dispatchEvent(new Event('resize'));
  await turn();
  expect([s.seen().at(-1), lettersOf(s)]).toEqual([seen[0], ['light', 'dark', 'dark']]);
  await s.pass(1);
  expect(lettersOf(s)).toEqual(['light', 'dark', 'dark']);
});

test('in a window of another size the photos stand elsewhere: what lies behind the letters follows at once, and the letters stay', async () => {
  const files = [{ name: 'duin', width: 1080, height: 1920 }, { name: 'zee', width: 1080, height: 1920 }];
  asked = (element) => (element.localName === 'mh-photo' ? [element.nextElementSibling ? -4 : 640, -4, 644, 808] : null);
  // in a smaller window the one at the left stands a little more to its side: what stands there comes to lie wholly on it
  boxes['now'] = [29 + (shiftAt(Math.floor(NOW.getTime() / MINUTE)).x + 1) * REST_STEP, 560, 330, 190];
  const s = await setup({ files, frame: frameOf({ photos: files.map(({ name }) => ({ file: `asset:${name}`, upright: true })) }), light: { duin: WOODS!, zee: SNOW! } });
  const size = async (width: number, height: number) => { vi.stubGlobal('innerWidth', width); vi.stubGlobal('innerHeight', height); window.dispatchEvent(new Event('resize')); await turn(); };
  expect(s.look('now')[0]).toBe('light');
  await size(1024, 600);
  expect(s.look('now')[0]).toBe('light');
  s.element.remove();
  const small = await setup({ files, frame: frameOf({ photos: files.map(({ name }) => ({ file: `asset:${name}`, upright: true })) }), light: { duin: SNOW!, zee: SNOW! } });
  expect(small.look('now')).toEqual(['dark', 0, 0]);
  // and in a larger one partly beside it: there they can no longer be read
  await size(1280, 800);
  expect([small.look('now')[0], small.shade('now') > .5, small.look('value')]).toEqual(['light', true, ['dark', 0, 0]]);
});

test('how light a photo is stays known when it is asked again and does not come, as with the hub away', async () => {
  const s = await setup(each(SNOW!));
  const { source, source: { address, light } } = s;
  expect(lettersOf(s)).toEqual(['dark', 'dark', 'dark']);
  const real = address.getMockImplementation()!;
  light.mockImplementation(() => Promise.reject(new Error('away')));
  address.mockImplementation((id, size) => `${real(id, size)}#large`);
  const calls = light.mock.calls.length;
  // the list came once more, and every file in it is another object
  source.put(source.view().files);
  await turn();
  expect([light.mock.calls.length > calls, lettersOf(s), s.shade('now')]).toEqual([true, ['dark', 'dark', 'dark'], 0]);
  await s.pass(1);
  expect(lettersOf(s)).toEqual(['dark', 'dark', 'dark']);
});

test('where there is no room for it to go out it ends at the letters of the other', async () => {
  [boxes['now'], boxes['value']] = [[64, 560, 280, 190], [815, 596, 400, 152]];
  const s = await setup({ hero: SOLAR, ...each(mapOf(trunk(.6))) });
  expect(lettersOf(s)).toEqual(['dark', 'dark', 'light']);
  boxes['now'] = [64, 560, 711, 190];
  await s.report('sun', 'measure_power', 1412);
  const [far, room] = [Math.hypot(400, 152 * 2), 1215 - 775];
  expect(far).toBeGreaterThan(room);
  expect([lettersOf(s), of(s, 'value', '--_fade')]).toEqual([['dark', 'dark', 'light'], '0px']);
  // cut off on the side of the other, and nowhere else; its own letters begin after that
  const cut = [...of(s, 'value', '--_off').matchAll(/(-?[\d.]+)px/g)].map(([, own]) => Number(own));
  expect(cut).toEqual([0, 0, 0, expect.closeTo(far - room, 1)]);
  expect(cssText()).toMatch(/\.corner::before \{ clip-path: var\(--_off, none\); \}/);
  boxes['now'] = [64, 560, 280, 190];
  await s.report('sun', 'measure_power', 412);
  expect(of(s, 'value', '--_off')).toBe('');
});

test('a light behind dark letters stays off the white ones beside it as well', async () => {
  [boxes['now'], boxes['value']] = [[64, 660, 330, 90], [815, 656, 400, 92]];
  // snow with a wire over it, and at the right the night
  const s = await setup({ hero: SOLAR, ...each(mapOf((x, y) => (x > .6 ? [12, 14, 18] : y > .84 && y < .85 ? [60, 60, 60] : [240, 240, 240]))) });
  expect([lettersOf(s), s.glow('now') > .2, s.look('value')]).toEqual([['dark', 'dark', 'light'], true, ['light', 0, 0]]);
  boxes['now'] = [64, 660, 560, 90];
  await s.report('sun', 'measure_power', 1412);
  expect([lettersOf(s), goes(s, 'now')]).toEqual([['dark', 'dark', 'light'], 815 - 64]);
  boxes['now'] = [64, 560, 700, 190];
  await s.report('sun', 'measure_power', 412);
  expect([lettersOf(s), of(s, 'now', '--_fade')]).toEqual([['dark', 'dark', 'light'], '0px']);
  const [, end] = [...of(s, 'now', '--_on').matchAll(/(-?[\d.]+)px/g)].map(([, own]) => Number(own));
  expect(Number.parseFloat(of(s, 'now', '--_far')) - end!).toBeCloseTo(815 - 64, 1);
});

// ----- the hub away, a message, a touch -----

test('a hub that does not answer: the photos go on, and what is known turns grey on a shade made for that grey', async () => {
  const s = await setup({ weather: true, light: Object.fromEntries(NAMES.map((name) => [name, ROCKS!])) });
  const white = s.shade('value');
  await s.change({ away: true });
  expect([s.all('.screen.framed.stale').length, s.text('.pill')]).toEqual([1, ['Je Homey antwoordt niet']]);
  const grey = greyOnPhoto(RUSTIG_STYLE, SEED);
  expect(s.all('.screen')[0]!.style.getPropertyValue('--_grey')).toBe(grey);
  expect(cssText()).toMatch(/\.framed\.stale :is\(\.weather, \.weather mh-icon, \.number\) \{ color: var\(--_grey\); \}/);
  expect(s.shade('value')).toBeGreaterThan(white);
  // the name of the album is no value
  expect(s.shade('place')).toBe(white);
  await s.pass(5);
  expect(s.seen()).toEqual([planned(5)]);
  await s.change({ away: false });
  expect([s.shade('value'), s.all('.screen')[0]!.style.getPropertyValue('--_grey')]).toEqual([white, '']);
});

test('a message stands in the middle over the photo and can be touched; what reads it out is there before it', async () => {
  const s = await setup();
  const card = () => s.all('mh-wall-message')[0] as HTMLElement & { look: string; message: unknown };
  const region = card().shadowRoot!.querySelector('[role="status"]');
  expect([card().message, card().closest('[aria-hidden="true"]')]).toEqual([null, null]);
  const message = { text: 'Er staat iemand aan de voordeur.', at: NOW.getTime(), until: null };
  await s.change({ message });
  expect([card().look, card().hasAttribute('data-rest-through'), card().parentElement!.className, region!.isConnected]).toEqual(['rest', true, 'said', true]);
  expect(region!.textContent).toContain(message.text);
  expect(s.seen()).toEqual([planned(0)]);
  // between what stands at the top and at the bottom, with all the room that is left
  expect(s.all('.picture')[0]!.children.length).toBe(3);
  expect(s.all('.picture')[0]!.children[1]!.className).toBe('said');
  expect(cssText()).toMatch(/\.said \{[^}]*flex: 1;/);
});

test('the camera of the wall comes over it, and a touch anywhere else is one on the button that wakes', async () => {
  const s = await setup({ weather: true });
  await s.report('Zender', 'alarm_battery', true);
  expect(s.element.shadowRoot!.firstElementChild!.className).toBe('wake');
  expect(s.element.shadowRoot!.lastElementChild!.localName).toBe('mh-wall-camera');
  expect(s.all('button, a, input, [tabindex]')).toHaveLength(1);
  expect(s.all('.screen [data-rest-through]').map((e) => e.localName)).toEqual(['mh-wall-message']);
  // and nobody hears anything of the picture
  expect(s.all('.picture *').filter((e) => e.localName !== 'mh-wall-message' && !e.querySelector('mh-wall-message') && !e.closest('[aria-hidden="true"]'))).toEqual([]);
  expect(s.frame()!.getAttribute('aria-hidden')).toBe('true');
});

// ----- a red alarm -----

test('a red alarm: the photo stands still and almost black, under the plain rest screen with its large clock and the alarm', async () => {
  const s = await setup({ weather: true, hub: { ...emptyWallHub(), inside: INSIDE!, outside: OUTSIDE! } });
  const without = await setup({ weather: true, hub: { ...emptyWallHub(), inside: INSIDE!, outside: OUTSIDE! }, frame: null });
  await s.report(...LEAK);
  await without.report(...LEAK);
  expect([s.frame()!.dimmed, s.frame()!.next, s.all('.corner, .framed')]).toEqual([true, null, []]);
  expect(s.all('.pill.alarm').map((pill) => pill.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['Badkamer · Wateralarm']);
  // drawn as always, only without the names for own CSS
  const nameless = without.all('.picture')[0]!.innerHTML.replace(/<!--.*?-->/g, '').replace(/ part="[^"]*"/g, '');
  const strip = (html: string) => html.replace(/<!--.*?-->/g, '').replace(/ (style|data-own-seed)="[^"]*"/g, '');
  expect(strip(s.all('.picture')[0]!.innerHTML)).toBe(strip(nameless));
  const still = s.seen();
  for (let at = 0; at < 3; at += 1) { await s.pass(5); expect(s.seen()).toEqual(still); }
  expect(s.text('.clock')).toEqual(['14:58']);
});

test('it has the dark values of the theme, in light too, for as long as the alarm lasts', async () => {
  const s = await setup({ mode: 'light', heroSeed: '#a6422a' });
  const screen = s.all('.screen')[0]!;
  const dark = coloursOn(RUSTIG_STYLE, SEED, 'dark');
  await s.report(...LEAK);
  for (const name of ['--rest-fg', '--c-on-surface', '--rest-alarm-bg', '--c-error-container']) expect([name, screen.style.getPropertyValue(name)]).toEqual([name, dark[name]]);
  // the hero in a colour of its own has that of the dark as well
  const hero = await setup({ mode: 'dark', heroSeed: '#a6422a', frame: null });
  expect(s.all('.hero')[0]!.style.getPropertyValue('--c-primary')).toBe(hero.all('.hero')[0]!.style.getPropertyValue('--c-primary'));
  await s.report('leak', 'alarm_water', false);
  expect(s.all('.screen')[0]).toBe(screen);
  expect(screen.getAttribute('style') ?? '').toBe('');
  // nothing to do for who has it dark already
  const night = await setup({ mode: 'dark' });
  await night.report(...LEAK);
  expect(night.all('.screen')[0]!.style.getPropertyValue('--rest-fg')).toBe('');
});

test('a large value in a colour of its own reads there too, in a theme that does not', async () => {
  const seed = '#a6422a';
  // letters that are dark in the dark as well
  const paper: Style = { ...RUSTIG_STYLE, components: { ...RUSTIG_STYLE.components, 'rest-accent': '#0b2a12', 'rest-fg-muted': '#303030' } };
  const names = ['--rest-accent', '--rest-fg-muted'];
  const own = (s: Awaited<ReturnType<typeof setup>>) => names.map((name) => s.all('.hero')[0]!.style.getPropertyValue(name));
  for (const mode of ['light', 'dark'] as const) {
    const s = await setup({ mode, look: paper, heroSeed: seed });
    await s.report(...LEAK);
    const readable = coloursOn(RUSTIG_STYLE, SEED, 'dark', seed);
    expect([mode, ...own(s)]).toEqual([mode, ...names.map((name) => readable[name])]);
    expect(s.all('.hero')[0]!.style.getPropertyValue('--c-primary')).toBe(readable['--c-primary']);
    // without an album it is the theme's own ground, and its own letters
    await s.change({ frame: null });
    expect([mode, ...own(s)]).toEqual([mode, '#0b2a12', '#303030']);
    await s.change({ frame: frameOf() });
    expect([mode, ...own(s)]).toEqual([mode, ...names.map((name) => readable[name])]);
  }
});

test('a colour of the large value that is too dark there is made readable, and the theme keeps its other letters', async () => {
  // the empty base draws with a colour as it was chosen
  const leeg = styleOf({ ...BUILT_IN[0]!, format: 2, base: 'leeg' });
  const seed = '#101040';
  const s = await setup({ mode: 'dark', look: leeg, heroSeed: seed });
  await s.report(...LEAK);
  const hero = s.all('.hero')[0]!;
  expect([hero.style.getPropertyValue('--c-primary'), s.all('.screen')[0]!.getAttribute('style') ?? '']).toEqual([coloursOn(RUSTIG_STYLE, SEED, 'dark', seed)['--c-primary'], '']);
  // one that reads is drawn as chosen
  await s.change({ heroSeed: '#ffd54f' });
  expect(hero.style.getPropertyValue('--c-primary')).toBe('#ffd54f');
  await s.change({ heroSeed: null });
  expect(hero.getAttribute('style') ?? '').toBe('');
});

test('after the alarm the next photo comes, however long it took', async () => {
  for (const minutes of [0, 5, 35]) {
    const s = await setup();
    const at = NAMES.indexOf(s.seen()[0]!);
    await s.report(...LEAK);
    if (minutes > 0) await s.pass(minutes);
    await s.report('leak', 'alarm_water', false);
    expect([minutes, s.frame()!.dimmed, s.seen()]).toEqual([minutes, false, [NAMES[(at + 1) % 4]]]);
    // and from there it goes on as it did
    await s.pass(5);
    expect(s.seen()).toEqual([NAMES[(at + 2) % 4]]);
    s.element.remove();
    vi.setSystemTime(NOW);
  }
});

test('an alarm that lasts from the night into the day dims the photo at once', async () => {
  const s = await setup({ night: true });
  await s.report(...LEAK);
  await s.change({ night: false });
  expect([s.frame()!.dimmed, s.all('.clock').length, s.text('.pill.alarm').length]).toEqual([true, 1, 1]);
});

// ----- it goes -----

test('it stops listening when it goes', async () => {
  const s = await setup();
  expect(s.source.heard()).toBeGreaterThan(1);
  const added = vi.spyOn(s.element, 'requestUpdate');
  s.element.remove();
  await turn();
  expect(s.source.heard()).toBe(1);
  added.mockClear();
  window.dispatchEvent(new Event('resize'));
  expect(added).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
