import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const CONTROL_PORT = 5284;
const SHOT_DIR = process.env['CAMERA_SHOT_DIR'] ?? '';

async function control(path: string, body: unknown = {}) {
  const res = await fetch(`http://127.0.0.1:${CONTROL_PORT}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function watchCsp(page: Page) {
  const errors: string[] = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { cspViolations: string[] }).cspViolations = seen;
    document.addEventListener('securitypolicyviolation', (e) => seen.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  return errors;
}

test('served camera dashboard renders snapshots without blob URLs or CSP violations, supports detail/lens/fullscreen, and revokes live', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const errors = await watchCsp(page);

  const issued = await control('/code', { role: 'edit' }) as string | { code: string };
  const code = typeof issued === 'string' ? issued : issued.code;
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Koppel|Pair/ })).toBeVisible();
  await page.getByLabel(/Code/).fill(code);
  await page.getByLabel(/Naam|Name/).fill('SmokeTablet');
  await page.getByRole('button', { name: /Koppelen|Pair/ }).click();

  const camSection = page.locator('mh-section[data-section-id="type:cameras"]');
  await expect(camSection).toBeVisible();
  const tiles = camSection.locator('mh-camera-tile');
  await expect(tiles).toHaveCount(5);

  // Verify served images load via same-origin api/camera/ with zero blob: URLs.
  const imgs = camSection.locator('mh-camera-tile img.shown');
  await expect(imgs).toHaveCount(4);
  const loadedSrcs = await imgs.evaluateAll((nodes) =>
    nodes.map((node) => {
      const img = node as HTMLImageElement;
      return { src: img.getAttribute('src') ?? '', ok: img.complete && img.naturalWidth > 0 };
    }),
  );
  for (const item of loadedSrcs) {
    expect(item.ok, item.src).toBe(true);
    expect(item.src).toMatch(/^api\/camera\//);
    expect(item.src).not.toContain('blob:');
  }

  await expect(camSection.getByText('Beweging', { exact: true })).toBeVisible();
  await expect(camSection.getByText('Batterijspaarstand', { exact: true }).first()).toBeVisible();
  await expect(camSection.getByText('74%', { exact: true })).toBeVisible();
  await expect(camSection.getByText('Nog geen beeld', { exact: true })).toBeVisible();

  if (SHOT_DIR) {
    await page.screenshot({ path: `${SHOT_DIR}/gebouwd-cameras-dashboard.png` });
  }

  // Open dual-lens doorbell detail panel, switch lens, and capture screenshot.
  await camSection.locator('mh-camera-tile').filter({ hasText: 'Voordeur' }).locator('.face').click();
  const detailView = page.locator('mh-camera-view');
  await expect(detailView).toBeVisible();
  await expect(detailView.getByRole('button', { name: 'Pakket' })).toBeVisible();
  await detailView.getByRole('button', { name: 'Pakket' }).click();
  await expect(detailView.locator('img.shown, img.pending').first()).toHaveAttribute('src', /img-package/);
  await page.waitForTimeout(300);

  if (SHOT_DIR) {
    await page.screenshot({ path: `${SHOT_DIR}/gebouwd-cameras-detail.png` });
  }

  // Enter fullscreen (CSS fallback or native) and press Escape: detail panel must stay open.
  await detailView.getByRole('button', { name: 'Schermvullend' }).click();
  await expect(detailView).toHaveAttribute('fullscreen', '');
  await page.keyboard.press('Escape');
  await expect(detailView).not.toHaveAttribute('fullscreen', '');
  await expect(detailView).toBeVisible();

  // Revoke camera access live: detail panel closes and tiles switch to locked state.
  await control('/cameras', { name: 'SmokeTablet', cameras: false });
  await expect(detailView).toBeHidden();
  await expect(camSection.getByText('Geen cameratoegang', { exact: false }).first()).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations)).toEqual([]);
  expect(errors).toEqual([]);
});

/** Pairs this page as a device of its own, by the code the app on the hub gives. */
async function pair(page: Page, name: string): Promise<void> {
  const issued = await control('/code', { role: 'edit' }) as string | { code: string };
  const code = typeof issued === 'string' ? issued : issued.code;
  await page.goto('/');
  await page.getByLabel(/Code/).fill(code);
  await page.getByLabel(/Naam|Name/).fill(name);
  await page.getByRole('button', { name: /Koppelen|Pair/ }).click();
  await expect(page.locator('mh-section[data-section-id="type:cameras"]')).toBeVisible();
}

/** Makes the device a wall tablet, as somebody does it. */
async function wallTablet(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Instellingen', exact: true }).click();
  await page.getByRole('button', { name: 'Instellen', exact: true }).click();
  await page.locator('mh-wall-panel').getByRole('switch', { name: 'Rustbeeld tonen' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Wandtablet' })).toBeHidden();
}

test('a flow shows the doorbell on a wall tablet, over the dashboard and on the rest screen; taking the right away closes it', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const errors = await watchCsp(page);
  await pair(page, 'Keukentablet');
  await wallTablet(page);
  const choices = await control('/wall-cameras') as { id: string; name: string }[];
  expect(choices.map((choice) => choice.name)).toEqual(['Achtertuin', 'Oprit', 'Schuur', 'Voordeur', 'Zijtuin']);
  const door = { do: 'camera', deviceId: 'doorbell-front', for: 30 };
  expect(await control('/wall', { name: 'Keukentablet', action: door })).toEqual({ ok: true });

  const card = page.locator('mh-wall-camera .card');
  await expect(card).toBeVisible();
  await expect(card.locator('.name')).toHaveText('Voordeur');
  await expect(card.getByText('Deurbel', { exact: true })).toBeVisible();
  await expect(card.getByText(/^Sluit over \d+ s$/)).toBeVisible();
  const picture = card.locator('mh-camera-view img.shown');
  await expect(picture).toHaveAttribute('src', /^api\/camera\/doorbell-front\/img-front/);
  expect(await picture.evaluate((node) => (node as HTMLImageElement).complete && (node as HTMLImageElement).naturalWidth > 0)).toBe(true);
  await page.waitForTimeout(300);
  if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/gebouwd-deurbel-dashboard.png` });

  await card.getByRole('button', { name: 'Langer bekijken (+30 s)' }).click();
  await card.getByRole('button', { name: 'Pakket' }).click();
  await expect(card.locator('mh-camera-view img.shown, mh-camera-view img.pending').first()).toHaveAttribute('src', /img-package/);
  await card.getByRole('button', { name: 'Sluiten' }).click();
  await expect(card).toBeHidden();

  // one on the mains is live: a fresh picture time and again, apart from those of the tiles, and closed none any more
  const live: string[] = [];
  page.on('request', (request) => { if (/fresh=1&priority=high/.test(request.url())) live.push(request.url()); });
  expect(await control('/wall', { name: 'Keukentablet', action: { ...door, deviceId: 'cam-driveway' } })).toEqual({ ok: true });
  await expect(card.locator('.name')).toHaveText('Oprit');
  await expect.poll(() => live.length, { timeout: 20_000 }).toBeGreaterThan(0);
  await card.getByRole('button', { name: 'Sluiten' }).click();
  await expect(card).toBeHidden();
  live.length = 0;
  await page.waitForTimeout(5000);
  expect(live).toEqual([]);

  // on the rest screen it stands in it, and a touch on it is its own
  await page.evaluate(() => (document.querySelector('mh-app') as unknown as { wall: { restNow(): void } }).wall.restNow());
  const rest = page.locator('mh-rest-screen');
  await expect(rest).toBeVisible();
  expect(await control('/wall', { name: 'all', action: door })).toEqual({ ok: true });
  const onRest = rest.locator('mh-wall-camera .card');
  await expect(onRest).toBeVisible();
  await expect(onRest.locator('mh-camera-view img.shown')).toHaveAttribute('src', /^api\/camera\/doorbell-front\/img-front/);
  await page.waitForTimeout(300);
  if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/gebouwd-deurbel-rustbeeld.png` });
  await onRest.getByRole('button', { name: 'Langer bekijken (+30 s)' }).click();
  await expect(rest).toBeVisible();

  // the right taken away: it goes at once, and no flow brings it back
  await control('/cameras', { name: 'Keukentablet', cameras: false });
  await expect(onRest).toBeHidden();
  expect(await control('/wall', { name: 'Keukentablet', action: door })).toEqual({ ok: false, why: 'no-camera-access' });
  await control('/cameras', { name: 'Keukentablet', cameras: true });
  expect(await control('/wall', { name: 'Keukentablet', action: { ...door, deviceId: 'lock-front' } })).toEqual({ ok: false, why: 'unknown-camera' });
  expect(await page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations)).toEqual([]);
  expect(errors).toEqual([]);
});

test('a camera in a pop-up opens its window over it, and its picture fills the whole screen, also where the browser has no full screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const errors = await watchCsp(page);
  await pair(page, 'Woonkamer');
  // the doorbell in a collapsed section, which opens over the page
  await page.evaluate(() => {
    const { controller } = document.querySelector('mh-app') as unknown as { controller: { edit(change: unknown): void } };
    const tile = { id: 'c-door', spec: { kind: 'camera', id: 'c-door', size: 'wide', deviceId: 'doorbell-front', imageId: 'img-package' }, size: 'wide', label: null, icon: null, source: 'device' };
    controller.edit({ type: 'add-section', dashboardId: 'overview', index: 0, section: { id: 'own:doors', kind: 'own', column: 'left', name: 'Aan de deur', icon: null, tiles: [tile], hero: null, folded: true } });
  });
  await page.locator('mh-dashboard mh-section[data-section-id="own:doors"] button.row').click();
  const popup = page.locator('mh-popup[open]');
  await expect(popup.locator('h2').first()).toHaveText('Aan de deur');
  const picture = popup.locator('mh-camera-tile img.shown');
  await expect(picture).toHaveAttribute('src', /^api\/camera\/doorbell-front\/img-package/);
  await popup.locator('mh-camera-tile .face').click();
  const view = page.locator('mh-device-panel mh-camera-view');
  await expect(view.locator('img.shown')).toHaveAttribute('src', /img-package/);

  // what covers the screen, whether nothing lies over its corners, and whether the picture is on the screen whole
  const onScreen = () => view.evaluate((host) => {
    const stage = host.shadowRoot!.querySelector('.stage')!;
    const [w, h] = [window.innerWidth, window.innerHeight];
    const covers = (document.fullscreenElement ? stage : host).getBoundingClientRect();
    const picture = stage.getBoundingClientRect();
    const corners = [[3, 3], [w - 3, 3], [3, h - 3], [w - 3, h - 3], [w / 2, h / 2]].map(([x, y]) => {
      let element = document.elementFromPoint(x!, y!);
      while (element && element !== host && element.shadowRoot) {
        const next: Element | null = element.shadowRoot.elementFromPoint(x!, y!);
        if (!next || next === element) break;
        element = next;
      }
      return element === host || element?.getRootNode() === host.shadowRoot;
    });
    return {
      covers: [covers.left, covers.top, covers.right - w, covers.bottom - h].every((edge) => Math.abs(edge) < 1),
      corners,
      whole: picture.width > w / 2 && picture.left > -1 && picture.top > -1 && picture.right < w + 1 && picture.bottom < h + 1,
    };
  });
  for (const native of [true, false]) {
    if (!native) await page.evaluate(() => { (Element.prototype as { requestFullscreen?: unknown }).requestFullscreen = undefined; });
    await view.getByRole('button', { name: 'Schermvullend' }).click();
    await expect(view).toHaveAttribute('fullscreen', '');
    expect(await page.evaluate(() => document.fullscreenElement !== null)).toBe(native);
    await expect.poll(onScreen).toEqual({ covers: true, corners: [true, true, true, true, true], whole: true });
    if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/gebouwd-pop-up-camera-${native ? 'scherm' : 'zonder'}.png` });
    await page.keyboard.press('Escape');
    await expect(view).not.toHaveAttribute('fullscreen', '');
    await expect(view).toBeVisible();
  }

  // going back: the window, and then the pop-up
  await page.goBack();
  await expect(page.locator('mh-device-panel mh-sheet[open]')).toHaveCount(0);
  await expect(popup).toHaveCount(1);
  await page.goBack();
  await expect(popup).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations)).toEqual([]);
  expect(errors).toEqual([]);
});

test('homey CSP excludes blob: while standalone build CSP allows blob:', () => {
  const homeyHtml = readFileSync('homey-app/public/index.html', 'utf8');
  expect(homeyHtml).toMatch(/img-src (?:&#39;|')self(?:&#39;|') data:;/);
  expect(homeyHtml).not.toContain('blob:');
  const distHtml = readFileSync('dist/index.html', 'utf8');
  expect(distHtml).toMatch(/img-src (?:&#39;|')self(?:&#39;|') data: blob:;/);
});
