import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import type { CapRef } from '../src/dashboard/types';
import type { LayoutEdit } from '../src/layout/edit';
import type { Store } from '../src/state/store';
import type { FrameSettings } from '../src/wall/settings';
import { addPhotos, contrast, type Picture } from './pictures';
import { watched } from './policy';
import { seenWindow } from './seen-window';

// The photo frame of a wall tablet, in a browser: the photos of an album over the whole rest screen, with everything else
// small in its corners. Which photo comes when is worked out by the clock, in tests of its own.

interface App extends HTMLElement {
  controller: { edit(edit: LayoutEdit): boolean };
  store: Store;
  wall: { restNow(): void };
}

/** Light and something darker in every place, each so high that making the photo small leaves it as it is. */
const mixed = (light: string, dark: string): Picture['colours'] => [light, light, ...Array.from({ length: 24 }, (_, at) => (at % 4 < 2 ? dark : light))];
/**
 * In the order of the album: two that lie down, a dark one and a light one with grey grass in it, and two upright ones that
 * belong side by side on a screen that lies down, a white one and one that is more dark than light.
 */
const PHOTOS: Record<string, Picture> = {
  avondmeer: { width: 1200, height: 800, colours: ['#182447', '#4a3f6e', '#c9706a', '#3d3456', '#1c1a30'] }, strand: { width: 1200, height: 800, colours: mixed('#fffdf6', '#8a8a80') },
  toren: { width: 800, height: 1200, colours: ['#ffffff', '#f4f7fa'] }, laan: { width: 800, height: 1200, colours: mixed('#b9b3a2', '#101a10') },
};

/** A wall tablet in the example house in the afternoon, with an album that shows another photo every minute; the time only goes on when the test says so. */
async function tablet(browser: Browser, at = '/', { album = PHOTOS, viewport = { width: 1280, height: 800 } } = {}) {
  const context = await browser.newContext({ viewport, hasTouch: true });
  const fine = await watched(context);
  const page = await context.newPage();
  await page.clock.install({ time: new Date('2026-11-24T14:40:00+01:00') });
  await page.goto(at);
  await page.getByRole('button', { name: /voorbeeldhuis/ }).click();
  await expect(page.locator('mh-dashboard mh-light-tile').first()).toBeVisible();
  await addPhotos(page, album);
  await seenWindow(page, 'wall');
  await page.evaluate(([frame, photos]) => {
    const app = document.querySelector<App>('mh-app')!;
    app.controller.edit({ type: 'set-backdrop', dashboardId: 'overview', backdrop: { file: photos[0]!, focus: [50, 50], phone: true } });
    app.controller.edit({ type: 'set-album', album: { id: 'a-zomer', name: 'Zomer', photos } });
    const panel = app.shadowRoot!.querySelector('mh-wall-panel')!;
    for (const detail of [{ wall: { ...panel.wall!, on: true, frame } }, { hub: { ...panel.hub, album: 'a-zomer' } }]) panel.dispatchEvent(new CustomEvent('change', { detail }));
  }, [{ every: 1, order: 'order', name: true } satisfies FrameSettings, Object.keys(album).map((name) => `asset:${name}`)] as const);
  await page.clock.pauseAt(new Date('2026-11-24T14:45:01+01:00'));
  await page.evaluate(() => { document.querySelector<App>('mh-app')!.wall.restNow(); });
  await expect(rest(page).locator('.screen')).toBeVisible();
  return { page, clean: async () => { await fine(); await context.close(); } };
}
const rest = (page: Page): Locator => page.locator('mh-rest-screen');
const layers = (page: Page): Locator => rest(page).locator('.layer.on');
const place = (page: Page): Locator => rest(page).locator('.corner.place');

/** Goes on with the clock until the album is at that photo, and it is all there is to be seen. */
async function until(page: Page, at: number): Promise<void> {
  const wanted = `Zomer · ${at} van 4`;
  for (let left = 4; left > 0 && await place(page).textContent() !== wanted; left -= 1) await page.clock.runFor(60_000);
  await expect(place(page)).toHaveText(wanted);
  await still(page);
}
/** Waits until one slide is seen and nothing is on its way any more; the next one may be there, unseen. */
async function still(page: Page): Promise<void> {
  await expect(layers(page)).toHaveCount(1);
  await expect.poll(() => moving(page)).toBe(0);
}
/** How much is still on its way of the photos, and of the letters in the corners and what is behind them. */
const moving = (page: Page): Promise<number> => rest(page).evaluate((screen) => {
  const root = screen.shadowRoot!;
  return [...root.querySelectorAll('.corner'), ...root.querySelector('mh-photo-frame')!.shadowRoot!.querySelectorAll('.layer')].flatMap((own) => own.getAnimations({ subtree: true })).length;
});

