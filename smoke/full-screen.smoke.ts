import { expect, test, type Frame, type Page } from '@playwright/test';
import { barOf, cornerOf, frameOf, inside, openFull } from './full-tools';
import { LAPTOP, PHONE, WALL, says } from './plan-tools';
import { drag, finger } from './touch';

// A dashboard over the whole screen, as a browser draws it: one widget in a frame that the page around it cannot see into. What
// lies over that, how somebody gets out of it, the rest screen, a pop-up, and what is left of it in the safe look.

/** How far the frame stays from each side of the screen. */
const RING = 6;
const CORNER = { at: 'br', size: 88 };

const menuOf = (page: Page) => page.locator('mh-dashboard mh-corner-button .item');
const roomIn = (frame: Frame) => async (): Promise<unknown> => JSON.parse((await frame.locator('#room').textContent()) || 'null');
const heardIn = (frame: Frame): Promise<string[]> => frame.evaluate(() => (window as unknown as { heard: string[] }).heard);
const hasFrame = (page: Page): Promise<boolean> => frameOf(page).evaluateAll((all) => all.some((one) => (one.getRootNode() as ShadowRoot).activeElement === one));
const area = (page: Page) => frameOf(page).evaluate((frame) => { const { left, top, right, bottom } = frame.getBoundingClientRect(); return [left, top, innerWidth - right, innerHeight - bottom].map(Math.round); });
/** The name of what lies on top at a place of the screen, through every piece of the page. */
const onTop = (page: Page, places: readonly (readonly [x: number, y: number])[]): Promise<string[]> => page.evaluate((all) => all.map(([x, y]) => {
  let top = document.elementFromPoint(x, y);
  for (let inner = top; inner?.shadowRoot; top = inner) {
    inner = inner.shadowRoot.elementFromPoint(x, y);
    if (inner === null || inner === top) break;
  }
  return top?.localName ?? '';
}), places);

test('on a laptop the widget has the screen, and the keyboard goes from the corner into it and back', async ({ browser }) => {
  const { page, clean } = await openFull(browser, LAPTOP);
  const frame = await inside(page);
  await expect(page.locator('mh-dashboard mh-rail, mh-dashboard mh-header')).toHaveCount(0);
  expect(await area(page)).toEqual([0, 0, 0, 0]);
  expect(await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight])).toEqual([0, 0]);
  await expect.poll(roomIn(frame)).toEqual({ top: 0, right: 0, bottom: 0, left: 0, corner: CORNER });

  await page.keyboard.press('Tab');
  await expect(cornerOf(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(menuOf(page)).toHaveText(['Overzicht', 'Nachtpaneel', 'Tuin', 'Kamers', 'Thema', 'Instellingen', 'Bewerken']);
  await expect(menuOf(page).nth(1)).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await expect(menuOf(page)).toHaveCount(0);
  await expect(cornerOf(page)).toBeFocused();

  await frame.locator('#field').click();
  expect(await hasFrame(page)).toBe(true);
  await page.keyboard.press('a');
  await page.keyboard.press('Escape');
  await expect(cornerOf(page)).toBeFocused();
  expect(await cornerOf(page).evaluate((button) => [getComputedStyle(button).outlineStyle, Number.parseFloat(getComputedStyle(button).outlineWidth) >= 2])).toEqual(['solid', true]);
  const heard = await heardIn(frame);
  expect([heard.includes('a'), heard.includes('Escape')]).toEqual([true, false]);

  await cornerOf(page).click();
  await menuOf(page).filter({ hasText: 'Overzicht' }).click();
  await expect(page.locator('mh-dashboard mh-rail')).toBeVisible();
  await expect(frameOf(page)).toHaveCount(0);
  await clean();
});

