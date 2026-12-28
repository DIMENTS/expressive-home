import { expect, test, type Locator, type Page } from '@playwright/test';

/** Collects unexpected network requests, console errors, and uncaught page errors. */
function watch(page: Page): { problems: string[] } {
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(`console: ${message.text()}`); });
  page.on('pageerror', (error) => problems.push(`error: ${error.message}`));
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.hostname !== 'localhost' && url.protocol !== 'data:') problems.push(`request to ${url.origin}`);
  });
  return { problems };
}

/** Opens the app and starts the camper example while recording CSP violations. */
async function openExample(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { violations: string[] }).violations = seen;
    document.addEventListener('securitypolicyviolation', (event) => seen.push(`${event.violatedDirective} ${event.blockedURI}`));
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Verbind je Homey' })).toBeVisible();
  await page.getByRole('button', { name: 'Of in een camper' }).click();
  await expect(page.getByText('Voorbeeld', { exact: true })).toBeVisible();
}

async function expectClean(page: Page, problems: string[]): Promise<void> {
  expect(await page.evaluate(() => (window as unknown as { violations: string[] }).violations)).toEqual([]);
  expect(problems).toEqual([]);
}

/** Drags a corner resize handle by relative pixel deltas, optionally cancelling with Escape before release. */
async function dragHandle(page: Page, handle: Locator, dx: number, dy: number, cancelWithEscape = false): Promise<void> {
  await handle.scrollIntoViewIfNeeded();
  const box = (await handle.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  if (cancelWithEscape) await page.keyboard.press('Escape');
  await page.mouse.up();
}

test('flowing grid, section display toggles, and tile corner resize with keyboard, drag, and Escape', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  const { problems } = watch(page);
  await openExample(page);

  const bar = page.getByRole('toolbar', { name: 'Bewerken' });
  await page.getByRole('button', { name: 'Bewerken', exact: true }).click();
  await expect(bar).toBeVisible();

  // Switch Overzicht to flowing grid (3 columns default, then 4 columns)
  await bar.getByRole('button', { name: /^Menu van / }).click();
  await bar.getByRole('menuitem', { name: 'Indeling…' }).click();
  const layoutPanel = page.locator('mh-board-layout-panel');
  await expect(page.getByRole('dialog', { name: 'Dashboard-indeling' })).toBeVisible();
  await layoutPanel.getByRole('radio', { name: 'Raster' }).click();
  await expect(page.locator('mh-dashboard .flow-grid')).toHaveAttribute('data-columns', '3');
  await layoutPanel.getByRole('radio', { name: '4', exact: true }).click();
  await expect(page.locator('mh-dashboard .flow-grid')).toHaveAttribute('data-columns', '4');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Dashboard-indeling' })).toBeHidden();

  // Section span (2 columns -> full width), frameless, and hidden heading outside edit mode
  const climate = page.locator('mh-section[data-section-id="type:climate"]');
  await climate.getByRole('button', { name: 'Menu van Klimaat' }).click();
  await climate.getByRole('menuitemradio', { name: '2 kolommen' }).click();
  await expect(climate).toHaveAttribute('data-span', '2');
  await climate.getByRole('menuitemcheckbox', { name: 'Kader tonen' }).click();
  await expect(climate).toHaveAttribute('frameless', '');
  await climate.getByRole('menuitemcheckbox', { name: 'Kop tonen' }).click();
  await climate.getByRole('menuitemradio', { name: 'Volle breedte' }).click();
  await expect(climate).toHaveAttribute('data-span', 'full');
  await page.keyboard.press('Escape');

  // Heading remains labelled in edit bar, hides outside edit mode, and reveals again in edit mode
  await expect(climate.getByText('Klimaat', { exact: true })).toBeVisible();
  await expect(climate.getByText('Kop verborgen', { exact: true })).toBeVisible();
  await bar.getByRole('button', { name: 'Klaar' }).click();
  await expect(bar).toBeHidden();
  await expect(climate.locator('h2')).toHaveCount(0);
  await expect(climate.locator('section')).toHaveAttribute('aria-label', 'Klimaat');

  await page.getByRole('button', { name: 'Bewerken', exact: true }).click();
  const sensorTile = climate.locator('mh-sensor-tile').first();
  const handle = sensorTile.locator('button[data-resize]');

  // Keyboard resize from single (1 col) -> wide (2 cols) -> 3 cols via ArrowRight and 2 rows via ArrowDown
  await expect(sensorTile).not.toHaveAttribute('wide');
  await handle.press('ArrowRight');
  await expect(sensorTile).toHaveAttribute('wide', '');
  await handle.press('ArrowRight');
  await expect(sensorTile).toHaveAttribute('data-cols', '3');
  await handle.press('ArrowDown');
  await expect(sensorTile).toHaveAttribute('data-rows', '2');

  // Pointer drag preview reverted by Escape keeps previous 3x2 size
  await dragHandle(page, handle, -240, -120, true);
  await expect(sensorTile).toHaveAttribute('data-cols', '3');
  await expect(sensorTile).toHaveAttribute('data-rows', '2');

  // Pointer drag commits a changed size cleanly (grow to 4 cols)
  await dragHandle(page, handle, 240, 0, false);
  await expect(sensorTile).toHaveAttribute('data-cols', '4');
  await expect(sensorTile.locator('.resize-badge')).toHaveCount(0);

  await expectClean(page, problems);
});

