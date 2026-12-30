import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { pickedValue } from '../src/widgets/picked';
import { parseWidgetFile, toWidgetCode } from '../src/widgets/widget-file';

// Widgets in the example house: the clock, a note and a link, and own widgets in their sandboxed frame.

async function house(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'nl-NL', timezoneId: 'Europe/Amsterdam', baseURL: 'http://localhost:5276/' });
  const page = await context.newPage();
  const problems: string[] = [];
  const outside: string[] = [];
  page.on('pageerror', (error) => problems.push(`error: ${error.message}`));
  page.on('request', (request) => { if (!request.url().startsWith('http://localhost:5276/') && !request.url().startsWith('data:') && !request.url().startsWith('blob:')) outside.push(request.url()); });
  await page.addInitScript(() => {
    (window as unknown as { violations: string[] }).violations = [];
    document.addEventListener('securitypolicyviolation', (event) => (window as unknown as { violations: string[] }).violations.push(`${event.violatedDirective} ${event.blockedURI}`));
  });
  await page.goto('/');
  await page.getByRole('button', { name: /voorbeeldhuis|example house/ }).click();
  await expect(page.locator('mh-guard-tile')).not.toHaveCount(0);
  /** Nothing went wrong and nothing went outside; `blocked` is what the policy of the page may have stopped. */
  const clean = async (blocked?: RegExp) => {
    expect(problems).toEqual([]);
    expect(outside).toEqual([]);
    const violations = await page.evaluate(() => (window as unknown as { violations: string[] }).violations);
    expect(violations.filter((one) => !blocked?.test(one))).toEqual([]);
    await context.close();
  };
  return { page, clean };
}

const addPanel = (page: Page) => page.locator('mh-add-panel');
const widgetPanel = (page: Page) => page.locator('mh-widget-panel');

async function openWidgets(page: Page) {
  await page.getByRole('button', { name: 'Bewerken', exact: true }).first().click();
  await page.getByRole('button', { name: 'Tegel toevoegen' }).first().click();
  await addPanel(page).getByRole('radio', { name: 'Widgets' }).click();
}

async function install(page: Page, text: string) {
  await addPanel(page).getByRole('button', { name: 'Widget toevoegen' }).click();
  await addPanel(page).locator('mh-own-widgets textarea').fill(text);
  await addPanel(page).getByRole('button', { name: 'Toevoegen', exact: true }).click();
}

/** Closes a panel when it is open. One that is just closing by itself takes its button away while the tap waits for it: then look again. */
async function closed(panel: Locator) {
  const button = panel.getByRole('button', { name: 'Sluiten' });
  await expect(async () => {
    if (await button.isVisible()) await button.click({ timeout: 2000 });
    await expect(button).toBeHidden({ timeout: 2000 });
  }).toPass();
}

async function done(page: Page) {
  await closed(widgetPanel(page));
  await closed(addPanel(page));
  await page.getByRole('button', { name: 'Klaar' }).first().click();
}

const example = (name: string): string => readFileSync(new URL(`../docs/widgets/${name}.widget.json`, import.meta.url), 'utf8');
const widget = (id: string, js: string, settings: unknown[] = []): string =>
  JSON.stringify({ format: 'expressive-home-widget', version: 1, id, name: id, html: '<p id="p">…</p>', css: '', js, settings });

test('nothing comes by itself; the clock, a note and a link are added by hand and work', async ({ browser }) => {
  const { page, clean } = await house(browser);
  await expect(page.locator('mh-widget-tile')).toHaveCount(0);
  await openWidgets(page);
  await addPanel(page).getByRole('button', { name: 'Klok toevoegen' }).click();
  await addPanel(page).getByRole('button', { name: 'Notitie toevoegen' }).click();
  await widgetPanel(page).getByLabel('Titel').fill('Boodschappen');
  await widgetPanel(page).locator('textarea').fill('Melk\nbrood');
  await done(page);
  await expect(page.locator('mh-widget-tile').filter({ hasText: 'Boodschappen' })).toContainText('Melk');
  await expect(page.locator('mh-widget-tile .time, mh-widget-tile >> .time')).toHaveText(/^\d\d:\d\d$/);
  await openWidgets(page);
  await addPanel(page).getByRole('button', { name: 'Naar dashboard toevoegen' }).click();
  await widgetPanel(page).getByRole('radio', { name: 'Kamers' }).click();
  await done(page);
  await page.getByRole('button', { name: 'Open dashboard Kamers' }).click();
  await expect(page.locator('mh-rooms-screen, mh-room-card').first()).toBeVisible();
  await clean();
});