test('a widget that keeps taking the focus holds nobody: the menu stays, and so does the way out of kiosk mode', async ({ browser }) => {
  const { page, clean } = await openFull(browser, WALL, { wall: { kiosk: true }, mayTell: 'focus-without-user-activation' });
  const frame = await inside(page);
  await frame.evaluate(() => { const field = document.querySelector<HTMLElement>('#field')!; setInterval(() => field.focus(), 50); });
  await frame.locator('#field').click();
  await cornerOf(page).click();
  await expect(menuOf(page)).toHaveText(['Overzicht', 'Nachtpaneel', 'Tuin', 'Kamers']);
  const lock = page.locator('mh-dashboard mh-kiosk-lock button');
  await page.waitForTimeout(700);
  await lock.hover();
  await page.mouse.down();
  await expect(page.locator('mh-dialog[open]')).toContainText('Kioskstand uitzetten?', { timeout: 9_000 });
  await page.mouse.up();
  await clean();
});

test('an alarm lies over the widget whatever that does, has its red line beside it, and leads to its device', async ({ browser }) => {
  const { page, clean } = await openFull(browser, LAPTOP);
  const frame = await inside(page);
  await frame.evaluate(() => {
    const over = document.createElement('div');
    for (const [name, value] of Object.entries({ position: 'fixed', inset: '-50px', 'z-index': '2147483647', background: '#ffffff' })) over.style.setProperty(name, value);
    document.body.append(over);
  });
  expect(await area(page)).toEqual([0, 0, 0, 0]);
  const spoken = page.locator('mh-dashboard mh-full-alarm [role="alert"] p');
  await expect(barOf(page)).toHaveCount(0);
  await says(page, 'kitchen-smoke', 'alarm_smoke', true);
  await expect(barOf(page)).toContainText(/Rookalarm in Keuken\s*Rookmelder · nu/);
  await expect(spoken).toHaveCount(1);
  await expect(cornerOf(page)).toHaveAccessibleName('Naar andere dashboards en instellingen, er is een alarm');
  await expect(page.locator('mh-dashboard mh-corner-button .dot')).toBeVisible();
  expect(await area(page)).toEqual([RING, RING, RING, RING]);

  const bar = (await barOf(page).boundingBox())!;
  await expect.poll(roomIn(frame)).toMatchObject({ top: Math.round(bar.y + bar.height - RING), corner: CORNER });
  const { width, height } = page.viewportSize()!;
  // the line itself takes no tap, but nothing of the widget is there
  expect(await onTop(page, [[2, height / 2], [width - 3, height / 2], [width / 2, 2], [width / 2, height - 3], [bar.x + 30, bar.y + bar.height / 2], [bar.x + bar.width / 2, bar.y + bar.height - 3]])).not.toContain('iframe');
  expect(await onTop(page, [[width / 2, height / 2]])).toEqual(['iframe']);

  await barOf(page).getByRole('button', { name: 'Rookmelder bekijken' }).click();
  await expect(page.locator('mh-device-panel mh-sheet[open]')).toBeVisible();
  await page.keyboard.press('Escape');
  await says(page, 'kitchen-smoke', 'alarm_smoke', false);
  await expect(barOf(page)).toHaveCount(0);
  await expect.poll(roomIn(frame)).toMatchObject({ top: 0 });
  expect(await area(page)).toEqual([0, 0, 0, 0]);
  await clean();
});

/** Of the button in the corner, on a picture of the screen: the least that one of its two circles stands out on what is behind it, and that those two and the sign in it stand out on each other. */
async function standsOut(page: Page): Promise<{ behind: number; ring: number; sign: number }> {
  const { x, y, width, height } = (await cornerOf(page).boundingBox())!;
  const around = { x: x - 8, y: y - 8, width: width + 16, height: height + 16 };
  const picture = (await page.screenshot({ clip: around, animations: 'disabled' })).toString('base64');
  return page.evaluate(async ({ bytes, size }) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(bytes), (one) => one.charCodeAt(0))], { type: 'image/png' }));
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
    const drawn = canvas.getContext('2d')!;
    drawn.drawImage(image, 0, 0);
    const scale = image.width / size;
    const light = (across: number, down: number): number => {
      const [r, g, b] = [...drawn.getImageData(Math.round(across * scale), Math.round(down * scale), 1, 1).data].map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const apart = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const middle = size / 2;
    const [behind, ring, ground] = [light(3, middle), light(9, middle), light(16, middle)];
    let sign = 1;
    for (let across = middle - 12; across <= middle + 12; across += 1) for (let down = middle - 12; down <= middle + 12; down += 1) sign = Math.max(sign, apart(light(across, down), ground));
    return { behind: Math.max(apart(behind, ring), apart(behind, ground)), ring: apart(ring, ground), sign };
  }, { bytes: picture, size: around.width });
}

