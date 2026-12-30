import { expect, test, type Browser, type BrowserContextOptions, type Locator, type Page } from '@playwright/test';
import { drag, finger, pinch, thrown, tipSeen, type Finger, type Point } from './touch';

// Swiping between the dashboards on a phone, with the example house. First that it takes nothing away: every movement of a
// finger that did something without it still does exactly that. Then swiping itself.

const WIDTH = 390;
const PHONE: BrowserContextOptions = { viewport: { width: WIDTH, height: 844 }, screen: { width: WIDTH, height: 844 }, hasTouch: true, isMobile: true, locale: 'nl-NL', timezoneId: 'Europe/Amsterdam', baseURL: 'http://localhost:5276/' };
const OVERVIEW = 'overview';
const OWN = 'd-avond';
const ROOMS = 'view:rooms';

interface App extends HTMLElement {
  controller: { edit(change: unknown): void; openBoard(id: string): void; getState(): { boardId: string; openDeviceId: string | null } };
  store: { getDevices(): Device[]; apply(event: unknown): void };
  hintedAt: number;
}
interface Device { id: string; deviceClass: string; capabilities: Record<string, { value: unknown }> }

/** Own dashboards besides the Overzicht: one with all that needs a finger, between the Overzicht and the rooms. */
const furnish = (page: Page) => page.evaluate(([board]) => {
  const { controller } = document.querySelector<App>('mh-app')!;
  const tile = (id: string, spec: Record<string, unknown>, size = 'single') => ({ id, spec: { id, size, ...spec }, size, label: null, icon: null, source: 'device' });
  const lamp = (id: string, deviceId: string, size?: string) => tile(id, { kind: 'light', deviceId, onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, size);
  const section = (id: string, name: string, tiles: unknown[], more = {}) => ({ id: `own:${id}`, kind: 'own', column: 'left', name, icon: 'lightbulb', tiles, hero: null, ...more });
  controller.edit({ type: 'add-dashboard', dashboard: { id: board, name: 'Avond', icon: 'bed', sections: [
    section('lamps', 'Lampen', ['living-ceiling', 'living-reading', 'living-mood', 'kitchen-ceiling', 'kitchen-counter', 'hall-lamp', 'bedroom-ceiling', 'bedroom-night'].map((id) => lamp(`l-${id}`, id))),
    section('wide', 'Breed', [lamp('w-lamp', 'study-desk', 'wide'), tile('w-lock', { kind: 'guard', deviceId: 'hall-lock' }, 'wide')]),
    section('drawn', 'Weer en verloop', [tile('w-weather', { kind: 'widget', widget: 'weather', settings: { days: true } }, 'wide'),
      tile('w-chart', { kind: 'widget', widget: 'chart', settings: { values: 'living-thermostat/measure_temperature', period: 'today' } }, 'wide')]),
    section('folded', 'Ingeklapt', [lamp('f-lamp', 'bathroom-mirror')], { folded: true }),
    section('more', 'Meer', ['living-ceiling', 'living-reading', 'living-mood', 'kitchen-ceiling', 'kitchen-counter', 'hall-lamp'].map((id) => lamp(`m-${id}`, id, 'wide'))),
  ] } });
  controller.edit({ type: 'set-phone-size', dashboardId: board, tileId: 'w-lamp', size: 'wide' });
  controller.edit({ type: 'set-phone-size', dashboardId: board, tileId: 'w-lock', size: 'wide' });
  controller.edit({ type: 'set-chart', dashboardId: 'overview', chart: 'battery' });
}, [OWN]);

/** A phone in the example house; `kept`: what it has stored of its own. */
async function phone(browser: Browser, { kept = {}, tip = false, options = {}, start = OWN }: { kept?: Record<string, string>; tip?: boolean; options?: BrowserContextOptions; start?: string } = {}) {
  const context = await browser.newContext({ ...PHONE, ...options });
  if (!tip) await tipSeen(context);
  // a browser may be told that it has a touch screen, and still say that it is used with a mouse
  await context.addInitScript(() => {
    const asked = window.matchMedia.bind(window);
    if (!asked('(pointer: coarse)').matches) window.matchMedia = (query) => asked(query === '(pointer: coarse)' ? 'all' : query);
  });
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(`console: ${message.text()}`); });
  page.on('pageerror', (error) => problems.push(`error: ${error.message}`));
  await page.addInitScript((stored) => {
    (window as unknown as { violations: string[] }).violations = [];
    document.addEventListener('securitypolicyviolation', (event) => (window as unknown as { violations: string[] }).violations.push(`${event.violatedDirective} ${event.blockedURI}`));
    try { for (const [name, value] of Object.entries(stored)) localStorage.setItem(name, value); } catch { /* the frame of an own widget keeps nothing */ }
  }, kept);
  await page.goto('/');
  const enter = async () => {
    await page.getByRole('button', { name: /voorbeeldhuis/i }).first().tap();
    await expect(page.locator('mh-dashboard mh-flow-tile')).toHaveCount(4);
  };
  await enter();
  await furnish(page);
  const to = async (board: string) => {
    await page.evaluate((id) => document.querySelector<App>('mh-app')!.controller.openBoard(id), board);
    await expect(page.locator('mh-dashboard').locator(board === ROOMS ? 'mh-rooms' : board === OWN ? '[data-tile-id="w-lock"]' : 'mh-hero')).toHaveCount(1);
    await still(page);
  };
  await to(start);
  const clean = async () => {
    expect(problems).toEqual([]);
    expect(await page.evaluate(() => (window as unknown as { violations: string[] }).violations)).toEqual([]);
  };
  return { context, page, enter, to, clean, board: () => page.evaluate(() => document.querySelector<App>('mh-app')!.controller.getState().boardId), y: () => page.evaluate(() => window.scrollY) };
}
type Phone = Awaited<ReturnType<typeof phone>>;

/** Waits until nothing scrolls or swipes any more, for so long that a new finger is a new movement. */
const still = (page: Page) => page.evaluate(() => new Promise<void>((done) => {
  const app = document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!.querySelector('.app')!;
  let since = performance.now();
  let last = '';
  const look = (): void => {
    const now = `${window.scrollY} ${window.visualViewport!.offsetLeft} ${window.visualViewport!.scale} ${app.className}`;
    if (now !== last || app.classList.contains('swiping')) since = performance.now();
    last = now;
    if (performance.now() - since > 260) done();
    else requestAnimationFrame(look);
  };
  look();
}));

