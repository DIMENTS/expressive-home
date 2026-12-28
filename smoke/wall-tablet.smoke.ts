import { expect, test } from '@playwright/test';

// Finishing the wall tablet: what can only be seen in a real browser.

test('measuring the wall tablet: the kiosk app’s object is in the main window and a plain frame, not in the frame of an own widget', async ({ page }) => {
  const problems: string[] = [];
  // which address failed is said by the answer itself
  page.on('console', (message) => { if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) problems.push(message.text()); });
  page.on('response', (response) => { if (response.status() >= 400) problems.push(`${response.status()} ${new URL(response.url()).pathname}`); });
  page.on('pageerror', (error) => problems.push(error.message));
  // the library of Athom is not needed to measure the tablet
  await page.route('**/vendor/homey-api.js', (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
  // as the kiosk app gives it: to every frame of the page
  await page.addInitScript(() => {
    const call = (): void => {};
    (window as unknown as { fully: Record<string, unknown> }).fully = { getScreenBrightness: () => 128, setScreenBrightness: call, turnScreenOff: call, turnScreenOn: call, getScreenOn: () => true, bind: call };
    (window as unknown as { violations: string[] }).violations = [];
    document.addEventListener('securitypolicyviolation', (event) => (window as unknown as { violations: string[] }).violations.push(`${event.violatedDirective} ${event.blockedURI}`));
  });
  await page.goto('inspectie.html');
  await page.locator('#measure-wall').click();
  const result = page.locator('#structure');
  await expect(result).toHaveValue(/fully in het frame van een eigen widget: (ja|nee)/, { timeout: 15_000 });
  const text = await result.inputValue();
  expect(text).toContain('wandtablet: fully in het hoofdvenster: ja');
  expect(text).toContain('turnScreenOff ja');
  expect(text).toContain('startMotionDetection nee');
  expect(text).toContain('wandtablet: fully in een frame zoals een widget van een app: ja');
  // the frame of an own widget takes the object away before the widget runs
  expect(text).toContain('wandtablet: fully in het frame van een eigen widget: nee');
  await expect(page.locator('#app-widget-frames iframe')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { violations: string[] }).violations)).toEqual([]);
  expect(problems).toEqual([]);
});

test('kiosk mode: switched on in the panel, Settings and Theme go; a short tap on the lock says how, held five seconds it asks', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true, locale: 'nl-NL', timezoneId: 'Europe/Amsterdam' });
  const page = await context.newPage();
  const problems: string[] = [];
  // which address failed is said by the answer itself
  page.on('console', (message) => { if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) problems.push(message.text()); });
  page.on('response', (response) => { if (response.status() >= 400) problems.push(`${response.status()} ${new URL(response.url()).pathname}`); });
  page.on('pageerror', (error) => problems.push(error.message));
  // the example hub needs no library of Athom
  await page.route('**/vendor/homey-api.js', (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.clock.install({ time: new Date('2026-12-07T14:00:00+01:00') });
  await page.goto('/');
  await page.getByRole('button', { name: /in een camper|camper van/i }).first().click();
  await expect(page.locator('mh-light-tile')).toHaveCount(8);
  await page.getByRole('button', { name: 'Instellingen', exact: true }).click();
  await page.getByRole('button', { name: 'Instellen', exact: true }).click();
  const panel = page.locator('mh-wall-panel');
  await panel.getByRole('switch', { name: 'Kioskstand' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Wandtablet' })).toBeHidden();
  for (const name of ['Instellingen', 'Thema', 'Bewerken']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
  const lock = page.getByRole('button', { name: 'Kioskstand uitzetten' });
  await expect(lock).toBeVisible();
  const box = (await lock.boundingBox())!;
  expect([box.width >= 48, box.height >= 48]).toEqual([true, true]);
  // a short tap
  await lock.click();
  await expect(page.locator('mh-snackbar')).toContainText('Houd het slotje vijf seconden vast');
  const question = page.getByRole('alertdialog', { name: 'Kioskstand uitzetten?' });
  await expect(question).toBeHidden();
  // held five seconds
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.clock.runFor(5000);
  await page.mouse.up();
  await expect(question).toBeVisible();
  // the buttons are slotted into the dialog, outside the element with its role
  await page.getByRole('button', { name: 'Uitzetten', exact: true }).last().click();
  await expect(page.getByRole('button', { name: 'Instellingen', exact: true })).toBeVisible();
  await expect(lock).toHaveCount(0);
  expect(problems).toEqual([]);
  await context.close();
});
