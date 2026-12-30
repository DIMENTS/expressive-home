import { expect, test, type Browser, type BrowserContextOptions, type Frame, type Locator, type Page } from '@playwright/test';
import type { DeviceTileSpec } from '../src/dashboard/types';
import type { RawHomey } from '../src/homey/types';
import type { TileLayout } from '../src/layout/types';
import { asked, hubRaw, ID, LAPTOP, lamp, openPlan, says, section, tile, type Opened } from './plan-tools';
import { keptWidgets, RING, SHUT } from './widget-tools';

// An own widget that draws the tiles of a kind, as a browser shows it: chosen by somebody, and what of the tile stays with the
// dashboard whatever is drawn. A real alarm and where a lock is, a tap and the keyboard, what is heard, and when its frames run.

const VALVE = 'bedroom-valve';
const WARM = [['t-room', 'living-thermostat'], ['t-floor', 'bathroom-zone'], ['t-valve', VALVE], ['t-airco', 'study-airco']] as const;
const LAMPS = ['living-ceiling', 'living-reading', 'living-mood', 'kitchen-ceiling', 'hall-lamp', 'bedroom-night'];
/** Long enough to be held. */
const HELD = 900;

/** The ring as somebody pastes it; it also keeps what it is told of being seen, and is empty for a while before it draws, as on an old tablet. */
const HEARS = { ...RING, css: `${(RING as unknown as { css: string }).css}\nbody { visibility: hidden; }`, js: `${(RING as unknown as { js: string }).js}
const ring = onHomeyReady;
onHomeyReady = (Homey) => { window.seen = []; Homey.on('visibility', ({ visible }) => window.seen.push(visible)); setTimeout(() => { document.body.style.visibility = 'visible'; ring(Homey); }, 400); };` };
const seenIn = (frame: Frame): Promise<boolean[]> => frame.evaluate(() => (window as unknown as { seen: boolean[] }).seen);

/** The example house with a radiator that can leak. */
function raw(leaks: boolean): RawHomey {
  const own = hubRaw();
  const { [VALVE]: valve, 'kitchen-leak': sensor } = own.devices as unknown as Record<string, { capabilities: string[]; capabilitiesObj: Record<string, { value: unknown }> }>;
  valve!.capabilities.push('alarm_water');
  valve!.capabilitiesObj['alarm_water'] = { ...structuredClone(sensor!.capabilitiesObj['alarm_water']!), value: leaks };
  return own;
}

/**
 * A dashboard with what heats and cools, and under it more than fits on the screen; `guards`: locks and doors in place of that. `draws`: which
 * widget draws a kind of tile, `own`: and which one a tile alone. */
async function house(browser: Browser, { widgets = [], draws = {}, own = {}, guards = false, leaks = false, screen = LAPTOP, ...more }: { widgets?: readonly { id: string }[]; draws?: Record<string, string>; own?: Record<string, string>; guards?: boolean; leaks?: boolean; screen?: BrowserContextOptions } & Pick<Opened, 'hash' | 'before'> = {}) {
  const wide = (id: string, spec: Pick<DeviceTileSpec, 'kind' | 'deviceId'>): TileLayout => {
    const one = tile(id, spec as Parameters<typeof tile>[1]);
    return { ...one, size: 'wide', spec: { ...one.spec, size: 'wide' } as TileLayout['spec'] };
  };
  const first = guards ? section('own:first', 'Deuren', 'lock', [wide('t-lock', { kind: 'guard', deviceId: 'hall-lock' }), wide('t-garage', { kind: 'guard', deviceId: 'garage-door' })])
    : section('own:first', 'Klimaat', 'thermostat', WARM.map(([id, deviceId]) => ({ ...tile(id, { kind: 'climate', deviceId }), ...(own[id] ? { template: { use: own[id] } } : {}) })));
  const lamps = Array.from({ length: 60 }, (_, at) => lamp(`l-${at}`, LAMPS[at % LAMPS.length]!));
  const kept = keptWidgets(ID, widgets) as { 'dashboard.widgets': Record<string, object> };
  Object.assign(kept['dashboard.widgets'][ID]!, { faces: draws });
  return openPlan(browser, screen, {
    ...more, kept, house: { raw: raw(leaks), board: 'overview', layout: { known: [], names: {}, dashboards: [{ id: 'overview', name: 'Overzicht', icon: 'dashboard', sections: [first, section('own:lamps', 'Lampen', 'lightbulb', lamps)], arrangement: { kind: 'grid', columns: 1 } }] } },
  });
}

