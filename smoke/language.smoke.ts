import { expect, test, type Browser, type Page } from '@playwright/test';

// The texts in English are a file of their own: who reads English never sees Dutch first, and one that cannot be had breaks nothing.

const ENGLISH = /\/assets\/english-[^/]+\.js$/;

/** Every text of its first moments that is on the page, in each frame it draws. */
async function open(browser: Browser, locale: string, before?: (page: Page) => Promise<unknown>) {
  const context = await browser.newContext({ locale });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const seen = new Set<string>();
    (window as unknown as { seen: Set<string> }).seen = seen;
    const look = (): void => { const title = document.querySelector('mh-app')?.shadowRoot?.querySelector('mh-connect-screen')?.shadowRoot?.textContent; if (title) seen.add(/[Vv]erbind/.test(title) ? 'nl' : 'en'); requestAnimationFrame(look); };
    requestAnimationFrame(look);
  });
  await before?.(page);
  await page.goto('/');
  return { context, page, errors, seen: () => page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]) };
}
const example = (page: Page) => page.getByRole('button', { name: /in een camper|camper van/i }).first().click();

test('a browser in English is in English from the first moment', async ({ browser }) => {
  const { context, page, seen, errors } = await open(browser, 'en-GB', (page) => page.route(ENGLISH, async (route) => { await new Promise((done) => setTimeout(done, 400)); await route.continue(); }));
  await expect(page.getByRole('button', { name: /camper van/i }).first()).toBeVisible();
  expect(await seen()).toEqual(['en']);
  expect(errors).toEqual([]);
  await context.close();
});

test('a language that cannot be fetched leaves the dashboard as it is, and comes when it can', async ({ browser }) => {
  let blocked = true;
  const { context, page } = await open(browser, 'nl-NL', (page) => page.route(ENGLISH, (route) => (blocked ? route.abort() : route.continue())));
  await example(page);
  await page.getByRole('button', { name: 'Instellingen', exact: true }).click();
  await page.getByRole('radio', { name: 'English' }).click();
  await expect(page.getByText('De teksten in die taal zijn niet opgehaald.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Instellingen', exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Automatisch', exact: true })).toBeChecked();
  blocked = false;
  await page.getByRole('radio', { name: 'English' }).click();
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible();
  await context.close();
});

test('without those texts a browser in English still gets the dashboard, in Dutch', async ({ browser }) => {
  const { context, page, errors } = await open(browser, 'en-GB', (page) => page.route(ENGLISH, (route) => route.abort()));
  await example(page);
  await expect(page.locator('mh-light-tile').first()).toBeVisible();
  expect(errors).toEqual([]);
  await context.close();
});

test('who chose English in a browser in Dutch is in English from the first moment, and the other way round without that file', async ({ browser }) => {
  const chose = (page: Page, language: string) => page.addInitScript((one) => {
    localStorage.setItem('dashboard.config', JSON.stringify({ version: 3, theme: { seed: '#3b6939', mode: 'light', density: 'comfortable' }, language: one, connection: { homeyId: null, localAddress: null, apiKey: '' }, layouts: {}, sectionSeeds: {}, startBoard: null }));
  }, language);
  const slow = (page: Page) => page.route(ENGLISH, async (route) => { await new Promise((done) => setTimeout(done, 400)); await route.continue(); });
  const english = await open(browser, 'nl-NL', async (page) => { await chose(page, 'en'); await slow(page); });
  await expect(english.page.getByRole('button', { name: /camper van/i }).first()).toBeVisible();
  expect(await english.seen()).toEqual(['en']);
  await english.context.close();
  const asked: string[] = [];
  const dutch = await open(browser, 'en-GB', async (page) => { await chose(page, 'nl'); page.on('request', (request) => { if (ENGLISH.test(request.url())) asked.push(request.url()); }); });
  await expect(dutch.page.getByRole('button', { name: /in een camper/i }).first()).toBeVisible();
  expect([await dutch.seen(), asked]).toEqual([['nl'], []]);
  await dutch.context.close();
});