const corners = (page: Page): Record<string, Locator> => ({
  album: place(page).locator('span'), clock: rest(page).locator('.corner.now .clock'), date: rest(page).locator('.corner.now .date'), weather: rest(page).locator('.corner.now .weather > span').first(), value: rest(page).locator('.corner.value .number'),
});
/** What the letters stand out at least, white or dark ones, on what the screen makes of it. */
const LEAST = 4.5;
async function readable(page: Page, what: string, chosen: readonly [album: string, now: string, value: string]): Promise<void> {
  await expect.poll(() => letters(page), what).toEqual(chosen);
  for (const [text, ratio] of Object.entries(await contrast(page, corners(page), { close: true }))) expect.soft(ratio, `${text}, ${what}`).toBeGreaterThanOrEqual(LEAST);
}
/** Which letters each corner chose for the photo under it, and whether a shade or a light lies behind them. */
const letters = (page: Page): Promise<string[]> => rest(page).locator('.corner').evaluateAll((all) => all.map((corner) => {
  const [dark, behind] = [corner.classList.contains('dark'), ['--_shade', '--_glow'].map((name) => Number((corner as HTMLElement).style.getPropertyValue(name)))];
  return `${dark ? 'dark' : 'white'}${behind[0]! > 0 ? ' on a shade' : behind[1]! > 0 ? ' on a light' : ''}`;
}));

/** Which photos are seen; null for one that is not there yet. */
const photos = (page: Page): Promise<(string | null)[]> => layers(page).locator('mh-photo img').evaluateAll((all) => all.map((image) => (image.classList.contains('shown') ? image.getAttribute('src') : null)));

/** Holds the going over from one slide to the next as soon as it begins; what comes back puts it at a part of that, 0 to 1, and lets it go on. */
async function hold(page: Page): Promise<{ at(part: number): Promise<void>; on(): Promise<void> }> {
  const held = await rest(page).evaluateHandle((screen) => {
    const [root, all, letGo] = [screen.shadowRoot!, new Set<Animation>(), new AbortController()];
    for (const own of [root, root.querySelector('mh-photo-frame')!.shadowRoot!]) {
      own.addEventListener('transitionrun', ({ target }) => {
        for (const animation of (target as Element).getAnimations({ subtree: true })) {
          animation.pause();
          all.add(animation);
        }
      }, { signal: letGo.signal });
    }
    return { all, letGo };
  });
  return {
    at: async (part) => {
      // the photo, and at least one corner that has other letters on it, or something else behind them
      await expect.poll(() => held.evaluate(({ all }) => all.size)).toBeGreaterThan(1);
      await held.evaluate(({ all }, part) => { for (const animation of all) animation.currentTime = part * Number(animation.effect!.getComputedTiming().duration); }, part);
    },
    on: () => held.evaluate(({ all, letGo }) => { letGo.abort(); for (const animation of all) animation.finish(); }),
  };
}

const lamps = (page: Page): Promise<(string | null)[]> => page.locator('mh-dashboard mh-light-tile [role="button"]').evaluateAll((all) => all.map((lamp) => lamp.getAttribute('aria-pressed')));
const behind = (page: Page): Locator => page.locator('mh-dashboard mh-backdrop img[src]');

