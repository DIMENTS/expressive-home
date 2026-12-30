import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { besideMore } from './fits';
import { tipSeen } from './touch';

// Tiles of their own in the example house: shown only when, a tap of their own, and colours at a limit.
// What a tile gets is set as its panel sets it; the example house itself keeps nothing of it.

const WIDE: BrowserContextOptions = { viewport: { width: 1440, height: 900 }, locale: 'nl-NL', timezoneId: 'Europe/Amsterdam', baseURL: 'http://localhost:5276/' };
/** Longer than holding takes. */
const HELD = 950;
const PHONE: BrowserContextOptions = { ...WIDE, viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

async function house(browser: Browser, options: BrowserContextOptions = WIDE) {
  const context = await browser.newContext(options);
  await tipSeen(context);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(`console: ${message.text()}`); });
  page.on('pageerror', (error) => problems.push(`error: ${error.message}`));
  await page.addInitScript(() => {
    (window as unknown as { violations: string[] }).violations = [];
    document.addEventListener('securitypolicyviolation', (event) => (window as unknown as { violations: string[] }).violations.push(`${event.violatedDirective} ${event.blockedURI}`));
  });
  // a minute of holding on goes by at once
  await page.clock.install({ time: new Date('2026-12-06T14:00:00+01:00') });
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis|example house/ }).click();
  await expect(page.locator('mh-guard-tile')).not.toHaveCount(0);
  const clean = async () => {
    expect(problems).toEqual([]);
    expect(await page.evaluate(() => (window as unknown as { violations: string[] }).violations)).toEqual([]);
    await context.close();
  };
  return { page, clean };
}

interface Find { deviceId: string; kind: string; capabilityId?: string; nth?: number }

/** Gives a tile of this dashboard what its panel gives it, and says which tile that is. */
async function setTile(page: Page, find: Find, patch: Record<string, unknown> = {}): Promise<string> {
  return page.evaluate(({ find, patch }) => {
    type Tile = { id: string; kind: string; deviceId?: string; capabilityId?: string };
    type Block = { type: string; section: { tiles: Tile[] } };
    const { controller } = document.querySelector('mh-app') as unknown as { controller: { setEditing(on: boolean): void; getState(): { boardId: string; board: { left: Block[]; right: Block[] } }; edit(change: unknown): void } };
    const { board, boardId } = controller.getState();
    const tiles = [...board.left, ...board.right].flatMap((b) => (b.type === 'section' ? b.section.tiles : []))
      .filter((t) => t.deviceId === find.deviceId && t.kind === find.kind && (find.capabilityId === undefined || t.capabilityId === find.capabilityId));
    const tile = tiles[find.nth ?? 0];
    if (!tile) throw new Error(`no ${find.kind} of ${find.deviceId}`);
    if (Object.keys(patch).length > 0) {
      controller.setEditing(true);
      controller.edit({ type: 'set-tile', dashboardId: boardId, tileId: tile.id, patch });
      controller.setEditing(false);
    }
    return tile.id;
  }, { find, patch });
}

const tile = (page: Page, id: string) => page.locator(`[data-tile-id="${id}"]`);
const question = (page: Page) => page.locator('mh-dialog.confirm[open]');
const LIGHTS_ON = [{ value: { deviceId: 'garden-lights', capabilityId: 'onoff' }, is: true }];

test('a tile shows when its condition holds, and goes a minute after; while editing it stays and says why', async ({ browser }) => {
  const { page, clean } = await house(browser);
  const outside = await setTile(page, { deviceId: 'garden-outside', kind: 'sensor' }, { show: LIGHTS_ON });
  const lights = await setTile(page, { deviceId: 'garden-lights', kind: 'switch' });
  await expect(tile(page, outside)).toBeHidden();
  await tile(page, lights).click();
  await expect(tile(page, lights)).toHaveAttribute('state', 'on');
  await expect(tile(page, outside)).toBeVisible();
  await tile(page, lights).click();
  await expect(tile(page, lights)).toHaveAttribute('state', 'off');
  // a value that swings around does not make it come and go
  await page.clock.fastForward('00:30');
  await expect(tile(page, outside)).toBeVisible();
  await page.clock.fastForward('00:31');
  await expect(tile(page, outside)).toBeHidden();
  await page.getByRole('button', { name: 'Bewerken', exact: true }).first().click();
  await expect(tile(page, outside)).toBeVisible();
  await expect(tile(page, outside)).toHaveAttribute('concealed', '');
  await expect(tile(page, outside)).toContainText('Nu verborgen · alleen als Tuinverlichting');
  await page.getByRole('button', { name: 'Klaar' }).first().click();
  await expect(tile(page, outside)).toBeHidden();
  await clean();
});

