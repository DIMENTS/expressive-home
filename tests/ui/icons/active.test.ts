// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ICON_NAMES, ICONS } from '../../../src/ui/icons/icons';
import type { IconSet, SetDrawings } from '../../../src/ui/icons/sets/types';
import { DRAWINGS as LUCIDE } from '../../../src/ui/icons/sets/lucide';
import { DRAWINGS as PHOSPHOR } from '../../../src/ui/icons/sets/phosphor';
import { DRAWINGS as TABLER } from '../../../src/ui/icons/sets/tabler';
import { FakeImage } from '../../helpers/fake-image';

// Which drawing stands for an icon now: of Material, of the set that was chosen, or a file of the house.

/** Each time a set was asked for, and how that ends. */
const loads: { set: IconSet; came(drawings: SetDrawings): void; failed(): void }[] = [];
vi.mock('../../../src/ui/icons/sets/index', () => ({
  loadSet: (set: IconSet) => new Promise<SetDrawings>((resolve, reject) => { loads.push({ set, came: resolve, failed: () => { reject(new Error('no such file')); } }); }),
}));
const settled = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);
const asked = (): IconSet[] => loads.map(({ set }) => set);

// a page of its own for every test: what is loaded stays for as long as the page does
let page: typeof import('../../../src/ui/icons/active');
let told: () => void;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('Image', FakeImage);
  FakeImage.made = [];
  loads.length = 0;
  vi.resetModules();
  page = await import('../../../src/ui/icons/active');
  told = vi.fn();
  page.onIcons(told);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

test('an icon is the one of Material as long as nobody chose something else, and nothing is loaded for that', () => {
  for (const name of ICON_NAMES) expect(page.drawingOf(name)).toEqual({ svg: ICONS[name].outline, line: false, box: expect.stringMatching(/^[-\d]+ [-\d]+ \d+ \d+$/) as string, filled: ICONS[name].fill });
  expect(page.drawingOf('lightbulb').box).toBe('0 -960 960 960');
  expect(asked()).toEqual([]);
});

test('a name that is not known gives the neutral icon, also one that every object has', () => {
  for (const name of ['no_such_icon', 'constructor', '']) expect(page.drawingOf(name)).toBe(page.drawingOf('info'));
});

test('a set that is chosen takes over at once for the whole page when it is in, and until then it is Material', async () => {
  page.useIconSet('lucide');
  expect(asked()).toEqual(['lucide']);
  expect(page.iconSetState('lucide')).toBe('loading');
  expect(page.drawingOf('lightbulb')).toBe(page.drawingOf('lightbulb', 'material'));
  loads[0]!.came(LUCIDE);
  await settled();
  expect(told).toHaveBeenCalled();
  expect(page.iconSetState('lucide')).toBe('ready');
  const { svg, line, box, filled } = page.drawingOf('lightbulb');
  expect(svg).toContain(LUCIDE.icons.lightbulb![0]);
  expect([line, box, filled]).toEqual([true, '0 0 24 24', null]);
});

test('the drawing of a set is a whole one: in its own box, and a line with the pen it was drawn with', async () => {
  for (const [set, drawings] of [['phosphor', PHOSPHOR], ['tabler', TABLER], ['lucide', LUCIDE]] as const) {
    page.useIconSet(set);
    loads.at(-1)!.came(drawings);
    await settled();
    const { svg, line, box, filled } = page.drawingOf('lock');
    const [outline, fill] = drawings.icons.lock!;
    const element = (text: string): Element => new DOMParser().parseFromString(text, 'text/html').body.firstElementChild!;
    expect([set, element(svg).localName, element(svg).getAttribute('viewBox'), box, line]).toEqual([set, 'svg', drawings.box, drawings.box, drawings.line]);
    expect(svg).toContain(outline);
    expect([element(svg).getAttribute('stroke-width'), element(svg).getAttribute('stroke-linecap'), element(svg).getAttribute('stroke-linejoin')]).toEqual(line ? ['2', 'round', 'round'] : [null, null, null]);
    if (fill === undefined) expect([set, filled]).toEqual([set, null]);
    else {
      expect(filled).toContain(fill);
      expect([element(filled!).getAttribute('viewBox'), element(filled!).hasAttribute('stroke-width')]).toEqual([drawings.box, false]);
    }
  }
});