const tile = (page: Page, id: string) => page.locator(`mh-dashboard [data-tile-id="${id}"]`);
/** Brings it to the middle of the window; a place in it, by parts of its width and height. */
async function placeIn(page: Page, part: Locator, across = 0.5, down = 0.5): Promise<Point> {
  await part.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await still(page);
  const box = (await part.boundingBox())!;
  return { x: box.x + box.width * across, y: box.y + box.height * down };
}
const beside = ({ x, y }: Point, dx: number, dy: number): Point => ({ x: x + dx, y: y + dy });

/** A sweep to the side over this part of the width, too slow to be thrown and not lifted; within reach of one hand. */
const sweep = (page: Page, touch: Finger, part: number, y = 500) => drag(page, touch, { x: part < 0 ? 350 : 40, y }, { x: (part < 0 ? 350 : 40) + WIDTH * part, y }, { steps: 8, wait: 16 });
/** Rests before it is lifted, so that it is not thrown. */
const lift = async (page: Page, touch: Finger, rest = 120) => { await page.waitForTimeout(rest); await touch('touchEnd'); };

// ----- the same finger, with swiping on and switched off -----

test.describe('what a finger did already goes as it does without swiping', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'only its protocol makes real touches');

  interface Hand { p: Phone; page: Page; touch: Finger }
  let hands: [on: Hand, off: Hand];
  test.beforeAll(async ({ browser, browserName }) => {
    if (browserName !== 'chromium') return;
    const hand = async (kept: Record<string, string>): Promise<Hand> => { const p = await phone(browser, { kept }); return { p, page: p.page, touch: await finger(p.page) }; };
    hands = [await hand({}), await hand({ 'dashboard.swipe': 'off' })];
  });
  test.afterAll(async () => { for (const { p } of hands ?? []) await p.context.close(); });
  // one page for all of them: each begins with it as it was
  test.beforeEach(async () => {
    for (const { p, page } of hands) {
      await page.keyboard.press('Escape');
      await expect(page.locator('mh-sheet[open]')).toHaveCount(0);
      if (await p.board() !== OWN) await p.to(OWN);
      await page.evaluate(() => {
        const app = document.querySelector<App>('mh-app')!;
        const kept = (window as unknown as { kept?: [string, Record<string, unknown>][] });
        kept.kept ??= app.store.getDevices().map((device) => [device.id, Object.fromEntries(Object.entries(device.capabilities).map(([id, cap]) => [id, cap.value]))]);
        for (const [deviceId, values] of kept.kept) for (const [capabilityId, value] of Object.entries(values)) app.store.apply({ type: 'capability', deviceId, capabilityId, value, at: null });
        app.hintedAt = Number.NEGATIVE_INFINITY;
        window.scrollTo(0, 0);
      });
      await still(page);
    }
  });

  /** What there is to see of what a finger did: where the page is, every lamp and lock, and what lies open. */
  const facts = async ({ p, page }: Hand) => ({
    board: await p.board(), y: Math.round(await p.y()),
    house: await page.evaluate(() => document.querySelector<App>('mh-app')!.store.getDevices().filter((device) => ['light', 'lock'].includes(device.deviceClass))
      .map(({ id, capabilities }) => `${id} ${['onoff', 'dim', 'locked'].flatMap((name) => (capabilities[name] ? [String(capabilities[name].value)] : [])).join(' ')}`)),
    open: await page.locator('mh-sheet[open], mh-popup[open], mh-dimmer, mh-dialog[open]').count(),
  });
  type Facts = Awaited<ReturnType<typeof facts>>;

  /** The same movement on both; neither is on another dashboard after it. What scrolled is the same but for a hair. */
  async function both(movement: (hand: Hand) => Promise<unknown>, more: (hand: Hand) => Promise<unknown> = async () => null): Promise<{ on: Facts; before: Facts; extra: unknown }> {
    const before = await facts(hands[0]);
    const found: { after: Facts; extra: unknown }[] = [];
    for (const hand of hands) {
      await movement(hand);
      await still(hand.page);
      found.push({ after: await facts(hand), extra: await more(hand) });
      await hand.p.clean();
    }
    const [on, off] = found as [typeof found[0], typeof found[0]];
    expect({ ...on.after, y: 0 }).toEqual({ ...off.after, y: 0 });
    expect(Math.abs(on.after.y - off.after.y), `${on.after.y} and ${off.after.y}`).toBeLessThanOrEqual(30);
    expect(on.extra).toEqual(off.extra);
    expect(on.after.board).toBe(before.board);
    return { on: on.after, before, extra: on.extra };
  }
  const lampOf = ({ house }: Facts, id: string) => house.find((one) => one.startsWith(`${id} `));

  for (const [name, place] of [
    ['over the lamps', (page: Page) => placeIn(page, tile(page, 'l-hall-lamp'))],
    ['over a slider', (page: Page) => placeIn(page, tile(page, 'w-lamp').locator('mh-slider'))],
    ['beside a tile', (page: Page) => placeIn(page, page.locator('mh-dashboard mh-section .head').filter({ hasText: 'Breed' }), 0.7)],
  ] as const) {
    test(`straight up and down ${name}`, async () => {
      let first = 0;
      const { on, before } = await both(async ({ page, touch, p }) => {
        const at = await place(page);
        const from = await p.y();
        await drag(page, touch, at, beside(at, 0, -240), { steps: 14 });
        await lift(page, touch);
        await still(page);
        first = (await p.y()) - from;
        expect(first).toBeGreaterThan(180);
        await drag(page, touch, { x: at.x, y: 300 }, { x: at.x, y: 400 }, { steps: 8 });
        await lift(page, touch);
      });
      expect([on.house, on.open]).toEqual([before.house, 0]);
    });
  }

  for (const [name, across, turns] of [['1.1 across to 1 up', 1.1, false], ['1.5 across to 1 up', 1.5, false], ['1.5 across to 1 up, and then up, as a thumb turns', 1.5, true]] as const) {
    test(`slanting, ${name}`, async () => {
      const { on, before } = await both(async ({ page, touch }) => {
        const from = { x: 330, y: 620 };
        if (turns) {
          await drag(page, touch, from, beside(from, -60, -60 / across), { steps: 5 });
          for (let step = 1; step <= 14; step += 1) { await touch('touchMove', from.x - 60 - step, from.y - 60 / across - step * 20); await page.waitForTimeout(16); }
        } else await drag(page, touch, from, beside(from, -160 * across, -160), { steps: 14 });
        await lift(page, touch);
      });
      // of one that only goes as flat as this the browser itself makes no scrolling
      if (across < 1.5 || turns) expect(on.y).toBeGreaterThan(100);
      expect([on.house, on.open]).toEqual([before.house, 0]);
    });
  }

  test('a lamp that is held and then dimmed, up and to the side', async () => {
    const { on, before } = await both(async ({ page, touch }) => {
      const at = await placeIn(page, tile(page, 'l-living-reading'), 0.7);
      await touch('touchStart', at.x, at.y);
      await page.waitForTimeout(450);
      await expect(page.locator('mh-dimmer')).toHaveCount(1);
      for (const [dx, dy] of [[0, -20], [0, -40], [0, -60], [-30, -60], [-60, -60], [-90, -60], [-120, -60]] as const) { await touch('touchMove', at.x + dx, at.y + dy); await page.waitForTimeout(20); }
      await touch('touchEnd');
      await expect(page.locator('mh-dimmer')).toHaveCount(0);
    });
    expect(lampOf(on, 'living-reading')).not.toBe(lampOf(before, 'living-reading'));
    expect([on.y, on.open]).toEqual([before.y, 0]);
  });

  test('a slider: held and then slid it dims; slid at once it tells that it wants to be held', async () => {
    const told = ({ page }: Hand) => page.locator('mh-snackbar').getByText('Houd een schuif even vast en veeg dan opzij.').isVisible();
    const slid = await both(async ({ page, touch }) => {
      const at = await placeIn(page, tile(page, 'w-lamp').locator('mh-slider'), 0.8);
      await touch('touchStart', at.x, at.y);
      await page.waitForTimeout(450);
      for (let step = 1; step <= 10; step += 1) { await touch('touchMove', at.x - step * 20, at.y); await page.waitForTimeout(16); }
      await touch('touchEnd');
    }, told);
    expect([lampOf(slid.on, 'study-desk') === lampOf(slid.before, 'study-desk'), slid.extra]).toEqual([false, false]);
    const hasty = await both(async ({ page, touch }) => {
      const at = await placeIn(page, tile(page, 'w-lamp').locator('mh-slider'), 0.8);
      await drag(page, touch, at, beside(at, -200, 0));
      await touch('touchEnd');
    }, told);
    expect([hasty.on.house, hasty.extra]).toEqual([slid.on.house, true]);
  });

  test('a tile that is held opens its window', async () => {
    const { on, before } = await both(async ({ page, touch }) => {
      const at = await placeIn(page, tile(page, 'l-kitchen-counter'), 0.7);
      await touch('touchStart', at.x, at.y);
      await page.waitForTimeout(600);
      await touch('touchEnd');
      await expect(page.locator('mh-device-panel mh-sheet[open]')).toHaveCount(1);
    });
    expect([on.open, on.house]).toEqual([1, before.house]);
  });

  test('a lock opens when it is held, and not by a finger that goes across it', async () => {
    const button = (page: Page) => tile(page, 'w-lock').getByRole('button', { name: 'Voordeur ontgrendelen' });
    // with swiping on this is a swipe, as it is anywhere: the lock is what it was, and nothing opened
    for (const hand of hands) {
      const before = await facts(hand);
      const at = await placeIn(hand.page, button(hand.page), 0.8);
      await drag(hand.page, hand.touch, at, beside(at, -200, 0), { steps: 8 });
      await lift(hand.page, hand.touch, 300);
      await still(hand.page);
      const after = await facts(hand);
      expect([after.board, after.house, after.open]).toEqual([hand === hands[0] ? ROOMS : OWN, before.house, 0]);
      await hand.p.to(OWN);
    }
    const { on } = await both(async ({ page, touch }) => {
      const at = await placeIn(page, button(page));
      await touch('touchStart', at.x, at.y);
      await page.waitForTimeout(950);
      await touch('touchEnd');
      // until the lock answers
      await expect(tile(page, 'w-lock').locator('.state')).toHaveText('Van slot');
    });
    expect([lampOf(on, 'hall-lock'), on.open]).toEqual(['hall-lock false', 0]);
  });

  test('a tap switches a lamp once', async () => {
    const { on, before } = await both(async ({ page, touch }) => {
      const at = await placeIn(page, tile(page, 'l-hall-lamp'));
      await touch('touchStart', at.x, at.y);
      await touch('touchEnd');
    });
    expect(before.house.filter((one, index) => one !== on.house[index])).toEqual(['hall-lamp false 0.5']);
    expect(on.open).toBe(0);
  });

  test('the row of labels moves by itself', async () => {
    const row = (page: Page) => page.locator('mh-dashboard mh-header .chips');
    const moved = ({ page }: Hand) => row(page).evaluate((chips) => Math.round(chips.scrollLeft / 10));
    const { on, extra } = await both(async ({ page, touch }) => {
      // more than fit beside each other
      await page.evaluate(() => {
        const { store } = document.querySelector<App>('mh-app')!;
        for (const [deviceId, capabilityId] of [['kitchen-smoke', 'alarm_smoke'], ['kitchen-leak', 'alarm_water'], ['hall-alarm', 'alarm_burglar']]) store.apply({ type: 'capability', deviceId, capabilityId, value: true, at: null });
      });
      await expect(row(page).locator('mh-chip')).toHaveCount(4);
      const box = (await row(page).boundingBox())!;
      const at = { x: 320, y: box.y + box.height / 2 };
      await drag(page, touch, at, beside(at, -200, 0), { steps: 10 });
      await lift(page, touch);
    }, moved);
    expect(extra).toBeGreaterThan(10);
    expect(on.y).toBe(0);
  });

  for (const [name, board, part] of [
    ['the hours of the weather', OWN, (page: Page) => tile(page, 'w-weather').locator('.hours')], ['a tile with a chart', OWN, (page: Page) => tile(page, 'w-chart').locator('mh-chart')],
    ['the chart in the hero', OVERVIEW, (page: Page) => page.locator('mh-dashboard mh-hero-chart mh-chart .plot')],
  ] as const) {
    test(`${name} is no place to swipe`, async () => {
      for (const { p } of hands) if (board !== OWN) await p.to(board);
      const { on, before } = await both(async ({ page, touch }) => {
        for (const [from, dx] of [[0.9, -200], [0.1, 160]] as const) {
          const at = await placeIn(page, part(page), from);
          await drag(page, touch, at, beside(at, dx, 0), { steps: 8 });
          await expect(page.locator('mh-board-sketch')).toHaveCount(0);
          await lift(page, touch);
          await still(page);
        }
      });
      expect([on.house, on.open]).toEqual([before.house, 0]);
    });
  }

  test('zoomed in a finger moves the page, and two fingers zoom', async () => {
    // by ten pixels, rounded down: at twice the size the page moves 195 at most, where rounding to the nearest makes two of one place
    const seen = ({ page }: Hand) => page.evaluate(() => [Math.floor(window.visualViewport!.offsetLeft / 10), Math.round(window.visualViewport!.scale * 10)]);
    const { extra: moved } = await both(async ({ page, touch }) => {
      const client = await page.context().newCDPSession(page);
      await client.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
      await still(page);
      await drag(page, touch, { x: 330, y: 500 }, { x: 130, y: 500 }, { steps: 10 });
      await lift(page, touch);
      await still(page);
    }, seen);
    expect((moved as number[])[0]).toBeGreaterThan(5);
    const zoomed = await both(async ({ page }) => {
      const client = await page.context().newCDPSession(page);
      await client.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
      await still(page);
      await pinch(page, { x: 200, y: 450 }, 100, 220);
      await still(page);
    }, seen);
    expect((zoomed.extra as number[])[1]).toBeGreaterThan(15);
    for (const { page } of hands) {
      const client = await page.context().newCDPSession(page);
      await client.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
      await still(page);
    }
  });

  test('from the edge, which is for going back on the phone itself', async () => {
    await both(async ({ page, touch }) => {
      // Chromium goes back in its history by itself, as a phone does
      await page.evaluate(() => { document.documentElement.style.overscrollBehaviorX = 'none'; });
      for (const [from, to] of [[10, 230], [WIDTH - 10, 160]] as const) {
        await drag(page, touch, { x: from, y: 500 }, { x: to, y: 500 }, { steps: 8 });
        await expect(page.locator('mh-board-sketch')).toHaveCount(0);
        await lift(page, touch);
        await still(page);
      }
    });
  });

  test('a finger that stops the page while it still runs on', async () => {
    for (const { p, page, touch } of hands) {
      // long enough to run on
      await p.to(OVERVIEW);
      await drag(page, touch, { x: 200, y: 700 }, { x: 200, y: 300 }, { steps: 4, wait: 4 });
      await touch('touchEnd');
      const passed = await p.y();
      await page.waitForTimeout(60);
      expect(await p.y()).toBeGreaterThan(passed + 20);
      await sweep(page, touch, -0.45);
      await lift(page, touch);
      await still(page);
      expect(await p.board()).toBe(OVERVIEW);
      await p.clean();
    }
  });
});