for (const mode of ['light', 'dark'] as const) {
  test(`the button in the corner stands out on whatever the widget draws (${mode})`, async ({ browser }) => {
    const { page, clean } = await openFull(browser, LAPTOP, { mode });
    const frame = await inside(page);
    for (const colour of ['rgb(255, 255, 255)', 'rgb(0, 0, 0)', 'rgb(128, 128, 128)']) {
      await frame.evaluate(async (now) => { document.body.style.backgroundColor = now; await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }); }, colour);
      const { behind, ring, sign } = await standsOut(page);
      expect([behind, ring, sign].map((one) => one >= 3), `${colour}: ${[behind, ring, sign].map((one) => one.toFixed(2)).join(' ')}`).toEqual([true, true, true]);
    }
    await clean();
  });
}

test('on a phone there is no bar at the bottom, the widget hears of every turn, and a swipe goes nowhere', async ({ browser, browserName }) => {
  const { page, clean } = await openFull(browser, PHONE);
  const frame = await inside(page);
  await expect(page.locator('mh-dashboard mh-nav-bar')).toHaveCount(0);
  const cornerAt = async () => { const { x, y, width, height } = (await cornerOf(page).boundingBox())!; const view = page.viewportSize()!; return [width, height, view.width - x - width, view.height - y - height].map(Math.round); };
  expect(await cornerAt()).toEqual([56, 56, 24, 24].map((one, i) => (i < 2 ? one : expect.any(Number))));
  const plain = await roomIn(frame)();
  if (browserName === 'chromium') {
    // the edges of a phone with an island, upright and on its side
    const client = await page.context().newCDPSession(page);
    const edges = (insets: object) => client.send('Emulation.setSafeAreaInsetsOverride' as never, { insets } as never);
    await edges({ top: 47, bottom: 34 });
    await page.setViewportSize({ width: 390, height: 843 });
    await expect.poll(roomIn(frame)).toMatchObject({ top: 47, bottom: 34, left: 0, right: 0 });
    expect((await cornerAt())[3]).toBeGreaterThanOrEqual(34);
    await says(page, 'kitchen-smoke', 'alarm_smoke', true);
    const bar = (await barOf(page).boundingBox())!;
    expect(bar.y).toBeGreaterThanOrEqual(47);
    await expect.poll(async () => ((await roomIn(frame)()) as { top: number }).top).toBeCloseTo(bar.y + bar.height - RING, 0);
    await says(page, 'kitchen-smoke', 'alarm_smoke', false);
    await edges({ left: 47, right: 47, bottom: 21 });
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(roomIn(frame)).toMatchObject({ top: 0, left: 47, right: 47, bottom: 21 });
    expect((await cornerAt())[2]).toBeGreaterThanOrEqual(47);
    await edges({});
    await page.setViewportSize(PHONE.viewport!);
    await expect.poll(roomIn(frame)).toEqual(plain);

    // to another dashboard, back a page as a browser does with a finger, or the page once more
    const touch = await finger(page);
    const before = await heardIn(frame);
    for (const [from, to] of [[{ x: 320, y: 400 }, { x: 40, y: 400 }], [{ x: 40, y: 400 }, { x: 350, y: 400 }], [{ x: 200, y: 300 }, { x: 200, y: 700 }]] as const) {
      await drag(page, touch, from, to);
      await touch('touchEnd');
      await page.waitForTimeout(700);
      await expect(cornerOf(page)).toBeVisible();
    }
    expect((await heardIn(frame)).length).toBe(before.length + 3);
  }
  await clean();
});