test('a tap of its own starts a flow; on a lock it asks first; holding starts it at once', async ({ browser }) => {
  const { page, clean } = await house(browser);
  const plug = await setTile(page, { deviceId: 'living-plug', kind: 'switch' }, { tap: { do: 'flow', flowId: 'flow-0', flowKind: 'flow' } });
  await tile(page, plug).scrollIntoViewIfNeeded();
  await tile(page, plug).click();
  await expect(page.getByText('Flow ‘Goedemorgen’ is gestart.')).toBeVisible();
  // the plug itself stays on
  await expect(tile(page, plug)).toHaveAttribute('state', 'on');

  const lock = await setTile(page, { deviceId: 'hall-lock', kind: 'guard' }, { tap: { do: 'flow', flowId: 'flow-1', flowKind: 'flow' } });
  await tile(page, lock).scrollIntoViewIfNeeded();
  await tile(page, lock).click();
  await expect(question(page)).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Welterusten starten?' })).toBeVisible();
  await expect(page.getByText('Flow ‘Welterusten’ is gestart.')).toBeHidden();
  await page.getByRole('button', { name: 'Annuleren' }).last().click();
  await expect(question(page)).toHaveCount(0);
  await tile(page, lock).click();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Starten', exact: true }).last().click();
  await expect(page.getByText('Flow ‘Welterusten’ is gestart.')).toBeVisible();
  await expect(page.getByText('Flow ‘Welterusten’ is gestart.')).toBeHidden({ timeout: 10_000 });
  // held: no question
  const box = (await tile(page, lock).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(HELD);
  await page.mouse.up();
  await expect(page.getByText('Flow ‘Welterusten’ is gestart.')).toBeVisible();
  await expect(question(page)).toHaveCount(0);
  await clean();
});

test('a value past an alarm limit colours its tile and stands in the header; a tap can open the rooms', async ({ browser }) => {
  const { page, clean } = await house(browser);
  const bedroom = await setTile(page, { deviceId: 'bedroom-climate', kind: 'sensor', capabilityId: 'measure_temperature' }, { limits: { measure_temperature: { warn: { above: 5 }, alarm: { above: 10 } } } });
  await expect(tile(page, bedroom)).toHaveAttribute('state', 'danger');
  await expect(tile(page, bedroom)).toContainText('boven 10 °C');
  await expect(page.locator('mh-header mh-chip').filter({ hasText: 'boven 10 °C' })).toHaveCount(1);

  const lamp = await setTile(page, { deviceId: 'hall-lamp', kind: 'light' }, { tap: { do: 'rooms' } });
  // the face of the lamp: its slider stays a slider
  const face = tile(page, lamp).getByRole('button', { name: /^Hanglamp,.*tik: opent Kamers$/ });
  await face.scrollIntoViewIfNeeded();
  await face.click();
  await expect(page.locator('mh-room-card').first()).toBeVisible();
  // the room of the bedroom says its alarm too
  await expect(page.locator('mh-room-card').filter({ hasText: 'Slaapkamer' }).locator('.fact.danger')).toContainText('boven 10 °C');
  await clean();
});

test('on a phone a hidden tile leaves no gap', async ({ browser }) => {
  const { page, clean } = await house(browser, PHONE);
  const first = await setTile(page, { deviceId: 'garden-outside', kind: 'sensor', nth: 0 });
  const second = await setTile(page, { deviceId: 'garden-outside', kind: 'sensor', nth: 1 });
  await tile(page, first).scrollIntoViewIfNeeded();
  const before = (await tile(page, first).boundingBox())!;
  const scroll = await page.evaluate(() => window.scrollY);
  await setTile(page, { deviceId: 'garden-outside', kind: 'sensor', nth: 0 }, { show: LIGHTS_ON });
  await expect(tile(page, first)).toBeHidden();
  await page.evaluate((y) => window.scrollTo(0, y), scroll);
  const after = (await tile(page, second).boundingBox())!;
  expect([Math.round(after.x), Math.round(after.y)]).toEqual([Math.round(before.x), Math.round(before.y)]);
  await clean();
});

test('a state line too narrow for why says only the limit; a wide one says the whole', async ({ browser }) => {
  const COLD = { measure_temperature: { alarm: { below: 12 } } };
  for (const [options, said] of [[PHONE, /^onder 12 °C$/], [WIDE, /^Temperatuur · onder 12 °C$/]] as const) {
    const { page, clean } = await house(browser, options);
    const outside = await setTile(page, { deviceId: 'garden-outside', kind: 'sensor', capabilityId: 'measure_temperature' }, { limits: COLD });
    await tile(page, outside).scrollIntoViewIfNeeded();
    await expect(tile(page, outside)).toHaveAttribute('state', 'danger');
    await expect(tile(page, outside).locator('.state .said')).toHaveText(said);
    await expect(tile(page, outside).getByRole('button', { name: /alarm, Temperatuur · onder 12 °C/ })).toHaveCount(1);
    if (options === WIDE) {
      // another width: tried anew, both ways
      await page.setViewportSize({ width: 1024, height: 768 });
      await expect(tile(page, outside).locator('.state .said')).toHaveText(/^onder 12 °C$/);
      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(tile(page, outside).locator('.state .said')).toHaveText(said);
    }
    await clean();
  }
});

test('in the narrow columns of a compact dashboard nothing lies under the button of a tile with a gesture of its own, and there is a name beside it', async ({ browser }) => {
  for (const [width, columns] of [[1440, 4], [1180, 3]] as const) {
    const { page, clean } = await house(browser, { ...WIDE, viewport: { width, height: 900 } });
    for (const size of ['single', 'wide'] as const) {
      await page.evaluate(({ columns, size }) => {
        type Tile = { id: string; kind: string };
        type Block = { type: string; section: { tiles: Tile[] } };
        const { controller } = document.querySelector('mh-app') as unknown as { controller: { setEditing(on: boolean): void; setTheme(theme: unknown): void; getState(): { theme: object; boardId: string; board: { left: Block[]; right: Block[] } }; edit(change: unknown): void } };
        const { board, boardId, theme } = controller.getState();
        controller.setTheme({ ...theme, density: 'compact' });
        controller.setEditing(true);
        controller.edit({ type: 'set-arrangement', dashboardId: boardId, arrangement: { kind: 'grid', columns } });
        for (const block of [...board.left, ...board.right]) {
          for (const { id, kind } of block.type === 'section' ? block.section.tiles : []) {
            if (kind !== 'flow' && kind !== 'widget') controller.edit({ type: 'set-tile', dashboardId: boardId, tileId: id, patch: { hold: { do: 'open' }, size: kind === 'multi' ? 'wide' : size } });
          }
        }
        controller.setEditing(false);
      }, { columns, size });
      await expect(page.locator('mh-dashboard .flow-grid')).toHaveAttribute('data-columns', String(columns));
      await expect(page.locator('mh-sensor-tile[gestures][density="compact"]').first()).toBeVisible();
      await expect(page.locator('mh-sensor-tile[wide]')).toHaveCount(size === 'wide' ? await page.locator('mh-sensor-tile').count() : 0);
      await expect.poll(async () => (await besideMore(page)).found, `${width} wide, ${size}`).toEqual([]);
      const { tiles } = await besideMore(page);
      expect(Object.keys(tiles)).toEqual(expect.arrayContaining(['light', 'sensor', 'climate', 'guard'].map((kind) => (size === 'wide' ? `${kind} wide` : kind))));
    }
    await clean();
  }
});
