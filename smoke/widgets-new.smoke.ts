import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';

// The widgets that read Homey itself, in the example house: Moods, Logic, Care, Who's home, Timeline and Chart.

async function house(browser: Browser, density: 'comfortable' | 'compact' = 'comfortable', viewport = { width: 1440, height: 1000 }) {
  const context = await browser.newContext({ viewport, locale: 'nl-NL', timezoneId: 'Europe/Amsterdam', baseURL: 'http://localhost:5276/' });
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`error: ${error.message}`));
  await page.addInitScript((stored) => {
    (window as unknown as { violations: string[] }).violations = [];
    document.addEventListener('securitypolicyviolation', (event) => (window as unknown as { violations: string[] }).violations.push(`${event.violatedDirective} ${event.blockedURI}`));
    if (stored) localStorage.setItem('dashboard.config', stored);
  }, density === 'compact' ? JSON.stringify({ version: 3, connection: { homeyId: null, localAddress: null, apiKey: null }, theme: { seed: '#3b6939', mode: 'light', density }, sectionSeeds: {}, language: 'nl', layouts: {}, startBoard: null }) : null);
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

type Widget = { id: string; size: 'single' | 'wide'; widget: string; settings: Record<string, unknown> };

/** Widgets put in the first section, as "Add tile" does. */
async function add(page: Page, widgets: Widget[]): Promise<void> {
  await page.evaluate((widgets) => {
    type Block = { type: string; section: { id: string } };
    const { controller } = document.querySelector('mh-app') as unknown as { controller: { getState(): { boardId: string; board: { left: Block[]; right: Block[] } }; edit(change: unknown): void; setEditing(on: boolean): void } };
    const { board, boardId } = controller.getState();
    const first = [...board.left, ...board.right].find((block) => block.type === 'section')!;
    controller.setEditing(true);
    controller.edit({ type: 'add-tiles', dashboardId: boardId, sectionId: first.section.id,
      tiles: widgets.map(({ id, size, widget, settings }) => ({ id, size, label: null, icon: null, source: 'device', spec: { kind: 'widget', id, size, widget, settings } })) });
    controller.setEditing(false);
  }, widgets);
}

test('Logic: "More +N" is a cell like the others, and opens the window with all of them', async ({ browser }) => {
  const { page, clean } = await house(browser);
  await add(page, [{ id: 'l-more', size: 'wide', widget: 'logic', settings: { variables: 'var-holiday,var-guests,var-washes,var-target', adjust: false } }]);
  const face = page.locator('mh-logic-face');
  await expect(face.locator('.cell:not(.more)')).toHaveCount(2);
  const look = (selector: string) => face.locator(selector).first().evaluate((node) => {
    const style = getComputedStyle(node);
    const box = node.getBoundingClientRect();
    return { background: style.backgroundColor, radius: style.borderRadius, padding: style.padding, height: Math.round(box.height) };
  });
  expect(await look('button.more')).toEqual(await look('.cell:not(.more)'));
  await face.getByRole('button', { name: 'Alle 4 variabelen' }).click();
  await expect(page.locator('mh-logic-panel .row')).toHaveCount(4);
  await clean();
});

/** The height of the lowest plain tile of the first section, and of every widget of a kind in it. */
async function heights(page: Page, widget: string): Promise<{ plain: number; widgets: Record<string, number> }> {
  return page.evaluate((widget) => {
    const find = (root: ParentNode, name: string): Element | null => {
      for (const element of root.querySelectorAll('*')) {
        if (element.localName === name) return element;
        const got = element.shadowRoot ? find(element.shadowRoot, name) : null;
        if (got) return got;
      }
      return null;
    };
    const section = find(document, 'mh-section')!;
    const tiles: Element[] = [];
    const walk = (root: ParentNode) => { for (const element of root.querySelectorAll('*')) { if (/^mh-.*-tile$/.test(element.localName)) tiles.push(element); else if (element.shadowRoot) walk(element.shadowRoot); } };
    walk(section.shadowRoot ?? section);
    const height = (element: Element) => Math.round(element.getBoundingClientRect().height);
    const plain = tiles.filter((tile) => tile.localName !== 'mh-widget-tile' && !tile.hasAttribute('wide'));
    const widgets = Object.fromEntries(tiles.filter((tile) => (tile as unknown as { spec: { widget?: string } }).spec.widget === widget)
      .map((tile) => [(tile as unknown as { spec: { id: string } }).spec.id, height(tile)]));
    return { plain: Math.min(...plain.map(height)), widgets };
  }, widget);
}

