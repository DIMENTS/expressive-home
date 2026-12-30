import { expect, test, type Browser, type Page } from '@playwright/test';
import { addTexts, everyTileWide, IN_CAMPER, IN_HOUSE, sticksOut, textsOutside } from './fits';

// No text of the dashboard sticks out of the block it belongs to, on wide windows and tablets,
// and on phones.

type Store = { apply(event: unknown): void; getDevices(): { id: string; capabilities: Record<string, { id: string; baseId: string; type: string; min: number | null }> }[] };
const state = (page: Page, kind: string) => page.evaluate((what) => {
  const { store } = document.querySelector('mh-app') as unknown as { store: Store };
  const set = (deviceId: string, capabilityId: string, value: unknown) => store.apply({ type: 'capability', deviceId, capabilityId, value, at: null });
  for (const device of store.getDevices()) {
    for (const cap of Object.values(device.capabilities)) {
      if (cap.baseId === 'ac_input_source') set(device.id, cap.id, what === 'large' ? 'none' : what);
      if (what === 'large' && cap.type === 'number' && /measure|meter/.test(cap.baseId) && cap.min !== 0) set(device.id, cap.id, 12_345.6);
    }
  }
}, kind);

for (const density of ['comfortable', 'compact'] as const) {
  // on a phone roomy and compact are the same
  for (const width of [1920, 1440, 1280, 1180, 1024, 900, 820, 768, 700, ...(density === 'comfortable' ? [599, 430, 412, 390, 375, 360, 320] : [])]) {
    test(`every text stays in its block: ${width} wide, ${density}`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height: 900 }, locale: 'nl-NL' });
      const page = await context.newPage();
      await page.addInitScript((d) => localStorage.setItem('dashboard.config', JSON.stringify({ version: 3, theme: { seed: '#3b6939', mode: 'light', density: d } })), density);
      await page.goto('/');
      await page.getByRole('button', { name: /in een camper/i }).first().click();
      await expect(page.locator('mh-light-tile')).toHaveCount(8);
      for (const kind of ['none', 'inverting', 'grid', 'large']) {
        await state(page, kind);
        await page.waitForTimeout(150);
        expect([kind, await sticksOut(page)]).toEqual([kind, []]);
      }
      await context.close();
    });
  }
}

for (const width of [390, 320]) {
  test(`every text stays in its block with every tile wide on a phone: ${width} wide`, async ({ browser }) => {
    for (const home of [/voorbeeldhuis/i, /in een camper/i]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, locale: 'nl-NL' });
      const page = await context.newPage();
      await page.goto('/');
      await page.getByRole('button', { name: home }).first().click();
      await expect(page.locator('mh-nav-bar nav')).toBeVisible();
      await page.waitForTimeout(600);
      await everyTileWide(page);
      for (const kind of ['none', 'inverting', 'grid', 'large']) {
        await state(page, kind);
        await page.waitForTimeout(150);
        expect([String(home), kind, await sticksOut(page)]).toEqual([String(home), kind, []]);
      }
      await context.close();
    }
  });
}

test('an own hero whose value is a text stays in its block too', async ({ browser }) => {
  for (const width of [1440, 1180, 820, 390, 360, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, locale: 'nl-NL' });
    const page = await context.newPage();
    await page.goto('/');
    await page.getByRole('button', { name: /in een camper/i }).first().click();
    await expect(page.locator('mh-light-tile')).toHaveCount(8);
    await page.evaluate(() => {
      const walk = (root: ParentNode): Element | null => { for (const e of root.querySelectorAll('*')) { if (e.localName === 'mh-hero') return e; const inside = e.shadowRoot && walk(e.shadowRoot); if (inside) return inside; } return null; };
      const text = { deviceId: 'device-23', capabilityId: 'ac_input_source' };
      (walk(document) as unknown as { hero: unknown }).hero = { kind: 'own', deviceIds: ['device-23'], primary: text, timeToGo: null, line: text, name: 'Stroom', stats: [1, 2, 3, 4].map(() => ({ role: 'value', ref: text })) };
    });
    for (const kind of ['none', 'inverting']) {
      await state(page, kind);
      await page.waitForTimeout(150);
      expect([width, kind, await sticksOut(page)]).toEqual([width, kind, []]);
    }
    await context.close();
  }
});