const tileAt = (page: Page, id: string): Locator => page.locator(`mh-dashboard [data-tile-id="${id}"]`);
const drawn = (page: Page, id: string): Locator => tileAt(page, id).locator('.tile.by-widget');
const framesOf = (page: Page): Locator => page.locator('mh-dashboard mh-tile-widget iframe');
const frameIn = async (page: Page, id: string): Promise<Frame> => (await (await tileAt(page, id).locator('mh-tile-widget iframe').elementHandle())!.contentFrame())!;
const touchOf = (page: Page, id: string): Locator => tileAt(page, id).locator('.face[role="button"]');
const nameOf = (page: Page, id: string): Promise<string | null> => touchOf(page, id).getAttribute('aria-label');
const windowOf = (page: Page): Locator => page.locator('mh-device-panel mh-sheet[open]');
const middleOf = async (of: Locator): Promise<[number, number]> => { const { x, y, width, height } = (await of.boundingBox())!; return [x + width / 2, y + height / 2]; };

async function closeAll(page: Page): Promise<void> {
  const open = page.locator('mh-sheet[open]');
  for (let left = await open.count(); left > 0; left -= 1) {
    await page.keyboard.press('Escape');
    await expect(open).toHaveCount(left - 1);
  }
}

/** Opens what is set of the look of a tile, where it also says why a widget does not draw it. */
async function lookOf(page: Page, id: string): Promise<Locator> {
  await page.getByRole('button', { name: 'Bewerken', exact: true }).first().click();
  await tileAt(page, id).getByRole('button', { name: /menu openen$/ }).click();
  await page.getByRole('menuitem', { name: 'Tegel instellen…' }).click();
  return page.locator('mh-tile-panel mh-tile-look');
}