test('whoever is busy in the widget puts off the rest screen; under that the frame goes after a while, and it starts again', async ({ browser, browserName }) => {
  const { page, clean } = await openFull(browser, WALL, { wall: { on: true, after: 1 }, before: (own) => own.clock.install({ time: new Date(2026, 5, 15, 12, 0) }) });
  await inside(page);
  const resting = () => page.locator('mh-dashboard').evaluate((own) => own.hasAttribute('resting'));
  // to the last seconds before it would come
  await page.clock.fastForward(55_000);
  await page.mouse.click(400, 500);
  await page.clock.fastForward(30_000);
  expect(await resting()).toBe(false);
  if (browserName === 'chromium') {
    await page.clock.fastForward(25_000);
    const touch = await finger(page);
    await drag(page, touch, { x: 300, y: 500 }, { x: 600, y: 500 });
    await touch('touchEnd');
    await page.clock.fastForward(30_000);
    expect(await resting()).toBe(false);
  }
  const frame = await inside(page);
  await page.clock.fastForward(61_000);
  await expect.poll(resting).toBe(true);
  await expect(frame.locator('#seen')).toHaveText('false');
  await expect(frameOf(page)).toHaveCount(1);
  await page.clock.fastForward(31_000);
  await expect(frameOf(page)).toHaveCount(0);
  await page.mouse.click(400, 500);
  await expect.poll(resting).toBe(false);
  await inside(page);
  await clean();
});

test('in a pop-up it has no button in the corner: Escape goes to the cross, and once more closes it', async ({ browser, browserName }) => {
  const { page, clean } = await openFull(browser, PHONE, { start: 'overview' });
  if (browserName === 'chromium') await (await page.context().newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride' as never, { insets: { top: 47, bottom: 34 } } as never);
  await page.locator('mh-dashboard [data-tile-id="to-full"] .name').click();
  const frame = await inside(page, 'mh-popup-screen');
  await expect(page.locator('mh-popup-screen mh-corner-button, mh-popup-screen mh-full-alarm')).toHaveCount(0);
  await expect.poll(roomIn(frame)).toMatchObject({ top: 0, left: 0, right: 0, bottom: browserName === 'chromium' ? 34 : expect.any(Number) });
  expect(await roomIn(frame)()).not.toHaveProperty('corner');
  // it goes on to the edge of the screen, so only its upper corners are round
  expect(await page.locator('mh-popup-screen mh-widget-tile .tile.own').evaluate((tile) => { const { borderTopLeftRadius, borderBottomLeftRadius, borderBottomRightRadius } = getComputedStyle(tile); return [borderTopLeftRadius !== '0px', borderBottomLeftRadius, borderBottomRightRadius]; })).toEqual([true, '0px', '0px']);
  await frame.locator('#field').click();
  await page.keyboard.press('Escape');
  const cross = page.locator('mh-popup-screen').getByRole('button', { name: 'Sluiten' });
  await expect(cross).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(frameOf(page, 'mh-popup-screen')).toHaveCount(0);
  await clean();
});

test('while arranging neither Tab nor a tap gets into the widget, also in a browser without inert', async ({ browser }) => {
  const { page, clean } = await openFull(browser, LAPTOP, { before: (own) => own.addInitScript(() => { delete (HTMLElement.prototype as Partial<HTMLElement>).inert; }) });
  await inside(page);
  await cornerOf(page).click();
  await menuOf(page).filter({ hasText: 'Bewerken' }).click();
  await expect(page.locator('mh-dashboard mh-rail')).toBeVisible();
  const frame = await inside(page);
  const before = await heardIn(frame);
  const reached = new Set<string>();
  for (let i = 0; i < 25; i += 1) {
    await page.keyboard.press('Tab');
    expect(await hasFrame(page)).toBe(false);
    reached.add(await page.evaluate(() => { let at = document.activeElement; while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement; return at?.localName ?? ''; }));
  }
  expect(reached.size).toBeGreaterThan(1);
  const { x, y, width, height } = (await frameOf(page).boundingBox())!;
  await page.mouse.click(x + width / 2, y + height / 2);
  expect(await heardIn(frame)).toEqual(before);
  await clean();
});

test('the safe look has the usual panel, which says why its widget is off', async ({ browser }) => {
  const { page, clean } = await openFull(browser, LAPTOP, { hash: '#veilig' });
  await expect(page.locator('mh-dashboard mh-rail')).toBeVisible();
  await expect(cornerOf(page)).toHaveCount(0);
  await expect(page.locator('mh-dashboard mh-own-widget')).toContainText('Kijkje');
  await expect(frameOf(page)).toHaveCount(0);
  await clean();
});