/** Words of the hero that are broken in the middle, and labels that are cut off. */
const brokenInHero = (page: Page) => page.evaluate(() => {
  const found: string[] = [];
  const walk = (root: ParentNode): void => {
    for (const element of root.querySelectorAll<HTMLElement>('*')) {
      if (element.shadowRoot) walk(element.shadowRoot);
      if (!element.matches('.stat b, .stat span')) continue;
      if (element.scrollHeight > element.clientHeight + 1) found.push(`cut off: ${element.textContent!.trim()}`);
      for (const node of element.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE) continue;
        for (const word of node.textContent!.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          if (new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1) found.push(`broken: ${word[0]}`);
        }
      }
    }
  };
  walk(document);
  return found;
});

for (const locale of ['nl-NL', 'en-GB']) {
  test(`no word of the hero is broken or cut off on a phone: ${locale}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 430, height: 900 }, locale });
    const page = await context.newPage();
    await page.goto('/');
    await page.getByRole('button', { name: /in een camper|camper van/i }).first().click();
    await expect(page.locator('mh-light-tile')).toHaveCount(8);
    for (const width of [599, 520, 480, 430, 412, 404, 393, 390, 375, 360, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(150);
      expect([width, await brokenInHero(page)]).toEqual([width, []]);
    }
    await context.close();
  });
}

test('titles, a hero and a note with values in them stay in their block, however large the values are', async ({ browser }) => {
  for (const [home, names] of [[/voorbeeldhuis/i, IN_HOUSE], [/in een camper/i, IN_CAMPER]] as const) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'nl-NL' });
    const page = await context.newPage();
    await page.goto('/');
    await page.getByRole('button', { name: home }).first().click();
    await addTexts(page, names);
    await expect(page.locator('mh-dashboard mh-widget-tile .text')).toContainText('°C');
    for (const width of [1440, 1024, 820, 599, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      for (const kind of ['inverting', 'large']) {
        await state(page, kind);
        await page.waitForTimeout(150);
        const { found, texts } = await textsOutside(page);
        expect([width, kind, found, texts > 6, await sticksOut(page)]).toEqual([width, kind, [], true, []]);
      }
    }
    await context.close();
  }
});

/** The example house on a laptop. */
async function exampleHouse(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'nl-NL', reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis/i }).first().click();
  await expect(page.locator('mh-dashboard mh-hero').first()).toBeVisible();
  return page;
}

test('beside the window about her photo the name of a room stays whole on her card, on every tablet and laptop', async ({ browser }) => {
  const page = await exampleHouse(browser);
  await page.evaluate(() => { (document.querySelector('mh-app') as unknown as { openRoomPhoto(id: string): void }).openRoomPhoto('living'); });
  await expect(page.locator('mh-backdrop-panel mh-sheet')).toBeVisible();
  await expect(page.locator('mh-rooms[beside] mh-room-card').first()).toBeVisible();
  for (const width of [620, 700, 768, 820, 850, 900, 1024, 1180, 1280, 1366, 1440, 1600]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.waitForTimeout(150);
    const names = await page.locator('mh-rooms mh-room-card b').evaluateAll((all) => all.map((name) => {
      const range = document.createRange();
      range.selectNodeContents(name);
      return [name.textContent, new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size] as const;
    }));
    expect([width, names.length > 3, names.filter(([, lines]) => lines !== 1)]).toEqual([width, true, []]);
  }
  await page.context().close();
});

/** Lists one column wide and one of two, over the lines that were just put on them. */
async function narrowLists(browser: Browser): Promise<Page> {
  const page = await exampleHouse(browser);
  await page.evaluate(() => {
    const { controller } = document.querySelector('mh-app') as unknown as { controller: { edit(change: unknown): boolean; openBoard(id: string): void } };
    const [food, jobs] = ['a'.repeat(32), 'b'.repeat(32)];
    const list = (id: string, title: string, store: string, size: string, more = {}) => ({ id, spec: { kind: 'widget', id, size, widget: 'list', settings: { title, store }, ...more }, size, label: null, icon: null, source: 'device', ...more });
    const tiles = [list('food', 'Boodschappen', food, 'single'), list('food-low', 'Boodschappen', food, 'single', { rows: 2 }), list('jobs', 'Klusjes', jobs, 'single'), list('food-wide', 'Boodschappen', food, 'wide')];
    controller.edit({ type: 'add-dashboard', dashboard: { id: 'lists', name: 'Lijstjes', icon: null, sections: [{ id: 'own:lists', kind: 'own', column: 'left', name: 'Keuken', icon: null, tiles, hero: null }] } });
    controller.openBoard('lists');
  });
  for (const [at, title, texts] of [[3, 'Boodschappen', ['Kaas', 'Boter', 'Tomaten', 'Rijst', 'Appels', 'Brood', 'Melk']], [2, 'Klusjes', ['Lamp', 'Planten water geven in de hele serre']]] as const) {
    const face = page.locator('mh-list-face').nth(at);
    const field = face.getByRole('combobox', { name: `Toevoegen aan ${title}` });
    for (const text of texts) {
      await field.fill(text);
      await field.press('Enter');
      await expect(face.getByRole('checkbox', { name: text })).toBeVisible();
    }
  }
  // as if another device had put them there just now
  await page.locator('mh-list-face').evaluateAll((faces) => { for (const face of faces as unknown as { view: { open: object[] }; requestUpdate(): void }[]) { face.view = { ...face.view, open: face.view.open.map((line) => ({ ...line, own: false })) }; face.requestUpdate(); } });
  return page;
}

/** What there is to see of every list: its head, how many lines, and of each of those what is wrong with it. */
const listsNow = (page: Page) => page.locator('mh-list-face').evaluateAll((faces) => faces.map((face) => {
  const all = (selector: string, within: ParentNode = face.shadowRoot!) => [...within.querySelectorAll<HTMLElement>(selector)];
  const box = (element: HTMLElement) => element.getBoundingClientRect();
  const middle = (element: HTMLElement) => box(element).top + element.offsetHeight / 2;
  const [name, count, plus, dots] = ['.name', '.count', '.plus', '.head .dots'].map((selector) => all(selector)[0]!) as [HTMLElement, HTMLElement, HTMLElement | undefined, HTMLElement];
  const lines = all('.open .item').filter((line) => box(line).bottom <= box(face as HTMLElement).bottom + 1);
  const marked = (line: HTMLElement) => all('.badge', line).filter((mark) => box(mark).top >= box(line).top && box(mark).bottom <= box(line).bottom);
  return {
    title: name.scrollWidth <= name.clientWidth && count.scrollWidth <= count.clientWidth ? 'whole' : 'cut short',
    buttons: !plus ? 'dots' : Math.abs(middle(plus) - middle(dots)) > 1 ? 'on two lines' : box(plus).top >= box(count).bottom ? 'under' : box(plus).left >= box(count).right ? 'beside' : 'over the title',
    lines: lines.length,
    marks: lines.flatMap(marked).length,
    wrong: lines.flatMap((line) => {
      const [text, menu, [mark]] = [all('.text', line)[0]!, all('.dots', line)[0]!, marked(line)];
      return [
        ...(text.clientWidth < 24 ? [`nothing to be read of ${text.textContent}`] : []),
        ...(mark && text.scrollWidth > text.clientWidth ? [`${text.textContent} is cut short for its mark`] : []),
        ...(mark && box(mark).right > box(menu).left + 1 ? [`the mark of ${text.textContent} lies over its menu`] : []),
      ];
    }),
  };
}));

test('a list one column wide keeps what it says: its buttons go under the title only where that does not fit beside them, the mark of a new line goes where there is no room for it, and with the least height there is still a line', async ({ browser }) => {
  const page = await narrowLists(browser);
  const wall = { on: true, after: 5, night: { on: false, from: '22:30', to: '07:30' }, lowBattery: true, screen: { rest: 'none', night: 'none', off: false, motion: false, offTried: null }, kiosk: false, hubs: {} };
  for (const on of [false, true]) {
    await page.evaluate((wall) => { (document.querySelector('mh-app') as unknown as { controller: { setWall(wall: unknown): void } }).controller.setWall(wall); }, { ...wall, on });
    // the columns are widest at 740, and narrowest at 1280 and 800
    for (const [width, height, food, jobs] of [[600, 1024, 'under', 'beside'], [740, 1100, 'beside', 'beside'], [800, 1280, 'under', 'under'], [1024, 600, 'under', 'beside'], [1280, 800, 'under', 'under'], [1440, 900, 'under', 'under'], [1920, 1080, 'under', 'beside']] as const) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(300);
      const lists = await listsNow(page);
      const here = `${on ? 'wall' : 'laptop'}, ${width} wide`;
      expect([here, lists.map(({ wrong }) => wrong)]).toEqual([here, [[], [], [], []]]);
      expect([here, lists.map(({ lines }) => lines > 0)]).toEqual([here, [true, true, true, true]]);
      // with room for it every new line has its mark
      expect([here, lists[3]!.marks]).toEqual([here, 7]);
      if (on) expect([here, lists.map(({ title, buttons }) => `${title}, ${buttons}`)]).toEqual([here, [`whole, ${food}`, `whole, ${food}`, `whole, ${jobs}`, 'whole, beside']]);
    }
  }
  await page.context().close();
});

test('what can be done with a file stays one group in its window, also with a file that was thrown away', async ({ browser }) => {
  for (const [locale, home, words] of [
    ['nl-NL', /voorbeeldhuis/i, { theme: 'Thema', files: 'Bestanden', all: /^Alles/, away: 'Weggooien', gone: /^Net weggegooid/, back: 'Terugzetten' }],
    ['en-GB', /example house/i, { theme: 'Theme', files: 'Files', all: /^All/, away: 'Delete', gone: /^Just deleted/, back: 'Put back' }],
  ] as const) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto('/');
    await page.getByRole('button', { name: home }).first().click();
    await page.getByRole('button', { name: words.theme, exact: true }).first().click();
    await page.locator('mh-theme-panel').getByRole('button', { name: words.files, exact: true }).click();
    const files = page.locator('mh-files-panel');
    await files.locator('mh-files-adding input[type=file]').setInputFiles('docs/images/rest.png');
    const card = files.locator('.card').first();
    const group = page.locator('mh-file-page .does');
    /** On every line of the group: whether it goes from the one side of the page to the other. */
    const lines = async (): Promise<boolean[]> => group.evaluate((all) => {
      const page = (all.getRootNode() as ShadowRoot).host.getBoundingClientRect();
      const rows = new Map<number, DOMRect[]>();
      for (const button of all.children) { const box = button.getBoundingClientRect(); rows.set(Math.round(box.top), [...(rows.get(Math.round(box.top)) ?? []), box]); }
      return [...rows.values()].map((row) => Math.abs(Math.min(...row.map(({ left }) => left)) - page.left) < 1 && Math.abs(Math.max(...row.map(({ right }) => right)) - page.right) < 1);
    });
    const tidy = async (what: string): Promise<void> => {
      for (const width of [1440, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(150);
        const found = await lines();
        expect([locale, what, width, found.length > 0, found.filter((whole) => !whole)]).toEqual([locale, what, width, true, []]);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    };
    await card.click();
    await tidy('kept');
    await group.getByRole('button', { name: words.away }).click();
    await page.locator('mh-file-page .question').getByRole('button', { name: words.away }).click();
    await files.getByRole('button', { name: words.gone }).click();
    await card.click();
    await expect(group.getByRole('button', { name: words.back })).toBeVisible();
    await tidy('thrown away');
    await context.close();
  }
});