test('by day the album with the rest in its corners, over to the next by the clock, at once with less movement; in a red alarm it stands still, in the night there is none, and a tap ends it', async ({ browser }) => {
  const { page, clean } = await tablet(browser);

  await test.step('on a screen that lies down', async () => {
    await until(page, 1);
    // once it is wholly over the page nobody sees that: the photo there takes no memory
    await page.clock.runFor(2000);
    await expect(behind(page)).toHaveCount(0);
    const size = await rest(page).locator('.clock').evaluate((own) => parseFloat(getComputedStyle(own).fontSize));
    expect([size >= 72, size <= 88], `${size}`).toEqual([true, true]);
    await readable(page, 'the lake', ['white', 'white', 'white']);
    await until(page, 2);
    await readable(page, 'the beach', ['dark on a light', 'dark on a light', 'dark on a light']);
    // the two that stand are beside each other
    await until(page, 3);
    await expect(layers(page).locator('mh-photo')).toHaveCount(2);
    const boxes = await layers(page).locator('mh-photo').evaluateAll((all) => all.map((own) => { const { x, y, width } = own.getBoundingClientRect(); return [x, y, width]; }));
    expect(boxes).toEqual([[-4, -4, 644], [640, -4, 644]]);
    await readable(page, 'two that stand', ['dark', 'dark', 'white on a shade']);
  });

  await test.step('from the darkest to the lightest', async () => {
    await until(page, 1);
    const [before, over] = [await photos(page), await hold(page)];
    await page.clock.runFor(60_000);
    // the next one is not to be seen yet, and the letters stand on this one as they did
    await over.at(0);
    expect((await photos(page)).length).toBe(2);
    for (const [text, ratio] of Object.entries(await contrast(page, corners(page), { moving: true, close: true }))) expect.soft(ratio, `${text}, as it begins`).toBeGreaterThanOrEqual(LEAST);
    await over.on();
    await still(page);
    expect(await photos(page)).not.toEqual(before);
    await readable(page, 'the beach, once it is there', ['dark on a light', 'dark on a light', 'dark on a light']);
  });

  await test.step('in a red alarm', async () => {
    const alarm = async (on: boolean): Promise<void> => {
      await page.evaluate((on) => { document.querySelector<App>('mh-app')!.store.apply({ type: 'capability', deviceId: 'kitchen-smoke', capabilityId: 'alarm_smoke', value: on, at: null }); }, on);
      await page.clock.runFor(100);
    };
    const before = await photos(page);
    await alarm(true);
    await expect(rest(page).locator('mh-photo-frame[dimmed]')).toHaveCount(1);
    await expect(rest(page).locator('.pill.alarm')).toContainText('Rook');
    await expect(place(page)).toHaveCount(0);
    await page.clock.runFor(150_000);
    expect(await photos(page)).toEqual(before);
    const [clock, date] = [rest(page).locator('.clock'), rest(page).locator('.date')];
    expect(await clock.evaluate((own) => parseFloat(getComputedStyle(own).fontSize))).toBeGreaterThan(88);
    for (const [text, ratio] of Object.entries(await contrast(page, { clock, date, pill: rest(page).locator('.pill.alarm') }, { close: true }))) expect.soft(ratio, text).toBeGreaterThanOrEqual(LEAST);
    await alarm(false);
    await expect(place(page)).toHaveText('Zomer · 3 van 4');
  });

  await test.step('on a screen that stands', async () => {
    await page.setViewportSize({ width: 800, height: 1280 });
    await until(page, 1);
    await expect(layers(page).locator('mh-photo')).toHaveCount(2);
    await readable(page, 'two that lie down, on each other', ['white', 'dark on a light', 'dark on a light']);
    await until(page, 3);
    await expect(layers(page).locator('mh-photo')).toHaveCount(1);
    await readable(page, 'the lightest that stands', ['dark', 'dark', 'dark']);
  });

  await test.step('with less movement', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const before = await photos(page);
    await page.clock.runFor(60_000);
    await expect(place(page)).toHaveText('Zomer · 4 van 4');
    await expect.poll(async () => { const now = await photos(page); return now.length === 1 && now[0] !== null && now[0] !== before[0]; }).toBe(true);
    expect(await moving(page)).toBe(0);
  });

  await test.step('in the night, and a tap', async () => {
    await page.clock.fastForward('08:00:00');
    await expect(rest(page).locator('.screen.night')).toBeVisible();
    await expect(rest(page).locator('img')).toHaveCount(0);
    const before = await lamps(page);
    await page.touchscreen.tap(400, 640);
    await page.clock.runFor(1000);
    await expect(rest(page)).toHaveCount(0);
    expect(await lamps(page)).toEqual(before);
    await expect(behind(page)).toHaveCount(1);
  });
  await clean();
});

test('for as long as a photo stands there the letters on it stay as they are, whatever changes in the corners', async ({ browser }) => {
  // on a screen that stands the two at the bottom are near each other: a longer value comes to where the light behind the clock ends
  const { page, clean } = await tablet(browser, '/', { album: { muur: { width: 800, height: 1200, colours: ['#ececec', '#ececec'], right: [0.42, '#3c3c3c'] } }, viewport: { width: 800, height: 1280 } });
  const chosen = ['dark', 'dark on a light', 'white'] as const;
  await still(page);
  await readable(page, 'as it comes', chosen);
  const again: Record<string, () => Promise<unknown>> = {
    'a minute later': () => page.clock.runFor(60_000),
    'a longer value': () => rest(page).evaluate((screen) => {
      const { deviceId, capabilityId } = (screen as HTMLElement & { hero: { primary: CapRef } }).hero.primary;
      document.querySelector<App>('mh-app')!.store.apply({ type: 'capability', deviceId, capabilityId, value: 100, at: null });
    }),
    'letters that came in': () => page.evaluate(() => document.fonts.dispatchEvent(new Event('loadingdone'))),
    'a bar of the tablet over the page': () => page.setViewportSize({ width: 800, height: 1232 }),
    'without it': () => page.setViewportSize({ width: 800, height: 1280 }),
  };
  for (const [what, happens] of Object.entries(again)) {
    await happens();
    await page.clock.runFor(100);
    await still(page);
    await readable(page, what, chosen);
  }
  await clean();
});

test('opened with #veilig it is the plain rest screen', async ({ browser }) => {
  const { page, clean } = await tablet(browser, '/#veilig');
  await expect(rest(page).locator('.clock')).toBeVisible();
  await page.clock.runFor(60_000);
  await expect(rest(page).locator('mh-photo-frame')).toHaveCount(0);
  await expect(page.locator('img[src^="blob:"]')).toHaveCount(0);
  await clean();
});