// ----- swiping itself -----

/** How the page lies: how far it is moved, what stands beside it, and where everything begins and ends. */
const lies = (page: Page) => page.evaluate(() => {
  const root = document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!;
  const main = root.querySelector<HTMLElement>('main')!;
  const sketch = root.querySelector<HTMLElement & { side: string; ready: boolean }>('mh-board-sketch');
  const inSketch = (selector: string) => sketch?.shadowRoot!.querySelector(selector)?.getBoundingClientRect() ?? null;
  const first = root.querySelector('.col > *, .flow-grid > *') ?? root.querySelector('mh-rooms')?.shadowRoot!.querySelector('mh-room-card');
  const { transform, outlineStyle } = getComputedStyle(main);
  const nav = root.querySelector('mh-nav-bar')!.shadowRoot!.querySelector('nav')!.getBoundingClientRect();
  return {
    moved: transform === 'none' ? 0 : Math.round(new DOMMatrix(transform).e), ring: outlineStyle, attributes: main.getAttributeNames().sort().map((name) => `${name}=${main.getAttribute(name)}`).join(' '), app: root.querySelector('.app')!.className,
    sketch: sketch && { side: sketch.side, ready: sketch.ready, label: sketch.shadowRoot!.querySelector('.label')!.textContent!.trim(), left: Math.round(sketch.getBoundingClientRect().left), labelAt: inSketch('.label')!, card: inSketch('.card')?.top ?? null,
      cards: [...sketch.shadowRoot!.querySelectorAll('.card')].map((card) => card.textContent!.trim()) },
    first: first?.getBoundingClientRect().top ?? null, nav: [nav.left, nav.right, nav.bottom], wide: Math.max(document.documentElement.scrollWidth, window.innerWidth),
  };
});
const REST = { moved: 0, attributes: 'tabindex=-1', app: 'app', sketch: null, wide: WIDTH };
const said = (page: Page) => page.locator('mh-dashboard main > [aria-live="polite"]');