/** How much of a picture is something else than its most common colour and what is nearly that, from 0 to 1: of an empty face that is nothing. */
const drawnIn = (page: Page, pictures: readonly Buffer[]): Promise<number[]> => page.evaluate((all) => Promise.all(all.map(async (source) => {
  const image = new Image();
  image.src = `data:image/png;base64,${source}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  // without its corners and its edge
  const [left, top] = [Math.round(image.width * 0.08), Math.round(image.height * 0.1)];
  [canvas.width, canvas.height] = [image.width - 2 * left, image.height - 2 * top];
  const pen = canvas.getContext('2d')!;
  pen.drawImage(image, -left, -top);
  const { data } = pen.getImageData(0, 0, canvas.width, canvas.height);
  const count = new Map<number, number>();
  const light = (at: number): number => data[at]! * 0.3 + data[at + 1]! * 0.6 + data[at + 2]! * 0.1;
  for (let at = 0; at < data.length; at += 4) { const own = Math.round(light(at) / 8); count.set(own, (count.get(own) ?? 0) + 1); }
  const ground = [...count].reduce((one, other) => (other[1] > one[1] ? other : one))[0] * 8;
  let other = 0;
  for (let at = 0; at < data.length; at += 4) if (Math.abs(light(at) - ground) > 60) other += 1;
  return other / (data.length / 4);
})), pictures.map((picture) => picture.toString('base64')));

test('a ring that is pasted and chosen in Theme draws what heats and cools; one in alarm is the red tile, at once and without an empty face between them', async ({ browser }) => {
  const { page, clean } = await house(browser, { leaks: true });
  const names = Object.fromEntries(await Promise.all(WARM.map(async ([id]) => [id, await nameOf(page, id)] as const)));
  await page.getByRole('button', { name: 'Bewerken', exact: true }).first().click();
  await page.getByRole('button', { name: 'Tegel toevoegen' }).first().click();
  const add = page.locator('mh-add-panel');
  await add.getByRole('radio', { name: 'Widgets' }).click();
  await add.getByRole('button', { name: 'Widget toevoegen' }).click();
  await add.locator('mh-own-widgets textarea').fill(JSON.stringify(HEARS));
  await add.getByRole('button', { name: 'Toevoegen', exact: true }).click();
  await expect(framesOf(page)).toHaveCount(0);
  await add.locator('mh-own-widgets').getByRole('button', { name: /^Kiezen in Thema/ }).click();
  const theme = page.locator('mh-theme-panel');
  // it opens at what the widget draws
  await theme.locator('mh-template-kinds [data-kind="climate"]').getByRole('radio', { name: /Thermostaatring/ }).click();
  await closeAll(page);
  await page.getByRole('button', { name: 'Klaar' }).first().click();

  for (const id of ['t-room', 't-floor', 't-airco']) await expect(drawn(page, id)).toHaveCount(1);
  const valve = tileAt(page, 't-valve');
  await expect(valve).toHaveAttribute('state', 'danger');
  await expect(valve).toContainText('Radiator');
  await expect(drawn(page, 't-valve')).toHaveCount(0);
  for (const id of ['t-room', 't-floor', 't-airco']) expect(await nameOf(page, id)).toBe(names[id]);

  await says(page, VALVE, 'alarm_water', false);
  const pictures: Buffer[] = [];
  const late = Date.now() + 10_000;
  while (pictures.length < 10 || (await drawn(page, 't-valve').count() === 0 && Date.now() < late)) pictures.push(await valve.screenshot());
  await expect(drawn(page, 't-valve')).toHaveCount(1);
  pictures.push(await valve.screenshot());
  for (const [at, share] of (await drawnIn(page, pictures)).entries()) expect(share, `picture ${at}`).toBeGreaterThan(0.01);
  const frame = await frameIn(page, 't-valve');
  const quiet = await nameOf(page, 't-valve');
  const before = await seenIn(frame);

  // in the same moment that the page hears of it
  const at = await valve.evaluate(async (own, device) => {
    window.hub.says(device, 'alarm_water', true);
    for (let turn = 1; turn <= 10; turn += 1) {
      await new Promise((done) => { requestAnimationFrame(done); });
      if (own.getAttribute('state') === 'danger' && !own.shadowRoot!.querySelector('.by-widget')) return turn;
    }
    return null;
  }, VALVE);
  expect(at).not.toBeNull();
  await expect.poll(async () => (await seenIn(frame)).slice(before.length)).toEqual([false]);
  expect(await nameOf(page, 't-valve')).not.toBe(quiet);
  // back again it is the same frame
  await says(page, VALVE, 'alarm_water', false);
  await expect(drawn(page, 't-valve')).toHaveCount(1);
  await expect.poll(async () => (await seenIn(frame)).slice(before.length)).toEqual([false, true]);
  expect(await nameOf(page, 't-valve')).toBe(quiet);
  await clean();
});

test('a tap and a long press on a drawn tile open its window, Tab shows the focus ring, and its frame goes a while after it is out of sight', async ({ browser }) => {
  const { page, clean } = await house(browser, { widgets: [HEARS], draws: { climate: RING.id }, before: (own) => own.clock.install() });
  await expect(drawn(page, 't-room')).toHaveCount(1);
  const touch = touchOf(page, 't-room');
  await page.mouse.click(...await middleOf(touch));
  await expect(windowOf(page)).toHaveCount(1);
  await closeAll(page);
  await page.mouse.move(...await middleOf(touch));
  await page.mouse.down();
  await page.clock.runFor(HELD);
  await page.mouse.up();
  await expect(windowOf(page)).toHaveCount(1);
  await closeAll(page);

  await page.getByRole('button', { name: 'Bewerken', exact: true }).first().focus();
  for (let at = 0; at < 30 && !await touch.evaluate((own) => own.matches(':focus-visible')); at += 1) await page.keyboard.press('Tab');
  await expect(touch).toBeFocused();
  const outline = await tileAt(page, 't-room').evaluate((own) => [...own.shadowRoot!.querySelectorAll('.tile, .face')].map((one) => getComputedStyle(one)).some(({ outlineStyle, outlineWidth }) => outlineStyle === 'solid' && Number.parseFloat(outlineWidth) >= 2));
  expect(outline).toBe(true);
  expect(await page.evaluate(() => { let at = document.activeElement; while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement; return at?.localName; })).not.toBe('iframe');

  await expect(framesOf(page)).toHaveCount(WARM.length);
  await tileAt(page, 'l-59').scrollIntoViewIfNeeded();
  await expect.poll(() => tileAt(page, 't-room').evaluate((own) => own.getBoundingClientRect().bottom)).toBeLessThan(0);
  await expect.poll(async () => (await seenIn(await frameIn(page, 't-room'))).at(-1)).toBe(false);
  await page.clock.fastForward(31_000);
  await expect(framesOf(page)).toHaveCount(0);
  await expect(page.locator('mh-dashboard .by-widget')).toHaveCount(0);
  await tileAt(page, 't-room').scrollIntoViewIfNeeded();
  await expect(tileAt(page, 't-room')).toContainText('Thermostaat');
  await expect(drawn(page, 't-room')).toHaveCount(1);
  await clean();
});

test('a lock and a garage door that a widget always draws as shut say in the bar how they are, and opening them asks to hold', async ({ browser }) => {
  const { page, clean } = await house(browser, { widgets: [SHUT], draws: { guard: SHUT.id }, guards: true });
  const bar = (id: string) => tileAt(page, id).locator('.layer > .foot');
  for (const id of ['t-lock', 't-garage']) await expect(drawn(page, id)).toHaveCount(1);
  await expect((await frameIn(page, 't-lock')).locator('b')).toHaveText('Op slot');
  await expect((await frameIn(page, 't-garage')).locator('b')).toHaveText('Dicht');
  await says(page, 'hall-lock', 'locked', false);
  await says(page, 'garage-door', 'garagedoor_closed', false);
  await expect(bar('t-lock').locator('.strip')).toHaveText('Van slot');
  await expect(bar('t-lock').locator('.called')).toHaveText('Voordeur');
  await expect(bar('t-garage').locator('.strip')).toHaveText(/^Open/);
  expect(await nameOf(page, 't-lock')).toContain('Van slot');
  for (const [id, drawing] of [['t-lock', 'Op slot'], ['t-garage', 'Dicht']] as const) {
    await expect(drawn(page, id)).toHaveCount(1);
    await expect((await frameIn(page, id)).locator('b')).toHaveText(drawing);
    // what the bar says lies on top of what is drawn, all of it in the tile
    const seen = await tileAt(page, id).evaluate((own) => {
      const [box, line] = ['.tile', '.foot > .line'].map((what) => own.shadowRoot!.querySelector(what)!.getBoundingClientRect()) as [DOMRect, DOMRect];
      const foot = own.shadowRoot!.querySelector('.layer > .foot')!;
      return [line.top >= box.top && line.bottom <= box.bottom, getComputedStyle(foot).visibility, getComputedStyle(foot).opacity];
    });
    expect(seen).toEqual([true, 'visible', '1']);
  }

  await says(page, 'hall-lock', 'locked', true);
  await expect(bar('t-lock').locator('.strip')).toHaveText('Op slot');
  const unlock = tileAt(page, 't-lock').getByRole('button', { name: 'Voordeur ontgrendelen' });
  await unlock.click();
  const question = page.locator('mh-dialog[open]');
  await expect(question.getByRole('heading', { name: 'Voordeur ontgrendelen?' })).toBeVisible();
  // the second tap of a double one does nothing in it yet
  await expect(async () => {
    if (await question.count() > 0) await question.getByRole('button', { name: 'Annuleren', exact: true }).click({ timeout: 1000 });
    await expect(question).toHaveCount(0, { timeout: 500 });
  }).toPass();
  expect(await asked(page)).toEqual([]);
  await page.mouse.move(...await middleOf(unlock));
  await page.mouse.down();
  await expect.poll(() => asked(page)).toEqual([['hall-lock', 'locked', false]]);
  await page.mouse.up();
  await expect(bar('t-lock').locator('.strip')).toHaveText('Van slot');
  await clean();
});

test('in a browser without inert a tap does not get into the frame, nor does Tab', async ({ browser }) => {
  const { page, clean } = await house(browser, { widgets: [HEARS], draws: { climate: RING.id }, before: (own) => own.addInitScript(() => { delete (HTMLElement.prototype as Partial<HTMLElement>).inert; }) });
  await expect(drawn(page, 't-room')).toHaveCount(1);
  const frame = await frameIn(page, 't-room');
  await frame.evaluate(() => {
    const w = window as unknown as { touched: string[] };
    w.touched = [];
    for (const type of ['pointerdown', 'mousedown', 'click', 'keydown', 'focus']) window.addEventListener(type, () => w.touched.push(type), true);
  });
  const { x, y, width, height } = (await tileAt(page, 't-room').boundingBox())!;
  for (const [across, down] of [[0.5, 0.5], [0.2, 0.8]] as const) {
    await page.mouse.click(x + width * across, y + height * down);
    await expect(windowOf(page)).toHaveCount(1);
    await closeAll(page);
  }
  for (let at = 0; at < 12; at += 1) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => { let own = document.activeElement; while (own?.shadowRoot?.activeElement) own = own.shadowRoot.activeElement; return own?.localName; })).not.toBe('iframe');
  }
  expect(await frame.evaluate(() => (window as unknown as { touched: string[] }).touched)).toEqual([]);
  await clean();
});

test('the safe page and a tablet with Fully have no frame, and where the look of a tile is set stands why', async ({ browser }) => {
  const drawing = { widgets: [RING], draws: { climate: RING.id } };
  const fully = (own: Page) => own.addInitScript(() => { (window as unknown as { fully: unknown }).fully = { getScreenBrightness: () => 200, setScreenBrightness: () => {}, getScreenOn: () => true, turnScreenOff: () => {}, turnScreenOn: () => {}, bind: () => {} }; });
  for (const [how, why] of [[{ hash: '#veilig' }, 'Eigen widgets staan nu uit'], [{ before: fully }, 'omdat Fully Kiosk ze te veel kan laten doen']] as const) {
    const { page, clean } = await house(browser, { ...drawing, ...how });
    await expect(tileAt(page, 't-room')).toContainText('Thermostaat');
    const look = await lookOf(page, 't-room');
    await expect(look).toContainText(why);
    // two pictures after everything of the page is there
    await page.evaluate(async () => { await document.fonts.ready; for (let i = 0; i < 2; i += 1) await new Promise((done) => { requestAnimationFrame(done); }); });
    await expect(framesOf(page)).toHaveCount(0);
    await clean();
  }
});

test('a widget that never says it is ready is tried twice, and then no more', async ({ browser }) => {
  const never = { ...RING, id: 'never-ready', name: 'Nooit klaar', js: 'function onHomeyReady() {}' };
  let begun = 0;
  const { page, clean } = await house(browser, {
    // on one tile alone: more of them would begin at the same time
    widgets: [never], own: { 't-room': `widget:${never.id}` }, before: async (own) => {
      own.on('frameattached', () => { begun += 1; });
      await own.clock.install();
    },
  });
  for (const turn of [1, 2]) {
    await expect.poll(() => begun).toBe(turn);
    await expect(framesOf(page)).toHaveCount(1);
    await page.clock.runFor(10_500);
    await expect(drawn(page, 't-room')).toHaveCount(0);
  }
  await expect(framesOf(page)).toHaveCount(0);
  for (let at = 0; at < 4; at += 1) await page.clock.runFor(10_000);
  expect(begun).toBe(2);
  await expect(tileAt(page, 't-room')).toContainText('Thermostaat');
  await expect(await lookOf(page, 't-room')).toContainText('Nooit klaar liep hier vast');
  await clean();
});