test('panel confirmation with undo, single add panel, and hidden header mode', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { problems } = watch(page);
  await openExample(page);

  const rail = page.getByRole('navigation', { name: 'Navigatie' });
  const bar = page.getByRole('toolbar', { name: 'Bewerken' });
  await page.getByRole('button', { name: 'Bewerken', exact: true }).click();

  // Switch Overzicht to Panel via confirmation dialog, then Undo back
  await bar.getByRole('button', { name: /^Menu van / }).click();
  await bar.getByRole('menuitem', { name: 'Indeling…' }).click();
  const layoutPanel = page.locator('mh-board-layout-panel');
  await layoutPanel.getByRole('radio', { name: 'Paneel' }).click();

  const confirmDialog = page.locator('mh-dialog.panel-confirm-dialog');
  await expect(page.getByRole('dialog', { name: 'Naar paneelweergave?' })).toBeVisible();
  await confirmDialog.locator('mh-radio-list [role="radio"]').nth(1).click();
  await confirmDialog.getByRole('button', { name: 'Paneel maken' }).click();
  await expect(page.getByRole('dialog', { name: 'Naar paneelweergave?' })).toBeHidden();
  await expect(page.locator('mh-dashboard .panel-stage')).toBeVisible();
  await expect(page.locator('mh-section')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await bar.getByRole('button', { name: 'Ongedaan maken' }).click();
  await expect(page.locator('mh-section').first()).toBeVisible();

  // Create a new Panel dashboard, pick a single tile, and hide the header
  await rail.getByRole('button', { name: 'Nieuw' }).click();
  const boardDialog = page.locator('mh-name-icon-dialog.board');
  await expect(page.getByRole('dialog', { name: 'Nieuw dashboard' })).toBeVisible();
  await boardDialog.getByRole('textbox', { name: 'Naam' }).fill('Display');
  await boardDialog.getByRole('radio', { name: 'Paneel', exact: true }).click();
  await boardDialog.getByRole('button', { name: 'Maken' }).click();

  await expect(page.getByRole('heading', { name: 'Kies een tegel of widget' })).toBeVisible();
  await page.getByRole('button', { name: 'Tegel of widget kiezen' }).click();
  const addPanel = page.locator('mh-add-panel');
  await expect(page.getByRole('dialog', { name: 'Toevoegen aan Paneel' })).toBeVisible();
  await addPanel.getByRole('searchbox', { name: 'Zoek een apparaat' }).fill('badkamer');
  await addPanel.getByRole('button', { name: 'Badkamer toevoegen', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Toevoegen aan Paneel' })).toBeHidden();
  await expect(page.locator('mh-dashboard .panel-stage mh-light-tile')).toHaveCount(1);

  await bar.getByRole('button', { name: /^Menu van / }).click();
  await bar.getByRole('menuitem', { name: 'Indeling…' }).click();
  await layoutPanel.getByRole('switch', { name: 'Kop verbergen' }).click();
  await page.keyboard.press('Escape');
  await bar.getByRole('button', { name: 'Klaar' }).click();

  await expect(page.locator('mh-dashboard mh-header')).toHaveCount(0);
  await expect(page.locator('mh-dashboard h1.unseen')).toHaveText('Display');

  await expectClean(page, problems);
});