test.describe('swiping between the dashboards', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'only its protocol makes real touches');

  let p: Phone;
  let page: Page;
  let touch: Finger;
  test.beforeAll(async ({ browser, browserName }) => {
    if (browserName !== 'chromium') return;
    p = await phone(browser);
    page = p.page;
    touch = await finger(page);
  });
  test.afterAll(async () => { await p?.context.close(); });
  test.beforeEach(async () => { await p.to(OWN); await page.evaluate(() => { window.scrollTo(0, 0); }); await still(page); });
  test.afterEach(async () => {
    await still(page);
    expect(await lies(page)).toMatchObject(REST);
    await p.clean();
  });

  test('far enough it changes, less it comes back, and thrown it needs only a short way', async () => {
    await sweep(page, touch, -0.4);
    await lift(page, touch);
    await expect.poll(p.board).toBe(ROOMS);
    await expect(said(page)).toHaveText('Kamers');
    await still(page);
    await sweep(page, touch, 0.4);
    await lift(page, touch);
    await expect.poll(p.board).toBe(OWN);
    await expect(said(page)).toHaveText('Avond');
    await still(page);
    await sweep(page, touch, 0.4);
    await lift(page, touch);
    await expect.poll(p.board).toBe(OVERVIEW);
    await still(page);
    for (const part of [-0.2, 0.2]) {
      await p.to(OWN);
      await sweep(page, touch, part);
      expect((await lies(page)).moved).toBe(Math.round(WIDTH * part));
      await lift(page, touch);
      await still(page);
      expect([part, await p.board()]).toEqual([part, OWN]);
    }
    // on a busy machine a step takes a while: more of them would not be quick
    await drag(page, touch, { x: 250, y: 500 }, { x: 170, y: 502 }, { steps: 1, wait: 0 });
    await touch('touchEnd');
    await expect.poll(p.board).toBe(ROOMS);
  });

  test('at the end the page gives way a little, and stays', async () => {
    for (const [board, part, most] of [[ROOMS, -0.7, -48], [OVERVIEW, 0.7, 48]] as const) {
      await p.to(board);
      await sweep(page, touch, part);
      const { moved, sketch, wide } = await lies(page);
      expect([board, moved, sketch, wide]).toEqual([board, most, null, WIDTH]);
      await lift(page, touch);
      await still(page);
      expect(await p.board()).toBe(board);
    }
  });

  test('halfway: the label on the seam, the sketch beside the page, the bar in its place, and nothing wider than the screen', async () => {
    const bar = (await lies(page)).nav;
    await page.keyboard.press('Shift');
    await page.evaluate(() => { (document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard') as unknown as { focusContent(): void }).focusContent(); });
    // after a key the content shows that it has the focus, just outside the window
    expect((await lies(page)).ring).toBe('solid');
    await sweep(page, touch, -0.2);
    const early = await lies(page);
    expect(early).toMatchObject({ moved: -78, ring: 'none', nav: bar, wide: WIDTH, sketch: { side: 'next', ready: false, label: 'Kamers', left: WIDTH - 78 } });
    await touch('touchMove', 170, 500);
    await expect.poll(async () => (await lies(page)).sketch?.ready).toBe(true);
    const far = await lies(page);
    expect(far).toMatchObject({ moved: -180, ring: 'none', nav: bar, wide: WIDTH, sketch: { side: 'next', label: 'Kamers', left: WIDTH - 180 } });
    // the label lies against the seam, on the page, and is seen whole
    const { left, right } = far.sketch!.labelAt;
    expect([left >= 0, right <= WIDTH - 180, right > WIDTH - 180 - 24]).toEqual([true, true, true]);
    await lift(page, touch);
    await expect.poll(p.board).toBe(ROOMS);
  });

  test('the sketch begins where the dashboard will, however far the page was scrolled, and whatever density the house has', async () => {
    for (const [density, from, part, to, scrolled] of [
      ['comfortable', OWN, -0.4, ROOMS, 0], ['comfortable', ROOMS, 0.4, OWN, 100], ['comfortable', OWN, 0.4, OVERVIEW, 700], ['comfortable', OVERVIEW, -0.4, OWN, 0],
      ['compact', OWN, -0.4, ROOMS, 700],
    ] as const) {
      await page.evaluate((wanted) => {
        const { controller } = document.querySelector('mh-app') as unknown as { controller: { getState(): { theme: object }; setTheme(theme: unknown): void } };
        controller.setTheme({ ...controller.getState().theme, density: wanted });
      }, density);
      await p.to(from);
      await page.evaluate((y) => window.scrollTo(0, y), scrolled);
      await still(page);
      await sweep(page, touch, part);
      const { sketch } = await lies(page);
      await lift(page, touch);
      await expect.poll(p.board).toBe(to);
      await still(page);
      // at its top, and nothing jumped
      expect([density, from, to, await p.y(), Math.abs((await lies(page)).first! - sketch!.card!) <= 1]).toEqual([density, from, to, 0, true]);
    }
  });

  test('across and then up: the page comes back, and scrolls', async () => {
    await touch('touchStart', 300, 500);
    for (let step = 1; step <= 4; step += 1) { await touch('touchMove', 300 - step * 10, 500); await page.waitForTimeout(16); }
    expect((await lies(page)).moved).toBe(-40);
    for (let step = 1; step <= 16; step += 1) { await touch('touchMove', 260, 500 - step * 20); await page.waitForTimeout(16); }
    await lift(page, touch);
    await still(page);
    expect([await p.board(), (await p.y()) > 100]).toEqual([OWN, true]);
  });

  test('on a collapsed section it changes the dashboard too, and opens nothing', async () => {
    const row = page.locator('mh-dashboard mh-section button.row');
    const at = await placeIn(page, row, 0.8);
    await drag(page, touch, at, beside(at, -180, 0), { steps: 8 });
    await lift(page, touch);
    await expect.poll(p.board).toBe(ROOMS);
    await expect(page.locator('mh-popup[open]')).toHaveCount(0);
  });

  test('not under anything that is open, not while tiles are made wider, and not in a room', async () => {
    const nothing = async (what: string, on: string) => {
      for (const part of [-0.45, 0.45]) {
        await sweep(page, touch, part, 300);
        expect([what, (await lies(page)).sketch, (await lies(page)).moved]).toEqual([what, null, 0]);
        await lift(page, touch);
        await still(page);
      }
      expect([what, await p.board()]).toEqual([what, on]);
    };
    // a pop-up
    const row = page.locator('mh-dashboard mh-section button.row');
    await placeIn(page, row);
    await row.tap();
    await expect(page.locator('mh-popup[open]')).toHaveCount(1);
    await nothing('a pop-up', OWN);
    await page.keyboard.press('Escape');
    await expect(page.locator('mh-popup[open]')).toHaveCount(0);
    // a window
    await placeIn(page, tile(page, 'w-lock'));
    await tile(page, 'w-lock').tap({ position: { x: 90, y: 24 } });
    await expect(page.locator('mh-device-panel mh-sheet[open]')).toHaveCount(1);
    await nothing('a window', OWN);
    await page.keyboard.press('Escape');
    await expect(page.locator('mh-sheet[open]')).toHaveCount(0);
    // the menu of the bar: a finger beside it closes it, so there is one for each side
    for (const part of [-0.45, 0.45]) {
      await page.locator('mh-nav-bar [aria-haspopup]').tap();
      await expect(page.locator('mh-nav-bar[menu-open]')).toHaveCount(1);
      await sweep(page, touch, part, 300);
      await lift(page, touch);
      await still(page);
      expect(['a menu', await p.board()]).toEqual(['a menu', OWN]);
    }
    // the bar for tiles that are made wider
    await page.locator('mh-nav-bar [aria-haspopup]').tap();
    await page.getByRole('menuitem', { name: 'Tegels breder of smaller' }).tap();
    const sizing = page.getByRole('toolbar', { name: 'Tegels breder of smaller' });
    await expect(sizing).toBeVisible();
    await nothing('making tiles wider', OWN);
    await sizing.getByRole('button', { name: 'Klaar' }).tap();
    await expect(sizing).toHaveCount(0);
    // a room
    await p.to(ROOMS);
    await page.locator('mh-room-card').first().tap();
    await expect(page.locator('mh-room-head')).toHaveCount(1);
    await still(page);
    await nothing('a room', await p.board());
  });
});

// ----- on a phone of its own -----

test('with less movement the page stays where it is: only the label comes, and lifted it changes', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only its protocol makes real touches');
  const p = await phone(browser, { options: { reducedMotion: 'reduce' } });
  const touch = await finger(p.page);
  await sweep(p.page, touch, -0.4);
  const during = await lies(p.page);
  expect(during).toMatchObject({ moved: 0, wide: WIDTH, sketch: { ready: true, label: 'Kamers', left: WIDTH } });
  expect([during.sketch!.labelAt.left > 0, during.sketch!.labelAt.right <= WIDTH]).toEqual([true, true]);
  await lift(p.page, touch);
  await expect.poll(p.board).toBe(ROOMS);
  expect(await lies(p.page)).toMatchObject(REST);
  await sweep(p.page, touch, 0.2);
  await lift(p.page, touch);
  await still(p.page);
  expect(await p.board()).toBe(ROOMS);
  await p.clean();
  await p.context.close();
});