for (const density of ['comfortable', 'compact'] as const) {
  test(`Logic only to look at is no taller than a tile, ${density}`, async ({ browser }) => {
    const { page, clean } = await house(browser, density);
    await expect(page.locator('html')).toHaveAttribute('data-density', density);
    const before = await heights(page, 'logic');
    await add(page, [
      { id: 'one', size: 'single', widget: 'logic', settings: { variables: 'var-target' } },
      { id: 'two', size: 'single', widget: 'logic', settings: { variables: 'var-holiday,var-washes' } },
      { id: 'more', size: 'single', widget: 'logic', settings: { variables: 'var-holiday,var-washes,var-guests' } },
      { id: 'cells', size: 'wide', widget: 'logic', settings: { variables: 'var-holiday,var-washes,var-status' } },
      { id: 'cells-more', size: 'wide', widget: 'logic', settings: { variables: 'var-holiday,var-washes,var-status,var-target' } },
    ]);
    await expect(page.locator('mh-logic-face .one, mh-logic-face .rows, mh-logic-face .cells')).toHaveCount(5);
    const after = await heights(page, 'logic');
    // none makes its row taller than a tile of a lamp
    expect(Object.keys(after.widgets)).toHaveLength(5);
    expect(Object.entries(after.widgets).filter(([, height]) => height > before.plain)).toEqual([]);
    await clean();
  });
}

for (const density of ['comfortable', 'compact'] as const) {
  test(`Timeline narrow and wide is no taller than a tile, ${density}`, async ({ browser }) => {
    const { page, clean } = await house(browser, density);
    await expect(page.locator('html')).toHaveAttribute('data-density', density);
    const before = await heights(page, 'timeline');
    await add(page, [
      { id: 'narrow', size: 'single', widget: 'timeline', settings: {} },
      { id: 'from', size: 'single', widget: 'timeline', settings: { from: 'homey:app:com.example.weather' } },
      // wide, when and from whom stand beside the text
      { id: 'wide', size: 'wide', widget: 'timeline', settings: {} },
      // compact there is no second row
      ...(density === 'compact' ? [{ id: 'wide-more', size: 'wide' as const, widget: 'timeline', settings: { more: true } }] : []),
    ]);
    await expect(page.locator('mh-timeline-face .item')).toHaveCount(density === 'compact' ? 4 : 4);
    const after = await heights(page, 'timeline');
    expect(Object.keys(after.widgets)).toHaveLength(density === 'compact' ? 4 : 3);
    expect(Object.entries(after.widgets).filter(([, height]) => height > before.plain)).toEqual([]);
    await clean();
  });
}

test('Timeline: a tap opens the window with today and earlier, and the text is plain', async ({ browser }) => {
  const { page, clean } = await house(browser);
  await add(page, [{ id: 'tl', size: 'wide', widget: 'timeline', settings: { more: true } }]);
  const face = page.locator('mh-timeline-face');
  await expect(face.locator('.item')).toHaveCount(5);
  await expect(face.locator('.item .text').first()).toHaveText('De wasmachine is klaar');
  await page.locator('mh-widget-tile').filter({ has: face }).locator('button.face').click();
  const panel = page.locator('mh-timeline-panel');
  await expect(panel.locator('h3')).toHaveText(['Vandaag', 'Eerder']);
  await expect(panel.locator('.item')).toHaveCount(6);
  await page.keyboard.press('Escape');
  await expect(panel.locator('.item')).toHaveCount(0);
  await clean();
});

const HELD = 950;
/** A press held so long on what is found, as a finger would. */
async function press(page: Page, target: Locator, ms: number): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  // a press that stops the scrolling begins nothing
  await page.waitForTimeout(300);
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

test('Moods: a tap sets a mood; one that locks the door asks on a tap, and is set when held', async ({ browser }) => {
  const { page, clean } = await house(browser);
  await add(page, [{ id: 'm-living', size: 'wide', widget: 'mood', settings: { zone: 'living' } }, { id: 'm-hall', size: 'single', widget: 'mood', settings: { zone: 'hall' } }]);
  await page.getByRole('button', { name: 'Mood Avond, Woonkamer', exact: true }).click();
  await expect(page.locator('mh-mood-face [role="status"]').filter({ hasText: 'Avond is gezet.' })).toHaveCount(1);
  const night = page.getByRole('button', { name: 'Mood Nacht, Hal, houd vast of tik om te bevestigen', exact: true });
  await night.click();
  const question = page.locator('mh-dialog.confirm[open]');
  await expect(question).toHaveAttribute('heading', 'Nacht zetten?');
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(page.locator('mh-mood-face [role="status"]').filter({ hasText: 'Nacht is gezet.' })).toHaveCount(0);
  await page.waitForTimeout(2_100);
  await press(page, night, HELD);
  await expect(page.locator('mh-mood-face [role="status"]').filter({ hasText: 'Nacht is gezet.' })).toHaveCount(1);
  await clean();
});