test('an own widget runs in its frame, reads and switches the lamp chosen for it, and reaches nothing outside', async ({ browser }) => {
  const { page, clean } = await house(browser);
  await openWidgets(page);
  await install(page, example('big-switch'));
  await addPanel(page).getByRole('button', { name: 'Grote knop toevoegen' }).click();
  await widgetPanel(page).getByRole('radio', { name: 'Tuinverlichting' }).click();
  await done(page);
  const frame = page.frameLocator('mh-own-widget iframe');
  await expect(frame.getByRole('button', { name: /Tuinverlichting/ })).toHaveAttribute('aria-pressed', 'false');
  await frame.getByRole('button', { name: /Tuinverlichting/ }).click();
  await expect(frame.getByRole('button', { name: /Tuinverlichting/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('mh-switch-tile, mh-light-tile').filter({ hasText: 'Tuinverlichting' }).first()).toHaveAttribute('state', 'on');
  // the frame cannot fetch anything, also not of the dashboard itself
  const tried = await frame.locator('body').evaluate(async () => { try { await fetch('/index.html'); return 'fetched'; } catch { return 'blocked'; } });
  expect(tried).toBe('blocked');
  await clean();
});

test('a widget that wants to open a lock gets the question of the dashboard, with its name', async ({ browser }) => {
  const { page, clean } = await house(browser);
  await openWidgets(page);
  await install(page, widget('opener', `function onHomeyReady(Homey) {
    const p = document.getElementById('p');
    p.textContent = 'wacht';
    document.body.addEventListener('click', () => Homey.devices.setCapabilityValue(Homey.getSettings().lock, 'locked', false).then((a) => { p.textContent = a; }));
    Homey.ready();
  }`, [{ id: 'lock', type: 'device', title: 'Slot' }]));
  await addPanel(page).getByRole('button', { name: 'opener toevoegen' }).click();
  await widgetPanel(page).getByRole('radio', { name: 'Voordeur' }).click();
  await done(page);
  const frame = page.frameLocator('mh-own-widget iframe');
  await frame.locator('#p').click();
  await expect(page.locator('mh-dialog.confirm')).toContainText('opener');
  // the second tap of a double one never answers a question
  await page.waitForTimeout(1200);
  await page.locator('mh-dialog.confirm').getByRole('button', { name: 'Annuleren' }).click();
  await expect(frame.locator('#p')).toHaveText('declined');
  await expect(page.locator('mh-guard-tile').filter({ hasText: 'Voordeur' })).toContainText('Op slot');
  await clean();
});

test('a widget that hangs is stopped and the dashboard keeps working', async ({ browser }) => {
  const { page, clean } = await house(browser);
  await openWidgets(page);
  await install(page, widget('hang', 'function onHomeyReady(Homey) { Homey.ready(); setTimeout(() => { for (;;) {} }, 300); }'));
  await addPanel(page).getByRole('button', { name: 'hang toevoegen' }).click();
  await done(page);
  await expect(page.locator('mh-own-widget')).toContainText('reageert niet', { timeout: 25_000 });
  await page.getByRole('button', { name: 'Kamers', exact: true }).first().click();
  await expect(page.locator('mh-room-card').first()).toBeVisible();
  await clean();
});

test('a widget that sends its frame to another page is stopped, and nothing goes outside', async ({ browser }) => {
  const { page, clean } = await house(browser);
  // whatever would go outside is answered here, and told
  const reached: string[] = [];
  await page.route((url) => url.origin !== 'http://localhost:5276' && url.protocol.startsWith('http'), async (route) => {
    reached.push(route.request().url());
    await route.fulfill({ contentType: 'text/html', body: '<p>Elsewhere</p>' });
  });
  await openWidgets(page);
  await install(page, widget('leaver', `const { to, ready } = Homey.getSettings();
    const go = () => { if (to === 'reload') location.reload(); else location.href = to; };
    if (!ready) go();
    else { Homey.ready(); setTimeout(go, 100); }`, [{ id: 'to', type: 'text', title: 'Waarheen' }, { id: 'ready', type: 'checkbox', title: 'Eerst klaar' }]));
  await done(page);
  // a website, the cloud of a hub of somebody else, and what a browser has by itself: in its first line, and when it is ready
  const ways = (when: string): string[] => [`https://example.com/${when}`, `https://${'0'.repeat(24)}.connect.athom.com/app/x?${when}`, 'about:blank', 'data:text/html,<p>Elsewhere</p>', 'reload'];
  await page.evaluate((all) => {
    const app = document.querySelector('mh-app') as unknown as { controller: { edit(change: unknown): void }; state: { boardId: string } };
    const tiles = all.map(({ to, ready }, index) => {
      const id = `leaver-${index}`;
      return { id, spec: { kind: 'widget', id, size: 'wide', widget: 'own:leaver', settings: { to, ready } }, size: 'wide', label: to, icon: null, source: 'device' };
    });
    app.controller.edit({ type: 'add-section', dashboardId: app.state.boardId, section: { id: 'own:leavers', kind: 'own', column: 'left', name: 'Weg', icon: null, tiles, hero: null }, index: 0 });
  }, [...ways('at-once').map((to) => ({ to, ready: false })), ...ways('when-ready').map((to) => ({ to, ready: true }))]);
  const leavers = page.locator('mh-own-widget');
  await expect(leavers).toHaveCount(10);
  await expect(leavers.filter({ hasText: 'is gestopt' }).filter({ hasText: 'Hij probeerde een andere pagina te openen.' })).toHaveCount(10);
  await expect(leavers.locator('iframe')).toHaveCount(0);
  await expect(leavers.getByRole('button')).toHaveCount(0);
  expect(reached).toEqual([]);
  await clean(/^frame-src /);
});

/** A widget that shows of a room what it may read, and keeps a word; the version after that wants more, and puts it under there. */
const lens = (next: boolean): string => {
  const shown = ['lamps', 'size', 'photo', 'kept', ...(next ? ['weather', 'energy'] : [])];
  const parsed = parseWidgetFile({
    format: 'expressive-home-widget', version: 2, id: 'lens', name: 'Kamerblik', widgetVersion: next ? '1.1' : '1.0',
    permissions: ['devices', 'assets', 'storage', ...(next ? ['history', 'weather', 'energy', 'boards'] : [])],
    sizes: { cols: [2, 4], rows: [1, 3], panel: true },
    settings: [
      { id: 'room', type: 'zone', title: 'Kamer' }, { id: 'kind', type: 'class', title: 'Soort', zone: 'room' }, { id: 'photo', type: 'asset', title: 'Foto' },
      { id: 'store', type: 'store', title: 'Opslag' }, ...(next ? [{ id: 'to', type: 'board', title: 'Waarheen' }] : []),
    ],
    html: `${shown.map((id) => `<p id="${id}"></p>`).join('')}<button id="keep">Bewaar</button>${next ? '<svg viewBox="0 0 100 10" preserveAspectRatio="none"><polyline id="graph"/></svg><button id="go">Open</button>' : ''}`,
    css: 'body { display: flex; flex-wrap: wrap; gap: 0 12px; margin: 8px; font: 12px/16px sans-serif; } p { margin: 0; } svg { width: 60px; height: 16px; fill: none; stroke: var(--c-primary); }',
    js: `const put = (id, text) => { document.getElementById(id).textContent = text; };
      const lamps = () => put('lamps', Homey.getDeviceIds('kind').map((id) => Homey.devices.get(id)).map(({ name, capabilities }) => name + (capabilities.onoff.value ? ' aan' : ' uit')).join(', '));
      const size = () => { const { cols, rows, width } = Homey.size(); put('size', cols + ' bij ' + rows + (Math.abs(width - innerWidth) < 2 ? '' : ', maar ' + width + ' is geen ' + innerWidth)); };
      for (const what of ['devices', 'device']) Homey.on(what, lamps);
      Homey.on('size', size);
      lamps(); size();
      const kept = async () => { const word = await Homey.store.get('word'); put('kept', word.ok ? 'bewaard: ' + (word.value.value ?? 'niets') : word.reason); };
      kept();
      document.getElementById('keep').onclick = () => Homey.store.set('word', 'van vroeger').then(kept);
      if (Homey.getSettings().photo) Homey.assets.get('photo').then(async (photo) => {
        if (!photo.ok) { put('photo', photo.reason); return; }
        const image = new Image();
        image.src = photo.value;
        await image.decode();
        put('photo', photo.value.slice(0, 5) + ' ' + image.naturalWidth + ' x ' + image.naturalHeight);
      });
      ${next ? `Homey.weather.get().then(({ ok, value }) => put('weather', ok ? value.temperature + ' ' + value.unit : 'geen weer'));
      Homey.energy.get('day').then(({ ok, value }) => put('energy', ok ? value.totals.consumed + ' kWh' : 'geen energie'));
      const meter = Homey.getDeviceIds('room').find((id) => Homey.devices.get(id).capabilities.measure_temperature);
      Homey.history.get(meter, 'measure_temperature', 'last24Hours').then(({ ok, value }) => {
        if (!ok) return;
        const points = value.points.filter((point) => point.value !== null);
        const high = Math.max(...points.map((point) => point.value));
        document.getElementById('graph').setAttribute('points', points.map((point) => 100 * (point.at - value.start) / (value.end - value.start) + ',' + (high - point.value)).join(' '));
      });
      document.getElementById('go').onclick = () => Homey.openBoard(Homey.getSettings().to);` : ''}
      Homey.ready();`,
  });
  if (!parsed.ok) throw new Error(parsed.reason);
  return toWidgetCode(parsed.widget);
};

test('a widget comes in by its code, reads a room, a photo and its size, and in a later version with new storage the weather, the energy and a chart', async ({ browser, browserName }) => {
  const { page, clean } = await house(browser);
  const wants = addPanel(page).locator('.wants li b');
  const row = (name: string): Locator => widgetPanel(page).locator('mh-fold-row').and(widgetPanel(page).locator(`[label="${name}"]`));
  const frame = page.locator('mh-own-widget').frameLocator('iframe');

  // what it wants is there to read before it comes in
  await openWidgets(page);
  expect(lens(false)).toMatch(/^EW2\./);
  await addPanel(page).getByRole('button', { name: 'Widget toevoegen' }).click();
  await addPanel(page).locator('mh-own-widgets textarea').fill(lens(false));
  await expect(wants).toHaveText(['Eén kamer die jij kiest', 'Eén soort apparaten die jij kiest', 'Een eigen opslag op je Homey', 'Een foto uit Bestanden die je kiest']);
  await addPanel(page).getByRole('button', { name: 'Toevoegen', exact: true }).click();
  await addPanel(page).getByRole('button', { name: 'Kamerblik toevoegen' }).click();

  // a room, the lamps in it, and a photo that is added for it
  await row('Kamer').locator('summary').click();
  await row('Kamer').getByRole('radio', { name: /^Woonkamer/ }).click();
  await row('Soort').locator('summary').click();
  await row('Soort').getByRole('radio', { name: 'Lampen', exact: true }).click();
  await row('Soort').getByRole('radio', { name: 'Alle lampen in deze kamer' }).click();
  await expect(row('Soort')).toContainText('Nu 3: Eettafel, Leeslamp en nog 1');
  const drawn = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [64, 48];
    const draw = canvas.getContext('2d')!;
    draw.fillStyle = '#7a9e4f';
    draw.fillRect(0, 0, 64, 48);
    draw.fillStyle = '#30507a';
    draw.fillRect(0, 0, 64, 20);
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  await widgetPanel(page).getByRole('button', { name: /^Foto: / }).click();
  await page.locator('mh-files-adding input[type="file"]').setInputFiles({ name: 'uitzicht.png', mimeType: 'image/png', buffer: Buffer.from(drawn, 'base64') });
  await expect(widgetPanel(page).getByRole('button', { name: /^Foto: uitzicht/ })).toBeVisible();
  await done(page);

  // the picture really loads in the frame; by which kind of address differs between browsers
  await expect(frame.locator('#photo')).toHaveText(/^(blob:|data:) 64 x 48$/);
  console.log(`A picture in the frame of a widget has a ${(await frame.locator('#photo').innerText()).slice(0, 5)} address in ${browserName}.`);
  await expect(frame.locator('#lamps')).toHaveText('Eettafel aan, Leeslamp aan, Sfeerlamp uit');
  await page.getByRole('button', { name: 'Sfeerlamp, Uit' }).click();
  await expect(frame.locator('#lamps')).toHaveText('Eettafel aan, Leeslamp aan, Sfeerlamp aan');
  await frame.getByRole('button', { name: 'Bewaar' }).click();
  await expect(frame.locator('#kept')).toHaveText('bewaard: van vroeger');

  // another size, which it hears; and a later version that wants more, which begins with new storage
  await expect(frame.locator('#size')).toHaveText('2 bij 1');
  await page.getByRole('button', { name: 'Bewerken', exact: true }).first().click();
  await page.getByRole('button', { name: 'Kamerblik, menu openen' }).click();
  await page.getByRole('menuitem', { name: 'Tegel instellen…' }).click();
  await row('Grootte').locator('summary').click();
  await row('Grootte').getByRole('radio', { name: '4', exact: true }).click();
  await row('Grootte').getByRole('radio', { name: '2 rijen' }).click();
  await closed(widgetPanel(page));
  await expect(frame.locator('#size')).toHaveText('4 bij 2');
  await page.getByRole('button', { name: 'Tegel toevoegen' }).first().click();
  await addPanel(page).getByRole('radio', { name: 'Widgets' }).click();
  await addPanel(page).getByRole('button', { name: 'Widget toevoegen' }).click();
  await addPanel(page).locator('mh-own-widgets textarea').fill(lens(true));
  await expect(addPanel(page).getByRole('heading', { name: 'Nieuw: wil ook' })).toBeVisible();
  await expect(addPanel(page).locator('.wants.more li b')).toHaveText(['De geschiedenis van die apparaten', 'Het weer', 'Energie van het huis', 'Opent de dashboards die je kiest']);
  const storage = addPanel(page).getByRole('radiogroup', { name: /^Deze versie kan bij de opslag van Kamerblik/ });
  await expect(storage.getByRole('radio', { name: 'Opslag houden' })).toBeChecked();
  await storage.getByRole('radio', { name: 'Nieuwe opslag beginnen' }).click();
  await addPanel(page).getByRole('button', { name: 'Toestaan en bijwerken' }).click();
  await closed(addPanel(page));
  await expect(frame.locator('#kept')).toHaveText('bewaard: niets');
  await expect(frame.locator('#photo')).toHaveText(/ 64 x 48$/);
  await expect(frame.locator('#weather')).toHaveText(/^-?\d+([.]\d+)? °C$/);
  await expect(frame.locator('#energy')).toHaveText(/^\d+([.]\d+)? kWh$/);
  await expect.poll(() => frame.locator('#graph').evaluate((line) => (line as unknown as SVGPolylineElement).points.numberOfItems)).toBeGreaterThan(20);

  // the dashboard that is chosen for it, from its own button
  await page.getByRole('button', { name: 'Kamerblik, menu openen' }).click();
  await page.getByRole('menuitem', { name: 'Tegel instellen…' }).click();
  await widgetPanel(page).getByRole('radio', { name: 'Kamers' }).click();
  await done(page);
  await frame.getByRole('button', { name: 'Open' }).click();
  await expect(page.locator('mh-room-card').first()).toBeVisible();
  await clean();
});

test('a widget opens a dashboard while somebody is busy in it, and not by itself a while after the last tap', async ({ browser }) => {
  const { page, clean } = await house(browser);
  await openWidgets(page);
  await install(page, JSON.stringify({
    format: 'expressive-home-widget', version: 2, id: 'guide', name: 'guide', permissions: ['boards'], settings: [{ id: 'to', type: 'board', title: 'Waarheen' }],
    html: '<button id="now">Nu</button><button id="late">Straks</button><p id="p">…</p>', css: '',
    js: `const open = async () => { document.getElementById('p').textContent = await Homey.openBoard(Homey.getSettings().to); };
      document.getElementById('now').onclick = open;
      document.getElementById('late').onclick = () => setTimeout(open, 8000);
      Homey.ready();`,
  }));
  await done(page);
  await page.evaluate((to) => {
    const app = document.querySelector('mh-app') as unknown as { controller: { edit(change: unknown): void }; state: { boardId: string } };
    const tile = { id: 'guide-1', spec: { kind: 'widget', id: 'guide-1', size: 'wide', widget: 'own:guide', settings: { to } }, size: 'wide', label: 'Wegwijzer', icon: null, source: 'device' };
    app.controller.edit({ type: 'add-section', dashboardId: app.state.boardId, section: { id: 'own:guides', kind: 'own', column: 'left', name: 'Weg', icon: null, tiles: [tile], hero: null }, index: 0 });
  }, pickedValue('board', 'view:rooms'));
  const guide = page.locator('mh-own-widget');
  const frame = guide.frameLocator('iframe');
  await frame.getByRole('button', { name: 'Straks' }).click();
  // nothing is looked at meanwhile: to the browser that is somebody who is busy on the page as well
  await page.waitForTimeout(9000);
  await expect(frame.locator('#p')).toHaveText('refused');
  await frame.getByRole('button', { name: 'Nu' }).click();
  await expect(page.locator('mh-room-card').first()).toBeVisible();
  await expect(guide).toHaveCount(0);
  await clean();
});

/** A widget with a field that says what it hears of the keys, beside a list; the taps are ones nothing is looked at for, as that is somebody who is busy on the page too. */
async function besideList(browser: Browser, id: string, more: string) {
  const { page, clean } = await house(browser);
  const caught: string[] = [];
  page.on('console', (message) => { if (message.text().startsWith('caught ')) caught.push(message.text().slice('caught '.length)); });
  await openWidgets(page);
  await install(page, widget(id, `function onHomeyReady(Homey) {
    const field = document.createElement('input');
    document.body.append(field);
    document.addEventListener('keydown', (event) => { console.log('caught ' + event.key); });
    ${more}
    Homey.ready();
  }`));
  await done(page);
  await page.evaluate(({ id, store }) => {
    const app = document.querySelector('mh-app') as unknown as { controller: { edit(change: unknown): void }; state: { boardId: string } };
    const tile = (tileId: string, kind: string, settings: object) => ({ id: tileId, spec: { kind: 'widget', id: tileId, size: 'wide', widget: kind, settings }, size: 'wide', label: null, icon: null, source: 'device' });
    app.controller.edit({ type: 'add-section', dashboardId: app.state.boardId, section: { id: 'own:both', kind: 'own', column: 'left', name: 'Naast elkaar', icon: null, tiles: [tile('own-1', `own:${id}`, {}), tile('list-1', 'list', { title: 'Boodschappen', store })], hero: null }, index: 0 });
  }, { id, store: 'a'.repeat(32) });
  const own = page.locator('mh-own-widget');
  const inside = own.frameLocator('iframe').locator('input');
  const field = page.locator('mh-list-face').getByRole('combobox');
  await expect(inside).toBeVisible();
  for (const each of [field, own]) await each.scrollIntoViewIfNeeded();
  const middle = async (of: Locator): Promise<() => Promise<void>> => {
    const box = (await of.boundingBox())!;
    return async () => { await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await page.waitForTimeout(500); };
  };
  return { page, clean, caught, own, inside, field, tapWidget: await middle(inside), tapField: await middle(field), tapSettings: await middle(page.getByRole('button', { name: 'Instellingen' }).first()) };
}

test('a widget that keeps taking the keyboard just after a tap in it is stopped, and what is typed goes where it was meant to', async ({ browser }) => {
  const { page, clean, caught, own, inside, field, tapWidget, tapField, tapSettings } = await besideList(browser, 'taker', 'setInterval(() => { if (!document.hasFocus()) field.focus(); }, 50);');
  await tapWidget();
  await tapField();
  await page.keyboard.type('melk');
  await expect(field).toHaveValue('melk');
  await expect(own).toContainText('taker is gestopt');

  // the same behind a window, where nothing has to be a field
  await own.getByRole('button', { name: 'Opnieuw' }).click();
  await expect(inside).toBeVisible();
  await tapWidget();
  await tapSettings();
  await page.keyboard.type('abc');
  await expect(own).toContainText('taker is gestopt');
  await expect(page.locator('mh-settings-panel').getByRole('button', { name: 'Sluiten' })).toBeVisible();
  expect(caught).toEqual([]);
  await clean();
});

test('a widget with a field keeps its keys: after a tap in it, with Tab, and again after somebody typed beside it', async ({ browser }) => {
  const { page, clean, caught, field, tapWidget, tapField } = await besideList(browser, 'form', '');
  const letters = (): string[] => caught.filter((key) => key.length === 1);
  await tapWidget();
  await page.keyboard.type('a');
  await tapField();
  await page.keyboard.type('melk');
  await expect(field).toHaveValue('melk');
  // past the button of the list
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await page.waitForTimeout(500);
  await page.keyboard.type('b');
  await expect.poll(letters).toEqual(['a', 'b']);
  await tapField();
  await page.keyboard.type('!');
  await page.waitForTimeout(6000);
  await tapWidget();
  await page.keyboard.type('c');
  await expect(field).toHaveValue('melk!');
  await expect.poll(letters).toEqual(['a', 'b', 'c']);
  await clean();
});

test('a widget can be tapped again when the page became so narrow that the window over it is gone, and not once it is back', async ({ browser }) => {
  const { page, clean, caught, own } = await besideList(browser, 'narrow', '');
  const shut = (): Promise<boolean> => own.evaluate((element) => element.shadowRoot!.querySelector('iframe')!.inert);
  await page.getByRole('button', { name: 'Instellingen' }).first().click();
  await page.locator('mh-settings-panel').getByRole('button', { name: 'Instellen', exact: true }).click();
  await expect(page.locator('mh-wall-panel').getByRole('button', { name: 'Sluiten' })).toBeVisible();
  await expect.poll(shut).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('mh-wall-panel')).toBeHidden();
  await own.frameLocator('iframe').locator('input').click();
  await page.keyboard.type('a');
  await expect.poll(() => caught).toEqual(['a']);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.locator('mh-wall-panel').getByRole('button', { name: 'Sluiten' })).toBeVisible();
  await expect.poll(shut).toBe(true);
  await clean();
});