test('the tip comes once, is never in the way of the focus, and stays away after a yes or a swipe', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only its protocol makes real touches');
  const p = await phone(browser, { tip: true, start: OVERVIEW });
  const { page } = p;
  const tip = page.locator('mh-swipe-tip');
  await expect(tip).toBeVisible();
  const box = (await tip.boundingBox())!;
  // what has the focus lies above the tip, all the way through the page
  const under: string[] = [];
  let above = 0;
  for (let step = 0; step < 60; step += 1) {
    await page.keyboard.press('Tab');
    const now = await page.evaluate(() => {
      let element = document.activeElement;
      while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
      let host: Node | null = element;
      while (host && !(host instanceof Element && ['mh-swipe-tip', 'mh-nav-bar'].includes(host.localName))) host = host.parentNode ?? (host instanceof ShadowRoot ? host.host : null);
      return element && element !== document.body ? { name: element.getAttribute('aria-label') ?? element.textContent!.trim().slice(0, 30), bottom: element.getBoundingClientRect().bottom, own: host !== null } : null;
    });
    if (!now || now.own) continue;
    if (now.bottom > box.y + 0.5) under.push(`${now.name}: ${Math.round(now.bottom)}, the tip from ${Math.round(box.y)}`);
    else above += 1;
  }
  expect([under, above > 40]).toEqual([[], true]);
  await page.evaluate(() => { window.scrollTo(0, 0); });
  await still(page);
  // a swipe that comes back tells nothing yet
  const touch = await finger(page);
  await sweep(page, touch, -0.2);
  await lift(page, touch);
  await still(page);
  await expect(tip).toBeVisible();
  await tip.getByRole('button', { name: 'Begrepen' }).tap();
  await expect(tip).toHaveCount(0);
  await page.reload();
  await p.enter();
  await expect(tip).toHaveCount(0);
  await p.clean();
  await p.context.close();

  // and by the first swipe that goes somewhere
  const other = await phone(browser, { tip: true, start: OVERVIEW });
  await expect(other.page.locator('mh-swipe-tip')).toBeVisible();
  const hand = await finger(other.page);
  await sweep(other.page, hand, -0.4);
  await lift(other.page, hand);
  await expect.poll(other.board).toBe(OWN);
  await expect(other.page.locator('mh-swipe-tip')).toHaveCount(0);
  expect(await other.page.evaluate(() => localStorage.getItem('dashboard.swipe.tip'))).toBe('seen');
  await other.clean();
  await other.context.close();
});