/** A tap of a finger at the middle of what is seen, whatever lies on top there. */
async function tapMiddle(page: Page, target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

/** Every control with a touch area that would not stand around the control itself: its classes, where it is. */
const loose = (page: Page): Promise<string[]> => page.evaluate(() => {
  const found: string[] = [];
  const walk = (root: Document | ShadowRoot, where: string): void => {
    for (const element of root.querySelectorAll('*')) {
      if (element.classList.contains('hit') && getComputedStyle(element).position === 'static') found.push(`${where} ${element.className}`);
      if (element.shadowRoot) walk(element.shadowRoot, element.localName);
    }
  };
  walk(document, 'page');
  return found;
});

test('the touch area of "+N" and of a pencil takes no tap of what stands beside it, on the tile and in the window', async ({ browser }) => {
  const { page, clean } = await house(browser);
  await add(page, [
    { id: 'm-narrow', size: 'single', widget: 'mood', settings: { zone: 'living' } },
    { id: 'l-both', size: 'single', widget: 'logic', settings: { variables: 'var-holiday,var-washes', adjust: true } },
  ]);
  // a narrow moods tile with "+N": its first pill sets that mood
  const narrow = page.locator('mh-widget-tile').filter({ has: page.locator('mh-mood-face') });
  await expect(narrow.locator('button.plus:not(.spare)')).toHaveCount(1);
  await tapMiddle(page, narrow.getByRole('button', { name: 'Mood Avond, Woonkamer', exact: true }));
  await expect(page.locator('mh-mood-face [role="status"]').filter({ hasText: 'Avond is gezet.' })).toHaveCount(1);
  await expect(page.locator('mh-mood-panel mh-sheet[open]')).toHaveCount(0);
  // a switch beside a pencil switches, and asks no number
  const holiday = page.getByRole('switch', { name: 'Vakantiestand' });
  await tapMiddle(page, holiday);
  await expect(holiday).toBeChecked();
  await expect(page.locator('mh-number-dialog[open]')).toHaveCount(0);
  // in the window with all of them the close button closes it
  await add(page, [{ id: 'l-all', size: 'wide', widget: 'logic', settings: { variables: 'var-holiday,var-guests,var-washes,var-target', adjust: true } }]);
  await page.getByRole('button', { name: 'Alle 4 variabelen' }).click();
  const sheet = page.locator('mh-logic-panel mh-sheet[open]');
  await expect(sheet).toHaveCount(1);
  await tapMiddle(page, sheet.getByRole('button', { name: 'Sluiten' }));
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('mh-number-dialog[open]')).toHaveCount(0);
  // anywhere on the page, and while arranging: a touch area stands around its own control
  expect(await loose(page), 'on the dashboard').toEqual([]);
  await page.getByRole('button', { name: 'Bewerken', exact: true }).click();
  await expect(page.locator('mh-widget-tile [data-grip]').first()).toBeVisible();
  expect(await loose(page), 'while arranging').toEqual([]);
  await clean();
});

test('Logic: only with changing on is a variable changed from the dashboard', async ({ browser }) => {
  const { page, clean } = await house(browser);
  await add(page, [
    { id: 'l-look', size: 'single', widget: 'logic', settings: { variables: 'var-guests', adjust: false } },
    { id: 'l-change', size: 'single', widget: 'logic', settings: { variables: 'var-holiday', adjust: true } },
  ]);
  await expect(page.locator('mh-logic-face mh-switch')).toHaveCount(1);
  const holiday = page.getByRole('switch', { name: 'Vakantiestand' });
  await expect(holiday).not.toBeChecked();
  await holiday.click();
  await expect(holiday).toBeChecked();
  await clean();
});

test('Maintenance: on a narrow tile why stands under the number, inside the tile, on a laptop and on a phone', async ({ browser }) => {
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const { page, clean } = await house(browser, 'comfortable', viewport);
    await add(page, [{ id: 'care', size: 'single', widget: 'care', settings: {} }]);
    const face = page.locator('mh-widget-tile button.face.care');
    const box = async (locator: Locator) => (await locator.boundingBox())!;
    const [count, why, whole] = [await box(face.locator('.count')), await box(face.getByText('1 batterij', { exact: true })), await box(face)];
    expect(why.y, `${viewport.width}: under the number`).toBeGreaterThanOrEqual(count.y + count.height - 1);
    expect(why.y + why.height, `${viewport.width}: inside the tile`).toBeLessThanOrEqual(whole.y + whole.height + 1);
    await clean();
  }
});