/** An example by itself in a page of this size, in the letters of the app, with a house that says what a real one could. */
async function alone(page: Page, name: string, size: { width: number; height: number }, language: 'en' | 'nl', settings: Record<string, string>) {
  await page.setViewportSize(size);
  await page.goto('/alone.html');
  await page.evaluate(async ({ file, size, language, settings }) => {
    const { html, css, js, texts } = JSON.parse(file) as { html: string; css: string; js: string; texts: Record<string, Record<string, string>> };
    const names = language === 'nl' ? ['Woonkamer', 'Keuken', 'Slaapkamer', 'Badkamer'] : ['Living room', 'Kitchen', 'Bedroom', 'Bathroom'];
    const cap = (id: string, value: unknown, title = id) => ({ id, value, title, units: id === 'measure_temperature' ? '°C' : '' });
    const house: Record<string, { id: string; class: string; capabilities: Record<string, unknown> }> = {
      warm: { id: 'warm', class: 'sensor', capabilities: { measure_temperature: cap('measure_temperature', 20.8), measure_luminance: cap('measure_luminance', 120) } },
      one: { id: 'one', class: 'light', capabilities: { onoff: cap('onoff', true) } }, two: { id: 'two', class: 'light', capabilities: { onoff: cap('onoff', true) } }, off: { id: 'off', class: 'light', capabilities: { onoff: cap('onoff', false) } },
    };
    const none = { ok: false, reason: 'none' };
    const Homey = {
      getSettings: () => ({ photo: '', store: null, title: '', ...settings }), language: () => language, __: (key: string) => texts[language]![key] ?? '',
      size: () => size, insets: () => ({ top: 0, right: 0, bottom: 0, left: 0, corner: null }), ready: () => {},
      getDeviceIds: (id: string) => (id === 'room2' ? ['warm', 'off'] : ['warm', 'one', 'two']), devices: { get: (id: string) => house[id] },
      on: (news: string, hear: (what: unknown) => void) => { if (news === 'weather') hear({ ok: true, value: { at: null, known: true, icon: 'partly_cloudy_day', temperature: 11, unit: '°C' } }); },
      zones: { get: async () => ({ ok: true, value: { name: names[0] } }), list: async () => ({ ok: true, value: names.map((name, at) => ({ id: `r${at + 1}`, name })) }) },
      history: { get: async () => none }, store: { keys: async () => ({ ok: true, value: [] }) },
      assets: { get: async () => ({ ok: true, value: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>' }) },
    };
    const look = Object.assign(document.createElement('style'), { textContent: css });
    document.head.append(look);
    document.body.append(document.createRange().createContextualFragment(html));
    (new Function(`${js}\nreturn onHomeyReady;`)() as (homey: unknown) => void)(Homey);
    await document.fonts.load('600 15px "Google Sans Flex Variable"');
    await document.fonts.ready;
  }, { file: example(name), size, language, settings });
  await page.waitForTimeout(50);
  /** What is cut off: words that end in dots, a piece that is seen for a part, and anything that sticks out of a page that has no more to tell. */
  return page.evaluate(() => {
    const seen = [...document.body.querySelectorAll<HTMLElement>('*')].filter((one) => one.getClientRects().length > 0 && !one.closest('.values, svg'));
    const words = seen.filter((one) => getComputedStyle(one).textOverflow === 'ellipsis' && one.scrollWidth > one.clientWidth).map((one) => `${one.className}: ${one.textContent}`);
    const pieces = seen.filter((one) => {
      const [box, room] = [one.getBoundingClientRect(), one.closest('.about')?.getBoundingClientRect()];
      if (room && box.top >= room.bottom - 1) return false;
      return box.bottom > innerHeight + 1 || box.right > innerWidth + 1 || (room !== undefined && (box.right > room.right + 1 || box.bottom > room.bottom + 1));
    }).map((one) => `${one.localName}.${one.className} sticks out`);
    // what belongs to the piece before it is on the line of that, or out of sight
    const [outside, sky] = ['.outside', '.sky'].map((one) => document.querySelector(one)?.getBoundingClientRect());
    const lost = outside && sky && sky.top > outside.top + 1 && sky.top < document.querySelector('.about')!.getBoundingClientRect().bottom - 1 ? ['the sky is on a line of its own'] : [];
    return [...words, ...pieces, ...lost];
  });
}

test('the examples that show a room, a list and a whole panel have nothing cut off, on a small tile, on a phone and over the whole screen', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: 'http://localhost:5276/' });
  const page = await context.newPage();
  await page.goto('/');
  const letters = await page.evaluate(() => [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules].filter((rule) => rule instanceof CSSFontFaceRule).map((rule) => rule.cssText.replaceAll('url("./', 'url("/assets/').replaceAll('url("../', 'url("/'))).join('\n'));
  expect(letters).toContain('Google Sans Flex Variable');
  // and in its sizes, as a widget gets them
  const names = [...new Set(['room-card', 'list', 'full-panel'].flatMap((name) => [...example(name).matchAll(/var\((--(?:type|weight|tile|shape)-[a-z-]+)/g)].map(([, value]) => value!)))];
  const sizes = await page.evaluate((all) => { const look = getComputedStyle(document.querySelector('mh-app')!); return all.map((name) => [name, look.getPropertyValue(name).trim()] as const); }, names);
  expect(sizes.filter(([, value]) => value === '')).toEqual([]);
  await context.route('**/alone.html', (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><style>${letters} :root { --font-family: "Google Sans Flex Variable"; ${sizes.map(([name, value]) => `${name}: ${value};`).join(' ')} }</style>` }));
  const [SMALL, WIDE, PHONE, TALL] = [[[158, 150], [170, 116], [158, 112], [170, 236]], [[350, 116], [350, 147], [338, 150]], [[338, 150], [358, 147], [350, 192]], [[324, 233], [324, 355], [350, 356], [720, 356]]];
  const SIZES: [string, Record<string, string>, number[][]][] = [
    ['room-card', { room: 'r1' }, [...SMALL, ...WIDE, ...TALL]], ['room-card', { room: 'r1', photo: 'asset:lake' }, [...SMALL, ...WIDE, ...TALL]],
    ['list', { store: 'kept' }, [...PHONE, ...TALL]],
    ['full-panel', { room1: 'r1', room2: 'r2', room3: 'r3', room4: 'r4' }, [[338, 150], [358, 192], [324, 355], [350, 356], [720, 356], [1280, 800], [390, 844]]],
  ];
  const found: string[] = [];
  for (const [name, settings, places] of SIZES) for (const [width, height] of places) for (const language of ['en', 'nl'] as const) {
    found.push(...(await alone(page, name, { width: width!, height: height! }, language, settings)).map((what) => `${name}${settings.photo ? ' with a photo' : ''} ${width}×${height} ${language}: ${what}`));
  }
  expect(found).toEqual([]);
  await context.close();
});