test('switched off in the settings it does nothing from then on; turned, with the rail beside it, neither', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only its protocol makes real touches');
  const p = await phone(browser);
  const { page } = p;
  const touch = await finger(page);
  const settings = async (on: boolean) => {
    await page.locator('mh-nav-bar [aria-haspopup]').tap();
    await page.getByRole('menuitem', { name: 'Instellingen' }).tap();
    const choice = page.locator('mh-settings-panel').getByRole('switch', { name: 'Vegen tussen dashboards' });
    await expect(choice).toHaveAttribute('aria-checked', String(!on));
    await choice.tap();
    await expect(choice).toHaveAttribute('aria-checked', String(on));
    await page.keyboard.press('Escape');
    await expect(page.locator('mh-sheet[open]')).toHaveCount(0);
    await still(page);
  };
  await settings(false);
  await sweep(page, touch, -0.45);
  expect(await lies(page)).toMatchObject(REST);
  await lift(page, touch);
  await still(page);
  expect(await p.board()).toBe(OWN);
  await settings(true);
  await sweep(page, touch, -0.45);
  await lift(page, touch);
  await expect.poll(p.board).toBe(ROOMS);

  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('mh-rail')).toBeVisible();
  await p.to(OWN);
  await drag(page, touch, { x: 700, y: 200 }, { x: 300, y: 200 }, { steps: 8 });
  await expect(page.locator('mh-board-sketch')).toHaveCount(0);
  await lift(page, touch);
  await still(page);
  expect(await p.board()).toBe(OWN);
  await p.clean();
  await p.context.close();
});

// ----- in every browser, with a finger that is made up -----