test('Maintenance: a tap opens its window, and a device in it opens that device', async ({ browser }) => {
  const { page, clean } = await house(browser);
  await add(page, [{ id: 'care', size: 'wide', widget: 'care', settings: { below: '20' } }]);
  const face = page.locator('mh-widget-tile button.face.care');
  await expect(face).toHaveAttribute('aria-label', /^Onderhoud: .*Lekmelder: batterij 13%/);
  await face.click();
  await page.locator('mh-care-panel button.device').filter({ hasText: 'Lekmelder' }).click();
  await expect(page.locator('mh-care-panel button.device')).toHaveCount(0);
  await expect(page.locator('mh-device-panel mh-sheet[open]')).toHaveCount(1);
  await expect(page.locator('mh-device-panel mh-sheet[open]')).toHaveAttribute('heading', 'Lekmelder');
  await clean();
});

test('Who’s home: each with a name and a word, asleep only where it is shown', async ({ browser }) => {
  const { page, clean } = await house(browser);
  await add(page, [
    { id: 'p-all', size: 'wide', widget: 'people', settings: {} },
    { id: 'p-two', size: 'single', widget: 'people', settings: { who: 'user-3,user-1', sleep: false } },
  ]);
  const said = page.locator('mh-people-face .unseen');
  await expect(said).toHaveText(['Wie is thuis: Sanne thuis, Joris weg, Mila slaapt, Oma Wil onbekend', 'Wie is thuis: Mila thuis, Sanne thuis']);
  await page.locator('mh-widget-tile').filter({ has: page.locator('mh-people-face') }).nth(1).locator('button.face').click();
  await expect(page.locator('mh-people-panel mh-sheet[open]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('mh-people-panel mh-sheet[open]')).toHaveCount(0);
  await clean();
});

test('Chart: a tap opens the window with four periods, and another period is read', async ({ browser }) => {
  const { page, clean } = await house(browser);
  await add(page, [{ id: 'chart', size: 'wide', widget: 'chart', settings: { values: 'living-thermostat/measure_temperature', period: 'today' } }]);
  const tile = page.locator('mh-widget-tile').filter({ has: page.locator('mh-chart-face') });
  await expect(tile.locator('mh-chart-face svg').first()).toBeVisible();
  await tile.locator('mh-chart-face button.open').click();
  const panel = page.locator('mh-chart-panel');
  await expect(panel.getByRole('radio')).toHaveText(['Uur', 'Dag', 'Week', 'Maand']);
  await expect(panel.getByRole('radio', { name: 'Dag' })).toHaveAttribute('aria-checked', 'true');
  await panel.getByRole('radio', { name: 'Week' }).click();
  await expect(panel.getByRole('radio', { name: 'Week' })).toHaveAttribute('aria-checked', 'true');
  await expect(panel.locator('svg').first()).toBeVisible();
  await clean();
});

/** What has the focus, deep in the shadow roots: its role and name, as a screen reader would say it. */
const focused = (page: Page) => page.evaluate(() => {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  // a tile that is one button says what it holds
  const holds = active?.firstElementChild?.localName ?? '';
  return active ? `${active.getAttribute('role') ?? active.localName} ${active.getAttribute('aria-label') ?? holds}` : '';
});

test('with the keyboard alone a mood is set and the timeline opened and closed', async ({ browser }) => {
  const { page, clean } = await house(browser);
  await add(page, [{ id: 'm-living', size: 'single', widget: 'mood', settings: { zone: 'living' } }, { id: 'tl', size: 'single', widget: 'timeline', settings: {} }]);
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  const reach = async (what: RegExp) => {
    for (let i = 0; i < 80; i += 1) {
      if (what.test(await focused(page))) return;
      await page.keyboard.press('Tab');
    }
    throw new Error(`not reached with Tab: ${what}`);
  };
  await reach(/Mood Avond, Woonkamer/);
  await page.keyboard.press('Enter');
  await expect(page.locator('mh-mood-face [role="status"]').filter({ hasText: 'Avond is gezet.' })).toHaveCount(1);
  await reach(/^button mh-timeline-face$/);
  await page.keyboard.press('Enter');
  await expect(page.locator('mh-timeline-panel mh-sheet[open]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('mh-timeline-panel mh-sheet[open]')).toHaveCount(0);
  expect(await focused(page)).toBe('button mh-timeline-face');
  await clean();
});