test('an icon that a set does not have stays the one of Material', async () => {
  page.useIconSet('tabler');
  loads[0]!.came(TABLER);
  await settled();
  const missing = ICON_NAMES.filter((name) => TABLER.icons[name] === undefined);
  expect(missing.length).toBeGreaterThan(0);
  for (const name of missing) expect(page.drawingOf(name)).toBe(page.drawingOf(name, 'material'));
  expect(page.drawingOf('no_such_icon').svg).toContain(TABLER.icons.info![0]);
});

test('back to Material is at once, and the set does not have to come in again after that', async () => {
  page.useIconSet('lucide');
  loads[0]!.came(LUCIDE);
  await settled();
  vi.mocked(told).mockClear();
  page.useIconSet(null);
  expect(told).toHaveBeenCalledTimes(1);
  expect(page.drawingOf('home').svg).toBe(ICONS.home.outline);
  page.useIconSet('lucide');
  expect(told).toHaveBeenCalledTimes(2);
  expect(page.drawingOf('home').svg).toContain(LUCIDE.icons.home![0]);
  expect(asked()).toEqual(['lucide']);
});

test('the same choice again tells nobody anything', async () => {
  page.useIconSet(null);
  expect(told).not.toHaveBeenCalled();
  page.useIconSet('lucide');
  loads[0]!.came(LUCIDE);
  await settled();
  vi.mocked(told).mockClear();
  page.useIconSet('lucide');
  expect(told).not.toHaveBeenCalled();
  expect(asked()).toEqual(['lucide']);
});

test('who chooses twice in a short time gets the last one, whichever comes in first', async () => {
  page.useIconSet('lucide');
  page.useIconSet('tabler');
  expect(asked()).toEqual(['lucide', 'tabler']);
  loads[0]!.came(LUCIDE);
  await settled();
  expect(page.drawingOf('home').svg).toBe(ICONS.home.outline);
  loads[1]!.came(TABLER);
  await settled();
  expect(page.drawingOf('home').svg).toContain(TABLER.icons.home![0]);
  page.useIconSet('phosphor');
  page.useIconSet('lucide');
  loads[2]!.came(PHOSPHOR);
  await settled();
  expect(page.drawingOf('home').svg).toContain(LUCIDE.icons.home![0]);
});

test('a set that does not want to come leaves Material and says so, and is asked for again later', async () => {
  expect(page.iconSetState('phosphor')).toBeNull();
  page.useIconSet('phosphor');
  vi.mocked(told).mockClear();
  loads[0]!.failed();
  await settled();
  expect(told).toHaveBeenCalledTimes(1);
  expect(page.iconSetState('phosphor')).toBe('broken');
  expect(page.drawingOf('home').svg).toBe(ICONS.home.outline);
  // choosing it again, or drawing with it, does not ask for it at every turn
  page.useIconSet('phosphor');
  page.drawingOf('home', 'phosphor');
  expect(asked()).toEqual(['phosphor']);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(asked()).toEqual(['phosphor', 'phosphor']);
  expect(page.iconSetState('phosphor')).toBe('broken');
  loads[1]!.failed();
  // twice as long each time, and never longer than an hour
  await vi.advanceTimersByTimeAsync(9_000);
  expect(loads).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(loads).toHaveLength(3);
  for (let nth = 2; nth < 14; nth += 1) {
    loads[nth]!.failed();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(loads).toHaveLength(nth + 2);
  }
  loads.at(-1)!.came(PHOSPHOR);
  await settled();
  expect(page.iconSetState('phosphor')).toBe('ready');
  expect(page.drawingOf('home').svg).toContain(PHOSPHOR.icons.home![0]);
});