/** A finger of events made in the page, for a browser that can be given no real one; `kept`: which movements it was told to leave alone. */
function madeUp(page: Page): { touch: Finger; kept: boolean[] } {
  const kept: boolean[] = [];
  const touch: Finger = async (type, x = 0, y = 0) => {
    const prevented = await page.evaluate(([what, left, top]) => {
      const now = ((window as unknown as { finger?: { x: number; y: number; on: Element } }).finger ??= { x: 0, y: 0, on: document.body });
      if (what !== 'touchEnd') Object.assign(now, { x: left, y: top });
      if (what === 'touchStart') {
        now.on = document.elementFromPoint(now.x, now.y)!;
        for (let next = now.on; next.shadowRoot?.elementFromPoint(now.x, now.y); now.on = next) { const inner: Element = next.shadowRoot.elementFromPoint(now.x, now.y)!; if (inner === next) break; next = inner; }
      }
      const shared = { bubbles: true, composed: true, cancelable: true };
      now.on.dispatchEvent(new PointerEvent({ touchStart: 'pointerdown', touchMove: 'pointermove', touchEnd: 'pointerup' }[what], { ...shared, clientX: now.x, clientY: now.y, pointerId: 7, pointerType: 'touch', isPrimary: true, button: what === 'touchMove' ? -1 : 0, buttons: what === 'touchEnd' ? 0 : 1 }));
      // it says which fingers are on the glass, as a real one does
      const event = Object.assign(new Event(what.toLowerCase(), shared), { touches: what === 'touchEnd' ? [] : [{ clientX: now.x, clientY: now.y }] });
      now.on.dispatchEvent(event);
      return event.defaultPrevented;
    }, [type, x, y] as const);
    if (type === 'touchMove') kept.push(prevented);
  };
  return { touch, kept };
}

test('it changes, comes back, and leaves going up and down to the browser', async ({ browser }) => {
  const p = await phone(browser);
  const { page } = p;
  const { touch, kept } = madeUp(page);
  await sweep(page, touch, -0.2);
  expect(await lies(page)).toMatchObject({ moved: -78, sketch: { label: 'Kamers', left: WIDTH - 78 } });
  await lift(page, touch);
  await still(page);
  expect([await p.board(), kept.splice(0)]).toEqual([OWN, Array(8).fill(true)]);
  await drag(page, touch, { x: 200, y: 500 }, { x: 210, y: 300 }, { steps: 8 });
  await lift(page, touch);
  await still(page);
  expect([await p.board(), kept.splice(0)]).toEqual([OWN, Array(8).fill(false)]);
  await sweep(page, touch, -0.4);
  await lift(page, touch);
  await expect.poll(p.board).toBe(ROOMS);
  await still(page);
  expect(await lies(page)).toMatchObject(REST);
  // switched off, it stays where it is
  await page.locator('mh-nav-bar [aria-haspopup]').tap();
  await page.getByRole('menuitem', { name: 'Instellingen' }).tap();
  await page.locator('mh-settings-panel').getByRole('switch', { name: 'Vegen tussen dashboards' }).tap();
  await page.keyboard.press('Escape');
  await expect(page.locator('mh-sheet[open]')).toHaveCount(0);
  kept.length = 0;
  await sweep(page, touch, 0.4);
  await lift(page, touch);
  await still(page);
  expect([await p.board(), kept]).toEqual([ROOMS, Array(8).fill(false)]);
  await p.clean();
  await p.context.close();
});

test('the tip goes with a yes; and with less movement only the label comes', async ({ browser }) => {
  const p = await phone(browser, { tip: true, start: OVERVIEW, options: { reducedMotion: 'reduce' } });
  const { page } = p;
  const { touch } = madeUp(page);
  await page.locator('mh-swipe-tip').getByRole('button', { name: 'Begrepen' }).tap();
  await expect(page.locator('mh-swipe-tip')).toHaveCount(0);
  await sweep(page, touch, -0.4);
  expect(await lies(page)).toMatchObject({ moved: 0, wide: WIDTH, sketch: { ready: true, label: 'Avond' } });
  await lift(page, touch);
  await expect.poll(p.board).toBe(OWN);
  await p.clean();
  await p.context.close();
});

// ----- wherever a finger comes down, and right after one another -----

