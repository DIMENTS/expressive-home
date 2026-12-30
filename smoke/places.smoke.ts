import { expect, test, type BrowserContextOptions } from '@playwright/test';
import { tipSeen } from './touch';

// A price of energy: with enough decimals by itself, and with as many as somebody chooses, on the tile and in the window of
// the device. The example house has no price, so the test gives it a device that tells one.

const WIDE: BrowserContextOptions = { viewport: { width: 1280, height: 900 }, locale: 'nl-NL', timezoneId: 'Europe/Amsterdam', baseURL: 'http://localhost:5276/' };

for (const [kind, options] of [['laptop', WIDE], ['phone', { ...WIDE, viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, hasTouch: true }]] as const) {
  test(`a price says enough, and its decimals can be chosen, on a ${kind}`, async ({ browser }, info) => {
    const context = await browser.newContext({ ...options, deviceScaleFactor: 2 });
    context.setDefaultTimeout(10_000);
    await tipSeen(context);
    const page = await context.newPage();
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    await page.goto('/');
    await page.getByRole('button', { name: /voorbeeldhuis/i }).click();
    await page.locator('mh-dashboard').waitFor();
    await page.evaluate(() => {
      type Cap = Record<string, unknown>;
      type App = HTMLElement & { store: { getDevices(): { capabilities: Record<string, Cap> }[]; apply(event: unknown): void }; controller: { edit(edit: unknown): void } };
      const app = document.querySelector('mh-app') as unknown as App;
      const like = app.store.getDevices().find((one) => one.capabilities['measure_temperature'])!;
      const price = (id: string, title: string, value: number): Cap => ({ ...like.capabilities['measure_temperature'], id, baseId: 'measure_price', title, units: '€/kWh', decimals: null, min: null, max: null, value });
      app.store.apply({ type: 'device', device: { ...like, id: 'contract', name: 'Stroomprijs', deviceClass: 'sensor', capabilityOrder: ['measure_price', 'measure_price.next'],
        capabilities: { 'measure_price': price('measure_price', 'Prijs nu', 0.2346), 'measure_price.next': price('measure_price.next', 'Komend uur', 0.2) } } });
      const tile = (id: string, spec: Cap): Cap => ({ id, source: 'device', size: spec['size'], label: null, icon: null, spec: { id, deviceId: 'contract', ...spec } });
      app.controller.edit({ type: 'add-section', dashboardId: 'overview', index: 0, section: { id: 'own:price', kind: 'own', column: 'left', name: 'Energie', icon: 'bolt', hero: null, tiles: [
        tile('p-now', { kind: 'sensor', size: 'single', capabilityId: 'measure_price', showCapabilityTitle: false }),
        tile('p-both', { kind: 'multi', size: 'wide', capabilityIds: ['measure_price', 'measure_price.next'] }),
      ] } });
    });
    const tile = page.locator('mh-sensor-tile').filter({ hasText: 'Stroomprijs' }).first();
    const both = page.locator('mh-multi-tile').filter({ hasText: 'Stroomprijs' }).first();
    await expect(tile.locator('.value')).toContainText('0,235');
    await expect(both).toContainText('0,200');
    await tile.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`${kind}-1.png`) });

    // what is told stays inside the tile, with room beside it
    const inside = () => tile.evaluate((element) => {
      const [box, value] = [element.shadowRoot!.querySelector('.head')!.getBoundingClientRect(), element.shadowRoot!.querySelector('.value')!];
      const range = document.createRange();
      range.selectNodeContents(value);
      return range.getBoundingClientRect().right - box.right;
    });
    expect(await inside()).toBeLessThanOrEqual(1);

    if (kind === 'phone') {
      // arranging is for a wider screen: here the choice comes from there
      await page.evaluate(() => (document.querySelector('mh-app') as unknown as { controller: { edit(edit: unknown): void } }).controller.edit({ type: 'set-places', ref: { deviceId: 'contract', capabilityId: 'measure_price' }, places: 4 }));
    } else {
      await page.locator('mh-rail').getByRole('button', { name: 'Bewerken' }).click();
      await page.getByRole('button', { name: 'Stroomprijs, menu openen' }).first().click();
      await page.getByRole('menuitem', { name: 'Tegel instellen…' }).click();
      const places = page.locator('mh-tile-panel').getByRole('radiogroup', { name: /Cijfers achter de komma/ });
      await places.scrollIntoViewIfNeeded();
      await expect(places.getByRole('radio', { name: 'Automatisch' })).toBeChecked();
      // every choice is inside the row
      expect(await places.evaluate((group) => Math.max(...[...group.querySelectorAll('.option')].map((one) => one.getBoundingClientRect().right)) - group.getBoundingClientRect().right)).toBeLessThanOrEqual(1);
      await places.getByRole('radio', { name: '4' }).click();
      await expect(places.getByRole('radio', { name: '4' })).toBeChecked();
    }
    await expect(tile.locator('.value')).toContainText('0,2346');
    await expect(both).toContainText('0,2346');
    // the number is on one line, or it reads as another one
    expect(await both.locator('b').first().evaluate((value) => {
      const range = document.createRange();
      range.selectNodeContents([...value.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== '')!);
      return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
    })).toBe(1);
    expect(await inside()).toBeLessThanOrEqual(1);
    await page.waitForTimeout(600);
    await page.screenshot({ path: info.outputPath(`${kind}-2.png`) });
    expect(problems).toEqual([]);
    await context.close();
  });
}