test('an icon can be asked for of a set that the page does not use, and of Material while the page uses a set', async () => {
  expect(page.drawingOf('home', 'tabler').svg).toBe(ICONS.home.outline);
  expect(asked()).toEqual(['tabler']);
  loads[0]!.came(TABLER);
  await settled();
  expect(told).toHaveBeenCalled();
  expect(page.drawingOf('home', 'tabler').svg).toContain(TABLER.icons.home![0]);
  expect(page.drawingOf('home').svg).toBe(ICONS.home.outline);
  page.useIconSet('tabler');
  expect(page.drawingOf('home', 'material').svg).toBe(ICONS.home.outline);
  expect(asked()).toEqual(['tabler']);
});

test('the same drawing is one and the same thing each time, so that who draws it can tell whether something changed', async () => {
  expect(page.drawingOf('home')).toBe(page.drawingOf('home'));
  page.useIconSet('tabler');
  loads[0]!.came(TABLER);
  await settled();
  expect(page.drawingOf('home')).toBe(page.drawingOf('home', 'tabler'));
});

test('who stops listening hears nothing more', () => {
  const run = vi.fn();
  const stop = page.onIcons(run);
  page.useIconSet('lucide');
  const before = run.mock.calls.length;
  stop();
  page.useIconSet(null);
  expect(run).toHaveBeenCalledTimes(before);
  expect(vi.mocked(told).mock.calls.length).toBeGreaterThan(before);
});

const ZON = 'http://192.0.2.1:8790/api/file/0a';

test('a file of the house stands for an icon once its picture is on the page, and is fetched once', () => {
  expect([page.ownIcon(ZON, false), page.ownIcon(ZON, true)]).toEqual([null, null]);
  expect(FakeImage.asked()).toEqual([ZON]);
  FakeImage.made[0]!.onload!();
  expect(told).toHaveBeenCalledTimes(1);
  expect(page.ownIcon(ZON, true)).toEqual({ address: ZON });
  const own = page.ownIcon(ZON, false) as { mask: CSSStyleSheet };
  expect(own.mask.cssRules).toHaveLength(1);
  expect(own.mask.cssRules[0]!.cssText).toContain(`url("${ZON}")`);
  // one sheet for everything that shows it
  expect(page.ownIcon(ZON, false)).toBe(own);
  expect(page.ownIcon(ZON, true)).toBe(page.ownIcon(ZON, true));
  expect(FakeImage.asked()).toEqual([ZON]);
});

test('a file that cannot be fetched does not stand for an icon', () => {
  page.ownIcon(ZON, false);
  FakeImage.made[0]!.onerror!();
  expect([page.ownIcon(ZON, false), page.ownIcon(ZON, true)]).toEqual([null, null]);
});

test('nothing in the address of a file can end the rule it stands in', () => {
  const text: string[] = [];
  vi.stubGlobal('CSSStyleSheet', class { replaceSync(css: string): void { text.push(css); } });
  const address = 'data:image/svg+xml,"); } * { color: red; } a { b: url("\\\n';
  page.ownIcon(address, false);
  FakeImage.made[0]!.onload!();
  page.ownIcon(address, false);
  expect(text).toHaveLength(1);
  expect(text[0]).toContain('url("data:image/svg+xml,%22); } * { color: red; } a { b: url(%22%5C%0A")');
  // for browsers that know it only by its older name as well
  expect(text[0]!.match(/(-webkit-)?mask-image: url\(/g)).toEqual(['-webkit-mask-image: url(', 'mask-image: url(']);
});

test('a browser that makes no sheets shows a file only in its own colours', () => {
  vi.stubGlobal('CSSStyleSheet', class { constructor() { throw new TypeError('Illegal constructor'); } });
  page.ownIcon(ZON, false);
  FakeImage.made[0]!.onload!();
  expect(page.ownIcon(ZON, false)).toBeNull();
  expect(page.ownIcon(ZON, true)).toEqual({ address: ZON });
});