test.describe('a short page, and fingers that come soon after one another', () => {
  const SHORT = 'd-kort';
  /** One section with two lamps, between the dashboard with everything and the rooms: most of the screen stays empty. */
  const addShort = (page: Page) => page.evaluate((board) => {
    const lamp = (id: string, deviceId: string) => ({ id, spec: { id, size: 'single', kind: 'light', deviceId, onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, size: 'single', label: null, icon: null, source: 'device' });
    document.querySelector<App>('mh-app')!.controller.edit({ type: 'add-dashboard', dashboard: { id: board, name: 'Kort', icon: 'bed', sections: [
      { id: 'own:short', kind: 'own', column: 'left', name: 'Kort', icon: 'lightbulb', tiles: [lamp('s-1', 'living-ceiling'), lamp('s-2', 'living-reading')], hero: null },
    ] } });
  }, SHORT);
  const openShort = async (page: Page) => {
    await page.evaluate((id) => document.querySelector<App>('mh-app')!.controller.openBoard(id), SHORT);
    await expect(tile(page, 's-2')).toHaveCount(1);
    await still(page);
  };
  /** One quick movement to the left: with one step, for on a busy machine more of them would not be quick, and so far that it lands however fast it went. */
  const flick = async (page: Page, touch: Finger, y = 500) => {
    await drag(page, touch, { x: 340, y }, { x: 190, y: y + 2 }, { steps: 1, wait: 0 });
    await touch('touchEnd');
  };

  test('also where the page is empty, down to the bar, and over the tip that tells about it; not on its button', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'only its protocol makes real touches');
    const p = await phone(browser, { tip: true });
    const { page } = p;
    const touch = await finger(page);
    await addShort(page);
    await openShort(page);
    const tip = page.locator('mh-swipe-tip .tip');
    const lying = (await tip.boundingBox())!;
    const over = lying.y + lying.height / 2;
    expect(await page.evaluate(() => document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!.querySelector('main')!.getBoundingClientRect().bottom)).toBeLessThan(500);
    // over the tip: the page goes along, and the tip stays where it is
    await sweep(page, touch, 0.2, over);
    expect([(await lies(page)).moved, (await tip.boundingBox())!.x]).toEqual([78, lying.x]);
    await lift(page, touch);
    await still(page);
    expect([await p.board(), await tip.count()]).toEqual([SHORT, 1]);
    // its button is a button
    const ok = (await tip.getByRole('button').boundingBox())!;
    await drag(page, touch, { x: ok.x + 20, y: ok.y + ok.height / 2 }, { x: ok.x - 180, y: ok.y + ok.height / 2 }, { steps: 8 });
    expect(await lies(page)).toMatchObject(REST);
    await lift(page, touch);
    await still(page);
    expect([await p.board(), await tip.count()]).toEqual([SHORT, 1]);
    await sweep(page, touch, 0.4, over);
    await lift(page, touch);
    await expect.poll(p.board).toBe(OWN);
    await expect(tip).toHaveCount(0);
    for (const y of [500, 600, 740]) {
      await openShort(page);
      await sweep(page, touch, 0.4, y);
      expect([y, (await lies(page)).moved]).toEqual([y, 156]);
      await lift(page, touch);
      await expect.poll(p.board, `from ${y}`).toBe(OWN);
      await still(page);
    }
    // there too it takes nothing of a finger that goes up and down, or of the bar
    await openShort(page);
    await sweep(page, touch, 0.4, 810);
    expect(await lies(page)).toMatchObject(REST);
    await lift(page, touch);
    await still(page);
    await drag(page, touch, { x: 200, y: 700 }, { x: 205, y: 450 }, { steps: 8 });
    await lift(page, touch);
    await still(page);
    expect([await p.board(), await p.y()]).toEqual([SHORT, 0]);
    await p.clean();
    await p.context.close();
  });

  test('a finger that comes down on the page that goes operates nothing on the one that comes', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'only its protocol makes real touches');
    const p = await phone(browser, { start: OWN });
    const { page } = p;
    const touch = await finger(page);
    await page.evaluate(() => { window.scrollTo(0, 0); });
    await still(page);
    const box = (await tile(page, 'l-living-ceiling').boundingBox())!;
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const lamp = () => page.evaluate(() => document.querySelector<App>('mh-app')!.store.getDevices().find(({ id }) => id === 'living-ceiling')!.capabilities['onoff']!.value);
    // when the finger came down and went up: on which dashboard
    await page.evaluate(() => {
      const seen = ((window as unknown as { seen: string[] }).seen = []) as string[];
      for (const type of ['pointerdown', 'pointerup']) window.addEventListener(type, () => seen.push(document.querySelector<App>('mh-app')!.controller.getState().boardId), true);
    });
    const before = await lamp();
    let through = 0;
    // a busy machine is late now and then: only a finger that came down before the change and went up after it counts
    for (let turn = 0; turn < 12 && through < 3; turn += 1) {
      await p.to(ROOMS);
      await sweep(page, touch, 0.4);
      await lift(page, touch);
      await page.waitForTimeout(40 + 20 * (turn % 4));
      await page.evaluate(() => { (window as unknown as { seen: string[] }).seen.length = 0; });
      await touch('touchStart', at.x, at.y);
      await page.waitForTimeout(150);
      await touch('touchEnd');
      await still(page);
      const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
      if (seen[0] !== ROOMS || seen[1] !== OWN) continue;
      through += 1;
      expect([await p.board(), await lamp(), await page.locator('mh-sheet[open]').count()]).toEqual([OWN, before, 0]);
    }
    expect(through).toBeGreaterThan(0);
    // the next one is an ordinary tap again
    await p.to(OWN);
    await touch('touchStart', at.x, at.y);
    await touch('touchEnd');
    await expect.poll(lamp).toBe(!before);
    await p.clean();
    await p.context.close();
  });

  test('two quick ones go two dashboards further, also from halfway down a page, however soon and on a slow phone', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'only its protocol makes real touches');
    test.setTimeout(120_000);
    const p = await phone(browser, { start: OVERVIEW });
    const { page } = p;
    const client = await page.context().newCDPSession(page);
    const slower = (rate: number) => client.send('Emulation.setCPUThrottlingRate', { rate });
    // a page takes 200 to go: the second finger comes down while the first page still goes, or on the one that came
    for (const rate of [1, 6]) for (const pause of [300, 100]) for (const scrolled of [0, 300]) {
      await slower(1);
      await p.to(OVERVIEW);
      await page.evaluate((y) => window.scrollTo(0, y), scrolled);
      await still(page);
      await slower(rate);
      const first = await thrown(page, { x: 340, y: 500 });
      await page.waitForTimeout(pause);
      const second = await thrown(page, { x: 340, y: 500 });
      await Promise.all([first.heard, second.heard]);
      await still(page);
      expect([rate, pause, scrolled, await p.board()]).toEqual([rate, pause, scrolled, ROOMS]);
    }
    await slower(1);
    await p.clean();
    await p.context.close();
  });

  test('with the tip still there, a window over the page does not move the page under it', async ({ browser }) => {
    const p = await phone(browser, { tip: true });
    const { page } = p;
    await page.evaluate(() => { window.scrollTo(0, document.documentElement.scrollHeight); });
    await still(page);
    const end = await p.y();
    expect(end).toBeGreaterThan(300);
    const seen: unknown[] = [];
    const look = async () => { await still(page); seen.push([await p.y(), await page.locator('mh-swipe-tip').count()]); };
    await page.evaluate(() => (document.querySelector('mh-app') as unknown as { ctx: { actions: { openDevice(id: string): void } } }).ctx.actions.openDevice('hall-lamp'));
    await expect(page.locator('mh-device-panel mh-sheet[open]')).toHaveCount(1);
    await look();
    await page.keyboard.press('Escape');
    await expect(page.locator('mh-sheet[open]')).toHaveCount(0);
    await look();
    expect(seen).toEqual([[end, 0], [end, 1]]);
    // the room goes with the tip
    await page.locator('mh-swipe-tip').getByRole('button').tap();
    await still(page);
    expect(await p.y()).toBeLessThan(end - 40);
    await p.clean();
    await p.context.close();
  });

  test('with a finger that is made up the empty page goes along too, and so does the tip', async ({ browser }) => {
    const p = await phone(browser, { tip: true });
    const { page } = p;
    const { touch, kept } = madeUp(page);
    await addShort(page);
    await openShort(page);
    const lying = (await page.locator('mh-swipe-tip .tip').boundingBox())!;
    for (const y of [600, lying.y + lying.height / 2]) {
      await sweep(page, touch, 0.2, y);
      expect([y, (await lies(page)).moved]).toEqual([y, 78]);
      await lift(page, touch);
      await still(page);
    }
    expect([await p.board(), kept.splice(0)]).toEqual([SHORT, Array(16).fill(true)]);
    await sweep(page, touch, 0.4, 600);
    await lift(page, touch);
    await expect.poll(p.board).toBe(OWN);
    await p.clean();
    await p.context.close();
  });
});
